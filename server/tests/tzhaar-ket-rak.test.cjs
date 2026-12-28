// From server/: node --test tests/tzhaar-ket-rak.test.cjs (after yarn build).
//
// TzHaar-Ket-Rak's Challenges against the OSRS Wiki (TzHaar-Ket-Rak's_Challenges,
// Transcript:TzHaar-Ket-Rak, Yt-HurKot, TzHaar) and the rsprox recordings in
// plugins/minigames/data/tzhaar-ket-rak.json: the ids, his talk, the gates, the staged entry, the
// Jads and their healers, completion and failure with their lines, the rewards and the Combat
// Achievements.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, beforeEach, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const core = PluginManager.getCoreApi();

let Common, Dialogue, Challenge, Rewards, Scoreboard, tasks, events, spawned, walks, cancelled, removedObjects, eliteKaramja = false;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  Common = require('../plugins/minigames/tzhaarketrak/Common.TzHaarKetRak');
  Dialogue = require('../plugins/minigames/tzhaarketrak/Dialogue.TzHaarKetRak');
  Challenge = require('../plugins/minigames/tzhaarketrak/Challenge.TzHaarKetRak');
  Rewards = require('../plugins/minigames/tzhaarketrak/Rewards.TzHaarKetRak');
  // Completions and deaths reach the scoreboard's world records: keep them out of data/saves.
  Scoreboard = require('../plugins/minigames/tzhaarketrak/Scoreboard.TzHaarKetRak');
  Scoreboard._useFile(path.join(require('node:os').tmpdir(), `ket-rak-scoreboard-${process.pid}.json`));
  const api = new Proxy({
    core: {
      ...core,
      TaskManager: { submit: (task) => tasks.push(task), cancelTasks: (key) => cancelled.push(key) },
      ObjectManager: { deregister: (object) => removedObjects.push(object), register() {} },
      PathFinder: { calculateWalkRoute: (npc, x, y) => walks.push([npc, x, y]) },
    },
    persistAttribute: () => {},
    emitCustomEvent(name, event) {
      events.push([name, event]);
      if (name === 'diary:tokkul' && eliteKaramja) event.amount *= 2;
    },
    spawnNpc: ({ id, x, y, face }) => {
      const npc = fakeNpc(id, x, y);
      npc.face = face;
      spawned.push(npc);
      return npc;
    },
    removeNpc: (npc) => { npc.registered = false; },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  Common.init(api);
  Dialogue.attach(api, { start: Challenge.start, refusal: Challenge.refusal });
  Challenge.attach(api, { lastJadDown: Rewards.lastJadDown, announce: Rewards.announce, completeTasks: Rewards.completeTasks, completed: Rewards.completed, failed: Rewards.failed, refused: Rewards.refused });
});

beforeEach(() => {
  eliteKaramja = false;
  tasks = [];
  events = [];
  spawned = [];
  walks = [];
  cancelled = [];
  removedObjects = [];
});

const loc = (x, y) => new core.Location(x, y, 0);

let nextIndex = 1;
function fakeNpc(id, x, y) {
  const index = nextIndex++;
  const definition = core.NpcDefinition.forId(id);
  const npc = {
    id, hp: definition.getHitpoints(), registered: true, attackDelay: 0, target: null, heals: [], anims: [],
    getId: () => id,
    getIndex: () => index,
    setArea: () => {},
    isNpc: () => true,
    getAsNpc: () => npc,
    getLocation: () => npc.tile,
    moveTo: (to) => { npc.tile = to; },
    getMovementQueue: () => ({ reset() { npc.stops = (npc.stops ?? 0) + 1; } }),
    getSize: () => definition.getSize?.() ?? 1,
    getDefinition: () => definition,
    setCombatOverride: (o) => { npc.override = o; },
    setTypeCustomisation: (o) => { npc.customisation = o; },
    setMaxHitpoints: (hp) => { npc.maxHp = hp; },
    getHitpoints: () => npc.hp,
    setHitpoints: (hp) => { npc.hp = hp; },
    heal: (amount) => { npc.heals.push(amount); npc.hp += amount; },
    isRegistered: () => npc.registered,
    calculateDistance: () => npc.distance ?? 10,
    performAnimation: (a) => npc.anims.push(a.getId?.() ?? a),
    performGraphic: () => {},
    setMobileInteraction: () => {},
    getCombat: () => ({
      setAttackDelay: (t) => { npc.attackDelay = t; },
      attack: (t) => { npc.target = t; },
      getLastAttack: () => ({ reset: () => { npc.lastAttackResets = (npc.lastAttackResets ?? 0) + 1; } }),
      getTarget: () => npc.fighting ?? npc.target,
    }),
  };
  npc.tile = loc(x, y);
  return npc;
}

function fakePlayer({ levels = {}, zuk = false } = {}) {
  let tile = loc(2541, 5111);
  let area = null;
  const inventory = Array.from({ length: 28 }, () => null);
  const player = {
    messages: [], attributes: {}, varps: {}, varbits: {}, floor: [], interface: -1, scripts: [], fades: [], anims: [], facing: null,
    getLocation: () => tile,
    moveTo: (to) => { tile = to; },
    isRegistered: () => true,
    isPlayer: () => true,
    getIndex: () => 1,
    getAsPlayer: () => player,
    isNpc: () => false,
    getArea: () => area,
    setArea: (a) => { area = a; },
    getPrivateArea: () => area,
    sendMessage: (m) => player.messages.push(m),
    getAttribute: (k) => player.attributes[k],
    setAttribute: (k, v) => { player.attributes[k] = v; },
    getSkillManager: () => ({
      getMaxLevel: (skill) => levels[skill.getName()] ?? 1, getRestingLevel: (skill) => levels[skill.getName()] ?? 1,
      getCurrentLevel: (skill) => levels[skill.getName()] ?? 1,
    }),
    getPrayerActive: () => [],
    getQuickPrayers: () => ({ setEnabled() {} }),
    getInterfaceId: () => player.interface,
    getWeapon: () => null,
    getEquipment: () => ({ refreshItems() {} }),
    getSpellbook: () => ({ getInterfaceId: () => 1151 }),
    getPacketSender: () => ({
      sendConfig(id, v) { player.varps[id] = v; return this; },
      sendVarbit: (id, v) => { player.varbits[id] = v; },
      sendString: () => {},
      getChatboxGroupId: () => -1,
      sendTabInterface() { return this; },
      sendGameframeTabSetup() { return this; },
      sendInterfaceRemoval: () => { player.interface = -1; },
      sendInterface: (id) => { player.interface = id; },
      sendClientScript: (...args) => player.scripts.push(args),
      sendInterfaceFlagsRange: () => {},
      sendSubInterface: (uid, id, type, { postScripts } = {}) => { player.fades.push([id, postScripts?.[0]?.args]); },
      closeSubInterface: () => { player.fades.push('closed'); },
      sendSong() { return this; },
      sendJingle() { return this; },
      sendQuickPrayersState() { return this; },
    }),
    getSession: () => ({ setCurrentMusicTrack() {} }),
    setPositionToFace: (at) => { player.facing = at; },
    getMovementQueue: () => ({
      isMovementBlocked: () => player.blocked === true,
      setBlockMovement(value) { player.blocked = value; return this; },
      reset() { return this; },
    }),
    performAnimation: (a) => player.anims.push(a.getId()),
    getCombat: () => ({ reset() {} }),
    getHitpoints: () => player.hp ?? 99,
    isDyingReturn: () => player.dying === true,
    getInventory: () => ({
      getItems: () => inventory.map((item) => item ?? new core.Item(-1, 0)),
      refreshItems() {},
      contains: (id) => inventory.some((item) => item?.getId() === id),
      getFreeSlots: () => inventory.filter((item) => !item).length,
      forceAdd: (owner, item) => {
        const at = inventory.findIndex((held) => held?.getId() === item.getId());
        if (at >= 0) inventory[at] = new core.Item(item.getId(), inventory[at].getAmount() + item.getAmount());
        else if (inventory.includes(null)) inventory[inventory.indexOf(null)] = item;
        else owner.floor.push([item.getId(), item.getAmount()]);
      },
      amount: (id) => inventory.filter((item) => item?.getId() === id).reduce((n, item) => n + item.getAmount(), 0),
    }),
    inventory,
  };
  if (zuk) player.attributes['inferno:completions'] = 1;
  return player;
}

