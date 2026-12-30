// Run after `yarn build`: node --test tests/plan-kit-drops.test.cjs
//
// kitDrops defaults to normal player loot. Explicit opt-outs leave only what the bot gathered.
// Real engine: every plugin loaded, bots logged in by a plan through the bots host, real Players and the real death
// task from 0 hitpoints to the respawn.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("plan-kit-drops");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PrayerHandler } = require("../dist/game/content/PrayerHandler");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
const Kit = require("../plugins/accounts/setup/Kit.AccountSetup");
const Host = require("../plugins/bots/Host.Bots");
const Control = require("../plugins/bots/Control.Bots");

const WILDERNESS = { x: 3100, y: 3600, z: 0 };
let core, I;
let next = 1;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  RegionManager.init();
  RegionManager.loadMapFiles(WILDERNESS.x, WILDERNESS.y);
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  Plans._state.file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "kitdrops-")), "bot-plans.json");
});
after(() => PM.emitServerShutdown({}));

const tick = (ticks = 1) => { for (let i = 0; i < ticks; i++) core.World.process(); };

/** A bot a plan logs in at the Wilderness on `setup`, standing still. */
function deployed(t, setup, options = {}, row = {}) {
  const id = `kit_${next++}`;
  Plan.save({ id, name: id, ...options, rows: [{ script: "walk_to", count: 1, params: { tile: WILDERNESS }, setup, ...row }] });
  assert.deepEqual(Plan.deploy(id, { location: WILDERNESS, trigger: "now" }).problems, []);
  const entry = Host.entryList().at(-1);
  t.after(() => { Plan.stop(id); tick(2); });
  for (let i = 0; i < 10 && !entry.ready; i++) tick();
  assert.ok(entry.ready, "the bot logged in");
  entry.held = { execution: null, then: "hold" }; // its script does nothing while the test plays
  return entry.player;
}

/** A real player: a client session, no bot. */
function human(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel), new core.Location(WILDERNESS.x, WILDERNESS.y, 0));
  p.setIndex(1900 + next);
  p.setUsername(`kithuman${next++}`);
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.needsPlacement = false;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}

const give = (player, id, amount = 1) => player.getInventory().add(new core.Item(id, amount), true);
const carries = (player, id) => player.getInventory().getAmount(id);
const wears = (player, id) => player.getEquipment().getItems().some((item) => item?.getId() === id);

