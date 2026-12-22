import test from 'node:test';
import assert from 'node:assert/strict';
import { generateQrMatrix, renderQrSvg } from '../src/qr.js';

test('generateQrMatrix produces deterministic valid matrices across versions', () => {
  const cases = [
    ['HELLO', 1],
    ['https://lihis123.github.io/ballllllls/', 3],
    ['https://lihis123.github.io/ballllllls/?room=ABCD', 3],
    ['https://example.com/' + 'a'.repeat(110), 7],
  ];
  for (const [text, expectedMinVersion] of cases) {
    const a = generateQrMatrix(text);
    const b = generateQrMatrix(text);
    assert.deepEqual(a, b);
    assert.ok(a.version >= expectedMinVersion, `${text} version ${a.version} < ${expectedMinVersion}`);
    assert.equal(a.size, 17 + a.version * 4);
    assert.equal(a.modules.length, a.size);
    // Top-left finder corners must be dark
    assert.equal(a.modules[0][0], true);
    assert.equal(a.modules[0][6], true);
    assert.equal(a.modules[6][0], true);
    assert.equal(a.modules[6][6], true);
    // Dark module at (4*v + 9, 8)
    assert.equal(a.modules[4 * a.version + 9][8], true);
  }
});

test('renderQrSvg returns crisp accessible SVG with quiet zone', () => {
  const url = 'https://lihis123.github.io/ballllllls/';
  const svg = renderQrSvg(url, { border: 4 });
  assert.match(svg, /^<svg role="img" aria-label="/);
  assert.match(svg, /shape-rendering="crispEdges"/);
  assert.match(svg, /fill="#ffffff"/);
  assert.match(svg, /fill="#000000"/);
  assert.match(svg, /viewBox="0 0 37 37"/);
});
