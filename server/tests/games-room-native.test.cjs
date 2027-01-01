'use strict';
// Native wire packets -> ClientConnection -> production plugin, using real
// sessions, players, movement, area and PacketSender. Only the network is inert.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, beforeEach, afterEach, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { decodeClientPackets } = require('../dist/net/protocol/ClientProtocol');
const { SERVER_PACKET_LENGTHS } = require('../dist/net/protocol/ServerPackets');
const { AreaManager } = require('../dist/game/model/areas/AreaManager');
const Room = require('../plugins/minigames/gamesroom/Runtime.GamesRoom');
const Rules = require('../plugins/minigames/gamesroom/Rules.GamesRoom');
const core = PM.getCoreApi();
const actors = [];
let serial = 0;
let hookErrors = [];
const logError = console.error;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core.RegionManager.init();
  // This earlier production hook owns option 4 in the Duel Arena and historically
  // consumed it globally. Games Room's scoped pre-walk route must win here.
  require('../plugins/minigames/DuelArena.plugin').register(PM.createApi('DuelArenaNative'));
  require('../plugins/minigames/GamesRoom.plugin').register(PM.createApi('GamesRoomNative'));
  for (const name of ['Settings', 'EquipmentStats', 'ItemsKeptOnDeath', 'PriceChecker']) {
    require(`../plugins/interface/${name}.plugin`).register(PM.createApi(`${name}Native`));
  }
});
beforeEach(() => {
  hookErrors = [];
  console.error = (...args) => {
    if (/\[plugins\].*(?:failed|error)/i.test(String(args[0]))) hookErrors.push(args.map(String).join(' '));
    logError(...args);
  };
});
afterEach(() => {
  for (const p of actors.splice(0)) {
    if (p.getArea()) p.getArea().leave(p, false);
    else Room.leave(p);
    p.getPacketSender().sendInterfaceRemoval();
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
  }
  console.error = logError;
  assert.deepEqual(hookErrors, [], 'no plugin hook failure was swallowed by dispatch');
});

function actor() {
  const frames = [];
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: data => { frames.push(Buffer.from(data)); return true; }, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`nativegame${++serial}`);
  assert.equal(core.World.getPlayers().add(p), true);
  p.setRegistered(true);
  p.setLocation(new core.Location(2200 + (serial % 2), 4960, 0));
  p.setNeedsPlacement(false);
  AreaManager.process(p);
  assert.equal(p.getArea(), Room.areaOf(), 'normal area resolution enters the Games Room');
  const connection = new ClientConnection(channel);
  connection.player = p;
  p.nativeConnection = connection;
  p.nativeFrames = frames;
  actors.push(p);
  return p;
}

function received(player) {
  player.getSession().flushPackets();
  const packets = [];
  for (const frame of player.nativeFrames.splice(0)) {
    let offset = 0;
    while (offset < frame.length) {
      const id = frame[offset++];
      let length = SERVER_PACKET_LENGTHS[id];
      assert.notEqual(length, undefined, `known outgoing packet ${id}`);
      if (length === -1) length = frame[offset++];
      else if (length === -2) { length = frame.readUInt16BE(offset); offset += 2; }
      packets.push({ id, payload: frame.subarray(offset, offset + length) });
      offset += length;
    }
  }
  return packets;
}
function hiddenValue(packets, uid) {
  return packets.filter(p => p.id === 106 && p.payload.readInt32BE(0) === uid).at(-1)?.payload[4];
}
function flagValue(packets, uid) {
  return packets.filter(p => p.id === 109 && p.payload.readInt32BE(0) === uid).at(-1)?.payload.readInt32BE(8);
}
function hasButtonLabel(packets, uid, label) {
  return packets.some(p => p.id === 110 && p.payload.readInt32BE(0) === 599 &&
    p.payload.readInt32BE(6) === uid && p.payload.includes(Buffer.from(`${label}\0`)));
}
function textValue(packets, uid) {
  const packet = packets.filter(p => p.id === 105 && p.payload.readInt32BE(0) === uid).at(-1);
  return packet?.payload.subarray(4).toString('utf8').split('\0')[0];
}
function assertRuneRows(packets, game) {
  for (const [name, x] of [['airrune', 0], ['chaosrune', 64], ['soulrune', 128]]) {
    const uid = core.CacheDefinitions.getComponentId(`boardgames_${game}_options:${name}`);
    const packet = packets.filter(p => p.id === 118 && p.payload.readInt32BE(0) === uid).at(-1);
    assert.ok(packet, `${name} receives the non-overlapping fourth row`);
    assert.equal(packet.payload.readInt16BE(4), x);
    assert.equal(packet.payload.readInt16BE(6), 144);
  }
}

async function wire(player, frame) {
  const decoded = decodeClientPackets(frame);
  assert.equal(decoded.length, 1, 'one complete native wire packet');
  await player.nativeConnection.dispatch(decoded);
  player.nativeConnection.processTurnPackets();
  for (let tick = 0; tick < 12; tick++) {
    core.TaskManager.processWalkTo(player.getIndex());
    player.getMovementQueue().process();
    core.TaskManager.process();
    for (const actor of actors) {
      AreaManager.process(actor);
      actor.resetUpdating();
    }
  }
  await new Promise(resolve => setImmediate(resolve));
  return decoded[0];
}

function placementTick() {
  for (const player of actors) {
    player.getMovementQueue().process();
    AreaManager.process(player);
    player.resetUpdating();
  }
}

