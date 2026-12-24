const assert = require('node:assert/strict');
const { test } = require('node:test');
const { encodeWidgetSetText } = require('../dist/net/protocol/ClientProtocol');

/** The text as the client reads it: CP1252, ending at the first zero byte. */
function shown(text) {
  const bytes = encodeWidgetSetText(1, text);
  const start = bytes.length - Buffer.from(encodeWidgetSetText(1, '')).length;
  const body = bytes.subarray(bytes.length - 1 - start, bytes.length - 1);
  assert.equal(body.includes(0), false, 'the text holds no early terminator');
  return new TextDecoder('windows-1252').decode(body);
}

// The dialogue font (497) has no picture and no width for these, so they are sent as characters it has.
test('dashes, curly quotes and the ellipsis reach the client as plain ones', () => {
  assert.equal(shown('Movario’s notes — page 1'), "Movario's notes - page 1");
  assert.equal(shown('level 1–99, “caf\u00e9”…'), 'level 1-99, "caf\u00e9"...');
});

test('other CP1252 characters keep their own byte', () => {
  assert.equal(shown('5\u20ac \u0160 \u0153'), '5\u20ac \u0160 \u0153');
});

test('a character the client font lacks does not turn into another one', () => {
  assert.equal(shown('a\u0100b\u200bc'), 'a?bc');
});
