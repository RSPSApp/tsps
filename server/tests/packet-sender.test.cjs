// Run after `yarn build`: node --test tests/packet-sender.test.cjs
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { PacketSender } = require('../dist/net/packet/PacketSender');

test('server chat translates legacy colour tags into native font markup', () => {
  const frames = [];
  const sender = Object.assign(Object.create(PacketSender.prototype), {
    player: { getSession: () => ({ sendClientPacket: frame => frames.push(frame) }) },
  });
  sender.sendMessage('@red@Warning @whi@white @gre@green @bla@black');
  sender.sendTypedMessage(14, '@dre@Pet @or2@announcement');
  const text = frame => frame.toString('latin1', 3, frame.indexOf(0, 3));
  assert.equal(text(frames[0]), '<col=ff0000>Warning <col=ffffff>white <col=00ff00>green <col=000000>black');
  assert.equal(text(frames[1]), '<col=800000>Pet <col=ff7000>announcement');
  sender.sendMessage('<col=123456>Native</col> email@example.com @xyz@');
  assert.equal(text(frames[2]), '<col=123456>Native</col> email@example.com @xyz@');

  const { encodeChatMessage } = require('../dist/net/protocol/ClientProtocol');
  for (const kind of ['public', 'private_in', 'private_out', 'channel', 'clan', 'trade']) {
    assert.equal(text(encodeChatMessage(kind, '@red@literal')), '@red@literal', `${kind} keeps player-authored text literal`);
  }
  assert.equal(text(encodeChatMessage('server', '@blu@Notice')), '<col=0000ff>Notice');
});

const sender = (interfaceId, tracked) => ({
  resetInterfaceState: () => interfaceId,
  closeTrackedInterfaces: () => tracked,
  endBankSearch() {},
  emitInterfaceClosed() {},
  sendSubInterface() {},
  player: { getSession: () => ({ sendClientPacket: () => true }) },
});

test('sendInterfaceRemoval keeps its `this` contract when nothing is open', () => {
  // The Slayer assignment chain calls .sendMessage() on this result; an
  // undefined return used to crash the right-click path with no interface open.
  const none = sender(-1, false);
  assert.equal(PacketSender.prototype.sendInterfaceRemoval.call(none), none);
  const tracked = sender(1, true);
  assert.equal(PacketSender.prototype.sendInterfaceRemoval.call(tracked), tracked);
});

test('a method that returns the sender returns it with the connection gone too, so a chained call still runs', () => {
  // Pouring water on Demon Slayer's drain used to stop at its second sound, with the bucket emptied and the key not washed down.
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { Location } = require('../dist/game/model/Location');
  const { Skill } = require('../dist/game/model/Skill');
  let sent = 0;
  const session = new PlayerSession({ kind: 'test', isOpen: () => false, send: () => { sent++; return true; }, close() {} });
  const player = new Player(session);
  session.setPlayer(player);
  assert.equal(session.sendClientPacket(Buffer.from([0])), false, 'no connection');
  const at = new Location(3222, 3218, 0);
  const item = { getId: () => 1, getPosition: () => at, getItem: () => ({ getId: () => 995, getAmount: () => 5 }), getOwner: () => null };
  const out = player.getPacketSender();
  for (const [method, ...args] of [
    ['sendSoundEffect', 2582, 1, 0, 1],
    ['sendSound', 2582, 1, 0],
    ['sendSpecialMessage', 'name', 16, 'text'],
    ['sendRunEnergy'],
    ['sendRunStatus'],
    ['sendInteractionOption', 'Attack', 2, true],
    ['sendInteractionOption', null, 2, true],
    ['sendProjectile', at, new Location(3225, 3218, 0), 0, 60, 100, 40, 30, null, 20],
    ['createGroundItem', item],
    ['alterGroundItem', item],
    ['deleteGroundItem', item],
    ['sendSkill', Skill.ATTACK],
  ]) assert.equal(out[method](...args), out, method);
  assert.equal(sent, 0);
});

