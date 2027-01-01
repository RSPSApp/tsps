// From server/: node --test tests/garden-of-tranquillity-scenes.test.cjs (after yarn build).
// Garden of Tranquillity's two cutscenes against the user's RSProx capture `GardenOfTraquility` (rev 243), on real
// Players, the real map, the dialogue dump and the real task scheduler; the expected packets below are the capture's,
// at their ticks counted from each scene's trigger:
// - the Falador guards scene: the trolley used on the statue at capture tick 6513 (= 0), to the trolley loaded at 6672;
// - the finale: the continue on King Roald's last line at capture tick 7831 (= 0), to the Queen's lines at 8020;
// - a logout inside either scene puts the player at the scene's exit.
const { MODES, ownSong } = require('./helpers/own-song.cjs');
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
process.env.BROWSER_HOST = '1';
process.env.DISABLE_PLAYER_BOTS = '1';
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager: PM } = require('../dist/plugins/PluginManager');

let core;
let falador;
let finale;
const calls = { seen: [], trolley: [], aborted: [] };
let next = 1;

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [[2965, 3382], [2965, 3405], [3230, 3485], [3230, 3470]]) core.RegionManager.loadMapFiles(x, y);
  falador = require('../plugins/quests/garden/Falador.GardenOfTranquillity')(PM.createApi('GardenFaladorScene'), {
    onSeen: (p) => calls.seen.push([p, clock.now]),
    onTrolley: (p) => calls.trolley.push([p, clock.now]),
    onAbort: (p, logout) => calls.aborted.push([p, logout]),
  });
  finale = require('../plugins/quests/garden/Finale.GardenOfTranquillity')(PM.createApi('GardenFinaleScene'), {
    onAbort: (p, logout) => calls.aborted.push([p, logout]),
  });
});

const clock = { now: 0 };
const seq = (name) => core.CacheDefinitions.getSeqId(name);
const npcId = (name) => core.CacheDefinitions.getNpcId(name);
const varbit = (name) => core.CacheDefinitions.getVarbitId(name);
const varp = (name) => core.CacheDefinitions.getVarpId(name);
const uid = (group, child) => (group << 16) | child;

/** A logged-in player whose packets, overheads and animations are logged against the scene clock. */
function login(t, [x, y, z]) {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  let connected = true;
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => connected,
    send: () => true, close() { connected = false; }, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const p = new Player(session);
  session.setPlayer(p);
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const connection = new ClientConnection(channel);
  connection.player = p;
  /** The player's click on the chatbox's "Click here to continue". */
  const cont = async () => {
    await connection.dispatch([{ type: 'dialogue_continue', widgetId: p.getPacketSender().getChatboxGroupId() << 16, childIndex: -1 }]);
    connection.processTurnPackets();
  };
  p.setUsername(`gardenscene${next++}`);
  p.setAttribute('bot-skip-persistence', true);
  p.setLocation(new core.Location(x, y, z));
  t.mock.method(p, 'onAdd', () => {});
  core.World.getPlayers().add(p);
  const log = [];
  const sender = p.getPacketSender();
  /** A copy's coordinates as the source tiles the capture prints. */
  const source = (cx, cy) => {
    const area = p.getArea?.();
    if (area?.toSource && area.contains?.(new core.Location(cx, cy, p.getLocation().getZ()))) {
      const at = area.toSource(new core.Location(cx, cy, 0));
      return [at.getX(), at.getY()];
    }
    return [cx, cy];
  };
  const wrap = (name, record) => {
    const original = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { record(...args); return original(...args); });
  };
  wrap('sendVarbit', (id, value) => log.push([clock.now, 'varbit', id, value]));
  wrap('sendConfig', (id, value) => log.push([clock.now, 'varp', id, value]));
  wrap('sendCameraMoveTo', (cx, cy, h, r) => log.push([clock.now, 'move', ...source(cx, cy), h, r.rate, r.rate2]));
  wrap('sendCameraLookAt', (cx, cy, h, r) => log.push([clock.now, 'look', ...source(cx, cy), h, r.rate, r.rate2]));
  for (const name of ['sendHideNpcOps', 'sendHideObjOps']) wrap(name, hidden => log.push([clock.now, 'menu', name, hidden]));
  wrap('sendCameraReset', () => log.push([clock.now, 'camera-reset']));
  wrap('sendSong', (id) => log.push([clock.now, 'song', id]));
  // With the track the jingle goes out after (sendJingle sends the current track first).
  wrap('sendJingle', (id, lengthMs) => log.push([clock.now, 'jingle', id, lengthMs, p.getSession().getCurrentMusicTrack()]));
  wrap('closeSubInterfaceMount', () => log.push([clock.now, 'fade-close']));
  wrap('sendSoundEffect', (id) => log.push([clock.now, 'sound', id]));
  wrap('sendTypedMessage', (type, text) => log.push([clock.now, 'history', text]));
  wrap('mountSubInterface', (target, group, type, options) => {
    if (group === 174) log.push([clock.now, 'fade', ...options.postScripts[0].args]);
  });
  wrap('sendTabInterface', (tab, group) => log.push([clock.now, 'tab', tab, group]));
  let head = null;
  let anim = null;
  wrap('sendNpcHeadOnInterface', (id) => { head = id; });
  wrap('sendPlayerHeadOnInterface', () => { head = 'player'; });
  wrap('sendInterfaceAnimation', (target, id) => { anim = id; });
  wrap('sendInterfaceFlagsRange', (target, from, to, flags) => {
    if (target === uid(231, 5) || target === uid(217, 5) || target === uid(229, 4)) log.push([clock.now, 'continue', flags]);
  });
  wrap('sendString', (text, target) => {
    if (target === uid(231, 6) || target === uid(217, 6)) log.push([clock.now, 'chat', head, anim, text]);
    if (target === uid(229, 3)) log.push([clock.now, 'box', text]);
  });
  const watch = (mobile, who) => {
    const say = mobile.forceChat.bind(mobile);
    mobile.forceChat = (text) => { log.push([clock.now, 'say', who, text]); return say(text); };
    const animate = mobile.performAnimation.bind(mobile);
    mobile.performAnimation = (a) => { log.push([clock.now, 'anim', who, a.getId()]); return animate(a); };
    if (mobile.showHitsplat) {
      const splat = mobile.showHitsplat.bind(mobile);
      mobile.showHitsplat = (...args) => { log.push([clock.now, 'hitsplat', who, args[0], args[1].mine, args[2]]); return splat(...args); };
    }
    mobile.__gardenWatched = true;
  };
  watch(p, 'player');
  t.after(() => {
    if (p.isRegistered()) logout(p);
    core.TaskManager.cancelTasks(p);
    core.World.unregisterPlayerPosition(p);
  });
  const cast = () => [...core.World.getNpcs()].filter((npc) => npc?.__questSceneOwner === p);
  /** Live's tick order: tasks, then movement (the player, then the NPCs). */
  const tick = (count = 1) => {
    for (let i = 0; i < count; i++) {
      clock.now++;
      core.World.processCycle++;
      core.TaskManager.process();
      for (const npc of cast()) if (!npc.__gardenWatched) watch(npc, npc.getId());
      if (p.getMovementQueue().hasPendingWork()) p.getMovementQueue().process();
      for (const npc of cast()) npc.getMovementQueue().process();
      p.setNeedsPlacement(false);
      p.resetUpdating?.();
    }
  };
  /** The player's tile as the capture prints it (source tiles inside a copy). */
  const where = () => {
    const at = p.getLocation();
    const [sx, sy] = source(at.getX(), at.getY());
    return [sx, sy, at.getZ()];
  };
  const npcAt = (npc) => {
    const area = p.getArea?.();
    const at = area?.toSource ? area.toSource(npc.getLocation()) : npc.getLocation();
    return [at.getX(), at.getY()];
  };
  return { p, log, tick, where, cast, npcAt, cont };
}

