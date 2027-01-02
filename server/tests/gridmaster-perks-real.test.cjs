// Run after `yarn build`: node --test tests/gridmaster-perks-real.test.cjs
// Grid Master's perks through the real producers: a drunk potion, a Wintertodt drink, a charged
// trident and tome, and the Combat Achievements listener. gridmaster-perks.test.cjs builds the
// events by hand; these fail when a producer stops asking.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PLAYER_PROFILES } = require("../dist/game/entity/impl/player/persistence/PlayerProfile");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { SkillManager } = require("../dist/game/content/skill/SkillManager");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { Item } = require("../dist/game/model/Item");
const Data = require("../plugins/modes/gridmaster/Data.GridMaster");
const Grid = require("../plugins/modes/gridmaster/Grid.GridMaster");
const Shared = require("../plugins/minigames/wintertodt/Shared.Wintertodt");
const Round = require("../plugins/minigames/wintertodt/Round.Wintertodt");
const Fletching = require("../plugins/skills/fletching/Shared.Fletching");
const TomeCommon = require("../plugins/items/elementaltomes/Common.ElementalTomes");
const Trident = require("../plugins/items/Trident.plugin");
const CaProgress = require("../plugins/achievements/combatachievements/Progress.CombatAchievements");
const CaData = require("../plugins/achievements/combatachievements/Data.CombatAchievements");

let grid;
let nextPlayer = 0;
before(async () => {
  await CachePipeline.initialize(process.cwd());
  // The mode loads only on a world whose pluginConfig switches it on (the cache the production read uses).
  PluginManager.pluginConfigCache = { "GridMaster:enabled": true };
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PluginManager.emitServerStartup({});
  grid = Data.load(CacheDefinitions);
});
after(() => PluginManager.emitServerShutdown({}));

/** A real Grid Master character, with these rewards claimed, that records the chat lines it gets. */
function character(t, ...names) {
  const p = new Player(null);
  p.setRegistered(true);
  p.setUsername(`gridperk${++nextPlayer}`);
  p.setProfile(PLAYER_PROFILES.gridmaster ?? "gridmaster");
  const claimed = {};
  for (const name of names) {
    const slot = grid.slots.findIndex((rewards, index) => !(index in claimed) && rewards.some((reward) => reward.name === name));
    assert.notEqual(slot, -1, name);
    claimed[slot] = grid.slots[slot].findIndex((reward) => reward.name === name) + 1;
  }
  p.setAttribute(Grid.STATE_ATTRIBUTE, { claimed, progress: {} });
  const out = [];
  t.mock.method(p, "getSession", () => ({ sendClientPacket: () => true, write: () => true }));
  t.mock.method(p, "sendMessage", (m) => out.push(`game: ${m}`));
  t.mock.method(p, "performAnimation", () => {});
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendTypedMessage", (type, m) => { out.push(`spam: ${m}`); return sender; });
  t.after(() => { p.setRegistered(false); TaskManager.cancelTasks(p); });
  return { p, out };
}

function drink(f, itemId) {
  f.p.getInventory().resetItems?.();
  f.p.getInventory().setItem(0, new Item(itemId, 1));
  const item = f.p.getInventory().getItems()[0];
  assert.equal(PluginManager.emitItemAction({ player: f.p, item, itemId, slot: 0, clickType: 1, handled: false }), true, String(itemId));
  return f.p.getInventory().getItems()[0]?.getId();
}

function inRaid(t, player) {
  const emit = PluginManager.emitCustomEvent.bind(PluginManager);
  t.mock.method(PluginManager, "emitCustomEvent", (name, payload) => {
    if (name === "potions:area" && payload?.player === player) { payload.inside = true; return payload; }
    return emit(name, payload);
  });
}

test("Slayer Master: a Grid Master character who claimed it waives a Slayer-task requirement", (t) => {
  const ask = (p) => {
    const request = { player: p, waived: false };
    PluginManager.emitCustomEvent("slayer:task-waived", request);
    return request.waived;
  };
  const perk = character(t, "Slayer Master");
  assert.equal(ask(perk.p), true, "the claimed Slayer Master perk waives the task");
  assert.equal(ask(character(t).p), false, "without the perk there is no waiver");
});

