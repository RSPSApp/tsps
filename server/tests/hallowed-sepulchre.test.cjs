// Run after `yarn build`: node --test tests/hallowed-sepulchre.test.cjs
//
// The Hallowed Sepulchre against rsprox 1862 and 3299 (and the Wiki for the loot and levels):
// the entry, the floors' instances and layouts, the timer, the obstacles, the coffins and leaving.
const assert = require('node:assert/strict');
const { test, before, beforeEach } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { TaskManager } = require('../dist/game/task/TaskManager');
const { Location } = require('../dist/game/model/Location');

let Common, Run, hooks;
const floorsCompleted = [];
const collectionObtains = [];

/** Whether the test player has done Sins of the Father (the Sepulchre's quest). */
let questDone = true;
/** world.json pluginConfig values the plugin reads; empty means the shipped defaults. */
const pluginConfig = {};

before(async () => {
  await CachePipeline.initialize();
  RegionManager.init();
  hooks = { objects: new Map(), npcs: new Map(), items: {}, login: [], prompts: [], spawned: [], removed: [] };
  const key = (ids, click) => (Array.isArray(ids) ? ids : [ids]).map((id) => `${id}:${click}`);
  const api = {
    core: { ...PluginManager.getCoreApi(), MultiChatboxPrompt: {
      showPrompt: (_, player, title, args, valid) => hooks.prompts.push({ player, title, args, valid }),
    } },
    getTaskManager: () => TaskManager,
    getPluginConfig: (key, fallback) => (key in pluginConfig ? pluginConfig[key] : fallback),
    persistAttribute() {},
    onObjectClick: (ids, click, handler) => { for (const k of key(ids, click)) hooks.objects.set(k, handler); },
    onNpcClick: (ids, click, handler) => { for (const k of key(ids, click)) hooks.npcs.set(k, handler); },
    onItemAction: (name, actions) => { hooks.items[name] = actions; },
    onPlayerLogin: (handler) => hooks.login.push(handler),
    onPlayerLogout: (handler) => (hooks.logout ??= []).push(handler),
    onNpcsInteraction() {},
    onInterfaceActionClick() {},
    onInterfaceActionButton() {},
    onCustomEvent() {},
    onPlayerDeathDrops() {},
    onObjectRoute: (handler) => { hooks.route = handler; },
    sendMultiChatboxPrompt: (player, title, ...args) => hooks.prompts.push({ player, title, args }),
    emitCustomEvent: (name, request) => {
      if (name === 'godwars:god-items') request.count = Number(request.player.gods?.includes(request.god) ?? false);
      if (name === 'quest:is-complete' && request.key === 'sins_of_the_father') request.complete = questDone;
      if (name === 'collection-log:obtain') collectionObtains.push(request);
      if (name === 'hallowed-sepulchre:floor-completed') floorsCompleted.push(request);
    },
    spawnNpc: ({ id, x, y, z }) => fakeNpc(id, new Location(x, y, z)),
    removeNpc: (npc) => { npc.registered = false; hooks.removed.push(npc); },
  };
  require('../plugins/minigames/HallowedSepulchre.plugin').register(api);
  Common = require('../plugins/minigames/hallowedsepulchre/Common.HallowedSepulchre');
  Run = require('../plugins/minigames/hallowedsepulchre/Run.HallowedSepulchre');
});

let random;
beforeEach(() => {
  random = Math.random;
  hooks.prompts.length = 0;
  collectionObtains.length = 0;
});

/** A trap NPC: where it is, its glides and seqs. */
function fakeNpc(id, location) {
  const npc = {
    id, location, registered: true, glides: [], anims: [], area: null,
    getId: () => id, getLocation: () => npc.location, isRegistered: () => npc.registered,
    isPlayer: () => false, isNpc: () => true, getIndex: () => 1000 + hooks.spawned.length, getAsNpc: () => npc,
    setArea(area) { npc.area = area; }, getArea: () => npc.area,
    getMovementQueue: () => ({ setBlockMovement() {} }),
    exactMove(to) { npc.glides.push([npc.location, to]); npc.location = to; return npc; },
    performAnimation(a) { npc.anims.push(a.getId()); },
  };
  hooks.spawned.push(npc);
  return npc;
}

function container() {
  const slots = [];
  return {
    slots,
    isSlotOccupied: (slot) => slots[slot]?.amount > 0,
    get: (slot) => slots[slot],
    deleteAtSlot(slot) { slots[slot].amount--; },
    adds(id, amount = 1) { const slot = slots.find((s) => s.id === id); if (slot) slot.amount += amount; else slots.push({ id, amount, getId: () => id }); },
    delete(id, amount = 1) { const slot = slots.find((s) => s.id === id); if (slot) slot.amount -= amount; },
    contains: (id) => slots.some((s) => s.id === id && s.amount > 0),
    getAmount: (id) => slots.filter((s) => s.id === id).reduce((sum, s) => sum + s.amount, 0),
    getAddableAmount: (item) => item.getAmount(),
    getItems: () => [],
  };
}

function fakePlayer({ agility = 99, thieving = 99, ring = null, amulet = null, weapon = null, shield = null } = {}) {
  // A fake can't be snapshotted; a real reward's save request (e.g. a new Collection Log item) skips it, as for bots.
  const attributes = new Map([['bot-skip-persistence', true]]);
  const p = {
    location: new Location(2387, 5982, 0), area: null, messages: [], spam: [], boxes: [], anims: [], graphics: [],
    varbits: new Map(), scripts: [], subs: [], xp: {}, songs: [], forced: [], registered: true,
    inventory: container(),
    getIndex: () => 1, getUsername: () => 'Tester', getDisplayName: () => 'Tester',
    isPlayer: () => true, isNpc: () => false, getAsPlayer: () => p, isRegistered: () => p.registered,
    getLocation: () => p.location,
    moveTo(location) { p.location = location; },
    setLocation(location) { p.location = location; },
    getArea: () => p.area, setArea(area) { p.area = area; },
    getAttribute: (k) => attributes.get(k), setAttribute: (k, v) => attributes.set(k, v),
    getInventory: () => p.inventory,
    getEquipment: () => {
      const items = [];
      if (ring) items[Common.core.Equipment.RING_SLOT] = { getId: () => ring };
      if (amulet) items[Common.core.Equipment.AMULET_SLOT] = { getId: () => amulet };
      if (weapon) items[Common.core.Equipment.WEAPON_SLOT] = { getId: () => weapon };
      if (shield) items[Common.core.Equipment.SHIELD_SLOT] = { getId: () => shield };
      return { getItems: () => items, get: (slot) => items[slot] ?? null };
    },
    sendMessage: (m) => p.messages.push(m),
    performAnimation: (a) => p.anims.push(a.getId()),
    performGraphic: (g) => p.graphics.push(g.getId()),
    faces: [],
    forcePositionToFace(location) {
      const dx = location.getX() - p.location.getX();
      const dy = location.getY() - p.location.getY();
      p.faces.push(dx > 0 ? 'east' : dx < 0 ? 'west' : dy > 0 ? 'north' : 'south');
      return p;
    },
    energy: 30, energySent: [],
    getRunEnergy: () => p.energy,
    setRunEnergy(value) { p.energy = value; },
    hits: [], decrements: [], blocked: false,
    dying: false,
    isDyingReturn: () => p.dying,
    blockGeneration: 0,
    getMovementQueue: () => ({
      reset() {},
      setBlockMovement(v) { p.blocked = v; p.blockGeneration++; },
      getBlockMovementGeneration: () => p.blockGeneration,
      handleRegionChange() {},
    }),
    getCombat: () => ({ reset() {}, holdFullStall() {}, releaseFullStall() {} }),
    getHitpoints: () => 99,
    getSkillAnimation: () => -1,
    setWalkingDirection() {}, setRunningDirection() {},
    movementTypes: [],
    setTemporaryMovementType(type) { p.movementTypes.push(type); },
    decrementHealth: (hit) => { p.decrements.push(hit.getDamage()); return hit; },
    addTickHit: (hit) => p.hits.push(hit.getDamage()),
    getInterfaceId: () => -1,
    setForceMovement: (f) => { if (f) p.forced.push(f); },
    getForceMovement: () => null,
    getSkillManager: () => ({
      addExperience: (skill, amount) => { const name = String(skill.getName?.() ?? skill); p.xp[name] = (p.xp[name] ?? 0) + amount; },
      getCurrentLevel: (skill) => (String(skill.getName?.() ?? skill).toUpperCase().includes('THIEV') ? thieving : agility),
    }),
    getDialogueManager: () => ({ startDialogues: (chain) => p.boxes.push(chain), reset() {} }),
    getPacketSender() {
      const sender = {
        sendVarbit: (id, value) => { p.varbits.set(id, value); return sender; },
        sendConfig: (id, value) => { (p.varps ??= new Map()).set(id, value | 0); return sender; },
        getVarp: (id) => p.varps?.get(id) ?? 0,
        sendClientScript: (id, ...args) => { p.scripts.push([id, ...args]); return sender; },
        // Mounts tracked by target as PacketSender does, so a stale owner can't close a replacement.
        mountSubInterface: (uid, id, type = 1) => {
          const mount = Object.freeze({ targetUid: uid, groupId: id, type });
          (p.mounts ??= new Map()).set(uid, mount);
          p.subs.push(id);
          return mount;
        },
        sendSubInterface: (uid, id, type) => { sender.mountSubInterface(uid, id, type); return sender; },
        getSubInterfaceAt: (uid) => p.mounts?.get(uid),
        closeSubInterface: (uid) => { p.mounts?.delete(uid); p.subs.push(-uid); return sender; },
        closeSubInterfaceMount: (mount) => {
          if (p.mounts?.get(mount.targetUid) !== mount) return false;
          sender.closeSubInterface(mount.targetUid);
          return true;
        },
        sendTypedMessage: (type, text) => { p.spam.push(text); return sender; },
        sendSong: (id) => { p.songs.push(id); return sender; },
        sendJingle: () => sender,
        sendSound: () => sender,
        sendSoundEffect: () => sender,
        sendInterfaceScript: () => sender,
        sendObjectAnimation: (object, anim) => { (p.locAnims ??= []).push([object.getId(), anim.getId(), object]); return sender; },
        sendGraphic: (graphic, location) => { (p.tileGraphics ??= []).push([graphic.id, location]); return sender; },
        sendInterfaceRemoval: () => sender,
        sendRunEnergy: () => { p.energySent.push(p.energy); return sender; },
      };
      return sender;
    },
  };
  return p;
}

const varbit = (p, name) => p.varbits.get(Common.data.varbits[name]) ?? 0;
const boxText = (chain) => [...chain.dialogues.values()][0].text;

function ticks(count) {
  for (let i = 0; i < count; i++) {
    TaskManager.process();
    for (const run of [...runs()]) if (run.area) run.tick(run.area);
  }
}

const live = new Set();
function* runs() { for (const p of live) { const run = Run.runOf(p); if (run) yield run; } }

/** Into a run past the entry, on floor 1 with layout `variant`. */
function startRun(p, variant = 0) {
  live.add(p);
  p.setAttribute(Common.data.attributes.tutorial, true);
  p.setAttribute(Common.data.attributes.entryCheck, true);
  Math.random = () => (variant + 0.5) / Common.data.floors[0].variants.length;
  click(p, Common.data.lobby.stairs, 1);
  const run = Run.runOf(p);
  for (let i = 0; i < 20 && !p.subs.includes(668); i++) ticks(1);
  Math.random = random;
  return run;
}

function click(p, id, option = 1, object = null) {
  const handler = hooks.objects.get(`${id}:${option}`);
  return handler({ player: p, object, objectId: id, clickType: option });
}

/** The instance copy of template loc `id` at `tile`. */
function locOf(run, id, tile) {
  const object = run.area.getTemplateObjects(run.area.at(tile)).find((o) => o.getId() === id);
  assert.ok(object, `loc ${id} at ${tile}`);
  return object;
}

test('the stairs: the Stranger first, then the recorded warning box and its menu', () => {
  const p = fakePlayer();
  click(p, Common.data.lobby.stairs);
  assert.equal(p.boxes.length, 1, 'the Stranger stops you before his tutorial');
  assert.equal(Run.runOf(p), null);
  p.setAttribute(Common.data.attributes.tutorial, true);
  click(p, Common.data.lobby.stairs);
  assert.equal(boxText(p.boxes[1]), 'You are about to enter the Hallowed Sepulchre. Dying during this activity will not be considered a safe death. Are you sure you wish to enter?');
  [...p.boxes[1].dialogues.values()][1].action.execute();
  const prompt = hooks.prompts.at(-1);
  assert.equal(prompt.title, 'Are you sure you wish to enter?');
  assert.deepEqual(prompt.args.filter((a) => typeof a === 'string'), ['Yes.', "Yes, and don't ask again.", 'No.']);
  live.add(p);
  prompt.args[3]();
  assert.equal(varbit(p, 'hallowed_entry_check'), 1, "don't ask again is saved");
  assert.ok(Run.runOf(p));
  Run.runOf(p).finish();
});

/** Per tick from now: [tick, what changed] for the fade subs and the player's tile. */
function timeline(p, count) {
  const events = [];
  let subs = p.subs.length;
  let at = p.location;
  for (let t = 1; t <= count; t++) {
    ticks(1);
    for (const sub of p.subs.slice(subs)) events.push([t, sub < 0 ? 'close' : 'fade']);
    subs = p.subs.length;
    if (p.location !== at) events.push([t, `${p.location.getX()},${p.location.getY()},${p.location.getZ()}`]);
    at = p.location;
  }
  return events;
}

