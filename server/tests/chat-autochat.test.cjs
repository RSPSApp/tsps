// Run after `yarn build`: node --test tests/chat-autochat.test.cjs
// Autochat: the client repeats a phrase (cache proc 552, every 150 client cycles) with
// chat_sendpublic type 1. Receivers see message type 90 (AUTOTYPER), 91 from a player with a
// mod crown (MODAUTOTYPER), and the public filter mode 4 "Autochat" shows only those lines.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { decodeClientPacket, ChatType } = require('../dist/net/protocol/ClientProtocol');
const { PlayerRelations } = require('../dist/game/model/PlayerRelations');
const { ChatPacketListener } = require('../dist/net/packet/impl/ChatPacketListener');
const { PacketSender } = require('../dist/net/packet/PacketSender');
const { World } = require('../dist/game/World');

const CHAT = 190;
const chatPacket = (kind, text) => Buffer.from([CHAT, text.length + 2, kind, ...Buffer.from(text, 'latin1'), 0]);

test('CHAT kind 3 is public chat flagged as autochat; kinds 0-2 are unchanged', () => {
  assert.deepEqual(decodeClientPacket(chatPacket(3, 'buying gf')), { type: 'chat', messageType: 'public', autoChat: true, text: 'buying gf' });
  assert.deepEqual(decodeClientPacket(chatPacket(0, 'hello')), { type: 'chat', messageType: 'public', text: 'hello' });
  assert.deepEqual(decodeClientPacket(chatPacket(2, 'hi')), { type: 'chat', messageType: 'friends_chat', text: 'hi' });
});

// The Public stone's menu: Show autochat (4), Show standard (0), Show friends (1), Show none (2),
// Hide (3). The cache chatbox shows autochat lines only in mode 4, next to standard chat.
test('public filter mode 4 (Show autochat) receives standard and autochat lines; the other modes never receive autochat', () => {
  const other = { getLongUsername: () => 5n };
  const relations = new PlayerRelations({});
  relations.setChatModes(4, 1, 0);
  assert.equal(relations.getPublicChatMode(), 4, 'mode 4 is not clamped away');
  assert.equal(relations.canReceivePublicChatFrom(other, true), true);
  assert.equal(relations.canReceivePublicChatFrom(other, false), true, 'Show autochat keeps standard chat');
  relations.setChatModes(0, 1, 0);
  assert.equal(relations.canReceivePublicChatFrom(other, true), false, 'Show standard hides autochat');
  assert.equal(relations.canReceivePublicChatFrom(other, false), true);
  relations.setChatModes(1, 1, 0);
  assert.equal(relations.canReceivePublicChatFrom(other, true), false, 'Show friends hides autochat');
  relations.setChatModes(2, 1, 0);
  assert.equal(relations.canReceivePublicChatFrom(other, true), false);
  relations.setChatModes(9, 1, 0);
  assert.equal(relations.getPublicChatMode(), 4, 'clamped to the last mode');
});

/** A player whose CHAT_MESSAGE frames are collected as [type byte, from]. */
function listener(name, index, icons, receives = () => true) {
  const frames = [];
  const player = {
    getUsername: () => name,
    getDisplayName: () => name,
    getHostAddress: () => '127.0.0.1',
    getIndex: () => index,
    getChatIcons: () => icons,
    forceChat: (text) => frames.push(['overhead', text]),
    getLocalPlayers: () => [],
    getRelations: () => ({ canReceivePublicChatFrom: receives }),
    getSession: () => ({ sendClientPacket: (frame) => { frames.push(decodeChatFrame(frame)); return true; } }),
  };
  player.getPacketSender = () => Object.assign(Object.create(PacketSender.prototype), { player });
  return { player, frames };
}

// CHAT_MESSAGE body: text\0, type, from\0, prefix\0, player id.
function decodeChatFrame(frame) {
  const body = frame.subarray(frame.length - frame.readUInt16BE(1));
  const textEnd = body.indexOf(0);
  const fromEnd = body.indexOf(0, textEnd + 2);
  return [body[textEnd + 1], body.toString('latin1', textEnd + 2, fromEnd), body.toString('latin1', 0, textEnd)];
}

test('an autochat line reaches listeners as type 90, or 91 from a player with a crown, and respects their filter', () => {
  const nearby = World.getNearbyPlayersForUpdate;
  World.getNearbyPlayersForUpdate = () => [];
  try {
    const speaker = listener('Bob', 7, []);
    const hears = listener('Alice', 8, []);
    const hides = listener('Carol', 9, [], (from, autoChat) => !autoChat);
    speaker.player.getLocalPlayers = () => [hears.player, hides.player];
    ChatPacketListener.handleText(speaker.player, 'buying gf', true);
    assert.deepEqual(speaker.frames, [['overhead', 'Buying gf'], [ChatType.AUTOTYPER, 'Bob', 'Buying gf']]);
    assert.deepEqual(hears.frames, [[ChatType.AUTOTYPER, 'Bob', 'Buying gf']]);
    assert.deepEqual(hides.frames, [], 'her filter was asked with the autochat flag');

    const mod = listener('Mod Ash', 1, [2]);
    ChatPacketListener.handleText(mod.player, 'hello', true);
    assert.deepEqual(mod.frames[1], [ChatType.MODAUTOTYPER, '<img=2>Mod Ash', 'Hello']);
    assert.deepEqual(mod.frames[0], ['overhead', 'Hello'], 'the crown is not drawn over the head');

    const plain = listener('Dave', 2, []);
    ChatPacketListener.handleText(plain.player, 'hello');
    assert.deepEqual(plain.frames[1], [2, 'Dave', 'Hello'], 'ordinary public chat is still type 2');
  } finally {
    World.getNearbyPlayersForUpdate = nearby;
  }
});

