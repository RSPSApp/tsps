// From server/: node --test tests/enlightened-journey-flight.test.cjs (after yarn build).
//
// Enlightened Journey's first flight, Entrana to Taverley, at the balloon controls (the
// "taverley" route, as the rev 242 recording draws it): the recorded flight and the Wiki's solution
// land on Taverley's target and move the quest on (zep_quest 90 -> 100), with no route opened or
// XP; a bail over Entrana lands there; a crash loses the logs and keeps the balloon, coming down where the quest's
// transcript says (Entrana, the sea, the woods), with Auguste's words and the plank and dirt
// ways out; a logout at the controls loses the logs.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, beforeEach, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers;

const STAGE_KEY = 'quest.enlightened_journey.stage';
const BALLOON_READY = 90;
const LANDED = 100;
const PICCARD_VARBIT = 2868;
const AUGUSTE = core.NpcIdentifiers.AUGUSTE;

let Common, Controls, tasks;
const bus = new Map();
const variants = [];
const objects = {};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  Common = require('../plugins/world/balloontransport/Common.BalloonTransport');
  Controls = require('../plugins/world/balloontransport/Controls.BalloonTransport');
  const api = new Proxy({
    core: {
      ...core,
      TaskManager: { submit: (task) => { task.setRunning(true); tasks.push(task); } },
      World: { getNpcs: () => [] },
    },
    getWorld: () => ({ getNpcs: () => [] }),
    emitCustomEvent(name, event) {
      if (name === 'quest:is-complete') event.complete = false;
      for (const fn of bus.get(name) ?? []) fn(event);
    },
    onCustomEvent(name, fn) {
      if (!bus.has(name)) bus.set(name, []);
      bus.get(name).push(fn);
    },
    onNpcDialogueVariant: (fn) => variants.push(fn),
    onObjectInteraction: (name, actions) => { objects[name] = actions; },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  Common.init(api);
  require('../plugins/world/balloontransport/Storage.BalloonTransport').attach(api);
  Controls.attach(api);
  require('../plugins/quests/quests/EnlightenedJourney.Quest')(api);
});

beforeEach(() => {
  tasks = [];
});

const loc = (x, y) => new core.Location(x, y, 0);
const xy = (location) => [location.getX(), location.getY()];
const crashSite = (key) => Controls.data().crashSites[key];
const taverley = () => Common.data.stations.find((entry) => entry.key === 'taverley');

function fakePlayer({ firemaking = 20, stage = BALLOON_READY, logs = 10, stored = 0 } = {}) {
  let tile = loc(2808, 3354);
  const inventory = new Map([[I.LOGS, logs], [I.TINDERBOX, 1]]);
  const equipment = Array.from({ length: 14 }, () => new core.Item(-1, 0));
  const noop = () => {};
  const player = {
    attributes: { [STAGE_KEY]: stage, 'balloon-transport:stored-logs': { logs: stored } },
    varbits: {}, messages: [], chains: [], tabs: [], refreshes: { inventory: 0, equipment: 0 }, registered: true, xp: 0,
    getLocation: () => tile,
    moveTo: (to) => { tile = to; },
    isRegistered: () => player.registered,
    getUsername: () => 'ejflight',
    getAttribute: (k) => player.attributes[k],
    setAttribute: (k, v) => { player.attributes[k] = v; },
    sendMessage: (m) => player.messages.push(m),
    getSkillManager: () => ({ getCurrentLevel: () => firemaking, addExperience: (skill, amount) => { player.xp += amount; } }),
    getInventory: () => ({
      getAmount: (id) => inventory.get(id) ?? 0,
      delete: (id, n) => inventory.set(id, (inventory.get(id) ?? 0) - n),
      deleteNumber: (id, n) => inventory.set(id, (inventory.get(id) ?? 0) - n),
      getItems: () => [...inventory].filter(([, n]) => n > 0).map(([id, n]) => new core.Item(id, n)),
      getFreeSlots: () => 20,
      refreshItems: () => { player.refreshes.inventory++; },
    }),
    inventory,
    getEquipment: () => ({
      get: (slot) => equipment[slot],
      getItems: () => equipment,
      refreshItems: () => { player.refreshes.equipment++; },
    }),
    getBanks: () => [],
    getSpellbook: () => ({ getInterfaceId: () => 218 }),
    setInterfaceId: (id) => { if (id === -1) player.down = true; },
    getMovementQueue: () => ({ setBlockMovement() { return this; }, reset() { return this; } }),
    getDialogueManager: () => ({ startDialogues: (chain) => player.chains.push(chain), getCurrent: () => player.chains.at(-1) }),
    getPacketSender: () => sender,
  };
  const sender = new Proxy({
    sendVarbit: (id, v) => { player.varbits[id] = v; },
    sendTypedMessage: (type, line) => player.messages.push(line),
    sendTabInterface: (tab, group) => { player.tabs.push(['mount', tab, group]); return sender; },
    sendGameframeTabSetup: (group) => { player.tabs.push(['setup', group]); return sender; },
  }, { get: (target, key) => target[key] ?? noop });
  return player;
}