test('sendSystemUpdate emits the SYSTEM_UPDATE packet (opcode 220, big-endian seconds)', () => {
  // The legacy implementation wrote opcode 114 (WIDGET_SET_ANIMATION) with a
  // little-endian short, which the web client misparsed and stalled the batch.
  const frames = [];
  const fake = {
    resetInterfaceState: () => -1,
    closeTrackedInterfaces: () => false,
    sendSubInterface() {},
    player: { getSession: () => ({ sendClientPacket: (frame) => { frames.push(frame); return true; } }) },
  };
  const result = PacketSender.prototype.sendSystemUpdate.call(fake, 125);
  assert.equal(result, fake);
  assert.equal(frames.length, 1);
  assert.deepEqual(Buffer.from(frames[0]), Buffer.from([220, 0, 0, 0, 125]));
});

test('sendHideNpcOps emits opcode 148 with the native global boolean', () => {
  const frames = [];
  const fake = Object.assign(Object.create(PacketSender.prototype), {
    player: { getSession: () => ({ sendClientPacket: (frame) => { frames.push(Buffer.from(frame)); return true; } }) },
  });
  assert.equal(fake.sendHideNpcOps(true), fake);
  assert.equal(fake.sendHideNpcOps(false), fake);
  assert.deepEqual(frames, [Buffer.from([148, 1]), Buffer.from([148, 0])]);
});

test('sendHideObjOps emits opcode 149 with the native global ground-item boolean', () => {
  const frames = [];
  const fake = Object.assign(Object.create(PacketSender.prototype), {
    player: { getSession: () => ({ sendClientPacket: (frame) => { frames.push(Buffer.from(frame)); return true; } }) },
  });
  assert.equal(fake.sendHideObjOps(true), fake);
  assert.equal(fake.sendHideObjOps(false), fake);
  assert.deepEqual(frames, [Buffer.from([149, 1]), Buffer.from([149, 0])]);
});

test('sendTab runs toplevel_sidebutton_switch (script 915) rather than writing a 1-byte opcode 106', () => {
  // 106 is WIDGET_SET_HIDDEN (uid + hidden, five bytes), so the old one-byte packet was
  // dropped by the encoder and the tab never switched: quick-prayer setup, alchemy's return
  // to the spellbook and ring alchemy's inventory tab all silently did nothing.
  const frames = [];
  const fake = Object.assign(Object.create(PacketSender.prototype), {
    player: { getSession: () => ({ sendClientPacket: (frame) => { frames.push(Buffer.from(frame)); return true; } }) },
  });
  for (const tab of [3, 5, 6]) {
    const result = fake.sendTab(tab);
    assert.equal(result, fake, 'chainable');
    const frame = frames.at(-1);
    assert.equal(frame[0], 170, 'RUN_CLIENT_SCRIPT');
    assert.equal(frame.readUInt16BE(1), 8, 'script id + one integer argument');
    assert.equal(frame.readUInt16BE(3), 915, 'toplevel_sidebutton_switch');
    assert.equal(frame[5], 1, 'one argument');
    assert.equal(frame[6], 1, 'integer argument tag');
    assert.equal(frame.readInt32BE(7), tab, 'the tab index');
  }
  assert.equal(frames.length, 3);
});

test('sendCollectionLogSnapshot emits opcode 190 with the owned collection_log items', () => {
  let frame;
  const fake = {
    player: { getSession: () => ({ sendClientPacket: (bytes) => { frame = bytes; return true; } }) },
  };
  const result = PacketSender.prototype.sendCollectionLogSnapshot.call(fake, [
    { slot: 0, itemId: 13247, quantity: 1 },
    { slot: 1, itemId: 20659, quantity: 1 },
  ]);
  assert.equal(result, fake);
  const buf = Buffer.from(frame);
  assert.equal(buf[0], 190);
  assert.equal(buf.readUInt16BE(1), 18);
  assert.equal(buf.readUInt16BE(3), 2);
  assert.equal(buf.readUInt16BE(5), 0);
  assert.equal(buf.readUInt16BE(7), 13247);
  assert.equal(buf.readInt32BE(9), 1);
  assert.equal(buf.readUInt16BE(13), 1);
  assert.equal(buf.readUInt16BE(15), 20659);
  assert.equal(buf.readInt32BE(17), 1);
});