async function challenge(player, target) {
  const frame = Buffer.alloc(4);
  frame[0] = 73; // rev241 OPPLAYER4
  frame.writeUInt16BE(target.getIndex(), 1);
  return wire(player, frame);
}
async function click(player, name, slot = 0xffff) {
  const uid = core.CacheDefinitions.getComponentId(name);
  assert.ok(Number.isInteger(uid), `active cache component ${name}`);
  const frame = Buffer.alloc(9);
  frame[0] = 23; // rev241 IF_BUTTON1
  frame.writeInt32BE(uid, 1);
  frame.writeUInt16BE(slot, 5);
  frame.writeUInt16BE(0xffff, 7);
  return wire(player, frame);
}
async function choice(player, value, widget = (219 << 16) | 1) {
  const frame = Buffer.alloc(7);
  frame[0] = 62; // rev241 RESUME_PAUSEBUTTON
  frame[1] = value >>> 8;
  frame[2] = (value + 128) & 255;
  frame.writeInt32BE(widget, 3);
  return wire(player, frame);
}
async function invite(a, b, game = 'runelink') {
  placementTick();
  await challenge(a, b);
  if (a.getInterfaceId() === core.CacheDefinitions.getInterfaceId('boardgames_challenge')) {
    await click(a, `boardgames_challenge:${game}`);
    await click(a, 'boardgames_challenge:select');
  } else {
    assert.equal(a.getInterfaceId(), core.CacheDefinitions.getInterfaceId(`boardgames_${game}_options`),
      'a rematch in the game room opens only that game options');
    await click(a, `boardgames_challenge:${game === 'runelink' ? 'draughts' : 'runelink'}`);
  }
  assert.equal(a.getInterfaceId(), core.CacheDefinitions.getInterfaceId(`boardgames_${game}_options`));
  assertRuneRows(received(a), game);
  await click(a, `boardgames_${game}_options:challenge`);
  assert.ok(Room.invitation(a, b), 'challenge issued through native controls');
}
async function match(a, b, game) {
  await invite(a, b, game);
  await choice(b, 1);
  assert.equal(Room.matchOf(a), undefined, 'accepting the invitation first opens recipient piece selection');
  await click(b, `boardgames_${game}_options:challenge`);
  assert.ok(Room.matchOf(a), 'recipient native chat choice starts the match');
  assert.equal(Room.matchOf(a), Room.matchOf(b));
  return Room.matchOf(a);
}

test('native OPPLAYER4 and options retain selected rune, move time and ranked setting', async () => {
  const a = actor(), b = actor();
  a.setAttribute('games-room:draughts-rank', 1100);
  b.setAttribute('games-room:draughts-rank', 1300);
  a.setAttribute('games-room:runelink-rank', 1400);
  b.setAttribute('games-room:runelink-rank', 1200);
  await challenge(a, b);
  assert.equal(a.getInterfaceId(), core.CacheDefinitions.getInterfaceId('boardgames_challenge'));
  const selection = received(a);
  assert.equal(textValue(selection, core.CacheDefinitions.getComponentId('boardgames_challenge:draughts_rank')), '1100 vs 1300');
  assert.equal(textValue(selection, core.CacheDefinitions.getComponentId('boardgames_challenge:runelink_rank')), '1400 vs 1200');
  await click(a, 'boardgames_challenge:select');
  await click(a, 'boardgames_draughts_options:soulrune');
  await click(a, 'boardgames_draughts_options:2minutes');
  await click(a, 'boardgames_draughts_options:ranked');
  await click(a, 'boardgames_draughts_options:challenge');
  assert.deepEqual(Room.invitation(a, b).settings, { piece: 12, seconds: 120, ranked: false });
  await choice(b, 1);
  assert.equal(Room.matchOf(a), undefined);
  const options = received(b);
  assertRuneRows(options, 'draughts');
  for (const name of ['15seconds', '30seconds', '1minute', '2minutes', 'ranked']) {
    assert.equal(flagValue(options, core.CacheDefinitions.getComponentId(`boardgames_draughts_options:${name}`)), 0,
      `recipient ${name} is visibly disabled`);
  }
  assert.ok(hasButtonLabel(options, core.CacheDefinitions.getComponentId('boardgames_draughts_options:challenge'), 'Accept'));
  await click(b, 'boardgames_draughts_options:15seconds');
  await click(b, 'boardgames_draughts_options:ranked');
  await click(b, 'boardgames_draughts_options:waterrune');
  await click(b, 'boardgames_draughts_options:challenge');
  assert.deepEqual(Room.matchOf(a).settings, { pieces: [12, 2], seconds: 120, ranked: false },
    'recipient chooses a piece but cannot rewrite the offered rules');
});

test('native chat decline, unrelated resume and consumed accept cannot start or replay a match', async () => {
  const a = actor(), b = actor();
  await invite(a, b);
  await choice(b, 1, (218 << 16) | 1);
  assert.equal(Room.matchOf(a), undefined);
  assert.ok(Room.invitation(a, b));
  await choice(b, 2);
  assert.equal(Room.invitation(a, b), undefined);
  await choice(b, 1);
  assert.equal(Room.matchOf(a), undefined);
  const m = await match(a, b, 'runelink');
  await choice(b, 1);
  assert.equal(Room.matchOf(a), m, 'consumed accept does not replace the live match');
});

test('Draughts native dynamic child slots select a real source and move to an empty square', async () => {
  const a = actor(), b = actor(), m = await match(a, b, 'draughts');
  const side = m.state.turn, player = m.players[side], move = Rules.legalMoves(m.state)[0];
  const before = m.state.board.slice(), piece = before[move.from];
  assert.equal(before[move.to], 0);
  received(player);
  await click(player, 'boardgames_draughts:boardinv', move.from);
  assert.deepEqual(m.state.board, before, 'selection alone does not mutate the board');
  const selection = received(player);
  assert.ok(selection.some(p => p.id === 110 && p.payload.readInt32BE(0) === 6002),
    'selected rune receives the native outline update');
  assert.ok(!selection.some(p => p.id === 114), 'selecting a source does not restart the move timer animation');
  const decoded = await click(player, 'boardgames_draughts:boardinv', move.to);
  assert.equal(decoded.slot, move.to, 'wire sub-id reaches the empty target');
  assert.equal(m.state.board[move.from], 0);
  assert.equal(m.state.board[move.to], piece);
  assert.equal(m.state.turn, 1 - side);
});

test('RuneLink native column rejects wrong turn and keeps concurrent matches separate', async () => {
  const a = actor(), b = actor(), c = actor(), d = actor();
  const m = await match(a, b, 'runelink'), other = await match(c, d, 'runelink');
  await click(m.players[1 - m.state.turn], 'boardgames_runelink:column6');
  assert.equal(m.state.board.filter(Boolean).length, 0);
  await click(m.players[m.state.turn], 'boardgames_runelink:column6');
  assert.equal(m.state.board.filter(Boolean).length, 1);
  assert.notEqual(m.state.board[41], 0, 'column six falls to its bottom cell');
  assert.equal(other.state.board.filter(Boolean).length, 0);
});

