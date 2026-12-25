// Run after `yarn build`: node --test tests/colosseum-echo-sol.test.cjs
// Raging Echoes' Echo Sol Heredit (docs/echo-bosses.md; plugins/minigames/colosseum/Echo.Colosseum.js): its profile, the
// Varlamore echo orb the Colosseum hands a Raging Echoes character, the question at the tunnel, the Wiki's three
// differences (pools every 3 ticks, healing totems per phase, crystals lining up with the player) and its loot.
const assert = require("node:assert/strict");
const path = require("path");
const { test, before, afterEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { GameConstants } = require("../dist/game/GameConstants");
const { Location } = require("../dist/game/model/Location");
const { Item } = require("../dist/game/model/Item");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

let core;
const hooks = {};
const custom = {};
const prompts = [];
const emitted = [];
const RAGING_ECHOES = 5;
const DEMONIC_PACTS = 6;
const realRandom = Math.random;
let Actors;
let Loot;
let EchoOrbs;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  core = PluginManager.getCoreApi();
  GameConstants.setWorldProfile("league");
  const lists = {};
  const on = (name) => (handler) => {
    (lists[name] ??= []).push(handler);
    hooks[name] = (event) => {
      let result;
      for (const attached of lists[name]) {
        const answer = attached(event);
        if (answer !== undefined) result = answer;
      }
      return result;
    };
  };
  const api = new Proxy({
    core,
    persistAttribute() {},
    log() {},
    getPluginConfig: (key, fallback) => (key === "league:type" ? RAGING_ECHOES : fallback),
    setWorldProfile: (profile) => GameConstants.setWorldProfile(profile),
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    registerCommand: (name, handler) => (hooks[`command:${name}`] = handler),
    registerRunEnergyDrainModifier() {},
    onInterfaceActionButton() {},
    onCustomEvent: (name, handler) => (custom[name] = (custom[name] ?? []).concat(handler)),
    emitCustomEvent: emit,
    sendMultiChatboxPrompt: (player, title, ...pairs) => {
      prompts.push({ player, title, pairs });
      return true;
    },
  }, { get: (target, key) => (key in target ? target[key] : on(String(key))) });
  require("../plugins/modes/Base.LeagueMode").register(api);
  require("../plugins/modes/Points.LeagueMode").register(api);
  require("../plugins/modes/Relics.LeagueMode").register(api);
  Actors = require("../plugins/modes/echobosses/Actors.EchoBosses");
  Loot = require("../plugins/modes/echobosses/Loot.EchoBosses");
  Actors.attach(api);
  Loot.attach(api);
  EchoOrbs = require("../plugins/modes/league/EchoOrbs.LeagueMode");
  require("../plugins/minigames/colosseum/Shared.Colosseum").bind(api);
});

afterEach(() => {
  Math.random = realRandom;
  prompts.length = 0;
  emitted.length = 0;
});

function emit(name, payload) {
  emitted.push([name, payload]);
  for (const handler of custom[name] ?? []) handler(payload);
  return payload;
}

function character(name, profile = "league", leagueType = RAGING_ECHOES) {
  const player = new Player(null);
  player.setUsername(name);
  player.setProfile(profile);
  player.setLocation(new Location(1825, 3103, 0));
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.messages = [];
  player.sendMessage = (text) => player.messages.push(text);
  if (profile === "league") player.setAttribute("league:type", leagueType);
  hooks.onPlayerLogin({ player, username: name, isNewAccount: false, profile });
  return player;
}

const ids = () => core.ItemIdentifiers;

test("Sol (Echo) is the normal Sol with the Wiki's Echo profile: 1,725 hitpoints, level 1953, its stats", () => {
  const npc = core.NPC.create(12821, new Location(1823, 3108, 0));
  assert.ok(Actors.dress(npc, "sol-heredit", "boss", true));
  assert.equal(npc.getMaxHitpoints(), 1725);
  assert.equal(npc.getHitpoints(), 1725);
  const definition = npc.getCurrentDefinition();
  assert.deepEqual(definition.getStats().slice(0, 5), [350, 400, 220, 350, 300], "Attack, Strength, Defence, Ranged, Magic");
  assert.equal(definition.getMaxHit(), 44);
  assert.equal(definition.getAttackSpeed(), 4);
  assert.deepEqual(npc.getTypeCustomisationForUpdate(), { name: "Sol Heredit (Echo)", combatLevel: 1953 });
  assert.equal(core.NpcDefinition.forId(12821).getHitpoints() !== 1725, true, "the normal Sol's definition is untouched");
});