test("Bottomless Brew: a drunk Saradomin brew keeps its dose, an ale is used up, without the perk both are", (t) => {
  const f = character(t, "Bottomless Brew");
  assert.equal(drink(f, I.SARADOMIN_BREW_4_), I.SARADOMIN_BREW_4_, "the brew keeps its dose");
  assert.ok(f.out.includes("spam: Bottomless Brew prevents your potion from being consumed."), f.out.join("|"));
  assert.notEqual(drink(character(t, "Bottomless Brew"), I.ASGARNIAN_ALE), I.ASGARNIAN_ALE, "an ale is not a potion");
  const plain = character(t);
  assert.notEqual(drink(plain, I.SARADOMIN_BREW_4_), I.SARADOMIN_BREW_4_, "no perk, no kept dose");
});

test("Bottomless Brew: an Overload (+) drunk inside the Chambers of Xeric keeps its dose, and is used up without the perk", (t) => {
  // A new Player has 10 Hitpoints and an overload needs more than 50, so raise them or nothing is drunk.
  const drunk = (f) => {
    f.p.getSkillManager().setMaxLevels(PluginManager.getCoreApi().Skill.HITPOINTS, 99, false).setCurrentLevels(PluginManager.getCoreApi().Skill.HITPOINTS, 99, false);
    inRaid(t, f.p);
    return drink(f, I.OVERLOAD_4__5);
  };
  const perk = character(t, "Bottomless Brew");
  assert.equal(drunk(perk), I.OVERLOAD_4__5);
  assert.deepEqual(perk.out, ["spam: You drink some of your strong overload potion.", "spam: Bottomless Brew prevents your potion from being consumed."]);
  const plain = character(t);
  assert.notEqual(drunk(plain), I.OVERLOAD_4__5, "no perk, a dose is taken");
  assert.deepEqual(plain.out, ["spam: You drink some of your strong overload potion.", "spam: You have 3 doses of potion left."]);
});

test("Bottomless Brew: Wintertodt's rejuvenation potion keeps its dose and shows the kept line", (t) => {
  const f = character(t, "Bottomless Brew");
  Round._round.ticks = 1000;
  f.p.__wintertodtDrankAt = null;
  assert.equal(drink(f, Shared.POTIONS[0]), Shared.POTIONS[0]);
  assert.ok(f.out.includes("spam: Bottomless Brew prevents your potion from being consumed."), f.out.join("|"));
  const plain = character(t);
  Round._round.ticks = 2000;
  assert.notEqual(drink(plain, Shared.POTIONS[0]), Shared.POTIONS[0]);
});

test("Rune Saviour: a charged trident keeps its charge, a plain one spends it", (t) => {
  const key = Trident._test.TRIDENT_CHARGE_META_KEY;
  const target = { isPlayer: () => false, isNpc: () => true };
  const charges = (f) => f.p.getEquipment().getItems()[PluginManager.getCoreApi().Equipment.WEAPON_SLOT].getMetaValue(key);
  for (const [perk, left] of [["Rune Saviour", 50], [undefined, 49]]) {
    const f = character(t, ...(perk ? [perk] : []));
    const staff = new Item(I.TRIDENT_OF_THE_SEAS, 1);
    staff.setMetaValue(key, 50);
    f.p.getEquipment().getItems()[PluginManager.getCoreApi().Equipment.WEAPON_SLOT] = staff;
    const method = CombatFactory.getMethod(f.p);
    assert.equal(method.canAttack(f.p, target), true);
    assert.equal(charges(f), left, perk ?? "no perk");
  }
});