function logout(p) {
  p.requestLogout();
  core.World.process();
  assert.equal(p.isRegistered(), false, 'ordinary logout completed');
}

/** The continue's flags each tick ends with (a held line may be sent with its continue and then held). */
const lastContinueFlags = (log) => [...new Map(of(log, 'continue').map(([tick, flags]) => [tick, flags]))];
const of = (log, kind) => log.filter((entry) => entry[1] === kind).map(([tick, , ...rest]) => [tick, ...rest]);
const C = { chatneu1: 588, chatneu2: 589, chatneu3: 590, chatneu4: 591, chatquiz2: 555, chatquiz3: 556, chatlaugh1: 605,
  chatcon1: 575, chatshock1: 571, chatshock2: 572, chatang1: 614, chatang2: 615, chatang3: 616, chatsad1: 610, chatsad2: 611,
  chatscared1: 596, chatscared2: 597, chathap1: 567, chathap2: 568, chatshifty2: 593, chatquiz1: 554, chatlaugh2: 606 };

// ---------------------------------------------------------------------------------------------------------------
// The Falador guards (capture ticks 6513-6672; 0 = 6513)
// ---------------------------------------------------------------------------------------------------------------

const BILLY = 1395; // garden_cutscene_guard_1
const BOB = 1396; // garden_cutscene_guard_2
const AGGRESSOR = 1398; // garden_cutscene_aggressor

/** chat_left/chat_right text as the capture sets it (tick, head, chathead animation, text). */
const FALADOR_CHAT = [
  [4, 'player', C.chatneu1, '(Hmmm ... better not let those guards see me...)'],
  [26, BILLY, C.chatquiz2, 'So what are you doing this weekend?'],
  [31, BOB, C.chatlaugh1, 'This weekend?'],
  [37, BOB, C.chatneu2, "You haven't been here long I take it."],
  [42, BILLY, C.chatcon1, 'What do you mean?'],
  [46, BOB, C.chatquiz3, 'Do you know the life expectancy of a Falador<br>guard?'],
  [53, BILLY, C.chatcon1, 'No...'],
  [56, BOB, C.chatneu2, 'About thirty seconds, I reckon.'],
  [61, BILLY, C.chatshock1, 'Thirty seconds???'],
  [63, BILLY, C.chatang2, "They didn't tell me that when I signed up!!!"],
  [68, BOB, C.chatneu4, 'Any second now someone is going to try and kill us,<br>for no apparent reason, completely unprovoked.'],
  [76, BILLY, C.chatshock1, 'But why, Bob???'],
  [78, BILLY, C.chatsad2, 'What have we ever done to them?'],
  [83, BOB, C.chatsad1, "I don't know, Billy."],
  [85, BOB, C.chatneu3, "But I'm not wasting my final seconds worrying<br>about it."],
  [97, BOB, C.chatneu1, "Uh-oh, someone's coming..."],
  [105, BILLY, C.chatscared1, 'Bob???'],
  [113, BOB, C.chatneu3, 'Steady, Billy - remember you are a guard of<br>Falador.'],
  [124, BILLY, C.chatscared1, 'But...'],
];