test("a dialogue box opened again resends its texts: the client turns 'Click here to continue' into 'Please wait...' on its own", () => {
  // Two NPC lines in a row (Gee): the second line's "Click here to continue" was skipped as
  // unchanged, so the client kept the "Please wait..." it shows after a continue click.
  const { FrameUpdater } = require('../dist/util/FrameUpdater');
  const frames = [];
  const updater = new FrameUpdater();
  const fake = {
    chatboxGroupId: -1,
    chatboxPauseOff: new Set(),
    subInterfaceTargets: new Map(),
    closedSubInterfaceTargets: new Set(),
    rememberSubInterface: PacketSender.prototype.rememberSubInterface,
    emitInterfaceClosed() {},
    setChatboxUnclamped() {},
    player: {
      getSession: () => ({ sendClientPacket: (frame) => { frames.push(Buffer.from(frame)); return true; } }),
      getFrameUpdater: () => updater,
    },
  };
  const CONTINUE = (231 << 16) | 5;
  const sent = () => frames.filter((frame) => frame.includes('Click here to continue')).length;
  for (let line = 0; line < 2; line++) {
    PacketSender.prototype.sendChatboxInterface.call(fake, 231);
    PacketSender.prototype.sendString.call(fake, 'Click here to continue', CONTINUE);
  }
  assert.equal(sent(), 2, 'sent with every line');
  // Without reopening, an unchanged text is still skipped.
  PacketSender.prototype.sendString.call(fake, 'Click here to continue', CONTINUE);
  assert.equal(sent(), 2);
});

test('chatbox replacement, explicit close and interface removal notify their previous group', () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const original = PluginManager.emitCustomEvent;
  const closed = [];
  const fake = Object.assign(Object.create(PacketSender.prototype), {
    chatboxGroupId: -1,
    chatboxPauseOff: new Set(),
    subInterfaceTargets: new Map(),
    closedSubInterfaceTargets: new Set(),
    inventoryOwners: new Map(),
    player: {
      getSession: () => ({ sendClientPacket: () => true }),
      getFrameUpdater: () => ({ clearGroup() {} }),
      getInterfaceId: () => -1,
    },
  });
  PluginManager.emitCustomEvent = (name, event) => {
    if (name === 'interface:closed') closed.push([event.interfaceId, fake.getChatboxGroupId()]);
  };
  try {
    fake.sendChatboxInterface(233);
    fake.sendChatboxInterface(231);
    fake.sendChatboxInterface(231);
    fake.closeInterface(231);
    fake.sendChatboxInterface(233);
    fake.closeTrackedInterfaces();
    assert.deepEqual(closed, [[233, 231], [231, -1], [233, -1]]);
  } finally { PluginManager.emitCustomEvent = original; }
});


test('interface script packets preserve 64-bit price totals', () => {
  const { encodeWidgetRunScript } = require('../dist/net/protocol/ClientProtocol');
  const frame = encodeWidgetRunScript(785, [12345678901n]);
  assert.equal(frame[8], 2, 'long argument tag');
  assert.equal(frame.readBigInt64BE(9), 12345678901n);
});

test('interface transitions emit close before replacement and changed after assignment', () => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const original = PluginManager.emitCustomEvent;
  const events = [];
  PluginManager.emitCustomEvent = (name, event) => events.push([name, event.interfaceId, event.player.interfaceId]);
  try {
    const player = { interfaceId: 464 };
    Player.prototype.setInterfaceId.call(player, 465);
    Player.prototype.setInterfaceId.call(player, 465);
    Player.prototype.setInterfaceId.call(player, -1);
    assert.deepEqual(events, [
      ['interface:closed', 464, 464],
      ['interface:changed', 465, 465],
      ['interface:changed', -1, -1],
    ]);
    assert.equal(player.interfaceId, -1);
  } finally { PluginManager.emitCustomEvent = original; }
});