function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    const due = tasks;
    tasks = [];
    for (const task of due) if (task.tick()) tasks.push(task);
  }
}

/** Plays the dialogue started for the player to its end, every line continued: its words. */
function playThrough(player) {
  const words = [];
  for (let next = 0; next < player.chains.length; next++) {
    for (const dialogue of player.chains[next].getDialogues().values()) {
      const text = dialogue.getText?.();
      if (text) words.push((Array.isArray(text) ? text.join(' ') : String(text)).replace(/\s+/g, ' '));
      dialogue.action?.execute?.();
    }
  }
  return words;
}

/** Auguste's "fly" pick (the transcript's open_interface steps); the balloon takes off a tick later. */
function fly(player, stepId = '_G1qps') {
  const event = { player, startedOn: player.getLocation(), npcId: AUGUSTE, step: { id: stepId }, playing: { page: 'Enlightened Journey' }, stepId, handled: false };
  for (const fn of bus.get('npc-dialogue:action')) fn(event);
  assert.equal(atControls(player), false, 'not while the conversation closes');
  tick(1);
  return event;
}

/** Flying the balloon: the flight outlasts the controls until it has set the player down. */
function atControls(player) {
  return Controls.inFlight(player) && !player.down;
}

function press(player, button) {
  const uid = core.CacheDefinitions.getComponentId(`zep_interface_side:${button}`);
  Controls.controlClick({ player, buttonId: uid, groupId: uid >>> 16, childId: uid & 0xffff, handled: false });
}

const MOVES = { S: 'zep_btn_sandbags', L: 'zep_btn_logs', R: 'zep_btn_relax', N: 'zep_btn_tug', E: 'zep_btn_tug_emerg' };

/** Flies "R3 L2 ..." one move every `gap` ticks; stops the moment the balloon is down (no ticks after). */
function flySolution(player, solution, gap = 2) {
  for (const step of solution.replace(/\|/g, ' ').split(/\s+/).filter(Boolean)) {
    for (let i = 0; i < Number(step.slice(1)); i++) {
      press(player, MOVES[step[0]]);
      if (!atControls(player)) return;
      tick(gap);
    }
  }
}

/** The rev 242 recording's own flight, ticks 2001-2099: one move a tick where it clicked that fast. */
const RECORDED = 'S1 L1 R9 E1 R2 N1 R5 L1 R1 L1 R10 L1 R12 E1 N1 R3 L1 R4 N1';

/** The Wiki's Enlightened Journey solution, screen by screen. */
const [FIRST, SECOND, THIRD] = ['S1 L1 R9 E1 R2 N1 R5', 'L1 R1 L1 R10 L1 R5', 'R7 E1 N1 R3 L1 R4 N1'];
/** Straight down: the emergency rope until the balloon hits the ground. */
const DIVE = 'E5';

const CONTENT_TABS = [[77, 320], [78, 629], [79, 149], [80, 387], [87, 116], [88, 216]];

/** Records gameframe:tab-mounted events for `player`. */
function captureTabMounts(t, player) {
  const mounted = [];
  const listener = (event) => { if (event.player === player) mounted.push(event.group); };
  if (!bus.has('gameframe:tab-mounted')) bus.set('gameframe:tab-mounted', []);
  bus.get('gameframe:tab-mounted').push(listener);
  t.after(() => {
    const handlers = bus.get('gameframe:tab-mounted') ?? [];
    const at = handlers.indexOf(listener);
    if (at >= 0) handlers.splice(at, 1);
  });
  return mounted;
}

function assertSideTabsRestored(player, mounted) {
  for (const [tab, group] of [[0, 593], [5, 541], [6, 218]]) {
    assert.ok(player.tabs.some(([kind, mountedTab, mountedGroup]) => kind === 'mount' && mountedTab === tab && mountedGroup === group),
      `tab ${tab} comes back with group ${group}`);
  }
  for (const [slot, group] of CONTENT_TABS) {
    const mountAt = player.tabs.findIndex(([kind, tab, mountedGroup]) => kind === 'mount' && tab === slot && mountedGroup === group);
    const setupAt = player.tabs.findIndex(([kind, setupGroup]) => kind === 'setup' && setupGroup === group);
    assert.ok(mountAt >= 0, `group ${group} is mounted again on slot ${slot}`);
    assert.ok(setupAt > mountAt, `group ${group} gets its login setup after the mount`);
  }
  assert.deepEqual(mounted, CONTENT_TABS.map(([, group]) => group), 'one tab-mounted event per re-mounted content tab');
  assert.equal(player.refreshes.inventory, 1, 'the inventory is refreshed');
  assert.equal(player.refreshes.equipment, 1, 'the worn items are refreshed');
}

