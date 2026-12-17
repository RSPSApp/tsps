// Run after `yarn build`: node --test tests/brewing.test.cjs
// Brewing (plugins/skills/Brewing.plugin.js, docs/brewing.md): the four breweries' vats, valves and barrels, the
// apple presses (the orchard's too), the tutors' ale yeast, calquat kegs, the Burgh de Rott brewery behind The Blood
// Moon Rises and Forgettable Tale's Kelda stout in the Keldagrim vat. Wiki: Brewing 15364563, Fermenting Vat
// 15387825, Barrel (brewing) 15222715, Valve (brewing) 15312617, Apple press 15264834, Apple mush 15182686, Calquat
// keg 15184270, Asgarnian ale (keg) 15187901, Ale yeast 15388989, the stuff 15387830, Kelda stout 15273757, the
// tutors' transcripts; the current brewery's box texts from video (CmpuChlD32U, SQ_Zqm3NQLo, w5XQtb3DGjU,
// JRTWn3vSwk4, G0Yep8st6VM) and the press movement's ticks (i73YlA4oifM); RSProx 378 (revision 231) for the
// empty-vat valve; Bandit-HaxUnit's local rsprox recording 20261104T143745-d73fc6a (revision 242) for the Kelda
// stout's animations, sounds and ticks. Real engine: every plugin loaded, the cache map of the breweries, real Players,
// items used through UseItemPacketListener and locs clicked through ObjectActionPacketListener, tick by tick.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");
const { TeleportType } = require("../dist/game/model/teleportation/TeleportType");

const STATE = "brewing:breweries";
const MINUTE = 60_000;
const CYCLE = 640 * MINUTE;
/** Each brewery: its locs and tiles (cache map, rev 243), the varbits and a tile to stand on beside the vat. */
const BREWERIES = {
  keldagrim: { vat: 11670, barrel: 24957, valve: 23936, vatAt: [2917, 10194, 1], barrelAt: [2917, 10193, 1], valveAt: [2918, 10193, 1], pressAt: [2914, 10192, 1], vatVarbit: 736, barrelVarbit: 738, stand: [2916, 10193, 1] },
  "port-phasmatys": { vat: 24956, barrel: 20795, valve: 23937, vatAt: [3679, 9961, 0], barrelAt: [3679, 9960, 0], valveAt: [3680, 9960, 0], pressAt: [3676, 9958, 0], vatVarbit: 737, barrelVarbit: 739, stand: [3678, 9960, 0] },
  aldarin: { vat: 55338, barrel: 55340, valve: 55339, vatAt: [1359, 2924, 0], barrelAt: [1359, 2923, 0], valveAt: [1360, 2923, 0], pressAt: [1356, 2923, 0], vatVarbit: 11383, barrelVarbit: 11384, stand: [1358, 2923, 0] },
  "burgh-de-rott": { vat: 62190, barrel: 62188, valve: 62189, vatAt: [3495, 9631, 2], barrelAt: [3495, 9630, 2], valveAt: [3496, 9630, 2], pressAt: [3493, 9625, 2], vatVarbit: 11385, barrelVarbit: 11386, stand: [3494, 9630, 2] },
};
/** Wiki (Brewing): level, XP and main ingredient of each brew, in the cache's vat order. */
const BREWS = [
  ["dwarven-stout", "Dwarven Stout", 19, 215, "HAMMERSTONE_HOPS", 4],
  ["asgarnian-ale", "Asgarnian Ale", 24, 248, "ASGARNIAN_HOPS", 4],
  ["greenmans-ale", "Greenman's Ale", 29, 281, "HARRALANDER", 4],
  ["wizards-mind-bomb", "Wizard's Mind Bomb", 34, 314, "YANILLIAN_HOPS", 4],
  ["dragon-bitter", "Dragon Bitter", 39, 347, "KRANDORIAN_HOPS", 4],
  ["moonlight-mead", "Moonlight Mead", 44, 380, "MUSHROOM", 4],
  ["axemans-folly", "Axeman's Folly", 49, 413, "OAK_ROOTS", 1],
  ["chefs-delight", "Chef's Delight", 54, 446, "CHOCOLATE_DUST", 4],
  ["slayers-respite", "Slayer's Respite", 59, 479, "WILDBLOOD_HOPS", 4],
  ["cider", "cider", 14, 182, "APPLE_MUSH", 4],
];
/** The breweries' apple press, empty and full (cache: farming_applebarrel_empty, farming_applebarrel_mush). */
const PRESS_EMPTY = 20791;
const PRESS_FULL = 20792;
/** The Blood Moon Rises' completion stage (its plugin's STAGE.COMPLETE). */
const BLOOD_MOON_COMPLETE = 110;

let core;
let I;
let QuestRuntime;
let next = 7700;
const players = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  QuestRuntime = require("../plugins/quests/QuestRuntime");
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const brewery of Object.values(BREWERIES)) core.RegionManager.loadMapFiles(brewery.vatAt[0], brewery.vatAt[1]);
  core.RegionManager.loadMapFiles(3491, 3232);
  core.RegionManager.loadMapFiles(2484, 3374);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const at = (x, y, z = 0) => new core.Location(x, y, z);
const completeBloodMoonRises = (f) => QuestRuntime.questNamed("The Blood Moon Rises").setStage(f.p, BLOOD_MOON_COMPLETE);

/**
 * A player standing beside `brewery`'s vat with 99 Cooking (or `cooking`) and an empty inventory; `f.log` collects
 * what they are told and shown: chat lines, box lines ("mesbox: ..."), sounds, animations and spotanims.
 */
function actor(t, brewery = "keldagrim", { cooking = 99, register = true } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("brewer" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(at(...BREWERIES[brewery].stand));
  p.needsPlacement = false;
  const skills = p.getSkillManager();
  skills.setMaxLevels(core.Skill.COOKING, cooking, false);
  skills.setCurrentLevel(core.Skill.COOKING, cooking, false);
  skills.setExperiences(core.Skill.COOKING, core.SkillManager.getExperienceForLevel(cooking), false);
  for (let slot = 0; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(-1, 0));
  const c = new ClientConnection(channel);
  c.player = p;
  const f = { p, c, log: [], xp: [] };
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (text) => { f.log.push(text); return sender; });
  const typed = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender, "sendTypedMessage", (type, text) => {
    f.log.push(`${type === core.ChatType.MESBOX ? "mesbox" : type === core.ChatType.SPAM ? "spam" : type}: ${text}`);
    return typed(type, text);
  });
  const sound = sender.sendSound.bind(sender);
  t.mock.method(sender, "sendSound", (id, loops, delay) => { f.log.push(`sound ${id}${delay ? `+${delay}` : ""}`); return sound(id, loops, delay); });
  const animate = p.performAnimation.bind(p);
  t.mock.method(p, "performAnimation", (animation) => { f.log.push(`anim ${animation.getId()}`); return animate(animation); });
  const graphic = p.performGraphic.bind(p);
  t.mock.method(p, "performGraphic", (spotanim) => {
    if (spotanim) f.log.push(`spot ${spotanim.getId()}@${spotanim.getHeight()}`);
    return graphic(spotanim);
  });
  const add = skills.addExperiences.bind(skills);
  t.mock.method(skills, "addExperiences", (skill, amount) => { f.xp.push([skill, amount]); return add(skill, amount); });
  players.push(f);
  if (register) PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.World.unregisterPlayerPosition?.(p);
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
    players.splice(players.indexOf(f), 1);
  });
  return f;
}

function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    for (const { p } of players) {
      p.setNeedsPlacement(false);
      p.getMovementQueue().process();
      core.TaskManager.processWalkTo(p.getIndex());
      AreaManager.process(p);
    }
  }
}

function give(f, id, amount = 1) {
  const definition = core.ItemDefinition.forId(id);
  if (definition?.isStackable?.()) f.p.getInventory().add(new core.Item(id, amount));
  else for (let i = 0; i < amount; i++) f.p.getInventory().add(new core.Item(id, 1));
}

const count = (f, id) => f.p.getInventory().getAmount(id);
const lines = (f) => f.log.splice(0);
const boxes = (f) => lines(f).filter((line) => line.startsWith("mesbox: ")).map((line) => line.slice(8));
const current = (f) => f.p.getDialogueManager().getCurrent();
/** The animations and spotanims Brewing plays, by cache name. */
const SEQS = ["brewing_pour_water", "brewing_add_ingredient", "brewing_turn_valve", "brewing_fill_glass", "brewing_fill_keg",
  "farming_keg_drink", "farming_keg_scoop", "human_applecrush"];
const SPOTANIMS = ["farming_ingredients_sprinkle_spot"];
/** The synths Brewing plays, by their cache names (osrs-dumps symbols/synth.sym, revision 243). */
const SYNTHS = { 2447: "fill_vat", 2444: "farming_sprinkle", 9753: "valve_turn", 2434: "farming_fill", 1213: "squish_apples", 2401: "liquid" };
/**
 * What `f` was shown and heard since the last look, in order: each box line, each animation as "anim <its cache name
 * or id>", each spotanim on the player as "spot <name or id>@<height>" and each sound as "sound <name or id>[+delay]".
 */
function seen(f) {
  const seqs = new Map(SEQS.map((name) => [core.CacheDefinitions.getSeqId(name), name]));
  const spotanims = new Map(SPOTANIMS.map((name) => [core.CacheDefinitions.getSpotanimId(name), name]));
  return lines(f).flatMap((line) => {
    if (line.startsWith("mesbox: ")) return [line.slice(8)];
    const [kind, value] = line.split(" ");
    if (kind === "anim") return [`anim ${seqs.get(Number(value)) ?? value}`];
    if (kind === "spot") {
      const [id, height] = value.split("@");
      return [`spot ${spotanims.get(Number(id)) ?? id}@${height}`];
    }
    if (kind === "sound") {
      const [id, delay] = value.split("+");
      return [`sound ${SYNTHS[id] ?? id}${delay ? `+${delay}` : ""}`];
    }
    return [];
  });
}
/**
 * What each action plays on the click (Bandit-HaxUnit's local rsprox recording 20261104T143745-d73fc6a, revision
 * 242, at Keldagrim: the water, malt, Kelda hops, yeast, valve and glass; the rest by analogy).
 */
const POUR = ["anim brewing_pour_water", "sound fill_vat"];
const SPRINKLE = ["anim brewing_add_ingredient", "spot farming_ingredients_sprinkle_spot@92", "sound farming_sprinkle"];
const VALVE = ["anim brewing_turn_valve", "sound valve_turn+28"];
const FILL_GLASS = ["anim brewing_fill_glass", "sound farming_fill"];
const FILL_KEG = ["anim brewing_fill_keg", "sound farming_fill"];
const tileOf = (f) => [f.p.getLocation().getX(), f.p.getLocation().getY(), f.p.getLocation().getZ()];

/** `f` uses item `id` on loc `loc` at `tile`, as the client names it, and waits `ticks` for it to land. */
function useOn(f, id, loc, tile, ticks = 3) {
  f.p.getDialogueManager().reset();
  const slot = f.p.getInventory().getSlotForItemId(id);
  assert.ok(slot >= 0, `carries item ${id}`);
  UseItemPacketListener.itemOnObject(f.p, 0, loc, id, slot, tile[0], tile[1]);
  tick(ticks);
}

/**
 * `f` uses item `id` on the brewery's loc of `kind` ("vat", "barrel", "press" empty) and waits for it to land
 * (the Burgh de Rott press is five tiles from the vat).
 */
function use(f, id, brewery, kind = "vat") {
  const b = BREWERIES[brewery];
  useOn(f, id, kind === "press" ? PRESS_EMPTY : b[kind], b[`${kind}At`], kind === "press" ? 7 : 4);
}

/** `f` clicks option `clickType` of the brewery's loc of `kind` ("valve", "barrel"), walking there first. */
function click(f, brewery, kind, clickType = 1, ticks = 6) {
  f.p.getDialogueManager().reset();
  const b = BREWERIES[brewery];
  new ObjectActionPacketListener().executeAction(f.p, b[kind], b[`${kind}At`][0], b[`${kind}At`][1], clickType);
  tick(ticks);
}

const vat = (f, brewery = "keldagrim") => f.p.getPacketSender().getVarbit(BREWERIES[brewery].vatVarbit);
const barrel = (f, brewery = "keldagrim") => f.p.getPacketSender().getVarbit(BREWERIES[brewery].barrelVarbit);
const advance = (f, ms) => {
  const event = { player: f.p, ms, handledBy: [] };
  PM.emitCustomEvent("agent:advance-time", event);
  return event.handledBy;
};
const cookingXp = (f) => f.xp.filter(([skill]) => skill === core.Skill.COOKING).map(([, amount]) => amount);
const brewVat = (order) => 4 + 6 * order;
const brewBarrel = (order) => 8 + 8 * order;

/** Water, malt, (the stuff), the ingredient and yeast into the brewery's vat; returns the box lines. */
function brew(f, brewery, order, { stuff = false } = {}) {
  const [, , , , ingredient, amount] = BREWS[order];
  const cider = order === 9;
  if (!cider) {
    give(f, I.BUCKET_OF_WATER, 2); use(f, I.BUCKET_OF_WATER, brewery);
    give(f, I.BARLEY_MALT, 2); use(f, I.BARLEY_MALT, brewery);
    if (stuff) { give(f, I.THE_STUFF); use(f, I.THE_STUFF, brewery); }
  }
  give(f, I[ingredient], amount); use(f, I[ingredient], brewery);
  give(f, I.ALE_YEAST); use(f, I.ALE_YEAST, brewery);
  return boxes(f);
}

