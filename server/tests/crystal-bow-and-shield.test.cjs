// Run after `yarn build`: node --test tests/crystal-bow-and-shield.test.cjs
// The singing bowl's crystal bow and shield (issue 8075): Check, one charge a shot or a non-zero hit taken, inactive
// when empty, crystal shards up to 20,000, the 2,500 id at exactly 2,500. Real Player and equipment, the real
// CombatFactory.decrementAmmo reaching the plugin's ranged ammo handler.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { RangedWeapon } = require("../dist/game/content/combat/ranged/RangedData");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");

const Plugin = require("../plugins/items/CrystalBowAndShield.plugin");

let core;
const itemActions = new Map();
const itemOnItem = [];
let incoming = null;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  Plugin.register({
    core,
    persistAttribute() {},
    onCustomEvent() {},
    onItemAction: (name, actions) => itemActions.set(name, actions),
    onItemOnItem: (a, b, handler) => itemOnItem.push([a, b, handler]),
    registerIncomingDamageModifier: (modifier) => { incoming = modifier; },
    registerRangedAmmoHandler: (handler) => PluginManager.registerRangedAmmoHandlerInternal("CrystalBowAndShield", handler),
    emitCustomEvent: (name, event) => PluginManager.emitCustomEvent(name, event),
  });
});

function player(t, name = "crystal-tester") {
  const p = new Player(null);
  p.getSession = () => ({ sendClientPacket: () => true, write: () => true });
  p.setUsername(name);
  p.messages = [];
  p.sendMessage = (message) => p.messages.push(message);
  t.mock.method(p.getCombat(), "getRangedWeapon", () => RangedWeapon.CRYSTAL_BOW);
  return p;
}
const fire = (p, shots) => CombatFactory.decrementAmmo(p, p.getLocation(), shots);
const hit = (p, damage) => incoming(p, { getDamage: () => damage });
const shield = (p) => p.getEquipment().getItems()[core.Equipment.SHIELD_SLOT];

test("Check says the charges remaining: a new bow or shield holds 2,500", (t) => {
  for (const [id, label] of [[I.CRYSTAL_BOW, "crystal bow"], [I.CRYSTAL_BOW_3, "crystal bow"], [I.CRYSTAL_SHIELD, "crystal shield"], [I.CRYSTAL_SHIELD_3, "crystal shield"]]) {
    const p = player(t);
    itemActions.get(label === "crystal bow" ? "Crystal bow" : "Crystal shield").Check({ player: p, item: new core.Item(id, 1) });
    assert.deepEqual(p.messages, [`Your ${label} has 2,500 charges remaining.`], String(id));
  }
  // Capture 1157, worn.
  const p = player(t);
  const worn = new core.Item(I.CRYSTAL_SHIELD, 1);
  worn.setMetaValue("crystal-shield", { charges: 861 });
  itemActions.get("Crystal shield").Check({ player: p, item: worn });
  assert.deepEqual(p.messages, ["Your crystal shield has 861 charges remaining."]);
});

test("the bow spends one charge a shot and turns inactive on the last", (t) => {
  for (const id of [I.CRYSTAL_BOW, I.CRYSTAL_BOW_3]) {
    const p = player(t);
    const bow = new core.Item(id, 1);
    p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, bow);
    fire(p, 1);
    assert.equal(Plugin._test.charges(bow), 2499);
    assert.equal(bow.getId(), I.CRYSTAL_BOW, "below 2,500 it is 23983");
    fire(p, 2498);
    assert.equal(bow.getId(), I.CRYSTAL_BOW, "one charge left: still charged");
    assert.equal(Plugin._test.charges(bow), 1);
    fire(p, 1);
    assert.equal(bow.getId(), I.CRYSTAL_BOW_INACTIVE_);
    assert.equal(bow.getMetaValue("crystal-bow"), undefined);
    assert.deepEqual(p.messages, ["Your crystal bow has run out of charges."]);
  }
});

test("the bow is 24123 at exactly 2,500 charges and 23983 otherwise (recording 1002656)", (t) => {
  const p = player(t);
  const bow = new core.Item(I.CRYSTAL_BOW, 1);
  bow.setMetaValue("crystal-bow", { charges: 2501 });
  p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, bow);
  fire(p, 1);
  assert.equal(bow.getId(), I.CRYSTAL_BOW_3);
  assert.equal(Plugin._test.charges(bow), 2500);
  fire(p, 1);
  assert.equal(bow.getId(), I.CRYSTAL_BOW);
  assert.equal(Plugin._test.charges(bow), 2499);
  assert.deepEqual(p.messages, []);
  const inactive = player(t);
  inactive.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.CRYSTAL_BOW_INACTIVE_, 1));
  assert.equal(Plugin._test.checkAmmo(inactive), null, "the inactive bow is left to core's refusal");
});