test('PacketSender close forfeits once and cannot end a later native match', async () => {
  const a = actor(), b = actor(), old = await match(a, b, 'runelink');
  a.getPacketSender().sendInterfaceRemoval();
  assert.equal(old.state.result.winner, 1);
  assert.equal(Room.matchOf(b), undefined);
  const ended = received(b);
  for (let col = 0; col < 7; col++) assert.equal(flagValue(ended,
    core.CacheDefinitions.getComponentId(`boardgames_runelink:column${col}`)), 0, 'ended column disabled');
  received(b);
  const fresh = await match(a, b, 'runelink');
  const packets = received(b);
  for (const name of ['offer_draw', 'turn', 'turn_name']) {
    assert.equal(hiddenValue(packets, core.CacheDefinitions.getComponentId(`boardgames_runelink:${name}`)), 0,
      `${name} restored after the previous result screen`);
  }
  for (let col = 0; col < 7; col++) assert.equal(flagValue(packets,
    core.CacheDefinitions.getComponentId(`boardgames_runelink:column${col}`)), 2, 'rematch column enabled');
  await choice(b, 1);
  assert.equal(Room.matchOf(a), fresh);
  a.getPacketSender().sendInterface(12);
  assert.equal(fresh.state.result.winner, 1, 'real modal replacement also forfeits');
  assert.equal(Room.matchOf(a), undefined);
});

test('challenge, decline messages and board names show display names, never login names', async () => {
  const a = actor(), b = actor();
  a.setDisplayName('Alice Disp');
  b.setDisplayName('Bob Disp');
  const said = new Map([[a, []], [b, []]]);
  for (const p of [a, b]) {
    const send = p.sendMessage.bind(p);
    p.sendMessage = text => { said.get(p).push(String(text)); return send(text); };
  }
  await invite(a, b, 'runelink');
  assert.ok(said.get(a).includes('You challenge Bob Disp to Runelink.'));
  assert.ok(said.get(b).includes('Alice Disp challenges you to Runelink. Choose Challenge on that player to accept.'));
  await choice(b, 2);
  assert.ok(said.get(a).includes('Bob Disp declined your challenge.'));
  const m = await match(a, b, 'runelink');
  const board = received(m.players[0]);
  const name = key => textValue(board, core.CacheDefinitions.getComponentId(`boardgames_runelink:${key}`));
  assert.equal(name('p1_name'), m.players[0].getDisplayName());
  assert.equal(name('p2_name'), m.players[1].getDisplayName());
  assert.equal(name('turn_name'), m.players[m.state.turn].getDisplayName());
  for (const text of [...said.get(a), ...said.get(b), name('p1_name'), name('p2_name'), name('turn_name')]) {
    assert.ok(!text.includes(a.getUsername()) && !text.includes(b.getUsername()), `no login name in "${text}"`);
  }
});

test('Runeversi native challenge/options choose independent rank and fixed offered settings', async () => {
  const a=actor(), b=actor();
  a.setAttribute('games-room:runeversi-rank',1200); b.setAttribute('games-room:runeversi-rank',1600);
  await challenge(a,b);
  assert.equal(textValue(received(a),core.CacheDefinitions.getComponentId('boardgames_challenge:runeversi_rank')),'1200 vs 1600');
  await click(a,'boardgames_challenge:runeversi');await click(a,'boardgames_challenge:select');
  assert.equal(a.getInterfaceId(),core.CacheDefinitions.getInterfaceId('boardgames_runeversi_options'));
  assertRuneRows(received(a),'runeversi');
  await click(a,'boardgames_runeversi_options:bloodrune');await click(a,'boardgames_runeversi_options:15seconds');
  await click(a,'boardgames_runeversi_options:ranked');await click(a,'boardgames_runeversi_options:challenge');
  assert.deepEqual(Room.invitation(a,b).settings,{piece:11,seconds:15,ranked:false});
  await choice(b,1);const options=received(b);
  assert.ok(hasButtonLabel(options,core.CacheDefinitions.getComponentId('boardgames_runeversi_options:challenge'),'Accept'));
  for (const name of ['15seconds','30seconds','1minute','2minutes','ranked']) assert.equal(flagValue(options,core.CacheDefinitions.getComponentId(`boardgames_runeversi_options:${name}`)),0);
  await click(b,'boardgames_runeversi_options:2minutes');await click(b,'boardgames_runeversi_options:ranked');
  await click(b,'boardgames_runeversi_options:soulrune');await click(b,'boardgames_runeversi_options:challenge');
  assert.deepEqual(Room.matchOf(a).settings,{seconds:15,ranked:false,pieces:[11,12]});
});

test('Runeversi static native squares flip bracketed runes and reject forged/stale controls', async () => {
  const a=actor(),b=actor(),m=await match(a,b,'runeversi');
  const side=m.state.turn,active=m.players[side],waiting=m.players[1-side],move=Rules.legalMoves(m.state)[0];
  const snapshot=m.state.board.slice();
  const packets=received(active),waitPackets=received(waiting);
  const legal=new Set(Rules.legalMoves(m.state).map(x=>x.to));
  for(let to=0;to<64;to++) {
    const uid=core.CacheDefinitions.getComponentId(`boardgames_runeversi:square_${to}`);
    assert.equal(flagValue(packets,uid),legal.has(to)?2:0);assert.equal(flagValue(waitPackets,uid),0);
  }
  await click(waiting,`boardgames_runeversi:square_${move.to}`);
  await click(active,'boardgames_runeversi:square_27');await click(active,'boardgames_runeversi:square_0');
  await click(active,'boardgames_runeversi:boardinv',move.to);
  assert.deepEqual(m.state.board,snapshot);
  await click(active,`boardgames_runeversi:square_${move.to}`);
  assert.equal(m.state.board.filter(Boolean).length,5);
  assert.equal(m.state.board.filter(x=>x===(side===0?1:-1)).length,4);
  assert.equal(m.turns,1);assert.equal(m.state.turn,1-side);
  const after=m.state.board.slice();await click(active,`boardgames_runeversi:square_${move.to}`);
  assert.deepEqual(m.state.board,after);
});