test('the Mausoleum Door in Darkmeyer: +2 fade, +4 into the lobby, +5 fade in, +7 closed (rsprox.net 3050)', () => {
  const p = fakePlayer();
  p.location = new Location(3654, 3385, 0);
  assert.equal(click(p, Common.data.mausoleum.door, 1), true);
  assert.equal(p.blocked, true, 'held in place while it plays');
  assert.equal(click(p, Common.data.mausoleum.door, 1), true, 'a second click is swallowed');
  const events = timeline(p, 8);
  const fade = Common.data.interfaces.fade;
  assert.equal(p.subs.filter((id) => id === fade).length, 2, 'one fade out and one in, not one per click');
  assert.deepEqual(events, [[2, 'fade'], [4, '2400,5969,0'], [5, 'fade'], [7, 'close']]);
  assert.equal(p.blocked, false);
  assert.equal(Run.runOf(p), null, 'the door only reaches the lobby; the stairs down start a run');
});

test("the lobby's stairs up: +2 fade, +4 out by the Mausoleum Door, +6 fade in, +8 closed (rsprox.net 3050)", () => {
  const p = fakePlayer();
  p.location = new Location(2400, 5970, 0);
  assert.equal(click(p, Common.data.mausoleum.stairs, 1), true);
  assert.deepEqual(timeline(p, 9), [[2, 'fade'], [4, '3654,3384,0'], [6, 'fade'], [8, 'close']]);
});

test('teleporting away before the Mausoleum Door moves you leaves you there, the fade cleared', () => {
  const p = fakePlayer();
  p.location = new Location(3654, 3385, 0);
  click(p, Common.data.mausoleum.door, 1);
  ticks(3);
  // As TeleportHandler: it holds movement itself and gives it back as it lands.
  p.getMovementQueue().setBlockMovement(true);
  p.location = new Location(3222, 3218, 0);
  p.getMovementQueue().setBlockMovement(false);
  const events = timeline(p, 6);
  assert.equal(p.location.getX(), 3222, 'not pulled into the lobby');
  assert.deepEqual(events, [[1, 'close']]);
  assert.equal(p.blocked, false);
});

test('a player who dies while the Mausoleum Door fades is not moved, and the death keeps its hold', () => {
  const p = fakePlayer();
  p.location = new Location(3654, 3385, 0);
  click(p, Common.data.mausoleum.door, 1);
  ticks(3);
  p.dying = true;
  p.getMovementQueue().setBlockMovement(true); // as PlayerDeath
  const events = timeline(p, 6);
  assert.equal(p.location.getX(), 3654, 'the death is processed where they fell');
  assert.deepEqual(events, [[1, 'close']]);
  assert.equal(p.blocked, true, 'PlayerDeath releases its own hold');
});

test('moved away by something that leaves the hold alone (a ::tele) gives the hold back', () => {
  const p = fakePlayer();
  p.location = new Location(3654, 3385, 0);
  click(p, Common.data.mausoleum.door, 1);
  ticks(2);
  p.location = new Location(3650, 3380, 0);
  ticks(6);
  assert.equal(p.blocked, false, 'free to walk where they landed');
  assert.equal(p.location.getX(), 3650);
});

test("a newer movement hold after a teleport away isn't released by the abandoned passage", () => {
  const p = fakePlayer();
  p.location = new Location(3654, 3385, 0);
  click(p, Common.data.mausoleum.door, 1);
  ticks(2);
  p.location = new Location(3222, 3218, 0);
  p.getMovementQueue().setBlockMovement(true); // a cutscene's controls(player, true) where they landed
  ticks(6);
  assert.equal(p.blocked, true);
  assert.equal(p.location.getX(), 3222);
});

test('walking off as the stairs land still plays the fade in and its close', () => {
  const p = fakePlayer();
  p.location = new Location(2400, 5970, 0);
  click(p, Common.data.mausoleum.stairs, 1);
  ticks(4);
  p.location = new Location(3656, 3382, 0); // a run step from the landing
  assert.deepEqual(timeline(p, 5), [[2, 'fade'], [4, 'close']]);
});

test('teleported away after landing: the fade out closes and nothing follows', () => {
  const p = fakePlayer();
  p.location = new Location(2400, 5970, 0);
  click(p, Common.data.mausoleum.stairs, 1);
  ticks(4);
  p.location = new Location(3222, 3218, 0);
  assert.deepEqual(timeline(p, 5), [[1, 'close']]);
});

test("a fade or overlay opened over the passage's after landing is neither overwritten nor closed", () => {
  const fade = Common.data.interfaces.fade;
  for (const at of [Common.data.mausoleum.moveAt, Common.data.mausoleum.doorFadeInAt]) {
    const p = fakePlayer();
    p.location = new Location(3654, 3385, 0);
    click(p, Common.data.mausoleum.door, 1);
    ticks(at);
    const other = p.getPacketSender().mountSubInterface((161 << 16) | 1, fade, 1);
    const subs = p.subs.length;
    ticks(6);
    assert.deepEqual(p.subs.slice(subs), [], `nothing sent over the replacement (opened at +${at})`);
    assert.equal(p.mounts.get((161 << 16) | 1), other);
  }
});

test('logging out mid-passage cancels it with the player\'s tasks', () => {
  const p = fakePlayer();
  p.location = new Location(3654, 3385, 0);
  click(p, Common.data.mausoleum.door, 1);
  ticks(1);
  TaskManager.cancelTasks(p);
  ticks(8);
  assert.equal(p.location.getX(), 3654, 'not moved after the cancel');
  assert.equal(p.blocked, false);
  assert.equal(click(p, Common.data.mausoleum.door, 1), true, 'the door works again');
  ticks(8);
  assert.equal(p.location.getX(), 2400);
});

test("the lobby's stairs up are not this plugin's while a run is on", () => {
  const p = startRun(fakePlayer());
  const player = p.player;
  assert.equal(click(player, Common.data.mausoleum.stairs, 1), false);
  p.finish();
});

test('without Sins of the Father neither the stairs nor a shard lets you in', () => {
  const p = fakePlayer();
  p.setAttribute(Common.data.attributes.tutorial, true);
  p.setAttribute(Common.data.attributes.entryCheck, true);
  p.inventory.adds(Common.data.items.shard, 1);
  questDone = false;
  try {
    click(p, Common.data.lobby.stairs);
    assert.equal(Run.runOf(p), null);
    assert.equal(p.messages.at(-1), 'You need to have completed Sins of the Father to enter the Hallowed Sepulchre.');
    hooks.items['Hallowed crystal shard'].Activate({ player: p });
    assert.equal(p.inventory.getAmount(Common.data.items.shard), 1, 'the shard is kept');
    assert.equal(p.messages.at(-1), 'You need to have completed Sins of the Father to enter the Hallowed Sepulchre.');
  } finally {
    questDone = true;
  }
});

test('below 52 Agility the stairs refuse', () => {
  const p = fakePlayer({ agility: 51 });
  p.setAttribute(Common.data.attributes.tutorial, true);
  click(p, Common.data.lobby.stairs);
  assert.equal(Run.runOf(p), null);
  assert.match(p.messages.at(-1), /Agility level of 52/);
});

test("the floor stairs need the next floor's Agility level", () => {
  const level = Common.data.floors[1].agility;
  const p = fakePlayer({ agility: level - 1 });
  const run = startRun(p, 0);
  run.pause();
  click(p, 39622, 1, locOf(run, 39622, [2274, 5983, 1]));
  ticks(10);
  assert.equal(run.floorNumber, 1);
  assert.equal(p.messages.at(-1), `You need an Agility level of ${level} to go down to the next floor.`);
  run.finish();
});

test('HallowedSepulchre:agilityRequirements false lets any Agility level in and down', (t) => {
  pluginConfig['HallowedSepulchre:agilityRequirements'] = false;
  t.after(() => { delete pluginConfig['HallowedSepulchre:agilityRequirements']; });
  const p = fakePlayer({ agility: 1 });
  const run = startRun(p, 0);
  assert.equal(run.floorNumber, 1, 'in with 1 Agility');
  run.pause();
  click(p, 39622, 1, locOf(run, 39622, [2274, 5983, 1]));
  ticks(10);
  assert.equal(run.floorNumber, 2, 'and down to floor 2');
  assert.ok(!p.messages.some((m) => /Agility level of/.test(m)));
  run.finish();
});

test('floor 1: an instance of its source, the start tile, the layout varbits, 202 ticks', () => {
  const p = fakePlayer();
  const run = startRun(p, 0);
  assert.equal(run.floorNumber, 1);
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2253, 6018, 2]);
  assert.equal(varbit(p, 'hallowed_ranged_state'), 1);
  assert.ok(p.messages.includes('You venture down into the Hallowed Sepulchre.'));
  assert.ok(p.songs.includes(674));
  assert.ok(p.subs.includes(668), 'the timer HUD');
  // The cache map's own locs are in the copy, at their template tiles.
  locOf(run, 39622, [2274, 5983, 1]);
  assert.equal(varbit(p, 'hallowed_time_remaining'), 202);
  run.finish();
});

test('the timer: one a tick, the recorded warnings, sealed at 1 with the door line', () => {
  const p = fakePlayer();
  const run = startRun(p);
  ticks(1);
  assert.equal(varbit(p, 'hallowed_time_remaining'), 201);
  assert.deepEqual(p.scripts.at(-1), [3442, 201]);
  run.remaining = 102;
  ticks(1);
  assert.ok(p.messages.includes('<col=ef1020>Time remaining: 1:00'));
  run.remaining = 2;
  ticks(1);
  assert.equal(run.remaining, 1);
  assert.equal(run.expired, false);
  ticks(1);
  assert.equal(run.expired, true);
  assert.equal(p.messages.at(-1), '<col=ef1020>You hear a loud rumbling noise as the door to the next floor closes.');
  ticks(3);
  assert.equal(run.remaining, 1, 'it stays at 1');
  run.finish();
});

test('a drop: the jump-down at A+3, the landing a plane lower at A+4, its end and 25 Agility XP at A+5 (1862, 101743)', () => {
  const p = fakePlayer();
  const run = startRun(p, 0);
  const object = locOf(run, 38462, [2281, 5988, 2]);
  p.moveTo(run.area.at([2282, 5989, 2]));
  // The handler runs at A+1.
  click(p, 38462, 1, object);
  ticks(1);
  assert.notEqual(p.anims.at(-1), Common.seq('jumpDown'), 'A+2: still facing the ledge');
  ticks(1);
  assert.equal(p.anims.at(-1), Common.seq('jumpDown'), 'A+3: the jump');
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2282, 5989, 2], 'still on the ledge');
  ticks(1);
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2282, 5985, 1], 'A+4: landed');
  assert.equal(p.anims.at(-1), Common.seq('jumpDown2'));
  ticks(1);
  assert.equal(p.anims.at(-1), -1, 'A+5: the animation ends');
  assert.equal(p.xp.Agility ?? p.xp.AGILITY, 25);
  run.finish();
});

test('run energy does not recover while a Sepulchre Agility obstacle plays, and does again after (Wiki: Energy)', () => {
  const ObstacleRunner = require('../plugins/skills/agility/ObstacleRunner.Agility');
  const { World } = Common.core;
  const cycle = World.processCycle;
  try {
    const p = fakePlayer();
    const run = startRun(p, 0);
    const crossing = () => ObstacleRunner.isCrossingAgilityObstacle(p, World.getProcessCycle());
    assert.equal(crossing(), false);
    // The drop takes 5 ticks (two facing it, the jump, the landing, the end and the XP).
    click(p, 38462, 1, locOf(run, 38462, [2281, 5988, 2]));
    for (let i = 0; i < 5; i++) {
      assert.equal(crossing(), true, `tick ${i} of the drop`);
      World.processCycle++;
      ticks(1);
    }
    assert.equal(crossing(), false, 'over once the drop has played');
    run.finish();
  } finally {
    World.processCycle = cycle;
  }
});

test('a run that ends mid-drop (a teleport) stops holding run energy at once', () => {
  const ObstacleRunner = require('../plugins/skills/agility/ObstacleRunner.Agility');
  const { World } = Common.core;
  const cycle = World.processCycle;
  try {
    const p = fakePlayer();
    const run = startRun(p, 0);
    const crossing = () => ObstacleRunner.isCrossingAgilityObstacle(p, World.getProcessCycle());
    click(p, 38462, 1, locOf(run, 38462, [2281, 5988, 2]));
    assert.equal(crossing(), true, 'the drop is being crossed');
    run.finish();
    for (let i = 0; i < 4; i++) {
      assert.equal(crossing(), false, `cycle ${i} after the run ended`);
      World.processCycle++;
      ticks(1);
    }
  } finally {
    World.processCycle = cycle;
  }
});

