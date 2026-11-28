#!/bin/sh
# Gemini CLI SessionStart hook: injects the rendered session-start contract as JSON additionalContext.
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
if ! command -v node >/dev/null 2>&1; then
  echo "[agent-personalizer] node not found; session-start contract NOT injected. Rules remain reachable through GEMINI.md pointers." >&2
  exit 1
fi
exec node -e '
const path = require("path");
const root = process.argv[1];
const chunks = [];
const origWrite = process.stdout.write.bind(process.stdout);
process.stdout.write = (chunk, encoding) => {
  chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), typeof encoding === "string" ? encoding : "utf8"));
  return true;
};
process.argv = [process.execPath, path.join(root, "render/render.cjs"), "--dir", root, "--contract", "--contract-target", "gemini"];
try {
  require(path.join(root, "render/render.cjs")).main();
} finally {
  process.stdout.write = origWrite;
}
const text = Buffer.concat(chunks).toString("utf8");
process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } }) + "\n");
' "$ROOT"