/** The overhead parts (6539-6637). */
const FALADOR_SAY = [
  [26, BILLY, 'So what are you doing this'], [28, BILLY, 'weekend?'],
  [31, BOB, 'This weekend?'],
  [37, BOB, "You haven't been here long"], [39, BOB, 'I take it.'],
  [42, BILLY, 'What do you mean?'],
  [46, BOB, 'Do you know the life'], [48, BOB, 'expectancy of a Falador'], [50, BOB, 'guard?'],
  [53, BILLY, 'No...'],
  [56, BOB, 'About thirty seconds, I'], [58, BOB, 'reckon.'],
  [61, BILLY, 'Thirty seconds???'],
  [63, BILLY, "They didn't tell me that"], [65, BILLY, 'when I signed up!!!'],
  [68, BOB, 'Any second now someone'], [70, BOB, 'is going to try and kill us,'], [72, BOB, 'for no apparent reason,'], [74, BOB, 'completely unprovoked.'],
  [76, BILLY, 'But why, Bob???'],
  [78, BILLY, 'What have we ever done'], [80, BILLY, 'to them?'],
  [83, BOB, "I don't know, Billy."],
  [85, BOB, "But I'm not wasting my"], [87, BOB, 'final seconds worrying'], [89, BOB, 'about it.'],
  [97, BOB, "Uh-oh, someone's coming..."],
  [105, BILLY, 'Bob???'],
  [113, BOB, 'Steady, Billy - remember'], [115, BOB, 'you are a guard of'], [117, BOB, 'Falador.'],
  [124, BILLY, 'But...'],
];

const GUARD_B = [[2962, 3398, 250], [2964, 3396, 150]];
const GUARD_O = [[2969, 3398, 250], [2967, 3396, 150]];
/** cam_moveto/cam_lookat in the order sent (source tiles, height, rates). */
const FALADOR_CAMERA = [
  [4, 'move', 2963, 3378, 600, 232, 232], [4, 'look', 2966, 3381, 25, 232, 232],
  [8, 'look', 2966, 3401, 525, 5, 20], [8, 'move', 2966, 3389, 1125, 5, 20],
  [11, 'look', 2963, 3399, 500, 10, 10], [11, 'move', 2959, 3405, 1000, 10, 10],
  ...[[26, GUARD_B], [31, GUARD_O], [42, GUARD_B], [46, GUARD_O], [53, GUARD_B], [56, GUARD_O], [61, GUARD_B], [68, GUARD_O],
    [76, GUARD_B], [83, GUARD_O]].flatMap(([t, [m, l]]) => [[t, 'move', ...m, 232, 232], [t, 'look', ...l, 232, 232]]),
  [91, 'move', 2974, 3375, 875, 232, 232], [91, 'look', 2961, 3392, 25, 232, 232],
  [97, 'move', ...GUARD_O[0], 232, 232], [97, 'look', ...GUARD_O[1], 232, 232],
  [102, 'move', 2962, 3398, 325, 232, 232], [102, 'look', 2966, 3415, 175, 232, 232],
  [105, 'move', ...GUARD_B[0], 232, 232], [105, 'look', ...GUARD_B[1], 232, 232],
  [110, 'move', 2967, 3395, 375, 232, 232], [110, 'look', 2965, 3407, 250, 232, 232],
  [113, 'move', ...GUARD_O[0], 232, 232], [113, 'look', ...GUARD_O[1], 232, 232],
  [121, 'move', 2966, 3393, 300, 232, 232], [121, 'look', 2964, 3404, 225, 232, 232],
  [124, 'move', ...GUARD_B[0], 232, 232], [124, 'look', ...GUARD_B[1], 232, 232],
  [127, 'move', 2966, 3393, 300, 232, 232], [127, 'look', 2964, 3404, 225, 232, 232],
];

function playFalador(t) {
  const f = login(t, [2965, 3382, 0]);
  clock.now = 0;
  const done = [];
  assert.equal(falador.play(f.p, (p) => done.push([p, clock.now])), true);
  return { ...f, done };
}