test("Production Prodigy: Grid Master's unlock batches headless arrows, arrows, bolts, darts and javelins ten sets an action", (t) => {
  const core = PluginManager.getCoreApi();
  const I = core.ItemIdentifiers;
  const f = character(t, "Production Prodigy");
  const actions = (kind, who = f) => {
    const query = { player: who.p, skill: core.Skill.FLETCHING, kind, actions: 1 };
    PluginManager.emitCustomEvent("skills:actions-per-cycle", query);
    return query.actions;
  };
  for (const kind of ["arrows", "bolts", "tipped", "darts", "javelins"]) assert.equal(actions(kind), 10, kind);
  assert.equal(actions("logs"), 28, "the rest of the relic's list is still all at once");
  const plain = character(t);
  for (const kind of ["arrows", "bolts", "tipped", "darts", "javelins"]) assert.equal(actions(kind, plain), 1, `without the perk: ${kind}`);

  f.p.getSkillManager().setMaxLevels(core.Skill.FLETCHING, 99, false).setCurrentLevels(core.Skill.FLETCHING, 99, false);
  t.mock.method(Math, "random", () => 0.5); // no extra product from the 25% roll
  const make = (first, second, output, name, count = null) => {
    const expected = count ?? { arrows: 150, bolts: 100, darts: 100, javelins: 150 }[name];
    f.p.getInventory().resetItems();
    f.p.setCreationMenu(null);
    f.p.getInventory().adds(first, expected).adds(second, expected);
    const outStart = f.out.length;
    const xpBefore = f.p.getSkillManager().getExperience(core.Skill.FLETCHING);
    Fletching.handlePair(f.p, first, second);
    const menu = f.p.getCreationMenu();
    if (menu) {
      menu.execute(output, 28);
      f.p.setCreationMenu(null);
    }
    for (let tick = 0; tick < 4; tick++) core.TaskManager.process();
    assert.equal(f.p.getInventory().getAmount(output), expected, `${name}: all made in one action`);
    assert.equal(f.p.getInventory().getAmount(first), 0, `${name}: all materials used`);
    assert.equal(f.p.getInventory().getAmount(second), 0, `${name}: all materials used`);
    return {
      spam: f.out.slice(outStart).filter((line) => line.startsWith("spam: ")).map((line) => line.slice(6)),
      xp: f.p.getSkillManager().getExperience(core.Skill.FLETCHING) - xpBefore,
    };
  };
  make(I.ARROW_SHAFT, I.FEATHER, I.HEADLESS_ARROW, "arrows");
  make(I.HEADLESS_ARROW, I.BRONZE_ARROWTIPS, I.BRONZE_ARROW, "arrows");
  const bolts = make(I.BRONZE_BOLTS_UNF_, I.FEATHER, I.BRONZE_BOLTS, "bolts");
  assert.deepEqual(bolts.spam, Array(10).fill("You fletch 10 bolts."), "bolts keep a line per set");
  make(I.BRONZE_BOLTS, I.OPAL_BOLT_TIPS, I.OPAL_BOLTS, "bolts");
  const darts = make(I.STEEL_DART_TIP, I.FEATHER, I.STEEL_DART, "darts");
  assert.deepEqual(darts.spam, ["You finish making 100 darts."], "one line with the total, as rsprox 234/3276 tick 7869");
  assert.equal(darts.xp, 750 * 5, "full XP for all 100 darts (750 base, Grid Master's 5x rate)");
  const partial = make(I.STEEL_DART_TIP, I.FEATHER, I.STEEL_DART, "darts", 46);
  assert.deepEqual(partial.spam, ["You finish making 46 darts."], "the total actually made");
  assert.equal(partial.xp, 345 * 5, "full XP for the 46, partial set included (345 base, 5x rate)");
  f.p.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId("option_fletch_dart_or_bolt_makex"), 1);
  const makeX = make(I.STEEL_DART_TIP, I.FEATHER, I.STEEL_DART, "darts");
  assert.deepEqual(makeX.spam, ["You finish making 100 darts."], "Make-X makes the same one line");
  f.p.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId("option_fletch_dart_or_bolt_makex"), 0);
  make(I.JAVELIN_SHAFT, I.BRONZE_JAVELIN_TIPS, I.BRONZE_JAVELIN, "javelins");
});

test("Production Prodigy: a batched dart action's line comes before its level-up message, one click and Make-X", (t) => {
  const core = PluginManager.getCoreApi();
  const I = core.ItemIdentifiers;
  const make = (makeX) => {
    const f = character(t, "Production Prodigy");
    const skills = f.p.getSkillManager();
    skills.setMaxLevels(core.Skill.FLETCHING, 2, false);
    skills.setCurrentLevels(core.Skill.FLETCHING, 2, false);
    skills.setExperiences(core.Skill.FLETCHING, SkillManager.getExperienceForLevel(2), false);
    if (makeX) f.p.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId("option_fletch_dart_or_bolt_makex"), 1);
    f.p.getInventory().resetItems();
    f.p.setCreationMenu(null);
    f.p.getInventory().adds(I.BRONZE_DART_TIP, 100).adds(I.FEATHER, 100);
    Fletching.handlePair(f.p, I.BRONZE_DART_TIP, I.FEATHER);
    const menu = f.p.getCreationMenu();
    if (menu) {
      menu.execute(I.BRONZE_DART, 28);
      f.p.setCreationMenu(null);
    }
    for (let tick = 0; tick < 4; tick++) core.TaskManager.process();
    assert.equal(f.p.getInventory().getAmount(I.BRONZE_DART), 100);
    const line = f.out.indexOf("spam: You finish making 100 darts.");
    const levelUp = f.out.findIndex((entry) => /^game: Congratulations, you've just advanced your Fletching level\./.test(entry));
    assert.ok(line >= 0, f.out.join(" | "));
    assert.ok(levelUp > line, `the dart line precedes the level-up: ${f.out.join(" | ")}`);
  };
  make(false);
  make(true);
});

