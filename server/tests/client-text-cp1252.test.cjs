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

/** A client frame: opcode, a one-byte length, and the payload; strings in it are raw bytes ending at a zero. */
const { decodeClientPacket } = require('../dist/net/protocol/ClientProtocol');
const { CLIENT_PACKET_LENGTHS } = require('../dist/net/protocol/ClientPackets');
const CHAT = 190, PRIVATE_MESSAGE = 197, RESUME_NAMEDIALOG = 193, LOGIN = 204;
const frame = (opcode, ...parts) => {
  const body = Buffer.concat(parts.map((part) => (Array.isArray(part) ? Buffer.from(part) : Buffer.from(`${part}\0`, 'latin1'))));
  const length = CLIENT_PACKET_LENGTHS[opcode] === -2 ? [body.length >> 8, body.length & 0xff] : [body.length];
  return Buffer.concat([Buffer.from([opcode, ...length]), body]);
};
// "€ • ™ œ é" in CP1252, one byte a character, as latin1 spells those bytes.
const SENT = '\u0080 \u0095 \u0099 \u009c \u00e9';
const TYPED = '\u20ac \u2022 \u2122 \u0153 \u00e9';

test('what a player types is read as CP1252', () => {
  assert.equal(decodeClientPacket(frame(CHAT, [0], SENT)).text, TYPED);
  assert.equal(decodeClientPacket(frame(CHAT, [2], SENT)).text, TYPED);
  assert.equal(decodeClientPacket(frame(CHAT, [4, 0], SENT)).text, TYPED);
  assert.equal(decodeClientPacket(frame(PRIVATE_MESSAGE, 'Friend', SENT)).text, TYPED);
  assert.equal(decodeClientPacket(frame(RESUME_NAMEDIALOG, SENT)).value, TYPED);
});

test('a login is read as CP1252', () => {
  assert.equal(decodeClientPacket(frame(LOGIN, 'someone', SENT, [0, 0, 0, 1])).password, TYPED);
});

test('cache strings are read as CP1252', () => {
  const { ByteBuffer } = require('../dist/game/cache/codec/rs/io/ByteBuffer');
  assert.equal(new ByteBuffer(Uint8Array.from(Buffer.from(`${SENT}\0`, 'latin1'))).readString(), TYPED);
});

const PASSWORD_SYMBOLS = '!"$%^&*()-_=+[{]};:\'@#~,<.>/?\\|';
const PASSWORD_CHARACTERS = `ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 ${PASSWORD_SYMBOLS}`;

test('a password takes the characters the official client does', () => {
  const { PasswordUtil } = require('../dist/util/PasswordUtil');
  const taken = Array.from({ length: 256 }, (_, i) => String.fromCharCode(i)).filter((char) => PasswordUtil.hasAllowedCharacters(char)).join('');
  assert.equal(taken, [...PASSWORD_CHARACTERS].sort().join(''));
});

test('::changepassword takes the password as typed, or says why it was not updated', async () => {
  require('../dist/Server').Server.installProductionPathResolver();
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { GameConstants } = require('../dist/game/GameConstants');
  const { ChatPacketListener } = require('../dist/net/packet/impl/ChatPacketListener');
  const { PasswordUtil } = require('../dist/util/PasswordUtil');
  const commands = {};
  const api = new Proxy({ core: PluginManager.getCoreApi(), registerCommand: (name, handler) => (commands[name] = handler) },
    { get: (target, key) => (key in target ? target[key] : () => {}) });
  require('../plugins/commands/PlayerCommands.plugin').register(api);
  const messages = [];
  const player = { sendMessage: (text) => messages.push(text), getHitpoints: () => 10 };
  const store = GameConstants.PLAYER_PERSISTENCE;
  const { changePassword } = store, { emitCommand } = PluginManager;
  let hash = null, ran = null;
  store.changePassword = async (_player, newHash) => { hash = newHash; };
  PluginManager.emitCommand = (event) => { ran = commands[event.base](event); return true; };
  const change = async (password) => {
    hash = null;
    messages.length = 0;
    ChatPacketListener.handleText(player, `::changepassword ${password}`);
    await ran;
  };
  try {
    for (const char of ['\u20ac', '\u00e9', '\u00a3', '`']) {
      await change(`pass${char}word`);
      assert.equal(hash, null, char);
      assert.deepEqual(messages, ['|Your password was NOT updated: it can only have A-Z, a-z, 0-9, space and '
        + '!"$%^&*()-_=+[{]};:\'<at>#~,<lt>.<gt>/?\\|'], char);
    }
    for (const password of ['1234567', 'x'.repeat(21)]) {
      await change(password);
      assert.equal(hash, null, password);
      assert.deepEqual(messages, ['|Your password was NOT updated: it must have 8 to 20 characters.']);
    }
    for (const password of ['12345678', 'x'.repeat(20), 'pass word', PASSWORD_SYMBOLS.slice(0, 16), PASSWORD_SYMBOLS.slice(16)]) {
      await change(password);
      assert.ok(hash && await PasswordUtil.passwordsMatch(password, hash), password);
      assert.deepEqual(messages, ['Your password has been changed. Spaces at the start or end are not part of it.']);
    }
    // The chat line is trimmed on its way here, which the message says.
    await change(' password1 ');
    assert.ok(hash && await PasswordUtil.passwordsMatch('password1', hash));
    assert.deepEqual(messages, ['Your password has been changed. Spaces at the start or end are not part of it.']);
  } finally {
    store.changePassword = changePassword;
    PluginManager.emitCommand = emitCommand;
  }
});

test('a dialogue line is measured with the glyph its character draws', async () => {
  const { CachePipeline } = require('../dist/game/cache/CachePipeline');
  const { ChatTextLayout } = require('../dist/game/model/dialogues/ChatTextLayout');
  const { cp1252Byte } = require('../dist/util/ClientText');
  assert.deepEqual([0x20ac, 0x153, 0x2122, 0xe9, 0x41].map(cp1252Byte), [0x80, 0x9c, 0x99, 0xe9, 0x41]);
  await CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
  // U+0080 is the byte the client draws "\u20ac" with; before, the euro sign took the width of byte 0xac.
  assert.equal(ChatTextLayout.width('\u20ac\u0153'), ChatTextLayout.width('\u0080\u009c'));
  assert.notEqual(ChatTextLayout.width('\u20ac'), ChatTextLayout.width('\u00ac'));
});