test('NPC spawn payload preserves current-cache16-bit type IDs and a16-bit index/sentinel', () => {
  const { createNpcSyncState, encodeNpcSync } = require('../dist/net/protocol/ClientProtocol');
  const local = { x:3200, y:3200, level:0 };
  const views = [49,16433,16538].map((typeId, offset) => ({
    ...local, index:7+offset, typeId, rotation:0, walkDirection:-1, runDirection:-1,
  }));
  const body = encodeNpcSync(1, local, views, createNpcSyncState()).subarray(3);
  assert.equal(body.readUInt16BE(9),21);
  // count8, three spawns(index16, flags3, offsets5+5, rotation3, type16), sentinel16.
  assert.equal(body.subarray(11).toString('hex'),'0000070000003100080000403100090000409affff');
});

test('sub-interface mount ownership survives same-ID replacement, relocation and another player',async()=>{
  require('../dist/Server').Server.installProductionPathResolver();
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(process.cwd());
  const {PluginManager}=require('../dist/plugins/PluginManager');
  const {Player}=require('../dist/game/entity/impl/player/Player');
  const {PlayerSession}=require('../dist/net/PlayerSession');
  const {encodeWidgetCloseSub}=require('../dist/net/protocol/ClientProtocol');
  const core=PluginManager.getCoreApi();
  const target=core.CacheDefinitions.getComponentId('toplevel:overlay_atmosphere');
  const group=core.CacheDefinitions.getInterfaceId('fade_overlay');
  assert.ok(Number.isInteger(target)&&Number.isInteger(group));
  const delivered=[];
  const session=new PlayerSession({isOpen:()=>true,send:frame=>delivered.push(Buffer.from(frame))});
  const player=new Player(session);session.setPlayer(player);player.setUsername('mountowner');
  const sender=player.getPacketSender();
  const first=sender.mountSubInterface(target,group,1);
  assert.equal(Object.isFrozen(first),true,'a caller cannot mutate the sender-owned mount identity');
  assert.equal(sender.getSubInterfaceAt(target),first);
  assert.equal(sender.sendSubInterface(target,group,1),sender,'legacy chaining still returns the sender');
  const replacement=sender.getSubInterfaceAt(target);
  assert.notEqual(replacement,first,'same-ID remount has its own lifetime');
  const before=session.pendingPackets.length;
  assert.equal(sender.closeSubInterfaceMount(first),false,'delayed cleanup must not close the replacement');
  assert.equal(session.pendingPackets.length,before,'stale cleanup emits no native close packet');
  assert.equal(sender.closeSubInterfaceMount(replacement),true);
  assert.ok(session.pendingPackets.at(-1).equals(encodeWidgetCloseSub(target)));
  assert.equal(sender.getSubInterfaceAt(target),undefined);
  assert.equal(sender.closeSubInterfaceMount(replacement),false);
  const moving=sender.mountSubInterface(target,group,1);
  sender.sendSubInterface(target+1,group,1);
  assert.equal(sender.getSubInterfaceAt(target),undefined,'a group moved to another parent no longer occupies its old target');
  assert.equal(sender.closeSubInterfaceMount(moving),false);
  const moved=sender.getSubInterfaceAt(target+1);
  const otherSession=new PlayerSession({isOpen:()=>true,send:()=>{}}),other=new Player(otherSession);otherSession.setPlayer(other);
  const otherSender=other.getPacketSender(),otherMount=otherSender.mountSubInterface(target+1,group,1);
  assert.equal(otherSender.closeSubInterfaceMount(moved),false,'a different player cannot supply this sender a valid mount token');
  assert.equal(otherSender.getSubInterfaceAt(target+1),otherMount);
  assert.equal(otherSender.closeSubInterfaceMount(otherMount),true);
  assert.equal(sender.closeSubInterfaceMount(moved),true,'the legitimate current owner can still clean up');
  const prayerTarget=(161<<16)|81;
  const prayer=sender.mountSubInterface(prayerTarget,541,1);
  sender.sendTabInterface(5,17200);
  const afterPrayer=session.pendingPackets.length;
  assert.equal(sender.closeSubInterfaceMount(prayer),false,'legacy tab replacement also retires an old token');
  assert.equal(session.pendingPackets.length,afterPrayer);
  assert.equal(sender.getSubInterfaceAt(prayerTarget).groupId,77);
  const chatTarget=(162<<16)|568;
  const chat=sender.mountSubInterface(chatTarget,231,0);
  sender.sendChatboxInterface(233);
  assert.equal(sender.closeSubInterfaceMount(chat),false);
  const currentChat=sender.getSubInterfaceAt(chatTarget);
  sender.closeInterface(233);
  assert.equal(sender.closeSubInterfaceMount(currentChat),false,'native chatbox close retires the mount');
  sender.sendChatboxInterface(231);
  const removedChat=sender.getSubInterfaceAt(chatTarget);
  sender.sendInterfaceRemoval();
  assert.equal(sender.closeSubInterfaceMount(removedChat),false,'modal removal retires the chatbox mount');
  await Promise.resolve();
  assert.ok(delivered.length,'the actual session delivers the native mount/close packets');
});

