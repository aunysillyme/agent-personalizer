'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { readSessions } = require('../bin/sessions.cjs');

const root = path.resolve(__dirname, '..');
const cli = path.join(root, 'bin/agent-personalizer.js');
const gate = path.join(root, 'check/gate.cjs');

async function main() {
  // 1. Metadata parity: description <= 160 chars & matches set.json; homepage points to product site; REPO_SETTINGS.md not packed.
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const setJson = JSON.parse(fs.readFileSync(path.join(root, '.repo-build/set.json'), 'utf8'));
  const apRow = setJson.rows.find(row => row.name === 'agent-personalizer');
  assert(apRow, 'agent-personalizer row present in .repo-build/set.json');
  assert(pkg.description.length <= 160, `package.json description exceeds 160 chars (${pkg.description.length})`);
  assert.equal(pkg.description, apRow.line, 'package.json description matches set.json line');
  assert.equal(pkg.homepage, 'https://agent-personalizer.aunysillyme.dev', 'package.json homepage points to product site');
  assert(pkg.keywords.includes('hermes-agent') && pkg.keywords.includes('agent-skills') && !pkg.keywords.includes('dynamic-instructions'));
  assert(!pkg.files.includes('REPO_SETTINGS.md'), 'REPO_SETTINGS.md stays out of npm tarball');
  assert(fs.existsSync(path.join(root, 'REPO_SETTINGS.md')), 'REPO_SETTINGS.md exists in repo');

  // 2. Prose hygiene: zero em dashes across modified docs and metadata.
  for (const rel of ['README.md', 'llms.txt', 'REPO_SETTINGS.md', 'CHANGELOG.md', 'docs/paste-guide.md', 'skills/agent-personalizer/SKILL.md']) {
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    assert(!text.includes('\u2014'), `Unexpected em dash in ${rel}`);
  }

  // 3. Repository --history scan exits 0 cleanly (no false positive on scripts/record-demo.sh).
  const hist = spawnSync(process.execPath, [gate, '--dir', root, '--history'], { encoding: 'utf8' });
  assert.equal(hist.status, 0, `gate --history failed on repo:\n${hist.stdout}${hist.stderr}`);
  assert.match(hist.stdout, /gate clean: 0 hits/);

  // 4. Gemini SessionStart hook works in-process and exits 1 cleanly when node is absent from PATH.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-audit-nov28-'));
  try {
    const proj = path.join(tmp, 'proj');
    const installOut = spawnSync(process.execPath, [cli, '--dir', proj, '--ai', 'gemini', '--level', '3', '--yes', '--defaults'], {
      encoding: 'utf8',
      env: { ...process.env, HOME: tmp, USERPROFILE: tmp }
    });
    assert.equal(installOut.status, 0, installOut.stdout + installOut.stderr);
    const hookScript = path.join(proj, 'hooks/gemini-cli/session-start.sh');
    const okHook = spawnSync('sh', [hookScript], { cwd: proj, encoding: 'utf8' });
    assert.equal(okHook.status, 0, okHook.stderr);
    const parsed = JSON.parse(okHook.stdout);
    assert.equal(parsed.hookSpecificOutput.hookEventName, 'SessionStart');
    assert(parsed.hookSpecificOutput.additionalContext.includes('Session-start contract for gemini'));

    // Missing node on PATH exits 1 with explanatory stderr.
    const binDir = path.join(tmp, 'empty-bin');
    fs.mkdirSync(binDir);
    for (const util of ['dirname', 'cd']) {
      for (const candidate of ['/usr/bin/' + util, '/bin/' + util]) {
        if (fs.existsSync(candidate)) { fs.symlinkSync(candidate, path.join(binDir, util)); break; }
      }
    }
    const noNode = spawnSync('/bin/sh', [hookScript], { cwd: proj, encoding: 'utf8', env: { PATH: binDir } });
    assert.equal(noNode.status, 1, `expected exit 1 without node, got ${noNode.status}: ${noNode.stderr}`);
    assert.match(noNode.stderr, /node not found; session-start contract NOT injected/);

    // 5. Sessions precompiled privateTerms still filters NFD and whitespace-split terms while fast-pathing empty lists.
    const sessHome = path.join(tmp, 'sess-home');
    const sessProj = path.join(tmp, 'sess-proj');
    fs.mkdirSync(sessProj, { recursive: true });
    const claudeSlug = path.resolve(sessProj).replace(/[^a-zA-Z0-9]/g, '-');
    const sessionFile = path.join(sessHome, '.claude/projects', claudeSlug, 's1.jsonl');
    fs.mkdirSync(path.dirname(sessionFile), { recursive: true });
    fs.writeFileSync(sessionFile, [
      JSON.stringify({ type: 'user', cwd: sessProj, timestamp: '2026-11-20T10:00:00Z', message: { content: 'Keep replies concise.' } }),
      JSON.stringify({ type: 'user', cwd: sessProj, timestamp: '2026-11-20T10:01:00Z', message: { content: 'Ask Rene\u0301e first.' } }),
    ].join('\n') + '\n');
    const filtered = await readSessions({ home: sessHome, projectDir: sessProj, sources: ['claude-code'], privateTerms: ['Ren\u00e9e'] });
    assert.equal(filtered.sessions.length, 1);
    assert.deepEqual(filtered.sessions[0].messages, ['Keep replies concise.']);
    assert.equal(filtered.skipped.private_match, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log('PASS audit 2026-11-28: metadata parity, clean repo history scan, in-process Gemini hook and session filter');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