function flush() {
  const due = tasks;
  tasks = [];
  for (const task of due) task.execute();
}

/** A challenge through its staged entry: landed, the screen back, the Jads come. */
function begin(player, number) {
  const challenge = Challenge.start(player, number);
  flush();
  return challenge;
}

const at = (player) => [player.getLocation().getX(), player.getLocation().getY()];

/** Ticks a challenge on its own clock (cycle-free: the tick counter is faked through endAt). */
function tick(challenge, n = 1) {
  for (let i = 0; i < n; i++) challenge.tick();
}

/** From the last Jad's death to the staged ending's `ticks`th tick. */
function wonFor(challenge, ticks) {
  challenge.wonAt -= ticks;
  challenge.startTick -= ticks;
  challenge.endAt -= ticks;
  tick(challenge);
}

const said = () => events.filter(([name]) => name === 'npc-dialogue:start').map(([, event]) => event.variant);
const caTasks = () => events.filter(([name]) => name === 'combat-achievements:complete').map(([, event]) => event.task);

function setCompleted(player, ...challenges) {
  for (const n of challenges) player.attributes[Common.completionsAttribute(n)] = 1;
}

test('every id resolves from the cache', () => {
  const { npcs, varbits, varps, locs, objs } = Common.ids;
  assert.deepEqual([npcs.master, npcs.masterTalk, npcs.masterChallenge, npcs.jad, npcs.healer], [10626, 10621, 10622, 10623, 10624]);
  assert.deepEqual([varbits.met, varbits.transmog], [11875, 11876]);
  assert.deepEqual([varps.c1, varps.c6], [2905, 2910]);
  assert.equal(locs.exit, 30283, "the Inferno arena's cave exit");
  assert.equal(objs.tokkul, core.ItemIdentifiers.TOKKUL);
  assert.equal(Common.ids.menu, 187);
  assert.deepEqual(Common.data.rewards, [80, 190, 480, 1190, 2970, 7430]);
});

test('the TzHaar name: the highest skill pair, ties going Mej, Ket, Xil, Hur; Kal once Zuk is beaten', () => {
  assert.equal(Common.caste(fakePlayer()), 'Mej', 'all equal: Mej first');
  assert.equal(Common.caste(fakePlayer({ levels: { Strength: 99, Defence: 99 } })), 'Ket');
  assert.equal(Common.caste(fakePlayer({ levels: { Attack: 99, Agility: 99, Strength: 99, Defence: 98 } })), 'Xil');
  assert.equal(Common.caste(fakePlayer({ levels: { Crafting: 60 } })), 'Hur');
  assert.equal(Common.caste(fakePlayer({ levels: { Crafting: 60, Magic: 60 } })), 'Mej');
  const definition = { getName: () => 'TzHaar-Ket-Rak' };
  const line = { player: fakePlayer({ levels: { Strength: 99, Defence: 99 } }), definition, text: 'JalYt-[caste]-Xo-[player name]. The challenge awaits.' };
  Dialogue.fillLine(line);
  assert.equal(line.text, 'JalYt-Ket-Xo-[player name]. The challenge awaits.');
  const kal = { player: fakePlayer({ zuk: true }), definition, text: 'JalYt-[caste]-Kal-[player name].' };
  Dialogue.fillLine(kal);
  assert.equal(kal.text, 'JalYt-Mej-Kal-[player name].');
});

test('the initial dialogue once; meeting him gives the Challenge option, and the six-challenge condition', () => {
  const player = fakePlayer();
  const definition = { getName: () => 'TzHaar-Ket-Rak' };
  assert.equal(Dialogue.chooseVariant({ player, definition }), 'initial-dialogue');
  assert.equal(player.varbits[Common.ids.varbits.met], 1);
  assert.equal(Dialogue.chooseVariant({ player, definition }), null, 'then the standard dialogue');
  assert.equal(Dialogue.chooseVariant({ player: fakePlayer(), definition: { getName: () => 'TzHaar-Ket-Keh' } }), null);
  const condition = (text) => Dialogue.answerCondition({ player, definition, text });
  assert.equal(condition('If the player has not completed all six challenges:'), true);
  setCompleted(player, 1, 2, 3, 4, 5, 6);
  assert.equal(condition('If the player has not completed all six challenges:'), false);
  assert.equal(condition('If the player has completed all six challenges:'), true);
});

test('"Challenge interface opens." opens the menu next tick; a pick starts that challenge', () => {
  const player = fakePlayer();
  const definition = { getName: () => 'TzHaar-Ket-Rak' };
  const event = { player, definition, stepId: '2zA7bO', handled: false };
  Dialogue.onAction(event);
  assert.equal(event.handled, true);
  assert.equal(event.end, true);
  flush();
  assert.equal(player.interface, Common.ids.menu);
  const [, , title, labels] = player.scripts.at(-1);
  assert.equal(title, 'Which challenge would you like?');
  assert.deepEqual(labels.split('|').slice(0, 2), ["TzHaar-Ket-Rak's First Challenge", "<col=5f5f5f>TzHaar-Ket-Rak's Second Challenge</col>"]);
  assert.equal(labels.split('|').length, 7, 'six and Cancel: no Infinite Challenge before the Sixth (rsprox 237/01161)');
  assert.equal(labels.split('|')[6], '(Cancel)', 'as recorded');
  const pick = { player, groupId: Common.ids.menu, childId: 3, slot: 0, handled: false };
  Dialogue.chooseOption(pick);
  assert.equal(pick.handled, true);
  const challenge = Challenge.challengeOf(player);
  assert.ok(challenge, 'the first challenge started');
  assert.equal(challenge.number, 1);
  Challenge.end(player);
});

test('the entry is staged: the line and the fade at the pick, landing at 3, the screen back at 6, the Jads at 18', () => {
  const player = fakePlayer();
  const challenge = Challenge.start(player, 1);
  assert.deepEqual(player.messages, ["You enter the Inferno for TzHaar-Ket-Rak's First Challenge."]);
  assert.deepEqual(player.fades, [[174, [0, 255, 0, 0, 50]]], 'fading out');
  assert.equal(player.blocked, true, 'held still through the fade');
  assert.equal(Challenge.start(player, 1), null, 'one at a time');
  assert.deepEqual(at(player), [2541, 5111], 'still outside');
  assert.equal(spawned.length, 0);
  assert.deepEqual([Common.data.arena.landTicks, Common.data.arena.fadeInTicks, Common.data.arena.jadTicks], [3, 6, 18]);
  const [, land, fadeIn, ready, release, , jads] = tasks;
  tasks = [];
  land.execute();
  assert.deepEqual(at(player), [2271, 5344]);
  assert.equal(player.getArea(), challenge.area);
  assert.deepEqual([player.facing.getX(), player.facing.getY()], [2271, 5343], 'facing south');
  assert.deepEqual(player.anims, [4367]);
  fadeIn.execute();
  assert.deepEqual(player.fades.at(-1), [174, [0, 0, 0, 255, 50]]);
  assert.equal(player.blocked, true, 'held past the fade (rsprox.net 3886; tzhaar-ket-rak-entry.test.cjs)');
  ready.execute();
  assert.equal(player.fades.at(-1), 'closed');
  assert.equal(player.blocked, true);
  release.execute();
  assert.equal(player.blocked, false);
  tick(challenge);
  assert.equal(challenge.elapsedTicks(), 0, 'the clock waits for the Jads');
  jads.execute();
  assert.equal(spawned.length, 1);

  // Out before landing: no copy is entered later.
  const early = fakePlayer();
  Challenge.start(early, 1);
  Challenge.leaveWorld({ player: early });
  assert.equal(early.blocked, false, 'released on the way out');
  spawned = [];
  flush();
  assert.equal(early.getArea(), null);
  assert.equal(spawned.length, 0);
  Challenge.end(player);
});

