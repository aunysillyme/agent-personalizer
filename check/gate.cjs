#!/usr/bin/env node
'use strict';
/*
  gate.cjs: the zero-personal-data gate.

  Scans every regular, non-binary file under a directory for terms listed in
  check/forbidden.local.txt and fails loudly on any hit. The list itself is gitignored:
  a list of your own identifiers must never ship in a public repo.

  usage:
    node check/gate.cjs [--dir <root>] [--list <file>]     scan; exit 0 clean, 1 on hits, 2 on setup error
    node check/gate.cjs --history [--dir <root>] [--list <file>]  scan current files and reachable history
    node check/gate.cjs --self-test                        prove the gate can go red on a seeded hit
    node check/gate.cjs --help | -h · --version | -v

  Fail-closed: a missing or empty list is exit 2, never a pass; a list that git tracks is exit 2.
  The list file may never be tracked by git; every repository enclosing its REAL path is
  asked, with a literal pathspec, before anything is scanned, whatever --dir or --all say.
  The list must be a regular file, not a symlink.
  Coverage: anywhere inside a git work tree (a subfolder included), exactly what git would
  ship from --dir down: for every cached path the INDEX blob (what a commit publishes) plus
  the working-tree copy when it differs (what the next `git add` publishes); for every
  untracked, not-ignored path the working-tree copy. A gitignored scratch file cannot fail
  the gate, a forgotten new file cannot dodge it, and a leak staged then cleaned on disk is
  still caught. A symlink is never followed, but its target text is scanned (git ships it).
  --all walks every regular file under --dir, node_modules included; only .git is skipped. Git enumeration failing inside a
  repo is a setup error (exit 2), never a silent fallback. Outside a repo, or with --all,
  every regular file under --dir. Any extension. Binary files (a NUL
  byte in the first 8 KB) are skipped. Symlinks are never followed.
  Matching: case-insensitive substring, over each file's TEXT and over its relative PATH (a
  private name in a published filename is still a disclosure; a path hit is labelled "(path)").
  Lines "allow:<exact text>" whitelist that exact string (attribution you keep on purpose); a
  forbidden term inside an allowed string does not count. Unicode lookalikes are not detected.
  A working-tree path whose parent directory is a symlink is NOT read (the file would be outside
  the scan root); the index blob for that path is still scanned, and the skip is counted and
  printed. What this gate is: a check for the exact strings you listed. What it is not: a proof
  that no personal data ships. Unknown terms and binary files in the working tree are outside it. --history also
  checks reachable blobs, filenames, commit messages and tag names, including binary blobs,
  against the list, private home paths and credential-shaped strings.
*/
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const SKIP_DIRS = new Set(['.git']);   // --all means every file; git mode lets .gitignore decide about node_modules
const PRIVATE_CLASSES = [
  ['P_PATH', /\/(?:Users|home)\/(?!you\b|user\b|example\b|runner\b|name\b)[^/\s"'`),;]+/i],
  ['P_TOKEN', /(?<![A-Za-z0-9_-])(?:(?:gh[pousr]_|npm_)[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-(?:proj-)?[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16}|xox[baprs]-[A-Za-z0-9-]{20,}|AIza[A-Za-z0-9_-]{30,})|-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/]
];

function die(msg) { console.error(`GATE SETUP ERROR: ${msg}`); process.exit(2); }

const VALUE_OPTS = ['--dir', '--list'];
const FLAG_OPTS = ['--self-test', '--all', '--history', '--help', '-h', '--version', '-v'];
/* Parse argv once, strictly: value options at most once each, flags at most once, nothing unknown. */
function parseArgs() {
  const out = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (VALUE_OPTS.includes(a)) {
      if (a in out) die(`${a} given more than once`);
      const v = argv[i + 1];
      if (v === undefined || v === '' || v.startsWith('--')) die(`${a} needs a non-empty value`);
      out[a] = v; i++;
    } else if (FLAG_OPTS.includes(a)) {
      if (a in out) die(`${a} given more than once`);
      out[a] = true;
    } else die(`unknown option "${a}" (known: ${[...VALUE_OPTS, ...FLAG_OPTS].join(', ')})`);
  }
  return out;
}
let ARGS = null;
function arg(name, dflt) { if (!ARGS) ARGS = parseArgs(); return name in ARGS ? ARGS[name] : dflt; }

/* If ANY enclosing git repository tracks the list file, it would ship. Every ancestor
   directory that carries .git metadata is asked, with a literal pathspec (so a name with
   `*`, `?`, `[` or a leading `:` cannot be misread), for an index entry at the list's
   repo-relative path. Independent of --dir and --all. Git failing while metadata exists is
   a setup error; a "not a repository" answer is trusted only when no metadata exists. */
function hasDotGit(dir) {
  // lstat, not existsSync: a dangling .git symlink or any odd entry is still metadata
  try { fs.lstatSync(path.join(dir, '.git')); return true; } catch (e) { return e.code !== 'ENOENT'; }
}

function refuseTrackedList(file) {
  let dir = path.dirname(file);
  for (;;) {
    if (hasDotGit(dir)) {
      const rel = path.relative(dir, file);
      let out;
      try {
        out = execFileSync('git', ['-C', dir, 'ls-files', '-z', '--cached', '--full-name', '--', `:(literal)${rel}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (e) {
        const err = String(e.stderr || e.message || '');
        die(`${dir} carries .git metadata but git could not answer whether it tracks ${rel} (${err.trim().split('\n')[0] || e.code || 'unknown error'}). Fix git first.`);
      }
      if (out.split('\0').filter(Boolean).length) die(`the forbidden list itself is tracked by git (${file}, repository ${dir}). It must never ship: run \`git rm --cached -- ":(literal)${rel}"\` in ${dir} and add it to .gitignore.`);
    }
    const parent = path.dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}

function loadList(file, { allowEmpty = false } = {}) {
  let st = null;
  try { st = fs.lstatSync(file); } catch (_) { st = null; }
  if (!st) die(`${file} not found. Copy check/forbidden.example.txt to that path and fill it in; see docs/guarantees.md#forbidden-string-gate.`);
  if (st.isSymbolicLink()) die(`${file} is a symlink; the list must be a regular file (a link can point at a tracked copy)`);
  if (!st.isFile()) die(`${file} is not a regular file`);
  const real = fs.realpathSync(file);                   // the REAL path: an alias through a symlinked directory must not hide the repository that tracks it
  refuseTrackedList(real);
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { die(`cannot read ${file} (${e.code || e.message})`); }
  const terms = [], allow = [];
  text.split('\n').forEach((raw, n) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    if (line.startsWith('allow:')) {
      const a = line.slice(6).trim();
      if (!a) die(`${file}:${n + 1}: empty allow entry`);
      allow.push(a);
    } else terms.push(line);
  });
  if (!terms.length && !allowEmpty) die(`${file} has no terms. Fill it in; see docs/guarantees.md#forbidden-string-gate.`);
  return { terms, allow, real };
}

function isBinary(bytes) { return bytes.subarray(0, 8192).includes(0); }

function* walk(root) {
  for (const name of fs.readdirSync(root).sort()) {
    if (SKIP_DIRS.has(name)) continue;
    const p = path.join(root, name);
    const st = fs.lstatSync(p);
    if (st.isSymbolicLink()) { yield p; continue; }        // yielded so its TARGET TEXT gets scanned; never followed
    if (st.isDirectory()) yield* walk(p);
    else if (st.isFile()) yield p;
  }
}

function redactByFold(text, terms) {
  const normalized = String(text).normalize('NFC');
  const foldedTerms = terms.map(fold).filter(Boolean);
  if (!foldedTerms.length || !normalized) return normalized;
  const map = [];
  let lower = '';
  for (let i = 0; i < normalized.length;) {
    const cp = normalized.codePointAt(i);
    const step = cp > 0xffff ? 2 : 1;
    const chunk = normalized.slice(i, i + step).toLowerCase();
    for (let k = 0; k < chunk.length; k++) map.push([i, i + step]);
    lower += chunk;
    i += step;
  }
  const ranges = [];
  for (const t of foldedTerms) {
    let idx = lower.indexOf(t);
    while (idx !== -1) {
      ranges.push([map[idx][0], map[idx + t.length - 1][1]]);
      idx = lower.indexOf(t, idx + 1);
    }
  }
  if (!ranges.length) return normalized;
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged = [ranges[0].slice()];
  for (let i = 1; i < ranges.length; i++) {
    const prev = merged[merged.length - 1];
    if (ranges[i][0] <= prev[1]) prev[1] = Math.max(prev[1], ranges[i][1]);
    else merged.push(ranges[i].slice());
  }
  let out = '', pos = 0;
  for (const [start, end] of merged) {
    out += normalized.slice(pos, start) + '[redacted]';
    pos = end;
  }
  return out + normalized.slice(pos);
}

const fold = text => String(text).normalize('NFC').toLowerCase();

function allowedSpans(lineLower, foldedAllow) {
  const spans = [];
  for (const al of foldedAllow) {
    let i = lineLower.indexOf(al);
    while (i !== -1) { spans.push([i, i + al.length]); i = lineLower.indexOf(al, i + al.length); }
  }
  return spans;
}

/* What git would ship, as {label, bytes} items:
   - every cached path: the INDEX blob (that is what a commit publishes), and the working-tree
     copy as well when it differs from the index (that is what `git add` would publish next);
   - every untracked, not-ignored path: the working-tree copy.
   A tracked submodule (gitlink, mode 160000) is refused: its files are not in this index. */
function git(root, args, input) {
  return execFileSync('git', ['-C', root, ...args], { input, maxBuffer: 1 << 28 });
}

/* Scan every reachable object and every name in every reachable tree. A git failure,
   malformed object or oversized response refuses the scan rather than dropping coverage. */
function* batchCatFile(repo, oids) {
  if (!oids.length) return;
  for (const oid of oids) if (!/^[0-9a-f]{40,64}$/.test(oid)) throw Error('malformed object id');
  const out = git(repo, ['cat-file', '--batch'], oids.join('\n') + '\n');
  let pos = 0;
  for (const oid of oids) {
    const nl = out.indexOf(0x0a, pos);
    if (nl === -1) throw Error(`short cat-file output for ${oid}`);
    const header = out.subarray(pos, nl).toString('ascii');
    const hm = header.match(/^([0-9a-f]+) (\w+) (\d+)$/);
    if (!hm) throw Error(`unexpected cat-file header for ${oid}: ${header}`);
    const size = Number(hm[3]);
    const body = out.subarray(nl + 1, nl + 1 + size);
    if (body.length !== size || out[nl + 1 + size] !== 0x0a) throw Error(`truncated cat-file body for ${oid}`);
    pos = nl + 1 + size + 1;
    yield { oid, type: hm[2], bytes: body };
  }
}

function* historyItems(root) {
  const repo = git(root, ['rev-parse', '--show-toplevel']).toString('utf8').trim();
  const commits = git(repo, ['rev-list', '--all']).toString('ascii').trim().split('\n').filter(Boolean);
  const objects = git(repo, ['rev-list', '--objects', '--all', '--no-object-names']).toString('ascii').trim().split('\n').filter(Boolean);
  const treeNamesCache = new Map();
  for (const { oid, type, bytes } of batchCatFile(repo, commits)) {
    if (type !== 'commit') throw Error('malformed commit');
    const boundary = bytes.indexOf(Buffer.from('\n\n'));
    if (boundary < 0) throw Error('malformed commit');
    yield { rel: '', label: `history:${oid}:message`, bytes: bytes.subarray(boundary + 2), history: true };
    const treeMatch = bytes.subarray(0, boundary).toString('ascii').match(/^tree ([0-9a-f]{40,64})$/m);
    const treeKey = treeMatch ? treeMatch[1] : oid;
    let names = treeNamesCache.get(treeKey);
    if (!names) {
      const entries = git(repo, ['ls-tree', '-r', '-z', '--full-tree', treeKey]);
      names = entries.toString('utf8').split('\0').filter(Boolean).map(entry => {
        const tab = entry.indexOf('\t');
        if (tab < 0) throw Error('malformed tree entry');
        return entry.slice(tab + 1);
      });
      treeNamesCache.set(treeKey, names);
    }
    for (const name of names) {
      yield { rel: name, label: `history:${oid}:filename`, bytes: Buffer.alloc(0), history: true, nameOnly: true };
    }
  }
  for (const { oid, type, bytes } of batchCatFile(repo, objects)) {
    if (type !== 'blob') continue;
    yield { rel: '', label: `history:${oid}:blob`, bytes, history: true };
  }
  const tags = git(repo, ['for-each-ref', '--format=%(refname:strip=2)', 'refs/tags']).toString('utf8').split('\n').filter(Boolean);
  for (const tag of tags) yield { rel: tag, label: 'history:tag', bytes: Buffer.alloc(0), history: true, nameOnly: true };
}

function* gitItems(root) {
  const stage = git(root, ['ls-files', '-z', '--stage']).toString('utf8');
  const cached = [];
  for (const rec of stage.split('\0')) {
    if (!rec) continue;
    const m = rec.match(/^(\d{6}) ([0-9a-f]{40,64}) (\d)\t([\s\S]*)$/);
    if (!m) die(`unreadable index record: ${rec.slice(0, 80)}`);
    const [, mode, oid, , rel] = m;
    if (mode === '160000') die(`tracked submodule at ${rel}: the gate does not descend into submodules. Run it inside the submodule, or pass --all to walk every file under --dir.`);
    cached.push({ oid, rel, link: mode === '120000' });   // a symlink entry ships its TARGET TEXT as the blob; scanned, never followed
  }
  // index blobs, in one batch
  if (cached.length) {
    const out = git(root, ['cat-file', '--batch'], cached.map(c => c.oid).join('\n') + '\n');
    let pos = 0;
    for (const c of cached) {
      const nl = out.indexOf(0x0a, pos);
      if (nl === -1) die(`git cat-file: short output for ${c.rel}`);
      const header = out.subarray(pos, nl).toString('utf8');
      const hm = header.match(/^([0-9a-f]+) (\w+) (\d+)$/);
      if (!hm) die(`git cat-file: unexpected header for ${c.rel}: ${header}`);
      const size = Number(hm[3]);
      const body = out.subarray(nl + 1, nl + 1 + size);
      pos = nl + 1 + size + 1;
      yield { rel: c.rel, label: c.link ? `${c.rel} (index, symlink target)` : `${c.rel} (index)`, bytes: body };
    }
  }
  // working-tree copies that differ from the index
  // --relative: paths relative to --dir, the same coordinate system ls-files uses from there
  const changed = new Set(git(root, ['diff', '--name-only', '-z', '--relative']).toString('utf8').split('\0').filter(Boolean));
  for (const c of cached) {
    if (!changed.has(c.rel)) continue;
    const item = treeItem(root, c.rel, ' (working tree)');
    if (item) yield item;
  }
  // untracked, not ignored
  const others = git(root, ['ls-files', '-z', '--others', '--exclude-standard']).toString('utf8').split('\0').filter(Boolean);
  for (const rel of others) {
    const item = treeItem(root, rel, '');
    if (item) yield item;
  }
}

/* A working-tree entry as scan bytes: a regular file's content, or a symlink's TARGET TEXT
   (readlink, never followed). Anything else is skipped. */
function treeItem(root, rel, suffix) {
  const p = path.join(root, rel);
  // every ancestor of the path must be a real directory inside root: a symlinked parent would
  // make this read a file OUTSIDE the scan root (git itself would not ship that content)
  const parts = rel.split('/'); let cur = root;
  for (let i = 0; i < parts.length - 1; i++) {
    cur = path.join(cur, parts[i]);
    let ds; try { ds = fs.lstatSync(cur); } catch (_) { return null; }
    if (ds.isSymbolicLink() || !ds.isDirectory()) { treeItem.skipped.push(`${rel}${suffix || ' (working tree)'}: parent ${path.relative(root, cur)} is ${ds.isSymbolicLink() ? 'a symlink' : 'not a directory'}`); return null; }
  }
  let st; try { st = fs.lstatSync(p); } catch (_) { return null; }
  if (st.isSymbolicLink()) return { rel, label: `${rel}${suffix || ' (working tree)'} symlink target`, bytes: Buffer.from(fs.readlinkSync(p), 'utf8') };
  if (st.isFile()) return { rel, label: `${rel}${suffix}`, bytes: fs.readFileSync(p) };
  return null;
}

treeItem.skipped = [];

function* walkItems(root) {
  for (const p of walk(root)) {
    const st = fs.lstatSync(p);
    const rel = path.relative(root, p);
    if (st.isSymbolicLink()) yield { rel, label: `${rel} (symlink target)`, bytes: Buffer.from(fs.readlinkSync(p), 'utf8') };
    else yield { rel, label: rel, bytes: fs.readFileSync(p) };
  }
}

/* Does any ancestor (root included) carry .git metadata? Checked without git. */
function hasGitMetadata(root) {
  let dir = root;
  for (;;) {
    if (hasDotGit(dir)) return true;
    const parent = path.dirname(dir);
    if (parent === dir) return false;
    dir = parent;
  }
}

/* true = inside a git work tree; false = git confirmed "not a repository", or git could
   not run AND no .git metadata exists anywhere above. Git failing while .git metadata is
   present is a setup error: a walk over a repo can miss tracked files under skipped
   directories, so the gate refuses rather than degrades. */
function insideGitRepo(root) {
  try {
    const bare = execFileSync('git', ['-C', root, 'rev-parse', '--is-bare-repository'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    if (bare === 'true') die(`${root} is a bare repository: there is no working tree to ship and this gate does not read packed objects. Run it in a checkout.`);
    return execFileSync('git', ['-C', root, 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() === 'true';
  } catch (e) {
    if (e && e.message && /is a bare repository/.test(e.message)) throw e;
    const err = String(e.stderr || e.message || '');
    if (!hasGitMetadata(root)) return false;
    if (e.status === 128 && /not a git repository/i.test(err)) die(`${root} carries .git metadata that git rejects as not a repository (${err.trim().split('\n')[0]}). Repair it, or pass --all to scan every file under --dir.`);
    die(`${root} carries git metadata but git could not run (${err.trim().split('\n')[0] || e.code || 'unknown error'}). Fix git, or pass --all to scan every file under --dir.`);
  }
}

function fileSet(root, all) {
  if (all) return { items: walkItems(root), mode: 'walk' };
  if (insideGitRepo(root)) {
    let items;
    try { items = [...gitItems(root)]; } catch (e) { if (e && e.message && /^(tracked submodule|unreadable index|git cat-file)/.test(e.message)) throw e; die(`git enumeration failed inside a repository: ${e.message}`); }
    return { items, mode: 'git' };
  }
  return { items: walkItems(root), mode: 'walk' };
}

function scan(root, list, listFile, all, history = false) {
  root = fs.realpathSync(root);                         // every caller, self-test included, compares real paths
  const hits = [];
  const scannedPaths = new Set();
  treeItem.skipped = [];
  let files = 0;
  const skipPath = list.real || (listFile ? path.resolve(listFile) : null);
  const set = fileSet(root, all);
  scan.mode = set.mode;
  // The list file is excluded by its exact resolved path, never by its display label, and
  // only as a working-tree copy: if git has it in the INDEX it would ship, so that is exit 2.
  let items = set.items;
  if (history) {
    if (!insideGitRepo(root)) die('--history requires a git work tree');
    try { items = [...items, ...historyItems(root)]; } catch (e) { die(`history enumeration failed: ${e.message}`); }
  }
  const foldedTerms = list.terms.map(fold).filter(Boolean);
  const foldedAllow = list.allow.map(fold).filter(Boolean);
  for (const item of items) {
    if (skipPath && path.resolve(root, item.rel) === skipPath) {
      if (/\(index/.test(item.label)) die(`the forbidden list itself is tracked by git (${item.rel}). It must never ship: run \`git rm --cached ${item.rel}\` and add it to .gitignore.`);
      continue;
    }
    files++;
    let decodedText = null;
    let splitLines = null;
    const getText = () => (decodedText === null ? (decodedText = item.bytes.toString('utf8')) : decodedText);
    const getLines = () => (splitLines === null ? (splitLines = getText().split('\n')) : splitLines);
    if (history) {
      for (const [rule, pattern] of PRIVATE_CLASSES) {
        if (item.rel && pattern.test(item.rel)) hits.push({ file: item.history ? item.label : '(path)', line: 0, rule });
        if (!item.nameOnly && pattern.test(getText())) {
          getLines().forEach((line, n) => {
            if (pattern.test(line)) hits.push({ file: item.history ? item.label : item.rel, line: n + 1, rule });
          });
        }
      }
    }
    // the PATH first: one scan per item, labelled "(path)", never covered by allow spans of the text
    if (foldedTerms.length && (!scannedPaths.has(item.rel) || item.history)) {
      if (!item.history) scannedPaths.add(item.rel);
      if (item.rel) {
        const lower = fold(item.rel);
        const matchedPathTerms = foldedTerms.filter(t => lower.includes(t));
        if (matchedPathTerms.length) {
          const spans = allowedSpans(lower, foldedAllow);
          for (const t of matchedPathTerms) {
            let i = lower.indexOf(t);
            while (i !== -1) {
              if (!spans.some(([x, y]) => i >= x && i + t.length <= y)) hits.push({ file: item.history ? item.label : `${item.rel} (path)`, line: 0, rule: 'P_LIST' });
              i = lower.indexOf(t, i + 1);
            }
          }
        }
      }
    }
    if (!foldedTerms.length || item.nameOnly) continue;
    if (!item.history && isBinary(item.bytes)) continue;
    const fullLower = fold(getText());
    const activeTerms = foldedTerms.filter(t => fullLower.includes(t));
    if (!activeTerms.length) continue;
    getLines().forEach((line, n) => {
      const lower = fold(line);
      let spans = null;
      for (const t of activeTerms) {
        let i = lower.indexOf(t);
        while (i !== -1) {
          spans ||= allowedSpans(lower, foldedAllow);
          const inside = spans.some(([a, b]) => i >= a && i + t.length <= b);
          if (!inside) hits.push({ file: item.label, line: n + 1, rule: 'P_LIST' });
          i = lower.indexOf(t, i + 1);
        }
      }
    });
  }
  return { hits, files, skipped: treeItem.skipped.slice() };
}

function selfTest() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-selftest-'));
  let ok = false;
  try {
    const listFile = path.join(tmp, 'forbidden.txt');
    fs.writeFileSync(listFile, 'Seeded Secret Name\nallow:Copyright Seeded Secret Name Ltd\n');
    fs.writeFileSync(path.join(tmp, 'clean.md'), 'Nothing to see. Copyright Seeded Secret Name Ltd is allowed.\n');
    fs.writeFileSync(path.join(tmp, 'dirty.md'), 'This mentions seeded secret name in prose.\n');
    fs.writeFileSync(path.join(tmp, 'Dockerfile'), 'RUN echo seeded secret name\n');
    fs.writeFileSync(path.join(tmp, 'blob.bin'), Buffer.from([0x73, 0x65, 0x00, 0x65, 0x64]));
    const { hits } = scan(tmp, loadList(listFile), listFile, true);
    const files = hits.map(h => h.file).sort().join(',');
    ok = hits.length === 2 && files === 'Dockerfile,dirty.md';
    console.log(ok ? 'self-test: gate went red on the seeded hits (dirty.md, Dockerfile), green on the allowed string, skipped the binary' : `self-test FAILED: expected hits in Dockerfile and dirty.md only, got ${JSON.stringify(hits)}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  process.exitCode = ok ? 0 : 1;
}

function main() {
  if (arg('--version', false) || arg('-v', false)) {
    // the version lives in the sibling module that is copied with this file; standalone copies say so
    let v = 'unknown (render/onboarding.cjs not beside this file)';
    try { v = require(path.join(__dirname, '..', 'render', 'onboarding.cjs')).VERSION; } catch (_) {}
    process.stdout.write(`agent-personalizer gate ${v}\n`); return;
  }
  if (arg('--help', false) || arg('-h', false)) { const src = fs.readFileSync(__filename, 'utf8'); process.stdout.write(src.slice(src.indexOf('/*') + 2, src.indexOf('*/')).trim() + '\n'); return; }
  if (!!arg('--self-test', false)) return selfTest();
  let root = path.resolve(arg('--dir', path.join(__dirname, '..')));
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) die(`--dir ${root} is not a directory`);
  root = fs.realpathSync(root);                         // same canonical form as the list path, so the exclusion compares like with like
  const listFile = path.resolve(arg('--list', path.join(__dirname, 'forbidden.local.txt')));
  const all = !!arg('--all', false);
  const history = !!arg('--history', false);
  let list;
  if (history && !arg('--list', null)) {
    try { fs.lstatSync(listFile); list = loadList(listFile); }
    catch (e) { if (e.code === 'ENOENT') list = { terms: [], allow: [] }; else die(`cannot inspect private list (${e.code || 'unknown error'})`); }
  } else list = loadList(listFile);
  const redact = text => {
    const clean = redactByFold(text, list.terms);
    return PRIVATE_CLASSES.some(([, pattern]) => pattern.test(clean)) ? '[redacted path]' : clean;
  };
  const { hits, files, skipped } = scan(root, list, listFile, all, history);
  for (const k of skipped) console.log(`skipped  ${redact(k)} (outside the scan root; not read)`);
  if (hits.length) {
    console.log(`GATE FAILED: ${hits.length} hit(s)`);
    for (const h of hits) {
      console.log(`  ${redact(h.file)}${h.line ? ':' + h.line : ''}  ${h.rule}`);
    }
    process.exit(1);
  }
  console.log(`gate clean: 0 hits across ${files} files, text and paths (${scan.mode === 'git' ? 'files git would ship, index blobs included' : 'every file under --dir'}; ${skipped.length} skipped)`);
}

module.exports = { loadList };
if (require.main === module) main();