test('the recorded flight lands on Taverley: zep_quest 100 and Auguste there, as live (tick 2099)', () => {
  const player = fakePlayer();
  fly(player);
  flySolution(player, RECORDED, 1);
  assert.equal(atControls(player), false);
  // The controls close at 2686 in rsprox bcc1c3e9; zep_quest and zep_multi_piccard at 2687, the teleport at 2690.
  assert.equal(player.attributes[STAGE_KEY], BALLOON_READY);
  tick(1);
  assert.equal(player.attributes[STAGE_KEY], LANDED, 'a tick after the controls close');
  assert.equal(player.varbits[PICCARD_VARBIT], 1);
  assert.deepEqual(xy(player.getLocation()), [2808, 3354], 'still behind the black screen on Entrana');
  tick(2);
  assert.equal(player.messages.includes('You arrive safely in Taverley.'), false);
  tick(2);
  assert.ok(player.messages.includes('You arrive safely in Taverley.'));
  assert.deepEqual(xy(player.getLocation()), [2941, 3420], 'the recorded landing tile');
  assert.equal(player.attributes[STAGE_KEY], LANDED);
  assert.equal(player.varbits[PICCARD_VARBIT], 1);
});

test("the Wiki's solution lands on Taverley's target: zep_quest 100, Auguste there, no route or XP", () => {
  const player = fakePlayer();
  const event = fly(player);
  assert.equal(event.handled, true);
  assert.equal(atControls(player), true, 'at the controls');
  assert.equal(player.inventory.get(I.LOGS), 0, 'the ten logs on the fire');
  flySolution(player, `${FIRST} | ${SECOND} | ${THIRD}`);
  assert.equal(atControls(player), false);
  assert.equal(player.attributes[STAGE_KEY], BALLOON_READY, 'still in the air until the landing');
  tick(5);
  assert.ok(player.messages.includes('You arrive safely in Taverley.'));
  assert.deepEqual(xy(player.getLocation()), taverley().land);
  assert.equal(player.attributes[STAGE_KEY], LANDED);
  assert.equal(player.varbits[PICCARD_VARBIT], 1, 'Auguste at Taverley');
  assert.equal(player.xp, 0, 'the quest gives its XP at the end');
  assert.equal(Number(player.attributes[Common.ROUTES_ATTRIBUTE]) || 0, 0, 'no route bit');
  tick(3);
  assert.equal(Controls.inFlight(player), false, 'set down');
});

test('landing re-mounts each side tab with its login setup and refreshes the inventory and worn items', (t) => {
  const player = fakePlayer();
  const mounted = captureTabMounts(t, player);
  fly(player);
  flySolution(player, RECORDED, 1);
  assert.equal(atControls(player), false);
  player.refreshes.inventory = 0;
  player.refreshes.equipment = 0;
  tick(1);
  assertSideTabsRestored(player, mounted);
  tick(4);
});

test('the logs come from storage when chosen, from the inventory if storage has too few', () => {
  const stored = fakePlayer({ logs: 0, stored: 12 });
  fly(stored, 'UrzuZs');
  assert.equal(atControls(stored), true);
  assert.equal(stored.inventory.get(I.LOGS), 0, 'no inventory logs required');
  assert.equal(stored.attributes['balloon-transport:stored-logs'].logs, 2);
  Controls.logout({ player: stored });

  const short = fakePlayer({ stored: 3 });
  fly(short, 'RS5ufp');
  assert.equal(atControls(short), true);
  assert.equal(short.inventory.get(I.LOGS), 0);
  assert.equal(short.attributes['balloon-transport:stored-logs'].logs, 3);
  Controls.logout({ player: short });
});

test('no flight before the balloon is ready, after landing, or without the logs', () => {
  for (const player of [fakePlayer({ stage: 80 }), fakePlayer({ stage: LANDED }), fakePlayer({ logs: 9 })]) {
    fly(player);
    assert.equal(atControls(player), false);
  }
});