test("the data matches the cache: each brew's vat values, barrel values and products by gameval", () => {
  const brewing = require("../plugins/skills/data/brewing.json");
  assert.deepEqual(brewing.brews.map((b) => [b.key, b.name, b.level, b.xp, b.amount]), BREWS.map(([key, name, level, xp, , amount]) => [key, name, level, xp, amount]));
  const vatTransforms = core.CacheDefinitions.getObject(11670).transforms;
  const barrelTransforms = core.CacheDefinitions.getObject(24957).transforms;
  BREWS.forEach(([, name], order) => {
    // The boxes name a brew as the vat's examine does: "mature Axeman's Folly" (video), "mature cider".
    assert.equal(core.ObjectDefinition.forId(vatTransforms[brewVat(order) + 3]).getExamine(), `This vat is filled with ${name}.`, `vat ${brewVat(order) + 3}`);
    assert.equal(core.ObjectDefinition.forId(vatTransforms[brewVat(order) + 4]).getExamine(), `This vat is filled with mature ${name}.`);
    assert.deepEqual(core.ObjectDefinition.forId(barrelTransforms[brewBarrel(order)]).getActions().filter(Boolean), ["Check"]);
    assert.equal(barrelTransforms[brewBarrel(order) + 7], barrelTransforms[brewBarrel(order)], "all eight pints show one barrel");
    assert.notEqual(barrelTransforms[brewBarrel(order) + 128], barrelTransforms[brewBarrel(order)], "the mature barrel is its own");
  });
  for (const value of [1, 2, 4]) assert.deepEqual(core.ObjectDefinition.forId(barrelTransforms[value]).getActions().filter(Boolean), ["Drain"]);
  assert.equal(core.ObjectDefinition.forId(barrelTransforms[3]).getExamine(), "A barrel of Kelda Stout.");
  assert.deepEqual(core.ObjectDefinition.forId(barrelTransforms[3]).getActions().filter(Boolean), ["Level"]);
  assert.equal(require("../plugins/skills/Brewing.plugin").members, true, "members only (Wiki: Brewing)");
});

test("a full ale at Keldagrim: one use each, the recorded boxes, the farming grid, the valve's XP, Check and eight glasses", (t) => {
  const f = actor(t);
  const redrawn = [];
  const sender = f.p.getPacketSender();
  const send = sender.sendObject.bind(sender);
  t.mock.method(sender, "sendObject", (object) => { redrawn.push(object.getId()); return send(object); });
  give(f, I.BUCKET_OF_WATER, 2);
  use(f, I.BUCKET_OF_WATER, "keldagrim");
  assert.deepEqual([count(f, I.BUCKET_OF_WATER), count(f, I.BUCKET), vat(f)], [0, 2, 1], "both buckets go in with one use");
  assert.deepEqual(redrawn, [BREWERIES.keldagrim.vat], "the vat is drawn again from its varbit at once");
  assert.equal(current(f).getItemId(), I.BUCKET_OF_WATER);
  give(f, I.BARLEY_MALT, 2);
  use(f, I.BARLEY_MALT, "keldagrim");
  assert.deepEqual([count(f, I.BARLEY_MALT), vat(f)], [0, 2]);
  give(f, I.THE_STUFF);
  use(f, I.THE_STUFF, "keldagrim");
  assert.deepEqual([count(f, I.THE_STUFF), vat(f)], [0, 2], "the stuff leaves the vat's look alone");
  give(f, I.HAMMERSTONE_HOPS, 4);
  use(f, I.HAMMERSTONE_HOPS, "keldagrim");
  assert.deepEqual([count(f, I.HAMMERSTONE_HOPS), vat(f)], [0, 4]);
  give(f, I.ALE_YEAST);
  const extra = t.mock.method(Math, "random", () => 0);
  use(f, I.ALE_YEAST, "keldagrim");
  extra.mock.restore();
  assert.deepEqual([count(f, I.ALE_YEAST), count(f, I.POT), vat(f)], [0, 1, 5], "the yeast leaves its pot and starts brewing_1");
  assert.deepEqual(seen(f), [
    ...POUR, "You add some water to the vat.",
    ...SPRINKLE, "You add some barley malt to the vat.",
    ...SPRINKLE, "You add The Stuff to the mixture in the vat.",
    ...SPRINKLE, "You add some hammerstone hops to the vat.",
    ...SPRINKLE, "You add a pot of ale yeast into the vat and the contents begin to ferment.",
  ], "each ingredient's animation with its box");
  assert.deepEqual(cookingXp(f), [], "no XP for the ingredients or the yeast");
  assert.ok(advance(f, CYCLE).includes("Brewing"));
  assert.equal(vat(f), 6, "brewing_2 from the first growth tick");
  advance(f, CYCLE);
  assert.equal(vat(f), 6);
  const roll = t.mock.method(Math, "random", () => 50 / 128);
  advance(f, CYCLE);
  roll.mock.restore();
  assert.equal(vat(f), 8, "done on the third tick: 50/128 is mature with the stuff (16 bad, then 82 mature)");
  lines(f);
  click(f, "keldagrim", "valve", 1, 0);
  for (let i = 0; i < 6 && !f.log.length; i++) tick(1);
  assert.deepEqual([seen(f), vat(f)], [VALVE, 8], "the push on the click's tick, the vat still full");
  tick(1);
  assert.deepEqual([vat(f), barrel(f)], [0, brewBarrel(0) + 7 + 128]);
  assert.deepEqual(seen(f), ["You turn the valve, filling the barrel with mature Dwarven Stout."], "a tick later");
  assert.deepEqual(cookingXp(f), [215], "the batch's XP comes with the valve");
  click(f, "keldagrim", "barrel", 1);
  assert.deepEqual(seen(f), ["There are eight pints of mature Dwarven Stout in the barrel."]);
  give(f, I.BEER_GLASS, 9);
  const shown = [];
  for (let glass = 0; glass < 8; glass++) {
    use(f, I.BEER_GLASS, "keldagrim", "barrel");
    assert.equal(current(f).getItemId(), I.DWARVEN_STOUT_M_);
    shown.push(...seen(f));
  }
  assert.deepEqual(shown, [
    ...["seven", "six", "five", "four", "three", "two"].map((n) => `You fill the glass with mature Dwarven Stout. There are now ${n} pints left in the barrel.`),
    "You fill the glass with mature Dwarven Stout. There is now one pint left in the barrel.",
    "You fill the glass with mature Dwarven Stout. The barrel is now empty.",
  ].flatMap((line) => [...FILL_GLASS, line]));
  assert.deepEqual([count(f, I.DWARVEN_STOUT_M_), count(f, I.BEER_GLASS), barrel(f)], [8, 1, 0]);
  use(f, I.BEER_GLASS, "keldagrim", "barrel");
  assert.deepEqual(seen(f), ["The barrel is empty."], "no animation for the refusal");
  assert.equal(count(f, I.BEER_GLASS), 1);
});

test("every brewery brews on its own vat, valve and barrel; Burgh de Rott only after The Blood Moon Rises", (t) => {
  for (const brewery of ["port-phasmatys", "aldarin", "burgh-de-rott"]) {
    const f = actor(t, brewery);
    lines(f);
    if (brewery === "burgh-de-rott") {
      give(f, I.BUCKET_OF_WATER, 2);
      use(f, I.BUCKET_OF_WATER, brewery);
      assert.deepEqual(lines(f), ["Nothing interesting happens."], "refused before the quest");
      assert.deepEqual([vat(f, brewery), count(f, I.BUCKET_OF_WATER)], [0, 2]);
      click(f, brewery, "valve");
      assert.deepEqual(lines(f), ["Nothing interesting happens."]);
      give(f, I.COOKING_APPLE, 4);
      use(f, I.COOKING_APPLE, brewery, "press");
      assert.deepEqual([lines(f), count(f, I.COOKING_APPLE)], [["Nothing interesting happens."], 4], "the press too");
      f.p.getInventory().deleteNumber(I.COOKING_APPLE, 4);
      // The barrel's Check and a glass are gated too (its state set directly: nothing fills it before the quest).
      f.p.setAttribute(STATE, { [brewery]: { vat: 0, barrel: brewBarrel(1) + 7 } });
      PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
      lines(f);
      click(f, brewery, "barrel", 1);
      give(f, I.BEER_GLASS); use(f, I.BEER_GLASS, brewery, "barrel");
      assert.deepEqual([lines(f), barrel(f, brewery), count(f, I.BEER_GLASS)], [["Nothing interesting happens.", "Nothing interesting happens."], brewBarrel(1) + 7, 1]);
      f.p.getInventory().deleteNumber(I.BEER_GLASS, 1);
      f.p.setAttribute(STATE, null);
      PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
      completeBloodMoonRises(f);
      assert.equal(QuestRuntime.questNamed("The Blood Moon Rises").isComplete(f.p), true);
      f.p.getInventory().deleteNumber(I.BUCKET_OF_WATER, 2);
    }
    brew(f, brewery, 1);
    assert.equal(vat(f, brewery), brewVat(1) + 1);
    assert.equal(vat(f, "keldagrim"), 0, "the other vats are untouched");
    const roll = t.mock.method(Math, "random", () => 100 / 128);
    advance(f, 3 * CYCLE);
    roll.mock.restore();
    assert.equal(vat(f, brewery), brewVat(1) + 3, "100/128 is normal without the stuff");
    click(f, brewery, "valve");
    assert.deepEqual(boxes(f), ["You turn the valve, filling the barrel with Asgarnian Ale."], brewery);
    assert.equal(barrel(f, brewery), brewBarrel(1) + 7);
    assert.deepEqual(cookingXp(f), [248]);
  }
});

test("each brew: its Cooking level checked as the main ingredient goes in (boosts count), its XP at the valve", (t) => {
  BREWS.forEach(([, name, level, xp, ingredient, amount], order) => {
    const f = actor(t, "aldarin", { cooking: level - 1 });
    if (order !== 9) {
      give(f, I.BUCKET_OF_WATER, 2); use(f, I.BUCKET_OF_WATER, "aldarin");
      give(f, I.BARLEY_MALT, 2); use(f, I.BARLEY_MALT, "aldarin");
    }
    lines(f);
    give(f, I[ingredient], amount);
    use(f, I[ingredient], "aldarin");
    assert.deepEqual(boxes(f), [`You need a Cooking level of ${level} to brew ${name}.`], name);
    assert.equal(count(f, I[ingredient]), amount, "nothing taken");
    f.p.getSkillManager().setCurrentLevel(core.Skill.COOKING, level, false); // a boost of one
    use(f, I[ingredient], "aldarin");
    assert.equal(vat(f, "aldarin"), brewVat(order), name);
    assert.equal(count(f, I[ingredient]), 0);
    if (order === 9) assert.equal(count(f, I.BUCKET), 4, "the mush leaves its buckets");
    give(f, I.ALE_YEAST); use(f, I.ALE_YEAST, "aldarin");
    const roll = t.mock.method(Math, "random", () => 127 / 128);
    advance(f, 3 * CYCLE);
    roll.mock.restore();
    click(f, "aldarin", "valve");
    assert.deepEqual(cookingXp(f), [xp], name);
  });
});

test("the order and amounts: refusals take nothing, the stuff only after the malt and never in cider", (t) => {
  const f = actor(t);
  const refused = (id, n, line) => {
    give(f, id, n);
    use(f, id, "keldagrim");
    assert.deepEqual(seen(f), [line], "no animation for a refusal");
    assert.equal(count(f, id), n, "nothing taken");
    f.p.getInventory().deleteNumber(id, n);
  };
  refused(I.BARLEY_MALT, 2, "This isn't the right time to be adding barley malt.");
  refused(I.THE_STUFF, 1, "This isn't the right time to be adding The Stuff.");
  refused(I.HAMMERSTONE_HOPS, 4, "This isn't the right time to be adding Hammerstone hops.");
  refused(I.ALE_YEAST, 1, "This isn't the right time to be adding ale yeast.");
  refused(I.BUCKET_OF_WATER, 1, "You need two buckets of water for the vat.");
  give(f, I.BUCKET_OF_WATER, 2); use(f, I.BUCKET_OF_WATER, "keldagrim");
  boxes(f);
  refused(I.BUCKET_OF_WATER, 2, "This isn't the right time to be adding water.");
  refused(I.APPLE_MUSH, 4, "This isn't the right time to be adding Apple mush.");
  refused(I.BARLEY_MALT, 1, "You need two barley malts for the vat.");
  give(f, I.BARLEY_MALT, 2); use(f, I.BARLEY_MALT, "keldagrim");
  boxes(f);
  refused(I.HAMMERSTONE_HOPS, 3, "You need four hammerstone hops for the vat.");
  give(f, I.THE_STUFF); use(f, I.THE_STUFF, "keldagrim");
  boxes(f);
  refused(I.THE_STUFF, 1, "This isn't the right time to be adding The Stuff.");
  give(f, I.OAK_ROOTS, 1); use(f, I.OAK_ROOTS, "keldagrim");
  assert.deepEqual([vat(f), count(f, I.OAK_ROOTS)], [brewVat(6), 0], "Axeman's folly takes one oak root (Wiki)");
  boxes(f);
  refused(I.HAMMERSTONE_HOPS, 4, "This isn't the right time to be adding Hammerstone hops.");
  // Cider: the mush into the empty vat; the stuff refused after it.
  const g = actor(t, "port-phasmatys");
  give(g, I.APPLE_MUSH, 4); use(g, I.APPLE_MUSH, "port-phasmatys");
  assert.deepEqual(seen(g), [...POUR, "You add some apple mush to the vat."]);
  assert.equal(vat(g, "port-phasmatys"), brewVat(9));
  give(g, I.THE_STUFF); use(g, I.THE_STUFF, "port-phasmatys");
  assert.deepEqual(seen(g), ["This isn't the right time to be adding The Stuff."]);
  assert.equal(count(g, I.THE_STUFF), 1);
});