test('the Falador guards scene plays on the capture timeline (6513-6657)', (t) => {
  const { p, log, tick, where, cast, npcAt, done } = playFalador(t);
  assert.deepEqual(of(log, 'fade'), [[0, 0, 255, 0, 0, 50]], '6513: the fade out on the click');
  assert.equal(p.getMovementQueue().isMovementBlocked(), true);
  tick(2);
  assert.equal(p.getPacketSender().getVarbit(542), 0, 'cutscene_status still off at 6515');
  tick();
  assert.ok(p.getArea() instanceof core.TemplatedInstanceArea, '6516: the copy');
  assert.deepEqual(where(), [2964, 3381, 0], '6516: the player on 2964,3381');
  assert.equal(p.getPacketSender().getVarbit(542), 1, 'cutscene_status');
  assert.equal(p.getPacketSender().getVarbit(6719), 2, 'minimap_state');
  assert.equal(p.getPacketSender().getVarbit(varbit('fov_clamp')), 1);
  assert.equal(p.getPacketSender().getVarbit(varbit('draw_distance_max_override')), 1);
  assert.equal(p.getPacketSender().getVarp(varp('option_areasounds_override')), 56);
  assert.equal(p.getPacketSender().getVarp(varp('areasounds_override')), 1);
  assert.deepEqual(of(log, 'jingle'), [[3, 26, 112363, 147]], 'tranquility cutscene, after silence');
  assert.deepEqual(of(log, 'song'), [], 'silence goes out once, with the jingle');
  const guards = cast().map((npc) => [npc.getId(), ...npcAt(npc)]).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(guards, [[BILLY, 2964, 3396], [BOB, 2967, 3396]], 'Billy and Bob at the north gate');
  for (const npc of cast()) {
    const face = p.getArea().toSource(npc.getPositionToFace());
    assert.deepEqual([face.getX(), face.getY()], [npcAt(npc)[0], npcAt(npc)[1] + 1], 'facing north');
  }

  const aggressorSteps = [];
  for (let at = 4; at <= 137; at++) {
    tick();
    const aggressor = cast().find((npc) => npc.getId() === AGGRESSOR);
    if (aggressor && at >= 101) aggressorSteps.push([at, ...npcAt(aggressor)]);
    if (at === 101) assert.deepEqual(where(), [2970, 3398, 0], '6614: the player moved for the aggressor shot');
    if (at === 126) assert.deepEqual(where(), [2970, 3394, 0], '6639');
  }
  assert.deepEqual(of(log, 'fade').map(([tick]) => tick), [0, 4, 135], 'in at 6517, out at 6648');
  assert.deepEqual(of(log, 'fade')[1], [4, 0, 0, 0, 255, 50]);
  assert.deepEqual(of(log, 'chat'), FALADOR_CHAT);
  assert.deepEqual(of(log, 'say').filter(([, who]) => who !== 'player'), FALADOR_SAY);
  assert.deepEqual(lastContinueFlags(log).filter(([tick, flags]) => tick >= 4 && flags !== 0), [],
    'every line and box held: nothing to click');
  assert.deepEqual(of(log, 'box'), [
    [20, 'Meanwhile, Billy - a new recruit of the Falador Guard - has just arrived for his first shift, guarding the Northern Falador gates...'],
    [92, 'Meanwhile...'], [100, ' '], [108, ' '],
  ]);
  assert.deepEqual(of(log, 'history').map(([tick]) => tick), [4, 20, 92, 100, 108],
    'only the thought and the boxes reach the chat history; the guards\' lines do not');
  assert.deepEqual(log.filter(([, kind]) => kind === 'move' || kind === 'look'), FALADOR_CAMERA, 'sent in the recorded order');
  assert.deepEqual(of(log, 'anim'), [
    [26, BILLY, seq('emote_yawn')], [34, BOB, seq('garden_laugh_with_shield')], [53, BILLY, seq('emote_no')],
    [83, BILLY, seq('emote_shrug')], [92, 'player', seq('garden_statue_push_for_cutscene')],
  ]);
  assert.deepEqual(of(log, 'sound'), [[92, 1126]], 'gt_cutscene_statue');
  assert.deepEqual(aggressorSteps.filter(([tick], i, all) => i === 0 || all[i - 1][1] !== all[i][1] || all[i - 1][2] !== all[i][2]), [
    [101, 2966, 3410], [102, 2965, 3409], [103, 2965, 3408], [104, 2965, 3407], [110, 2965, 3406], [111, 2964, 3405],
    [112, 2964, 3404], [121, 2965, 3403], [122, 2966, 3402], [123, 2966, 3401], [127, 2967, 3400],
  ], 'the aggressor appears at 6614 and walks the recorded steps');

  tick(); // 138
  assert.equal(p.getArea() instanceof core.TemplatedInstanceArea, false, '6651: the real map');
  assert.deepEqual(where(), [2965, 3382, 0], 'back beside the statue');
  assert.equal(cast().length, 0, 'the cast is gone');
  assert.equal(p.getPacketSender().getVarbit(542), 1, 'still in the cutscene behind the fade until 6657');
  assert.equal(p.getMovementQueue().isMovementBlocked(), true);
  tick(5);
  assert.equal(p.getPacketSender().getVarbit(542), 1);
  tick(); // 144
  const sender = p.getPacketSender();
  assert.equal(sender.getVarbit(542), 0, '6657: cutscene_status off');
  assert.equal(sender.getVarbit(6719), 0, 'minimap back');
  assert.equal(sender.getVarbit(varbit('fov_clamp')), 0);
  assert.equal(sender.getVarbit(varbit('draw_distance_max_override')), 0);
  assert.equal(sender.getVarp(varp('option_areasounds_override')), 0);
  assert.equal(sender.getVarp(varp('areasounds_override')), 0);
  assert.deepEqual(of(log, 'camera-reset').map(([tick]) => tick), [144], 'the camera reset at 6657');
  assert.ok(of(log, 'tab').some(([tick, , group]) => tick === 144 && group === 149), 'the inventory tab back');
  assert.deepEqual(of(log, 'fade').at(-1), [144, 0, 0, 0, 255, 50], 'the fade in');
  assert.deepEqual(of(log, 'fade-close').map(([tick]) => tick), [7], 'the overlay went 3 ticks after the first fade in');
  assert.equal(p.getDialogueManager().isActive(), false, 'the held line is gone');
  assert.equal(sender.getChatboxGroupId?.() ?? -1, -1, 'chat_left closed');

  const tiles = [];
  for (let at = 145; at <= 159; at++) {
    tick();
    tiles.push([at, ...where().slice(0, 2)]);
  }
  assert.deepEqual(calls.seen.filter(([who]) => who === p).map(([, at]) => at), [146], '6659: garden_cutscene_billybob');
  assert.deepEqual(calls.trolley.filter(([who]) => who === p).map(([, at]) => at), [152], '6665: the trolley set down');
  assert.deepEqual(tiles.filter(([, x, y], i) => i === 0 || tiles[i - 1][1] !== x || tiles[i - 1][2] !== y), [
    [145, 2965, 3382], [146, 2966, 3382], [153, 2966, 3381], [154, 2966, 3380], [156, 2965, 3380],
  ], 'east to make room, then round to the south side (6659-6669)');
  assert.deepEqual(of(log, 'anim').slice(5), [[150, 'player', seq('human_pickupfloor')], [158, 'player', seq('garden_statue_push')]]);
  assert.deepEqual(of(log, 'sound').slice(1), [[152, 1130]], 'gt_statue');
  assert.deepEqual(p.getPositionToFace() && [p.getPositionToFace().getX(), p.getPositionToFace().getY()], [2965, 3381], 'facing the statue');
  assert.deepEqual(done.map(([, at]) => at), [159], '6672: loaded (onDone)');
  assert.deepEqual(of(log, 'fade-close').map(([tick]) => tick), [7, 147], 'the overlay goes 3 ticks after each fade in (live: 6672)');
  assert.equal(p.getMovementQueue().isMovementBlocked(), false, 'free to push the trolley');
  assert.equal(falador.isPlaying(p), false);
});