test('the gates: the challenge before it first, then TzKal-Zuk for the third and up, with the Wiki lines', () => {
  const player = fakePlayer();
  assert.equal(Challenge.refusal(player, 1), null);
  assert.equal(Challenge.refusal(player, 2), 'needPrevious');
  setCompleted(player, 1);
  assert.equal(Challenge.refusal(player, 2), null, 'open to anyone in the inner city');
  setCompleted(player, 2);
  assert.equal(Challenge.refusal(player, 3), 'needZuk');
  player.attributes['inferno:completions'] = 1;
  assert.equal(Challenge.refusal(player, 3), null);
  assert.equal(Challenge.refusal(player, 5), 'needPrevious');

  const fresh = fakePlayer();
  assert.equal(Challenge.start(fresh, 2), null);
  assert.deepEqual(said(), [Dialogue.VARIANT.needPrevious]);
  const message = { player: fresh, definition: { getName: () => 'TzHaar-Ket-Rak' }, kind: 'message', stepId: Dialogue.STEP.needPrevious,
    text: "You need to complete TzHaar-Ket-Rak's [Previous number] Challenge before taking on TzHaar-Ket-Rak's [Number] Challenge." };
  Dialogue.onAction(message);
  assert.equal(message.text, "You need to complete TzHaar-Ket-Rak's First Challenge before taking on TzHaar-Ket-Rak's Second Challenge.");
  assert.deepEqual(message.box, { statement: true });
});

const tileAndFace = (entries) => entries.map(([x, y, face]) => [x, y, face]);

test("a challenge's Jads: as many as its number, on its recorded tiles and facing", () => {
  const player = fakePlayer();
  setCompleted(player, 1, 2, 3, 4, 5);
  player.attributes['inferno:completions'] = 1;
  const challenge = begin(player, 6);
  assert.equal(challenge.jads.length, 6);
  assert.ok(spawned.every((npc) => npc.getId() === Common.ids.npcs.jad && npc.target === player));
  assert.deepEqual(spawned.map((npc) => [npc.getLocation().getX(), npc.getLocation().getY(), npc.face]), tileAndFace(Common.data.arena.layouts[5]));
  assert.deepEqual(Common.data.arena.layouts.map((layout) => layout.length), [1, 2, 3, 4, 5, 6]);
  assert.ok(Common.inBox(player.getLocation(), [2257, 2285, 5329, 5358]), 'on the arena floor');
  for (const npc of spawned) {
    const at = npc.getLocation();
    assert.ok(at.getX() >= 2257 && at.getX() + 4 <= 2285 && at.getY() >= 5329 && at.getY() + 4 <= 5358, 'whole Jad on the floor');
  }
  // No two 5x5 Jads overlap.
  for (let a = 0; a < spawned.length; a++) for (let b = a + 1; b < spawned.length; b++) {
    const [p, q] = [spawned[a].getLocation(), spawned[b].getLocation()];
    assert.ok(Math.abs(p.getX() - q.getX()) >= 5 || Math.abs(p.getY() - q.getY()) >= 5);
  }
  Challenge.end(player);
});

test('Yt-HurKot: five at half health, once; scattered round it, they walk beside it and heal about 10 every 4 ticks each, until drawn off', () => {
  const player = fakePlayer();
  const challenge = begin(player, 1);
  const jad = spawned[0];
  tick(challenge);
  assert.equal(spawned.length, 1, 'no healers above half');
  jad.hp = 175;
  tick(challenge);
  assert.equal(spawned.length, 6);
  const healers = spawned.slice(1);
  assert.ok(healers.every((npc) => npc.getId() === Common.ids.npcs.healer));
  const base = jad.getLocation();
  const [west, south, east, north] = [base.getX() - 1, base.getY() - 1, base.getX() + 5, base.getY() + 5];
  const beside = (x, y) => ((x === west || x === east) && y > south && y < north) || ((y === south || y === north) && x > west && x < east);
  for (const healer of healers) {
    const at = healer.getLocation();
    const out = Math.max(base.getX() - at.getX(), at.getX() - base.getX() - 4, base.getY() - at.getY(), at.getY() - base.getY() - 4);
    assert.ok(out >= 2 && out <= 4, `scattered 2-4 tiles out (${out})`);
    const walk = walks.find(([npc]) => npc === healer);
    assert.ok(walk && beside(walk[1], walk[2]), 'each walks to a tile beside it, not a corner');
  }
  assert.equal(new Set(healers.map((healer) => `${healer.getLocation().getX()},${healer.getLocation().getY()}`)).size, 5, 'each on its own tile');
  const sides = [[west, base.getY() + 1], [west, base.getY() + 3], [base.getX() + 1, south], [base.getX() + 3, north], [east, base.getY() + 2]];
  healers.forEach((healer, index) => healer.moveTo(loc(...sides[index])));
  const original = core.World.getProcessCycle;
  let cycle = 400;
  core.World.getProcessCycle = () => cycle;
  const at = (now, hp = 100) => { cycle = now; jad.hp = hp; tick(challenge); };
  try {
    at(400);
    assert.equal(jad.heals.length, 5, 'each heals as it gets there');
    assert.ok(jad.heals.every((amount) => amount >= 5 && amount <= 15));
    assert.ok(healers.every((healer) => healer.stops === 1), 'and stops there');
    at(401);
    assert.equal(jad.heals.length, 5, 'every 4 ticks');
    at(404, 350);
    assert.equal(jad.heals.length, 5, 'nothing to heal at full');
    assert.ok(healers.every((healer) => healer.anims.filter((id) => id === 2639).length === 2), 'but they go through the motion');
    // One arriving late keeps its own count.
    const late = fakeNpc(Common.ids.npcs.healer, west, south);
    challenge.jads[0].healers.push(late);
    at(405);
    assert.equal(jad.heals.length, 5, 'from a corner it steps to a side first');
    assert.deepEqual(walks.at(-1).slice(1), [west, base.getY()]);
    late.moveTo(loc(west, base.getY()));
    at(406);
    assert.equal(jad.heals.length, 6);
    at(408);
    assert.equal(jad.heals.length, 11);
    at(410);
    assert.equal(jad.heals.length, 12, 'the late one 4 ticks on from its own arrival');
    // Drawn off: never heals again, even with the fight over.
    healers[0].fighting = { player };
    at(412);
    assert.equal(jad.heals.length, 16);
    healers[0].fighting = null;
    healers[0].target = null;
    at(416);
    assert.equal(jad.heals.length, 21, 'the drawn healer stays out (the late one due again too)');
    assert.equal(healers[0].target, player, 'and goes back for the player when its combat lets go');
    // A hit on a healer draws it off as it lands, even with no target of its own.
    cycle = 419;
    Challenge.dealt({ player, target: healers[1], hit: { getCombatType: () => core.CombatType.RANGED, getDelay: () => 2 } });
    at(420);
    assert.equal(jad.heals.length, 26, 'it heals while the hit is in flight');
    assert.equal(healers[1].target, null);
    at(421);
    assert.equal(healers[1].target, null, 'still in flight: a hit on an NPC lands a tick after its delay');
    at(422);
    assert.equal(healers[1].target, player, 'the hit landed: it goes for the player');
    at(424);
    assert.equal(jad.heals.length, 30, 'and heals no more');
    healers.forEach((healer) => { healer.hp = 0; });
    late.hp = 0;
    at(418);
    assert.equal(spawned.length, 6, 'they do not come again');
  } finally {
    core.World.getProcessCycle = original;
  }
  jad.hp = 0;
  tick(challenge);
  assert.equal(challenge.jads.length, 0);
  Challenge.end(player);
});