test('a platform: two hops two ticks apart, the line and the timer stopped; back is refused', () => {
  const p = fakePlayer();
  const run = startRun(p, 0);
  const object = locOf(run, 38458, [2279, 5984, 1]);
  p.moveTo(run.area.at([2281, 5984, 1]));
  click(p, 38458, 1, object);
  assert.ok(p.spam.includes('You jump across the platform.'));
  assert.equal(run.paused, true);
  assert.equal(varbit(p, 'hallowed_block_climbover'), 1);
  assert.deepEqual(p.scripts.at(-1), [3443, run.remaining]);
  const first = p.forced.at(-1);
  assert.equal(first.getEnd().getX(), -2);
  assert.equal(first.getReverseSpeed(), 27);
  assert.equal(first.getDirection(), 3, 'facing west');
  const remaining = run.remaining;
  ticks(2);
  assert.equal(p.forced.length, 2);
  ticks(2);
  assert.equal(run.remaining, remaining, 'the timer has stopped');
  p.moveTo(run.area.at([2277, 5984, 1]));
  click(p, 38458, 1, object);
  assert.equal(p.messages.at(-1), "You don't see any reason to go back that way.");
  run.finish();
});

test('the floor stairs: the completion, time and PB lines, the XP, and floor 2 with 200 more ticks', () => {
  const p = fakePlayer();
  const run = startRun(p, 0);
  run.floorSpent = 80;
  run.pause();
  const remaining = run.remaining;
  click(p, 39622, 1, locOf(run, 39622, [2274, 5983, 1]));
  ticks(2);
  assert.ok(p.messages.includes('You have completed Floor 1 of the Hallowed Sepulchre! Total completions: <col=ff0000>1</col>.'));
  assert.ok(p.messages.includes('Floor 1 time: <col=ff0000>0:48</col> (new personal best)'), p.messages.join('|'));
  assert.equal(p.varbits.get(10406), 80);
  ticks(4);
  assert.equal(run.floorNumber, 2);
  assert.equal(run.remaining, remaining + 200);
  assert.ok(p.messages.includes('You venture further down into the Hallowed Sepulchre.'));
  run.finish();
});

test('Sepulchre obelisk requires worn Saradomin gear and applies rival penalties even with it', () => {
  for (const [gods, energy, hits] of [
    [[], 30, []], [['saradomin', 'armadyl'], 5, [1]], [['bandos'], 5, [1]],
    [['zamorak', 'saradomin'], 0, [3]], [['zaros'], 30, []],
  ]) {
    const p = fakePlayer(), run = startRun(p);
    try {
      p.gods = gods;
      click(p, 38451, 1);
      ticks(3);
      assert.equal(p.energy, energy, gods.join());
      assert.deepEqual(p.hits, hits);
    } finally { run.finish(); }
  }
});

test('Sepulchre restores on both obelisk exits, never on return stairs', () => {
  for (const [id, op, energy] of [[38451, 2, 100], [38451, 3, 100], [Common.data.returnStairs, 2, 30]]) {
    const p = fakePlayer(), run = startRun(p);
    try {
      p.gods = ['saradomin'];
      click(p, Array.isArray(id) ? id[0] : id, op);
      if (op === 2 && id === 38451) hooks.prompts.at(-1).args[1]();
      ticks(3);
      assert.equal(p.energy, energy);
      assert.equal(Run.runOf(p), null);
    } finally { run.finish(); }
  }
});

test('Sepulchre delayed prayer cannot restore after a run ends', () => {
  const p = fakePlayer(), run = startRun(p);
  p.gods = ['saradomin'];
  click(p, 38451);
  run.finish();
  ticks(4);
  assert.equal(p.energy, 30);
  assert.equal(TaskManager.hasActiveTask(p), false);
});

test('Sepulchre cleanup protects replacement mounts and movement holds', () => {
  const p = fakePlayer(), run = startRun(p);
  const sender = p.getPacketSender();
  const hud = sender.mountSubInterface((161 << 16) | 8, 668);
  const fade = sender.mountSubInterface((161 << 16) | 1, Common.data.interfaces.fade);
  p.getMovementQueue().setBlockMovement(true);
  run.finish();
  assert.equal(p.blocked, true);
  assert.equal(sender.getSubInterfaceAt(hud.targetUid), hud);
  assert.equal(sender.getSubInterfaceAt(fade.targetUid), fade);
});

test('Sepulchre trap cannot reclaim movement from a later hold', () => {
  const { p, run } = trapFloor(1, 0, [2282, 5992, 2]);
  try {
    trapsTo(run, 3);
    Traps.tick(run);
    ticks(1);
    const here = p.location;
    p.getMovementQueue().setBlockMovement(true);
    ticks(6);
    assert.ok(p.location.equals(here));
    assert.equal(p.blocked, true);
  } finally { run.finish(); }
});

test('Sepulchre door cancels a same-tile teleport, forced move or disconnect', () => {
  for (const getter of ['getTeleportSerial', 'getTeleportStarts', 'getForceMovementGeneration', 'isLeavingWorld']) {
    const p = fakePlayer();
    p.location = new Location(3654, 3385, 0);
    p[getter] = () => 0;
    click(p, Common.data.mausoleum.door);
    ticks(2);
    p[getter] = () => 1;
    ticks(6);
    assert.equal(p.location.getX(), 3654, getter);
    assert.equal(p.blocked, false);
    assert.equal(p.mounts.size, 0);
  }
});

test('Sepulchre Holy barrier leaves a newer BUSY write untouched', () => {
  const p = fakePlayer(), run = startRun(p);
  const sender = p.getPacketSender(), write = sender.sendVarbit;
  let writes = 0;
  sender.getBusyWrites = () => writes;
  sender.sendVarbit = (id, value) => {
    if (id === 12393) writes++;
    return write(id, value);
  };
  p.getPacketSender = () => sender;
  try {
    onFloor(run, p, 2, 0, [2519, 5960, 2]);
    run.states.hallowed_prayer_state = 2;
    click(p, 39534, 1, locOf(run, 39534, [2520, 5960, 2]));
    ticks(1);
    assert.equal(writes, 1);
    sender.sendVarbit(12393, 1);
    ticks(3);
    assert.equal(writes, 2);
    assert.equal(p.varbits.get(12393), 1);
  } finally { run.finish(); }
});

test('Sepulchre consumable hooks check the supplied slot and item and a shard cannot move a replacement run', () => {
  const p = fakePlayer(), run = startRun(p);
  const token = Common.data.items.token, shard = Common.data.items.shard;
  p.inventory.adds(token);
  p.inventory.adds(shard, 2);
  const before = run.remaining;
  hooks.items['Hallowed token'].Activate({ player: p, item: { getId: () => token }, itemId: token, slot: 0 });
  assert.equal(run.remaining, before);
  const event = { player: p, item: p.inventory.get(1), itemId: shard, slot: 1 };
  hooks.items['Hallowed crystal shard'].Activate(event);
  hooks.items['Hallowed crystal shard'].Activate(event);
  assert.equal(p.inventory.getAmount(shard), 1);
  run.toLobby(Common.data.lobby.exitTile);
  const replacement = Run.start(p, 0);
  try {
    ticks(4);
    assert.equal(Run.runOf(p), replacement);
  } finally { replacement.finish(); }
});

test('the obelisk: Activate restores full energy and sends it to the orb', () => {
  const p = fakePlayer();
  p.gods = ['saradomin'];
  const run = startRun(p, 0);
  run.pause();
  click(p, 38451, 1, locOf(run, 38451, [2277, 5982, 1]));
  ticks(3);
  assert.equal(p.energy, 100);
  assert.deepEqual(p.energySent, [100], 'the full orb is sent; the tick only sends below full');
  assert.match(p.messages.at(-1), /fully restores your energy/);
  run.finish();
});

test('a finished floor says the whole run\'s time (the league\'s Sepulchre in 6:30)', () => {
  const p = fakePlayer();
  const run = startRun(p, 0);
  run.spent = 123;
  run.pause();
  floorsCompleted.length = 0;
  run.leave(true);
  assert.deepEqual(floorsCompleted.map(({ floor, time }) => [floor, time]), [[1, 123]]);
});

test('the obelisk: Exit asks, credits a finished floor and resets to the lobby', () => {
  const p = fakePlayer();
  const run = startRun(p, 0);
  run.pause();
  const obelisk = locOf(run, 38451, [2277, 5982, 1]);
  click(p, 38451, 2, obelisk);
  const prompt = hooks.prompts.at(-1);
  assert.equal(prompt.title, 'Are you sure you wish to leave?');
  prompt.args[1]();
  assert.match(p.messages.at(-1), /completed Floor 1/);
  ticks(2);
  assert.equal(p.messages.at(-1), 'The obelisk teleports you back to the lobby of the Hallowed Sepulchre.');
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [2400, 5982, 0]);
  assert.equal(Run.runOf(p), null);
  assert.equal(varbit(p, 'hallowed_time_remaining'), 0);
});

test('a coffin: the picklock, the disarm with Thieving XP, the lid, then the Wiki loot once', () => {
  const p = fakePlayer();
  const run = startRun(p, 2);
  const coffin = locOf(run, 39544, [2272, 5972, 1]);
  Math.random = () => 0;
  click(p, 39544, 1, coffin);
  ticks(5);
  assert.ok(p.spam.includes('You successfully disarm the trap on the coffin!'));
  ticks(1);
  assert.ok(p.spam.includes('You push the coffin lid aside.'));
  ticks(2);
  Math.random = random;
  assert.equal(p.inventory.getAmount(24711), 1, 'floor 1: one Hallowed mark');
  assert.ok(collectionObtains.some((event) => event.player === p && event.itemId === 24711 && event.amount === 1),
    'the mark is credited to the collection log');
  assert.ok(p.messages.includes('<col=005f00>Tester received a drop: Hallowed mark</col>'));
  assert.equal(varbit(p, 'hallowed_current_floor_looted'), 1);
  click(p, 39544, 1, coffin);
  assert.equal(p.messages.at(-1), 'You have already looted this coffin.');
  run.finish();
});

test('the loot tables: marks by floor and one tier roll from the Wiki tables', () => {
  const Coffins = require('../plugins/minigames/hallowedsepulchre/Coffins.HallowedSepulchre');
  for (let floor = 1; floor <= 5; floor++) {
    for (let i = 0; i < 50; i++) {
      const drops = Coffins.coffinLoot(floor);
      const [min, max] = Common.data.loot.marks[floor];
      assert.equal(drops[0][0], 24711);
      assert.ok(drops[0][1] >= min && drops[0][1] <= max);
      const all = [...Common.data.loot.low, ...Common.data.loot.mid, ...Common.data.loot.high].map(([id]) => id);
      assert.ok(all.includes(drops[1][0]));
    }
  }
});

test('the lockpick and the ring ask minigame:chance; 1 (or no answer) keeps the Wiki rates, 2 makes them twice as likely', (t) => {
  const Coffins = require('../plugins/minigames/hallowedsepulchre/Coffins.HallowedSepulchre');
  const { loot } = Common.data;
  const has = (drops, id) => drops.some(([drop]) => drop === id);
  try {
    Math.random = () => 1.5 / loot.lockpick['2'];
    assert.equal(has(Coffins.coffinLoot(2), Common.data.items.strangeLockpick), false);
    assert.equal(has(Coffins.coffinLoot(2, 1), Common.data.items.strangeLockpick), false);
    assert.equal(has(Coffins.coffinLoot(2, 2), Common.data.items.strangeLockpick), true);
    Math.random = () => 1.5 / loot.grand.ringChance;
    assert.equal(has(Coffins.grandLoot(), loot.grand.ring), false);
    assert.equal(has(Coffins.grandLoot(2), loot.grand.ring), true);
  } finally {
    Math.random = random;
  }
  const asked = [];
  const emit = Common.api.emitCustomEvent;
  t.mock.method(Common.api, 'emitCustomEvent', function (name, request) {
    if (name === 'minigame:chance') asked.push({ ...request });
    return emit.call(this, name, request);
  });
  const p = fakePlayer();
  const run = startRun(p, 2);
  const coffin = locOf(run, 39544, [2272, 5972, 1]);
  Math.random = () => 0;
  click(p, 39544, 1, coffin);
  ticks(8);
  Math.random = random;
  assert.deepEqual(asked, [{ player: p, minigame: 'hallowed-sepulchre', kind: 'strange-lockpick', multiplier: 1 }]);
  run.finish();
});

test('a crystal shard ends the run in the lobby; a token adds a minute, not outside', () => {
  const p = fakePlayer();
  p.inventory.adds(24719, 2);
  hooks.items['Hallowed token'].Activate({ player: p, item: p.inventory.get(0), slot: 0, itemId: 24719 });
  assert.equal(p.messages.at(-1), 'The Hallowed token can only be used inside the Hallowed Sepulchre minigame.');
  const run = startRun(p);
  const before = run.remaining;
  hooks.items['Hallowed token'].Activate({ player: p, item: p.inventory.get(0), slot: 0, itemId: 24719 });
  assert.equal(run.remaining, before + 100);
  p.inventory.adds(24709, 1);
  hooks.items['Hallowed crystal shard'].Activate({ player: p, item: p.inventory.get(1), slot: 1, itemId: 24709 });
  ticks(3);
  assert.equal(Run.runOf(p), null);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2399, 5981]);
});

test('logging out mid-run puts the player in the lobby', () => {
  const p = fakePlayer();
  const run = startRun(p);
  run.area.leave(p, true);
  assert.equal(Run.runOf(p), null);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2400, 5982]);
});

/** Puts the run on `floor` with layout `variant`, the player at template `tile`. */
function onFloor(run, p, floor, variant, tile) {
  const spec = Common.data.floors[floor - 1];
  run.move(spec, spec.variants[variant]);
  run.states = {};
  p.moveTo(run.area.at(tile));
}

