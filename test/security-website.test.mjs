import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderMarkdown, markdownTwin, buildSite } from '../website/build.mjs';
import { decodeAttr } from '../website/check.mjs';
import { visibleText } from '../website/facts.mjs';

const nested = '<scr<script>x</script>ipt>alert(1)</script>';
assert.doesNotMatch(renderMarkdown(nested), /alert\(1\)|<script\b/i);
assert.doesNotMatch(renderMarkdown('<!<!-- inner -->-- hidden -->visible'), /hidden/);
assert.equal(visibleText('<scr<script>x</script>ipt>hidden</script>visible'), 'visible');
assert.doesNotMatch(markdownTwin('<main><scr<script>ipt>hidden</script>visible</main>', { route: '/' }), /<script/i);

// Single-pass attribute entity decoding must never double-unescape &amp;quot; or &amp;lt;.
assert.equal(decodeAttr('&amp;quot;safe&amp;lt;tag&amp;gt;&amp;#39;'), '&quot;safe&lt;tag&gt;&#39;');
assert.equal(decodeAttr('A &amp; B &quot;C&quot; &#39;D&#39; &lt;E&gt;'), 'A & B "C" \'D\' <E>');

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-site-test-'));
try {
  buildSite({ outDir, live: true });
  const robots = fs.readFileSync(path.join(outDir, 'robots.txt'), 'utf8');
  for (const bot of ['OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot', 'Googlebot', 'Bingbot']) {
    assert.match(robots, new RegExp(`^User-agent: ${bot}$`, 'm'));
  }
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}

console.log('PASS security: nested tags, single-pass entity decoding and live robots directives verified');
