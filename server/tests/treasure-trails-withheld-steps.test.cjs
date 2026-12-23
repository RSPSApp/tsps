// Run after `yarn build`: node --test tests/treasure-trails-withheld-steps.test.cjs
// The two clue steps live keeps from some players, and the Armadylean guard's flight, with every plugin loaded:
// real scrolls read, real quest stages and Ironman modes, and the player's own combat turns.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Runtime = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
const { byName } = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails");
const IRONMAN_MODES = Object.keys(require("../plugins/modes/data/ironman.json").modes).filter((mode) => mode !== "none");

const CANIFIS = "cluehelper_cryptic_easy_canafis_crate_0_54_54_53_41";
const ARCEUUS = "cluehelper_emote_medium_22";
const PRIEST_IN_PERIL = "quest.priest_in_peril.stage";
const TOO_HIGH = "It's flying too high to hit using melee.";
let core, I, nextIndex = 8700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2933, 9644);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function fixture(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(nextIndex++);
  p.setUsername(`withheld${p.getIndex()}`);
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(2932, 9644, 0));
  p.needsPlacement = false;
  const messages = [];
  t.mock.method(p, "sendMessage", (text) => { messages.push(text); });
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  return { p, messages };
}

const mode = (p, value) => PM.emitCustomEvent("ironman:set-mode", { player: p, mode: value });
const steps = (tier) => Runtime.data(byName.get(tier)).rollable;
const keys = (rows, tier) => new Set([...rows].map((row) => Runtime.data(byName.get(tier)).byRow.get(row).key));

/** Reads the scroll in the first slot, as a click on it does, and answers its trail. */
function read(p, tier) {
  const item = p.getInventory().getItems()[0];
  PM.emitItemAction({ player: p, item, itemId: item.getId(), slot: 0, interfaceId: core.CacheDefinitions.getComponentId("inventory:items"),
    clickType: core.CacheDefinitions.getItem(item.getId()).inventoryActions.indexOf("Read") + 1, handled: false });
  return p.getInventory().getItems()[0].getMetaValue(Runtime.metaKey(byName.get(tier)));
}

/** Every step a new scroll and a next step can give the player, the first roll swept evenly over the tier's steps. */
function given(p, tier) {
  const count = steps(tier).length, random = Math.random, fresh = new Set(), next = new Set();
  for (let i = 0; i < count; i++) {
    const roll = () => { const values = [(i + 0.5) / count]; return () => values.shift() ?? random(); };
    p.getInventory().resetItems();
    p.getInventory().setItem(0, new core.Item(steps(tier)[0].itemId, 1));
    Math.random = roll();
    try { fresh.add(read(p, tier).row); } finally { Math.random = random; }
    const { item } = Runtime.nextItem({ tier: byName.get(tier), state: { completed: 0, length: 5 } }, roll(), p);
    next.add(item.getMetaValue(Runtime.metaKey(byName.get(tier))).row);
  }
  return { fresh: keys(fresh, tier), next: keys(next, tier) };
}

/** Both ways a step is given leave out exactly `missing`. */
function assertGiven(p, tier, missing, label) {
  const expected = steps(tier).map((step) => step.key).filter((key) => !missing.includes(key)).sort();
  for (const [way, got] of Object.entries(given(p, tier))) assert.deepEqual([...got].sort(), expected, `${label}, ${way}`);
}

test("easy: the crates in Canifis are given only once Priest in Peril is complete", (t) => {
  const { p } = fixture(t);
  assert.ok(steps("easy").some((step) => step.key === CANIFIS));
  assertGiven(p, "easy", [CANIFIS], "not started");
  p.setAttribute(PRIEST_IN_PERIL, 55);
  assertGiven(p, "easy", [CANIFIS], "repairing the barrier");
  p.setAttribute(PRIEST_IN_PERIL, 60);
  assertGiven(p, "easy", [], "complete");
});

test("medium: the Arceuus library emote is never given to any kind of Ironman", (t) => {
  const { p } = fixture(t);
  assert.ok(steps("medium").some((step) => step.key === ARCEUUS));
  assertGiven(p, "medium", [], "no Ironman");
  assert.equal(IRONMAN_MODES.length, 6);
  for (const value of IRONMAN_MODES) {
    mode(p, value);
    assertGiven(p, "medium", [ARCEUUS], value);
  }
});