const moves = (p, run, from) => p.forced.slice(from).map((f) => {
  const start = run.area.templateOf(f.getStart());
  return [start[0], start[1], start[0] + f.getEnd().getX(), start[1] + f.getEnd().getY()];
});

test('the grapple pillars reproduce the recorded F3 swing: 2413 -> 2408 -> 2403 at y 5868', () => {
  const p = fakePlayer();
  const run = startRun(p);
  onFloor(run, p, 3, 0, [2413, 5868, 2]);
  p.inventory.adds(24721, 1);
  const before = p.forced.length;
  // Recorded (101743 T24287-T24288): arriving on the swing tile, the line at A+1 (the handler's tick), facing the way across.
  click(p, 39524, 1, locOf(run, 39524, [2408, 5869, 2]));
  assert.ok(p.spam.includes('You fire your grapple at the pillar...'));
  assert.equal(p.faces.at(-1), 'west');
  ticks(1);
  assert.equal(p.anims.at(-1), Common.seq('grapple'));
  // The swing plays on hallowed_ranged_grapple at (2404,5868), the way towards it.
  assert.deepEqual(p.locAnims.at(-1).slice(0, 2), [Common.data.grapple, Common.seq('pillarSwing')]);
  ticks(3);
  assert.equal(moves(p, run, before).length, 1, 'the first move 4 ticks after the line');
  ticks(1);
  assert.deepEqual(moves(p, run, before), [[2413, 5868, 2408, 5868], [2408, 5868, 2403, 5868]]);
  assert.ok(!p.spam.includes('...and swing safely to the other side.'));
  ticks(1);
  assert.ok(p.spam.includes('...and swing safely to the other side.'));
  assert.equal(varbit(p, 'hallowed_ranged_xp_earned'), 1);
  run.finish();
});

test('a pillar clicked from beside the swing tile: the step onto it at A+1, the line at A+3, the rest two ticks later (1862 T19434-T19443)', () => {
  const p = fakePlayer();
  const run = startRun(p);
  onFloor(run, p, 3, 0, [2413, 5869, 2]);
  p.inventory.adds(24721, 1);
  const before = p.forced.length;
  click(p, 39524, 1, locOf(run, 39524, [2408, 5869, 2]));
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2413, 5868, 2], 'A+1: onto the swing tile');
  assert.ok(!p.spam.includes('You fire your grapple at the pillar...'));
  ticks(1);
  assert.ok(!p.spam.includes('You fire your grapple at the pillar...'), 'A+2: facing the pillar');
  ticks(1);
  assert.ok(p.spam.includes('You fire your grapple at the pillar...'), 'A+3: the line');
  assert.equal(p.faces.at(-1), 'west');
  ticks(1);
  assert.equal(p.anims.at(-1), Common.seq('grapple'), 'A+4: the swing');
  ticks(3);
  assert.equal(moves(p, run, before).length, 1, 'A+7: the first move');
  ticks(1);
  assert.deepEqual(moves(p, run, before), [[2413, 5868, 2408, 5868], [2408, 5868, 2403, 5868]], 'A+8: the second');
  ticks(1);
  assert.ok(p.spam.includes('...and swing safely to the other side.'), 'A+9: the landing line');
  run.finish();
});

test('a pillar clicked while standing beside the swing tile: no walk, so the step at click+1 and the line at click+3 (1862 T19458-T19461)', () => {
  const p = fakePlayer();
  const run = startRun(p);
  onFloor(run, p, 3, 0, [2413, 5869, 2]);
  p.inventory.adds(24721, 1);
  const pillar = locOf(run, 39524, [2408, 5869, 2]);
  // The engine runs an in-place click's handler on the click's own tick, right after the route.
  const event = { player: p, object: pillar, objectId: 39524, destination: null };
  hooks.route(event);
  assert.deepEqual(run.area.templateOf(new Location(event.destination.x, event.destination.y, event.destination.z)), [2413, 5869, 2], 'already there');
  click(p, 39524, 1, pillar);
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2413, 5869, 2], 'the click tick: nothing yet');
  ticks(1);
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2413, 5868, 2], 'click+1: onto the swing tile');
  ticks(1);
  assert.ok(!p.spam.includes('You fire your grapple at the pillar...'), 'click+2: facing the pillar');
  ticks(1);
  assert.ok(p.spam.includes('You fire your grapple at the pillar...'), 'click+3: the line');
  ticks(1);
  assert.equal(p.anims.at(-1), Common.seq('grapple'), 'click+4: the swing');
  assert.equal(run.clickedInPlace, null, 'used up');
  run.finish();
});

test('the bridge reproduces the recorded F1 crossing: 5981 -> 5975 at x 2262, after the repair', () => {
  const p = fakePlayer();
  const run = startRun(p, 2);
  onFloor(run, p, 1, 2, [2262, 5981, 1]);
  click(p, 39527, 1, locOf(run, 39527, [2262, 5980, 1]));
  assert.match(boxText(p.boxes.at(-1)), /^To repair the bridge you need a hammer, a saw and either 2 planks and 5 steel nails/);
  p.inventory.adds(960, 2);
  p.inventory.adds(4822, 5);
  p.inventory.adds(8794, 1);
  p.inventory.adds(2347, 1);
  const boxes = p.boxes.length;
  click(p, 39527, 1, locOf(run, 39527, [2262, 5980, 1]));
  assert.equal(p.boxes.length, boxes + 1, 'planks take steel nails, not mithril');
  p.inventory.adds(1539, 5);
  click(p, 39527, 1, locOf(run, 39527, [2262, 5980, 1]));
  assert.equal(p.anims.at(-1), Common.seq('smith'), 'A+1: the repair animation');
  ticks(1);
  assert.ok(p.spam.includes('You repair the broken bridge.'), 'A+2: repaired');
  assert.equal(varbit(p, 'hallowed_construction_state'), 2);
  assert.equal(p.inventory.getAmount(1539), 0);
  assert.equal(p.inventory.getAmount(4822), 5);
  ticks(1);
  const before = p.forced.length;
  click(p, 39527, 1, locOf(run, 39527, [2262, 5980, 1]));
  assert.deepEqual(moves(p, run, before), [], 'A+1: facing the bridge');
  ticks(1);
  assert.deepEqual(moves(p, run, before), [[2262, 5981, 2262, 5975]], 'A+2: the crossing');
  assert.equal(p.forced.at(-1).getReverseSpeed(), 115);
  ticks(3);
  assert.ok(!p.spam.includes('You rapidly make your way across the bridge.'));
  ticks(1);
  assert.ok(p.spam.includes('You rapidly make your way across the bridge.'), '4 ticks after it starts');
  run.finish();
});

// Wiki (Hallowed Sepulchre/Strategies): the bridge takes a saw and a hammer; "Having a Hallowed hammer
// equipped or in the inventory". Any saw or hammer the shared items/Saws.js and items/Hammers.js accept.
test('the bridge takes any saw and hammer, carried or wielded, and the Hallowed hammer either way', () => {
  const I = Common.core.ItemIdentifiers;
  const cases = [
    ['hammer and saw carried', {}, [I.HAMMER, I.SAW], true],
    ['Imcando hammer wielded, Amy\'s saw carried', { weapon: I.IMCANDO_HAMMER }, [I.AMYS_SAW], true],
    ['Imcando off-hand, crystal saw', { shield: I.IMCANDO_HAMMER_OFF_HAND_ }, [I.CRYSTAL_SAW], true],
    ['Amy\'s saw wielded, hammer carried', { weapon: I.AMYS_SAW }, [I.HAMMER], true],
    ['Hallowed hammer wielded', { weapon: Common.data.items.hammer }, [I.SAW], true],
    ['Hallowed hammer carried', {}, [Common.data.items.hammer, I.SAW], true],
    ['no hammer', {}, [I.SAW], false],
    ['no saw', { weapon: Common.data.items.hammer }, [], false],
  ];
  for (const [name, worn, tools, repairs] of cases) {
    const p = fakePlayer(worn);
    const run = startRun(p, 2);
    onFloor(run, p, 1, 2, [2262, 5981, 1]);
    p.inventory.adds(960, 2);
    p.inventory.adds(1539, 5);
    for (const id of tools) p.inventory.adds(id, 1);
    click(p, 39527, 1, locOf(run, 39527, [2262, 5980, 1]));
    ticks(2);
    assert.equal(varbit(p, 'hallowed_construction_state'), repairs ? 2 : 1, name);
    assert.equal(p.inventory.getAmount(1539), repairs ? 0 : 5, name);
    if (!repairs) assert.match(boxText(p.boxes.at(-1)), /^To repair the bridge you need a hammer, a saw/, name);
    run.finish();
  }
});

// Wiki (Hallowed Sepulchre/Strategies): the Hallowed focus "causes you to cast the lowest enchantment
// spell you have the runes and level for"; without it the highest is used (Hallowed Sepulchre).
test('the portal takes the highest Enchant, or the lowest with the Hallowed focus worn (not carried)', () => {
  const COSMIC = 564, WATER = 555, BLOOD = 565, SOUL = 566;
  for (const [name, worn, carried, lowest] of [['no focus', null, false, false], ['focus worn', Common.data.items.focus, false, true], ['focus carried', null, true, false]]) {
    const p = fakePlayer({ shield: worn });
    if (carried) p.inventory.adds(Common.data.items.focus, 1);
    const run = startRun(p);
    onFloor(run, p, 3, 1, [2386, 5839, 2]);
    for (const [id, amount] of [[COSMIC, 2], [WATER, 20], [BLOOD, 20], [SOUL, 20]]) p.inventory.adds(id, amount);
    click(p, 39533, 1, locOf(run, 39533, [2384, 5841, 2]));
    ticks(4);
    assert.equal(varbit(p, 'hallowed_magic_state'), 2, name);
    assert.equal(p.inventory.getAmount(COSMIC), 1, name);
    assert.equal(p.inventory.getAmount(WATER), lowest ? 19 : 20, name);
    assert.equal(p.inventory.getAmount(BLOOD), lowest ? 20 : 0, name);
    assert.equal(p.inventory.getAmount(SOUL), lowest ? 20 : 0, name);
    run.finish();
  }
});

// Floor 5's own loc ids (local 1000598, rev 227): its two extra coffins and its bridge over the pool.
test('floor 5: the coffins past the grapple pillars and the portal open as recorded, each with its own looted varbit', () => {
  const p = fakePlayer();
  const run = startRun(p);
  onFloor(run, p, 5, 0, [2282, 5835, 1]);
  const counted = p.getAttribute(Common.data.attributes.chests) ?? 0;
  for (const [id, tile, name] of [
    [39536, [2280, 5835, 1], 'hallowed_floor5_grapple_looted'],
    [39537, [2263, 5835, 1], 'hallowed_floor5_portal_looted'],
  ]) {
    const coffin = locOf(run, id, tile);
    const anims = p.anims.length, spam = p.spam.length;
    Math.random = () => 0;
    assert.equal(click(p, id, 1, coffin), true, `${id} is handled`);
    ticks(2);
    assert.equal(p.anims.at(-1), Common.seq('picklock'));
    ticks(3);
    assert.deepEqual(p.spam.slice(spam), ['You successfully disarm the trap on the coffin!']);
    assert.equal(p.anims.at(-1), Common.seq('pushLid'));
    ticks(1);
    assert.equal(p.spam.at(-1), 'You push the coffin lid aside.');
    assert.equal(varbit(p, name), 0, 'not looted before +8');
    ticks(2);
    Math.random = random;
    assert.ok(p.anims.length > anims);
    assert.equal(varbit(p, name), 1, `${name} set by the loot`);
    click(p, id, 1, coffin);
    assert.equal(p.messages.at(-1), 'You have already looted this coffin.');
  }
  assert.equal(varbit(p, 'hallowed_current_floor_looted'), 0, 'the floor coffins stay unlooted');
  assert.equal(varbit(p, 'hallowed_normal_chest_count'), counted + 2);
  const [min, max] = Common.data.loot.marks['5'];
  const marks = p.inventory.getAmount(24711);
  assert.ok(marks >= 2 * min && marks <= 2 * max, 'floor 5 marks from each');
  run.finish();
  assert.equal(varbit(p, 'hallowed_floor5_grapple_looted'), 0, 'cleared when the run ends (recorded)');
  assert.equal(varbit(p, 'hallowed_floor5_portal_looted'), 0, 'cleared when the run ends (recorded)');
});

test('floor 5: the bridge over the pool (39528) is repaired and crossed like the others, and refuses once sealed', () => {
  const p = fakePlayer();
  const run = startRun(p);
  onFloor(run, p, 5, 0, [2244, 5864, 0]);
  const end = locOf(run, 39528, [2244, 5863, 0]);
  click(p, 39528, 1, end);
  assert.match(boxText(p.boxes.at(-1)), /^To repair the bridge/);
  p.inventory.adds(960, 2);
  p.inventory.adds(1539, 5);
  p.inventory.adds(8794, 1);
  p.inventory.adds(2347, 1);
  click(p, 39528, 1, end);
  ticks(2);
  assert.ok(p.spam.includes('You repair the broken bridge.'));
  assert.equal(varbit(p, 'hallowed_construction_state'), 2);
  const route = { player: p, objectId: 39528, object: end };
  hooks.route(route);
  assert.deepEqual(run.area.templateOf(new Location(route.destination.x, route.destination.y, route.destination.z)), [2244, 5864, 0]);
  const before = p.forced.length;
  click(p, 39528, 1, end);
  ticks(1);
  assert.deepEqual(moves(p, run, before), [[2244, 5864, 2244, 5858]]);
  ticks(4);
  assert.ok(p.spam.includes('You rapidly make your way across the bridge.'));
  assert.equal(varbit(p, 'hallowed_construction_xp_earned'), 1);
  run.states.hallowed_construction_state = 1;
  run.expired = true;
  click(p, 39528, 1, end);
  assert.equal(p.messages.at(-1), 'The magic of the Hallowed Sepulchre prevents you from building this bridge.');
  run.finish();
});