test('killing every Jad completes it: counted at once, the lines 5 ticks later, then outside with the TokKul and his line', () => {
  const player = fakePlayer();
  const original = core.World.getProcessCycle;
  let cycle = 1000;
  core.World.getProcessCycle = () => cycle;
  let challenge;
  try {
    challenge = begin(player, 1);
    player.messages = [];
    spawned[0].hp = 0;
    cycle = 1074;
    tick(challenge);
    assert.equal(Common.completions(player, 1), 1, 'counted as the last Jad falls');
    cycle += 4;
    tick(challenge);
    assert.deepEqual([player.messages, player.fades.at(-1), caTasks()], [[], 'closed', []], 'nothing told yet');
    cycle++;
    tick(challenge);
    assert.ok(Challenge.challengeOf(player), 'a moment before leaving');
    assert.deepEqual(player.fades.at(-1), [174, [0, 255, 0, 0, 50]], 'the fade to black');
    assert.deepEqual(player.messages, [
      "Your completion count for TzHaar-Ket-Rak's First Challenge is: <col=ff0000>1</col>.",
      'Challenge duration: <col=ff0000>0:44.4</col> (new personal best)',
      "You've unlocked TzHaar-Ket-Rak's Second Challenge.",
    ]);
    assert.deepEqual(events.filter(([name, e]) => name === 'tzhaar-ket-rak:challenge-completed' && e.player === player).map(([, e]) => e.number), [1],
      "tzhaar-ket-rak:challenge-completed with the challenge's number (a league's TzHaar-Ket-Rak tasks)");
    assert.equal(player.getInventory().amount(core.ItemIdentifiers.TOKKUL), 0, 'paid outside');
    cycle += 3;
    tick(challenge);
  } finally {
    core.World.getProcessCycle = original;
  }
  assert.equal(Challenge.challengeOf(player), null);
  assert.deepEqual([said(), player.getInventory().amount(core.ItemIdentifiers.TOKKUL)], [[], 0], 'he speaks, and pays, a little later');
  flush();
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], Common.data.outside);
  assert.equal(player.getInventory().amount(core.ItemIdentifiers.TOKKUL), 80);
  assert.equal(Common.completions(player, 1), 1);
  assert.equal(player.varps[Common.ids.varps.c1], 1);
  assert.deepEqual(said(), [Dialogue.VARIANT.completed]);
  const message = { player, definition: { getName: () => 'TzHaar-Ket-Rak' }, kind: 'message', stepId: Dialogue.STEP.reward, text: 'TzHaar-Ket-Rak has rewarded you with [number] TokKul.' };
  Dialogue.onAction(message);
  assert.equal(message.text, 'TzHaar-Ket-Rak has rewarded you with 80 TokKul.');
  assert.deepEqual(message.box, { items: [core.ItemIdentifiers.TOKKUL] });
  assert.ok(!events.some(([name]) => name === 'combat-achievements:kill'), 'no count: its kill-count tasks would each read as once');
  assert.deepEqual(caTasks(), ["TzHaar-Ket-Rak's Speed-Trialist"], '44.4 s');
  challenge.tick();
  assert.equal(player.getInventory().amount(core.ItemIdentifiers.TOKKUL), 80, 'paid once');
  const definition = { getName: () => 'TzHaar-Ket-Rak' };
  const line = { player, definition, text: 'Challenge complete. Have some TokKul. Now, a new challenge awaits.' };
  Dialogue.fillLine(line);
  assert.equal(line.text, 'Challenge complete. Have some TokKul. Now, a new challenge awaits.', 'the Second just unlocked');

  // Again, slower: no unlock line, the best kept, and no new challenge in his line.
  events = [];
  const again = begin(player, 1);
  player.messages = [];
  spawned.at(-1).hp = 0;
  again.startTick -= 100;
  tick(again);
  wonFor(again, 5);
  assert.deepEqual(player.messages, [
    "Your completion count for TzHaar-Ket-Rak's First Challenge is: <col=ff0000>2</col>.",
    'Challenge duration: <col=ff0000>1:00.0</col>. Personal best: <col=ff0000>0:44.4</col>',
  ]);
  wonFor(again, 3);
  flush();
  const plain = { player, definition, text: 'Challenge complete. Have some TokKul. Now, a new challenge awaits.' };
  Dialogue.fillLine(plain);
  assert.equal(plain.text, 'Challenge complete. Have some TokKul.');
});

test('the second completed the first time without TzKal-Zuk: the Inferno is needed for the third', () => {
  const player = fakePlayer();
  setCompleted(player, 1);
  const challenge = begin(player, 2);
  player.messages = [];
  spawned.forEach((npc) => { npc.hp = 0; });
  tick(challenge);
  wonFor(challenge, 5);
  assert.equal(player.messages.at(-1), "You need to complete the Inferno to unlock TzHaar-Ket-Rak's Third Challenge.");
  Challenge.end(player);
});

test('the first sixth unlocks the JalRek-Jad metamorphosis; later sixths only pay', () => {
  const player = fakePlayer({ zuk: true });
  setCompleted(player, 1, 2, 3, 4, 5);
  const finish = () => {
    const challenge = begin(player, 6);
    challenge.jads.forEach((entry) => { entry.npc.hp = 0; });
    tick(challenge);
    wonFor(challenge, 5);
    wonFor(challenge, 3);
    flush();
  };
  finish();
  assert.equal(player.attributes[Common.PET_UNLOCK_ATTRIBUTE], true);
  assert.equal(player.varbits[Common.ids.varbits.transmog], 1);
  assert.deepEqual(said(), [Dialogue.VARIANT.sixthFirst]);
  events = [];
  finish();
  assert.deepEqual(said(), [Dialogue.VARIANT.sixthAgain]);
  assert.equal(player.getInventory().amount(core.ItemIdentifiers.TOKKUL), 7430 * 2);
});

test('the Elite Karamja Diary doubles the TokKul of a completed challenge', () => {
  eliteKaramja = true;
  const player = fakePlayer();
  const original = core.World.getProcessCycle;
  let cycle = 1000;
  core.World.getProcessCycle = () => cycle;
  try {
    const challenge = begin(player, 1);
    spawned[0].hp = 0;
    cycle = 1074;
    tick(challenge);
    cycle += Common.data.win.outsideTicks;
    tick(challenge);
  } finally {
    core.World.getProcessCycle = original;
  }
  flush();
  assert.equal(player.getInventory().amount(core.ItemIdentifiers.TOKKUL), 160);
});

test('a full inventory gets its TokKul on the floor, never lost', () => {
  const player = fakePlayer();
  for (let i = 0; i < 28; i++) player.inventory[i] = new core.Item(core.ItemIdentifiers.SHARK, 1);
  Rewards.give(player, core.ItemIdentifiers.TOKKUL, 80);
  assert.deepEqual(player.floor, [[core.ItemIdentifiers.TOKKUL, 80]]);
});