test('Runeversi mandatory pass counts a completed move, resets clock and auto-moves legally', async () => {
  const a=actor(),b=actor(),m=await match(a,b,'runeversi');
  // Controlled near-end fixture, played through the actual native square packet.
  m.state.board.fill(1);m.state.board[0]=m.state.board[56]=0;m.state.board[1]=m.state.board[57]=-1;m.state.turn=0;
  const Screen=require('../plugins/minigames/gamesroom/Interface.GamesRoom');
  for(const p of m.players)Screen.refreshMatch(p,m);
  const cycle=core.World.processCycle;
  try {
    core.World.processCycle=m.deadline-1;
    await click(a,'boardgames_runeversi:square_0');
    assert.equal(m.state.turn,0);assert.equal(m.state.passed,1);assert.equal(m.turns,1);
    const passStatus=core.CacheDefinitions.getComponentId('boardgames_runeversi:status2');
    assert.equal(textValue(received(a),passStatus),'Opponent has no legal move.');
    assert.equal(textValue(received(b),passStatus),'You have no legal move.');
    assert.ok(m.deadline>core.World.getProcessCycle());
    core.World.processCycle=m.deadline-1;Room.areaOf().process(a);assert.equal(m.state.board[56],0);
    core.World.processCycle=m.deadline;Room.areaOf().process(a);assert.equal(m.state.board[56],1);
    assert.equal(m.state.result.winner,0);assert.equal(m.turns,2);assert.equal(Room.matchOf(a),undefined);
  } finally {core.World.processCycle=cycle;}
});

test('Runeversi complete native game updates only its independent persisted rank', async () => {
  const a=actor(),b=actor(),m=await match(a,b,'runeversi');
  for(let n=0;n<61&&!m.finished;n++) {
    const move=Rules.legalMoves(m.state)[0];assert.ok(move);
    await click(m.players[m.state.turn],`boardgames_runeversi:square_${move.to}`);
  }
  assert.equal(m.finished,true);assert.ok(m.turns>=4);
  const balance=m.state.board.reduce((sum,x)=>sum+x,0);
  assert.equal(m.state.result.winner,balance===0?null:balance>0?0:1);
  const {PlayerSave}=require('../dist/game/entity/impl/player/persistence/PlayerSave');
  for(const [side,p] of m.players.entries()) {
    const save=PlayerSave.fromPlayer(p);
    assert.equal(save.attributes['games-room:runeversi-rank'],m.state.result.winner==null?undefined:side===m.state.result.winner?1050:950);
    assert.equal(save.attributes['games-room:draughts-rank'],undefined);assert.equal(save.attributes['games-room:runelink-rank'],undefined);
    const ended=received(p);
    assert.equal(textValue(ended,core.CacheDefinitions.getComponentId('boardgames_runeversi:status2')),
      `${m.state.board.filter(p=>p>0).length} vs ${m.state.board.filter(p=>p<0).length}`);
    assert.equal(hiddenValue(ended,core.CacheDefinitions.getComponentId('boardgames_runeversi:close')),0);
    for(let to=0;to<64;to++)assert.equal(flagValue(ended,core.CacheDefinitions.getComponentId(`boardgames_runeversi:square_${to}`)),0);
  }
});

test('Runeversi draw, rematch, resign, modal replacement and logout clean up exactly once', async () => {
  const a=actor(),b=actor();let m=await match(a,b,'runeversi');
  await click(a,'boardgames_runeversi:offer_draw');await click(b,'boardgames_runeversi:offer_draw');
  assert.equal(m.state.result.winner,null);
  for(const p of [a,b]) {assert.equal(p.getAttribute('games-room:runeversi-rank'),undefined);await click(p,'boardgames_runeversi:close');}
  m=await match(a,b,'runeversi');assert.equal(m.state.board.filter(Boolean).length,4);
  await click(a,'boardgames_runeversi:resign');assert.equal(m.state.result.winner,1);
  const next=await match(a,b,'runeversi');
  PM.emitCustomEvent('interface:closed',{player:a,interfaceId:12});assert.equal(Room.matchOf(a),next);
  a.getPacketSender().sendInterface(12);assert.equal(next.state.result.winner,1);a.getPacketSender().sendInterfaceRemoval();
  m=await match(a,b,'runeversi');PM.emitPlayerLogout({player:b,username:b.getUsername()});assert.equal(m.state.result.winner,0);
  assert.equal(Room.matchOf(a),undefined);assert.equal(Room.matchOf(b),undefined);
});

for (const game of ['runelink','runeversi']) test(`native ${game} occupied-table View-game is read-only and viewer Close cannot forfeit either player`, async () => {
  const a=actor(), b=actor(), v=actor();
  a.setDisplayName('Board One'); b.setDisplayName('Board Two');
  const m=await match(a,b,game);
  const table=m.allocation.playingTable, at=table.getLocation();
  v.moveTo(at.clone().transform(0,-1));placementTick();received(v);
  const frame=Buffer.alloc(8);frame[0]=96;
  frame[1]=(at.getX()+128)&255;frame[2]=at.getX()>>>8;
  frame.writeUInt16LE(at.getY(),3);frame[5]=0;
  frame[6]=table.getId()>>>8;frame[7]=(table.getId()+128)&255;
  await wire(v,frame);
  const Viewer=require('../plugins/minigames/gamesroom/Spectator.GamesRoom');
  assert.ok(Viewer.viewOf(v)===m, JSON.stringify({position:v.getLocation(),interface:v.getInterfaceId(),table:table.getId(),decoded:require('../dist/net/protocol/ClientProtocol').decodeClientPackets(frame)}));
  const packets=received(v), uid=name=>core.CacheDefinitions.getComponentId(`boardgames_${game}:${name}`);
  for(const name of ['resign','offer_draw','turn','turn_name','sandtimer'])assert.equal(hiddenValue(packets,uid(name)),1,name);
  assert.equal(hiddenValue(packets,uid('close')),0);
  if (game === 'runelink') for(let column=0;column<7;column++)assert.equal(flagValue(packets,uid(`column${column}`)),0);
  else for(let to=0;to<64;to++)assert.equal(flagValue(packets,uid(`square_${to}`)),0);
  assert.equal(textValue(packets,uid('p1_name')),'Board One');
  assert.equal(textValue(packets,uid('p2_name')),'Board Two');
  const count=m.state.board.filter(Boolean).length, move=Rules.legalMoves(m.state)[0];
  const control=`boardgames_${game}:${game === 'runelink' ? `column${move.column}` : `square_${move.to}`}`;
  await click(v,control);await click(v,`boardgames_${game}:resign`);await click(v,`boardgames_${game}:offer_draw`);
  assert.equal(m.state.board.filter(Boolean).length,count);assert.equal(m.finished,undefined);assert.equal(m.drawOffer,null);
  await click(m.players[m.state.turn],control);
  assert.equal(m.state.board.filter(Boolean).length,count+1);assert.ok(received(v).some(p=>p.id===110));
  await click(v,`boardgames_${game}:close`);
  assert.equal(Viewer.viewOf(v),undefined);assert.equal(Room.matchOf(a),m);assert.equal(Room.matchOf(b),m);
});