test("the Echo's equipment: sunlight spear 1/5 (the 10th kill guarantees), sunlit bracers 1/7 (the 14th)", () => {
  const roll = (kills, received = {}, random = () => 0.99) => Loot.rollUniques("sol-heredit", kills, received, random, RAGING_ECHOES).map((drop) => drop.itemId);
  assert.deepEqual(roll(9), []);
  assert.deepEqual(roll(10), [ids().SUNLIGHT_SPEAR], "the 10th kill");
  assert.deepEqual(roll(14), [ids().SUNLIGHT_SPEAR, ids().SUNLIT_BRACERS], "the 14th kill gives both a player without them");
  assert.deepEqual(roll(14, { [`sol-heredit:${ids().SUNLIGHT_SPEAR}`]: true }), [ids().SUNLIT_BRACERS]);
  assert.deepEqual(roll(1, {}, () => 0.99 / 5), [ids().SUNLIGHT_SPEAR], "1 in 5");
  assert.deepEqual(roll(1, {}, () => 1.5 / 5), []);
  assert.deepEqual(roll(1, {}, () => 0.99 / 7).includes(ids().SUNLIT_BRACERS), true, "1 in 7");
});

test("completing the Colosseum hands a Raging Echoes character the Varlamore echo orb, and nobody else", () => {
  const drops = (player) => emit("colosseum:victory-drops", { player, source: "Fortis Colosseum", drops: [] }).drops;
  const echoes = character("orb-echoes");
  const orbs = drops(echoes);
  assert.deepEqual(orbs.map((drop) => drop.itemId), [ids().VARLAMORE_ECHO_ORB], "guaranteed, every completion");
  assert.deepEqual(drops(echoes).map((drop) => drop.itemId), [ids().VARLAMORE_ECHO_ORB], "and again");
  assert.deepEqual(drops(character("orb-pacts", "league", DEMONIC_PACTS)), [], "Demonic Pacts' Varlamore orb is Amoxliatl's");
  assert.deepEqual(drops(character("orb-main", "main")), []);
  assert.deepEqual(emit("colosseum:victory-drops", { player: echoes, source: "Somewhere else", drops: [] }).drops, []);
});

test("the tunnel asks Raging Echoes characters carrying the orb; Yes starts the Echo, No enters as usual", () => {
  const player = character("orb-entry");
  player.getInventory().add(new Item(ids().VARLAMORE_ECHO_ORB, 1), false);
  let entered = 0;
  const entry = emit("echo-boss:entry", { player, boss: "sol-heredit", enter: () => entered++, handled: false });
  assert.equal(entry.handled, true);
  assert.equal(prompts.at(-1).title, "Fight the Raging Echo of Sol Heredit?");
  const [, accept, , decline] = prompts.at(-1).pairs;
  decline();
  assert.equal(entered, 1, "No: the normal entry");
  const again = emit("echo-boss:entry", { player, boss: "sol-heredit", enter: () => entered++, handled: false });
  assert.equal(again.handled, true);
  const starts = [];
  custom["echo-boss:start"] = (custom["echo-boss:start"] ?? []).concat((request) => { starts.push(request.boss); request.handled = true; });
  prompts.at(-1).pairs[1]();
  assert.deepEqual(starts, ["sol-heredit"], "Yes: the Colosseum's start event");
  const without = emit("echo-boss:entry", { player: character("orb-none"), boss: "sol-heredit", enter() {}, handled: false });
  assert.equal(without.handled, false, "no orb, no question");
});

// ---- the fight's three differences, on a stub run

const Hazards = require("../plugins/minigames/colosseum/Hazards.Colosseum");
const Sol = require("../plugins/minigames/colosseum/SolHeredit.Colosseum");
const Rewards = require("../plugins/minigames/colosseum/Rewards.Colosseum");
const Shared = require("../plugins/minigames/colosseum/Shared.Colosseum");

function stubNpc(x, y, hp = 100, max = 100) {
  const npc = {
    hp, spawnedAt: { x, y }, registered: true,
    isRegistered: () => npc.registered, getHitpoints: () => npc.hp, setHitpoints: (value) => { npc.hp = value; }, getMaxHitpoints: () => max,
    getLocation: () => new Location(x, y, 0), setFlag() {}, setMobileInteraction() {}, performAnimation() {}, performGraphic() {},
    showHitsplat() {}, getId: () => 12825,
  };
  return npc;
}