test("a kept bow shot (combat:consume-charge) spends nothing and its extra charges are given back", (t) => {
  const p = player(t);
  const bow = new core.Item(I.CRYSTAL_BOW, 1);
  p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, bow);
  const emit = PluginManager.emitCustomEvent;
  t.mock.method(PluginManager, "emitCustomEvent", (name, event) => {
    if (name === "combat:consume-charge" && event.player === p) { event.skip = true; event.extra = 3; return; }
    return emit.call(PluginManager, name, event);
  });
  fire(p, 2);
  assert.equal(Plugin._test.charges(bow), 2506);
});

test("the worn shield spends one charge a non-zero hit taken and turns inactive on the last", (t) => {
  const p = player(t);
  const worn = new core.Item(I.CRYSTAL_SHIELD, 1);
  p.getEquipment().setItem(core.Equipment.SHIELD_SLOT, worn);
  hit(p, 0);
  assert.equal(Plugin._test.charges(worn), 2500, "a 0 hit spends nothing (Wiki, 1 August 2019)");
  hit(p, 12);
  assert.equal(Plugin._test.charges(worn), 2499);
  assert.equal(shield(p).getId(), I.CRYSTAL_SHIELD);
  worn.setMetaValue("crystal-shield", { charges: 2501 });
  hit(p, 4);
  assert.equal(shield(p).getId(), I.CRYSTAL_SHIELD_3, "exactly 2,500: 24127 (recording 1001312)");
  hit(p, 4);
  assert.equal(shield(p).getId(), I.CRYSTAL_SHIELD);
  worn.setMetaValue("crystal-shield", { charges: 1 });
  hit(p, 3);
  assert.equal(shield(p).getId(), I.CRYSTAL_SHIELD_INACTIVE_);
  assert.deepEqual(p.messages, ["Your crystal shield has run out of charges."]);
  hit(p, 3);
  assert.equal(shield(p).getId(), I.CRYSTAL_SHIELD_INACTIVE_, "an inactive shield has nothing to spend");

  const carried = player(t);
  const inPack = new core.Item(I.CRYSTAL_SHIELD, 1);
  carried.getInventory().setItem(0, inPack);
  hit(carried, 5);
  assert.equal(Plugin._test.charges(inPack), 2500, "only a worn shield degrades");
});

test("crystal shards recharge a bow or shield, an inactive one back to charged, 100 a shard up to 20,000", (t) => {
  assert.deepEqual(itemOnItem.map(([a, b]) => `${a}+${b}`),
    ["Crystal shard+Crystal bow", "Crystal shard+Crystal bow (inactive)", "Crystal shard+Crystal shield", "Crystal shard+Crystal shield (inactive)"]);
  const handler = itemOnItem[0][2];
  for (const [id, charged, key, used] of [
    [I.CRYSTAL_SHIELD_INACTIVE_, I.CRYSTAL_SHIELD, "crystal-shield", 5],
    [I.CRYSTAL_BOW_3, I.CRYSTAL_BOW, "crystal-bow", 5],
    [I.CRYSTAL_BOW_INACTIVE_, I.CRYSTAL_BOW_3, "crystal-bow", 25],
  ]) {
    const p = player(t);
    const target = new core.Item(id, 1);
    const shards = new core.Item(I.CRYSTAL_SHARD, 50);
    p.getInventory().setItem(0, target);
    p.getInventory().setItem(1, shards);
    let prompt = null;
    p.setEnteredAmountAction = (action) => { prompt = action; };
    p.getPacketSender().sendEnterAmountPrompt = () => {};
    const event = { player: p, usedItem: shards, usedWithItem: target, handled: false };
    handler(event);
    assert.equal(event.handled, true);
    prompt.execute(used);
    assert.equal(target.getId(), charged, String(id));
    const before = id === I.CRYSTAL_BOW_3 ? 2500 : 0;
    assert.equal(target.getMetaValue(key).charges, before + used * 100);
    assert.equal(p.getInventory().getAmount(I.CRYSTAL_SHARD), 50 - used);
  }
  const full = player(t);
  const capped = new core.Item(I.CRYSTAL_SHIELD, 1);
  capped.setMetaValue("crystal-shield", { charges: 20000 });
  handler({ player: full, usedItem: new core.Item(I.CRYSTAL_SHARD, 5), usedWithItem: capped });
  assert.deepEqual(full.messages, ["Your crystal shield cannot hold any more charges."]);
});