test('dying, the cave exit and logging out fail it: nothing lost, the copy gone, outside', () => {
  const player = fakePlayer();
  Challenge.start(player, 1);
  const keep = { player, shouldDrop: true };
  Challenge.keepItems(keep);
  assert.equal(keep.shouldDrop, false, 'a safe activity');
  const teleport = { player, allow: true };
  Challenge.noTeleport(teleport);
  assert.equal(teleport.allow, false);
  flush();
  player.messages = [];
  const deathsBefore = Scoreboard.worldRecords().deaths[1];
  const before = { player, preventDeath: false, announce: true };
  Challenge.defeatedLine(before);
  assert.equal(before.message, 'You have been defeated!', 'not "Oh dear, you are dead!" (rsprox 227/04308, 237/01141)');
  const death = { player, handled: false };
  Challenge.onDeath(death);
  assert.equal(death.handled, true);
  assert.equal(Scoreboard.worldRecords().deaths[1], deathsBefore + 1, 'a death in the challenge reaches the scoreboard');
  assert.equal(Challenge.challengeOf(player), null);
  assert.deepEqual(player.messages, [], 'the line comes the tick after');
  flush();
  assert.match(player.messages.at(-1), /^You survived for <col=ff0000>\d:\d\d\.\d<\/col> but failed to kill JalTok-Jad before perishing\.$/);
  assert.deepEqual(player.fades.at(-1), 'closed');
  assert.ok(spawned.every((npc) => !npc.registered || npc.getId() !== Common.ids.npcs.healer));
  assert.deepEqual(said(), [Dialogue.VARIANT.failed]);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], Common.data.outside);

  events = [];
  begin(player, 1);
  assert.equal(Challenge.exitCave({ player }), true);
  flush();
  assert.deepEqual(said(), [Dialogue.VARIANT.failed]);
  assert.match(player.messages.at(-1), /but failed to kill JalTok-Jad\.$/, 'the exit: no perishing');
  assert.equal(Challenge.exitCave({ player }), false, "outside a challenge it is the Inferno's exit");

  events = [];
  Challenge.start(player, 1);
  Challenge.leaveWorld({ player });
  flush();
  assert.equal(Challenge.challengeOf(player), null);
  assert.equal(Scoreboard.worldRecords().deaths[1], deathsBefore + 1, 'the cave exit and logging out are not deaths');
  assert.deepEqual(said(), [], 'no line to a player logging out');
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], Common.data.outside, 'saved outside');
  const keepOutside = { player, shouldDrop: true };
  Challenge.keepItems(keepOutside);
  assert.equal(keepOutside.shouldDrop, true);
  Challenge.start(player, 1);
  Challenge.onDeath({ player, handled: false }); // in the fade in, before the Jads arrive
  assert.equal(Scoreboard.worldRecords().deaths[1], deathsBefore + 1, 'a death before the Jads arrive is not counted');
});

test('a failure with kills: how many fell, and the TokKul of the challenge with that many Jads', () => {
  const player = fakePlayer({ zuk: true });
  setCompleted(player, 1, 2, 3);
  const challenge = begin(player, 4);
  spawned[0].hp = 0;
  spawned[1].hp = 0;
  tick(challenge);
  player.messages = [];
  Challenge.onDeath({ player, handled: false });
  flush();
  assert.match(player.messages.at(-1), /^You survived for <col=ff0000>[\d:.]+<\/col> and killed two JalTok-Jads before perishing\.$/);
  assert.equal(player.getInventory().amount(core.ItemIdentifiers.TOKKUL), 190);
  assert.deepEqual(said(), [Dialogue.VARIANT.completed], 'the reward line');
  const line = { player, definition: { getName: () => 'TzHaar-Ket-Rak' }, text: 'Challenge complete. Have some TokKul. Now, a new challenge awaits.' };
  Dialogue.fillLine(line);
  assert.equal(line.text, 'Not bad for a JalYt. Have some TokKul.');
  const reward = { player, definition: { getName: () => 'TzHaar-Ket-Rak' }, kind: 'message', stepId: Dialogue.STEP.reward, text: 'TzHaar-Ket-Rak has rewarded you with [number] TokKul.' };
  Dialogue.onAction(reward);
  assert.equal(reward.text, 'TzHaar-Ket-Rak has rewarded you with 190 TokKul.');
  assert.equal(Common.completions(player, 4), 0, 'not a completion');

  // One kill, by logging out: the TokKul still, no line.
  events = [];
  const one = begin(player, 2);
  spawned.at(-1).hp = 0;
  tick(one);
  player.messages = [];
  Challenge.leaveWorld({ player });
  flush();
  assert.equal(player.getInventory().amount(core.ItemIdentifiers.TOKKUL), 190 + 80);
  assert.deepEqual(player.messages, []);
  assert.deepEqual(said(), []);
});

const tasksFor = (player, challenge) => [...Rewards.fightTasks(player, challenge), ...Rewards.completionTasks(challenge)];
test('Combat Achievements: kill counts, speed, melee only, empty inventory, one style a Jad, back to back', () => {
  const player = fakePlayer({ zuk: true });
  const make = (number, elapsedTicks) => {
    const challenge = new Challenge.Challenge(player, number);
    challenge.elapsedTicks = () => elapsedTicks;
    challenge.destroy();
    return challenge;
  };
  assert.deepEqual(tasksFor(player, make(1, 74)), ["TzHaar-Ket-Rak's Speed-Trialist"], '44.4 s');
  assert.deepEqual(tasksFor(player, make(1, 75)), [], '45 s is not less than 45');

  const second = make(2, 999);
  assert.deepEqual(tasksFor(player, second), ['Facing Jad Head-on III', 'The II Jad Challenge']);
  second.nonMelee = true;
  assert.deepEqual(tasksFor(player, second), ['The II Jad Challenge']);

  const third = make(3, 299);
  third.nonMelee = true;
  const jads = [{}, {}, {}];
  ['MELEE', 'RANGED', 'MAGIC'].forEach((style, i) => third.styles.set(jads[i], new Set([style])));
  assert.deepEqual(tasksFor(player, third).sort(), ["Multi-Style Specialist", "Supplies? Who Needs 'em?", "TzHaar-Ket-Rak's Speed-Chaser"].sort());
  third.styles.get(jads[0]).add('RANGED');
  third.emptyInventory = false;
  assert.deepEqual(tasksFor(player, third), ["TzHaar-Ket-Rak's Speed-Chaser"]);

  const sixth = make(6, 9999);
  sixth.nonMelee = true;
  player.attributes[Common.LAST_COMPLETED_ATTRIBUTE] = 5;
  assert.deepEqual(tasksFor(player, sixth), ["It Wasn't a Fluke", 'The VI Jad Challenge']);
  Rewards.failed(player, sixth, { logout: true });
  assert.deepEqual(tasksFor(player, sixth), ['The VI Jad Challenge'], 'a failure in between breaks it');
});

test('damage dealt is recorded by style, per Jad; an item picked up spoils the empty inventory', () => {
  const player = fakePlayer();
  const challenge = begin(player, 1);
  const jad = spawned[0];
  Challenge.dealt({ player, target: jad, hit: { getCombatType: () => core.CombatType.MELEE } });
  assert.equal(challenge.nonMelee, false);
  Challenge.dealt({ player, target: jad, hit: { getCombatType: () => core.CombatType.MAGIC } });
  assert.equal(challenge.nonMelee, true);
  assert.deepEqual([...challenge.styles.get(jad)], ['MELEE', 'MAGIC']);
  tick(challenge);
  assert.equal(challenge.emptyInventory, true);
  player.inventory[0] = new core.Item(core.ItemIdentifiers.SHARK, 1);
  tick(challenge);
  assert.equal(challenge.emptyInventory, false);
  Challenge.end(player);
});

test("the copy has no rocky supports, and leaving cancels every Jad's hits still in flight", () => {
  const player = fakePlayer();
  begin(player, 1);
  assert.deepEqual(removedObjects.map((object) => object.getId()).sort(), [30353, 30354, 30355]);
  const jad = spawned[0];
  Challenge.exitCave({ player });
  assert.ok(cancelled.includes(jad), 'its pending hit tasks are stopped');
});

test('dying to a last hit after every Jad is down still completes it; while dying it waits', () => {
  const player = fakePlayer();
  const challenge = begin(player, 1);
  spawned[0].hp = 0;
  tick(challenge);
  challenge.endAt = 0;
  player.dying = true;
  tick(challenge);
  assert.ok(Challenge.challengeOf(player), 'not completed during the death animation');
  const deathsBefore = Scoreboard.worldRecords().deaths[1];
  const completionsBefore = Scoreboard.worldRecords().completions[1];
  const death = { player, handled: false };
  Challenge.onDeath(death);
  assert.equal(death.handled, true, 'nothing lost, not the default respawn');
  assert.equal(Common.completions(player, 1), 1);
  assert.equal(Scoreboard.worldRecords().deaths[1], deathsBefore, 'a death after the last Jad is not a scoreboard death');
  assert.equal(Scoreboard.worldRecords().completions[1], completionsBefore, 'its completion was counted when the last Jad fell');
  flush();
  assert.deepEqual(said(), [Dialogue.VARIANT.completed]);
});