test("the outcome roll: bad 16/128, mature 6/128 (82/128 with the stuff), the rest normal; cider bad as bad cider", (t) => {
  const outcome = (order, stuff, roll) => {
    const f = actor(t);
    const extra = t.mock.method(Math, "random", () => 0);
    brew(f, "keldagrim", order, { stuff });
    extra.mock.restore();
    const random = t.mock.method(Math, "random", () => roll / 128);
    advance(f, 3 * CYCLE);
    random.mock.restore();
    return vat(f);
  };
  assert.equal(outcome(2, false, 15.5), 64, "bad ale");
  assert.equal(outcome(2, false, 16), brewVat(2) + 4, "mature");
  assert.equal(outcome(2, false, 21.5), brewVat(2) + 4);
  assert.equal(outcome(2, false, 22), brewVat(2) + 3, "normal");
  assert.equal(outcome(2, true, 97.5), brewVat(2) + 4, "mature with the stuff");
  assert.equal(outcome(2, true, 98), brewVat(2) + 3);
  assert.equal(outcome(9, false, 0), 65, "bad cider");
  assert.equal(outcome(9, false, 16), brewVat(9) + 4, "mature cider");
});

test("the stuff adds 0-13 growth ticks, drawn when the yeast goes in", (t) => {
  const f = actor(t);
  const extra = t.mock.method(Math, "random", () => 0.999);
  brew(f, "keldagrim", 0, { stuff: true });
  extra.mock.restore();
  advance(f, 15 * CYCLE);
  assert.equal(vat(f), brewVat(0) + 2, "still fermenting after 15 cycles");
  const roll = t.mock.method(Math, "random", () => 127 / 128);
  advance(f, CYCLE);
  roll.mock.restore();
  assert.equal(vat(f), brewVat(0) + 3, "done on the sixteenth");
  const g = actor(t);
  brew(g, "keldagrim", 0);
  advance(g, 2 * CYCLE);
  assert.equal(vat(g), brewVat(0) + 2, "without it, two cycles are not enough");
});

test("a brew turns on its growth tick while the player is about, with no advance", (t) => {
  const f = actor(t);
  // The player's next 640-minute growth tick, from Farming's clock; the yeast goes in 2.5 game ticks before it.
  const clock = { player: f.p, at: Date.now(), minutes: 640, nextAt: null, period: null };
  PM.emitCustomEvent("farming:growth-clock", clock);
  assert.equal(clock.period, CYCLE);
  let now = clock.nextAt - 1500;
  t.mock.method(Date, "now", () => now);
  brew(f, "keldagrim", 0);
  tick(3);
  assert.equal(vat(f), brewVat(0) + 1, "not before the growth tick");
  now = clock.nextAt + 1;
  tick(3);
  assert.equal(vat(f), brewVat(0) + 2, "brewing_2 on the growth tick, by the engine's own task");
});

test("a brew turns on its growth tick after a relog, with no interaction", (t) => {
  const f = actor(t);
  const clock = { player: f.p, at: Date.now(), minutes: 640, nextAt: null, period: null };
  PM.emitCustomEvent("farming:growth-clock", clock);
  let now = clock.nextAt - 1500;
  t.mock.method(Date, "now", () => now);
  brew(f, "keldagrim", 0);
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  tick(3);
  assert.equal(vat(f), brewVat(0) + 1, "not before the growth tick");
  now = clock.nextAt + 1;
  tick(3);
  assert.equal(vat(f), brewVat(0) + 2, "brewing_2 on the growth tick, by the task the login schedules");
});

test("a Kelda stout and an ale fermenting at once: the stout turns on its own timer while the ale waits for its growth tick", (t) => {
  const f = actor(t, "keldagrim", { register: false });
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const clock = { player: f.p, at: now, minutes: 640, nextAt: null, period: null };
  PM.emitCustomEvent("farming:growth-clock", clock);
  f.p.setAttribute(STATE, {
    keldagrim: { vat: 69, barrel: 0, halfAt: now + 3000, doneAt: now + 6000 },
    "port-phasmatys": { vat: brewVat(0) + 1, barrel: 0, left: 3, nextAt: clock.nextAt + clock.period, period: clock.period },
  });
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  for (let i = 0; i < 12; i++) { tick(1); now += 600; }
  assert.deepEqual([vat(f, "keldagrim"), vat(f, "port-phasmatys")], [71, brewVat(0) + 1], "the stout brewed after its six seconds, the ale hours from its growth tick");
});

test("the client's bootstrap gets every vat and barrel varbit again", (t) => {
  const f = actor(t);
  brew(f, "keldagrim", 0);
  const sender = f.p.getPacketSender();
  const send = sender.sendVarbit.bind(sender);
  const sent = new Map();
  t.mock.method(sender, "sendVarbit", (id, value) => { sent.set(id, value); return send(id, value); });
  PM.emitCustomEvent("player:bootstrap-complete", { player: f.p, username: f.p.getUsername() });
  const values = Object.values(BREWERIES).map((b) => [sent.get(b.vatVarbit), sent.get(b.barrelVarbit)]);
  assert.deepEqual(values, [[brewVat(0) + 1, 0], [0, 0], [0, 0], [0, 0]]);
});

test("a brew started at another growth rate takes the new one, as Farming's patches do", (t) => {
  const Model = require("../plugins/skills/farming/Model.Farming");
  const f = actor(t);
  const clock = { player: f.p, at: Date.now(), minutes: 640, nextAt: null, period: null };
  PM.emitCustomEvent("farming:growth-clock", clock);
  const now = clock.nextAt + 1000;
  t.mock.method(Date, "now", () => now);
  brew(f, "keldagrim", 0);
  const first = f.p.getAttribute(STATE).keldagrim.nextAt - now;
  assert.equal(first, CYCLE - 1000);
  // The world restarts at twice the speed: the rest of the cycle and the cycles after it halve.
  Model.setGrowthMultiplier(2);
  t.after(() => Model.setGrowthMultiplier(1));
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  const entry = f.p.getAttribute(STATE).keldagrim;
  assert.deepEqual([entry.nextAt - now, entry.period], [first / 2, CYCLE / 2]);
  advance(f, first / 2 + CYCLE - 1000);
  assert.equal(vat(f), brewVat(0) + 2);
  const roll = t.mock.method(Math, "random", () => 127 / 128);
  advance(f, 2000);
  roll.mock.restore();
  assert.equal(vat(f), brewVat(0) + 3, "done on the third tick at the new rate");
  // Back from twice the speed to the normal one: the rest of the tick and the cycles after it double.
  const g = actor(t);
  brew(g, "keldagrim", 0);
  const fast = g.p.getAttribute(STATE).keldagrim;
  assert.equal(fast.period, CYCLE / 2);
  const left = fast.nextAt - now;
  Model.setGrowthMultiplier(1);
  PM.emitPlayerLogin({ player: g.p, username: g.p.getUsername(), isNewAccount: false });
  const slow = g.p.getAttribute(STATE).keldagrim;
  assert.deepEqual([slow.nextAt - now, slow.period], [left * 2, CYCLE]);
});

test("the valve: an empty vat (RSProx 378), an unfinished brew lost as unfermented liquid, bad ale, a full barrel; Drain", (t) => {
  const f = actor(t);
  click(f, "keldagrim", "valve");
  assert.deepEqual(boxes(f), ["There's no point in doing that as the vat is empty."]);
  // Beside the valve now: the box comes a tick after the click.
  click(f, "keldagrim", "valve", 1, 0);
  tick(1);
  assert.deepEqual(boxes(f), [], "nothing on the click's tick");
  tick(1);
  assert.deepEqual(boxes(f), ["There's no point in doing that as the vat is empty."]);
  assert.deepEqual(lines(f).filter((line) => /^(anim|sound)/.test(line)), [], "no animation or sound");
  brew(f, "keldagrim", 3);
  click(f, "keldagrim", "valve");
  assert.deepEqual(seen(f), [...VALVE, "You turn the valve, filling the barrel with unfermented liquid."]);
  assert.deepEqual([vat(f), barrel(f)], [0, 4]);
  assert.deepEqual(cookingXp(f), []);
  give(f, I.BEER_GLASS);
  use(f, I.BEER_GLASS, "keldagrim", "barrel");
  assert.deepEqual(seen(f), ["The contents of this barrel can only be drained."]);
  give(f, I.BUCKET_OF_WATER, 2); use(f, I.BUCKET_OF_WATER, "keldagrim");
  boxes(f);
  click(f, "keldagrim", "valve");
  assert.deepEqual(seen(f), ["The barrel needs to be empty before you turn the valve."], "no push for a refusal");
  assert.deepEqual([vat(f), barrel(f)], [1, 4], "the water stays");
  click(f, "keldagrim", "barrel", 1);
  assert.deepEqual(seen(f), ["You drain the barrel."]);
  assert.equal(barrel(f), 0);
  click(f, "keldagrim", "valve");
  assert.equal(barrel(f), 4, "water alone is unfinished too");
  click(f, "keldagrim", "barrel", 1);
  const g = actor(t, "aldarin");
  brew(g, "aldarin", 0);
  const bad = t.mock.method(Math, "random", () => 0);
  advance(g, 3 * CYCLE);
  bad.mock.restore();
  click(g, "aldarin", "valve");
  assert.deepEqual(seen(g), [...VALVE, "You turn the valve, filling the barrel with bad ale."]);
  assert.deepEqual([vat(g, "aldarin"), barrel(g, "aldarin"), cookingXp(g).length], [0, 1, 0], "no XP for bad ale");
  click(g, "aldarin", "barrel", 1);
  assert.equal(barrel(g, "aldarin"), 0);
});

test("the valve: a stuff brew turned early leaves nothing of it behind; two turns in one tick give one result", (t) => {
  const f = actor(t);
  brew(f, "keldagrim", 0, { stuff: true });
  click(f, "keldagrim", "valve");
  assert.deepEqual([vat(f), barrel(f)], [0, 4], "lost as unfermented liquid, left in the barrel");
  boxes(f);
  give(f, I.BUCKET_OF_WATER, 2); use(f, I.BUCKET_OF_WATER, "keldagrim");
  give(f, I.BARLEY_MALT, 2); use(f, I.BARLEY_MALT, "keldagrim");
  give(f, I.THE_STUFF); use(f, I.THE_STUFF, "keldagrim");
  assert.deepEqual(boxes(f).slice(-1), ["You add The Stuff to the mixture in the vat."], "the next brew takes the stuff");
  assert.equal(count(f, I.THE_STUFF), 0);
  // A finished brew, its valve turned twice on one tick (two interactions, as the packet path collapses two
  // clicks on one tick into one).
  const g = actor(t);
  brew(g, "keldagrim", 0);
  const roll = t.mock.method(Math, "random", () => 127 / 128);
  advance(g, 3 * CYCLE);
  roll.mock.restore();
  boxes(g);
  const { valve, valveAt } = BREWERIES.keldagrim;
  const object = core.MapObjects.get(valve, at(...valveAt), null);
  for (let turn = 0; turn < 2; turn++) {
    PM.emitObjectInteraction({ player: g.p, object, objectId: valve, definition: core.ObjectDefinition.forId(valve), clickType: 1,
      location: at(...valveAt), handled: false });
  }
  tick(3);
  assert.deepEqual(boxes(g), ["You turn the valve, filling the barrel with Dwarven Stout."]);
  assert.deepEqual([cookingXp(g), barrel(g)], [[215], brewBarrel(0) + 7]);
});

/**
 * The use of item `id` on the Keldagrim loc of `kind` as the plugins get it, on this tick (the packet path turns two
 * uses on one tick into one); returns whether a plugin took it.
 */
function emitUse(f, id, kind = "vat") {
  const b = BREWERIES.keldagrim;
  const [x, y, z] = b[`${kind}At`];
  const slot = f.p.getInventory().getSlotForItemId(id);
  const event = { player: f.p, object: core.MapObjects.get(b[kind], at(x, y, z), null), objectId: b[kind], item: f.p.getInventory().getItems()[slot],
    itemId: id, itemSlot: slot, definition: core.ObjectDefinition.forId(b[kind]), location: { x, y, z }, handled: false };
  return PM.emitItemOnObject(event);
}

/** `f` with eight pints of Dwarven Stout in the Keldagrim barrel. */
function fullBarrel(t, f) {
  brew(f, "keldagrim", 0);
  const roll = t.mock.method(Math, "random", () => 127 / 128);
  advance(f, 3 * CYCLE);
  roll.mock.restore();
  click(f, "keldagrim", "valve");
  assert.equal(barrel(f), brewBarrel(0) + 7);
  f.p.getDialogueManager().reset();
  lines(f);
}

/**
 * Water on the vat and a glass on the barrel: `[vat or barrel, item, what it leaves]` before and after one use, and
 * after one with enough for two; `other` is the next step's item (the malt, a keg).
 */
const TIMED = {
  water: { kind: "vat", item: () => I.BUCKET_OF_WATER, other: () => I.BARLEY_MALT, ready: (t, f, uses = 1) => give(f, I.BUCKET_OF_WATER, 2 * uses),
    state: (f) => [vat(f), count(f, I.BUCKET_OF_WATER), count(f, I.BUCKET)], before: [0, 2, 0], after: [1, 0, 2], afterOneOfTwo: [1, 2, 2],
    box: "You add some water to the vat." },
  glass: { kind: "barrel", item: () => I.BEER_GLASS, other: () => I.CALQUAT_KEG, ready: (t, f, uses = 1) => { fullBarrel(t, f); give(f, I.BEER_GLASS, uses); },
    state: (f) => [barrel(f), count(f, I.BEER_GLASS), count(f, I.DWARVEN_STOUT)], before: [brewBarrel(0) + 7, 1, 0], after: [brewBarrel(0) + 6, 0, 1],
    afterOneOfTwo: [brewBarrel(0) + 6, 1, 1],
    box: "You fill the glass with Dwarven Stout. There are now seven pints left in the barrel." },
};