/** `victim` dies, `killer` (or nobody) having done the damage. Returns what fell on the floor but its bones: `{ id: amount }`. */
function die(t, victim, killer, { skulled = true } = {}) {
  if (skulled) core.CombatFactory.skull(victim, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  const fell = [];
  const mocks = ["registerLocation", "registers"].map((name) => {
    const register = core.ItemOnGroundManager[name];
    return t.mock.method(core.ItemOnGroundManager, name, function (...args) {
      if (name === "registerLocation") fell.push([args[1].getId(), args[1].getAmount()]);
      return register.apply(this, args);
    });
  });
  if (killer) victim.getCombat().addDamage(killer, 99);
  victim.setHitpoints(0);
  for (let i = 0; i < 20 && victim.isDyingReturn(); i++) core.TaskManager.process();
  mocks.forEach((mock) => mock.mock.restore());
  const floor = {};
  for (const [id, amount] of fell) if (id !== I.BONES) floor[id] = (floor[id] ?? 0) + amount;
  return floor;
}

const KIT = {
  skills: { hitpoints: 99, prayer: 99, attack: 99, strength: 99, defence: 99, ranged: 99 },
  equipment: ["Abyssal whip", "Fighter torso", "Dharok's helm", ["Rune arrow", 200]],
  inventory: [["Coins", 1000], ["Shark", 5], ["Prayer potion(4)", 2], ["Death rune", 100]],
  bank: [["Shark", 50]],
};

test("opting out leaves nothing of its kit: worn, ammunition, food, potions, runes, coins or a broken item's coins", (t) => {
  const bot = deployed(t, KIT, { kitDrops: false });
  const killer = human(t);
  assert.deepEqual(die(t, bot, killer), {});
  assert.equal(killer.getInventory().getAmount(I.COINS), 0);
});

test("the default, a plan opt-in and a row overriding an opt-out all pay normal loot", (t) => {
  for (const [plan, row] of [[{}, {}], [{ kitDrops: true }, {}], [{ kitDrops: false }, { kitDrops: true }]]) {
    const floor = die(t, deployed(t, KIT, plan, row), human(t));
    assert.equal(floor[I.ABYSSAL_WHIP], 1);
    assert.equal(floor[I.SHARK], 5);
    assert.ok(floor[I.COINS] > 1000, "the carried coins and the torso's");
  }
});

test("a row can opt out even when its plan opts in", (t) => {
  const bot = deployed(t, KIT, { kitDrops: true }, { kitDrops: false });
  assert.deepEqual(die(t, bot, human(t)), {});
});

test("what the bot gathered itself drops, and a stack only by what is above the kit's", (t) => {
  const bot = deployed(t, KIT, { kitDrops: false });
  give(bot, I.COINS, 700);
  give(bot, I.SHARK, 2);
  give(bot, I.DRAGON_DAGGER);
  give(bot, I.ABYSSAL_WHIP);
  bot.getInventory().deleteNumber(I.DEATH_RUNE, 60);
  give(bot, I.DEATH_RUNE, 10);
  assert.deepEqual(die(t, bot, human(t)), { [I.COINS]: 700, [I.SHARK]: 2, [I.DRAGON_DAGGER]: 1, [I.ABYSSAL_WHIP]: 1 });
});

test("a changed form is still the kit's: doses, wear, a broken item, half a pizza, notes, supplies taken from its bank", (t) => {
  const bot = deployed(t, { ...KIT, inventory: [["Prayer potion(4)", 2], "Anchovy pizza"] }, { kitDrops: false });
  const inventory = bot.getInventory();
  inventory.resetItems();
  bot.getEquipment().resetItems();
  for (const [id, amount] of [[I.PRAYER_POTION_1_, 1], [I.VIAL, 1], [I._1_2_ANCHOVY_PIZZA, 1], [I.DHAROKS_HELM_50, 1],
    [I.FIGHTER_TORSO_BROKEN_, 1]]) give(bot, id, amount);
  bot.getBank(0).resetItems();
  give(bot, core.ItemDefinition.forId(I.SHARK).getNoteId(), 50);
  assert.deepEqual(die(t, bot, human(t)), {});

  const drinker = deployed(t, { ...KIT, equipment: [], inventory: ["Prayer potion(4)"] }, { kitDrops: false });
  give(drinker, I.PRAYER_POTION_4_);
  drinker.getInventory().deleteNumber(I.PRAYER_POTION_4_, 1);
  give(drinker, I.PRAYER_POTION_2_);
  assert.deepEqual(die(t, drinker, human(t)), { [I.PRAYER_POTION_2_]: 1 }, "two doses above the kit's four");
});

test("what a death keeps stays with the bot, Protect Item too, and its killer still gets nothing of the kit", (t) => {
  const bot = deployed(t, KIT, { kitDrops: false });
  bot.getPrayerActive()[PrayerHandler.PROTECT_ITEM] = true;
  assert.deepEqual(die(t, bot, human(t)), {});
  assert.equal(carries(bot, I.ABYSSAL_WHIP) + carries(bot, I.DHAROKS_HELM) + carries(bot, I.FIGHTER_TORSO), 1);
});

test("a killer who has logged out gets nothing of the kit either", (t) => {
  const bot = deployed(t, KIT, { kitDrops: false });
  const killer = human(t);
  give(bot, I.DRAGON_DAGGER);
  bot.getCombat().addDamage(killer, 99);
  killer.leftWorld = true;
  assert.deepEqual(die(t, bot, null), { [I.DRAGON_DAGGER]: 1 }, "the kill is still theirs");
});

test("a death without a killer or grave drops the kit by default and respects an opt-out", (t) => {
  const bot = deployed(t, KIT, { kitDrops: false });
  const pvp = PM.emitCustomEvent;
  t.mock.method(PM, "emitCustomEvent", function (name, event) {
    pvp.call(this, name, event);
    if (name === "player-death:counts-as-pvp") event.pvp = true;
  });
  give(bot, I.DRAGON_DAGGER);
  assert.deepEqual(die(t, bot, null), { [I.DRAGON_DAGGER]: 1 });
  const floor = die(t, deployed(t, KIT), null);
  assert.equal(floor[I.ABYSSAL_WHIP], 1);
  assert.equal(floor[I.SHARK], 5);
});

test("a bot's kill of a bot is as it was: the kit drops for it", (t) => {
  const killer = deployed(t, KIT);
  const floor = die(t, deployed(t, KIT, { kitDrops: false }), killer);
  assert.equal(floor[I.ABYSSAL_WHIP], 1);
  assert.equal(floor[I.SHARK], 5);
});

test("the bot gets its kit back after the death (restore) and loses none of it to the next one", (t) => {
  const bot = deployed(t, KIT, { kitDrops: false, onDeath: ["restore", "return"] });
  for (let round = 0; round < 2; round++) {
    give(bot, I.SHARK, 1);
    assert.deepEqual(die(t, bot, human(t)), { [I.SHARK]: 1 }, `death ${round + 1}`);
    tick(4);
    assert.ok(wears(bot, I.ABYSSAL_WHIP) && wears(bot, I.FIGHTER_TORSO));
    assert.deepEqual([carries(bot, I.SHARK), carries(bot, I.COINS)], [5, 1000]);
    tick(10);
  }
});

test("what a plan hands out later (restock) is its kit too", (t) => {
  const bot = deployed(t, KIT, { kitDrops: false });
  give(bot, I.SHARK, 3);
  Control.actions.setup({ username: bot.getUsername(), setup: { inventory: [["Shark", 4], "Rune scimitar"] } });
  assert.deepEqual(die(t, bot, human(t)), { [I.SHARK]: 3 });
});

test("a saved bot account comes back knowing its kit from what it gathered", (t) => {
  const first = deployed(t, KIT, { kitDrops: false }, { persistent: true });
  const name = first.getUsername();
  give(first, I.DRAGON_DAGGER);
  give(first, I.SHARK, 2);
  Host.remove(name);
  for (let i = 0; i < 50 && core.World.getPlayerByName(name); i++) tick();
  const again = deployed(t, KIT, { kitDrops: false }, { persistent: true });
  assert.equal(again.getUsername(), name, "the same account");
  assert.equal(carries(again, I.SHARK), 7);
  assert.deepEqual(die(t, again, human(t)), { [I.DRAGON_DAGGER]: 1, [I.SHARK]: 2 });
});

test("a real player who runs a plan loses and keeps what any player does", (t) => {
  const player = human(t);
  player.setRegistered(false); // the world's list registers who it takes
  core.World.getPlayers().add(player);
  t.after(() => core.World.getPlayers().remove(player));
  // A plan sets a player up through the same door.
  Control.actions.setup({ username: player.getUsername(), setup: { inventory: ["Abyssal whip", ["Shark", 5]] } });
  assert.equal(player.getAttribute(Kit.KIT_ATTRIBUTE) ?? null, null);
  assert.deepEqual(die(t, player, human(t)), { [I.ABYSSAL_WHIP]: 1, [I.SHARK]: 5 });
});

for (const [script, params, count] of [["pvp_fighter", {}, 12], ["boss_fighter", { boss: "king-black-dragon" }, 2]]) {
  test(`${script} bots on their shipped setup drop kit for a player by default, and have it back after the death`, (t) => {
    for (let i = 0; i < count; i++) {
      const bot = deployed(t, undefined, {}, { script, params });
      const has = () => [...bot.getInventory().getItems(), ...bot.getEquipment().getItems()].map((item) => [item.getId(), item.getAmount()]);
      const loadout = has();
      assert.ok(loadout.filter(([id]) => id > 0).length > 5, "it has a kit");
      const floor = die(t, bot, human(t));
      assert.ok(loadout.some(([id]) => id > 0 && floor[id] > 0), "a carried or worn item dropped");
      tick(4);
      assert.deepEqual(has(), loadout);
    }
  });
}

test("a world's own default plan that says nothing of kitDrops, or a deleted one, pays as the shipped one does; false turns it off", (t) => {
  const id = "default-bounty_hunter";
  const { kitDrops, source: _shipped, ...older } = structuredClone(Plans.get(id));
  assert.equal(kitDrops, true);
  t.after(() => { Plan.save({ ...older, kitDrops }); Plans.remove(id); Plans._state.removed.delete(id); });
  const pays = (setup) => Object.keys(die(t, deployed(t, setup, {}, { script: "bounty_hunter", params: {} }), human(t))).length > 3;
  Plan.save(older);
  assert.equal(Plans.get(id).kitDrops, undefined);
  assert.equal(pays(), true, "an older copy");
  Plan.save({ ...older, kitDrops: false });
  assert.equal(pays(), false, "a copy that says false");
  Plans.remove(id);
  Plans._state.removed.add(id);
  assert.ok(!Plans.list().some((plan) => plan.id === id));
  assert.equal(pays(KIT), true, "deleted: the row brings the kit");
  assert.equal(Plans.botFlag("nobody", "kitDrops"), false);
});

test("the shipped plans: Bounty Hunter, PvP and boss fighters all drop their kit", () => {
  const row = (script) => ({ bots: ["x"], rowOf: new Map([["x", { script }]]), rows: [] });
  for (const script of ["bounty_hunter", "pvp_fighter", "boss_fighter"]) {
    Plans._state.deployed.set("shipped", row(script));
    assert.equal(Plans.botFlag("x", "kitDrops"), true, script);
  }
  Plans._state.deployed.delete("shipped");
});

test("a skulled PvP fighter protects its whip only with 25 Prayer and points left", (t) => {
  const Fighter = require("../plugins/bots/bot-scripts/pvp-fighter/Fighter.BotScripts");
  const { profileOf } = require("../plugins/bots/bot-scripts/pvp-fighter/Profiles.BotScripts");
  const Gear = require("../plugins/bots/bot-scripts/pvp-fighter/Gear.BotScripts");
  const target = deployed(t, KIT);
  for (const [prayer, points, protectedItem] of [[24, 24, false], [25, 0, false], [25, 1, true]]) {
    const bot = deployed(t, { skills: { ...KIT.skills, prayer }, equipment: ["Abyssal whip"], inventory: ["Shark"] });
    const { sdk } = require("../plugins/player-sdk/PlayerSdk.plugin").createSdk({ username: bot.getUsername() });
    bot.getSkillManager().setCurrentLevel(core.Skill.PRAYER, points, true);
    tick(3);
    const opts = { target: target.getUsername(), profile: profileOf("novice"), combat: Gear.combatIds(sdk), chatter: false, nowMs: Date.now() };
    assert.equal(Fighter.turn(sdk, {}, opts), "fighting");
    tick(2);
    assert.equal(!!bot.getPrayerActive()[PrayerHandler.PROTECT_ITEM], protectedItem);
    const floor = die(t, bot, human(t));
    assert.equal(floor[I.ABYSSAL_WHIP] ?? 0, protectedItem ? 0 : 1);
    assert.equal(floor[I.SHARK], 1);
  }
});