test("a withheld step the player already holds stays", (t) => {
  const { p } = fixture(t);
  mode(p, "standard");
  for (const [tier, key] of [["easy", CANIFIS], ["medium", ARCEUUS]]) {
    const step = steps(tier).find((entry) => entry.key === key);
    const state = { version: 1, token: `held-${tier}`, revision: 0, completed: 1, length: byName.get(tier).length[1], row: step.row };
    p.getInventory().resetItems();
    p.getInventory().setItem(0, new core.Item(step.itemId, 1).setMetaValue(Runtime.metaKey(byName.get(tier)), state));
    assert.deepEqual(read(p, tier), state, tier);
  }
});

/** Sixty of the player's combat turns at a guard beside them; `arm` sets the weapon and style up. */
function fight(t, npcId, arm) {
  const f = fixture(t), { p } = f;
  let cycle = 1000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  for (const skill of core.Skill.values()) p.getSkillManager().setCurrentLevel(skill, 99).setMaxLevel(skill, 99);
  const npc = new NPC(npcId, new core.Location(2933, 9644, 0));
  npc.setRegistered(true);
  arm?.(p);
  core.BonusManager.update(p);
  let dealt = 0;
  const style = core.CombatFactory.getMethod(p).type();
  p.getCombat().attack(npc);
  for (let i = 0; i < 60; i++) {
    cycle++;
    core.TaskManager.process();
    npc.getCombat().getHitQueue().process(cycle);
    dealt += npc.getDefinition().getHitpoints() - npc.getHitpoints();
    npc.setHitpoints(npc.getDefinition().getHitpoints());
    p.getCombat().preMovementProcess();
    p.getCombat().postMovementProcess();
  }
  return { ...f, dealt, style };
}

const wield = (...ids) => (p) => {
  const slots = [core.Equipment.WEAPON_SLOT, core.Equipment.AMMUNITION_SLOT];
  ids.forEach((id, i) => p.getEquipment().setItem(slots[i], new core.Item(id, i ? 1000 : 1)));
  core.WeaponInterfaceManager.assign(p);
};

test("the Armadylean guard flies too high for melee", (t) => {
  for (const [name, arm] of [["fists", null], ["whip", wield(I.ABYSSAL_WHIP)], ["spear", wield(I.DRAGON_SPEAR)]]) {
    const f = fight(t, core.NpcIdentifiers.ARMADYLEAN_GUARD, arm);
    assert.equal(f.style, core.CombatType.MELEE, name);
    assert.equal(f.dealt, 0, name);
    assert.deepEqual(f.messages, [TOO_HIGH], `${name}: told once for the attack`);
    assert.equal(f.p.getCombat().getTarget(), null, `${name}: and the attack ends`);
  }
});

test("a halberd, a salamander's melee style and a bow reach the Armadylean guard", (t) => {
  const { MELEE, RANGED } = core.CombatType;
  for (const [name, style, arm] of [
    ["halberd", MELEE, wield(I.DRAGON_HALBERD)],
    ["salamander", MELEE, wield(I.BLACK_SALAMANDER, I.HARRALANDER_TAR)],
    ["swamp lizard", MELEE, wield(I.SWAMP_LIZARD, I.GUAM_TAR)],
    ["bow", RANGED, wield(I.MAGIC_SHORTBOW, I.RUNE_ARROW)],
  ]) {
    const f = fight(t, core.NpcIdentifiers.ARMADYLEAN_GUARD, arm);
    assert.equal(f.style, style, name);
    assert.ok(f.dealt > 0, `${name}: ${f.messages}`);
    assert.ok(!f.messages.includes(TOO_HIGH), name);
  }
});

test("melee still reaches the Bandosian guard", (t) => {
  const f = fight(t, core.NpcIdentifiers.BANDOSIAN_GUARD, wield(I.ABYSSAL_WHIP));
  assert.ok(f.dealt > 0);
  assert.deepEqual(f.messages, []);
});