test("water and a glass take effect a tick after the use: the items, the vat or barrel and the box (Bandit-HaxUnit's local rsprox recording 20261104T143745-d73fc6a)", (t) => {
  for (const [name, use] of Object.entries(TIMED)) {
    const f = actor(t);
    use.ready(t, f);
    assert.equal(emitUse(f, use.item(), use.kind), true, name);
    assert.deepEqual([use.state(f), boxes(f), current(f)], [use.before, [], undefined], `${name}: nothing yet on the use's tick`);
    tick(1);
    assert.deepEqual([use.state(f), boxes(f)], [use.after, [use.box]], `${name}: a tick later`);
  }
});

test("water and a glass: more uses on the same tick do nothing; an item gone or a logout before the next tick leaves all as it was", (t) => {
  for (const [name, use] of Object.entries(TIMED)) {
    const twice = actor(t);
    use.ready(t, twice, 2);
    give(twice, use.other(), 2);
    emitUse(twice, use.item(), use.kind);
    emitUse(twice, use.item(), use.kind);
    emitUse(twice, use.other(), use.kind);
    tick(2);
    assert.deepEqual([use.state(twice), count(twice, use.other()), boxes(twice)], [use.afterOneOfTwo, 2, [use.box]],
      `${name}: one use's worth, the next step's item neither taken nor refused`);
    const dropped = actor(t);
    use.ready(t, dropped);
    emitUse(dropped, use.item(), use.kind);
    dropped.p.getInventory().deleteNumber(use.item(), 1);
    tick(2);
    assert.deepEqual([use.state(dropped), boxes(dropped)], [[use.before[0], use.before[1] - 1, use.before[2]], []], `${name}: an item gone takes and shows nothing`);
    give(dropped, use.item());
    emitUse(dropped, use.item(), use.kind);
    tick(1);
    assert.deepEqual([use.state(dropped), boxes(dropped)], [use.after, [use.box]], `${name}: the next use works`);
    const away = actor(t);
    use.ready(t, away);
    emitUse(away, use.item(), use.kind);
    PM.emitPlayerLogout({ player: away.p, username: away.p.getUsername() });
    tick(2);
    assert.deepEqual([use.state(away), boxes(away)], [use.before, []], `${name}: a logout takes and shows nothing`);
    PM.emitPlayerLogin({ player: away.p, username: away.p.getUsername(), isNewAccount: false });
    emitUse(away, use.item(), use.kind);
    tick(1);
    assert.deepEqual([use.state(away), boxes(away)], [use.after, [use.box]], `${name}: the use works after the login`);
  }
});

/** `f` uses item `id` on the brewery's loc of `kind` and ticks until the use lands; what `f` got on that tick. */
function useLanding(f, id, kind = "vat", brewery = "keldagrim") {
  f.p.getDialogueManager().reset();
  lines(f);
  const b = BREWERIES[brewery];
  UseItemPacketListener.itemOnObject(f.p, 0, b[kind], id, f.p.getInventory().getSlotForItemId(id), b[`${kind}At`][0], b[`${kind}At`][1]);
  for (let i = 0; i < 6 && !f.log.length; i++) tick(1);
  return seen(f);
}

test("each use at the vat and barrel plays what the recording shows on the click's tick and shows its box a tick later", (t) => {
  const step = (f, id, kind, played, box, brewery) => {
    assert.deepEqual(useLanding(f, id, kind, brewery), played, `${box}: on the click's tick`);
    tick(1);
    assert.deepEqual(seen(f), [box], `${box}: a tick later`);
  };
  const f = actor(t);
  give(f, I.BUCKET_OF_WATER, 2);
  step(f, I.BUCKET_OF_WATER, "vat", POUR, "You add some water to the vat.");
  give(f, I.BARLEY_MALT, 2);
  step(f, I.BARLEY_MALT, "vat", SPRINKLE, "You add some barley malt to the vat.");
  give(f, I.THE_STUFF);
  step(f, I.THE_STUFF, "vat", SPRINKLE, "You add The Stuff to the mixture in the vat.");
  give(f, I.HAMMERSTONE_HOPS, 4);
  step(f, I.HAMMERSTONE_HOPS, "vat", SPRINKLE, "You add some hammerstone hops to the vat.");
  give(f, I.ALE_YEAST);
  const extra = t.mock.method(Math, "random", () => 0);
  step(f, I.ALE_YEAST, "vat", SPRINKLE, "You add a pot of ale yeast into the vat and the contents begin to ferment.");
  extra.mock.restore();
  const roll = t.mock.method(Math, "random", () => 127 / 128);
  advance(f, 3 * CYCLE);
  roll.mock.restore();
  click(f, "keldagrim", "valve");
  give(f, I.BEER_GLASS);
  step(f, I.BEER_GLASS, "barrel", FILL_GLASS, "You fill the glass with Dwarven Stout. There are now seven pints left in the barrel.");
  give(f, I.CALQUAT_KEG);
  step(f, I.CALQUAT_KEG, "barrel", FILL_KEG, "You fill the keg with Dwarven Stout. There are now three pints left in the barrel.");
  const cider = actor(t, "port-phasmatys");
  give(cider, I.APPLE_MUSH, 4);
  step(cider, I.APPLE_MUSH, "vat", POUR, "You add some apple mush to the vat.", "port-phasmatys");
  const stout = actor(t);
  QuestRuntime.questNamed("Forgettable Tale...").setStage(stout.p, 7);
  give(stout, I.BUCKET_OF_WATER, 2); use(stout, I.BUCKET_OF_WATER, "keldagrim");
  give(stout, I.BARLEY_MALT, 2); use(stout, I.BARLEY_MALT, "keldagrim");
  give(stout, I.KELDA_HOPS);
  step(stout, I.KELDA_HOPS, "vat", SPRINKLE, "You add some kelda hops to the vat.");
});

test("calquat kegs: cut from the fruit, four pints from the barrel each, drunk a pint at a time down to the empty keg", async (t) => {
  const f = actor(t);
  give(f, I.KNIFE); give(f, I.CALQUAT_FRUIT, 2);
  const knife = f.p.getInventory().getSlotForItemId(I.KNIFE);
  UseItemPacketListener.itemOnItem(f.p, knife, f.p.getInventory().getSlotForItemId(I.CALQUAT_FRUIT));
  assert.deepEqual([count(f, I.CALQUAT_FRUIT), count(f, I.CALQUAT_KEG), count(f, I.KNIFE)], [1, 1, 1]);
  assert.deepEqual(seen(f), ["anim farming_keg_scoop"]);
  UseItemPacketListener.itemOnItem(f.p, f.p.getInventory().getSlotForItemId(I.CALQUAT_FRUIT), knife);
  assert.deepEqual([count(f, I.CALQUAT_FRUIT), count(f, I.CALQUAT_KEG)], [0, 2]);
  brew(f, "keldagrim", 7);
  const roll = t.mock.method(Math, "random", () => 127 / 128);
  advance(f, 3 * CYCLE);
  roll.mock.restore();
  click(f, "keldagrim", "valve");
  boxes(f);
  give(f, I.BEER_GLASS);
  use(f, I.BEER_GLASS, "keldagrim", "barrel");
  use(f, I.CALQUAT_KEG, "keldagrim", "barrel");
  assert.equal(current(f).getItemId(), I.CHEFS_DELIGHT_4_);
  use(f, I.CALQUAT_KEG, "keldagrim", "barrel");
  assert.deepEqual(seen(f), [
    ...FILL_GLASS, "You fill the glass with Chef's Delight. There are now seven pints left in the barrel.",
    ...FILL_KEG, "You fill the keg with Chef's Delight. There are now three pints left in the barrel.",
    ...FILL_KEG, "You fill the keg with Chef's Delight. The barrel is now empty.",
  ]);
  assert.deepEqual([count(f, I.CHEFS_DELIGHT_4_), count(f, I.CHEFS_DELIGHT_3_), barrel(f)], [1, 1, 0]);
  // Drinking: a pint off the keg, as a glass of Chef's delight (Wiki).
  const slot = f.p.getInventory().getSlotForItemId(I.CHEFS_DELIGHT_4_);
  const before = f.p.getSkillManager().getCurrentLevel(core.Skill.COOKING);
  const op = [2, 3, 4, 5, 6, 7].find((candidate) => ItemActionPacketListener.resolveInventoryWidgetAction(I.CHEFS_DELIGHT_4_, candidate)?.option === "Drink");
  await f.c.dispatch([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: op, slot, itemId: I.CHEFS_DELIGHT_4_ }]);
  f.c.processTurnPackets();
  assert.equal(f.p.getInventory().getItems()[slot].getId(), I.CHEFS_DELIGHT_3_);
  assert.equal(f.p.getSkillManager().getCurrentLevel(core.Skill.COOKING), before + 1 + Math.floor(99 * 0.05), "Chef's delight's boost");
  assert.deepEqual(seen(f), ["anim farming_keg_drink"], "a keg's own drinking animation");
  // The glass the keg drinks as keeps Potions' swig (829).
  for (const key of [core.TimerKey.POTION, core.TimerKey.FOOD]) f.p.getTimers().cancel(key);
  const glass = f.p.getInventory().getSlotForItemId(I.CHEFS_DELIGHT);
  await f.c.dispatch([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: [2, 3, 4, 5, 6, 7].find((candidate) =>
    ItemActionPacketListener.resolveInventoryWidgetAction(I.CHEFS_DELIGHT, candidate)?.option === "Drink"), slot: glass, itemId: I.CHEFS_DELIGHT }]);
  f.c.processTurnPackets();
  assert.deepEqual([f.p.getInventory().getItems()[glass].getId(), seen(f)], [I.BEER_GLASS, ["anim 829"]]);
  const Potions = require("../plugins/items/Potions.plugin");
  const last = Potions._test.findPotionEntry(I.CHEFS_DELIGHT_1_);
  assert.equal(last.replacementId, I.CALQUAT_KEG, "the last pint leaves the empty keg");
  assert.equal(last.potion, Potions._test.findPotionEntry(I.CHEFS_DELIGHT).potion, "drunk as the glass");
  for (const id of [I.DWARVEN_STOUT_M4_, I.MIND_BOMB_4_, I.AXEMANS_FOLLY_4_, I.CIDER_M1_]) assert.ok(Potions._test.findPotionEntry(id), `keg ${id} drinks`);
  const kegDrink = core.CacheDefinitions.getSeqId("farming_keg_drink");
  for (const [key] of BREWS) {
    for (const prefix of ["", "mature_"]) {
      for (let pints = 4; pints >= 1; pints--) {
        const keg = `keg_${prefix}${key.replace(/-/g, "_")}_${pints}`;
        assert.equal(Potions._test.findPotionEntry(core.CacheDefinitions.getObjId(keg)).animation, kegDrink, `${keg} drinks with the keg's animation`);
      }
    }
  }
});

test("calquat kegs: every pint of every keg sends its glass's lines, never a potion's doses, the last too", async (t) => {
  const f = actor(t);
  const obj = (name) => core.CacheDefinitions.getObjId(name);
  const drink = async (id) => {
    for (const key of [core.TimerKey.POTION, core.TimerKey.FOOD]) f.p.getTimers().cancel(key);
    f.p.getInventory().setItem(0, new core.Item(id, 1));
    const op = [2, 3, 4, 5, 6, 7].find((candidate) => ItemActionPacketListener.resolveInventoryWidgetAction(id, candidate)?.option === "Drink");
    await f.c.dispatch([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: op, slot: 0, itemId: id }]);
    f.c.processTurnPackets();
    return lines(f).filter((line) => line.startsWith("spam: ")).map((line) => line.slice(6));
  };
  // The five glasses no source gives lines for: ours, as in Potions.
  const ale = ["You drink the ale. You feel slightly reinvigorated...", "...and slightly dizzy too."];
  const own = { axemans_folly: ale, mature_axemans_folly: ale, slayers_respite: ale, mature_slayers_respite: ale,
    mature_moonlight_mead: ["You drink the foul smelling brew.", "It tastes like something just died in your mouth."] };
  for (const [key] of BREWS) {
    for (const prefix of ["", "mature_"]) {
      const glass = `${prefix}${key.replace(/-/g, "_")}`;
      const expected = await drink(obj(glass));
      assert.equal(f.p.getInventory().getItems()[0].getId(), I.BEER_GLASS, glass);
      if (own[glass]) assert.deepEqual(expected, own[glass], glass);
      assert.ok(expected.length > 0 && expected.every((line) => !/potion/.test(line)), `${glass}: ${expected}`);
      for (let pints = 4; pints >= 1; pints--) {
        assert.deepEqual(await drink(obj(`keg_${glass}_${pints}`)), expected, `${glass} keg, pint ${5 - pints}`);
        assert.equal(f.p.getInventory().getItems()[0].getId(), pints > 1 ? obj(`keg_${glass}_${pints - 1}`) : I.CALQUAT_KEG);
      }
    }
  }
});