test('bailing over Entrana lands safely there; the logs are gone and the balloon still waits', (t) => {
  const player = fakePlayer();
  const mounted = captureTabMounts(t, player);
  fly(player);
  flySolution(player, 'S1 L1 R2');
  player.refreshes.inventory = 0;
  player.refreshes.equipment = 0;
  press(player, 'zep_btn_close');
  tick(1);
  assertSideTabsRestored(player, mounted);
  assert.deepEqual(xy(player.getLocation()), crashSite('entrana'));
  assert.deepEqual(crashSite('entrana'), [2809, 3355], 'beside the basket, as recorded (ticks 1654, 3026)');
  assert.deepEqual(playThrough(player), ['You bail, but land safely on Entrana.'], 'the message box, no crash talk');
  assert.equal(player.attributes[STAGE_KEY], BALLOON_READY);
  assert.equal(player.inventory.get(I.LOGS), 0);
});

test('a crash on the second screen comes down at sea with Auguste; the plank swims back to Entrana', (t) => {
  const player = fakePlayer();
  const mounted = captureTabMounts(t, player);
  fly(player);
  flySolution(player, `${FIRST} | ${DIVE}`);
  assert.equal(atControls(player), false);
  player.refreshes.inventory = 0;
  player.refreshes.equipment = 0;
  tick(1);
  assertSideTabsRestored(player, mounted);
  assert.deepEqual(xy(player.getLocation()), crashSite('ocean'));
  assert.equal(player.chains.length, 0, 'Auguste waits for the fade back in');
  tick(3);
  assert.equal(player.attributes[STAGE_KEY], BALLOON_READY, 'the balloon is kept');
  const words = playThrough(player);
  assert.equal(player.messages.filter((m) => m === 'The balloon crashes.').length, 1, 'said once');
  assert.ok(words.includes('Great Scott! Ocean! Ahhh!'), words.join(' / '));
  assert.ok(words.some((w) => w.includes('Use the plank')));

  player.chains.length = 0;
  const event = { player, objectId: core.ObjectIdentifiers.PLANK_13, clickType: 1 };
  assert.notEqual(objects.Plank.Use(event), false);
  playThrough(player);
  assert.ok(player.messages.includes('You climb onto the plank and swim to shore.'));
  assert.ok(player.messages.includes('You manage to swim back to shore.'));
  assert.deepEqual(xy(player.getLocation()), [2808, 3354], 'ashore on Entrana');
  assert.equal(objects.Plank.Use({ player, objectId: core.ObjectIdentifiers.PLANK, clickType: 1 }), false, 'other planks are left alone');
});

test('a crash on the final screen comes down in the woods; the dirt leads out east of Falador', () => {
  const player = fakePlayer();
  fly(player);
  flySolution(player, `${FIRST} | ${SECOND} | ${DIVE}`);
  tick(4);
  assert.deepEqual(xy(player.getLocation()), crashSite('woods'));
  const words = playThrough(player);
  assert.ok(words.includes("Well, that didn't go as planned."), words.join(' / '));

  player.chains.length = 0;
  assert.notEqual(objects.Dirt.Leave({ player, objectId: core.ObjectIdentifiers.DIRT, clickType: 1 }), false);
  const leaving = playThrough(player);
  assert.ok(player.messages.includes('You walk away from the crash site.'));
  assert.deepEqual(xy(player.getLocation()), crashSite('falador'));
  assert.ok(leaving.some((w) => w.includes("I'm near Falador!")), leaving.join(' / '));
  assert.equal(player.attributes[STAGE_KEY], BALLOON_READY);
});

test("the first flight needs level 20 Firemaking (Wiki), checked as Auguste's offer is taken: the logs stay", () => {
  const player = fakePlayer({ firemaking: 19 });
  fly(player);
  assert.equal(atControls(player), false);
  assert.equal(player.inventory.get(I.LOGS), 10);
  assert.ok(player.messages.includes('You need a Firemaking level of 20 to fly there.'), player.messages.join(' | '));
});

test("the crash sites' Auguste talks about the crash, not a flight", () => {
  const player = fakePlayer();
  const pick = (npcId) => variants.map((fn) => fn({ npcId, player })).find(Boolean)?.variant;
  assert.equal(pick(core.NpcIdentifiers.AUGUSTE_3), 'getting-ready-for-first-flight-failing-on-the-second-stage');
  assert.equal(pick(core.NpcIdentifiers.AUGUSTE_4), 'getting-ready-for-first-flight-failing-on-the-final-stage');
  assert.equal(pick(AUGUSTE), 'getting-ready-for-first-flight');
});

test('a logout at the controls loses the logs; the balloon still waits on Entrana', () => {
  const player = fakePlayer();
  fly(player);
  flySolution(player, FIRST);
  Controls.logout({ player });
  assert.equal(Controls.inFlight(player), false);
  assert.equal(player.inventory.get(I.LOGS), 0);
  assert.equal(player.attributes[STAGE_KEY], BALLOON_READY);
  assert.deepEqual(xy(player.getLocation()), [2808, 3354]);
});
