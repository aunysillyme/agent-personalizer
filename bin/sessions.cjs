'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { resolveHome, resolveCodexHome, walkRealChain } = require('./home.cjs');
const crypto = require('node:crypto');

const MAX_LINE = 8 * 1024 * 1024;
const MAX_FILE = 64 * 1024 * 1024;
const MAX_META = 1024 * 1024;
const MAX_MEMORIES = 20;
const SOURCES = new Set(['claude-code', 'codex', 'gemini-cli']);
const CONTEXT_HEADERS = ['# AGENTS.md instructions', '# Files mentioned by the user', '# Response annotations', '# Browser comments'];

function bump(state, reason, count = 1) {
  state.skipped[reason] = (state.skipped[reason] || 0) + count;
}

function claudeProjectNames(projectDir) {
  const absolute = path.resolve(projectDir);
  return [...new Set([absolute.replace(/[\\/]/g, '-'), absolute.replace(/[:\\/]/g, '-'), absolute.replace(/[^a-zA-Z0-9]/g, '-'), absolute.replace(/[^a-zA-Z0-9_]/g, '-')])];
}

function belongsToProject(cwd, projectDir) {
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return false;
  const left = process.platform === 'win32' ? path.resolve(projectDir).toLowerCase() : path.resolve(projectDir);
  const right = process.platform === 'win32' ? path.resolve(cwd).toLowerCase() : path.resolve(cwd);
  const relative = path.relative(left, right);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

/* Both sides are compared in NFC and lower case: macOS often stores accents decomposed (NFD),
   which would otherwise let a listed name through. Audit 0.8.0 F2. */
const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const SECRETS = [
  /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/i,
  /sk-[A-Za-z0-9_-]{20,}/,
  /(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]+/,
  /AKIA[A-Z0-9]{16}/,
  /xox[baprs]-[A-Za-z0-9-]+/,
  /AIza[A-Za-z0-9_-]{20,}/,
  /Bearer\s+[A-Za-z0-9._~+\/-]{20,}/i,
  /(?:api[_-]?key|secret|token|password|passwd)["']?\s*[:=]\s*\S{8,}/i
];
const secretMatch = text => SECRETS.some(pattern => pattern.test(String(text).replace(CTRL, '')));
const fold = (text) => String(text).replace(CTRL, '').normalize('NFC').toLowerCase();
const compact = (text) => fold(text).replace(/\s+/g, '');
function compilePrivateTerms(privateTerms) {
  if (!Array.isArray(privateTerms) || !privateTerms.length) return [];
  const out = [];
  for (const raw of privateTerms) {
    if (typeof raw !== 'string') continue;
    const term = fold(raw).trim();
    const tight = compact(raw);
    if (term || tight) out.push({ term, tight });
  }
  return out;
}

function privateMatch(text, terms) {
  if (!terms.length) return false;
  const lower = fold(text);
  const collapsed = lower.replace(/\s+/g, '');
  return terms.some(entry => {
    const { term, tight } = typeof entry === 'string' ? { term: fold(entry).trim(), tight: compact(entry) } : entry;
    return (term && lower.includes(term)) || (tight && collapsed.includes(tight));
  });
}

function cutContextBlocks(text) {
  const tags = /<(\/?)(system-reminder|pasted_content)\b[^>]*>/gi;
  const stack = [];
  let output = '', position = 0, match;
  while ((match = tags.exec(text))) {
    if (!stack.length) output += text.slice(position, match.index);
    const name = match[2].toLowerCase();
    if (match[1]) {
      if (stack[stack.length - 1] === name) stack.pop();
    } else if (!/\/\s*>$/.test(match[0])) stack.push(name);
    position = tags.lastIndex;
  }
  // An unfinished block stays excluded rather than exposing a partial paste.
  if (!stack.length) output += text.slice(position);
  return output;
}

function typedText(items, state) {
  if (!items.length) { bump(state, 'non_typed'); return null; }
  if (secretMatch(items.join('\n')) || secretMatch(items.join(''))) { bump(state, 'secret'); return null; }
  // A private match drops the whole message, including its other text items.
  if (privateMatch(items.join('\n'), state.privateTerms) || privateMatch(items.join(''), state.privateTerms)) { bump(state, 'private_match'); return null; }
  const kept = [];
  for (const item of items) {
    let text = String(item).replace(CTRL, '').trim();
    if (/^<[A-Za-z][A-Za-z0-9_:-]*/.test(text) || CONTEXT_HEADERS.some(prefix => text.startsWith(prefix))) {
      bump(state, 'automation_text');
      continue;
    }
    text = cutContextBlocks(text).replace(CTRL, '').trim();
    if (text) kept.push(text);
  }
  const text = kept.join('\n');
  if (secretMatch(text) || secretMatch(kept.join(''))) { bump(state, 'secret'); return null; }
  if (privateMatch(text, state.privateTerms) || privateMatch(kept.join(''), state.privateTerms)) { bump(state, 'private_match'); return null; }
  if (!text) { bump(state, 'empty_message'); return null; }
  if (text.length > 2000) { bump(state, 'long_message'); return null; }
  return text;
}

function textItems(content, type) {
  if (typeof content === 'string') return [content];
  if (!Array.isArray(content)) return [];
  return content.filter(item => item && typeof item === 'object' && item.type === type && typeof item.text === 'string').map(item => item.text);
}

function geminiMessageItems(content) {
  if (typeof content === 'string') return [content];
  if (!Array.isArray(content)) return [];
  return content.flatMap(item => {
    if (typeof item === 'string') return [item];
    if (item && typeof item === 'object' && typeof item.text === 'string' && (!item.type || item.type === 'text')) return [item.text];
    return [];
  });
}

async function statPath(file, kind, state, count = false) {
  if (count) state.filesChecked += 1;
  try {
    const stat = await fs.promises.lstat(file);
    if (stat.isSymbolicLink()) { bump(state, 'symlink'); return null; }
    if ((kind === 'directory' && !stat.isDirectory()) || (kind === 'file' && !stat.isFile())) {
      bump(state, 'non_regular');
      return null;
    }
    return stat;
  } catch (error) {
    if (error.code !== 'ENOENT') bump(state, 'unreadable');
    return null;
  }
}

async function children(dir, state) {
  if (!await statPath(dir, 'directory', state)) return [];
  try { return (await fs.promises.readdir(dir)).sort(); }
  catch { bump(state, 'unreadable'); return []; }
}

async function candidate(file, source, project, format, state) {
  const stat = await statPath(file, 'file', state, true);
  if (stat) state.candidates.push({ file, source, project, format, mtimeMs: stat.mtimeMs });
}

// Streamed bounded read for small metadata files (projects.json, .project_root) without counting as a session file.
async function readSmallMeta(file, state) {
  const relative = path.relative(state.home, file);
  if (relative.startsWith(`..${path.sep}`) || relative === '..' || path.isAbsolute(relative)) return null;
  let current = state.home;
  if (!await statPath(current, 'directory', state)) return null;
  for (const name of relative.split(path.sep).slice(0, -1)) {
    current = path.join(current, name);
    if (!await statPath(current, 'directory', state)) return null;
  }
  const before = await statPath(file, 'file', state);
  if (!before || before.size > MAX_META) return null;
  try {
    const handle = await fs.promises.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
      const after = await handle.stat();
      if (!after.isFile() || before.ino !== after.ino || before.dev !== after.dev || after.size > MAX_META) return null;
      const chunks = [];
      let total = 0;
      const stream = handle.createReadStream({ autoClose: false, highWaterMark: 16 * 1024, start: 0, end: MAX_META - 1 });
      for await (const chunk of stream) {
        total += chunk.length;
        if (total > MAX_META) return null;
        chunks.push(chunk);
      }
      return Buffer.concat(chunks, total).toString('utf8');
    } finally { await handle.close(); }
  } catch { return null; }
}

async function geminiProjectDirs(app, tmp, state) {
  const slugs = new Set([state.geminiProjectHash]);
  const registries = [...new Set([path.join(app, 'projects.json'), path.join(state.home, '.gemini', 'projects.json')])];
  for (const regFile of registries) {
    const registryText = await readSmallMeta(regFile, state);
    if (!registryText) continue;
    try {
      const parsed = JSON.parse(registryText);
      if (parsed && typeof parsed === 'object' && parsed.projects && typeof parsed.projects === 'object' && !Array.isArray(parsed.projects)) {
        for (const [registeredPath, slug] of Object.entries(parsed.projects)) {
          if (typeof slug === 'string' && slug && !slug.includes('/') && !slug.includes('\\') && slug !== '.' && slug !== '..' && belongsToProject(registeredPath, state.projectDir)) {
            slugs.add(slug);
          }
        }
      }
    } catch { /* ignore malformed registry */ }
  }
  for (const name of await children(tmp, state)) {
    if (slugs.has(name)) continue;
    const marker = await readSmallMeta(path.join(tmp, name, '.project_root'), state);
    if (marker && belongsToProject(marker.trim(), state.projectDir)) slugs.add(name);
  }
  return [...slugs];
}

async function collectMemoryDir(dir, state) {
  for (const name of await children(dir, state)) {
    if (!name.endsWith('.md')) continue;
    const file = path.join(dir, name);
    const stat = await statPath(file, 'file', state, true);
    if (stat) state.memoryFiles.push({ file, mtimeMs: stat.mtimeMs });
  }
}

async function discover(home, sources, state) {
  if (!await statPath(home, 'directory', state)) return;
  if (sources.has('claude-code')) {
    const app = path.join(home, '.claude');
    if (await statPath(app, 'directory', state)) {
      const projects = path.join(app, 'projects');
      if (await statPath(projects, 'directory', state)) {
        const projectNames = state.allProjects ? await children(projects, state) : claudeProjectNames(state.projectDir);
        for (const project of projectNames) {
          const dir = path.join(projects, project);
          if (!await statPath(dir, 'directory', state)) continue;
          for (const name of await children(dir, state)) {
            if (name.endsWith('.jsonl')) await candidate(path.join(dir, name), 'claude-code', project, 'claude', state);
          }
        }
      }
    }
  }
  if (sources.has('codex')) {
    let app = state.codexHome || path.join(home, '.codex');
    let chainOk = true;
    if (app !== path.join(home, '.codex')) {
      try {
        const chain = walkRealChain(app, { allowDarwinRootLink: true, action: 'skipped' });
        if (chain.missingDirs.length) chainOk = false;
        else app = chain.dir;
      } catch (err) {
        bump(state, /is a symlink/.test(err.message) ? 'symlink' : 'non_regular');
        chainOk = false;
      }
    }
    if (chainOk && await statPath(app, 'directory', state)) {
      async function walk(dir) {
        for (const name of await children(dir, state)) {
          const file = path.join(dir, name);
          const stat = await statPath(file, null, state);
          if (!stat) continue;
          if (stat.isDirectory()) await walk(file);
          else if (name.startsWith('rollout-') && name.endsWith('.jsonl')) await candidate(file, 'codex', path.basename(dir), 'codex', state);
          else if (!stat.isFile()) bump(state, 'non_regular');
        }
      }
      await walk(path.join(app, 'sessions'));
      await collectMemoryDir(path.join(app, 'memories'), state);
      const memoriesV2 = path.join(app, 'memories_v2');
      if (await statPath(memoriesV2, 'directory', state)) {
        await collectMemoryDir(memoriesV2, state);
        await collectMemoryDir(path.join(memoriesV2, 'rollout_summaries'), state);
      }
    }
  }
  if (sources.has('gemini-cli')) {
    const geminiRoots = [path.join(home, '.gemini')];
    const cacheRoot = path.join(home, '.cache');
    if (await statPath(cacheRoot, 'directory', state)) geminiRoots.push(path.join(cacheRoot, '.gemini'));
    for (const app of geminiRoots) {
      if (!await statPath(app, 'directory', state)) continue;
      const tmp = path.join(app, 'tmp');
      if (!await statPath(tmp, 'directory', state)) continue;
      const projects = state.allProjects ? await children(tmp, state) : await geminiProjectDirs(app, tmp, state);
      for (const project of projects) {
        const dir = path.join(tmp, project);
        if (!await statPath(dir, 'directory', state)) continue;
        for (const name of await children(path.join(dir, 'chats'), state)) {
          if (name.startsWith('session-') && name.endsWith('.jsonl')) await candidate(path.join(dir, 'chats', name), 'gemini-cli', project, 'gemini', state);
          else if (name.startsWith('session-') && name.endsWith('.json')) await candidate(path.join(dir, 'chats', name), 'gemini-cli', project, 'gemini-json', state);
        }
        const logs = path.join(dir, 'logs.json');
        try {
          await fs.promises.lstat(logs);
          await candidate(logs, 'gemini-cli', project, 'gemini-logs', state);
        } catch (error) { if (error.code !== 'ENOENT') bump(state, 'unreadable'); }
      }
    }
  }
}

async function safeOpen(file, state) {
  // Recheck each path within HOME (or active CODEX_HOME) immediately before opening to catch replaced links.
  let codexRoot = null;
  if (state.codexHome && state.codexHome !== path.join(state.home, '.codex')) {
    try {
      const chain = walkRealChain(state.codexHome, { allowDarwinRootLink: true, action: 'skipped' });
      if (!chain.missingDirs.length) codexRoot = chain.dir;
    } catch { return null; }
  }
  const roots = codexRoot ? [codexRoot, state.home] : [state.home];
  let baseRoot = null, relative = null;
  for (const candidateRoot of roots) {
    const rel = path.relative(candidateRoot, file);
    if (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel)) {
      baseRoot = candidateRoot;
      relative = rel;
      break;
    }
  }
  if (!baseRoot) return null;
  let current = baseRoot;
  if (!await statPath(current, 'directory', state)) return null;
  const parts = relative.split(path.sep);
  for (const name of parts.slice(0, -1)) {
    current = path.join(current, name);
    if (!await statPath(current, 'directory', state)) return null;
  }
  const before = await statPath(file, 'file', state);
  if (!before) return null;
  try {
    const handle = await fs.promises.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    const after = await handle.stat();
    if (!after.isFile() || before.ino !== after.ino || before.dev !== after.dev) {
      await handle.close();
      bump(state, 'non_regular');
      return null;
    }
    state.filesRead.push(file);
    if (after.size > MAX_FILE) bump(state, 'file_limit');
    return handle;
  } catch { bump(state, 'unreadable'); return null; }
}