test("calquat kegs: a beer glass takes a pint (Wiki); a glass does not go back and kegs do not pour into each other", (t) => {
  const f = actor(t);
  const obj = (name) => core.CacheDefinitions.getObjId(name);
  const slotOf = (id, skip = -1) => f.p.getInventory().getItems().findIndex((item, slot) => slot !== skip && item?.getId() === id);
  const onItem = (a, b) => {
    const used = slotOf(a);
    UseItemPacketListener.itemOnItem(f.p, used, slotOf(b, used));
    tick(1);
  };
  const held = () => f.p.getInventory().getItems().map((item) => item?.getId() ?? -1).filter((id) => id > 0).sort((a, b) => a - b);
  give(f, obj("keg_asgarnian_ale_2")); give(f, I.BEER_GLASS, 2);
  onItem(I.BEER_GLASS, obj("keg_asgarnian_ale_2"));
  assert.deepEqual(boxes(f), ["You fill the glass with Asgarnian Ale."]);
  assert.equal(current(f).getItemId(), I.ASGARNIAN_ALE);
  assert.deepEqual([count(f, obj("keg_asgarnian_ale_1")), count(f, I.ASGARNIAN_ALE), count(f, I.BEER_GLASS)], [1, 1, 1]);
  onItem(obj("keg_asgarnian_ale_1"), I.BEER_GLASS);
  assert.deepEqual(boxes(f), ["You fill the glass with Asgarnian Ale."], "the keg used on the glass too");
  assert.deepEqual([count(f, I.CALQUAT_KEG), count(f, I.ASGARNIAN_ALE), count(f, I.BEER_GLASS)], [1, 2, 0], "the last pint leaves the empty keg");
  give(f, obj("keg_mature_cider_4")); give(f, I.BEER_GLASS);
  onItem(I.BEER_GLASS, obj("keg_mature_cider_4"));
  assert.deepEqual(boxes(f), ["You fill the glass with mature cider."]);
  assert.deepEqual([count(f, obj("keg_mature_cider_3")), count(f, obj("mature_cider"))], [1, 1]);
  // Refused: a glass back into a keg, a keg on a keg (full or empty), whichever way round.
  give(f, obj("keg_asgarnian_ale_2"), 2);
  const before = held();
  for (const [a, b] of [[I.ASGARNIAN_ALE, obj("keg_mature_cider_3")], [obj("keg_mature_cider_3"), obj("mature_cider")],
    [obj("keg_asgarnian_ale_2"), obj("keg_asgarnian_ale_2")], [obj("keg_mature_cider_3"), I.CALQUAT_KEG], [I.CALQUAT_KEG, obj("keg_asgarnian_ale_2")]]) {
    onItem(a, b);
    assert.deepEqual(lines(f), ["Nothing interesting happens."], `${a} on ${b}`);
  }
  assert.deepEqual(held(), before, "nothing poured");
  // Potions' family for a keg ends in the empty keg, not the glass it drinks as.
  const request = { itemId: obj("keg_asgarnian_ale_4"), family: null };
  PM.emitCustomEvent("potions:dose-family", request);
  assert.deepEqual(request.family?.byDose, [I.CALQUAT_KEG, ...[1, 2, 3, 4].map((n) => obj(`keg_asgarnian_ale_${n}`))]);
});

/**
 * `f` uses four cooking apples on the press loc `loc` at `tile` and waits for them to go in; returns the tile `f`
 * stood on on that tick (tick 0).
 */
function crushAt(f, loc, tile) {
  f.p.getDialogueManager().reset();
  const before = count(f, I.COOKING_APPLE);
  UseItemPacketListener.itemOnObject(f.p, 0, loc, I.COOKING_APPLE, f.p.getInventory().getSlotForItemId(I.COOKING_APPLE), tile[0], tile[1]);
  for (let i = 0; i < 8 && count(f, I.COOKING_APPLE) === before; i++) tick(1);
  assert.equal(count(f, I.COOKING_APPLE), before - 4, "the apples went in");
  return tileOf(f);
}

/** The tile graphics `f` is sent from now on, each `[id, x, y, z]`. */
function tileGraphics(t, f) {
  const sent = [];
  const sender = f.p.getPacketSender();
  const send = sender.sendGraphic.bind(sender);
  t.mock.method(sender, "sendGraphic", (graphic, location) => {
    sent.push([graphic.id, location.getX(), location.getY(), location.getZ()]);
    return send(graphic, location);
  });
  return sent;
}

/** The full press `f` is shown at `tile` (`own` when it is their own loc), or null. */
function fullPress(f, tile, id = PRESS_FULL) {
  const object = core.MapObjects.getPrivateArea(f.p, id, at(...tile));
  return object ? { id: object.getId(), own: object.getOwner() === f.p, type: object.getType(), face: object.getFace() } : null;
}

test("the apple press: four cooking apples, Cooking 14, the mush into a carried bucket 15 ticks on, or later with one", (t) => {
  const f = actor(t, "keldagrim", { cooking: 13 });
  const tile = BREWERIES.keldagrim.pressAt;
  give(f, I.COOKING_APPLE, 4);
  use(f, I.COOKING_APPLE, "keldagrim", "press");
  assert.deepEqual(boxes(f), ["You need a Cooking level of 14 to make apple mush."]);
  f.p.getSkillManager().setCurrentLevel(core.Skill.COOKING, 14, false);
  f.p.getInventory().deleteNumber(I.COOKING_APPLE, 1);
  use(f, I.COOKING_APPLE, "keldagrim", "press");
  assert.deepEqual(boxes(f), ["You need four cooking apples to fill the press."]);
  give(f, I.COOKING_APPLE); give(f, I.BUCKET);
  lines(f);
  const sent = [];
  const sender = f.p.getPacketSender();
  const send = sender.sendObject.bind(sender);
  t.mock.method(sender, "sendObject", (object) => { sent.push(object.getId()); return send(object); });
  const slot = f.p.getInventory().getSlotForItemId(I.COOKING_APPLE);
  UseItemPacketListener.itemOnObject(f.p, 0, PRESS_EMPTY, I.COOKING_APPLE, slot, tile[0], tile[1]);
  let ticks = 0;
  while (count(f, I.COOKING_APPLE) === 4 && ticks < 5) { tick(1); ticks++; }
  assert.equal(count(f, I.COOKING_APPLE), 0, "all four on one tick");
  assert.equal(fullPress(f, tile), null, "not full on the apples' tick");
  tick(1);
  assert.deepEqual(fullPress(f, tile), { id: PRESS_FULL, own: true, type: 10, face: 0 }, "the full press is the player's own loc");
  const other = actor(t);
  assert.equal(fullPress(other, tile), null, "another player sees the empty press");
  for (let i = 2; i < 15; i++) {
    tick(1);
    assert.equal(count(f, I.APPLE_MUSH), 0, `not yet at ${i}`);
  }
  tick(1);
  assert.deepEqual([count(f, I.APPLE_MUSH), count(f, I.BUCKET)], [1, 0], "15 ticks after the apples (Wiki)");
  assert.equal(fullPress(f, tile), null, "the press is empty again");
  assert.deepEqual(sent, [PRESS_EMPTY], "the map's empty press is drawn back");
  const log = lines(f);
  assert.deepEqual(log.filter((line) => line.startsWith("sound")), ["sound 1213", "sound 1213", "sound 2401"]);
  assert.deepEqual(log.filter((line) => line.startsWith("anim")), [`anim ${core.CacheDefinitions.getSeqId("human_applecrush")}`]);
  assert.deepEqual(cookingXp(f), [], "no XP (Wiki)");
  // Without a bucket the mush waits in the press for one, used on the full press the client shows.
  give(f, I.COOKING_APPLE, 4);
  use(f, I.COOKING_APPLE, "keldagrim", "press");
  tick(15);
  assert.equal(count(f, I.APPLE_MUSH), 1);
  give(f, I.COOKING_APPLE, 4);
  useOn(f, I.COOKING_APPLE, PRESS_FULL, tile);
  assert.deepEqual(boxes(f), ["The press is already full."]);
  give(f, I.BUCKET);
  useOn(f, I.BUCKET, PRESS_FULL, tile);
  assert.deepEqual([count(f, I.APPLE_MUSH), count(f, I.BUCKET), count(f, I.COOKING_APPLE)], [2, 0, 4]);
  assert.equal(fullPress(f, tile), null);
});

test("the apple press: onto the press the tick after the apples with the crush and its spotanim, back down on tick 8 (i73YlA4oifM)", (t) => {
  const f = actor(t);
  const tile = BREWERIES.keldagrim.pressAt;
  const graphics = tileGraphics(t, f);
  give(f, I.COOKING_APPLE, 4);
  const from = crushAt(f, PRESS_EMPTY, tile);
  assert.notDeepEqual(from, tile, "beside the press on the apples' tick");
  assert.deepEqual([seen(f), graphics], [[], []]);
  tick(1);
  assert.deepEqual(tileOf(f), tile, "on the press on tick 1");
  const up = f.p.getForceMovement();
  assert.deepEqual([up.getStart().getX(), up.getStart().getY(), up.getEnd().getX(), up.getEnd().getY()],
    [from[0], from[1], tile[0] - from[0], tile[1] - from[1]], "an exact move from where they stood");
  assert.deepEqual(seen(f), ["sound squish_apples", "anim human_applecrush"]);
  assert.deepEqual(graphics, [[core.CacheDefinitions.getSpotanimId("farming_applebarrel_forcrush_spotanim"), ...tile]], "the brewery press's spotanim on its tile");
  for (let i = 2; i <= 7; i++) {
    tick(1);
    assert.deepEqual(tileOf(f), tile, `still on the press on tick ${i}`);
  }
  assert.deepEqual([f.p.getMovementQueue().isMovementBlocked(), f.p.isLocked()], [true, true], "held there: no walking or teleport");
  tick(1);
  assert.deepEqual(tileOf(f), from, "back down on tick 8, on the tile they came from");
  const down = f.p.getForceMovement();
  assert.deepEqual([down.getStart().getX(), down.getStart().getY(), down.getEnd().getX(), down.getEnd().getY()],
    [tile[0], tile[1], from[0] - tile[0], from[1] - tile[1]], "an exact move back");
  tick(1);
  assert.deepEqual([f.p.getMovementQueue().isMovementBlocked(), f.p.isLocked(), tileOf(f)], [false, false, from], "free again");
  assert.equal(graphics.length, 1, "one spotanim");
  assert.deepEqual(seen(f).filter((line) => line === "anim human_applecrush"), [], "one crush");
});

test("the apple press: a logout while crushing leaves the mush in the press, shown full at the next login", (t) => {
  const f = actor(t, "burgh-de-rott");
  completeBloodMoonRises(f);
  const tile = BREWERIES["burgh-de-rott"].pressAt;
  give(f, I.COOKING_APPLE, 4);
  const from = crushAt(f, PRESS_EMPTY, tile);
  tick(3);
  assert.deepEqual(fullPress(f, tile), { id: PRESS_FULL, own: true, type: 10, face: 3 }, "the Burgh press keeps the map's face");
  assert.deepEqual(tileOf(f), tile, "crushing on the press");
  // Marked as Player.onLogout marks it: another plugin's logout hook cancels the player's tasks before Agility's
  // own hook runs, and the obstacle runner lands a run cancelled while logging out on its end tile.
  f.p.loggingOut = true;
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  f.p.loggingOut = false;
  assert.equal(fullPress(f, tile), null, "gone with the player");
  assert.deepEqual([tileOf(f), f.p.getMovementQueue().isMovementBlocked()], [from, false], "saved off the press, on the tile they came from");
  tick(15);
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  assert.equal(fullPress(f, tile)?.face, 3, "full again at login");
  give(f, I.BUCKET);
  useOn(f, I.BUCKET, PRESS_FULL, tile);
  assert.deepEqual([count(f, I.APPLE_MUSH), count(f, I.BUCKET)], [1, 0]);
  assert.equal(fullPress(f, tile), null);
});

test("the apple press: a death on the press puts the player back down on the tile they came from", (t) => {
  const f = actor(t);
  const tile = BREWERIES.keldagrim.pressAt;
  give(f, I.COOKING_APPLE, 4);
  const from = crushAt(f, PRESS_EMPTY, tile);
  tick(3);
  assert.deepEqual(tileOf(f), tile);
  f.p.setHitpoints(0);
  tick(1);
  assert.deepEqual(tileOf(f), from);
});

test("the apple press: a teleport by content while on the press is not undone by the move back down", (t) => {
  const f = actor(t);
  const tile = BREWERIES.keldagrim.pressAt;
  give(f, I.COOKING_APPLE, 4);
  crushAt(f, PRESS_EMPTY, tile);
  tick(2);
  assert.deepEqual(tileOf(f), tile, "on the press on tick 2");
  // As an admin's or the agent's teleport moves them: past the runner's hold.
  TeleportHandler.teleport(f.p, at(3212, 3424, 0), TeleportType.NORMAL, false);
  tick(12);
  assert.deepEqual([tileOf(f), f.p.getMovementQueue().isMovementBlocked()], [[3212, 3424, 0], false],
    "where the teleport put them after tick 8, free to walk");
});

test("the apple press: mush waiting in the press at a logout is shown full at the next login, a carried bucket untouched", (t) => {
  const f = actor(t, "port-phasmatys");
  const tile = BREWERIES["port-phasmatys"].pressAt;
  give(f, I.COOKING_APPLE, 4);
  use(f, I.COOKING_APPLE, "port-phasmatys", "press");
  tick(15);
  assert.deepEqual([count(f, I.APPLE_MUSH), f.p.getAttribute(STATE)["port-phasmatys"].press], [0, 2], "crushed, the mush waiting for a bucket");
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  assert.equal(fullPress(f, tile), null, "gone with the player");
  give(f, I.BUCKET);
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  tick(2);
  assert.equal(fullPress(f, tile)?.own, true, "full again at login");
  assert.deepEqual([count(f, I.APPLE_MUSH), count(f, I.BUCKET)], [0, 1], "the carried bucket waits to be used");
  useOn(f, I.BUCKET, PRESS_FULL, tile);
  assert.deepEqual([count(f, I.APPLE_MUSH), count(f, I.BUCKET)], [1, 0]);
});

test("the Tree Gnome Stronghold orchard's apple press presses as the breweries' do, with its own state", (t) => {
  const f = actor(t);
  f.p.setLocation(at(2484, 3373, 0));
  const tile = [2484, 3374, 0];
  const empty = core.CacheDefinitions.getLocId("mourning_orchard_applebarrel_empty");
  const full = core.CacheDefinitions.getLocId("mourning_orchard_applebarrel_mush");
  const graphics = tileGraphics(t, f);
  give(f, I.COOKING_APPLE, 4);
  useOn(f, I.COOKING_APPLE, empty, tile);
  assert.equal(count(f, I.COOKING_APPLE), 0);
  assert.equal(fullPress(f, tile, full)?.own, true);
  assert.deepEqual(graphics, [[core.CacheDefinitions.getSpotanimId("applebarrel_forcrush_spotanim"), ...tile]], "the orchard press's own spotanim");
  assert.deepEqual(f.p.getAttribute(STATE), { "tree-gnome-stronghold": { vat: 0, barrel: 0, press: 1 } });
  tick(15);
  give(f, I.BUCKET);
  useOn(f, I.BUCKET, full, tile);
  assert.deepEqual([count(f, I.APPLE_MUSH), count(f, I.BUCKET)], [1, 0]);
  assert.equal(fullPress(f, tile, full), null);
  assert.equal(f.p.getAttribute(STATE), null, "nothing left to save");
  assert.equal(fullPress(f, BREWERIES.keldagrim.pressAt), null, "the brewery presses are untouched");
});