// The OSRS client sentence-cases public chat when it decodes it; here the overhead line and the
// chatbox line are both made from the typed text, so both carry the cased text.
test('public chat is sentence-cased overhead and in the chatbox', () => {
  const { Misc } = require('../dist/util/Misc');
  assert.equal(Misc.sentenceCase('hello'), 'Hello');
  assert.equal(Misc.sentenceCase('hello there. how are you? fine! ok'), 'Hello there. How are you? Fine! Ok');
  assert.equal(Misc.sentenceCase('HELLO THERE'), 'Hello There', 'a capital after a space is kept, the rest of the word is not');
  assert.equal(Misc.sentenceCase('selling rune 2H for 30K'), 'Selling rune 2H for 30K');
  assert.equal(Misc.sentenceCase('wait...what'), 'Wait...What');
  assert.equal(Misc.sentenceCase('  hi'), '  Hi');
  assert.equal(Misc.sentenceCase('123 go'), '123 go');
  assert.equal(Misc.sentenceCase(''), '');

  const nearby = World.getNearbyPlayersForUpdate;
  World.getNearbyPlayersForUpdate = () => [];
  try {
    const speaker = listener('Bob', 7, []);
    const hears = listener('Alice', 8, []);
    speaker.player.getLocalPlayers = () => [hears.player];
    ChatPacketListener.handleText(speaker.player, 'hello there. how are you');
    assert.deepEqual(speaker.frames, [['overhead', 'Hello there. How are you'], [2, 'Bob', 'Hello there. How are you']]);
    assert.deepEqual(hears.frames, [[2, 'Bob', 'Hello there. How are you']]);
  } finally {
    World.getNearbyPlayersForUpdate = nearby;
  }
});

// "<" and ">" go out as <lt> and <gt>, which the fonts draw literally. A raw "<" would start a
// tag ("<img=1>" would draw a crown), and stripping them lost what was typed (#780).
test('brackets in public chat are escaped, not stripped, after the 80-character cut', () => {
  const nearby = World.getNearbyPlayersForUpdate;
  World.getNearbyPlayersForUpdate = () => [];
  try {
    const speaker = listener('Bob', 7, []);
    const hears = listener('Alice', 8, []);
    speaker.player.getLocalPlayers = () => [hears.player];
    ChatPacketListener.handleText(speaker.player, 'i <3 you <img=1> -> ok');
    const text = 'I <lt>3 you <lt>img=1<gt> -<gt> ok';
    assert.deepEqual(speaker.frames, [['overhead', text], [2, 'Bob', text]]);
    assert.deepEqual(hears.frames, [[2, 'Bob', text]]);

    ChatPacketListener.handleText(hears.player, '@red@ @ 5');
    assert.deepEqual(hears.frames.at(-1), [2, 'Alice', '<at>red<at> <at> 5'], 'an @ is shown as typed');

    // A chat line stays one line, in the chatbox and overhead.
    const lines = listener('Dave', 10, []);
    ChatPacketListener.handleText(lines.player, '\none\ntwo\r\nthree\x00\x7ffour\n');
    assert.deepEqual(lines.frames, [['overhead', 'One two  three  four'], [2, 'Dave', 'One two  three  four']]);

    const long = listener('Carol', 9, []);
    ChatPacketListener.handleText(long.player, '<'.repeat(85));
    assert.deepEqual(long.frames[0], ['overhead', '<lt>'.repeat(80)], 'cut at 80 typed characters, then escaped');

    // The filter still reads the words without brackets: one can't split a blocked word.
    const split = listener('Dave', 10, []);
    const told = [];
    split.player.sendMessage = (message) => told.push(message);
    ChatPacketListener.handleText(split.player, 'visit site.c<o>m');
    assert.deepEqual([split.frames, told], [[], ['Your message did not make it past the filter.']]);
  } finally {
    World.getNearbyPlayersForUpdate = nearby;
  }
});

// "red:wave:" and the pattern colours: colour (0-20) and effect (0-5) follow the text, then a
// pattern's colour - 12 indices for colours 13-20. Builds that send none decode as before.
const styledChatPacket = (kind, text, style) => {
  const body = [kind, ...Buffer.from(text, 'latin1'), 0, ...style];
  return Buffer.from([CHAT, body.length, ...body]);
};

test('CHAT carries the colour and effect typed with a public message', () => {
  assert.deepEqual(decodeClientPacket(styledChatPacket(0, 'hello', [1, 1])),
    { type: 'chat', messageType: 'public', text: 'hello', style: { colour: 1, effect: 1, pattern: undefined } });
  assert.deepEqual(decodeClientPacket(styledChatPacket(0, 'hi', [14, 0, 3, 4])),
    { type: 'chat', messageType: 'public', text: 'hi', style: { colour: 14, effect: 0, pattern: [3, 4] } });
  assert.deepEqual(decodeClientPacket(styledChatPacket(0, 'x', [21, 0])), { type: 'chat', messageType: 'public', text: 'x' }, 'no colour 21');
});

test('each copy of a public message carries its style after the speaker index', () => {
  const { encodeChatMessage } = require('../dist/net/protocol/ClientProtocol');
  const plain = encodeChatMessage('public', 'hi', 'Bob', '', 7);
  const styled = encodeChatMessage('public', 'hi', 'Bob', '', 7, undefined, { colour: 14, effect: 2, pattern: [3, 4] });
  assert.deepEqual([...styled.subarray(styled.length - 4)], [14, 2, 3, 4]);
  assert.equal(styled.length - plain.length, 4);
});