/** Runs `action` with the world's process cycle at `cycle` (the respawns are timed by it). */
function atCycle(cycle, action) {
  const real = core.World.getProcessCycle;
  core.World.getProcessCycle = () => cycle;
  try { return action(); } finally { core.World.getProcessCycle = real; }
}

test('the Infinite Challenge: listed as option 7 only once the Sixth is completed (Wiki transcript, rsprox 237/01161)', () => {
  const player = fakePlayer({ zuk: true });
  setCompleted(player, 1, 2, 3, 4, 5);
  player.interface = -1;
  Dialogue.openMenu(player);
  const before = player.scripts.at(-1)[3].split('|');
  assert.equal(before.length, 7);
  assert.equal(before.includes("TzHarr-Ket-Rak's Infinite Challenge"), false, 'not listed before the Sixth');
  const cancelPick = { player, groupId: Common.ids.menu, childId: 3, slot: 6, handled: false };
  Dialogue.chooseOption(cancelPick);
  assert.equal(cancelPick.handled, true);
  assert.equal(Challenge.challengeOf(player), null, 'option 7 is (Cancel) here');
  assert.deepEqual(said(), [], 'Cancel says nothing');
  // The challenge's own gate still names the Sixth for anything starting it directly.
  assert.equal(Challenge.start(player, Common.INFINITE), null);
  assert.deepEqual(said(), [Dialogue.VARIANT.needPrevious]);
  const message = { player, definition: { getName: () => 'TzHaar-Ket-Rak' }, kind: 'message', stepId: Dialogue.STEP.needPrevious,
    text: "You need to complete TzHaar-Ket-Rak's [Previous number] Challenge before taking on TzHaar-Ket-Rak's [Number] Challenge." };
  Dialogue.onAction(message);
  assert.equal(message.text, "You need to complete TzHaar-Ket-Rak's Sixth Challenge before taking on TzHaar-Ket-Rak's Infinite Challenge.");

  setCompleted(player, 6);
  Dialogue.openMenu(player);
  const after = player.scripts.at(-1)[3].split('|');
  assert.equal(after.length, 8, 'six, the Infinite Challenge and Cancel');
  assert.equal(after[6], "TzHarr-Ket-Rak's Infinite Challenge", 'as recorded (rsprox 227/00190, 235/03886)');
  assert.equal(after[7], '(Cancel)', 'as recorded');
  Dialogue.chooseOption({ player, groupId: Common.ids.menu, childId: 3, slot: 6, handled: false });
  const challenge = Challenge.challengeOf(player);
  assert.equal(challenge?.number, Common.INFINITE);
  assert.equal(player.messages.at(-1), "You enter the Inferno for TzHaar-Ket-Rak's Infinite Challenge.", 'rsprox 227/00227');
  Challenge.end(player);
});

// rsprox (126 challenge starts in 21 recordings, rev 227 and 237, all alike): the Jads first
// attack clockwise round the arena from the northernmost, each on its own tick after their arrival.
const RECORDED_FIRST_ATTACKS = [
  [[2269, 5349, 4]],
  [[2269, 5349, 4], [2269, 5334, 8]],
  [[2269, 5349, 4], [2276, 5338, 7], [2262, 5338, 10]],
  [[2264, 5347, 4], [2274, 5347, 6], [2274, 5336, 8], [2264, 5336, 10]],
  [[2269, 5349, 4], [2276, 5343, 6], [2273, 5336, 7], [2265, 5336, 9], [2262, 5343, 11]],
  [[2269, 5349, 4], [2276, 5345, 5], [2276, 5338, 6], [2269, 5334, 7], [2262, 5338, 8], [2262, 5345, 9]],
];

test('every challenge: its Jads first attack clockwise from the northernmost, on their recorded ticks (#6696)', () => {
  const centre = [2271.5, 5341.5];
  for (let number = 1; number <= Common.SIX; number++) {
    spawned = [];
    const player = fakePlayer({ zuk: true });
    for (let previous = 1; previous < number; previous++) setCompleted(player, previous);
    begin(player, number);
    const firsts = spawned
      .map((npc) => [npc.getLocation().getX(), npc.getLocation().getY(), npc.attackDelay])
      .sort((a, b) => a[2] - b[2]);
    assert.deepEqual(firsts, RECORDED_FIRST_ATTACKS[number - 1], `challenge ${number}`);
    assert.equal(new Set(firsts.map(([, , tick]) => tick % 8)).size, number, `challenge ${number}: each on its own tick of the 8-tick cycle`);
    // Clockwise: the bearing from the arena's middle (north 0, east 90) only grows.
    const bearings = firsts.map(([x, y]) => (Math.atan2(x + 2 - centre[0], y + 2 - centre[1]) * 180 / Math.PI + 360) % 360);
    const fromFirst = bearings.map((bearing) => (bearing - bearings[0] + 360) % 360);
    assert.deepEqual([...fromFirst].sort((a, b) => a - b), fromFirst, `challenge ${number}: clockwise`);
    Challenge.end(player);
  }
});

test('the Infinite Challenge: the Sixth six Jads, each killed one back on its tile 11 ticks later, until death', () => {
  const player = fakePlayer({ zuk: true });
  setCompleted(player, 1, 2, 3, 4, 5, 6);
  const deathsBefore = Scoreboard.worldRecords().deaths[Common.INFINITE];
  const challenge = atCycle(1000, () => begin(player, Common.INFINITE));
  assert.deepEqual(spawned.map((npc) => [npc.getLocation().getX(), npc.getLocation().getY(), npc.face]), tileAndFace(Common.data.arena.layouts[5]));
  const fallen = spawned[3];
  fallen.hp = 0;
  atCycle(1020, () => tick(challenge));
  assert.equal(challenge.kills, 1);
  assert.equal(spawned.length, 6, 'not at once');
  atCycle(1030, () => tick(challenge));
  assert.equal(spawned.length, 6, 'ten ticks on, still not');
  atCycle(1031, () => tick(challenge));
  assert.equal(spawned.length, 7, 'eleven ticks after it fell (rsprox 227/00227)');
  const back = spawned[6];
  assert.deepEqual([back.getLocation().getX(), back.getLocation().getY(), back.face], tileAndFace(Common.data.arena.layouts[5])[3], 'on its tile');
  assert.equal(back.target, player);
  assert.equal(back.attackDelay, 6, "its first attack 6 ticks after it appears (rsprox 227/00229)");

  // Every Jad down at once is no completion.
  for (const npc of spawned) npc.hp = 0;
  atCycle(1040, () => tick(challenge, 10));
  assert.equal(challenge.endAt, -1);
  assert.equal(Common.completions(player, Common.INFINITE), 0);
  assert.equal(challenge.kills, 7);
  atCycle(1051, () => tick(challenge));
  assert.equal(challenge.jads.length, 6, 'all six back');

  player.messages = [];
  atCycle(1038, () => Challenge.onDeath({ player, handled: false }));
  flush();
  assert.equal(player.messages.at(-1), 'Challenge time: <col=ff0000>0:22.80</col>. JalTok-Jads killed: <col=ff0000>7</col> (new personal best)', 'from the Jads to the death (rsprox 227/00227)');
  assert.equal(player.getInventory().amount(core.ItemIdentifiers.TOKKUL), 7430, "past six, the Sixth's TokKul");
  assert.deepEqual(said(), [Dialogue.VARIANT.completed]);
  const line = { player, definition: { getName: () => 'TzHaar-Ket-Rak' }, text: 'Challenge complete. Have some TokKul. Now, a new challenge awaits.' };
  Dialogue.fillLine(line);
  assert.equal(line.text, 'Good attempt. Have some TokKul.', 'rsprox 227/00227');
  assert.equal(Scoreboard.worldRecords().deaths[Common.INFINITE], deathsBefore + 1);
  assert.ok(Scoreboard.worldRecords().infiniteBestKills >= 7);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], Common.data.outside);
  assert.equal(Challenge.challengeOf(player), null);

  // A run without kills: the best stands, and the failure line.
  events = [];
  const second = atCycle(2000, () => begin(player, Common.INFINITE));
  second.startTick = 2000;
  atCycle(2037, () => Challenge.onDeath({ player, handled: false }));
  flush();
  assert.equal(player.messages.at(-1), 'Challenge time: <col=ff0000>0:22.20</col>. JalTok-Jads killed: <col=ff0000>0</col>. Personal best: <col=ff0000>7</col>', 'rsprox 227/00232');
  assert.deepEqual(said(), [Dialogue.VARIANT.failed]);

  // A whole-second run prints no hundredths (rsprox 227/910572: "0:30").
  events = [];
  atCycle(3000, () => begin(player, Common.INFINITE));
  atCycle(3050, () => Challenge.onDeath({ player, handled: false }));
  flush();
  assert.equal(player.messages.at(-1), 'Challenge time: <col=ff0000>0:30</col>. JalTok-Jads killed: <col=ff0000>0</col>. Personal best: <col=ff0000>7</col>');
  const board = Scoreboard.text(player);
  assert.match(board, /TzHaar-Ket-Rak's Infinite Challenge<br><br>Personal Best Kills: 7<br>Global Best Kills: [\d,]+<br><br>Personal Deaths: 3<br>Global Deaths: [\d,]+$/);
});