async function scanLines(file, state, onLine) {
  const handle = await safeOpen(file, state);
  if (!handle) return false;
  let fragments = [], length = 0, oversize = false, stopped = false;
  function line() {
    if (!oversize && length && onLine(Buffer.concat(fragments, length).toString('utf8')) === false) stopped = true;
    fragments = []; length = 0; oversize = false;
  }
  try {
    const stream = handle.createReadStream({ autoClose: false, highWaterMark: 64 * 1024, start: 0, end: MAX_FILE - 1 });
    for await (const chunk of stream) {
      if (stopped) break;
      let start = 0;
      for (let end = chunk.indexOf(10); ; end = chunk.indexOf(10, start)) {
        const stop = end === -1 ? chunk.length : end;
        if (!oversize && stop > start) {
          length += stop - start;
          if (length > MAX_LINE) { oversize = true; fragments = []; bump(state, 'oversize_line'); }
          else fragments.push(chunk.subarray(start, stop));
        }
        if (end === -1) break;
        line();
        if (stopped) break;
        start = end + 1;
      }
      if (stopped) break;
    }
    // A capped file's partial final record is not a complete JSON line.
    if (!stopped) {
      const stat = await handle.stat();
      if (stat.size <= MAX_FILE) line();
    }
    return true;
  } catch { bump(state, 'unreadable'); return false; }
  finally { await handle.close(); }
}