test("healing totems rise after each phase change: two in the arena, four in the corners for the last, 17 HP a heal", () => {
  const spawned = [];
  const sol = stubNpc(1823, 3108, 1000, 1725);
  const run = {
    waveTicks: 10, stage: "wave", wave: 11, random: Math.random, echoTotems: [], hazards: new Set(), sand: new Map(),
    solFight: { echo: true, npc: sol },
    player: { getLocation: () => new Location(1825, 3103, 0), getPacketSender: () => ({}) },
    spawnNpc: (id, tile) => { const npc = stubNpc(tile.x, tile.y, 1, 1); npc.id = id; spawned.push(npc); return npc; },
  };
  Hazards.echoTotems(run, false);
  assert.equal(run.echoTotems.length, Hazards.ECHO_TOTEM.perPhase);
  assert.ok(spawned.every((npc) => npc.id === Hazards.NPC.TOTEM));
  Hazards.echoTotems(run, true);
  assert.equal(run.echoTotems.length, Hazards.ECHO_TOTEM.perPhase + 4, "four more in the corners");
  assert.equal(Hazards.ECHO_TOTEM.heal, 17, "Wiki: 17 HP per totem");
  const normal = { ...run, solFight: { echo: false, npc: sol }, echoTotems: [] };
  Hazards.echoTotems(normal, false);
  assert.equal(normal.echoTotems.length, 0, "the normal Sol raises none");
});

test("the Echo's phases come at the same percentages of its hitpoints", () => {
  const sol = stubNpc(1823, 3108, 1725, 1725);
  const fight = { echo: true, npc: sol, phase: 0 };
  sol.hp = Math.floor(1725 * 0.9) + 1;
  assert.equal(Sol._test.phaseDue(fight), false);
  sol.hp = Math.floor(1725 * 0.9);
  assert.equal(Sol._test.phaseDue(fight), true, "90%: 1,350 of 1,500 scaled");
  const normal = { echo: false, npc: stubNpc(0, 0, 1350, 1500), phase: 0 };
  assert.equal(Sol._test.phaseDue(normal), true, "the normal Sol: 1,350 hitpoints");
});

test("the Echo's first crystal lines up with the player along its edge", () => {
  const north = { x: 1819, y: 3113 };
  const crystalNpc = stubNpc(north.x, north.y);
  let route = null;
  const original = core.PathFinder.calculateWalkRoute;
  core.PathFinder.calculateWalkRoute = (npc, x, y) => { route = [x, y]; };
  try {
    const data = { along: [1, 0], ends: [{ x: 1817, y: 3113 }, { x: 1830, y: 3113 }] };
    const crystal = { npc: crystalNpc, data, end: 0, busyUntil: 0 };
    const run = { waveTicks: 4, player: { getLocation: () => new Location(1826, 3103, 0) }, solFight: { echo: true, crystals: [crystal] } };
    Sol._test.patrol(run, crystal);
    assert.deepEqual(route, [1820, 3113], "a step toward the player's column (x 1826)");
    route = null;
    run.solFight.echo = false;
    Sol._test.patrol(run, crystal);
    assert.deepEqual(route, [1818, 3113], "the normal patrol walks toward its end");
  } finally {
    core.PathFinder.calculateWalkRoute = original;
  }
});

test("an Echo kill puts wave 12's loot and the equipment in the chest; no Glory", () => {
  const messages = [];
  const run = {
    player: character("chest"), random: () => 0.99, glory: 0,
    loot: { rewards: [], future: [{ id: 28924, amount: 150 }], previous: [] },
  };
  const original = Shared.api;
  Rewards.echoCompleted(run, [{ itemId: ids().SUNLIGHT_SPEAR, amount: 1 }]);
  assert.deepEqual(run.loot.rewards, [{ id: 28924, amount: 150 }, { id: ids().SUNLIGHT_SPEAR, amount: 1 }]);
  assert.deepEqual(run.loot.victoryLoot, run.loot.rewards);
  assert.equal(run.glory, 0);
  assert.deepEqual(run.loot.future, []);
  assert.equal(original, Shared.api);
  assert.deepEqual(messages, []);
});