test('tab and chatbox mounts close a group still mounted at another target, as mountSubInterface does', async () => {
  require('../dist/Server').Server.installProductionPathResolver();
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(process.cwd());
  const {Player}=require('../dist/game/entity/impl/player/Player');
  const {PlayerSession}=require('../dist/net/PlayerSession');
  const {encodeWidgetCloseSub}=require('../dist/net/protocol/ClientProtocol');
  const session=new PlayerSession({isOpen:()=>true,send:()=>{}});
  const player=new Player(session);session.setPlayer(player);player.setUsername('mountmover');
  const sender=player.getPacketSender();
  const sent=()=>session.pendingPackets.splice(0);
  const closes=(packets,target)=>packets.filter(packet=>packet.equals(encodeWidgetCloseSub(target))).length;
  const elsewhere=(161<<16)|50, tab=(161<<16)|75, chat=(162<<16)|568;
  // Tab path: the group moves from the other target to the tab slot.
  sender.sendSubInterface(elsewhere,320,1);sent();
  sender.sendTabInterface(75,320);
  assert.equal(closes(sent(),elsewhere),1,'the tab mount closes the old target');
  assert.equal(sender.getSubInterfaceAt(elsewhere),undefined);
  assert.equal(sender.getSubInterfaceAt(tab).groupId,320);
  // Magic tab path.
  sender.sendSubInterface(elsewhere,522,1);sent();
  sender.sendMagicTabInterface(522);
  assert.equal(closes(sent(),elsewhere),1,'the magic tab mount closes the old target');
  // Chatbox path.
  sender.sendSubInterface(elsewhere,270,0);sent();
  sender.sendChatboxInterface(270);
  assert.equal(closes(sent(),elsewhere),1,'the chatbox mount closes the old target');
  assert.equal(sender.getSubInterfaceAt(chat).groupId,270);
  // The same target again sends no close.
  sender.sendTabInterface(75,320);sent();sender.sendTabInterface(75,320);
  assert.equal(closes(sent(),tab),0,'remounting at the same tab sends no close');
});