function play(player) {
  player.getPacketSender().forgetClosedSubInterfaces();
  player.getDialogueManager().refreshCurrent();
  PM.emitCustomEvent('gameframe:ready', { player });
}
function button(name) {
  const widgetId = core.CacheDefinitions.getComponentId(name);
  return { type: 'widget_action', widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1 };
}
const main = p => p.getPacketSender().getSubInterfaceAt(core.CacheDefinitions.getComponentId('toplevel_osrs_stretch:mainmodal'));

test('Games Room lifecycle: Play retires queued selection, acceptance and board clicks', async () => {
  const a = actor(), b = actor();
  await challenge(a, b);
  async function stale(player, name) {
    const original = main(player);
    assert.ok(original);
    await player.nativeConnection.dispatch([button(name)]);
    play(player);
    player.nativeConnection.processTurnPackets();
    assert.notEqual(main(player), original);
    assert.equal(main(player)?.groupId, original.groupId);
  }
  await stale(a, 'boardgames_challenge:select');
  await click(a, 'boardgames_challenge:runelink');
  await click(a, 'boardgames_challenge:select');
  await click(a, 'boardgames_runelink_options:challenge');
  const chat = () => b.getPacketSender().getSubInterfaceAt((162 << 16) | 568);
  const prompt = chat();
  await b.nativeConnection.dispatch([{ type: 'dialogue_continue', widgetId: (219 << 16) | 1, childIndex: 1 }]);
  play(b);
  b.nativeConnection.processTurnPackets();
  assert.ok(chat() && chat() !== prompt);
  assert.equal(b.getInterfaceId(), -1);
  await choice(b, 1);
  await stale(b, 'boardgames_runelink_options:challenge');
  assert.equal(Room.matchOf(a), undefined);
  await click(b, 'boardgames_runelink_options:challenge');
  const m = Room.matchOf(a), turn = m.players[m.state.turn], deadline = m.deadline;
  await stale(turn, 'boardgames_runelink:column0');
  assert.equal(m.deadline, deadline);
  assert.equal(m.turns, 0);
  await click(turn, 'boardgames_runelink:column0');
  assert.equal(m.turns, 1);
});

test('Games Room lifecycle: options and Challenge clicked in one tick all count', async () => {
  const a = actor(), b = actor();
  await challenge(a, b);
  await click(a, 'boardgames_challenge:runelink');
  await click(a, 'boardgames_challenge:select');
  await a.nativeConnection.dispatch(['ranked', 'ranked', '15seconds', 'challenge'].map(name => button(`boardgames_runelink_options:${name}`)));
  a.nativeConnection.processTurnPackets();
  assert.ok(Room.invitation(a, b));
  assert.equal(a.getInterfaceId(), -1);
  assert.equal(Room.invitation(a, b).settings.seconds, 15);
});

test('Games Room lifecycle: malformed widget fields cannot resign or choose a game', async () => {
  const a = actor(), b = actor();
  await challenge(a, b);
  async function malformed(name) {
    const valid = button(name);
    for (const fields of [{ childId: valid.childId + 1 }, { groupId: valid.groupId + 1 }, { slot: 4 }]) {
      await a.nativeConnection.dispatch([{ ...valid, ...fields }]);
      a.nativeConnection.processTurnPackets();
    }
  }
  await malformed('boardgames_challenge:select');
  assert.equal(a.getInterfaceId(), core.CacheDefinitions.getInterfaceId('boardgames_challenge'));
  a.getPacketSender().sendInterfaceRemoval();
  const m = await match(a, b, 'runelink');
  await malformed('boardgames_runelink:resign');
  assert.equal(m.state.result, null);
  await click(a, 'boardgames_runelink:resign');
  assert.equal(m.state.result.winner, 1);
});

for (const [reason, interrupt] of Object.entries({
  force(p) {
    p.setForceMovement(new core.ForceMovement(p.getLocation().clone(), new core.Location(1, 0), 0, 60, 0, 819));
    p.setForceMovement(null);
  },
  teleport(p) { p.moveTo(p.getLocation().clone()); },
  death(p) { p.setHitpoints(0); },
})) test(`Games Room lifecycle: ${reason} before Play invalidates both the invitation and the seated turn`, async () => {
  const a = actor(), b = actor(), c = actor(), d = actor();
  await invite(a, b);
  interrupt(a);
  play(b);
  await choice(b, 1);
  assert.ok(!Room.invitation(a, b));
  assert.equal(b.getInterfaceId(), -1);
  const m = await match(c, d, 'runelink');
  interrupt(c);
  play(c);
  Room.areaOf().process(d);
  assert.equal(m.state.result?.winner, 1);
  assert.equal(c.getInterfaceId(), -1);
  assert.equal(Room.matchOf(d), undefined);
  assert.equal(c.getRenderAnimations(), null);
  assert.equal(m.turns, 0);
});

for (const [reason, harmless] of Object.entries({
  busy(p) { p.getPacketSender().setBusyModal(true).setBusyModal(false); },
  // Swinging a bullroarer holds the player like this for a few ticks.
  hold(p) {
    p.getMovementQueue().setBlockMovement(true);
    Room.areaOf().process(p);
    p.getMovementQueue().setBlockMovement(false);
  },
  modal(p) {
    const target = core.CacheDefinitions.getComponentId('toplevel_osrs_stretch:sidemodal');
    p.getPacketSender().sendSubInterface(target, 12, 0).closeSubInterface(target);
  },
})) test(`Games Room lifecycle: ${reason} before Play leaves both the invitation and the seated turn alone`, async () => {
  const a = actor(), b = actor(), c = actor(), d = actor();
  await invite(a, b);
  harmless(a);
  harmless(b);
  play(b);
  await choice(b, 1);
  await click(b, 'boardgames_runelink_options:challenge');
  assert.ok(Room.matchOf(a) && Room.matchOf(a) === Room.matchOf(b));
  const m = await match(c, d, 'runelink');
  harmless(c);
  play(c);
  Room.areaOf().process(d);
  assert.equal(m.state.result, null);
  await click(m.players[m.state.turn], 'boardgames_runelink:column0');
  assert.equal(m.turns, 1);
});