test('a logout inside the Falador copy saves the player beside the statue and reports the abort', (t) => {
  const { p, tick, done } = playFalador(t);
  tick(40);
  assert.ok(p.getArea() instanceof core.TemplatedInstanceArea);
  logout(p);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [2965, 3382, 0], 'the exit');
  assert.deepEqual(calls.aborted.filter(([who]) => who === p).map(([, logout]) => logout), [true]);
  assert.equal(done.length, 0, 'not loaded');
  assert.equal(falador.isPlaying(p), false);
  assert.equal(p.getAttribute('garden-of-tranquillity:falador-scene-exit') ?? null, null, 'nothing to recover');
});

// ---------------------------------------------------------------------------------------------------------------
// The finale (capture ticks 7831-8020; 0 = 7831)
// ---------------------------------------------------------------------------------------------------------------

const KING = 1399; // king_roald_cutscene
const QUEEN = 1390; // queen_ellamaria

const FINALE_CHAT = [
  [8, KING, C.chatneu2, 'This is murder on my hay fever you know...'],
  [12, QUEEN, C.chathap1, 'Ah, Rollie my love!'],
  [16, KING, C.chatshock2, 'What have you been up to now, pumpkin?'],
  [22, QUEEN, C.chathap1, 'Behold your new garden!!'],
  [26, KING, C.chatshock2, 'Have you been spending my money again?'],
  [32, 'player', C.chathap2, "Here's some orchids from Morytania."],
  [39, KING, C.chatang2, 'Orchids bring me out in a rash.'],
  [50, 'player', C.chathap1, 'Vines from Burthorpe!'],
  [55, KING, C.chatneu2, "Oh great, let's hope they don't eat into the walls."],
  [66, 'player', C.chathap1, 'Snowdrops from Ardougne!'],
  [71, KING, C.chatneu1, 'What a boring colour.'],
  [80, 'player', C.chathap2, 'The last surviving White Tree!'],
  [87, KING, C.chatneu2, 'Should make a nice table and chairs.'],
  [100, 'player', C.chathap1, 'Delphiniums from Falador!'],
  [105, KING, C.chatneu1, 'I hate delphiniums.'],
  [108, QUEEN, C.chathap1, 'Rollie?'],
  [112, KING, C.chathap1, 'Yes pumpkin?'],
  [119, QUEEN, C.chatang3, 'One has gone to great pains to provide you with<br>this beautiful garden!'],
  [127, QUEEN, C.chatang3, 'YOU CAN SHOW ONE A LITTLE<br>GRATITUDE!!'],
  [135, 'player', C.chatshifty2, 'Actually I think I did most of-'],
  [139, QUEEN, C.chatang1, 'SILENCE!!'],
  [143, QUEEN, C.chatang2, 'Well? Are you going to thank one, Rollie?'],
  [149, KING, C.chatscared1, 'Pumpkin I-'],
  [152, QUEEN, C.chatang2, "SPEAK UP, I CAN'T HEAR YOU!!"],
  [159, KING, C.chatscared2, 'Thank you very much my darling.'],
  [165, QUEEN, C.chatneu3, 'Much better. Now get back to the castle and rule<br>our kingdom.'],
  [173, KING, C.chatscared1, 'Yes pumpkin.'],
];

const FINALE_SAY = [
  [8, KING, 'This is murder on my hay'], [10, KING, 'fever you know...'],
  [12, QUEEN, 'Ah, Rollie my love!'],
  [16, KING, 'What have you been up to'], [18, KING, 'now, pumpkin?'],
  [22, QUEEN, 'Behold your new garden!!'],
  [26, KING, 'Have you been spending'], [28, KING, 'my money again?'],
  [32, 'player', "Here's some orchids from"], [34, 'player', 'Morytania.'],
  [39, KING, 'Orchids bring me out in a'], [41, KING, 'rash.'],
  [50, 'player', 'Vines from Burthorpe!'],
  [55, KING, "Oh great, let's hope they"], [57, KING, "don't eat into the walls."],
  [66, 'player', 'Snowdrops from Ardougne!'],
  [71, KING, 'What a boring colour.'],
  [80, 'player', 'The last surviving White'], [82, 'player', 'Tree!'],
  [87, KING, 'Should make a nice table'], [89, KING, 'and chairs.'],
  [100, 'player', 'Delphiniums from Falador!'],
  [105, KING, 'I hate delphiniums.'],
  [108, QUEEN, 'Rollie?'],
  [112, KING, 'Yes pumpkin?'],
  [117, KING, 'Oww!!!'], // 7948, not in the dialogue dump
  [119, QUEEN, 'One has gone to great'], [121, QUEEN, 'pains to provide you with'], [123, QUEEN, 'this beautiful garden!'],
  [127, QUEEN, 'YOU CAN SHOW ONE'], [129, QUEEN, 'A LITTLE'], [131, QUEEN, 'GRATITUDE!!'],
  [135, 'player', 'Actually I think I did most'], [137, 'player', 'of-'],
  [139, QUEEN, 'SILENCE!!'],
  [143, QUEEN, 'Well? Are you going to'], [145, QUEEN, 'thank one, Rollie?'],
  [149, KING, 'Pumpkin I-'],
  [152, QUEEN, "SPEAK UP, I CAN'T"], [154, QUEEN, 'HEAR YOU!!'],
  [159, KING, 'Thank you very much my'], [161, KING, 'darling.'],
  [165, QUEEN, 'Much better. Now get'], [167, QUEEN, 'back to the castle and rule'], [169, QUEEN, 'our kingdom.'],
  [173, KING, 'Yes pumpkin.'],
];