test('a crater full of ground items goes as a snapshot and deltas, each inside one game message', () => {
  // A browser-host world drops the connection on a message over 64 KiB; Bounty Hunter bot loot
  // made one ground-items snapshot pass that, so dying there disconnected the player.
  const { MAX_GAME_MESSAGE_BYTES } = require('../dist/net/BinaryChannel');
  const frames = [];
  const player = { getUsername: () => 'p', getIndex: () => 1, getSession: () => ({ sendClientPacket: (frame) => { frames.push(frame); return true; } }) };
  const items = Array.from({ length: 5000 }, (_, id) => ({
    getId: () => id, getItem: () => ({ getId: () => 526, getAmount: () => 1 }),
    getPosition: () => ({ getX: () => 3423, getY: () => 4061, getZ: () => 0 }),
  }));
  new PacketSender(player).sendGroundItems(items);
  assert.ok(frames.length > 1);
  assert.ok(frames.every((frame) => frame.length <= MAX_GAME_MESSAGE_BYTES), 'every frame fits one message');
  assert.deepEqual(frames.map((frame) => frame[0]), [54, ...frames.slice(1).map(() => 55)], 'snapshot, then deltas');
  // Header: opcode, u16 size, i32 serial, u16 stack count.
  assert.equal(frames.reduce((total, frame) => total + frame.readUInt16BE(7), 0), items.length);
  new PacketSender(player).sendGroundItems([]);
  assert.equal(frames.at(-1)[0], 54, 'an empty view still clears the client');
});

test('spellbook mounts publish the world bypass and preserve quest stages in both modes', async (t) => {
  require('../dist/Server').Server.installProductionPathResolver();
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(process.cwd());
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { VARP_BYPASS_SPELL_QUEST_REQUIREMENTS } = require('../dist/net/packet/PacketSender');
  let enforce = true;
  const config = PluginManager.getPluginConfig.bind(PluginManager);
  t.mock.method(PluginManager, 'getPluginConfig', (key, fallback) =>
    key === 'quests:equipment-requirements' ? enforce : config(key, fallback));
  const stages = [[68, 0], [165, 30], [365, 3], [440, 15], [1003, 68]];
  for (const requirementsEnabled of [true, false]) {
    // Check the first mount in each mode as well as a subsequent mount.
    enforce = requirementsEnabled;
    const session = new PlayerSession({ isOpen: () => true, send: () => {} });
    const player = new Player(session); session.setPlayer(player);
    const sender = player.getPacketSender();
    for (const [id, stage] of stages) sender.sendConfig(id, stage);
    sender.sendVarbit(18314, 50);
    for (const spellbook of [1151, 12855]) {
      sender.sendTabInterface(6, spellbook);
      for (const [id, stage] of stages) assert.equal(sender.getVarp(id), stage);
      assert.equal(sender.getVarbit(18314), 50, 'Pandemonium remains complete');
      assert.equal(sender.getVarbit(1505), 1, 'Bones to Peaches stays unlocked');
      assert.equal(sender.getVarp(VARP_BYPASS_SPELL_QUEST_REQUIREMENTS), Number(!enforce));
      assert.equal(sender.getVarbit(4070), spellbook === 12855 ? 1 : 0);
    }
  }
});

// #6420: live moves Motherlode Mine pay-dirt with an in-view NPC teleport whose jump flag is clear
// (rsprox prints `teleport`, not `telejump`), which clients walk over the tick. NPC.teleportInView
// sends a moved NPC's re-add with that bit clear; any other move keeps it set.
test('an NPC moved in view without a jump is re-added with the teleport bit clear', () => {
  const { createNpcSyncState, encodeNpcSync } = require('../dist/net/protocol/ClientProtocol');
  const local = { x:3748, y:5675, level:0 };
  const base = { index:9, typeId:6564, rotation:0, walkDirection:-1, runDirection:-1, x:3748, y:5671, level:0 };
  const teleportBit = (jump) => {
    const state = createNpcSyncState();
    encodeNpcSync(1, local, [base], state);
    const body = encodeNpcSync(2, local, [{ ...base, y:5670, jump }], state).subarray(3).subarray(11);
    // count8, the old entry's removal (1 + 2 bits), then the re-add: index16, block1, worldView1, teleport1.
    const bit = 8 + 3 + 16 + 1 + 1;
    return (body[bit >> 3] >> (7 - (bit & 7))) & 1;
  };
  assert.equal(teleportBit(undefined), 1, 'a telejump or other move snaps');
  assert.equal(teleportBit(false), 0, 'teleportInView: clients walk it');
});