test('Games Room lifecycle: same-group board replacement and foreign dialogue are left alone', async () => {
  const a = actor(), b = actor(), m = await match(a, b, 'runelink');
  a.getPacketSender().sendInterface(a.getInterfaceId());
  const replacement = main(a);
  play(a);
  Room.areaOf().process(b);
  assert.equal(m.state.result?.winner, 1);
  assert.equal(main(a), replacement);
  const c = actor(), d = actor();
  await invite(c, d);
  const sender = d.getPacketSender();
  sender.sendChatboxInterface(231);
  const line = sender.getSubInterfaceAt((162 << 16) | 568);
  play(d);
  Room.areaOf().process(c);
  assert.equal(sender.getSubInterfaceAt(line.targetUid), line);
  assert.ok(Room.invitation(c, d));
  await challenge(d, c);
  await click(d, 'boardgames_runelink_options:challenge');
  assert.ok(Room.matchOf(c) && Room.matchOf(c) === Room.matchOf(d));
});

test('Games Room lifecycle: disconnect releases the seat and cancels owned prompts only', async () => {
  const a = actor(), b = actor(), c = actor(), d = actor();
  const m = await match(a, b, 'runelink');
  await invite(c, d);
  for (const player of [a, c]) PM.emitPlayerDisconnect({ player, username: player.getUsername(), source: 'channel' });
  assert.equal(m.state.result?.winner, 1);
  assert.equal(main(a), undefined);
  assert.ok(!Room.invitation(c, d));
  assert.equal(core.MultiChatboxPrompt.getPending(d), null);
  PM.emitPlayerLogout({ player: a, username: a.getUsername() });
  assert.equal(m.state.result.winner, 1);
});

test('Games Room lifecycle: reassigned stool is clear', async () => {
  const a = actor(), b = actor(), first = await match(a, b, 'runelink');
  a.moveTo(a.getLocation().clone());
  Room.areaOf().process(b);
  assert.ok(!Room.matchOf(a));
  const c = actor(), d = actor(), second = await match(c, d, 'runelink');
  assert.ok(first.allocation.table === second.allocation.table);
  assert.equal(a.getLocation().equals(c.getLocation()), false);
  assert.equal(a.getInterfaceId(), -1);
});

test('Games Room lifecycle: held stool waits for release and snapshots the return room', async () => {
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const access = require('../plugins/minigames/gamesroom/Access.GamesRoom');
  const a = actor(), b = actor(), first = await match(a, b, 'runelink');
  a.getMovementQueue().setBlockMovement(true);
  a.getPacketSender().sendInterfaceRemoval();
  Room.areaOf().process(b);
  assert.ok(!Room.matchOf(a));
  assert.ok(a.getLocation().equals(first.seats[0]));
  assert.equal(access.roomGame(PlayerSave.fromPlayer(a).getPosition()), 'runelink');
  const second = await match(actor(), actor(), 'runelink');
  assert.ok(first.allocation.table !== second.allocation.table);
  assert.ok(a.getLocation().equals(first.seats[0]));
  a.getMovementQueue().setBlockMovement(false);
  Room.areaOf().process(a);
  assert.equal(access.roomGame(a.getLocation()), 'runelink');
  const third = await match(actor(), actor(), 'runelink');
  assert.ok(first.allocation.table === third.allocation.table);
});

test('Games Room lifecycle: contradictory board resumes leave the match intact', async () => {
  const a = actor(), b = actor(), m = await match(a, b, 'runelink');
  const resign = button('boardgames_runelink:resign');
  for (const fields of [{ groupId: 77 }, { childId: resign.childId + 1 }]) {
    await a.nativeConnection.dispatch([{ ...resign, type: 'dialogue_continue', childIndex: 1, ...fields }]);
    a.nativeConnection.processTurnPackets();
    assert.equal(m.state.result, null);
  }
  await choice(a, 1, resign.widgetId);
  assert.equal(m.state.result.winner, 1);
});

test('Games Room lifecycle: a snapshot saves the return room without moving a seated player', async () => {
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const access = require('../plugins/minigames/gamesroom/Access.GamesRoom');
  const a = actor(), b = actor(), m = await match(a, b, 'runelink');
  assert.equal(access.roomGame(PlayerSave.fromPlayer(a).getPosition()), 'runelink');
  assert.ok(a.getLocation().equals(m.seats[0]));
  assert.equal(Room.matchOf(a), m);
  await click(m.players[m.state.turn], 'boardgames_runelink:column0');
  assert.equal(m.turns, 1);
});

test('Games Room lifecycle: viewer redraw rejects old Close and leaves a replacement board alone', async () => {
  const Viewer = require('../plugins/minigames/gamesroom/Spectator.GamesRoom');
  const a = actor(), b = actor(), v = actor(), m = await match(a, b, 'runelink');
  const table = m.allocation.playingTable, at = table.getLocation();
  v.moveTo(at.clone().transform(0, -1));
  placementTick();
  await v.nativeConnection.dispatch([{ type: 'object_option', id: table.getId(), x: at.getX(), y: at.getY(), clickType: 1 }]);
  v.nativeConnection.processTurnPackets();
  for (let i = 0; i < 12 && !Viewer.viewOf(v); i++) {
    core.TaskManager.processWalkTo(v.getIndex());
    core.TaskManager.process();
    placementTick();
  }
  assert.ok(Viewer.viewOf(v) === m);
  await v.nativeConnection.dispatch([button('boardgames_runelink:close')]);
  play(v);
  v.nativeConnection.processTurnPackets();
  assert.ok(Viewer.viewOf(v) === m);
  v.getPacketSender().sendInterface(v.getInterfaceId());
  const replacement = main(v);
  Room.areaOf().process(v);
  assert.ok(!Viewer.viewOf(v));
  assert.equal(main(v), replacement);
  assert.ok(Room.matchOf(a) === m);
});

test('Games Room lifecycle: rank overlay yields to a same-group replacement even on shutdown', () => {
  const p = actor(), sender = p.getPacketSender();
  const hud = core.CacheDefinitions.getComponentId('toplevel_osrs_stretch:overlay_hud');
  p.setLocation(new core.Location(2188, 4948, 0));
  Room.areaOf().process(p);
  const original = sender.getSubInterfaceAt(hud);
  play(p);
  assert.notEqual(sender.getSubInterfaceAt(hud), original);
  sender.sendSubInterface(hud, original.groupId, 1);
  const replacement = sender.getSubInterfaceAt(hud);
  Room.areaOf().process(p);
  PM.emitServerShutdown({ timestamp: Date.now() });
  Room.leave(p);
  assert.equal(sender.getSubInterfaceAt(hud), replacement);
  sender.closeSubInterfaceMount(replacement);
});