const K = [[3230, 3478, 250], [3225, 3476, 25]];
const Q = [[3230, 3475, 250], [3228, 3477, 125]];
const FINALE_CAMERA = [
  [4, 'move', 3225, 3495, 2625, 232, 232], [4, 'look', 3230, 3491, 250, 232, 232],
  [4, 'move', 3230, 3493, 725, 5, 5], [4, 'look', 3230, 3485, 50, 5, 5],
  [48, 'move', 3231, 3488, 425, 232, 232], [48, 'look', 3227, 3484, 75, 232, 232],
  [64, 'move', 3227, 3485, 500, 232, 232], [64, 'look', 3232, 3480, 25, 232, 232],
  [78, 'move', 3226, 3480, 525, 232, 232], [78, 'look', 3230, 3477, 175, 232, 232],
  [96, 'move', 3232, 3469, 600, 232, 232], [96, 'look', 3228, 3474, 125, 232, 232],
  [107, 'move', 3232, 3479, 325, 232, 232], [107, 'look', 3228, 3477, 75, 232, 232],
  ...[[116, K], [119, Q], [135, K], [139, Q], [149, K], [152, Q], [159, K], [165, Q], [173, K]]
    .flatMap(([t, [m, l]]) => [[t, 'move', ...m, 232, 232], [t, 'look', ...l, 232, 232]]),
];

/** Each mover's tile on the ticks it changes (7834-8004). */
const FINALE_PLAYER_PATH = [
  [3, 3230, 3493], [4, 3230, 3492], [5, 3230, 3491], [6, 3230, 3490], [7, 3230, 3489], [8, 3230, 3488], [9, 3230, 3487],
  [10, 3230, 3486], [11, 3230, 3485], [30, 3229, 3485], [46, 3228, 3484], [47, 3228, 3483], [62, 3228, 3482], [63, 3228, 3481],
  [64, 3229, 3480], [65, 3230, 3480], [66, 3231, 3480], [76, 3231, 3479], [77, 3231, 3478], [78, 3231, 3477], [94, 3230, 3477],
  [95, 3229, 3477], [96, 3228, 3477], [97, 3228, 3476], [98, 3228, 3475], [111, 3228, 3476],
];
const FINALE_KING_PATH = [
  [3, 3230, 3494], [5, 3230, 3493], [6, 3230, 3492], [7, 3230, 3491], [8, 3230, 3490], [9, 3230, 3489], [10, 3230, 3488],
  [11, 3230, 3487], [12, 3230, 3486], [47, 3230, 3485], [48, 3229, 3484], [49, 3228, 3484], [63, 3228, 3483], [64, 3228, 3482],
  [65, 3228, 3481], [66, 3229, 3480], [67, 3230, 3480], [77, 3231, 3480], [78, 3231, 3479], [79, 3231, 3478], [95, 3230, 3478],
  [96, 3229, 3478], [97, 3228, 3478], [98, 3228, 3477], [99, 3228, 3476], [111, 3228, 3477],
];
const FINALE_QUEEN_PATH = [
  [3, 3231, 3481], [5, 3231, 3482], [6, 3231, 3483], [7, 3231, 3484], [92, 3230, 3484], [93, 3229, 3484], [94, 3228, 3484],
  [95, 3228, 3483], [96, 3228, 3482], [97, 3228, 3481], [98, 3228, 3480], [99, 3228, 3479], [100, 3228, 3478],
];

function playFinale(t) {
  const f = login(t, [3224, 3472, 0]);
  clock.now = 0;
  const done = [];
  assert.equal(finale.play(f.p, (p) => done.push([p, clock.now])), true);
  return { ...f, done };
}

const changes = (rows) => rows.filter((row, i) => i === 0 || rows[i - 1][1] !== row[1] || rows[i - 1][2] !== row[2]);