function parsedLine(line, state) {
  try {
    const record = JSON.parse(line);
    if (!record || Array.isArray(record) || typeof record !== 'object') { bump(state, 'unknown_format'); return null; }
    return record;
  } catch { bump(state, 'malformed_line'); return null; }
}

function baseSession(file) {
  return { source: file.source, date: new Date(file.mtimeMs).toISOString(), project: file.project, sessionId: path.basename(file.file), file: file.file, mtimeMs: file.mtimeMs, timestampMs: null, messages: [] };
}

function messageTimestamp(session, timestamp) {
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;
  let parsed = NaN;
  if (typeof timestamp === 'string' && iso.test(timestamp)) {
    const calendar = new Date(`${timestamp.slice(0, 10)}T00:00:00Z`);
    if (Number.isFinite(calendar.getTime()) && calendar.toISOString().slice(0, 10) === timestamp.slice(0, 10)) parsed = Date.parse(timestamp);
  } else if (typeof timestamp === 'number' && timestamp >= 1e11) parsed = new Date(timestamp).getTime();
  const time = Math.min(parsed, session.mtimeMs);
  if (Number.isFinite(time) && (session.timestampMs === null || time > session.timestampMs)) {
    session.timestampMs = time;
    session.date = new Date(time).toISOString();
  }
}