test('Games Room lifecycle: an older challenge still works after Play and a newer challenger leaving', async () => {
  const a = actor(), b = actor(), c = actor();
  await invite(a, b);
  await invite(c, b);
  play(b);
  Room.leave(c);
  assert.equal(core.MultiChatboxPrompt.getPending(b), null);
  assert.ok(Room.invitation(a, b));
  await challenge(b, a);
  await click(b, 'boardgames_runelink_options:challenge');
  assert.ok(Room.matchOf(b) && Room.matchOf(a) === Room.matchOf(b));
});

test('Games Room lifecycle: queued option replies leave replacement native menus usable', async () => {
  const { DialogueChainBuilder } = require('../dist/game/model/dialogues/builders/DialogueChainBuilder');
  const { OptionDialogue } = require('../dist/game/model/dialogues/entries/impl/OptionDialogue');
  for (const type of ['dialogue_continue', 'widget_action']) {
    const a = actor(), b = actor();
    await invite(a, b);
    const widgetId = OptionDialogue.OPTIONS_WIDGET_ID;
    const reply = () => type === 'dialogue_continue' ? { type, widgetId, childIndex: 1 }
      : { type, widgetId, groupId: 219, childId: 1, buttonNum: 1, slot: 1 };
    await b.nativeConnection.dispatch([reply()]);
    let answers = 0;
    const native = new OptionDialogue(0, { executeOption() { answers++; } }, 'First', 'Second');
    b.getDialogueManager().startDialogues(new DialogueChainBuilder().add(native));
    play(b);
    b.nativeConnection.processTurnPackets();
    Room.areaOf().process(a);
    assert.equal(answers, 0);
    assert.ok(Room.invitation(a, b));
    assert.equal(Room.matchOf(b), undefined);
    await b.nativeConnection.dispatch([reply()]);
    b.nativeConnection.processTurnPackets();
    assert.equal(answers, 1);
  }
});

// Client bytes of the buttons that open a main window, and the window.
const WINDOWS = { 'All Settings': ['1700740020ffffffff', 134], 'equipment stats': ['1701830001ffffffff', 84],
  'items kept on death': ['1701830005ffffffff', 4], 'price checker': ['1701830003ffffffff', 464], 'XP drops setup': ['1900a00006ffffffff', 137] };
const ACCEPT = '3e008100db0001', DECLINE = '3e008200db0001';
/** Both clicks arrive in one tick, and the player's turn runs them in that order. `between` happens before the turn. */
async function sameTick(player, frames, between = () => {}) {
  const packets = decodeClientPackets(Buffer.from(frames.join(''), 'hex'));
  assert.equal(packets.length, frames.length);
  await player.nativeConnection.dispatch(packets);
  between();
  player.nativeConnection.processTurnPackets();
}

test('Games Room lifecycle: a window opened in the tick of Accept or Decline does not cost the answer', async () => {
  for (const [name, [open, group]] of Object.entries(WINDOWS)) {
    const a = actor(), b = actor(), c = actor(), d = actor();
    await sameTick(b, [open]);
    assert.equal(b.getInterfaceId(), group, `${name} opens`);
    b.getPacketSender().sendInterfaceRemoval();
    await invite(a, b);
    await sameTick(b, [open, ACCEPT]);
    assert.equal(b.getInterfaceId(), core.CacheDefinitions.getInterfaceId('boardgames_runelink_options'), `Accept after ${name}`);
    assert.ok(Room.invitation(a, b));
    Room.areaOf().process(a);
    Room.areaOf().process(b);
    await click(b, 'boardgames_runelink_options:challenge');
    assert.ok(Room.matchOf(a) && Room.matchOf(a) === Room.matchOf(b), `the game starts after ${name}`);

    await invite(c, d);
    const said = [], send = c.sendMessage.bind(c);
    c.sendMessage = text => { said.push(String(text)); return send(text); };
    await sameTick(d, [open, DECLINE]);
    assert.ok(!Room.invitation(c, d));
    assert.deepEqual(said, [`${d.getDisplayName()} declined your challenge.`], `Decline after ${name}`);
    for (const p of [a, b, c, d]) Room.leave(p);
  }
});

test('Games Room lifecycle: a refused or stale Accept starts nothing and keeps the window', async () => {
  const [open, group] = WINDOWS['All Settings'];
  const refusals = {
    'in combat': p => p.getCombat().setUnderAttack(actor()),
    dead: p => p.setHitpoints(0),
    leaving: p => { p.isLeavingWorld = () => true; },
    teleporting: p => p.setTeleporting(true),
    'forced to move': p => p.setForceMovement(new core.ForceMovement(p.getLocation().clone(), new core.Location(1, 0), 0, 60, 0, 819)),
    trading: p => p.setStatus(core.PlayerStatus.TRADING),
    duelling: p => p.setStatus(core.PlayerStatus.DUELING),
  };
  for (const [reason, refuse] of Object.entries(refusals)) for (const side of [0, 1]) {
    const pair = [actor(), actor()], [a, b] = pair;
    await invite(a, b);
    await sameTick(b, [open]);
    await sameTick(b, [ACCEPT], () => refuse(pair[side]));
    assert.ok(!Room.matchOf(a) && !Room.matchOf(b), reason);
    assert.ok(!Room.invitation(a, b), reason);
    assert.notEqual(b.getInterfaceId(), core.CacheDefinitions.getInterfaceId('boardgames_runelink_options'), reason);
    if (reason !== 'dead' && reason !== 'leaving') assert.equal(b.getInterfaceId(), group, `${reason}: the window stays`);
    pair[side].setStatus(core.PlayerStatus.NONE);
    pair[side].setForceMovement(null);
    delete pair[side].isLeavingWorld;
  }
  // The challenger sat down with someone else before the answer ran.
  const a = actor(), b = actor(), c = actor();
  await invite(a, b);
  await invite(a, c);
  await choice(c, 1);
  await sameTick(b, [open]);
  await b.nativeConnection.dispatch(decodeClientPackets(Buffer.from(ACCEPT, 'hex')));
  await click(c, 'boardgames_runelink_options:challenge');
  const m = Room.matchOf(a);
  assert.ok(m && m === Room.matchOf(c));
  b.nativeConnection.processTurnPackets();
  assert.equal(Room.matchOf(b), undefined);
  assert.equal(Room.matchOf(a), m);
  assert.equal(b.getInterfaceId(), group);
});