test("the apple press: while it crushes, apples and a bucket are refused and the mush waits its 15 ticks", (t) => {
  const f = actor(t);
  const tile = BREWERIES.keldagrim.pressAt;
  give(f, I.COOKING_APPLE, 8);
  crushAt(f, PRESS_EMPTY, tile);
  tick(9);
  boxes(f);
  // Free again on tick 9; the apples crush until tick 15.
  useOn(f, I.COOKING_APPLE, PRESS_FULL, tile, 2);
  assert.deepEqual([count(f, I.COOKING_APPLE), boxes(f)], [4, ["The press is already full."]], "no second load while crushing");
  give(f, I.BUCKET);
  useOn(f, I.BUCKET, PRESS_FULL, tile, 2);
  assert.deepEqual([count(f, I.APPLE_MUSH), count(f, I.BUCKET)], [0, 1], "no mush before the 15 ticks");
  tick(2);
  assert.deepEqual([count(f, I.APPLE_MUSH), count(f, I.BUCKET), count(f, I.COOKING_APPLE)], [1, 0, 4]);
});

test("two presses crush at once: each finishes its own apples", (t) => {
  const f = actor(t);
  const orchard = [2484, 3374, 0];
  give(f, I.COOKING_APPLE, 8);
  crushAt(f, PRESS_EMPTY, BREWERIES.keldagrim.pressAt);
  tick(9);
  f.p.setLocation(at(2484, 3373, 0));
  crushAt(f, core.CacheDefinitions.getLocId("mourning_orchard_applebarrel_empty"), orchard);
  assert.equal(count(f, I.COOKING_APPLE), 0);
  tick(20);
  assert.deepEqual(f.p.getAttribute(STATE), { keldagrim: { vat: 0, barrel: 0, press: 2 }, "tree-gnome-stronghold": { vat: 0, barrel: 0, press: 2 } }, "both full");
  give(f, I.BUCKET, 2);
  useOn(f, I.BUCKET, core.CacheDefinitions.getLocId("mourning_orchard_applebarrel_mush"), orchard);
  f.p.setLocation(at(...BREWERIES.keldagrim.stand));
  useOn(f, I.BUCKET, PRESS_FULL, BREWERIES.keldagrim.pressAt, 5);
  assert.deepEqual([count(f, I.APPLE_MUSH), count(f, I.BUCKET)], [2, 0]);
});

test("Mourning's End Part I: rotten apples go into the orchard press while it shows full for the player's own apples", (t) => {
  const f = actor(t);
  f.p.setLocation(at(2484, 3373, 0));
  const tile = [2484, 3374, 0];
  QuestRuntime.questNamed("Mourning's End Part I").setStage(f.p, 10);
  give(f, I.COOKING_APPLE, 4);
  crushAt(f, core.CacheDefinitions.getLocId("mourning_orchard_applebarrel_empty"), tile);
  tick(9);
  const full = core.CacheDefinitions.getLocId("mourning_orchard_applebarrel_mush");
  assert.equal(fullPress(f, tile, full)?.own, true);
  tick(15);
  give(f, I.ROTTEN_APPLES);
  lines(f);
  const from = tileOf(f);
  useOn(f, I.ROTTEN_APPLES, full, tile);
  // #8064: the same crush as the mush, on the press and down again, with the transcript's two boxes.
  assert.deepEqual([count(f, I.ROTTEN_APPLES), count(f, I.APPLE_BARREL)], [1, 0], "the quest's press answers its full loc too; a save mid-crush keeps the apples");
  assert.equal(current(f)?.text, "You use the apple press to crush your rotten apples.");
  assert.deepEqual(tileOf(f), tile, "on the press");
  assert.deepEqual(seen(f).filter((line) => line.startsWith("anim")), ["anim human_applecrush"]);
  tick(8);
  assert.deepEqual(tileOf(f), from, "down where they came from");
  assert.deepEqual([count(f, I.ROTTEN_APPLES), count(f, I.APPLE_BARREL)], [0, 1]);
  assert.equal(current(f)?.itemId, I.APPLE_BARREL);
  assert.equal(current(f)?.text, "You get a barrel full of crushed rotten apples.");
  assert.deepEqual(lines(f).filter((line) => !line.startsWith("sound") && !line.startsWith("anim")),
    ["mesbox: You get a barrel full of crushed rotten apples."], "a box, not a chat line");
});

/** An NPC of `id` beside the player, for a Talk-to. */
function npcNear(t, f, id) {
  const here = f.p.getLocation();
  const npc = core.NPC.create(id, at(here.getX() + 1, here.getY(), here.getZ()));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => core.World.getNpcs().removes(npc));
  return npc;
}

function talk(f, npc) {
  const definition = npc.getCurrentDefinition(f.p);
  return PM.emitNpcInteraction({ player: f.p, npc, definition, npcId: npc.getContentId(f.p), clickType: definition.getActions().indexOf("Talk-to") + 1, handled: false });
}

/** What the chatbox shows: a line's words, or a menu's options joined by " | ". */
function showing(f) {
  const menu = MultiChatboxPrompt.getPending(f.p);
  if (menu) return menu.options.join(" | ");
  const shown = current(f);
  return shown?.getText?.() ?? shown?.getOptions?.()?.join(" | ") ?? "";
}

/** Advances the conversation until a line or menu containing `text` shows; returns its words. */
function until(f, text, max = 20) {
  for (let i = 0; i < max; i++) {
    const words = showing(f);
    if (words.includes(text)) return words;
    f.p.getDialogueManager().advance();
    tick(1);
  }
  assert.fail(`never showed "${text}" (last: "${showing(f)}")`);
}

/** Picks the menu option that starts with `text`. */
function choose(f, text) {
  const menu = MultiChatboxPrompt.getPending(f.p);
  const index = menu?.options.findIndex((option) => option.startsWith(text)) ?? -1;
  assert.ok(index >= 0, `menu offers "${text}" (${menu?.options})`);
  MultiChatboxPrompt.handleInterfaceActionClick({ player: f.p, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot: index + 1 });
  tick(1);
}

/** A tutor's first menu (Transcript:Blandebir; Lucrezia's on video, CmpuChlD32U 07:25-07:32). */
const TUTOR_MENU = "How do I brew ales? | How do I brew cider? | What do I do once my ale has matured? | Do you have any spare ale yeast? | That's all I need to know, thanks.";

/** `f` uses an empty pot on `npc`. */
function potOn(f, npc) {
  UseItemPacketListener.itemOnNpc(f.p, 0, npc.getIndex(), I.POT, f.p.getInventory().getSlotForItemId(I.POT));
  tick(2);
}

test("the tutors' ale yeast: a pot and 25 coins at Blandebir, Lucrezia and the basement Vasile; the refusals; a pot used on each asks", (t) => {
  const f = actor(t);
  const blandebir = npcNear(t, f, 3241);
  give(f, I.POT); give(f, I.COINS, 30);
  talk(f, blandebir);
  until(f, "What do I do once my ale has matured?");
  choose(f, "Do you have any spare ale yeast?");
  until(f, "That's a good deal");
  choose(f, "That's a good deal");
  until(f, "please fill my pot");
  f.p.getDialogueManager().advance();
  tick(1);
  assert.deepEqual([count(f, I.ALE_YEAST), count(f, I.POT), count(f, I.COINS)], [1, 0, 5]);
  // Without a pot: the transcript's line, nothing sold.
  f.p.getDialogueManager().reset();
  talk(f, blandebir);
  until(f, "What do I do once my ale has matured?");
  choose(f, "Do you have any spare ale yeast?");
  until(f, "I don't have an empty pot, or enough money I'm afraid.");
  f.p.getDialogueManager().reset();
  give(f, I.COINS, 20);
  talk(f, blandebir);
  until(f, "What do I do once my ale has matured?");
  choose(f, "Do you have any spare ale yeast?");
  until(f, "I don't have an empty pot I'm afraid.");
  f.p.getDialogueManager().reset();
  // A pot and too few coins: the third refusal.
  give(f, I.POT);
  f.p.getInventory().deleteNumber(I.COINS, 1);
  talk(f, blandebir);
  until(f, "What do I do once my ale has matured?");
  choose(f, "Do you have any spare ale yeast?");
  until(f, "I don't have enough money I'm afraid.");
  assert.deepEqual([count(f, I.ALE_YEAST), count(f, I.POT), count(f, I.COINS)], [1, 1, 24]);
  f.p.getDialogueManager().reset();
  potOn(f, blandebir);
  assert.equal(showing(f), "Do you have any spare ale yeast?", "a pot used on Blandebir asks");
  f.p.getDialogueManager().reset();
  // A pot used on Lucrezia goes straight to the yeast question (video CmpuChlD32U 06:51); too few coins first.
  const g = actor(t, "aldarin");
  const lucrezia = npcNear(t, g, 14029);
  give(g, I.POT); give(g, I.COINS, 24);
  UseItemPacketListener.itemOnNpc(g.p, 0, lucrezia.getIndex(), I.POT, g.p.getInventory().getSlotForItemId(I.POT));
  tick(2);
  assert.equal(current(g).getText(), "Do you have any spare ale yeast?");
  until(g, "I don't have enough money I'm afraid.");
  assert.deepEqual([count(g, I.ALE_YEAST), count(g, I.POT), count(g, I.COINS)], [0, 1, 24]);
  g.p.getDialogueManager().reset();
  give(g, I.COINS, 1);
  UseItemPacketListener.itemOnNpc(g.p, 0, lucrezia.getIndex(), I.POT, g.p.getInventory().getSlotForItemId(I.POT));
  tick(2);
  until(g, "That's a good deal");
  choose(g, "That's a good deal");
  until(g, "please fill my pot");
  g.p.getDialogueManager().advance();
  tick(1);
  assert.deepEqual([count(g, I.ALE_YEAST), count(g, I.COINS)], [1, 0]);
  // The basement Vasile plays his brewery talk; the gate Vasile keeps his own.
  const h = actor(t, "burgh-de-rott");
  completeBloodMoonRises(h);
  const vasile = npcNear(t, h, 15771);
  talk(h, vasile);
  assert.equal(current(h).getText(), "Hello, I wonder if you could help me on this whole brewing thing...");
  give(h, I.POT); give(h, I.COINS, 25);
  until(h, "What do I do once my ale has matured?");
  choose(h, "Do you have any spare ale yeast?");
  until(h, "That's a good deal");
  choose(h, "That's a good deal");
  until(h, "please fill my pot");
  h.p.getDialogueManager().advance();
  tick(1);
  assert.deepEqual([count(h, I.ALE_YEAST), count(h, I.POT), count(h, I.COINS)], [1, 0, 0], "the basement Vasile fills the pot for 25 coins");
  h.p.getDialogueManager().reset();
  give(h, I.POT);
  potOn(h, vasile);
  assert.equal(showing(h), "Do you have any spare ale yeast?", "a pot used on the basement Vasile asks");
  until(h, "I don't have enough money I'm afraid.");
  assert.deepEqual([count(h, I.ALE_YEAST), count(h, I.POT)], [1, 1]);
  h.p.getDialogueManager().reset();
  const early = actor(t, "burgh-de-rott");
  const gate = npcNear(t, early, 4467);
  talk(early, gate);
  assert.notEqual(showing(early), "Hello, I wonder if you could help me on this whole brewing thing...", "the gate Vasile keeps his talk");
  const spawns = require("../data/definitions/npc-spawns.json").filter((spawn) => spawn.id === 15771);
  assert.deepEqual(spawns.map((spawn) => [spawn.x, spawn.y, spawn.level]), [[3493, 9629, 2]], "spawned in the brewery cellar");
});

test("the tutors: coins gone before the purchase step sell nothing, then the menu; a pot used on the gate Vasile starts no talk", (t) => {
  for (const [brewery, id] of [["keldagrim", 3241], ["aldarin", 14029]]) {
    const f = actor(t, brewery);
    const tutor = npcNear(t, f, id);
    give(f, I.POT); give(f, I.COINS, 25);
    talk(f, tutor);
    until(f, "What do I do once my ale has matured?");
    choose(f, "Do you have any spare ale yeast?");
    until(f, "That's a good deal");
    choose(f, "That's a good deal");
    until(f, "please fill my pot");
    f.p.getInventory().deleteNumber(I.COINS, 25);
    f.p.getDialogueManager().advance();
    tick(1);
    assert.deepEqual([count(f, I.ALE_YEAST), count(f, I.POT)], [0, 1], `${brewery}: no yeast without the coins`);
    assert.equal(showing(f), TUTOR_MENU, `${brewery}: the menu after the purchase step`);
    f.p.getDialogueManager().reset();
  }
  const g = actor(t, "burgh-de-rott");
  g.p.setLocation(at(3486, 3237, 0));
  const gate = npcNear(t, g, 4467);
  give(g, I.POT); give(g, I.COINS, 25);
  lines(g);
  UseItemPacketListener.itemOnNpc(g.p, 0, gate.getIndex(), I.POT, g.p.getInventory().getSlotForItemId(I.POT));
  tick(2);
  assert.deepEqual([showing(g), lines(g), count(g, I.POT)], ["", [], 1], "the gate Vasile sells no yeast");
});