test('the finale plays in a copy of the garden on the capture timeline (7831-8032)', async (t) => {
  const { p, log, tick, where, cast, npcAt, done, cont } = playFinale(t);
  assert.deepEqual(of(log, 'fade'), [[0, 0, 255, 0, 0, 50]], '7831: the fade out on the continue');
  tick(3);
  assert.ok(p.getArea() instanceof core.TemplatedInstanceArea, '7834: the copy');
  assert.equal(p.getPacketSender().getVarbit(542), 1);
  assert.equal(p.getPacketSender().getVarbit(6719), 2);
  assert.deepEqual(of(log, 'jingle'), [[3, 8, 110097, 147]], 'farming final cutscene, after silence');
  assert.deepEqual(of(log, 'song'), []);
  const paths = { player: [[3, ...where().slice(0, 2)]], [KING]: [], [QUEEN]: [] };
  for (const npc of cast()) paths[npc.getId()].push([3, ...npcAt(npc)]);
  assert.deepEqual(Object.keys(paths).sort(), [String(QUEEN), String(KING), 'player'].sort());
  const king = cast().find((npc) => npc.getId() === KING);
  for (let at = 4; at <= 177; at++) {
    tick();
    paths.player.push([at, ...where().slice(0, 2)]);
    for (const npc of cast()) paths[npc.getId()].push([at, ...npcAt(npc)]);
    if (at === 6) assert.equal(king.getInteractingMobile?.() ?? king.getInteractingEntity?.(), p, 'Roald faces the player as he follows');
  }
  assert.deepEqual(changes(paths.player), FINALE_PLAYER_PATH, 'the player walks the recorded steps');
  assert.deepEqual(changes(paths[KING]), FINALE_KING_PATH, 'Roald follows on the recorded steps');
  assert.deepEqual(changes(paths[QUEEN]), FINALE_QUEEN_PATH, 'Ellamaria');
  assert.deepEqual(of(log, 'chat'), FINALE_CHAT);
  assert.deepEqual(of(log, 'say'), FINALE_SAY);
  assert.deepEqual(of(log, 'history'), [], 'no scene line reaches the chat history');
  assert.deepEqual(lastContinueFlags(log).filter(([, flags]) => flags !== 0), [], 'all held');
  assert.deepEqual(log.filter(([, kind]) => kind === 'move' || kind === 'look'), FINALE_CAMERA);
  assert.deepEqual(of(log, 'anim'), [
    [14, QUEEN, seq('emote_beckon')], [22, 'player', seq('emote_bow')],
    [116, KING, seq('garden_slap_hit')], [116, QUEEN, seq('garden_queen_slap')], [118, KING, seq('emote_think')],
  ]);
  assert.deepEqual(of(log, 'hitsplat'), [[117, KING, 1, 17, { current: 1, max: 1 }]], '7948: the slap lands');
  assert.deepEqual(of(log, 'sound'), [[116, 1129], [117, 520]], 'gt_slap, then human_hit_3');
  assert.deepEqual(of(log, 'fade').map(([tick, ...args]) => [tick, args[1]]), [[0, 255], [4, 0], [175, 255]]);

  tick(); // 178
  assert.equal(p.getArea() instanceof core.TemplatedInstanceArea, false, '8009: the real map');
  assert.deepEqual(where(), [3228, 3476, 0], 'on the tile the copy stood for');
  assert.equal(cast().length, 0);
  assert.equal(p.getPacketSender().getVarbit(542), 1, 'behind the fade until 8018');
  tick(8);
  assert.equal(p.getPacketSender().getVarbit(542), 1);
  tick(); // 187
  const sender = p.getPacketSender();
  assert.equal(sender.getVarbit(542), 0, '8018: off');
  assert.equal(sender.getVarbit(6719), 0);
  assert.equal(sender.getVarbit(varbit('fov_clamp')), 0);
  assert.equal(sender.getVarp(varp('areasounds_override')), 0);
  assert.deepEqual(of(log, 'camera-reset').map(([tick]) => tick), [187]);
  assert.deepEqual(of(log, 'fade').at(-1), [187, 0, 0, 0, 255, 50]);
  assert.ok(of(log, 'tab').some(([tick, , group]) => tick === 187 && group === 149));
  assert.equal(p.getMovementQueue().isMovementBlocked(), true, 'busy until the completion');
  tick(2); // 189
  // The Queen's lines after the scene, clicked through (8020, 8029-8032); the capture's chat_left text breaks the
  // last after "help", which the client's own wrap does here.
  const talk = [];
  const shown = () => of(log, 'chat').filter(([tick]) => tick >= 189).at(-1);
  talk.push(shown());
  for (let n = 0; n < 3; n++) {
    assert.equal(done.length, 0, 'not complete before the fourth continue');
    await cont();
    tick();
    talk.push(shown());
  }
  assert.deepEqual(talk.map(([, head, anim, text]) => [head, anim, text]), [
    [QUEEN, C.chatneu1, 'Excuse my husband, he can be so rude sometimes.'],
    ['player', C.chatquiz1, 'Only sometimes?'],
    [QUEEN, C.chatneu1, 'Are you being rude again ... ?'],
    [QUEEN, C.chatlaugh2, "Yes, and that's all he deserves! Here you go, your help here has proved invaluable."],
  ]);
  assert.equal(talk[0][0], 189, '8020');
  assert.deepEqual(of(log, 'history').map(([, text]) => text.replace(/^[^|]*\|/, '')), talk.map(([, , , text]) => text),
    'each goes to the chat history, as live writes them');
  assert.deepEqual(of(log, 'continue').filter(([tick]) => tick >= 189).map(([, flags]) => flags), [1, 1, 1, 1], 'clicked lines');
  const facing = p.getPositionToFace();
  assert.deepEqual([facing.getX(), facing.getY()], [3230, 3478], "facing the Queen's tile (no Queen in this world)");
  assert.equal(done.length, 0);
  assert.equal(finale.isPlaying(p), true);
  await cont();
  assert.equal(done.length, 1, '8032: the fourth continue completes (onDone)');
  assert.equal(p.getMovementQueue().isMovementBlocked(), false);
  assert.equal(finale.isPlaying(p), false);
  assert.deepEqual(of(log, 'fade-close').map(([tick]) => tick), [7, 190], 'the overlay goes 3 ticks after each fade in (live: 8036)');
});

test("the finale's first steps land on the same ticks under the world's own tick (areas, NPCs, players)", (t) => {
  const { p, where, cast, npcAt } = playFinale(t);
  const paths = { player: [], [KING]: [], [QUEEN]: [] };
  for (let at = 1; at <= 14; at++) {
    clock.now = at;
    core.World.process();
    if (at < 3) continue;
    paths.player.push([at, ...where().slice(0, 2)]);
    for (const npc of cast()) paths[npc.getId()].push([at, ...npcAt(npc)]);
  }
  assert.deepEqual(changes(paths.player), FINALE_PLAYER_PATH.filter(([tick]) => tick <= 14));
  assert.deepEqual(changes(paths[KING]), FINALE_KING_PATH.filter(([tick]) => tick <= 14));
  assert.deepEqual(changes(paths[QUEEN]), FINALE_QUEEN_PATH.filter(([tick]) => tick <= 14));
});

test("the finale's tail is the transcript after the scene: four lines, the completion and the reward", () => {
  const { loadTranscripts } = require('../plugins/quests/QuestRuntime');
  const raw = loadTranscripts(PM.createApi('GardenTail'))['Garden of Tranquillity'].variants['the-garden-of-tranquillity'];
  const tail = finale.tailSteps(raw);
  assert.deepEqual(tail.map((step) => step.id ?? (step.player ? 'player' : step.speaker)),
    ['Queen Ellamaria', 'player', 'Queen Ellamaria', 'Queen Ellamaria', 'JSUqhR', 'SqRZd7']);
});

test('a logout inside the finale saves the player in the garden and reports the abort', (t) => {
  const { p, tick, done } = playFinale(t);
  tick(60);
  assert.ok(p.getArea() instanceof core.TemplatedInstanceArea);
  logout(p);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [3228, 3476, 0], 'the exit');
  assert.deepEqual(calls.aborted.filter(([who]) => who === p).map(([, logout]) => logout), [true]);
  assert.equal(done.length, 0);
});