test('the portal reproduces the recorded F3 pass: x 2386, 5839 -> 5843, once powered', () => {
  const p = fakePlayer();
  const run = startRun(p);
  onFloor(run, p, 3, 1, [2386, 5839, 2]);
  run.states.hallowed_magic_state = 2;
  const before = p.forced.length;
  click(p, 39533, 1, locOf(run, 39533, [2384, 5841, 2]));
  assert.equal(p.anims.at(-1), Common.seq('floatUp'));
  ticks(1);
  assert.deepEqual(moves(p, run, before), [[2386, 5839, 2386, 5843]]);
  assert.ok(p.spam.includes('You pass through the portal and end up on the other side.'));
  run.finish();
});

// The Saradomin Brazier and its Holy barrier (local 1000598, rev 227; XP recorded / 16).
test("either half of the Saradomin Brazier takes the offering, as recorded: the varbits, the line, the sacrifice", () => {
  const p = fakePlayer();
  const run = startRun(p);
  onFloor(run, p, 2, 0, [2519, 5958, 2]);
  const mirror = locOf(run, 39526, [2520, 5958, 2]);
  click(p, 39526, 1, mirror);
  assert.equal(boxText(p.boxes.at(-1)), 'You need to bring a suitable offering to use this brazier.');
  p.inventory.adds(3325, 2);
  click(p, 39526, 1, mirror);
  assert.equal(p.inventory.getAmount(3325), 0);
  assert.equal(varbit(p, 'hallowed_prayer_ashes_offered'), 1);
  assert.equal(varbit(p, 'hallowed_prayer_state'), 2);
  assert.ok(p.spam.includes('You see the flame change as your offerings are accepted.'));
  assert.equal(p.anims.at(-1), Common.seq('sacrifice'));
  assert.equal(p.xp.PRAYER ?? p.xp.Prayer, 200);
  run.finish();
});

test('the brazier takes 1 dust with the Hallowed symbol worn (Wiki), 2 with it only in the pack', () => {
  for (const [worn, left] of [[false, 1], [true, 2]]) {
    const p = fakePlayer({ amulet: worn ? Common.data.items.symbol : null });
    if (!worn) p.inventory.adds(Common.data.items.symbol, 1);
    const run = startRun(p);
    onFloor(run, p, 2, 0, [2519, 5958, 2]);
    p.inventory.adds(3325, 3);
    click(p, 39526, 1, locOf(run, 39526, [2520, 5958, 2]));
    assert.equal(varbit(p, 'hallowed_prayer_state'), 2);
    assert.equal(p.inventory.getAmount(3325), left, worn ? 'worn: 1 dust' : 'carried: 2 dust');
    run.finish();
  }
});

test('the Holy barrier reproduces the recorded F2 passes: 2519 -> 2521 and back at y 5960, XP for the first two only', () => {
  const p = fakePlayer();
  const run = startRun(p);
  onFloor(run, p, 2, 0, [2519, 5960, 2]);
  const barrier = locOf(run, 39534, [2520, 5960, 2]);
  assert.equal(click(p, 39534, 1, barrier), false, 'no Pass-through before the brazier is lit');
  run.states.hallowed_prayer_state = 2;
  const route = { player: p, objectId: 39534, object: barrier };
  hooks.route(route);
  assert.deepEqual(run.area.templateOf(new Location(route.destination.x, route.destination.y, route.destination.z)), [2519, 5960, 2]);
  const agility = () => p.xp.AGILITY ?? p.xp.Agility ?? 0;
  click(p, 39534, 1, barrier);
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2519, 5960, 2], 'nothing on the tick the click is handled');
  ticks(1);
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2521, 5960, 2]);
  assert.deepEqual(p.movementTypes, [1], 'a two-tile walk');
  assert.equal(p.varbits.get(12393), 1);
  assert.equal(agility(), 50);
  assert.equal(varbit(p, 'hallowed_prayer_xp_earned'), 1);
  ticks(2);
  assert.equal(p.varbits.get(12393), 0);
  click(p, 39534, 1, barrier);
  ticks(1);
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2519, 5960, 2]);
  assert.equal(agility(), 100);
  assert.equal(varbit(p, 'hallowed_prayer_xp_earned'), 2);
  ticks(2);
  click(p, 39534, 1, barrier);
  ticks(3);
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2521, 5960, 2]);
  assert.equal(agility(), 100, 'no XP after the first crossing and the return');
  run.finish();
});

test('the F3 Holy barrier gives 75 Agility XP (2413 -> 2415 at y 5828), and the next floor clears its varbits', () => {
  const p = fakePlayer();
  const run = startRun(p);
  onFloor(run, p, 3, 0, [2413, 5828, 2]);
  run.states.hallowed_prayer_state = 2;
  Common.varbit(p, 'hallowed_prayer_ashes_offered', 1);
  click(p, 39534, 1, locOf(run, 39534, [2414, 5828, 2]));
  ticks(1);
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2415, 5828, 2]);
  assert.equal(p.xp.AGILITY ?? p.xp.Agility, 75);
  assert.equal(varbit(p, 'hallowed_prayer_xp_earned'), 1);
  ticks(2);
  run.floorSpent = 80;
  run.pause();
  run.completeFloor();
  ticks(6);
  assert.equal(run.floorNumber, 4);
  assert.equal(varbit(p, 'hallowed_prayer_xp_earned'), 0);
  assert.equal(varbit(p, 'hallowed_prayer_ashes_offered'), 0);
  run.finish();
});

test('a worn Hallowed symbol makes the Holy barrier 4 ticks instead of 5 (Wiki): the busy hold is a tick shorter', () => {
  for (const [amulet, busy] of [[null, 2], [Common.data.items.symbol, 1]]) {
    const p = fakePlayer({ amulet });
    const run = startRun(p);
    onFloor(run, p, 2, 0, [2519, 5960, 2]);
    run.states.hallowed_prayer_state = 2;
    const barrier = locOf(run, 39534, [2520, 5960, 2]);
    click(p, 39534, 1, barrier);
    ticks(1);
    assert.deepEqual(run.area.templateOf(p.getLocation()), [2521, 5960, 2], 'the pass starts on the recorded tick');
    ticks(busy - 1);
    assert.equal(p.varbits.get(12393), 1, `busy until tick ${busy}`);
    ticks(1);
    assert.equal(p.varbits.get(12393), 0);
    click(p, 39534, 1, barrier);
    ticks(1);
    assert.deepEqual(run.area.templateOf(p.getLocation()), [2519, 5960, 2], 'the next pass is taken as soon as busy clears');
    run.finish();
  }
});

test('the Holy barrier is given up if the player walks off its start tile before the pass', () => {
  const p = fakePlayer();
  const run = startRun(p);
  onFloor(run, p, 2, 0, [2519, 5960, 2]);
  run.states.hallowed_prayer_state = 2;
  click(p, 39534, 1, locOf(run, 39534, [2520, 5960, 2]));
  p.moveTo(run.area.at([2517, 5962, 2]));
  ticks(1);
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2517, 5962, 2]);
  assert.equal(p.xp.AGILITY ?? p.xp.Agility ?? 0, 0);
  assert.equal(varbit(p, 'hallowed_prayer_xp_earned'), 0);
  // The given-up pass holds nothing back: back on the start tile, the next click crosses.
  p.moveTo(run.area.at([2519, 5960, 2]));
  click(p, 39534, 1, locOf(run, 39534, [2520, 5960, 2]));
  ticks(3);
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2521, 5960, 2]);
  assert.equal(p.xp.AGILITY ?? p.xp.Agility, 50);
  run.finish();
});

test("every drop lands by its face, the rule the unrecorded F4 north drop's landing comes from", () => {
  const { getTemplateRegion } = require('../dist/game/collision/TemplateRegionData');
  const byFace = { 0: [1, -3], 1: [-3, 1], 2: [1, 3], 3: [3, 1] };
  for (const [key, to] of Object.entries(Common.data.drops)) {
    if (key.startsWith('_')) continue;
    const [x, y, z] = key.split(',').map(Number);
    const region = getTemplateRegion(((x >> 6) << 8) | (y >> 6));
    const loc = region.chunks.flat().find((l) => l && l.localX === (x & 63) && l.localY === (y & 63) && l.plane === z && Common.data.dropIds.includes(l.id));
    assert.ok(loc, `a drop at ${key}`);
    assert.deepEqual(to, [x + byFace[loc.face][0], y + byFace[loc.face][1], z - 1], `drop ${loc.id} at ${key}`);
  }
});

test('a second click on the floor stairs, or an Exit meanwhile, credits nothing more', () => {
  const p = fakePlayer();
  const run = startRun(p, 0);
  run.pause();
  const stairs = locOf(run, 39622, [2274, 5983, 1]);
  click(p, 39622, 1, stairs);
  click(p, 39622, 1, stairs);
  click(p, 38451, 3, locOf(run, 38451, [2277, 5982, 1]));
  ticks(10);
  assert.equal(p.messages.filter((m) => m.startsWith('You have completed Floor')).length, 1);
  assert.equal(run.floorNumber, 2);
  assert.equal(run.ended, false);
  run.finish();
});

test('leaving clears the fade and the minimap, even in the middle of one', () => {
  const p = fakePlayer();
  const run = startRun(p);
  click(p, 39622, 1, locOf(run, 39622, [2274, 5983, 1]));
  run.pause();
  run.finish();
  assert.equal(varbit(p, 'minimap_state'), 0);
  assert.ok(p.subs.includes(-((161 << 16) | 1)), 'the fade closed');
});

test('teleporting away before floor 1 ends the run instead of pulling the player in', () => {
  const p = fakePlayer();
  live.add(p);
  p.setAttribute(Common.data.attributes.tutorial, true);
  p.setAttribute(Common.data.attributes.entryCheck, true);
  click(p, Common.data.lobby.stairs, 1);
  p.moveTo(new Location(3222, 3218, 0));
  ticks(8);
  assert.equal(Run.runOf(p), null);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3222, 3218]);
});

test("from floor 3's layout A start the pillars are used from the recorded end (2413), the one that can be walked to", () => {
  const p = fakePlayer();
  const run = startRun(p);
  onFloor(run, p, 3, 0, [2404, 5856, 2]);
  const event = { player: p, object: locOf(run, 39524, [2408, 5869, 2]), objectId: 39524, destination: null };
  hooks.route(event);
  const dest = run.area.templateOf(new Location(event.destination.x, event.destination.y, event.destination.z));
  // Recorded (1862 T19434): the walk ends in line with the clicked pillar, beside the swing tile (2413,5868).
  assert.deepEqual(dest, [2413, 5869, 2]);
  run.finish();
});

test('floor 5: the barriers by the Grand Hallowed Coffin let the player through until the timer runs out', () => {
  const { RegionManager } = PluginManager.getCoreApi();
  const p = fakePlayer();
  const run = startRun(p);
  const spec = Common.data.floors[4];
  run.move(spec, spec.variants[0]);
  run.setBarriers(false);
  const from = run.area.at([2272, 5857, 0]);
  const through = () => RegionManager.canMove(from.getX(), from.getY(), from.getX(), from.getY() - 1, 0, 1, 1, run.area);
  assert.equal(through(), true, 'inactive: walk on to the coffin');
  run.expire();
  assert.equal(through(), false, 'active once the barrier activates');
  run.finish();
});


// ------------------------------------------------------------------ part 2: the traps

const Traps = require('../plugins/minigames/hallowedsepulchre/Traps.HallowedSepulchre');

/** A run on `floor` (layout `variant`) with its traps built, the player at template `tile`. */
function trapFloor(floor, variant, tile, ring = null) {
  const p = fakePlayer({ ring });
  const run = startRun(p);
  onFloor(run, p, floor, variant, tile);
  run.lastLanding = Common.data.floors[floor - 1].variants[variant].start;
  Traps.build(run);
  run.traps.prev = tile;
  Traps.tick(run);
  return { p, run };
}

/** Runs the traps until their clock reads `tick` (0 is the floor's start). */
function trapsTo(run, tick) {
  while (run.traps.tick < tick) Traps.tick(run);
}

test('fire: every active floor 1 statue pairs with the blast tile in front of it (recorded corridor 2281-2283)', () => {
  const { run } = trapFloor(1, 0, [2253, 6018, 2]);
  assert.ok(run.traps.fires.length >= 30, `${run.traps.fires.length} fire traps`);
  const fire = run.traps.fires.find((f) => f.at.join() === '2279,5992,2');
  assert.ok(fire, 'the north corridor statue');
  assert.deepEqual(fire.tiles, [[2281, 5992, 2], [2282, 5992, 2], [2283, 5992, 2]]);
  run.finish();
});