test("the coin tutors: after the purchase or \"No, that's too much\", from a talk or a pot, and after a refusal from a pot, their menu again", (t) => {
  for (const [brewery, id] of [["keldagrim", 3241], ["aldarin", 14029], ["burgh-de-rott", 15771]]) {
    const f = actor(t, brewery);
    if (brewery === "burgh-de-rott") completeBloodMoonRises(f);
    const tutor = npcNear(t, f, id);
    /** The offer's `option` picked: the player's line, then what follows it. */
    const answer = (option) => {
      until(f, "That's a good deal");
      choose(f, option);
      const line = showing(f);
      f.p.getDialogueManager().advance();
      tick(1);
      return [line, showing(f)];
    };
    const deal = "That's a good deal - please fill my pot with ale yeast for 25GP.";
    give(f, I.POT); give(f, I.COINS, 25);
    talk(f, tutor);
    until(f, "What do I do once my ale has matured?");
    choose(f, "Do you have any spare ale yeast?");
    assert.deepEqual(answer("No, that's too much"), ["No, that's too much I'm afraid.", TUTOR_MENU], `${brewery}: too much, then the menu`);
    choose(f, "Do you have any spare ale yeast?");
    assert.deepEqual(answer("That's a good deal"), [deal, TUTOR_MENU], `${brewery}: the purchase, then the menu`);
    assert.deepEqual([count(f, I.ALE_YEAST), count(f, I.POT), count(f, I.COINS)], [1, 0, 0]);
    f.p.getDialogueManager().reset();
    give(f, I.POT); give(f, I.COINS, 25);
    potOn(f, tutor);
    assert.deepEqual(answer("No, that's too much"), ["No, that's too much I'm afraid.", TUTOR_MENU], `${brewery}: too much from a pot, then the menu`);
    choose(f, "Do you have any spare ale yeast?");
    assert.deepEqual(answer("That's a good deal"), [deal, TUTOR_MENU], `${brewery}: the purchase from a pot, then the menu`);
    assert.deepEqual([count(f, I.ALE_YEAST), count(f, I.POT), count(f, I.COINS)], [2, 0, 0]);
    f.p.getDialogueManager().reset();
    give(f, I.POT); give(f, I.COINS, 24);
    potOn(f, tutor);
    until(f, "I don't have enough money I'm afraid.");
    f.p.getDialogueManager().advance();
    tick(1);
    assert.equal(showing(f), TUTOR_MENU, `${brewery}: too few coins from a pot, then the menu`);
    assert.deepEqual([count(f, I.ALE_YEAST), count(f, I.POT), count(f, I.COINS)], [2, 1, 24]);
    f.p.getDialogueManager().reset();
  }
});

test("Metarialus: with ghostspeak, 5 ecto-tokens and a pot fill it; every line after his offer goes back to his menu", (t) => {
  const f = actor(t, "port-phasmatys");
  f.p.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(I.GHOSTSPEAK_AMULET, 1));
  const metarialus = npcNear(t, f, 3242);
  const menu = "How do I brew ales? | How do I brew cider? | What do I do once my ale has matured? | Do you have any spare ale yeast? | That's all I need to know, thanks.";
  // His transcript's own line ends in {{tact|other}}: the menu without the offer just asked about, as live's topic lists
  // (RSProx 331, 3173). No recording of Metarialus; the lines below are this unit's, which start the menu again whole.
  const others = menu.replace("Do you have any spare ale yeast? | ", "");
  /** His offer, asked from the menu that is showing; then the line after it. */
  const ask = () => {
    choose(f, "Do you have any spare ale yeast?");
    until(f, "Coins are of no use to me.");
    f.p.getDialogueManager().advance();
    tick(1);
  };
  /** The line showing, then what follows it. */
  const andThen = () => {
    const line = showing(f);
    f.p.getDialogueManager().advance();
    tick(1);
    return [line, showing(f)];
  };
  talk(f, metarialus);
  until(f, "What do I do once my ale has matured?");
  choose(f, "Do you have any spare ale yeast?");
  until(f, "I don't have an empty pot, or enough ectotokens I'm afraid.");
  assert.deepEqual(andThen(), ["I don't have an empty pot, or enough ectotokens I'm afraid.", others], "his transcript's line, then his other options");
  f.p.getDialogueManager().reset();
  talk(f, metarialus);
  until(f, "Do you have any spare ale yeast?");
  // Exactly the price and a pot: the offer's options, in the transcript menus' prompt.
  give(f, I.POT); give(f, I.ECTO_TOKEN, 5);
  ask();
  const prompt = MultiChatboxPrompt.getPending(f.p);
  assert.deepEqual([prompt?.title, prompt?.options], ["Select an option", ["That's a good deal - please fill my pot with ale yeast for 5 ectotokens.", "No, that's too much I'm afraid."]], "the transcript menus' prompt");
  choose(f, "No, that's too much");
  assert.deepEqual(andThen(), ["No, that's too much I'm afraid.", menu]);
  assert.deepEqual([count(f, I.ALE_YEAST), count(f, I.POT), count(f, I.ECTO_TOKEN)], [0, 1, 5], "too much buys nothing");
  ask();
  choose(f, "That's a good deal");
  assert.deepEqual(andThen(), ["That's a good deal - please fill my pot with ale yeast for 5 ectotokens.", menu], "the purchase, then his menu (as Lucrezia's on video)");
  assert.deepEqual([count(f, I.ALE_YEAST), count(f, I.POT), count(f, I.ECTO_TOKEN)], [1, 0, 0]);
  // Tokens but no pot, then a pot but too few tokens: the missing lines (Ours, mirrored from Blandebir's); nothing is taken.
  give(f, I.ECTO_TOKEN, 9);
  ask();
  assert.deepEqual(andThen(), ["I don't have an empty pot I'm afraid.", menu]);
  give(f, I.POT);
  f.p.getInventory().deleteNumber(I.ECTO_TOKEN, 5);
  ask();
  assert.deepEqual(andThen(), ["I don't have enough ectotokens I'm afraid.", menu]);
  assert.deepEqual([count(f, I.ALE_YEAST), count(f, I.POT), count(f, I.ECTO_TOKEN)], [1, 1, 4]);
});

test("Metarialus: a pot used on him without ghostspeak gives his wail and sells nothing (CmpuChlD32U 05:25)", (t) => {
  const f = actor(t, "port-phasmatys");
  const metarialus = npcNear(t, f, 3242);
  give(f, I.POT); give(f, I.ECTO_TOKEN, 5);
  potOn(f, metarialus);
  until(f, "Woooo wooo wooooo woooo.");
  f.p.getDialogueManager().advance();
  tick(1);
  assert.deepEqual([count(f, I.ALE_YEAST), count(f, I.POT), count(f, I.ECTO_TOKEN)], [0, 1, 5]);
});

test("Metarialus: ghostspeak taken off while his offer's options show closes the chat and nothing is sold", async (t) => {
  const f = actor(t, "port-phasmatys");
  f.p.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(I.GHOSTSPEAK_AMULET, 1));
  const metarialus = npcNear(t, f, 3242);
  give(f, I.POT); give(f, I.ECTO_TOKEN, 5);
  potOn(f, metarialus);
  until(f, "Coins are of no use to me.");
  f.p.getDialogueManager().advance();
  tick(1);
  assert.ok(showing(f).includes("No, that's too much"), "the offer's options show");
  // The worn amulet's Remove in the equipment tab.
  await f.c.dispatch([{ type: "widget_action", widgetId: (387 << 16) | 17, groupId: 387, childId: 17, buttonNum: 1, slot: -1, itemId: I.GHOSTSPEAK_AMULET }]);
  f.c.processTurnPackets();
  tick(1);
  assert.deepEqual([count(f, I.GHOSTSPEAK_AMULET), f.p.getEquipment().getItems()[core.Equipment.AMULET_SLOT]?.getId()], [1, -1], "taken off");
  assert.equal(showing(f), "", "the chat is closed");
  f.p.getDialogueManager().advance();
  tick(1);
  assert.deepEqual([showing(f), count(f, I.ALE_YEAST), count(f, I.POT), count(f, I.ECTO_TOKEN)], ["", 0, 1, 5], "no menu, no wail and no sale");
});

test("each player has their own vats: a second player's brew leaves the first one's alone", (t) => {
  const f = actor(t);
  const g = actor(t);
  brew(f, "keldagrim", 0);
  assert.deepEqual([vat(f), vat(g)], [brewVat(0) + 1, 0]);
  give(g, I.BUCKET_OF_WATER, 2); use(g, I.BUCKET_OF_WATER, "keldagrim");
  assert.deepEqual([vat(f), vat(g)], [brewVat(0) + 1, 1]);
  advance(g, 3 * CYCLE);
  assert.equal(vat(f), brewVat(0) + 1, "another player's time does not move this vat");
});

test("logout and login keep the vat, its growth ticks and the barrel", (t) => {
  const f = actor(t, "aldarin");
  brew(f, "aldarin", 4);
  const codec = new (require("../plugins/persistence/JsonPlayerPersistence.plugin").JsonPlayerPersistence)();
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  const raw = JSON.stringify(PlayerSave.fromPlayer(f.p), codec.replacer.bind(codec));
  const g = actor(t, "aldarin", { register: false });
  codec.hydratePlayerSave(JSON.parse(raw, codec.reviver.bind(codec))).applyToPlayer(g.p);
  PM.emitPlayerLogin({ player: g.p, username: g.p.getUsername(), isNewAccount: false });
  assert.equal(vat(g, "aldarin"), brewVat(4) + 1, "the varbit is sent at login");
  const roll = t.mock.method(Math, "random", () => 127 / 128);
  advance(g, 3 * CYCLE);
  roll.mock.restore();
  assert.equal(vat(g, "aldarin"), brewVat(4) + 3);
  const empty = actor(t, "aldarin", { register: false });
  const fresh = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(empty.p), codec.replacer.bind(codec)));
  assert.equal(JSON.stringify(fresh).includes(STATE), false, "an idle brewer saves nothing");
});

test("the plane-2 cellar: the trapdoor takes a player there after The Blood Moon Rises, and its ladder climbs back up", (t) => {
  const climb = (f, id, [x, y]) => {
    new ObjectActionPacketListener().executeAction(f.p, id, x, y, 1);
    tick(8);
    const here = f.p.getLocation();
    return [here.getX(), here.getY(), here.getZ()];
  };
  const aid = QuestRuntime.questNamed("In Aid of the Myreque");
  const before = actor(t, "burgh-de-rott");
  aid.setStage(before.p, 430);
  before.p.setLocation(at(3491, 3232, 0));
  PM.emitPlayerLogin({ player: before.p, username: before.p.getUsername(), isNewAccount: false });
  assert.deepEqual(climb(before, 12743, [3490, 3232]), [3490, 9631, 0], "the cleared cellar before the quest");
  const f = actor(t, "burgh-de-rott");
  aid.setStage(f.p, 430);
  completeBloodMoonRises(f);
  f.p.setLocation(at(3491, 3232, 0));
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  assert.deepEqual(climb(f, 12743, [3490, 3232]), [3490, 9631, 2], "the brewery's copy after it");
  assert.deepEqual(climb(f, 12779, [3490, 9632]), [3491, 3232, 0]);
});

/** The variant of Forgettable Tale's talk Rind gives `f` now. */
function rindVariant(f) {
  const pages = [{ page: "Forgettable Tale...", variants: [] }];
  const rind = core.NpcIdentifiers.RIND_THE_GARDENER;
  return PM.emitNpcDialogueVariant({ player: f.p, npcId: rind, definition: core.NpcDefinition.forId(rind), pages });
}

test("Forgettable Tale: the Kelda stout in the Keldagrim vat, the recorded boxes, 15 minutes, 6 Cooking XP, Level and the glass", (t) => {
  const quest = QuestRuntime.questNamed("Forgettable Tale...");
  const f = actor(t);
  quest.setStage(f.p, 7);
  give(f, I.KELDA_HOPS);
  use(f, I.KELDA_HOPS, "keldagrim");
  assert.deepEqual(seen(f), ["This isn't the right time to be adding Kelda hops."], "the transcript's line before the malt");
  const g = actor(t, "aldarin");
  quest.setStage(g.p, 7);
  give(g, I.KELDA_HOPS);
  use(g, I.KELDA_HOPS, "aldarin");
  assert.deepEqual(boxes(g), ["These special hops need to be brewed in the Keldagrim brewery. Oh well..."]);
  assert.equal(count(g, I.KELDA_HOPS), 1);
  give(f, I.BUCKET_OF_WATER, 2); use(f, I.BUCKET_OF_WATER, "keldagrim");
  give(f, I.BARLEY_MALT, 2); use(f, I.BARLEY_MALT, "keldagrim");
  boxes(f);
  f.p.getSkillManager().setCurrentLevel(core.Skill.COOKING, 21, false);
  use(f, I.KELDA_HOPS, "keldagrim");
  assert.deepEqual(seen(f), ["You need a Cooking level of 22 to brew Kelda Stout."]);
  f.p.getSkillManager().setCurrentLevel(core.Skill.COOKING, 22, false);
  use(f, I.KELDA_HOPS, "keldagrim");
  assert.equal(current(f).getItemId(), I.KELDA_HOPS);
  give(f, I.ALE_YEAST); use(f, I.ALE_YEAST, "keldagrim");
  assert.deepEqual(seen(f), [...SPRINKLE, "You add some kelda hops to the vat.", ...SPRINKLE, "You add a pot of ale yeast into the vat and the contents begin to ferment."]);
  assert.equal(vat(f), 69);
  click(f, "keldagrim", "valve");
  assert.deepEqual(seen(f), ["The contents of the vat haven't finished fermenting yet."], "video G0Yep8st6VM 2:48:47; no push");
  assert.equal(vat(f), 69, "kept");
  advance(f, 8 * MINUTE);
  assert.equal(vat(f), 70, "brewing_2 halfway");
  lines(f);
  advance(f, 7 * MINUTE);
  assert.equal(vat(f), 71, "15 minutes (the Wiki's 15-20)");
  assert.deepEqual(lines(f), ["Perhaps I should have a look and see if my Kelda Stout has brewed..."]);
  click(f, "keldagrim", "valve");
  assert.deepEqual(seen(f), [...VALVE, "You turn the valve, releasing one pint of Kelda Stout into the barrel."]);
  assert.deepEqual([vat(f), barrel(f), quest.getStage(f.p)], [0, 3, 8]);
  assert.deepEqual(cookingXp(f), [6], "Wiki: 6 Cooking XP");
  click(f, "keldagrim", "barrel", 1);
  assert.deepEqual(boxes(f), ["There is one pint of Kelda Stout in the barrel."]);
  give(f, I.CALQUAT_KEG); use(f, I.CALQUAT_KEG, "keldagrim", "barrel");
  assert.deepEqual(seen(f), ["Kelda Stout can only be poured into a beer glass."]);
  give(f, I.BEER_GLASS); use(f, I.BEER_GLASS, "keldagrim", "barrel");
  assert.deepEqual(seen(f), [...FILL_GLASS, "You fill the glass with Kelda Stout. The barrel is now empty."]);
  assert.deepEqual([count(f, I.KELDA_STOUT), barrel(f), quest.getStage(f.p)], [1, 0, 9]);
  assert.equal(f.p.getAttribute("quest.forgettable_tale.had-stout"), true);
});