// An NPC that stepped earlier in the tick and is then telejumped (or moved in view) must go out as a
// re-add at its new tile: the encoder writes a walk direction ahead of a changed tile, so a step left
// on it sent a one-tile walk and clients kept the NPC where it was.
test('a telejump after a step in the same tick is re-added, not sent as the step', () => {
  require('../dist/Server').Server.installProductionPathResolver();
  const { createNpcSyncState, encodeNpcSync } = require('../dist/net/protocol/ClientProtocol');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  const { Location } = require('../dist/game/model/Location');
  const { Direction } = require('../dist/game/model/Direction');
  const direction = (dir) => PlayerSession.prototype.clientDirection.call(null, dir);
  const local = { x:2655, y:6382, level:0 };
  const entryType = (move) => {
    const npc = new NPC(12204, new Location(2655, 6371, 0));
    const view = () => ({ index:9, typeId:12204, rotation:0, x:npc.getLocation().getX(), y:npc.getLocation().getY(), level:0,
      walkDirection:direction(npc.getWalkingDirection()), runDirection:direction(npc.getRunningDirection()) });
    const state = createNpcSyncState();
    encodeNpcSync(1, local, [view()], state);
    // Its step this tick, as MovementQueue.process leaves it.
    npc.setLocation(new Location(2655, 6370, 0));
    npc.setWalkingDirection(Direction.SOUTH);
    move(npc);
    const body = encodeNpcSync(2, local, [view()], state).subarray(3).subarray(11);
    // count8, then the entry's update bit and its 2-bit type (1 walk, 3 removal for the re-add).
    return { update: (body[1] >> 7) & 1, type: (body[1] >> 5) & 3, direction: npc.getWalkingDirection().getId() };
  };
  assert.deepEqual(entryType((npc) => npc.telejump(new Location(2399, 6370, 0))), { update:1, type:3, direction:-1 },
    'a telejump 256 tiles away is re-added there');
  assert.deepEqual(entryType((npc) => npc.teleportInView(new Location(2655, 6368, 0))), { update:1, type:3, direction:-1 },
    'an in-view teleport is re-added too');
  assert.deepEqual(entryType(() => {}), { update:1, type:1, direction:Direction.SOUTH.getId() }, 'the step alone is a walk');
});

// Live lets the Abyssal Sire be attacked, and hit, on its walks (the rev 243 recording), which are in-view
// teleports; a telejump still takes its NPC out of reach for the tick.
test('an NPC moved in view stays a target on that tick; a telejumped one does not', async () => {
  require('../dist/Server').Server.installProductionPathResolver();
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(process.cwd());
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  const { Location } = require('../dist/game/model/Location');
  const { CombatFactory } = require('../dist/game/content/combat/CombatFactory');
  const npc = new NPC(5889, new Location(3107, 4781, 0));
  npc.teleportInView(new Location(3107, 4779, 0));
  assert.equal(npc.isNeedsPlacement(), true, 'still placed, for the view');
  assert.equal(CombatFactory.beingPlaced(npc), false);
  npc.resetUpdating();
  npc.telejump(new Location(3107, 4777, 0));
  assert.equal(CombatFactory.beingPlaced(npc), true);
});

