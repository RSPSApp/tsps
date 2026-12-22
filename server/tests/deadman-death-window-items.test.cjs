// Run after `yarn build`: node --test tests/deadman-death-window-items.test.cjs
//
// A Deadman character's death with Guide prices or a trade open and no room left in the inventory: what is in the window
// follows the mode's death rules (Death.DeadmanMode) with the rest of the player's items, each in one place. The ordinary
// world's counterpart is tests/death-window-items.test.cjs. Real plugins, cache, players, trades and deaths.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const GODSWORD = 11802;
const TOKKUL = 6529; // Untradeable
const BONES = 526, BLOOD_MONEY = 13307;
const WINDOW = [[GODSWORD, 1], [1319, 1], [380, 3], [995, 500]];
const FILLER = [1265, 1267, 1269, 1271, 1273, 1275, 1205, 1277, 1279, 1281, 1283, 1285, 1287, 1289, 1291, 1293, 1295, 1297, 1299, 1301, 1303, 1305, 1307, 1309, 1311, 1313, 1315];
const ALL = Object.fromEntries([...WINDOW, ...FILLER.map((id) => [id, 1]), [TOKKUL, 20]]);
const FIELD = [3165, 3487, 0], WILDERNESS = [3100, 3600, 0], MUSPAH = [2909, 10319, 0];

before(async () => {
  h.PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  await h.setup([FIELD, WILDERNESS, MUSPAH, [3222, 3218]]);
});
after(() => h.teardown());

const sum = (rows) => rows.reduce((out, [id, amount]) => ({ ...out, [id]: (out[id] ?? 0) + amount }), {});
const row = (item) => [item.getId(), item.getAmount()];
const pack = (f) => sum([...f.player.getInventory().getValidItems(), ...f.player.getEquipment().getValidItems()].map(row));
const floor = (f) => sum(h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).map((g) => row(g.getItem())).filter(([id]) => id !== BONES && id !== BLOOD_MONEY));
const grave = (f) => sum((f.player.getAttribute("gravestones:grave")?.items ?? []).map(({ id, amount }) => [id, amount]));

function character(t, at) {
  const f = h.actor(t, { at, done: [] });
  f.player.setProfile("deadman");
  f.player.setAttribute("deadman:protection-end-online", 0);
  f.player.needsPlacement = false;
  return f;
}

const WINDOWS = {
  async "Guide prices"(t, f) {
    for (const [groupId, childId] of [[387, 3], [464, 10]]) {
      await f.connection.dispatch([{ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, opId: 1, slot: -1, itemId: -1 }]);
      f.connection.processTurnPackets();
    }
    assert.equal(f.player.__priceCheckerContainer.getValidItems().length, WINDOW.length);
  },
  async "a trade"(t, f) {
    const { player } = f;
    const other = character(t, FIELD);
    if (player.getPrivateArea()) player.getPrivateArea().enter(other.player);
    other.player.moveTo(player.getLocation().clone());
    h.ticks(other, 1);
    const trading = player.getTrading();
    for (const own of [trading, other.player.getTrading()]) own.request_delay.finished = own.button_delay.finished = () => true;
    trading.requestTrade(other.player);
    other.player.getTrading().requestTrade(player);
    const inventory = player.getInventory();
    for (const [id, amount] of WINDOW) trading.handleItem(id, amount, inventory.getSlotForItemId(id), inventory, trading.getContainer());
    assert.equal(trading.getContainer().getValidItems().length, WINDOW.length);
  },
};

const skull = (f) => h.core.CombatFactory.skull(f.player, h.core.SkullType.WHITE_SKULL, 500);
// Where the tradeable items go: the player's own floor, the killer's, or the grave. The untradeable one goes to the grave.
const DEATHS = {
  "a death to a monster": { at: FIELD, kept: 3, rest: "floor" },
  "a skulled death to a monster": { at: FIELD, prepare: skull, kept: 0, rest: "floor" },
  "a death to a player": { at: WILDERNESS, killer: true, kept: 0, rest: "killer" },
  "a death in an instance": {
    at: MUSPAH, kept: 3, rest: "grave",
    prepare: (f) => { require("../plugins/bosses/phantommuspah/Lair.PhantomMuspah").enter(f.player); h.ticks(f, 5); },
  },
};

for (const window of Object.keys(WINDOWS)) for (const [name, { at, prepare, killer, kept, rest }] of Object.entries(DEATHS)) {
  test(`Deadman: ${name} with ${window} open`, async (t) => {
    const f = character(t, at), k = character(t, at);
    prepare?.(f);
    const inventory = f.player.getInventory();
    inventory.resetItems();
    for (const [id, amount] of WINDOW) inventory.add(new h.core.Item(id, amount), false);
    await WINDOWS[window](t, f);
    for (const id of FILLER) inventory.add(new h.core.Item(id, 1), false);
    inventory.add(new h.core.Item(TOKKUL, 20), false);
    assert.equal(inventory.getFreeSlots(), 0);
    if (killer) f.player.getCombat().addDamage(k.player, 99);
    f.player.setHitpoints(0);
    h.ticks(f, 14);
    assert.equal(f.player.isFinishingDeath(), false);

    const places = { floor: floor(f), killer: floor(k), grave: grave(f) };
    assert.deepEqual(sum([pack(f), ...Object.values(places)].flatMap((place) => Object.entries(place))), ALL, "every item in one place");
    assert.equal(f.player.getAttribute("inventory:window-items") ?? null, null);
    assert.equal(Object.keys(pack(f)).length, kept);
    if (kept > 0) assert.equal(pack(f)[GODSWORD], 1, "the most valuable is kept");
    else assert.equal(places[rest][GODSWORD], 1);
    const lost = Object.keys(ALL).length - kept;
    assert.equal(places.grave[TOKKUL], 20);
    assert.equal(Object.keys(places[rest]).length, rest === "grave" ? lost : lost - 1);
  });
}