test("Forgettable Tale: one valve push, on the click for a Kelda stout done by then, with the turn for one done after the click", (t) => {
  const quest = QuestRuntime.questNamed("Forgettable Tale...");
  const stout = () => {
    const f = actor(t);
    quest.setStage(f.p, 7);
    give(f, I.BUCKET_OF_WATER, 2); use(f, I.BUCKET_OF_WATER, "keldagrim");
    give(f, I.BARLEY_MALT, 2); use(f, I.BARLEY_MALT, "keldagrim");
    give(f, I.KELDA_HOPS); use(f, I.KELDA_HOPS, "keldagrim");
    give(f, I.ALE_YEAST); use(f, I.ALE_YEAST, "keldagrim");
    // Beside the valve after a refused turn, so the next click lands on its first tick.
    click(f, "keldagrim", "valve");
    assert.deepEqual(seen(f).slice(-1), ["The contents of the vat haven't finished fermenting yet."]);
    return f;
  };
  const turn = (f) => {
    f.p.getDialogueManager().reset();
    const { valve, valveAt } = BREWERIES.keldagrim;
    new ObjectActionPacketListener().executeAction(f.p, valve, valveAt[0], valveAt[1], 1);
  };
  const done = stout();
  const later = stout();
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  // Done before the click, its own wake-up not yet run: the click brings it up to date and pushes.
  Object.assign(done.p.getAttribute(STATE).keldagrim, { halfAt: now - 2, doneAt: now - 1 });
  turn(done);
  tick(1);
  assert.deepEqual(seen(done), VALVE, "the push on the click's tick");
  tick(1);
  assert.deepEqual(seen(done), ["You turn the valve, releasing one pint of Kelda Stout into the barrel."], "and only then");
  // Done 300 ms after the click: refused at the click, turned a tick later, the push with the turn.
  Object.assign(later.p.getAttribute(STATE).keldagrim, { halfAt: now - 1, doneAt: now + 300 });
  turn(later);
  tick(1);
  assert.deepEqual(seen(later), [], "no push on the click's tick");
  now += 600;
  tick(1);
  assert.deepEqual(seen(later), [...VALVE, "You turn the valve, releasing one pint of Kelda Stout into the barrel."]);
  assert.deepEqual([vat(later), barrel(later)], [0, 3]);
});

test("Forgettable Tale: a save from before hands its Kelda stout to the Brewing vat, while that is empty, and clears its own", (t) => {
  const quest = QuestRuntime.questNamed("Forgettable Tale...");
  const f = actor(t, "keldagrim", { register: false });
  quest.setStage(f.p, 7);
  f.p.setAttribute("quest.forgettable_tale.vat", 69);
  f.p.setAttribute("quest.forgettable_tale.vat-water", 2);
  f.p.setAttribute("quest.forgettable_tale.vat-malt", 2);
  f.p.setAttribute("quest.forgettable_tale.brew-time", Date.now() - 10 * MINUTE);
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  assert.equal(vat(f), 70, "ten minutes in, past halfway");
  for (const key of ["vat", "vat-water", "vat-malt", "brew-time", "barrel"]) assert.equal(f.p.getAttribute(`quest.forgettable_tale.${key}`), 0, key);
  advance(f, 5 * MINUTE);
  assert.equal(vat(f), 71);
  click(f, "keldagrim", "valve");
  assert.deepEqual([barrel(f), quest.getStage(f.p)], [3, 8]);
  // A save with the stout already in the barrel; and one with a single bucket in.
  const g = actor(t, "keldagrim", { register: false });
  quest.setStage(g.p, 8);
  g.p.setAttribute("quest.forgettable_tale.barrel", 3);
  PM.emitPlayerLogin({ player: g.p, username: g.p.getUsername(), isNewAccount: false });
  assert.deepEqual([vat(g), barrel(g)], [0, 3]);
  const h = actor(t, "keldagrim", { register: false });
  quest.setStage(h.p, 7);
  h.p.setAttribute("quest.forgettable_tale.vat-water", 1);
  PM.emitPlayerLogin({ player: h.p, username: h.p.getUsername(), isNewAccount: false });
  assert.equal(vat(h), 1, "a half-filled vat counts as filled");
  const i = actor(t, "keldagrim", { register: false });
  quest.setStage(i.p, 7);
  i.p.setAttribute("quest.forgettable_tale.vat-water", 2);
  i.p.setAttribute("quest.forgettable_tale.vat-malt", 1);
  PM.emitPlayerLogin({ player: i.p, username: i.p.getUsername(), isNewAccount: false });
  assert.equal(vat(i), 2, "one malt in counts as both");
  // The hops in (68): the yeast still starts the quest's 15 minutes.
  const j = actor(t, "keldagrim", { register: false });
  quest.setStage(j.p, 7);
  j.p.setAttribute("quest.forgettable_tale.vat", 68);
  PM.emitPlayerLogin({ player: j.p, username: j.p.getUsername(), isNewAccount: false });
  give(j, I.ALE_YEAST); use(j, I.ALE_YEAST, "keldagrim");
  assert.equal(vat(j), 69, "brewing, not done at once");
  advance(j, 15 * MINUTE);
  assert.equal(vat(j), 71);
  // Brewing's own vat in use: the old one waits, untouched, for a later login.
  const k = actor(t, "keldagrim", { register: false });
  quest.setStage(k.p, 7);
  k.p.setAttribute(STATE, { keldagrim: { vat: 1, barrel: 0 } });
  k.p.setAttribute("quest.forgettable_tale.vat", 68);
  PM.emitPlayerLogin({ player: k.p, username: k.p.getUsername(), isNewAccount: false });
  assert.deepEqual([vat(k), k.p.getAttribute("quest.forgettable_tale.vat")], [1, 68]);
});

test("Forgettable Tale: a save from the brewed stage on hands over only the barrel, as the old vat stayed at 71", (t) => {
  const quest = QuestRuntime.questNamed("Forgettable Tale...");
  const old = (stage, attributes) => {
    const f = actor(t, "keldagrim", { register: false });
    quest.setStage(f.p, stage);
    for (const [key, value] of Object.entries({ vat: 71, "vat-water": 2, "vat-malt": 2, "brew-time": Date.now() - 50 * 24 * 60 * MINUTE, ...attributes })) {
      f.p.setAttribute(`quest.forgettable_tale.${key}`, value);
    }
    PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
    for (const key of ["vat", "vat-water", "vat-malt", "brew-time", "barrel"]) assert.equal(f.p.getAttribute(`quest.forgettable_tale.${key}`), 0, key);
    return f;
  };
  // Stage 8: the valve was turned, the stout waits in the barrel.
  const f = old(8, { barrel: 3 });
  assert.deepEqual([vat(f), barrel(f)], [0, 3]);
  click(f, "keldagrim", "valve");
  assert.deepEqual(boxes(f), ["There's no point in doing that as the vat is empty."]);
  give(f, I.BEER_GLASS); use(f, I.BEER_GLASS, "keldagrim", "barrel");
  assert.deepEqual([count(f, I.KELDA_STOUT), barrel(f), quest.getStage(f.p)], [1, 0, 9]);
  for (const [stage, extra] of [[9, { "had-stout": true }], [18, { "had-stout": true }]]) {
    const g = old(stage, extra);
    assert.deepEqual([vat(g), barrel(g)], [0, 0], `stage ${stage}`);
    click(g, "keldagrim", "valve");
    assert.deepEqual(boxes(g), ["There's no point in doing that as the vat is empty."]);
    give(g, I.BUCKET_OF_WATER, 2); use(g, I.BUCKET_OF_WATER, "keldagrim");
    assert.equal(vat(g), 1, "the vat takes water");
    assert.deepEqual(cookingXp(g), []);
  }
  assert.deepEqual(cookingXp(f), [], "no Cooking XP for a stout already brewed");
});

test("Forgettable Tale: the Kelda hops go in only after Rind has asked and before the quest is complete", (t) => {
  const quest = QuestRuntime.questNamed("Forgettable Tale...");
  for (const stage of [4, 18]) {
    const f = actor(t);
    quest.setStage(f.p, stage);
    give(f, I.BUCKET_OF_WATER, 2); use(f, I.BUCKET_OF_WATER, "keldagrim");
    give(f, I.BARLEY_MALT, 2); use(f, I.BARLEY_MALT, "keldagrim");
    lines(f);
    give(f, I.KELDA_HOPS); use(f, I.KELDA_HOPS, "keldagrim");
    assert.deepEqual([vat(f), count(f, I.KELDA_HOPS), lines(f)], [2, 1, ["Nothing interesting happens."]], `stage ${stage}`);
  }
});

test("Forgettable Tale: a second Kelda stout brewed later in the quest leaves its stage alone", (t) => {
  const quest = QuestRuntime.questNamed("Forgettable Tale...");
  const f = actor(t);
  quest.setStage(f.p, 12);
  f.p.setAttribute("quest.forgettable_tale.had-stout", true);
  give(f, I.BUCKET_OF_WATER, 2); use(f, I.BUCKET_OF_WATER, "keldagrim");
  give(f, I.BARLEY_MALT, 2); use(f, I.BARLEY_MALT, "keldagrim");
  give(f, I.KELDA_HOPS); use(f, I.KELDA_HOPS, "keldagrim");
  give(f, I.ALE_YEAST); use(f, I.ALE_YEAST, "keldagrim");
  assert.equal(vat(f), 69, "a second stout brews at stage 12");
  advance(f, 15 * MINUTE);
  click(f, "keldagrim", "valve");
  give(f, I.BEER_GLASS); use(f, I.BEER_GLASS, "keldagrim", "barrel");
  assert.deepEqual([count(f, I.KELDA_STOUT), barrel(f), quest.getStage(f.p)], [1, 0, 12], "poured, the quest still at 12");
});

test("Forgettable Tale: an ordinary ale brewed, turned and poured at Keldagrim at stage 7 leaves the quest and Rind alone", (t) => {
  const quest = QuestRuntime.questNamed("Forgettable Tale...");
  const f = actor(t);
  quest.setStage(f.p, 7);
  give(f, I.KELDA_HOPS);
  const hops = "brewing-speaking-to-rind-after-harvesting-the-kelda-hops";
  assert.equal(rindVariant(f), hops);
  brew(f, "keldagrim", 1);
  assert.equal(rindVariant(f), hops, "an ale fermenting is not the Kelda stout to Rind");
  const roll = t.mock.method(Math, "random", () => 127 / 128);
  advance(f, 3 * CYCLE);
  roll.mock.restore();
  assert.deepEqual(lines(f).filter((line) => !line.startsWith("sound") && !line.startsWith("anim")), [], "no Kelda stout line");
  click(f, "keldagrim", "valve");
  assert.equal(quest.getStage(f.p), 7, "the valve leaves the stage");
  give(f, I.BEER_GLASS); use(f, I.BEER_GLASS, "keldagrim", "barrel");
  assert.deepEqual([count(f, I.ASGARNIAN_ALE), quest.getStage(f.p)], [1, 7], "poured, the stage still 7");
  assert.equal(f.p.getAttribute("quest.forgettable_tale.had-stout") ?? null, null);
  assert.equal(rindVariant(f), hops);
});

test("Forgettable Tale: Rind's talk follows the Kelda stout in the vat", (t) => {
  const quest = QuestRuntime.questNamed("Forgettable Tale...");
  const f = actor(t);
  quest.setStage(f.p, 7);
  const variant = () => rindVariant(f);
  give(f, I.KELDA_HOPS);
  assert.equal(variant(), "brewing-speaking-to-rind-after-harvesting-the-kelda-hops");
  give(f, I.BUCKET_OF_WATER, 2); use(f, I.BUCKET_OF_WATER, "keldagrim");
  give(f, I.BARLEY_MALT, 2); use(f, I.BARLEY_MALT, "keldagrim");
  use(f, I.KELDA_HOPS, "keldagrim");
  assert.equal(variant(), "brewing-speaking-to-rind-while-the-kelda-stout-is-brewing", "the hops in, before the yeast");
  give(f, I.ALE_YEAST); use(f, I.ALE_YEAST, "keldagrim");
  assert.equal(variant(), "brewing-speaking-to-rind-while-the-kelda-stout-is-brewing");
  advance(f, 15 * MINUTE);
  assert.equal(variant(), "brewing-speaking-to-rind-after-the-kelda-stout-has-finished-brewing");
});