async function readClaude(file, state) {
  const session = baseSession(file);
  if (!state.allProjects) session.project = path.basename(state.projectDir);
  let known = false, automation = false, sessionCwd = null;
  const ok = await scanLines(file.file, state, line => {
    const record = parsedLine(line, state);
    if (!record) return;
    if (typeof record.cwd === 'string') sessionCwd = record.cwd;
    if (typeof record.entrypoint === 'string' && record.entrypoint.startsWith('sdk')) automation = true;
    if (record.type === 'user' || record.type === 'assistant') messageTimestamp(session, record.timestamp);
    if (record.type !== 'user') return;
    known = true;
    if (!state.allProjects && !belongsToProject(sessionCwd, state.projectDir)) {
      bump(state, typeof sessionCwd === 'string' ? 'other_project' : 'project_unknown');
      return;
    }
    if (record.isMeta || record.isSidechain || record.isCompactSummary || record.isVisibleInTranscriptOnly) { bump(state, 'non_typed'); return; }
    if (typeof record.sessionId === 'string') session.sessionId = record.sessionId;
    const text = typedText(textItems(record.message && record.message.content, 'text'), state);
    if (text) session.messages.push(text);
  });
  if (!ok) return [];
  if (automation) { bump(state, 'automation_session'); return []; }
  if (!known) bump(state, 'unknown_format');
  return session.messages.length ? [session] : [];
}