test('fire: standing in a blast on its first tick is a hit; then the death, the fade and the recorded checkpoint', () => {
  const { p, run } = trapFloor(1, 0, [2282, 5992, 2]);
  // Floors 1-2: ready at 1 mod 8, the blast starts 3 ticks later.
  trapsTo(run, 3);
  assert.equal(p.hits.length, 0);
  Traps.tick(run);
  assert.equal(p.hits.length, 1, 'hit on the blast start tick');
  assert.ok(p.hits[0] >= 1 && p.hits[0] <= 3, 'tier 1 damage');
  // Standing still: each step a tick sooner than a hit stepped into (all four recordings).
  ticks(1);
  assert.equal(p.anims.at(-1), Common.seq('human_death'), '+1: the death');
  ticks(1);
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2282, 5992, 2]);
  ticks(1);
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2282, 6000, 2], '+3: the recorded respawn (1862 T19074, hit T19070)');
  assert.equal(p.graphics.at(-1), -1, 'the spotanim cleared with the move');
  ticks(2);
  assert.ok(!p.subs.slice(-3).includes(668), 'no HUD yet at +5');
  ticks(1);
  assert.equal(p.subs.at(-1), 668, '+6: the HUD back');
  run.finish();
});

test('the Hallowed ring negates damage and skips normal recovery at the checkpoint', () => {
  for (const ring of [Common.core.ItemIdentifiers.HALLOWED_RING, Common.core.ItemIdentifiers.HALLOWED_RING_2]) {
    const { p, run } = trapFloor(1, 0, [2282, 5992, 2], ring);
    try {
      trapsTo(run, 3);
      Traps.tick(run);
      assert.equal(p.decrements.length, 0, `no damage with ring ${ring}`);
      assert.equal(p.hits.length, 0, `no hitsplat with ring ${ring}`);
      assert.deepEqual(run.area.templateOf(p.getLocation()), [2282, 6000, 2], 'returns to the modeled checkpoint');
      assert.equal(run.traps.recovering, false, 'the ordinary recovery hold is skipped');
      assert.equal(p.blocked, false, 'movement is available without a separate stun');
      assert.ok(!p.anims.includes(Common.seq('human_death')), 'the normal death animation is skipped');
    } finally {
      run.finish();
    }
  }
});

test('crossbows: the recorded lane (2264,6002) shoots from 2260 to 2246 three tiles a tick', () => {
  const { p, run } = trapFloor(1, 0, [2253, 6018, 2]);
  const statue = run.traps.crossbows.find((c) => c.lanes.some((l) => l.tile.join() === '2264,6002,2'));
  assert.ok(statue);
  const random = Math.random;
  Math.random = () => 0.5;
  trapsTo(run, statue.ready);
  Math.random = random;
  statue.fired = [statue.lanes.find((l) => l.tile.join() === '2264,6002,2')];
  const before = hooks.spawned.length;
  trapsTo(run, statue.ready + 2);
  const bolt = hooks.spawned.slice(before).find((n) => n.id === 9672 && run.area.templateOf(n.getLocation())[1] === 6002);
  assert.ok(bolt, 'a bolt on the lane');
  const path = () => bolt.glides.map(([, to]) => run.area.templateOf(to)[0]);
  assert.deepEqual(path(), [2260]);
  trapsTo(run, statue.ready + 7);
  assert.deepEqual(path(), [2260, 2257, 2254, 2251, 2248, 2246], 'recorded 1862 T19065-T19070');
  trapsTo(run, statue.ready + 8);
  assert.equal(bolt.registered, false, 'deleted the tick after its end');
  run.finish();
});

test("swords: the owl's sword goes out from 5997 to 6007 and back to 5995, the statue thrown meanwhile", () => {
  const { run } = trapFloor(1, 0, [2253, 6018, 2]);
  const owl = run.traps.swords.find((s) => s.at.join() === '2237,5992,2');
  assert.ok(owl);
  const before = hooks.spawned.length;
  trapsTo(run, owl.ready + 2);
  const sword = hooks.spawned.slice(before).find((n) => n.id === 9669 && run.area.templateOf(n.getLocation())[0] === 2237);
  assert.ok(sword, "the owl's sword");
  trapsTo(run, owl.ready + 2 + owl.path.length + 1);
  const ys = sword.glides.map(([, to]) => run.area.templateOf(to)[1]);
  assert.equal(ys[0], 5997, 'recorded add tile (1862 T19029)');
  assert.equal(Math.max(...ys), 6007, 'the far point');
  assert.equal(ys.at(-1), 5995, 'back at the block in front');
  assert.equal(sword.registered, false, 'deleted 2 ticks after it is back');
  run.finish();
});

test('lightning: the recorded floor 4 patch in front of (2496,5837) and a 2-tick stun, no damage', () => {
  const { p, run } = trapFloor(4, 0, [2502, 5838, 2]);
  const statue = run.traps.lightning.find((l) => l.at.join() === '2496,5837,2');
  assert.ok(statue);
  const tiles = statue.tiles.map((t) => t.join()).sort();
  assert.deepEqual(tiles, ['2501,5837,2', '2501,5839,2', '2502,5838,2', '2503,5837,2', '2503,5839,2']);
  trapsTo(run, statue.start + 2);
  assert.ok(p.spam.includes('You are stunned!'));
  assert.equal(p.hits.length, 0);
  assert.equal(p.blocked, true);
  run.finish();
});

test('a ring recovery does not clear an independently active lightning stun', () => {
  const { p, run } = trapFloor(4, 0, [2502, 5838, 2], Common.core.ItemIdentifiers.HALLOWED_RING);
  try {
    const statue = run.traps.lightning.find((l) => l.at.join() === '2496,5837,2');
    assert.ok(statue, 'the cache-backed lightning producer exists');
    trapsTo(run, statue.start + 2);
    assert.equal(run.traps.stunned, true, 'the actual lightning producer stuns');
    assert.equal(p.blocked, true);
    const stunAnimation = p.anims.at(-1);
    // Model a coincident environmental hit at the shared pending-hit consumer.
    run.traps.pendingHit = [1, [2502, 5838, 2]];
    Traps.tick(run);
    assert.equal(run.traps.recovering, false, 'ring recovery completes');
    assert.equal(run.traps.stunned, true, 'the independent stun remains active');
    assert.equal(p.blocked, true, 'the independent stun still blocks movement');
    assert.equal(p.anims.at(-1), stunAnimation, 'the stun animation is not reset');
    for (let i = 0; i < Common.data.traps.lightning.stunTicks + 1; i++) TaskManager.process();
    assert.equal(run.traps.stunned, false, 'the real scheduled stun release runs');
    assert.equal(p.blocked, false, 'movement releases after the independent stun');
  } finally {
    run.finish();
  }
});

test('pads: a forward pad pushes the player on the way they were going, a backward one back', () => {
  const { p, run } = trapFloor(2, 0, [2532, 5984, 2]);
  const pad = run.traps.pads.find((x) => x.forward);
  assert.ok(pad);
  run.traps.lastMove = [0, 0];
  const random = Math.random;
  Math.random = () => 0.99;
  for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    run.traps.prev = [pad.tile[0] - dx, pad.tile[1] - dy, pad.tile[2]];
    p.moveTo(run.area.at(pad.tile));
    run.traps.pendingPad = null;
    pad.last = run.traps.tick + 1;
    Traps.tick(run);
    Traps.tick(run);
    const here = run.area.templateOf(p.getLocation());
    if (here.join() !== pad.tile.join()) {
      assert.ok(Math.sign(here[0] - pad.tile[0]) === dx && Math.sign(here[1] - pad.tile[1]) === dy, `pushed along ${dx},${dy}`);
      Math.random = random;
      run.finish();
      return;
    }
  }
  Math.random = random;
  assert.fail('no direction let the pad push');
});

// Wiki (Strange Tile): "temporarily immune to attacks for a few seconds after being teleported" (5 ticks assumed).
test('pads: after a push the player is immune to trap hits for 5 ticks', () => {
  const { p, run } = trapFloor(2, 0, [2532, 5984, 2]);
  const pad = run.traps.pads.find((x) => x.forward);
  run.traps.lastMove = [0, 0];
  const random = Math.random;
  Math.random = () => 0.99;
  try {
    let pushed = false;
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      run.traps.prev = [pad.tile[0] - dx, pad.tile[1] - dy, pad.tile[2]];
      p.moveTo(run.area.at(pad.tile));
      run.traps.pendingPad = null;
      pad.last = run.traps.tick + 1;
      Traps.tick(run);
      Traps.tick(run);
      if (run.area.templateOf(p.getLocation()).join() !== pad.tile.join()) { pushed = true; break; }
    }
    assert.ok(pushed, 'a pad pushed the player');
    const here = run.area.templateOf(p.getLocation());
    const hitsBefore = p.hits.length;
    for (let tick = 1; tick <= 5; tick++) {
      run.traps.pendingHit = [1, here];
      Traps.tick(run);
      assert.equal(p.hits.length, hitsBefore, `no hit on immune tick ${tick}`);
      assert.equal(run.traps.pendingHit, null, 'the hit on its way is dropped');
    }
    run.traps.pendingHit = [1, here];
    Traps.tick(run);
    assert.ok(p.hits.length > hitsBefore, 'hits land again once it ends');
  } finally {
    Math.random = random;
    run.finish();
  }
});

test('a hit picks the nearest recorded zone, and floor 3 layout B uses the west landing', () => {
  const { run } = trapFloor(3, 1, [2396, 5856, 2]);
  assert.deepEqual(Traps.checkpoint(run, [2400, 5840, 1]), [2398, 5828, 1]);
  run.variant = Common.data.floors[2].variants[0];
  assert.deepEqual(Traps.checkpoint(run, [2400, 5840, 1]), [2402, 5828, 1]);
  assert.deepEqual(Traps.checkpoint(run, [2360, 5900, 2]), run.lastLanding, 'no zone near: the last landing');
  run.finish();
});

test('fire: stepping into a burning blast hits the tick after; a jump onto it does not count as stepping in', () => {
  const { p, run } = trapFloor(1, 0, [2282, 5991, 2]);
  trapsTo(run, 3);
  p.moveTo(run.area.at([2282, 5992, 2]));
  Traps.tick(run);
  assert.equal(p.hits.length, 0, 'not on the tick of the step');
  Traps.tick(run);
  assert.equal(p.hits.length, 1, 'the tick after');
  ticks(1);
  assert.notEqual(p.anims.at(-1), Common.seq('human_death'), 'stepped in: no death at +1');
  ticks(1);
  assert.equal(p.anims.at(-1), Common.seq('human_death'), '+2: the death');
  run.finish();

  const second = trapFloor(1, 0, [2282, 5985, 1]);
  trapsTo(second.run, 3);
  second.p.moveTo(second.run.area.at([2282, 5992, 2]));
  Traps.tick(second.run);
  Traps.tick(second.run);
  assert.equal(second.p.hits.length, 0, 'a plane change is a teleport, not a step through the corridor');
  second.run.finish();
});

test("a trap's hold never carries to the next floor", () => {
  const { p, run } = trapFloor(1, 0, [2282, 5992, 2]);
  trapsTo(run, 4);
  assert.equal(p.blocked, true, 'held while the hit plays out');
  const spec = Common.data.floors[1];
  run.move(spec, spec.variants[0]);
  assert.equal(p.blocked, false);
  assert.equal(run.traps, null, "the old floor's traps are gone");
  run.finish();
});

// ------------------------------------------------------------------ part 3: rsprox 101743 and 104062

const HUD_UID = (161 << 16) | 8;
const hudClosed = (p, from) => p.subs.slice(from).includes(-HUD_UID);

test('a floor starts on its centre a tick before the start tile, facing the layout\'s way (101743, 104062)', () => {
  const p = fakePlayer();
  const run = startRun(p, 0);
  assert.equal(p.faces.at(-1), 'south', 'floor 1 (2253,6018) faces south');
  run.pause();
  Math.random = () => 2.5 / Common.data.floors[1].variants.length;
  run.completeFloor();
  ticks(2);
  Math.random = random;
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2528, 5984, 2], '+2: the centre');
  ticks(1);
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2528, 5980, 2], '+3: the south layout\'s start');
  assert.equal(p.faces.at(-1), 'south');
  ticks(1);
  assert.equal(varbit(p, 'hallowed_prayer_state'), 1);
  assert.equal(varbit(p, 'hallowed_ranged_state'), 0);
  run.finish();
});

test('floor 4\'s north layout: centre (2528,5856), start (2528,5860) facing north, magic and prayer (101743, 104062)', () => {
  const p = fakePlayer();
  const run = startRun(p, 0);
  Math.random = () => 1.5 / Common.data.floors[3].variants.length;
  run.descend(4);
  ticks(2);
  Math.random = random;
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2528, 5856, 2]);
  ticks(1);
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2528, 5860, 2]);
  assert.equal(p.faces.at(-1), 'north');
  ticks(1);
  assert.equal(varbit(p, 'hallowed_magic_state'), 1);
  assert.equal(varbit(p, 'hallowed_prayer_state'), 1);
  assert.equal(varbit(p, 'hallowed_construction_state'), 0);
  run.finish();
});

