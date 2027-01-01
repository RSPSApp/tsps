// Run after `yarn build`: node --test tests/gemstone-crab.test.cjs
const assert = require("node:assert/strict");
const { test, before, beforeEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { Location } = require("../dist/game/model/Location");
const { Skill } = require("../dist/game/model/Skill");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { CombatType } = require("../dist/game/content/combat/CombatType");
const { CombatFactory, CanAttackResponse } = require("../dist/game/content/combat/CombatFactory");
const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
const { HitMask } = require("../dist/game/content/combat/hit/HitMask");
const { Mobile } = require("../dist/game/entity/impl/Mobile");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");

before(() => CachePipeline.initialize());

const CRAB = 14779;
const SHELL = 14780;

/** A plugin NPC: records what the plugin does to it. */
function fakeNpc(id, x, y, z) {
  const npc = {
    id, location: new Location(x, y, z), hitpoints: 0, animations: [], graphics: [], removed: false,
    getId: () => id,
    getLocation: () => npc.location,
    setScriptedMovement(value) { npc.scripted = value; },
    setHitpointsLocked(value) { npc.locked = value; },
    setUntargetable(value) { npc.untargetable = value; },
    getCombat: () => ({ getHitQueue: () => ({ holdIncomingFor(ticks) { npc.held = ticks; } }) }),
    setDisplayedHealth(value) { npc.shown = value; },
    setMaxHitpoints(value) { npc.max = value; },
    setHitpoints(value) { npc.hitpoints = value; },
    getHitpoints: () => npc.hitpoints,
    setHealthBar(bar) { npc.bar = bar; },
    setCombatXpMultiplier(value) { npc.xp = value; },
    performAnimation(animation) { npc.animations.push(animation.getId()); },
    performGraphic(graphic) { npc.graphics.push(graphic.getId()); },
    setPositionToFace() {},
  };
  return npc;
}

const spawned = [];
const hooks = { npc: [], objects: {}, zonesEnter: [], zonesExit: [], dealt: [], login: [], logout: [], commands: {}, persisted: new Map() };
const GemstoneCrab = require("../plugins/bosses/GemstoneCrab.plugin");
// The HUD is the BossHud plugin's, reached through custom events.
const customHandlers = new Map();
const events = {
  core: require("../dist/plugins/PluginManager").PluginManager.getCoreApi(),
  onCustomEvent: (name, handler) => customHandlers.set(name, [...(customHandlers.get(name) ?? []), handler]),
  emitCustomEvent: (name, payload) => { for (const handler of customHandlers.get(name) ?? []) handler(payload); },
  onPlayerLogout() {},
};
require("../plugins/interface/BossHud.plugin").register(events);
GemstoneCrab.register({
  emitCustomEvent: events.emitCustomEvent,
  getItemOnGroundManager: () => ({ registerNonGlobals() {} }),
  persistAttribute: (key, defaultValue) => {
    hooks.persisted.set(key, defaultValue);
    PlayerSave.persistAttribute(key, defaultValue);
  },
  onServerStartup() {},
  onPlayerLogin: (handler) => hooks.login.push(handler),
  onPlayerLogout: (handler) => hooks.logout.push(handler),
  onPlayerDealtDamage: (handler) => hooks.dealt.push(handler),
  onNpcInteraction: (npc, actions) => { if (!actions) hooks.npc.push(npc); }, // Ru Merald's options are registered by name
  onNpcDialogueCondition() {},
  onObjectInteraction: (name, actions) => { hooks.objects[name] = actions; },
  onCustomEvent: (name, handler) => { hooks.events = { ...hooks.events, [name]: handler }; },
  onZoneEnter: (zone, handler) => hooks.zonesEnter.push({ zone, handler }),
  onZoneExit: (zone, handler) => hooks.zonesExit.push({ zone, handler }),
  registerCommand: (name, handler) => { hooks.commands[name] = handler; },
  spawnNpc: ({ id, x, y, z }) => { const npc = fakeNpc(id, x, y, z); spawned.push(npc); return npc; },
  removeNpc: (npc) => { npc.removed = true; },
});
const { state, tick, attack, inReach, rollGem, spawnCrab, topDealers, SPOTS } = GemstoneCrab._test;

function player(name, x, y, z = 0) {
  const messages = [];
  const varbits = new Map();
  const attrs = new Map();
  const items = [];
  const scripts = [];
  const hidden = new Map();
  return {
    messages, varbits, attrs, items, scripts, hidden, location: new Location(x, y, z),
    getUsername: () => name,
    getLocation() { return this.location; },
    getHitpoints: () => 99,
    isRegistered: () => true,
    getAttribute: (key) => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    sendMessage: (message) => messages.push(message),
    getPacketSender() {
      const sender = {
        sendVarbit: (id, value) => { varbits.set(id, value); return sender; },
        sendConfig: (id, value) => { varbits.set(`varp${id}`, value); return sender; },
        sendInterfaceScript: (id, args = []) => { scripts.push([id, args]); return sender; },
        sendInterfaceDisplayState: (uid, hide) => { hidden.set(uid, hide); return sender; },
        sendInterfaceColour: () => sender,
      };
      return sender;
    },
    getInventory: () => ({ isFull: () => false, addItem: (item) => items.push(item.getId()), contains: () => false }),
    getEquipment: () => ({ get: () => null, getItems: () => new Array(14).fill(null) }),
    getSkillManager: () => ({ getCurrentLevel: () => 99, getMaxLevel: () => 99 }),
    performAnimation() {},
  };
}

function withRandom(value, run) {
  const random = Math.random;
  Math.random = typeof value === "function" ? value : () => value;
  try {
    return run();
  } finally {
    Math.random = random;
  }
}

beforeEach(() => {
  spawned.length = 0;
  if (state.shell) state.shell.expiresAt = state.tick;
  if (state.shell) tick();
  Object.assign(state, { tick: 0, spot: -1, nextSpot: -1, crab: null, shell: null, burrow: null, damage: new Map() });
});

// Multi-combat at the mines, from where the live multiway indicator (varp 1021 bit 5) turns on in recordings
// 1098, 1102, 1156 and 3275 (see the _description of each zone in world.json).
function realPlayer(name, x, y) {
  const real = new Player(null);
  real.setUsername(name);
  const sender = new Proxy({ getVarbit: () => 0, getVarp: () => 0 }, { get: (object, key) => object[key] ?? (() => sender) });
  real.getPacketSender = () => sender;
  real.getSession = () => ({ sendClientPacket: () => true, processPackets: () => {} });
  real.setLocation(new Location(x, y, 0));
  real.setRegistered(true);
  real.setNeedsPlacement(false);
  AreaManager.process(real);
  return real;
}

test("the multi icon is on inside each Gemstone Crab mine and off just south of the north mine", () => {
  const mines = { north: [1267, 3162], east: [1352, 3115], south: [1242, 3042] };
  for (const [mine, [x, y]] of Object.entries(mines)) {
    assert.equal(AreaManager.inMulti(realPlayer(mine, x, y)), true, mine + " mine");
  }
  // The north mine's south edge: on at y 3162, off at y 3161 (rsprox 1098 ticks 8013 and 26837).
  assert.equal(AreaManager.inMulti(realPlayer("edge", 1274, 3161)), false);
  assert.equal(AreaManager.inMulti(realPlayer("edge", 1274, 3162)), true);
});

test("a second player can attack the crab at each mine while the first is fighting it", () => {
  const mines = { north: [1271, 3171], east: [1351, 3110], south: [1238, 3041] };
  for (const [mine, [x, y]] of Object.entries(mines)) {
    const crab = NPC.create(CRAB, new Location(x, y, 0));
    crab.isRegistered = () => true;
    crab.setNeedsPlacement(false);
    AreaManager.process(crab);
    const first = realPlayer("first-" + mine, x + 1, y + 1);
    const second = realPlayer("second-" + mine, x - 1, y + 1);
    crab.getCombat().setUnderAttack(first);
    assert.equal(CombatFactory.canAttackPermission(second, crab, true), CanAttackResponse.CAN_ATTACK, mine);
  }
});

test("the crab rises with its time as its hitpoints, burrows, leaves its shell and rises elsewhere", () => {
  withRandom(0, () => spawnCrab());
  const crab = state.crab;
  assert.equal(crab.id, CRAB);
  assert.deepEqual([crab.location.getX(), crab.location.getY()], SPOTS[state.spot].crab);
  assert.equal(crab.locked, true, "hits never lower its hitpoints");
  assert.equal(crab.scripted, true, "core combat doesn't move it or attack with it");
  assert.equal(state.lifetime, 902, "its lifetime lower bound (captured rev 243 basehp=902)");
  assert.deepEqual([crab.hitpoints, crab.max], [300, 300], "what a ruby bolt counts");
  assert.deepEqual(crab.shown, { current: 120, max: 120, bar: { id: 20, width: 120 } }, "it rises with its bar full");
  assert.equal(crab.xp, undefined, "its -12.5% comes from npc-combat-xp-bonuses.json, not the plugin");
  assert.deepEqual(crab.animations, [12481]);
  assert.deepEqual(crab.graphics, [3454], "it rises with vfx_crab_boss_death");

  tick();
  assert.equal(crab.shown.current, 119, "a tick of its time gone");
  assert.equal(crab.hitpoints, 300);
  assert.notEqual(crab.untargetable, true);
  const firstSpot = state.spot;
  for (let t = 0; t < 901; t++) tick();
  assert.deepEqual(crab.animations.slice(-1), [12482], "it burrows when its time is up");
  assert.deepEqual(crab.graphics.slice(-1), [3454]);
  assert.equal(crab.shown.current, 0, "its bar empty");
  assert.equal(crab.hitpoints, 300, "never 0, which would kill it (a death, drops, a respawn)");
  assert.equal(crab.untargetable, true, "out of everyone's reach");
  assert.equal(crab.held, 29, "and later splats wait past its going");
  for (let t = 0; t < 2; t++) tick();
  assert.equal(state.shell.blocker.getId(), 32740, "its blocking loc goes down 2 ticks in");
  assert.equal(state.shell.npc, null);
  for (let t = 0; t < 2; t++) tick();
  assert.equal(crab.removed, true);
  const shell = state.shell.npc;
  assert.equal(shell.id, SHELL, "its shell is left where it was, 4 ticks in");
  assert.deepEqual(shell.graphics, [3452]);

  withRandom(0.99, () => { for (let t = 0; t < 25; t++) tick(); });
  assert.notEqual(state.crab, null, "the crab rose again 29 ticks after burrowing");
  assert.notEqual(state.spot, firstSpot, "at another mine");
  assert.equal(state.shell.npc, shell, "while the shell stays");

  for (let t = 0; t < 121; t++) tick();
  assert.deepEqual(shell.animations, [12484], "the shell crumbles over its last 4 ticks");
  for (let t = 0; t < 4; t++) tick();
  assert.equal(shell.removed, true);
  assert.equal(state.shell, null);
});

test("its bar and HUD count down to 9, then show 5 for four ticks and 0 for the last four, as recorded", () => {
  withRandom(0, () => spawnCrab());
  const [x, y] = SPOTS[state.spot].crab;
  const zone = (list) => list.find(({ zone }) => zone.minX <= x && x <= zone.maxX && zone.minY <= y && y <= zone.maxY);
  const p = player("p", x - 3, y); // out of its reach
  zone(hooks.zonesEnter).handler({ player: p });
  const { crab } = state;
  state.endsAt = state.tick + 13;
  const shown = [];
  while (!state.burrow) {
    tick();
    if (!state.burrow) shown.push([crab.shown.current, p.varbits.get(6099)]);
    assert.ok(crab.hitpoints > 0, "still up, and hits still count");
  }
  // The bar's fill, of 120, is 1 + floor(time x 119 / lifetime) in every recorded one: 2 for 8 of 902 and up.
  assert.deepEqual(shown, [[2, 12], [2, 11], [2, 10], [2, 9], [1, 5], [1, 5], [1, 5], [1, 5], [0, 0], [0, 0], [0, 0], [0, 0]]);
  assert.deepEqual([crab.shown.max, crab.shown.bar], [120, { id: 20, width: 120 }]);
  assert.equal(p.varbits.get(6099), 0);
  zone(hooks.zonesExit).handler({ player: p });
});

test("it reaches players beside or under its 5x5, but not on its centre tile", () => {
  withRandom(0, () => spawnCrab());
  const [x, y] = SPOTS[state.spot].crab;
  assert.equal(inReach(player("a", x - 1, y)), true, "beside");
  assert.equal(inReach(player("b", x + 1, y + 1)), true, "under");
  assert.equal(inReach(player("c", x + 2, y + 2)), false, "the centre tile is safe");
  assert.equal(inReach(player("d", x - 2, y)), false, "two away");
  assert.equal(inReach(player("e", x, y, 1)), false, "another level");
});

test("it hits every player on the side its target stands on, and no one else", () => {
  withRandom(0, () => spawnCrab());
  const [x, y] = SPOTS[state.spot].crab;
  const at = (name, dx, dy) => {
    const p = player(name, x + dx, y + dy);
    p.hits = 0;
    p.getCombat = () => ({ getHitQueue: () => ({ addPendingDamage: () => { p.hits++; } }) });
    hooks.zonesEnter.find(({ zone }) => zone.minX <= x && x <= zone.maxX && zone.minY <= y && y <= zone.maxY).handler({ player: p });
    return p;
  };
  const west = at("west", -1, 2);
  const westCorner = at("west corner", -1, -1);
  const westUnder = at("west, under it", 0, 3);
  const east = at("east", 5, 2);
  const north = at("north", 2, 5);
  const centre = at("centre", 2, 2);
  state.attack.target = west;
  state.attack.holdUntil = state.tick + 100;
  attack();
  assert.deepEqual(
    [west, westCorner, westUnder, east, north, centre].map((p) => p.hits),
    [1, 1, 1, 0, 0, 0],
    "the west side, its corners and under it; not east, north or the centre tile",
  );
  for (const p of [west, westCorner, westUnder, east, north, centre]) {
    hooks.zonesExit.find(({ zone }) => zone.minX <= x && x <= zone.maxX && zone.minY <= y && y <= zone.maxY).handler({ player: p });
  }
});

test("the 16 top damage dealers may mine the shell, once each, for three gems", () => {
  withRandom(0, () => spawnCrab());
  const crab = state.crab;
  const players = Array.from({ length: 18 }, (_, i) => player(`p${i}`, 0, 0));
  players.forEach((p, i) => hooks.dealt.forEach((handler) => handler({ player: p, target: crab, hit: { getTotalDamage: () => i + 1 } })));
  assert.deepEqual(topDealers().slice(0, 3), ["p17", "p16", "p15"]);
  assert.equal(topDealers().length, 16);

  state.endsAt = state.tick;
  for (let t = 0; t < 5; t++) tick();
  const shell = state.shell.npc;
  const mine = (p) => hooks.npc.forEach((handler) => handler({ player: p, npc: shell, clickType: 1 }));

  mine(players[0]);
  assert.equal(players[0].messages.at(-1), "Your understanding of the gemstone crab is not great enough to mine its shell.");
  const top = players[17];
  const pickaxe = require("../plugins/skills/Mining.plugin").PICKAXES.find((entry) => entry.requiredLevel === 1);
  top.getInventory = () => ({
    isFull: () => false,
    addItem: (item) => top.items.push(item.getId()),
    contains: (id) => id === pickaxe.id,
    getItems: () => [{ getId: () => pickaxe.id, getAmount: () => 1 }],
  });
  mine(top);
  assert.equal(top.messages.at(-1), "You swing your pick at the crab shell.");
  for (let t = 0; t < 4; t++) TaskManager.process();
  assert.equal(top.items.length, 3, "three uncut gems");
  assert.match(top.messages.at(-1), /^You mine an uncut [a-z ]+ from the crab shell\.$/);
  mine(top);
  assert.equal(top.messages.at(-1), "You have already taken your share of this crab's shell.");
});

test("logging out once it has burrowed loses the right to mine its shell", () => {
  const mine = (p) => hooks.npc.forEach((handler) => handler({ player: p, npc: state.shell.npc, clickType: 1 }));
  const burrowed = (leave) => {
    withRandom(0, () => spawnCrab());
    const names = ["stays", "leaves"];
    const players = names.map((name) => player(name, 0, 0));
    for (const p of players) hooks.dealt.forEach((handler) => handler({ player: p, target: state.crab, hit: { getTotalDamage: () => 5 } }));
    state.endsAt = state.tick;
    for (let t = 0; t < 5; t++) {
      if (t === leave) hooks.logout.forEach((handler) => handler({ player: players[1] }));
      tick();
    }
    if (leave === 5) hooks.logout.forEach((handler) => handler({ player: players[1] }));
    players.forEach(mine);
    return players.map((p) => p.messages.at(-1));
  };
  const refused = "Your understanding of the gemstone crab is not great enough to mine its shell.";
  for (const leave of [1, 3, 5]) {
    const [stays, leaves] = burrowed(leave);
    assert.notEqual(stays, refused);
    assert.equal(leaves, refused, `${leave} ticks in`);
    state.shell.expiresAt = state.tick;
    tick();
    Object.assign(state, { crab: null, burrow: null, damage: new Map() });
  }
});

test("the burrow messages go to the players at its mine, not the whole world", () => {
  withRandom(0, () => spawnCrab());
  const [x, y] = SPOTS[state.spot].crab;
  const zone = (list) => list.find(({ zone }) => zone.minX <= x && x <= zone.maxX && zone.minY <= y && y <= zone.maxY);
  const here = player("here", x - 1, y);
  const edgeville = player("edgeville", 3093, 3493);
  zone(hooks.zonesEnter).handler({ player: here });
  const witnessed = [];
  events.onCustomEvent("gemstone-crab:burrowed", (event) => witnessed.push(event.player));
  state.damage.set("here", 5);
  state.endsAt = state.tick;
  withRandom(0.99, () => { for (let t = 0; t < 3; t++) tick(); });
  assert.ok(here.messages.includes("The gemstone crab burrows away, leaving a piece of its shell behind."));
  assert.ok(here.messages.includes("The top crab crusher was here!"));
  assert.deepEqual(edgeville.messages, [], "nothing for a player elsewhere");
  assert.deepEqual(witnessed, [here], "gemstone-crab:burrowed for those at its mine (a league's task)");
  zone(hooks.zonesExit).handler({ player: here });
});

test("leaving its mine fades the HUD out (script 2889 with its 14 components) and then hides it", () => {
  withRandom(0, () => spawnCrab());
  const [x, y] = SPOTS[state.spot].crab;
  const zone = (list) => list.find(({ zone }) => zone.minX <= x && x <= zone.maxX && zone.minY <= y && y <= zone.maxY);
  const p = player("p", x - 1, y);
  zone(hooks.zonesEnter).handler({ player: p });
  const HP = (303 << 16) | 5;
  assert.deepEqual(p.scripts.slice(-2).map(([id, args]) => [id, args.length, args.at(-1)]), [[2376, 19, (303 << 16) | 3], [2887, 15, 254]],
    "opened, then faded back in (an earlier fade-out leaves the bar transparent), as captured");
  assert.equal(p.varbits.get("varp1683"), 14779, "shown on arrival (the crab)");
  zone(hooks.zonesExit).handler({ player: p });
  const [id, args] = p.scripts.at(-1);
  assert.equal(id, 2889);
  assert.equal(args.length, 15, "14 components and a transparency");
  assert.equal(args[0], HP);
  for (let t = 0; t < 3; t++) TaskManager.process();
  assert.equal(p.hidden.get(HP), true, "hidden once faded");
  assert.equal(p.varbits.get("varp1683"), -1);
});

test("a shell roll is uncut dragonstone 1 in 500, else a gem by its weight out of 32", () => {
  assert.equal(withRandom(0, () => rollGem()), 1631, "uncut dragonstone");
  const rolls = [0.5, 0];
  assert.equal(withRandom(() => rolls.shift(), () => rollGem()), 1625, "uncut opal, first on the table");
  const last = [0.5, 31.5 / 32];
  assert.equal(withRandom(() => last.shift(), () => rollGem()), 1617, "uncut diamond, 1/32");
});

test("a hitpoints-locked NPC shows a hit's damage but keeps its hitpoints", () => {
  const npc = Object.create(Mobile.prototype);
  let hitpoints = 75;
  Object.assign(npc, {
    isNpc: () => true,
    isPlayer: () => false,
    getAsNpc: () => ({ isHitpointsLocked: () => true }),
    getHitpoints: () => hitpoints,
    setHitpoints: (value) => { hitpoints = value; },
  });
  const hit = npc.decrementHealth(new HitDamage(200, HitMask.RED));
  assert.equal(hit.getDamage(), 200, "the hitsplat shows the full hit");
  assert.equal(hitpoints, 75);
});

test("combat XP against an NPC is scaled by its multiplier (the crab's 3.5 per damage)", () => {
  const xp = [];
  const attacker = { getSkillManager: () => ({ addExperience: (skill, amount) => xp.push([skill.getName(), amount]) }) };
  const crab = { isNpc: () => true, getAsNpc: () => ({ getCombatXpMultiplier: () => 0.875 }) };
  const hit = {
    getTotalDamage: () => 12,
    getSkills: () => [Skill.STRENGTH.getIndex()],
    getCombatType: () => CombatType.MELEE,
    getTarget: () => crab,
  };
  CombatFactory.rewardExp(attacker, hit);
  assert.deepEqual(xp, [["Hitpoints", 14], ["Strength", 42]], "12 damage: 14 Hitpoints, 42 Strength (3.5 each)");
});

test("the next mine is one draw among the others: a constant Math.random never loops (a test pinning it once hung the burrow)", (t) => {
  const { pickSpot } = GemstoneCrab._test;
  for (const value of [0, 0.5, 0.999999]) {
    t.mock.method(Math, "random", () => value);
    for (let not = 0; not < SPOTS.length; not++) {
      const spot = pickSpot(not);
      assert.notEqual(spot, not, `random ${value}, not ${not}`);
      assert.ok(spot >= 0 && spot < SPOTS.length);
    }
    t.mock.restoreAll();
  }
});

test("Mine 2 cave crawl lands at captured (1352, 3122), lifetime spans [902, 1100], and varp 4825 persists across save/load", (t) => {
  assert.deepEqual(SPOTS[1].exit, [1352, 3122], "Mine 2 exit matches rev 241/243 live captures");
  assert.equal(hooks.persisted.get("gemstone-crab:kills"), 0, "kill count attribute is registered for PlayerSave with default 0");

  withRandom(0, () => spawnCrab());
  assert.equal(state.lifetime, 902, "lifetime lower bound covers captured rev 243 basehp=902");
  withRandom(0.999999, () => spawnCrab());
  assert.equal(state.lifetime, 1100, "lifetime upper bound covers captured rev 241 basehp=1100");

  const { locate } = GemstoneCrab._test;
  state.spot = 1;
  const req = {};
  locate(req);
  assert.deepEqual(req.tile, [1352, 3122, 0]);

  const fresh = realPlayer("fresh", 1352, 3122);
  PlayerSave.applyAttributeDefaults(fresh);
  assert.equal(fresh.getAttribute("gemstone-crab:kills"), 0, "fresh player defaults to 0 kills");
  assert.equal(PlayerSave.fromPlayer(fresh).attributes["gemstone-crab:kills"], undefined, "default 0 is omitted from save");

  const { World } = require("../dist/game/World");
  const eligible = realPlayer("eligible", 1352, 3122);
  const sentConfigs = [];
  const baseSender = eligible.getPacketSender();
  eligible.getPacketSender = () => new Proxy(baseSender, {
    get: (target, key) => (key === "sendConfig" ? (id, value) => { sentConfigs.push([id, value]); return target; } : target[key]),
  });
  const bystander = player("bystander", 1352, 3122);
  t.mock.method(World, "getPlayerByName", (name) => (name === "eligible" ? eligible : name === "bystander" ? bystander : null));
  try {
    hooks.dealt.forEach((handler) => handler({ player: eligible, target: state.crab, hit: { getTotalDamage: () => 25 } }));
    state.endsAt = state.tick;
    for (let i = 0; i < 5; i++) tick();
    assert.equal(eligible.getAttribute("gemstone-crab:kills"), 1);
    assert.deepEqual(sentConfigs, [[4825, 1]], "varp 4825 increments at burrow + 4 for eligible players");
    assert.equal(bystander.varbits.get("varp4825"), undefined, "ineligible players do not increment varp 4825");

    const saved = PlayerSave.fromPlayer(eligible);
    assert.equal(saved.attributes["gemstone-crab:kills"], 1, "non-zero kill count is written to PlayerSave");
    const reloaded = realPlayer("eligible", 1352, 3122);
    saved.applyToPlayer(reloaded);
    assert.equal(reloaded.getAttribute("gemstone-crab:kills"), 1, "kill count survives save/load round trip");

    const loginConfigs = [];
    const reloadedSender = reloaded.getPacketSender();
    reloaded.getPacketSender = () => new Proxy(reloadedSender, {
      get: (target, key) => (key === "sendConfig" ? (id, value) => { loginConfigs.push([id, value]); return target; } : target[key]),
    });
    hooks.login.forEach((handler) => handler({ player: reloaded }));
    assert.deepEqual(loginConfigs, [[4825, 1]], "varp 4825 syncs persisted count on login");
  } finally {
    t.mock.restoreAll();
  }
});

test("a thrall's attack on the crab is cancelled, but on other NPCs it lands", () => {
  const handler = hooks.events?.["magic:thrall-attack"];
  assert.equal(typeof handler, "function", "the plugin answers magic:thrall-attack");
  const crab = fakeNpc(CRAB, 1271, 3171, 0);
  const onCrab = { target: crab, cancelled: false };
  handler(onCrab);
  assert.equal(onCrab.cancelled, true, "Wiki: thralls are unable to attack the Gemstone Crab");
  const onOther = { target: fakeNpc(1234, 1271, 3171, 0), cancelled: false };
  handler(onOther);
  assert.equal(onOther.cancelled, false, "other NPCs are untouched");
  const noTarget = { cancelled: false };
  handler(noTarget);
  assert.equal(noTarget.cancelled, false, "a missing target is left alone");
});