async function readCodex(file, state) {
  const session = baseSession(file);
  let known = false, automation = false, projectMatches = state.allProjects;
  const ok = await scanLines(file.file, state, line => {
    const record = parsedLine(line, state);
    if (!record) return;
    if (record.type === 'session_meta' && record.payload && typeof record.payload === 'object') {
      known = true;
      const meta = record.payload;
      if (meta.source === 'exec' || (meta.source && typeof meta.source === 'object' && Object.prototype.hasOwnProperty.call(meta.source, 'subagent'))) automation = true;
      if (typeof meta.id === 'string') session.sessionId = meta.id;
      if (!state.allProjects) {
        projectMatches = belongsToProject(meta.cwd, state.projectDir);
        if (!projectMatches) {
          bump(state, typeof meta.cwd === 'string' ? 'other_project' : 'project_unknown');
          return false;
        }
      }
      if (typeof meta.cwd === 'string') session.project = path.basename(meta.cwd);
      return;
    }
    if (record.type !== 'response_item' || !record.payload || record.payload.type !== 'message') return;
    messageTimestamp(session, record.timestamp);
    if (record.payload.role !== 'user') return;
    known = true;
    if (!projectMatches) {
      if (!state.allProjects) bump(state, 'project_unknown');
      if (!state.allProjects) return false;
      return;
    }
    const text = typedText(textItems(record.payload.content, 'input_text'), state);
    if (text) session.messages.push(text);
  });
  if (!ok) return [];
  if (automation) { bump(state, 'automation_session'); return []; }
  if (!known) bump(state, 'unknown_format');
  if (!projectMatches) return [];
  return session.messages.length ? [session] : [];
}

