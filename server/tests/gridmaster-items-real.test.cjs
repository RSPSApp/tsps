// Run after `yarn build`: node --test tests/gridmaster-items-real.test.cjs
// The Grid Master reward items through the real emitters and the real plugins. gridmaster-items
// calls Items.* with fake players; these fail when a producer stops asking the mode.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { Barrows } = require("../dist/game/content/combat/Barrows");
const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const { BonusManager } = require("../dist/game/model/equipment/BonusManager");
const { TimerKey } = require("../dist/util/timers/TimerKey");
const { Item } = require("../dist/game/model/Item");
const Data = require("../plugins/modes/gridmaster/Data.GridMaster");
const Grid = require("../plugins/modes/gridmaster/Grid.GridMaster");
const GodWars = require("../plugins/bosses/godwars/Common.GodWars");
const Karuulm = require("../plugins/areas/KaruulmSlayerDungeon.plugin");
const Sulphur = require("../plugins/areas/SulphurMine.plugin");

const core = PluginManager.getCoreApi();
let grid;
before(async () => {
  await CachePipeline.initialize(process.cwd());
  PluginManager.pluginConfigCache = { "GridMaster:enabled": true };
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PluginManager.emitServerStartup({});
  grid = Data.load(CacheDefinitions);
});
after(() => PluginManager.emitServerShutdown({}));

/** A real character, Grid Master by default, that wears these items by cache name. */
function character(t, { gridmaster = true, wearing = {} } = {}) {
  const p = new Player(null);
  p.setRegistered(true);
  p.setProfile(gridmaster ? "gridmaster" : "main");
  p.setAttribute(Grid.STATE_ATTRIBUTE, { claimed: {}, progress: {} });
  t.mock.method(p, "getSession", () => ({ sendClientPacket: () => true }));
  t.mock.method(p, "sendMessage", () => {});
  for (const [slot, id] of Object.entries(wearing)) p.getEquipment().getItems()[Equipment[slot]] = new Item(typeof id === "string" ? CacheDefinitions.getObjId(id) : id, 1);
  t.after(() => { p.setRegistered(false); TaskManager.cancelTasks(p); });
  return p;
}
const WARD = { SHIELD_SLOT: "thousand_bone_door" };

test("the Thousand-dragon ward: disease does not take, through the real disease:inflict", (t) => {
  const worn = character(t, { wearing: WARD });
  PluginManager.emitCustomEvent("disease:inflict", { player: worn, value: 5 });
  assert.equal(Number(worn.getAttribute("disease:value")) || 0, 0);
  const bare = character(t);
  PluginManager.emitCustomEvent("disease:inflict", { player: bare, value: 5 });
  assert.ok(Number(bare.getAttribute("disease:value")) > 0, "without the ward it does");
});

test("the Thousand-dragon ward: an icy breath freeze does not take, through CombatFactory.freezeTicks", (t) => {
  const worn = character(t, { wearing: WARD });
  CombatFactory.freezeTicks(worn, 8, null, null, "icy-breath");
  assert.equal(worn.getTimers().has(TimerKey.FREEZE), false);
  const bare = character(t);
  CombatFactory.freezeTicks(bare, 8, null, null, "icy-breath");
  assert.equal(bare.getTimers().has(TimerKey.FREEZE), true, "without the ward it does");
});

test("the Thousand-dragon ward: the Karuulm heat does not burn, through the dungeon's own check", (t) => {
  assert.equal(Karuulm._test.isProtected(character(t, { wearing: WARD })), true);
  assert.equal(Karuulm._test.isProtected(character(t)), false);
});

test("the Thousand-dragon ward: the sulphur mine's gas does not hurt, through the area's own process", (t) => {
  const hits = (p) => {
    const area = Sulphur._test.sulphurMineArea();
    const at = new core.Location(Sulphur._test.MINE.minX + 5, Sulphur._test.MINE.minY + 5, Sulphur._test.MINE.z);
    p.setLocation(at);
    t.mock.method(area, "getNpcs", () => [{ getId: () => 7070, getLocation: () => at }]);
    const queued = [];
    t.mock.method(p.getCombat().getHitQueue(), "addPendingDamage", (hit) => queued.push(hit));
    area.process(p);
    return queued.length;
  };
  assert.equal(hits(character(t, { wearing: WARD })), 0);
  assert.ok(hits(character(t)) > 0, "without the ward the cloud hurts");
});

test("Gloves of the Damned double the Barrows set effects they grant: Verac's prayer bonus is 14, not 7", (t) => {
  const veracs = Object.fromEntries([["HEAD_SLOT", 4753], ["BODY_SLOT", 4757], ["LEG_SLOT", 4759], ["WEAPON_SLOT", 4755]]);
  const bonus = (wearing, set = veracs) => { const p = character(t, { wearing: { ...set, ...wearing } }); BonusManager.update(p); return p.getBonusManager().getOtherBonus()[BonusManager.PRAYER]; };
  const none = bonus({});
  assert.equal(bonus({ HANDS_SLOT: Barrows.GLOVES_OF_THE_DAMNED }) - none, 14);
  const amulet = { AMULET_SLOT: Barrows.AMULET_OF_THE_DAMNED };
  assert.equal(bonus(amulet) - bonus(amulet, {}), 7 + none - bonus({}, {}), "the amulet alone does not double");
  assert.equal(Barrows.damnedMultiplier(character(t, { wearing: { HANDS_SLOT: Barrows.GLOVES_OF_THE_DAMNED } })), 2);
  assert.equal(Barrows.damnedMultiplier(character(t)), 1);
});

test("the dogsword is a god item for every God Wars Dungeon faction", () => {
  const id = CacheDefinitions.getObjId("echo_godsword");
  for (const faction of GodWars.factions) {
    if (faction.key === "ancient") continue;
    assert.equal(GodWars.isGodItem(faction, id, "The dogsword"), true, faction.key);
  }
});

test("the Devil's element doubles a target's weakness for a Grid Master character, and only for one", (t) => {
  const element = { SHIELD_SLOT: core.ItemIdentifiers.DEVILS_ELEMENT };
  const weakness = (p) => { const request = { attacker: p, weakness: { type: 1, percent: 30 } }; PluginManager.emitCustomEvent("elemental-spells:weakness", request); return [request.weakness.percent, request.added ?? 0]; };
  assert.deepEqual(weakness(character(t, { wearing: element })), [60, 0]);
  assert.deepEqual(weakness(character(t, { gridmaster: false, wearing: element })), [30, 0], "a main character gets nothing");
});

test("the Devil's element supplies the four elemental runes to a Grid Master character, not to a main one", (t) => {
  const element = { SHIELD_SLOT: core.ItemIdentifiers.DEVILS_ELEMENT };
  const supplied = (p, rune) => PluginManager.emitSpellRuneBypass(p, core.MagicSpellbook.NORMAL, 0, rune) === true;
  const grid = character(t, { wearing: element });
  for (const rune of [core.ItemIdentifiers.AIR_RUNE, core.ItemIdentifiers.FIRE_RUNE]) assert.equal(supplied(grid, rune), true, String(rune));
  assert.equal(supplied(character(t, { gridmaster: false, wearing: element }), core.ItemIdentifiers.FIRE_RUNE), false);
});
