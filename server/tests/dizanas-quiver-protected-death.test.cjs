// Run after `yarn build`: node --test tests/dizanas-quiver-protected-death.test.cjs
// A Dizana's quiver among the items a Wilderness death keeps comes back as it was, with its charges and stored ammo, and
// a kept Dizana's max cape keeps its ammo: the quiver's repair fee is due "if not a protected item in a PVP death"
// (Wiki, Spindel/Strategies 15433868); that its charges and ammo stay too, and in a death to no player, is inferred. It used to break, or be destroyed above level 20, while it took a kept slot.
// Real engine: every plugin loaded, and the real death task from 0 hitpoints through the respawn; the killer is
// credited with the damage without landing a hit.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { CHARGE_META } = require("../plugins/items/DizanasQuiver.plugin");

const SHALLOW = [3100, 3600]; // level 11
const DEEP = [3100, 3750]; // level 30
const QUIVER_AMMO = "dizanas-quiver";

let core, I;
let next = 9800;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, tile) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("dqp" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...tile, 0));
  p.needsPlacement = false;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER]) {
    p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  }
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}

/** The victim dies at `tile` wearing `cape` (1,000 charges, 500 stored dragon arrows) and carrying `carried`. */
function die(t, tile, killer, cape, { carried = [], skulled = false, protectItem = false } = {}) {
  const victim = actor(t, tile);
  assert.ok([cape, ...carried].every((id) => id > 0), "every item exists");
  const worn = new core.Item(cape, 1);
  worn.setMetaValue(CHARGE_META, 1000);
  victim.getEquipment().setItem(core.Equipment.CAPE_SLOT, worn);
  carried.forEach((id, slot) => victim.getInventory().setItem(slot, new core.Item(id, 1)));
  victim.setAttribute(QUIVER_AMMO, { id: I.DRAGON_ARROW, amount: 500 });
  if (skulled) core.CombatFactory.skull(victim, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  if (protectItem) victim.setPrayerActive(core.PrayerHandler.PROTECT_ITEM, true);
  const floor = [];
  const mock = t.mock.method(core.ItemOnGroundManager, "registerLocation", (_owner, item) => { floor.push([item.getId(), item.getAmount()]); });
  if (killer) victim.getCombat().addDamage(killer, 99);
  victim.setHitpoints(0);
  for (let tick = 0; tick < 20 && victim.isDyingReturn(); tick++) core.TaskManager.process(); // until the respawn
  mock.mock.restore();
  // A finished death takes everything off, what it kept is in the inventory; only a locked cape stays worn, in a death to
  // no player (Wiki, (l)). A death that stopped halfway leaves any cape worn.
  const locked = cape === I.DIZANAS_QUIVER_L_ || cape === I.DIZANAS_MAX_CAPE_L_;
  const stillWorn = victim.getEquipment().getValidItems();
  assert.deepEqual(stillWorn.map((item) => item.getId()), locked && !killer ? [cape] : [], "the death finished");
  const held = [...victim.getInventory().getValidItems(), ...stillWorn];
  return {
    ids: held.map((item) => item.getId()),
    charges: held.find((item) => item.getId() === cape)?.getMetaValue(CHARGE_META),
    ammo: victim.getAttribute(QUIVER_AMMO) ?? null,
    grave: victim.getAttribute("gravestones:grave")?.items?.map((item) => item.id) ?? [],
    floor: floor.filter(([id]) => id === I.COINS || id === I.DRAGON_ARROW),
  };
}

const AMMO = () => ({ id: I.DRAGON_ARROW, amount: 500 });

test("a protected quiver or max cape survives a Wilderness death whole, with its charges and ammo", (t) => {
  for (const cape of [I.DIZANAS_QUIVER, I.DIZANAS_QUIVER_L_, I.BLESSED_DIZANAS_QUIVER, I.DIZANAS_MAX_CAPE, I.DIZANAS_MAX_CAPE_L_]) {
    for (const [where, tile] of [["level 11", SHALLOW], ["level 30", DEEP]]) {
      for (const killer of [actor(t, tile), null]) {
        const label = `${core.CacheDefinitions.getItem(cape).name}, ${where}, ${killer ? "player" : "no player"}`;
        const { ids, charges, ammo, grave, floor } = die(t, tile, killer, cape);
        assert.deepEqual([ids, grave], [[cape], []], label);
        assert.equal(charges, 1000, `${label}: its charges`);
        assert.deepEqual(ammo, AMMO(), `${label}: its ammo`);
        assert.deepEqual(floor, [], `${label}: nothing for the killer`);
      }
    }
  }
});

test("Protect Item alone saves a skulled player's quiver", (t) => {
  const { ids, ammo, floor } = die(t, DEEP, actor(t, DEEP), I.DIZANAS_QUIVER, { skulled: true, protectItem: true });
  assert.deepEqual([ids, ammo, floor], [[I.DIZANAS_QUIVER], AMMO(), []]);
});

test("an unprotected quiver still breaks up to level 20 and is destroyed above it", (t) => {
  const better = [I.TWISTED_BOW, I.SCYTHE_OF_VITUR, I.ELYSIAN_SPIRIT_SHIELD]; // these take the three kept slots
  for (const [label, options] of [["skulled", { skulled: true }], ["fourth in value", { carried: better }]]) {
    const kept = options.carried ?? [];
    const shallow = die(t, SHALLOW, actor(t, SHALLOW), I.DIZANAS_QUIVER, options);
    assert.deepEqual(shallow.ids.toSorted(), [...kept, I.DIZANAS_QUIVER_BROKEN_].toSorted(), `${label}, level 11`);
    assert.deepEqual(shallow.floor.toSorted(), [[I.COINS, 270_000], [I.DRAGON_ARROW, 500]].toSorted(), `${label}, level 11`);
    const deep = die(t, DEEP, actor(t, DEEP), I.DIZANAS_QUIVER, options);
    assert.deepEqual(deep.ids.toSorted(), kept.toSorted(), `${label}, level 30`);
    assert.deepEqual(deep.floor.toSorted(), [[I.COINS, 9_600], [I.DRAGON_ARROW, 500]].toSorted(), `${label}, level 30`);
    assert.deepEqual([shallow.ammo, deep.ammo], [null, null], label);
  }
});

test("an unprotected locked quiver breaks up to level 20, and above it is mangled and loses its charges and ammo", (t) => {
  const shallow = die(t, SHALLOW, actor(t, SHALLOW), I.DIZANAS_QUIVER_L_, { skulled: true });
  assert.deepEqual([shallow.ids, shallow.ammo], [[I.DIZANAS_QUIVER_L_BROKEN_], null]);
  assert.deepEqual(shallow.floor.toSorted(), [[I.COINS, 270_000], [I.DRAGON_ARROW, 500]].toSorted());
  const deep = die(t, DEEP, actor(t, DEEP), I.DIZANAS_QUIVER_L_, { skulled: true });
  assert.deepEqual([deep.ids, deep.ammo, deep.floor], [[I.DIZANAS_QUIVER_L_MANGLED_], null, [[I.COINS, 500_000]]]);
});

test("an unprotected quiver is lost in a Wilderness death to no player too", (t) => {
  const shallow = die(t, SHALLOW, null, I.DIZANAS_QUIVER, { skulled: true });
  assert.deepEqual([shallow.ids, shallow.grave], [[I.DIZANAS_QUIVER_BROKEN_], []], "broken in the inventory at level 11");
  const deep = die(t, DEEP, null, I.DIZANAS_QUIVER, { skulled: true });
  assert.deepEqual([deep.ids, deep.grave], [[], []], "destroyed at level 30");
  for (const { ammo, floor } of [shallow, deep]) assert.deepEqual([ammo, floor], [null, [[I.DRAGON_ARROW, 500]]], "its ammo drops, and no coins");
});