function finalizeGeminiMessages(session, messages, state) {
  for (const message of messages) {
    if (!message || typeof message !== 'object') continue;
    messageTimestamp(session, message.timestamp);
    if (message.type !== 'user') continue;
    const text = typedText(geminiMessageItems(message.content), state);
    if (text) session.messages.push(text);
  }
}

async function readGemini(file, state) {
  const session = baseSession(file);
  let known = false, automation = false;
  const byId = new Map();
  const putMessage = message => {
    if (!message || typeof message !== 'object') return;
    const key = typeof message.id === 'string' && message.id ? message.id : Symbol();
    byId.set(key, message);
  };
  const ok = await scanLines(file.file, state, line => {
    const record = parsedLine(line, state);
    if (!record) return;
    if (typeof record.sessionId === 'string') { session.sessionId = record.sessionId; known = true; }
    if (record.kind === 'subagent') { automation = true; known = true; }
    if (typeof record.startTime === 'string') messageTimestamp(session, record.startTime);
    if (typeof record.lastUpdated === 'string') messageTimestamp(session, record.lastUpdated);
    if (record.$set && typeof record.$set === 'object' && !Array.isArray(record.$set)) {
      known = true;
      if (typeof record.$set.sessionId === 'string') session.sessionId = record.$set.sessionId;
      if (record.$set.kind === 'subagent') automation = true;
      if (typeof record.$set.lastUpdated === 'string') messageTimestamp(session, record.$set.lastUpdated);
      if (Object.prototype.hasOwnProperty.call(record.$set, 'messages')) {
        if (Array.isArray(record.$set.messages)) {
          byId.clear();
          for (const msg of record.$set.messages) putMessage(msg);
        } else bump(state, 'unknown_format');
      }
      return;
    }
    if (typeof record.$rewindTo === 'string') {
      known = true;
      if (!byId.has(record.$rewindTo)) byId.clear();
      else {
        let drop = false;
        for (const key of [...byId.keys()]) {
          if (key === record.$rewindTo) drop = true;
          if (drop) byId.delete(key);
        }
      }
      return;
    }
    if (record.$patch && typeof record.$patch === 'object' && !Array.isArray(record.$patch)) {
      known = true;
      const patch = record.$patch;
      const updates = Array.isArray(patch.updates) ? patch.updates : (typeof patch.id === 'string' ? [patch] : []);
      for (const u of updates) {
        if (!u || typeof u !== 'object' || typeof u.id !== 'string' || !byId.has(u.id)) continue;
        const current = byId.get(u.id);
        const next = { ...current };
        if (Object.prototype.hasOwnProperty.call(u, 'content')) next.content = u.content;
        if (Object.prototype.hasOwnProperty.call(u, 'displayContent')) next.displayContent = u.displayContent;
        byId.set(u.id, next);
      }
      if (Array.isArray(patch.removeIds)) {
        for (const id of patch.removeIds) if (typeof id === 'string') byId.delete(id);
      }
      if (Array.isArray(patch.orderIds)) {
        const reordered = new Map();
        for (const id of patch.orderIds) if (typeof id === 'string' && byId.has(id)) reordered.set(id, byId.get(id));
        for (const [k, v] of byId.entries()) if (!reordered.has(k)) reordered.set(k, v);
        byId.clear();
        for (const [k, v] of reordered.entries()) byId.set(k, v);
      }
      return;
    }
    if (typeof record.type === 'string' && ['user', 'gemini', 'assistant', 'info', 'error', 'warning'].includes(record.type)) {
      known = true;
      putMessage(record);
    }
  });
  if (!ok) return [];
  if (automation) { bump(state, 'automation_session'); return []; }
  finalizeGeminiMessages(session, byId.values(), state);
  if (!known) bump(state, 'unknown_format');
  return session.messages.length ? [session] : [];
}