test("Combat Achievements: complete-all completes every task silently through the real listener", (t) => {
  const f = character(t, "All Combat Achievements");
  const before = f.out.length;
  PluginManager.emitCustomEvent("combat-achievements:complete-all", { player: f.p });
  const all = [...CaData.tasks().keys()];
  assert.ok(all.length > 600);
  assert.equal(all.every((id) => CaProgress.isComplete(f.p, id)), true);
  assert.equal(f.out.length, before, "no message per task");
});

test("Rune Saviour: a charged elemental tome keeps its page's charge on a matching cast", (t) => {
  const core = PluginManager.getCoreApi();
  for (const [perk, left] of [["Rune Saviour", 3], [undefined, 2]]) {
    const f = character(t, ...(perk ? [perk] : []));
    let cycle = 10;
    t.mock.method(core.World, "getProcessCycle", () => cycle++);
    t.mock.method(Date, "now", () => cycle * 600);
    t.mock.method(core.Sounds, "sendSound", () => {});
    const book = new core.Item(core.ItemIdentifiers.TOME_OF_EARTH_EMPTY_);
    const definition = TomeCommon.getDefinition(book.getId());
    TomeCommon.set(book, definition, 3, definition.pageId);
    f.p.getEquipment().getItems()[core.Equipment.SHIELD_SLOT] = book;
    f.p.getSkillManager().setMaxLevel(core.Skill.MAGIC, 99);
    f.p.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 99, false);
    const spell = core.CombatSpells.EARTH_WAVE;
    f.p.getCombat().setCastSpell(spell);
    for (const item of spell.itemsRequired(f.p) ?? []) f.p.getInventory().add(new core.Item(item.getId(), item.getAmount() * 10));
    assert.equal(spell.canCast(f.p, true), true);
    assert.equal(TomeCommon.read(book).charges, left, perk ?? "no perk");
  }
});

test("Production Prodigy carved bolts use the claimed Grid Master reward and native recipe", t => {
  const core = PluginManager.getCoreApi();
  t.mock.method(Math, "random", () => 0.99);
  for (const perk of [true, false]) for (const count of [27, 1]) {
    const p = new Player(null);
    p.setRegistered(true); p.setUsername("carvedgrid"); p.setProfile("gridmaster");
    const claimed = {};
    if (perk) {
      const slot = grid.slots.findIndex(rewards => rewards.some(reward => reward.name === "Production Prodigy"));
      assert.ok(slot >= 0);
      claimed[slot] = 1 + grid.slots[slot].findIndex(reward => reward.name === "Production Prodigy");
    }
    p.setAttribute(Grid.STATE_ATTRIBUTE, { claimed, progress: {} });
    const query = { player: p, skill: core.Skill.FLETCHING, kind: "carvedBolts", actions: 1 };
    PluginManager.emitCustomEvent("skills:actions-per-cycle", query);
    assert.equal(query.actions, perk ? 10 : 1, "claimed reward answers carved bolt action count");
    p.getSkillManager().setMaxLevels(core.Skill.FLETCHING, 99, false).setCurrentLevels(core.Skill.FLETCHING, 99, false);
    let menu;
    const sender = new Proxy({ sendCreationMenu(value) { menu = value; return sender; } }, { get: (target, key) => target[key] ?? (() => sender) });
    p.getPacketSender = () => sender; p.sendMessage = () => {};
    p.getInventory().adds(I.CHISEL, 1).adds(I.KEBBIT_SPIKE, count);
    try {
      assert.equal(Fletching.handlePair(p, I.CHISEL, I.KEBBIT_SPIKE), true);
      if (count > 1) assert.ok(menu?.getItems().includes(I.KEBBIT_BOLTS));
      menu?.execute(I.KEBBIT_BOLTS, 27);
      TaskManager.process(); TaskManager.process();
      const made = Math.min(count, perk ? 10 : 1);
      assert.equal(p.getInventory().getAmount(I.KEBBIT_BOLTS), made * 12);
      assert.equal(p.getInventory().getAmount(I.KEBBIT_SPIKE), count - made);
    } finally { Fletching.stopFletching(p); p.setRegistered(false); TaskManager.cancelTasks(p); }
  }
});