test('the Leagues-only Challenge: offered to a league character after the Sixth, six Unbound Jads, completion 8', () => {
  const player = fakePlayer({ zuk: true });
  assert.equal(Challenge.refusal(player, Common.SPECIAL), 'needPrevious');
  player.attributes[Common.completionsAttribute(Common.SIX)] = 1;
  assert.equal(Challenge.refusal(player, Common.SPECIAL), null);
  Dialogue.openMenu(player);
  assert.ok(!player.scripts.at(-1)[3].includes('League-only'), 'not outside a league');
  const emit = Common.api.emitCustomEvent;
  Common.api.emitCustomEvent = (name, payload) => { if (name === 'league:profile') payload.league = 6; else emit.call(Common.api, name, payload); };
  try {
    Dialogue.openMenu(player);
  } finally {
    Common.api.emitCustomEvent = emit;
  }
  assert.equal(player.scripts.at(-1)[3].split('|')[7], "TzHarr-Ket-Rak's League-only Challenge");
  Dialogue.chooseOption({ player, groupId: Common.ids.menu, childId: 3, slot: 7, handled: false });
  assert.equal(Challenge.challengeOf(player).number, Common.SPECIAL);
  Challenge.end(player);
  tasks = [];
  const challenge = begin(player, Common.SPECIAL);
  assert.equal(challenge.jads.length, 6);
  assert.equal(challenge.jads[0].npc.hp, 700);
  assert.equal(challenge.jads[0].npc.customisation.name, 'Unbound JalTok-Jad');
  const creatures = () => challenge.spawned.filter((npc) => !challenge.jads.some((jad) => jad.npc === npc)).length;
  assert.equal(creatures(), 4, 'four Jal-MejRah with the Jads');
  const last = challenge.jads[5].npc;
  last.hp = 100;
  for (const { npc } of challenge.jads.slice(0, 5)) npc.hp = 0;
  tick(challenge);
  assert.equal(last.hp, 700, 'the fifth death heals the last Jad');
  assert.equal(last.override.attackSpeed, 4);
  atCycle(Common.cycle() + 6, () => tick(challenge));
  assert.ok(creatures() > 5 + 4, 'each death brings a wave after six ticks');
  player.messages = [];
  events.length = 0;
  last.hp = 0;
  tick(challenge);
  wonFor(challenge, 5);
  assert.equal(player.messages[0], "Your completion count for TzHaar-Ket-Rak's League-Only Challenge is: <col=ff0000>1</col>.");
  assert.deepEqual(events.filter(([name]) => name === 'tzhaar-ket-rak:challenge-completed').map(([, e]) => e.number), [8]);
  assert.equal(challenge.result.tokkul, Common.data.rewards[5]);
  Challenge.end(player);
});

// rsprox237/1161:26980 initial wave,27070 death ->27076 ImKot,27160 ->27166 Xil.
test('Leagues-only waves use recorded corners, small ImKots and six-tick delays, cancelled on exit', () => {
  const player = fakePlayer({ zuk: true });
  setCompleted(player, Common.SIX);
  const challenge = atCycle(1000, () => begin(player, Common.SPECIAL));
  const waveNpcs = () => challenge.spawned.filter((npc) => npc.getId() !== Common.ids.npcs.jad && npc.getId() !== Common.ids.npcs.healer);
  const geometry = (npcs) => npcs.map((npc) => [npc.getId(), npc.tile.getX(), npc.tile.getY(), npc.face]);
  assert.deepEqual(geometry(waveNpcs()), [[7692,2274,5347,6],[7692,2267,5347,6],[7692,2267,5339,6],[7692,2274,5339,6]]);
  const expected = [
    [[12594,2274,5347,5],[12594,2267,5347,7],[12594,2267,5339,2],[12594,2274,5339,0]],
    [[7698,2274,5349,5],[7698,2266,5349,7],[7698,2266,5335,2],[7698,2274,5335,0]],
    [[12594,2274,5347,5],[12594,2267,5347,7],[12594,2267,5339,2],[12594,2274,5339,0]],
    [[7699,2274,5349,5],[7698,2265,5349,7],[7699,2265,5334,2],[7698,2274,5334,0]],
    [[12594,2274,5347,5],[12594,2267,5347,7],[12594,2267,5339,2],[12594,2274,5339,0]],
  ];
  expected.forEach((wave, index) => {
    const death = 1010 + index * 20;
    challenge.jads[0].npc.hp = 0;
    atCycle(death, () => tick(challenge));
    atCycle(death + 5, () => tick(challenge));
    assert.equal(waveNpcs().length, 4 + index * 4, 'no immediate or early wave');
    atCycle(death + 6, () => tick(challenge));
    assert.deepEqual(geometry(waveNpcs().slice(-4)), wave);
  });
  Challenge.end(player);
  // rsprox 237/1001311: a wave stands about 20 ticks before it engages.
  const held = atCycle(2000, () => begin(player, Common.SPECIAL));
  const [first] = held.holding;
  const due = first.at;
  assert.equal(due - held.startTick, 20);
  assert.equal(first.npc.target ?? null, null);
  assert.equal(held.area.npcAggression(held.player, first.npc), false, 'engine aggression is vetoed while held');
  assert.equal(held.area.npcAggression(held.player, held.jads[0].npc), null, 'a Jad is left to the default rule');
  atCycle(due - 1, () => tick(held));
  assert.equal(first.npc.target ?? null, null);
  assert.equal(held.area.npcAggression(held.player, first.npc), false, 'still held a tick early');
  atCycle(due, () => tick(held));
  assert.equal(held.area.npcAggression(held.player, first.npc), null, 'free once the hold ends');
  assert.equal(first.npc.target, held.player);
  // Four down, then both survivors on one tick: the sixth is not revived.
  for (const { npc } of held.jads.slice(0, 4)) npc.hp = 0;
  atCycle(due + 1, () => tick(held));
  const dead = held.jads.map(({ npc }) => npc);
  for (const npc of dead) npc.hp = 0;
  atCycle(due + 2, () => tick(held));
  assert.deepEqual(dead.map((npc) => npc.hp), [0, 0]);
  Challenge.end(player);
  const next = atCycle(1200, () => begin(player, Common.SPECIAL));
  next.jads[0].npc.hp = 0;
  atCycle(1210, () => tick(next));
  assert.equal(next.waves.length, 1);
  Challenge.end(player);
  const count = spawned.length;
  atCycle(1220, () => tick(next));
  assert.equal(spawned.length, count, 'an exited challenge cannot spawn its pending wave');
  assert.deepEqual(next.waves, []);
});