// Live clears the Abyssal Sire's target as it turns puppet and walks (rsprox `facing type=reset` with the
// transformation and each in-view teleport); a re-add that left it out kept the Sire facing the player.
test('an NPC re-added without a target clears the target the client had', () => {
  const { createNpcSyncState, encodeNpcSync } = require('../dist/net/protocol/ClientProtocol');
  const local = { x:3107, y:4775, level:0 };
  const base = { index:9, typeId:5890, rotation:0, walkDirection:-1, runDirection:-1, x:3107, y:4781, level:0 };
  const readd = (before, after) => {
    const state = createNpcSyncState();
    encodeNpcSync(1, local, [{ ...base, interactionIndex: before }], state);
    const body = encodeNpcSync(2, local, [{ ...base, ...after }], state).subarray(3).subarray(11);
    // count8, the old entry's removal (1 + 2 bits), then the re-add: index16, block1.
    const bit = 8 + 3 + 16;
    return { block: (body[bit >> 3] >> (7 - (bit & 7))) & 1, hex: body.toString('hex') };
  };
  const cleared = readd(32769, { typeId:5889 });
  assert.equal(cleared.block, 1, 'a type change sends the reset');
  // FACE_ENTITY's target 0xffffff as shortLEA then byteA.
  assert.ok(cleared.hex.endsWith('7fff7f'), cleared.hex);
  assert.equal(readd(32769, { y:4779, jump:false }).block, 1, 'so does an in-view teleport');
  assert.equal(readd(undefined, { typeId:5889 }).block, 0, 'nothing to clear: no block');
});

// Live's sleeping Abyssal Sire comes into view facing a tile south of it (rsprox `facing coord=(3111, 4763, 0)` with
// each add, 6 of 6): the tile it keeps facing goes to every client that adds it, and only then.
test('an NPC holding a face tile sends it to each client that adds it', () => {
  const { createNpcSyncState, encodeNpcSync } = require('../dist/net/protocol/ClientProtocol');
  const local = { x:3110, y:4782, level:0 };
  const sire = { index:9, typeId:5886, rotation:0, walkDirection:-1, runDirection:-1, x:3107, y:4791, level:0,
    heldFaceTile: { x:3111, y:4763 } };
  const state = createNpcSyncState();
  const body = (tick) => encodeNpcSync(tick, local, [sire], state).subarray(3).subarray(11);
  const added = body(1);
  // count8 (0), then the add: index16, block1.
  assert.equal((added[3] >> 7) & 1, 1, 'the add carries a block');
  assert.ok(added.toString('hex').endsWith('0c27129b'), added.toString('hex'));
  const kept = body(2);
  assert.equal(kept[1] >> 7, 0, 'in view already: no block');
});

test('NPC.teleportInView keeps a real NPC in view without the jump flag, for the tick only', async () => {
  require('../dist/Server').Server.installProductionPathResolver();
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(process.cwd());
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  const { Location } = require('../dist/game/model/Location');
  const npc = new NPC(6564, new Location(3748, 5671, 0));
  npc.teleportInView(new Location(3748, 5670, 0));
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [3748, 5670]);
  assert.equal(npc.isTelejumping(), true, 'kept in view (World.staysInViewWhenPlaced)');
  assert.equal(npc.isTeleportingWithoutJump(), true, 'PlayerSession sends its view with jump: false');
  npc.resetUpdating();
  assert.equal(npc.isTelejumping(), false);
  assert.equal(npc.isTeleportingWithoutJump(), false);
  npc.telejump(new Location(3748, 5669, 0));
  assert.equal(npc.isTeleportingWithoutJump(), false, 'a telejump keeps the jump flag');
});

test('sendPrivateMessage puts the sender chat icons before the display name', () => {
  const { Misc } = require('../dist/util/Misc');
  const frames = [];
  const sender = Object.assign(Object.create(PacketSender.prototype), {
    player: { getSession: () => ({ sendClientPacket: frame => frames.push(frame) }) },
  });
  const packed = Misc.textPack('hello');
  sender.sendPrivateMessage({
    getDisplayName: () => 'Alice',
    getChatIcons: () => [2],
    getIndex: () => 4,
  }, packed, packed.length);
  assert.match(frames[0].toString('latin1'), /\x03<img=2>Alice\0/, 'incoming line names the sender with their chat icons');
});