async function readGeminiJson(file, state) {
  const session = baseSession(file);
  const lines = [];
  const ok = await scanLines(file.file, state, line => { lines.push(line); });
  if (!ok) return [];
  let record;
  try { record = JSON.parse(lines.join('\n')); }
  catch { bump(state, 'malformed_line'); return []; }
  if (!record || Array.isArray(record) || typeof record !== 'object') { bump(state, 'unknown_format'); return []; }
  if (record.kind === 'subagent') { bump(state, 'automation_session'); return []; }
  const known = typeof record.sessionId === 'string' || Array.isArray(record.messages);
  if (!known) { bump(state, 'unknown_format'); return []; }
  if (typeof record.sessionId === 'string') session.sessionId = record.sessionId;
  if (typeof record.startTime === 'string') messageTimestamp(session, record.startTime);
  if (typeof record.lastUpdated === 'string') messageTimestamp(session, record.lastUpdated);
  if (Array.isArray(record.messages)) finalizeGeminiMessages(session, record.messages, state);
  return session.messages.length ? [session] : [];
}

async function readGeminiLogs(file, state) {
  const grouped = new Map();
  // Old logs are JSON arrays. Frame one entry at a time instead of buffering the array.
  let entry = '', entryBytes = 0, depth = 0, quoted = false, escaped = false, oversize = false, started = false, finished = false, invalid = false;
  function accept() {
    if (oversize) { bump(state, 'oversize_line'); return; }
    const record = parsedLine(entry, state);
    if (!record || !['user', 'gemini', 'assistant'].includes(record.type)) return;
    if (typeof record.sessionId !== 'string' || (record.type === 'user' && typeof record.message !== 'string')) { bump(state, 'unknown_format'); return; }
    if (!grouped.has(record.sessionId)) {
      const session = baseSession(file);
      session.sessionId = record.sessionId;
      grouped.set(record.sessionId, session);
    }
    const session = grouped.get(record.sessionId);
    messageTimestamp(session, record.timestamp);
    if (record.type === 'user') {
      const text = typedText([record.message], state);
      if (text) session.messages.push(text);
    }
  }
  const ok = await scanLines(file.file, state, line => {
    for (const character of `${line}\n`) {
      if (!started) {
        if (/\s/.test(character)) continue;
        if (character !== '[') { invalid = true; return; }
        started = true;
        continue;
      }
      if (invalid) return;
      if (!depth) {
        if (/\s/.test(character) || character === ',') continue;
        if (character === ']') { finished = true; continue; }
        if (finished || character !== '{') { invalid = true; return; }
        depth = 1; entry = '{'; entryBytes = 1; quoted = false; escaped = false; oversize = false;
        continue;
      }
      if (!oversize) {
        entryBytes += Buffer.byteLength(character, 'utf8');
        entry += character;
        if (entryBytes > MAX_LINE) { oversize = true; entry = ''; }
      }
      if (quoted) {
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === '"') quoted = false;
      } else if (character === '"') quoted = true;
      else if (character === '{' || character === '[') depth += 1;
      else if (character === '}' || character === ']') {
        depth -= 1;
        if (!depth) accept();
      }
    }
  });
  if (!ok) return [];
  if (!started || invalid) { bump(state, 'unknown_format'); return []; }
  if (!finished || depth) bump(state, 'malformed_line');
  return [...grouped.values()].filter(session => session.messages.length);
}