test('the middle stairs: fade at A+3, the landing facing on at A+5, the fade in at A+7 and the HUD at A+9 (101743, 104062)', () => {
  const p = fakePlayer();
  const run = startRun(p, 0);
  onFloor(run, p, 1, 0, [2259, 5982, 2]);
  const subs = p.subs.length;
  click(p, 38464, 1, locOf(run, 38464, [2259, 5983, 2]));
  ticks(1);
  assert.equal(hudClosed(p, subs), false, 'A+2: nothing yet');
  ticks(1);
  assert.equal(hudClosed(p, subs), true, 'A+3: the HUD closes and the fade');
  ticks(1);
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2259, 5982, 2]);
  ticks(1);
  assert.deepEqual(run.area.templateOf(p.getLocation()), [2261, 5984, 1], 'A+5: landed');
  assert.equal(p.faces.at(-1), 'east');
  ticks(4);
  assert.equal(p.subs.at(-1), 668, 'A+9: the HUD');
  run.finish();
});

test('floor 2\'s south and north stairs land as recorded, facing north and west (101743, 104062)', () => {
  for (const [variant, id, loc, from, to, face] of [
    [2, 38468, [2511, 5966, 2], [2511, 5965, 2], [2511, 5969, 1], 'north'],
    [3, 38466, [2549, 6008, 2], [2548, 6008, 2], [2548, 6008, 1], 'west'],
  ]) {
    const p = fakePlayer();
    const run = startRun(p, 0);
    onFloor(run, p, 2, variant, from);
    assert.equal(click(p, id, 1, locOf(run, id, loc)), true, `${id} is handled`);
    ticks(4);
    assert.deepEqual(run.area.templateOf(p.getLocation()), to, `${id} lands`);
    assert.equal(p.faces.at(-1), face);
    run.finish();
  }
});

test('floor 2\'s stepping stones: one click crosses the row, a two-tile hop a tick from A+2 (104062)', () => {
  const p = fakePlayer();
  const run = startRun(p, 0);
  onFloor(run, p, 2, 3, [2519, 5998, 2]);
  const stone = locOf(run, 38470, [2518, 6001, 2]);
  const route = { player: p, objectId: 38470, object: stone };
  hooks.route(route);
  assert.deepEqual(run.area.templateOf(new Location(route.destination.x, route.destination.y, route.destination.z)), [2518, 5999, 2]);
  p.moveTo(run.area.at([2518, 5999, 2]));
  const before = p.forced.length;
  click(p, 38470, 1, stone);
  assert.equal(p.forced.length, before, 'A+1: facing the stones');
  ticks(1);
  assert.equal(p.anims.at(-1), Common.seq('jumpStones'), 'A+2: the first hop');
  ticks(4);
  assert.deepEqual(moves(p, run, before), [
    [2518, 5999, 2518, 6001], [2518, 6001, 2518, 6003], [2518, 6003, 2518, 6005],
    [2518, 6005, 2518, 6007], [2518, 6007, 2518, 6009],
  ]);
  ticks(1);
  assert.equal(p.xp.AGILITY ?? p.xp.Agility, 10, '10 for the row (Wiki, Platform)');
  run.finish();
});

test('the floor 4 gate: the squeeze at A+2 and its end at A+4; floor 5 stones from A+2 (1862, 3299)', () => {
  const p = fakePlayer();
  const run = startRun(p, 0);
  onFloor(run, p, 4, 0, [2528, 5844, 1]);
  const before = p.forced.length;
  click(p, 38460, 1, locOf(run, 38460, [2528, 5845, 1]));
  assert.equal(p.forced.length, before, 'A+1: facing the gate');
  ticks(1);
  assert.ok(p.spam.includes('You squeeze through the gate.'));
  assert.deepEqual(moves(p, run, before), [[2528, 5844, 2528, 5846]]);
  ticks(2);
  assert.equal(p.anims.at(-1), -1, 'A+4: the squeeze ends');
  run.finish();

  const q = fakePlayer();
  const five = startRun(q, 0);
  onFloor(five, q, 5, 0, [2272, 5865, 0]);
  const was = q.forced.length;
  click(q, 38477, 1, locOf(five, 38477, [2272, 5863, 0]));
  assert.equal(q.forced.length, was, 'A+1: facing the stones');
  ticks(3);
  assert.deepEqual(moves(q, five, was), [[2272, 5865, 2272, 5863], [2272, 5863, 2272, 5862], [2272, 5862, 2272, 5860]]);
  five.finish();
});

test('floor 5\'s portal crosses three tiles either side, and a pass ends its animation at A+4 (101743)', () => {
  const p = fakePlayer();
  const run = startRun(p, 0);
  onFloor(run, p, 5, 0, [2261, 5835, 1]);
  run.states.hallowed_magic_state = 2;
  const before = p.forced.length;
  click(p, 39533, 1, locOf(run, 39533, [2258, 5833, 1]));
  ticks(1);
  assert.deepEqual(moves(p, run, before), [[2261, 5835, 2255, 5835]]);
  ticks(2);
  assert.equal(p.anims.at(-1), -1);
  run.states.hallowed_magic_state = 1;
  run.expired = true;
  click(p, 39533, 1, locOf(run, 39533, [2258, 5833, 1]));
  assert.equal(p.messages.at(-1), 'The magic of the Hallowed Sepulchre prevents you from using this portal.');
  run.finish();
});

test('the hits recorded in 101743 and 104062 respawn where they did', () => {
  for (const [floor, variant, tile, to] of [
    [2, 2, [2517, 5971, 1], [2511, 5969, 1]],
    [2, 3, [2528, 6003, 1], [2528, 6011, 1]],
    [3, 1, [2371, 5874, 2], [2373, 5884, 2]],
    [4, 1, [2505, 5876, 2], [2506, 5865, 2]],
    [4, 1, [2531, 5878, 2], [2539, 5878, 2]],
    [4, 1, [2546, 5869, 2], [2511, 5873, 2]],
    [4, 1, [2552, 5846, 1], [2550, 5862, 1]],
    [5, 0, [2245, 5864, 2], [2247, 5880, 2]],
  ]) {
    const { run } = trapFloor(floor, variant, Common.data.floors[floor - 1].variants[variant].start);
    assert.deepEqual(Traps.checkpoint(run, tile), to, `floor ${floor} ${tile}`);
    run.finish();
  }
});

test("floor 4's north corridor: its fires burn on a 40-tick cycle, and each spot is safe through every third burn (rsprox 227/910631)", () => {
  const { run } = trapFloor(4, 1, Common.data.floors[3].variants[1].start);
  const burns = (x) => {
    const fire = run.traps.fires.find((f) => f.tiles.some((tile) => tile.join() === `${x},5877,2`));
    return Array.from({ length: 80 }, (_, t) => t).filter((t) => fire.readies.some((ready) => t >= ready && (t - ready) % fire.period === 3));
  };
  assert.deepEqual(burns(2530), [12, 28, 36, 52, 68, 76]);
  assert.deepEqual(burns(2529), [4, 20, 36, 44, 60, 76]);
  assert.deepEqual(burns(2536), [28, 36, 68, 76]);
  assert.deepEqual(burns(2537), [20, 36, 60, 76]);
  run.finish();
});

test('statues are sent every tick: a fire statue idles between attacks, a crossbow readies only its fired lanes (104062)', () => {
  const { p, run } = trapFloor(3, 0, [2413, 5833, 2]);
  const fire = run.traps.fires.find((f) => f.at.join() === '2413,5835,2');
  assert.ok(fire);
  const count = () => (p.locAnims ?? []).filter(([, , object]) => object === fire.statue).length;
  const sent = count();
  trapsTo(run, run.traps.tick + 16);
  assert.equal(count() - sent, 16, 'one a tick for a whole cycle');
  run.finish();

  const one = trapFloor(1, 0, [2262, 6002, 2]);
  const statue = one.run.traps.crossbows.find((c) => c.lanes.some((l) => l.tile.join() === '2264,6002,2'));
  trapsTo(one.run, statue.ready + statue.period - 1);
  const from = one.p.locAnims.length;
  Traps.tick(one.run);
  const ready = Common.core.CacheDefinitions.getSeqId('hallowed_statue_projectile_ready');
  const lanes = new Set(statue.lanes.map((l) => l.object));
  const sentNow = one.p.locAnims.slice(from).filter(([, , object]) => lanes.has(object));
  assert.equal(sentNow.length, statue.lanes.length, 'every lane is sent');
  assert.equal(sentNow.filter(([, anim]) => anim === ready).length, statue.fired.length, 'only the fired lanes ready');
  one.run.finish();
});