for (const mode of MODES) {
  test(`both scenes leave the player's own song on in ${mode} mode`, (t) => {
    for (const [play, jingle] of [[playFalador, 26], [playFinale, 8]]) {
      const { p, tick } = play(t);
      const check = ownSong(p, mode);
      tick(5);
      check(jingle);
    }
  });
}

for (const when of [178, 186, 187, 188]) {
  test('the real-map handoff cannot start the Queen exchange after relocation at +' + when, t => {
    const { p, tick, done, log } = playFinale(t);
    tick(when);
    p.moveTo(new core.Location(3228, 3475, 0));
    tick(12);
    assert.equal(finale.isPlaying(p), false);
    assert.equal(p.getMovementQueue().isMovementBlocked(), false);
    assert.equal(p.getPacketSender().getVarbit(12393), 0);
    assert.deepEqual(done, []);
    assert.deepEqual(of(log, 'chat').filter(([at]) => at >= 189), []);
  });
}

for (const when of [177, 178, 186, 187]) {
  for (const replacement of ['chat', 'minimap']) {
    test('finale leaves replacement ' + replacement + ' intact at +' + when, async t => {
      const { p, tick, cont, log } = playFinale(t);
      const sender = p.getPacketSender(), queue = p.getMovementQueue();
      tick(when);
      if (replacement === 'chat') {
        p.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
          .add(new core.NpcDialogue(0, npcId('king_roald'), 'First'))
          .add(new core.NpcDialogue(1, npcId('king_roald'), 'Second')));
      }
      if (replacement === 'minimap') sender.sendVarbit(6719, 1);
      const mount = sender.getSubInterfaceAt(uid(162, 568));
      const writes = sender.getMinimapStateWrites();
      tick(16);
      assert.equal(finale.isPlaying(p), false);
      assert.equal(sender.getVarbit(12393), 0);
      assert.equal(queue.isMovementBlocked(), false);
      assert.equal(sender.getVarbit(6719), replacement === 'minimap' ? 1 : 0);
      if (replacement === 'minimap') assert.equal(sender.getMinimapStateWrites(), writes);
      assert.deepEqual(of(log, 'chat').filter(([at]) => at >= 189), []);
      if (replacement === 'chat') {
        assert.equal(sender.getSubInterfaceAt(uid(162, 568)), mount);
        await cont();
        assert.equal(sender.getChatboxGroupId(), 231);
        assert.equal(p.getDialogueManager().getCurrent().getText(), 'Second');
      } else assert.equal(sender.getChatboxGroupId(), -1);
    });
  }
}

for (const when of [1, 2, 100, 177, 178, 186, 187, 188]) {
  for (const released of [false, true]) {
    test('another movement hold at +' + when + ' does not stop the Queen, released ' + released, async t => {
      const { p, tick, cont, done } = playFinale(t);
      const queue = p.getMovementQueue();
      tick(when);
      queue.setBlockMovement(true);
      const blocks = queue.getBlockMovementGeneration();
      tick(1);
      // As an item does: only while the hold is still its own.
      if (released && queue.getBlockMovementGeneration() === blocks) queue.setBlockMovement(false);
      tick(189 - when);
      for (let i = 0; i < 4; i++) await cont();
      assert.equal(done.length, 1);
      assert.equal(finale.isPlaying(p), false);
      if (when < 187) assert.equal(queue.isMovementBlocked(), false);
    });
  }
}

for (const when of [177, 178, 186, 187]) {
  for (const replacement of ['camera', 'magic', 'sound', 'scene', 'combined']) {
    test('finale handoff preserves ' + replacement + ' at +' + when, t => {
      const { p, tick, log } = playFinale(t);
      const sender = p.getPacketSender(), magic = uid(161, 82), inventory = uid(161, 79);
      const sound = varp('option_areasounds_override');
      const replaces = key => replacement === key || replacement === 'combined';
      tick(when);
      if (replaces('scene')) {
        const other = require('../plugins/quests/QuestScenes').createQuestScenes(PM.createApi('OtherScene'));
        other.controls(p, true, true);
        other.hideTabs(p);
      }
      if (replaces('camera')) sender.sendCameraTarget({ x: 3224, y: 3471, level: 0 });
      if (replaces('magic')) sender.sendMagicTabInterface(522);
      if (replaces('sound')) sender.sendConfig(sound, 17);
      const current = sender.watchCamera(), mount = sender.getSubInterfaceAt(magic);
      const blocks = p.getMovementQueue().getBlockMovementGeneration();
      const menus = of(log, 'menu').length;
      tick(193 - when);
      if (replaces('camera')) assert.ok(current());
      else assert.equal(sender.getCameraState().mode, 'follow');
      if (replaces('magic')) {
        assert.equal(sender.getSubInterfaceAt(magic), mount);
        assert.equal(mount.groupId, 522);
      } else if (replaces('scene')) assert.ok(sender.isSubInterfaceClosed(magic));
      else assert.equal(sender.getSubInterfaceAt(magic)?.groupId, 218);
      assert.equal(sender.getVarp(sound), replaces('sound') ? 17 : 0);
      assert.equal(sender.isSubInterfaceClosed(inventory), replaces('scene'));
      assert.equal(p.isUntargetable(), replaces('scene'));
      assert.equal(sender.getVarbit(542), Number(replaces('scene')));
      assert.equal(p.getMovementQueue().isMovementBlocked(), replaces('scene'));
      if (replaces('scene')) {
        assert.equal(of(log, 'menu').length, menus);
        assert.equal(p.getMovementQueue().getBlockMovementGeneration(), blocks);
        assert.notEqual(sender.getVarbit(6719), 0);
      }
      assert.equal(finale.isPlaying(p), false);
      assert.equal(sender.getVarbit(12393), 0);
      assert.deepEqual(of(log, 'chat').filter(([at]) => at >= 189), []);
    });
  }
}