/** One game tick for everybody: walks to a target, movement, tasks and areas. */
function everyoneTicks(count) {
  for (let i = 0; i < count; i++) {
    for (const p of actors) {
      p.getMovementQueue().processEntityPursuit();
      p.getMovementQueue().process();
      core.TaskManager.processWalkTo(p.getIndex());
    }
    core.TaskManager.process();
    for (const p of actors) { AreaManager.process(p); p.resetUpdating(); }
  }
}
const saidTo = player => {
  const said = [], send = player.sendMessage.bind(player);
  player.sendMessage = text => { said.push(String(text)); return send(text); };
  return said;
};
const asked = player => !!core.MultiChatboxPrompt.getPending(player);

/** The native click on a widget, as decoded packets that have not run yet. */
function pressed(name) {
  const frame = Buffer.alloc(9);
  frame[0] = 23; // rev241 IF_BUTTON1
  frame.writeInt32BE(core.CacheDefinitions.getComponentId(name), 1);
  frame.writeInt32BE(-1, 5);
  return decodeClientPackets(frame);
}
async function turn(player, packets) {
  await player.nativeConnection.dispatch(packets);
  player.nativeConnection.processTurnPackets();
}

test('Games Room lifecycle: a challenger still walking to somebody else stays on the stool', async () => {
  const a = actor(), b = actor(), other = actor();
  other.moveTo(new core.Location(2212, 4960, 0));
  placementTick();
  await invite(a, b);
  await choice(b, 1);
  const trade = decodeClientPackets(Buffer.from([45, 0, other.getIndex() >> 8, other.getIndex() & 255]));
  assert.deepEqual(trade, [{ type: 'player_option', index: other.getIndex(), option: 2 }]);
  await turn(a, trade);
  everyoneTicks(1);
  assert.ok(a.getMovementQueue().size() > 0, 'on the way to the trade');
  await turn(b, pressed('boardgames_runelink_options:challenge'));
  const m = Room.matchOf(a);
  assert.ok(m && m === Room.matchOf(b), 'the game starts');
  for (const p of actors) p.resetUpdating(); // The challenger's turn came before this click, so the tick ends here.
  everyoneTicks(15);
  assert.equal(m.state.result, null);
  for (const [side, p] of [a, b].entries()) assert.ok(p.getLocation().equals(m.seats[side]));
});

test('Games Room lifecycle: a challenged player reading another box is asked once it closes', async () => {
  const { DialogueChainBuilder } = require('../dist/game/model/dialogues/builders/DialogueChainBuilder');
  const { StatementDialogue } = require('../dist/game/model/dialogues/entries/impl/StatementDialogue');
  const a = actor(), b = actor();
  b.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, 'Something else.')));
  const box = b.getPacketSender().getChatboxGroupId();
  assert.ok(box > 0);
  await invite(a, b);
  assert.equal(b.getPacketSender().getChatboxGroupId(), box, 'the box stays');
  assert.equal(asked(b), false);
  b.getPacketSender().sendInterfaceRemoval();
  everyoneTicks(1);
  assert.equal(asked(b), true, 'then the question comes');
  b.getPacketSender().sendInterfaceRemoval();
  everyoneTicks(2);
  assert.equal(asked(b), false, 'once');
  await invite(a, b);
  await choice(b, 1);
  await click(b, 'boardgames_runelink_options:challenge');
  assert.ok(Room.matchOf(a) && Room.matchOf(a) === Room.matchOf(b));
});

test('Games Room lifecycle: a rematch is asked beside the open result', async () => {
  const a = actor(), b = actor();
  await match(a, b, 'runelink');
  await click(a, 'boardgames_runelink:resign');
  const board = core.CacheDefinitions.getInterfaceId('boardgames_runelink');
  assert.equal(b.getInterfaceId(), board);
  await invite(a, b);
  assert.equal(b.getInterfaceId(), board, 'the result stays');
  assert.equal(asked(b), true);
  await choice(b, 1);
  await click(b, 'boardgames_runelink_options:challenge');
  assert.ok(Room.matchOf(a) && Room.matchOf(a) === Room.matchOf(b));
});

test('Games Room lifecycle: a challenger hears it when the other player leaves at the options', async () => {
  const leaving = {
    'their turn first': (a, b) => { b.isLeavingWorld = () => true; Room.areaOf().process(b); },
    "the challenger's turn first": (a, b) => { b.isLeavingWorld = () => true; Room.areaOf().process(a); },
    logout: (a, b) => PM.emitPlayerLogout({ player: b, username: b.getUsername() }),
  };
  for (const [how, leave] of Object.entries(leaving)) {
    const a = actor(), b = actor();
    await invite(a, b);
    await choice(b, 1);
    const said = saidTo(a);
    leave(a, b);
    for (const p of [b, a]) Room.areaOf().process(p);
    assert.ok(!Room.invitation(a, b), how);
    assert.deepEqual(said, [`${b.getDisplayName()} declined your challenge.`], how);
  }
});

test('Games Room lifecycle: a server stop tells both players the game is a draw', async () => {
  const a = actor(), b = actor();
  await match(a, b, 'runelink');
  const said = [saidTo(a), saidTo(b)];
  PM.emitServerShutdown({ timestamp: Date.now() });
  assert.deepEqual(said, [['The game is a draw.'], ['The game is a draw.']]);
});

for (const menu of ['the game choice', 'their own rune options', 'the options of another challenge']) {
  test(`Games Room lifecycle: a player with ${menu} open is asked beside it`, async () => {
    const a = actor(), b = actor(), c = actor();
    if (menu === 'the options of another challenge') {
      await invite(c, b);
      await choice(b, 1);
    } else {
      await challenge(b, c);
      await click(b, 'boardgames_challenge:runelink');
      if (menu !== 'the game choice') await click(b, 'boardgames_challenge:select');
    }
    const open = b.getInterfaceId();
    assert.ok(open > 0);
    await invite(a, b, 'draughts');
    assert.equal(b.getInterfaceId(), open, 'the menu stays');
    assert.equal(asked(b), true);
    await choice(b, 1);
    assert.equal(b.getInterfaceId(), core.CacheDefinitions.getInterfaceId('boardgames_draughts_options'));
    await click(b, 'boardgames_draughts_options:challenge');
    assert.ok(Room.matchOf(a) && Room.matchOf(a) === Room.matchOf(b));
  });
}