async function readMemory(file, state) {
  const lines = [];
  if (!await scanLines(file.file, state, line => lines.push(line))) return null;
  const text = lines.join('\n').replace(CTRL, '').trim();
  if (!text) return null;
  if (secretMatch(text)) { bump(state, 'secret'); return null; }
  if (privateMatch(text, state.privateTerms)) { bump(state, 'private_match'); return null; }
  if (text.length > 2000) { bump(state, 'long_message'); return null; }
  return { file: file.file, text, date: new Date(file.mtimeMs).toISOString() };
}

async function readSessions({ home, codexHome, projectDir = process.cwd(), allProjects = false, sources = [], limit = 20, privateTerms = [] } = {}) {
  const selectedSources = new Set(Array.isArray(sources) ? sources.filter(source => SOURCES.has(source)) : []);
  const maximum = Number.isInteger(limit) && limit >= 0 ? Math.min(limit, 20) : 20;
  projectDir = path.resolve(projectDir);
  const resolvedHome = path.resolve(resolveHome(home));
  const resolvedCodexHome = codexHome !== undefined
    ? path.resolve(resolveCodexHome(resolvedHome, codexHome))
    : (home === undefined ? path.resolve(resolveCodexHome(resolvedHome)) : path.join(resolvedHome, '.codex'));
  const state = {
    home: resolvedHome, codexHome: resolvedCodexHome, projectDir, allProjects,
    geminiProjectHash: crypto.createHash('sha256').update(projectDir).digest('hex'),
    candidates: [], memoryFiles: [], filesRead: [], filesChecked: 0, skipped: {},
    privateTerms: compilePrivateTerms(privateTerms)
  };
  await discover(state.home, selectedSources, state);
  state.candidates.sort((a, b) => b.mtimeMs - a.mtimeMs || a.file.localeCompare(b.file));
  const sessions = [], geminiSessions = new Map();
  // Multiple Gemini files can contribute to the same session, including its fallback timestamp.
  // Keep that full merge; independent sessions admit an mtime bound.
  const bounded = state.candidates.filter(file => file.source === 'gemini-cli').length < 2;
  const sortKey = session => session.timestampMs ?? session.mtimeMs;
  const compare = (a, b) => sortKey(b) - sortKey(a) || a.file.localeCompare(b.file) || a.sessionId.localeCompare(b.sessionId);
  const readers = { claude: readClaude, codex: readCodex, gemini: readGemini, 'gemini-json': readGeminiJson, 'gemini-logs': readGeminiLogs };
  for (const file of state.candidates) {
    if (!maximum) break;
    if (bounded && sessions.length === maximum && file.mtimeMs < sortKey(sessions[maximum - 1])) break;
    const found = await readers[file.format](file, state);
    for (const session of found) {
      if (session.source === 'gemini-cli' && geminiSessions.has(session.sessionId)) {
        const existing = geminiSessions.get(session.sessionId);
        if (session.timestampMs !== null) messageTimestamp(existing, session.timestampMs);
        for (const text of session.messages) {
          if (existing.messages.includes(text)) bump(state, 'duplicate_message');
          else existing.messages.push(text);
        }
      } else {
        if (session.source === 'gemini-cli') geminiSessions.set(session.sessionId, session);
        sessions.push(session);
      }
    }
    sessions.sort(compare);
    if (bounded) for (const session of sessions.splice(maximum)) {
      if (session.source === 'gemini-cli') geminiSessions.delete(session.sessionId);
    }
  }
  const memories = [];
  state.memoryFiles.sort((a, b) => b.mtimeMs - a.mtimeMs || a.file.localeCompare(b.file));
  for (const file of state.memoryFiles.slice(MAX_MEMORIES)) bump(state, 'memory_limit');
  for (const file of state.memoryFiles.slice(0, MAX_MEMORIES)) {
    const memory = await readMemory(file, state);
    if (memory) memories.push(memory);
  }
  return { sessions: sessions.slice(0, maximum), memories, filesRead: state.filesRead, filesChecked: state.filesChecked, skipped: state.skipped };
}

module.exports = { readSessions };