test('native environmental recovery is faster with the equipped Hallowed ring', async (t) => {
  const path = require('node:path');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { SkillManager } = require('../dist/game/content/skill/SkillManager');
  const core = PluginManager.getCoreApi();
  const oldBots = process.env.DISABLE_PLAYER_BOTS, oldSubmit = core.TaskManager.submit, oldError = console.error;
  const tasks = new Set(), actors = [], ownedRuns = [], ownedAreas = [], ownedNpcs = new Set(), errors = [];
  let started = false;
  process.env.DISABLE_PLAYER_BOTS = '1';
  function observeOwned() {
    for (const run of ownedRuns) if (run.area) {
      for (const npc of run.area.spawned) ownedNpcs.add(npc);
      for (const npc of run.area.getNpcs()) ownedNpcs.add(npc);
    }
  }
  function closeRun(run) {
    if (!run || run.ended) return;
    const area = run.area, player = run.player;
    observeOwned();
    if (area && player.getArea() === area) {
      run.moving = true;
      try {
        if (area.hasMember(player)) area.leave(player, false);
        player.moveTo(Common.toLocation(Common.data.lobby.exitTile));
      } finally { run.moving = false; }
    }
    run.finish();
  }
  t.after(() => {
    try {
      for (const player of actors) {
        const run = Run.runOf(player);
        if (run && !ownedRuns.includes(run)) ownedRuns.push(run);
        if (run?.area && !ownedAreas.includes(run.area)) ownedAreas.push(run.area);
      }
      observeOwned();
      for (const run of ownedRuns) closeRun(run);
      for (const player of actors) if (player.isRegistered()) core.World.getPlayers().removes(player);
      if (started) PluginManager.emitServerShutdown({});
      for (const task of tasks) if (task.isRunning()) task.stop();
      core.World.process();
      assert.ok(ownedRuns.every((run) => run.ended), 'fixture runs ended');
      assert.ok(ownedAreas.every((area) => area.isDestroyed()), 'fixture floor instances destroyed');
      assert.ok([...ownedNpcs].every((npc) => !npc.isRegistered() && !core.World.getAddNPCQueue().includes(npc)), 'fixture trap NPCs removed');
      assert.ok([...tasks].every((task) => !task.isRunning()), 'fixture tasks stopped');
      assert.deepEqual(errors, [], 'native execution and teardown have no hidden errors');
    } finally {
      core.TaskManager.submit = oldSubmit; console.error = oldError;
      if (oldBots === undefined) delete process.env.DISABLE_PLAYER_BOTS; else process.env.DISABLE_PLAYER_BOTS = oldBots;
    }
  });
  core.TaskManager.submit = function (...args) { if (args[0]) tasks.add(args[0]); return oldSubmit.apply(this, args); };
  console.error = (...args) => { errors.push(args.map(String).join(' ')); return oldError.apply(console, args); };
  const earlierFakeApi = Common.api;
  PluginManager.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  assert.notEqual(Common.api, earlierFakeApi, 'real Hallowed plugin registration replaced the legacy fake API');
  PluginManager.emitServerStartup({}); started = true;
  const { World, Item, ItemIdentifiers: I, Equipment, Skill } = core;
  const channel = () => ({ kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
  function tick() { World.process(); observeOwned(); }
  function actor(name, mode) {
    assert.match(name, /^[a-z0-9]{1,12}$/, 'fixture actor has a legal username');
    const player = new Player(new PlayerSession(channel())); actors.push(player);
    player.setUsername(name); player.setLongUsername(core.Misc.stringToLongBigInt(name));
    player.setAttribute('bot-skip-persistence', true);
    player.setLocation(Common.toLocation(Common.data.lobby.exitTile));
    assert.equal(World.getPlayers().add(player), true, 'real player joins World'); player.needsPlacement = false;
    const agility = Common.data.floors[0].agility, skills = player.getSkillManager();
    skills.setExperience(Skill.AGILITY, SkillManager.getExperienceForLevel(agility));
    skills.setMaxLevel(Skill.AGILITY, agility); skills.setCurrentLevel(Skill.AGILITY, agility, true);
    assert.equal(skills.getCurrentLevel(Skill.AGILITY), agility, 'actor meets the actual floor requirement');
    if (mode === 'equipped') player.getEquipment().setItem(Equipment.RING_SLOT, new Item(I.HALLOWED_RING, 1));
    if (mode === 'inventory') player.getInventory().add(new Item(I.HALLOWED_RING, 1), true);
    if (mode === 'equipped') {
      assert.equal(player.getEquipment().getItems()[Equipment.RING_SLOT].getId(), I.HALLOWED_RING);
      const definition = core.CacheDefinitions.getItem(I.HALLOWED_RING);
      assert.equal(definition.wearPos, Equipment.RING_SLOT, 'active cache assigns the ring slot');
      assert.ok(definition.inventoryActions.includes('Wear'), 'active cache offers Wear');
      assert.equal(definition.placeholderTemplate, -1, 'the native test uses the wearable item');
    }
    return player;
  }
  function trial(name, mode, hp, watchTicks = 0) {
    const player = actor(name, mode);
    player.setHitpoints(hp);
    assert.equal(player.getHitpoints(), hp, 'fixture starts at the intended hitpoints');
    // Direct run start is fixture setup; actual scheduled descent, instance and trap ticks follow.
    const run = Run.start(player, 0); ownedRuns.push(run);
    for (let i = 0; i < 24 && !(run.running && run.traps && run.area); i++) tick();
    assert.ok(run.running && run.traps && run.area, 'real floor and timer start');
    const area = run.area; ownedAreas.push(area);
    assert.equal(run.floorNumber, 1);
    const fire = run.traps.fires.find((entry) => entry.at.join() === '2279,5992,2');
    assert.ok(fire, 'active cache contains the recorded fire statue');
    assert.deepEqual(fire.tiles, [[2281, 5992, 2], [2282, 5992, 2], [2283, 5992, 2]]);
    const animations = [], fadeOpens = [], perform = player.performAnimation.bind(player);
    player.performAnimation = (animation, ...args) => { animations.push(animation.getId()); return perform(animation, ...args); };
    const sender = player.getPacketSender(), sendSub = sender.mountSubInterface.bind(sender);
    sender.mountSubInterface = (...args) => {
      if (args[1] === Common.data.interfaces.fade) fadeOpens.push(args);
      return sendSub(...args);
    };
    const fireTile = [2282, 5992, 2], checkpoint = [2282, 6000, 2];
    player.moveTo(area.at(fireTile));
    const initialRemaining = run.remaining;
    let hit = false;
    for (let i = 0; i < 24; i++) {
      tick();
      if (run.traps.recovering || area.templateOf(player.getLocation()).join() !== fireTile.join()) { hit = true; break; }
    }
    assert.equal(hit, true, 'the real fire producer reaches an environmental hit');
    assert.ok(run.remaining < initialRemaining, 'the real floor timer continues');
    const tookDamage = player.getHitpoints() < hp;
    const recoveryRemaining = run.remaining;
    let releaseTicks = 0;
    while (run.traps.recovering && releaseTicks < 20) { tick(); releaseTicks++; }
    assert.equal(run.traps.recovering, false, 'the recovery hold ends');
    if (releaseTicks) assert.ok(run.remaining < recoveryRemaining, 'timer continues during ordinary recovery');
    assert.equal(player.getMovementQueue().isMovementBlocked(), false, 'the player can move after recovery');
    assert.deepEqual(area.templateOf(player.getLocation()), checkpoint, 'the modeled recorded corridor checkpoint is used');
    assert.equal(run.traps.pendingHit, null); assert.equal(run.traps.pendingPad, null);
    const watchRemaining = run.remaining;
    for (let i = 0; i < watchTicks; i++) tick();
    if (watchTicks) {
      assert.ok(run.remaining < watchRemaining, 'timer continues after the ring return');
      assert.equal(player.getHitpoints(), hp, 'no delayed damage after the ring return');
      assert.deepEqual(area.templateOf(player.getLocation()), checkpoint, 'no stale recovery moves the player');
      assert.equal(player.getMovementQueue().isMovementBlocked(), false, 'no stale recovery blocks movement');
    }
    const result = { tookDamage, hp: player.getHitpoints(), releaseTicks, animations, fadeOpens, remaining: run.remaining };
    closeRun(run);
    return result;
  }
  const normal = trial('hsnormal', 'none', 10);
  assert.equal(normal.tookDamage, true, 'control: an unprotected fire hit deals damage');
  assert.ok(normal.releaseTicks > 0, 'control: ordinary recovery holds movement');
  assert.ok(normal.animations.includes(Common.seq('human_death')), 'control: ordinary recovery uses the death animation');
  assert.ok(normal.fadeOpens.length > 0, 'control: ordinary recovery opens the recorded fade');
  const bag = trial('hsbag', 'inventory', 10);
  assert.equal(bag.tookDamage, true, 'a ring in inventory alone does not protect');
  assert.equal(bag.releaseTicks, normal.releaseTicks, 'inventory-only recovery uses the ordinary sequence');
  const ring = trial('hsring', 'equipped', 1, normal.releaseTicks + 2);
  assert.equal(ring.tookDamage, false, 'equipped ring prevents the hit');
  assert.equal(ring.hp, 1, 'one-hitpoint player survives and returns');
  assert.ok(ring.releaseTicks < normal.releaseTicks, 'equipped ring releases control sooner');
  assert.ok(!ring.animations.includes(Common.seq('human_death')), 'ring recovery does not run the ordinary death animation');
  assert.equal(ring.fadeOpens.length, 0, 'no delayed normal recovery fade opens');
  assert.deepEqual(errors, [], 'real run and trap callbacks do not report hidden errors');
  // Each case seeds its floor; it does not exercise the stairs or packet routing.
  const coffinAdmissionCases = [
  ['thieving requirement', 87, 87, 84, 84, true],
  ['below both requirements', 87, 87, 83, 83, false],
  ['already looted', 92, 92, 84, 84, false, 'looted'],
  ['agility requirement', 92, 92, 66, 66, true],
  // Wiki (Grand Hallowed Coffin): the Agility route still needs the ordinary coffins' 66 Thieving.
  ['agility requirement below ordinary thieving level', 92, 92, 65, 65, false],
  ['agility requirement with boosted thieving', 92, 92, 64, 66, true],
  ['ordinary coffin below thieving requirement', 92, 92, 65, 65, false, 'normal'],
  ['boosted agility', 90, 92, 83, 83, true],
  ['drained agility', 92, 91, 83, 83, false],
  ['boosted thieving', 87, 87, 83, 84, true],
  ['drained thieving', 87, 87, 84, 83, false],
  ['expired run', 92, 92, 84, 84, false, 'expired'],
  ['transitioning run', 92, 92, 84, 84, false, 'transitioning'],
  ['busy run', 92, 92, 84, 84, false, 'busy'],
  ['held run', 92, 92, 84, 84, false, 'held'],
  ['ordinary coffin', 87, 87, 66, 66, true, 'normal'],
];
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find((q) => q.key === Common.data.quest);
  assert.ok(quest);
  function coffinTrial(name, agilityBase, agilityCurrent, thievingBase, thievingCurrent, accepted, state) {
    const id = state === 'normal' ? 39544 : Common.data.finalChest; // a floor 1 coffin
    const player = new Player(new PlayerSession(channel())); actors.push(player);
    player.setUsername(name); player.setLongUsername(core.Misc.stringToLongBigInt(name));
    player.setAttribute('bot-skip-persistence', true);
    player.setLocation(Common.toLocation(Common.data.lobby.exitTile));
    assert.equal(World.getPlayers().add(player), true); player.needsPlacement = false;
    quest.setStage(player, quest.completionValue);
    assert.equal(quest.isComplete(player), true);
    const query = { player, key: Common.data.quest, complete: null };
    Common.api.emitCustomEvent('quest:is-complete', query);
    assert.equal(query.complete, true);
    player.setAttribute(Common.data.attributes.tutorial, true);
    assert.equal(player.getAttribute(Common.data.attributes.tutorial), true);
    const skills = player.getSkillManager();
    for (const [skill, base, current] of [[Skill.AGILITY, agilityBase, agilityCurrent], [Skill.THIEVING, thievingBase, thievingCurrent]]) {
      skills.setExperience(skill, SkillManager.getExperienceForLevel(base));
      skills.setMaxLevel(skill, base); skills.setCurrentLevel(skill, current, true);
      assert.equal(skills.getMaxLevel(skill), base); assert.equal(skills.getCurrentLevel(skill), current);
    }
    const run = Run.start(player, 0); ownedRuns.push(run);
    for (let i = 0; i < 24 && !(run.running && run.area); i++) World.process();
    assert.ok(run.running && run.area);
    ownedAreas.push(run.area);
    // Seed a handler checkpoint, not a traversal through the stairs.
    observeOwned();
    const floor = Common.data.floors.find((entry) => entry.floor === (state === 'normal' ? 1 : 5));
    // Capture a partially constructed instance before its first template copy.
    const prototype = core.TemplatedInstanceArea.prototype, copySquare = prototype.copySquare;
    prototype.copySquare = function (...args) {
      if (!ownedAreas.includes(this)) ownedAreas.push(this);
      return copySquare.apply(this, args);
    };
    try { run.move(floor, floor.variants[0]); }
    finally { prototype.copySquare = copySquare; }
    if (!ownedAreas.includes(run.area)) ownedAreas.push(run.area);
    const area = run.area;
    assert.equal(player.getArea(), area); assert.equal(run.floorNumber, state === 'normal' ? 1 : 5);
    assert.ok(player.isRegistered() && run.running && !run.expired && run.remaining > 1);
    assert.equal(run.transitioning, false); assert.ok(run.ticks >= run.busyUntil);
    assert.equal(require('../plugins/minigames/hallowedsepulchre/Traps.HallowedSepulchre').holding(run), false);
    const objects = [];
    for (let z = 0; z < 4; z++) for (let x = 0; x < 12; x++) for (let y = 0; y < 12; y++) {
      objects.push(...area.getChunkObjects(z, x, y).filter((object) => object.getId() === id));
    }
    assert.ok(objects.length > 0, 'active instance contains the cache object');
    const object = objects[0];
    assert.ok(area.getTemplateObjects(object.getLocation()).includes(object));
    const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
    Common.varbit(player, 'hallowed_final_chest_looted', 0);
    const definition = ObjectDefinition.forPlayer(object.getId(), player);
    assert.ok(definition, 'active cache resolves the player-visible object');
    const option = definition.getInteractions()?.[0]?.toLowerCase();
    assert.equal(option, 'search-for-traps', 'active cache player-visible coffin option');
    player.moveTo(object.getLocation());
    const slot = id === Common.data.finalChest ? 'grand' : Common.data.coffins[String(id)];
    if (state === 'looted') run.looted.add(slot);
    else assert.equal(run.looted.has(slot), false);
    if (state === 'expired') run.expired = true;
    if (state === 'transitioning') run.transitioning = true;
    if (state === 'busy') run.busyUntil = run.ticks + 10;
    if (state === 'held') run.traps = { recovering: true, bolts: [], swords: [] };
    const prior = run.busyUntil, taskCount = tasks.size;
    assert.equal(skills.getCurrentLevel(Skill.AGILITY), agilityCurrent);
    assert.equal(skills.getCurrentLevel(Skill.THIEVING), thievingCurrent);
    // Shaped as ObjectActionPacketListener sends it: the loc tile and the tile the player clicked from.
    const at = object.getLocation(), from = player.getLocation();
    assert.equal(PluginManager.emitObjectInteraction({
      player, object, definition, objectId: id, clickType: 1, option,
      location: { x: at.getX(), y: at.getY(), z: at.getZ() },
      sourceLocation: { x: from.getX(), y: from.getY(), z: from.getZ() },
      handled: false,
    }), true);
    assert.equal(run.busyUntil, accepted ? run.ticks + 8 : prior, name);
    if (!accepted) assert.equal(tasks.size, taskCount, 'refusal schedules no action');
    if (state === 'held') run.traps = null;
    observeOwned();
    run.moving = true;
    try {
      if (area.hasMember(player)) area.leave(player, false);
      player.moveTo(Common.toLocation(Common.data.lobby.exitTile));
    } finally { run.moving = false; }
    run.finish();
  }
  for (const spec of coffinAdmissionCases) {
    await t.test(spec[0], () => {
      try { coffinTrial('hscoffin', ...spec.slice(1)); }
      finally {
        for (const player of actors) {
          const run = Run.runOf(player);
          if (run && !ownedRuns.includes(run)) ownedRuns.push(run);
          if (run?.area && !ownedAreas.includes(run.area)) ownedAreas.push(run.area);
        }
        observeOwned();
        for (const run of ownedRuns) closeRun(run);
        for (const area of ownedAreas) {
          if (area.isDestroyed()) continue;
          for (const npc of area.spawned) ownedNpcs.add(npc);
          for (const npc of area.getNpcs()) ownedNpcs.add(npc);
          for (const player of actors) if (player.getArea() === area && area.hasMember(player)) area.leave(player, false);
          if (!area.isDestroyed()) area.destroy();
        }
        for (const player of actors) if (player.isRegistered()) World.getPlayers().removes(player);
      }
    });
  }

});


test('coffin runes go to the rune pouch first, still announced and logged (Wiki: Rune pouch)', () => {
  const Coffins = require('../plugins/minigames/hallowedsepulchre/Coffins.HallowedSepulchre');
  const p = fakePlayer();
  const api = Common.api;
  const previous = api.emitCustomEvent;
  const logged = [];
  let pouchTakes = true;
  api.emitCustomEvent = function (name, request) {
    if (name === 'rune-pouch:gather' && pouchTakes && request.itemId === 565) request.stored = request.amount;
    if (name === 'collection-log:obtain') logged.push(request);
    return previous.call(this, name, request);
  };
  try {
    Coffins.give(p, [[565, 20], [24711, 3]]);
    assert.equal(p.inventory.getAmount(565), 0, 'the blood runes went into the pouch');
    assert.equal(p.inventory.getAmount(24711), 3, 'the marks to the inventory');
    assert.ok(p.messages.includes('<col=005f00>Tester received a drop: 20 x Blood rune</col>'));
    assert.ok(logged.some((event) => event.itemId === 565 && event.amount === 20));
    pouchTakes = false;
    Coffins.give(p, [[565, 20]]);
    assert.equal(p.inventory.getAmount(565), 20, 'no pouch room: the inventory');
  } finally {
    api.emitCustomEvent = previous;
  }
});