// Wiki (TzHaar-Ket-Rak's Challenges): "In the Trailblazer Reloaded League, Raging Echoes League, and Demonic Pacts
// League ... completion of the Inferno was not required to access the third challenge and beyond".
test('in a league the third challenge and up need no Inferno, so the Sixth and the League-only Challenge can be reached', () => {
  const emit = Common.api.emitCustomEvent;
  Common.api.emitCustomEvent = (name, payload) => { if (name === 'league:profile') payload.league = 6; else emit.call(Common.api, name, payload); };
  try {
    const player = fakePlayer();
    setCompleted(player, 1);
    setCompleted(player, 2);
    assert.equal(player.attributes['inferno:completions'] ?? 0, 0, 'no Inferno done');
    assert.equal(Challenge.refusal(player, 3), null, 'the third is open to a league character');
    for (let n = 3; n <= Common.SIX; n++) setCompleted(player, n);
    assert.equal(Challenge.refusal(player, Common.SPECIAL), null, 'and the League-only Challenge after the Sixth');
  } finally {
    Common.api.emitCustomEvent = emit;
  }
  const outside = fakePlayer();
  setCompleted(outside, 1);
  setCompleted(outside, 2);
  assert.equal(Challenge.refusal(outside, 3), 'needZuk', 'outside a league it still needs the Inferno');
});

// The Wiki names Trailblazer Reloaded (4), Raging Echoes (5) and Demonic Pacts (6), not Shattered Relics (3).
test('only the leagues the Wiki names waive the Inferno and offer the League-only Challenge', () => {
  const emit = Common.api.emitCustomEvent;
  for (const [league, waived] of [[3, false], [4, true], [5, true], [6, true]]) {
    Common.api.emitCustomEvent = (name, payload) => { if (name === 'league:profile') payload.league = league; else emit.call(Common.api, name, payload); };
    try {
      const player = fakePlayer();
      setCompleted(player, 1);
      setCompleted(player, 2);
      assert.equal(Challenge.refusal(player, 3), waived ? null : 'needZuk', `league ${league}: the third`);
      for (let n = 3; n <= Common.SIX; n++) setCompleted(player, n);
      Dialogue.openMenu(player);
      assert.equal(player.scripts.at(-1)[3].includes('League-only'), waived, `league ${league}: the League-only Challenge in the menu`);
    } finally {
      Common.api.emitCustomEvent = emit;
    }
  }
});

test('in a league the second completed without TzKal-Zuk still says the third needs the Inferno, and the third is open', () => {
  const emit = Common.api.emitCustomEvent;
  Common.api.emitCustomEvent = (name, payload) => { if (name === 'league:profile') payload.league = 6; else emit.call(Common.api, name, payload); };
  try {
    const player = fakePlayer();
    setCompleted(player, 1);
    const challenge = begin(player, 2);
    player.messages = [];
    spawned.forEach((npc) => { npc.hp = 0; });
    tick(challenge);
    wonFor(challenge, 5);
    assert.ok(player.messages.includes("You need to complete the Inferno to unlock TzHaar-Ket-Rak's Third Challenge."), player.messages.join(' | '));
    assert.equal(challenge.result.unlocked, false, 'his line leaves out the new challenge');
    assert.equal(Challenge.refusal(player, 3), null, 'it can be entered all the same');
    Challenge.end(player);
  } finally {
    Common.api.emitCustomEvent = emit;
  }
});

function inLeague(league, action) {
  const emit = Common.api.emitCustomEvent;
  Common.api.emitCustomEvent = (name, payload) => { if (name === 'league:profile') payload.league = league; else emit.call(Common.api, name, payload); };
  try { return action(); } finally { Common.api.emitCustomEvent = emit; }
}

test('the menu greys the challenges the player cannot enter, and a pick of one is refused', () => {
  const plain = (n) => `TzHaar-Ket-Rak's ${Common.data.ordinals[n - 1]} Challenge`;
  const menu = (player) => { Dialogue.openMenu(player); return player.scripts.at(-1)[3]; };
  const from = (open) => [1, 2, 3, 4, 5, 6].map((n) => (n <= open ? plain(n) : `<col=5f5f5f>${plain(n)}</col>`)).concat('(Cancel)').join('|');
  const pick = (player, number) => {
    events = [];
    Dialogue.chooseOption({ player, groupId: Common.ids.menu, childId: 3, slot: number - 1, handled: false });
    assert.equal(Challenge.challengeOf(player), null, 'not entered');
    assert.deepEqual(player.messages, []);
    return said();
  };
  // rsprox 237/01141, ticks 12462, 12601 and 12955.
  inLeague(6, () => {
    const player = fakePlayer();
    assert.equal(menu(player), from(1));
    setCompleted(player, 1);
    assert.equal(menu(player), from(2));
    setCompleted(player, 2);
    assert.equal(menu(player), from(3), 'the third needs no Inferno in a league');
    assert.deepEqual(pick(player, 4), [Dialogue.VARIANT.needPrevious]);
  });
  const outside = fakePlayer();
  setCompleted(outside, 1, 2);
  assert.equal(menu(outside), from(2), 'outside a league the third waits for TzKal-Zuk');
  assert.deepEqual(pick(outside, 3), [Dialogue.VARIANT.needZuk]);
  outside.attributes['inferno:completions'] = 1;
  assert.equal(menu(outside), from(3));
});

test("a league's first sixth unlocks the Infinite and the League-only Challenge", () => {
  const unlockedLine = "You've unlocked TzHaar-Ket-Rak's Infinite & League-Only Challenge.";
  const finish = (player) => {
    events = [];
    const challenge = begin(player, 6);
    player.messages = [];
    challenge.jads.forEach((entry) => { entry.npc.hp = 0; });
    tick(challenge);
    wonFor(challenge, 5);
    wonFor(challenge, 3);
    flush();
    const line = { player, definition: { getName: () => 'TzHaar-Ket-Rak' }, text: 'Challenge complete. Have some TokKul. Now, a new challenge awaits.' };
    Dialogue.fillLine(line);
    return { variants: said(), line: line.text };
  };
  const ready = (options) => { const player = fakePlayer(options); setCompleted(player, 1, 2, 3, 4, 5); return player; };
  inLeague(6, () => {
    // rsprox 227/910409: this win unlocks the metamorphosis too.
    const player = ready();
    assert.deepEqual(finish(player).variants, [Dialogue.VARIANT.sixthFirst]);
    assert.equal(player.messages[2], unlockedLine, 'after the count and the duration');
    for (const number of [Common.INFINITE, Common.SPECIAL]) assert.equal(Challenge.refusal(player, number), null, `${number} is open`);
    Dialogue.openMenu(player);
    assert.deepEqual(player.scripts.at(-1)[3].split('|').slice(6), ["TzHarr-Ket-Rak's Infinite Challenge", "TzHarr-Ket-Rak's League-only Challenge", '(Cancel)']);
    assert.deepEqual(finish(player).variants, [Dialogue.VARIANT.sixthAgain]);
    assert.ok(!player.messages.includes(unlockedLine), 'once');

    // rsprox 227/01757 and 237/01161: the metamorphosis was unlocked before.
    const had = ready();
    had.attributes[Common.PET_UNLOCK_ATTRIBUTE] = true;
    assert.deepEqual(finish(had), { variants: [Dialogue.VARIANT.completed], line: 'Challenge complete. Have some TokKul. Now, a new challenge awaits.' });
    assert.ok(had.messages.includes(unlockedLine));
  });
  const outside = ready({ zuk: true });
  assert.deepEqual(finish(outside).variants, [Dialogue.VARIANT.sixthFirst]);
  assert.ok(!outside.messages.some((message) => message.includes('unlocked')), 'nothing recorded outside a league');
});
