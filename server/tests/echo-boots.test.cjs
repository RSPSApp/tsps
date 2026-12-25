// Run after `yarn build`: node --test tests/echo-boots.test.cjs
// Echo boots (Wiki: Echo boots; lines recorded in rsprox 1150) through the real plugins and PluginManager.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const BOOTS = 28945, GUARDIAN = 21733, CRYSTAL = 28942;
let core, next = 9900;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function wearer(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("boots" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3222, 3218, 0)); p.needsPlacement = false;
  const messages = [];
  p.sendMessage = (m) => { messages.push(m); };
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return { p, messages };
}
const attacker = (x, y, size = 1) => {
  const pending = [];
  const location = new core.Location(x, y, 0);
  return {
    pending, getLocation: () => location, getSize: () => size, isPlayer: () => false, isNpc: () => false,
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: (hits) => pending.push(...hits) }) }),
  };
};
/** A click on the item's own cache option, as the client sends it (the option's index). */
const action = (p, item, option) => {
  const clickType = core.CacheDefinitions.getItem(item.getId()).inventoryActions.indexOf(option) + 1;
  assert.ok(clickType > 0, `the cache gives ${item.getId()} a ${option} option`);
  PM.emitItemAction({ player: p, item, itemId: item.getId(), slot: 0, clickType, handled: false });
};
const wear = (p) => {
  const boots = new core.Item(BOOTS, 1);
  p.getEquipment().setItem(core.Equipment.FEET_SLOT, boots);
  return boots;
};
const hit = (p, from, damage = 5) => PM.emitCombatHitResolved({
  attacker: from, target: p,
  hit: { getTotalDamage: () => damage, isAccurate: () => damage > 0, getCombatType: () => null, getHandleAfterHitEffects: () => false, getHits: () => [] },
});

test("a crystal on guardian boots makes charged echo boots, and another adds 6,000", (t) => {
  const { p, messages } = wearer(t);
  const inventory = p.getInventory();
  inventory.adds(GUARDIAN, 1);
  inventory.adds(CRYSTAL, 1);
  inventory.adds(CRYSTAL, 1);
  const use = () => {
    const boots = inventory.getItems()[0];
    const crystal = inventory.getItems().find((item) => item.getId() === CRYSTAL);
    PM.emitItemOnItem({ player: p, usedItem: crystal, usedWithItem: boots, usedItemId: CRYSTAL, usedWithItemId: boots.getId(), usedSlot: 1, usedWithSlot: 0, handled: false });
    return boots;
  };
  const boots = use();
  assert.equal(boots.getId(), BOOTS);
  action(p, boots, "Check");
  assert.equal(messages.at(-1), "Your echo boots have <col=a53fff>6,000</col> charges remaining.");
  use();
  action(p, boots, "Check");
  assert.equal(messages.at(-1), "Your echo boots have <col=a53fff>12,000</col> charges remaining.");
  assert.equal(inventory.getAmount(CRYSTAL), 0);
});

test("an adjacent attacker that damages the wearer takes 1 recoil for a charge; a distant one takes none", (t) => {
  const { p, messages } = wearer(t);
  const boots = wear(p);
  const near = attacker(3223, 3219);
  const big = attacker(3218, 3216, 4); // its east edge is 3221, next to the wearer
  const far = attacker(3224, 3218);
  hit(p, near); hit(p, big); hit(p, far); hit(p, near, 0);
  assert.equal(near.pending.length, 1);
  assert.equal(near.pending[0].getDamage(), 1);
  assert.equal(big.pending.length, 1);
  assert.equal(far.pending.length, 0);
  action(p, boots, "Check");
  assert.equal(messages.at(-1), "Your echo boots have <col=a53fff>5,998</col> charges remaining.");
});

test("Toggle-activity stops the recoil, and no charges left means none", (t) => {
  const { p, messages } = wearer(t);
  const boots = wear(p);
  const near = attacker(3223, 3218);
  action(p, boots, "Toggle-activity");
  assert.equal(messages.at(-1), "You deactivate your echo boots.");
  hit(p, near);
  action(p, boots, "Check");
  assert.equal(messages.at(-1), "Your echo boots have <col=a53fff>6,000</col> charges remaining. They are currently inactive.");
  action(p, boots, "Toggle-activity");
  assert.equal(messages.at(-1), "You activate your echo boots.");
  boots.setMetaValue("echo-boots:charges", 0);
  hit(p, near);
  assert.equal(near.pending.length, 0);
  assert.equal(p.getEquipment().get(core.Equipment.FEET_SLOT).getId(), BOOTS, "they stay on");
});

test("Revert gives guardian boots back after the question", (t) => {
  const { p } = wearer(t);
  p.getInventory().adds(BOOTS, 1);
  const boots = p.getInventory().getItems()[0];
  action(p, boots, "Revert");
  p.getDialogueManager().handleResume(core.OptionDialogue.OPTIONS_WIDGET_ID, 2);
  assert.equal(boots.getId(), BOOTS, "No keeps them");
  action(p, boots, "Revert");
  p.getDialogueManager().handleResume(core.OptionDialogue.OPTIONS_WIDGET_ID, 1);
  assert.equal(boots.getId(), GUARDIAN);
});
