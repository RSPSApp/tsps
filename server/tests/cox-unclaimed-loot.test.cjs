// Run after `yarn build`: node --test tests/cox-unclaimed-loot.test.cjs
//
// Loot left in the Chambers' chest that the private storage can't take: an Ultimate Ironman's, or a full storage's. It
// lies at the raider's feet, after a logout once they log in again (Wiki: Ultimate Ironman Mode). Real parties, logins,
// logouts, World ticks and clicks; no client.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { World } = require("../dist/game/World");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const Storage = require("../plugins/minigames/cox/Storage.ChambersOfXeric");

const OWED = "cox:unclaimed-loot";
const TWISTED_BOW = 20997;
const DEATH_RUNE = 560;
const LINE = "Your unclaimed loot from the chest has been placed on the ground.";

before(async () => {
  await cox.start();
  cox.core.RegionManager.loadMapFiles(1246, 3558);
});

const NO_ROOM = {
  "an Ultimate Ironman": ({ player }) => PM.emitCustomEvent("ironman:set-mode", { player, mode: "ultimate" }),
  "a full private storage": ({ player }) => {
    const stored = Storage.privateItems(player);
    for (let id = 1000; stored.length < 120; id++) Storage.addTo(stored, 120, id, 1);
  },
};

/** The stacks of theirs on the floor, `[id, amount]`. */
const lying = ({ name }) => [...World.getItems()].filter((entry) => entry.getOwner() === name && !entry.isPendingRemoval())
  .map((entry) => [entry.getItem().getId(), entry.getItem().getAmount()]).sort((a, b) => b[0] - a[0]);
const LOOT = [[TWISTED_BOW, 1], [DEATH_RUNE, 500]];

async function withLoot(t, noRoom, size = 1) {
  const made = await cox.party(t, size);
  for (const { player } of made.clients) player.setAttribute("account:onboarded", true);
  const raider = made.clients.at(-1);
  noRoom(raider);
  cox.ticks(12);
  made.raid.rewards = new Map([[raider.player.getUsername(), LOOT.map(([id, amount]) => ({ id, amount }))]]);
  return { ...made, raider };
}

/** They take the bow where they stand. */
async function takeBow(client) {
  client.player.getInventory().resetItems();
  const [x, y] = cox.at(client);
  await client.connection.dispatch([{ type: "ground_item_action", itemId: TWISTED_BOW, x, y, option: "Take" }]);
  cox.ticks(4);
  return cox.amount(client, TWISTED_BOW);
}

for (const [who, noRoom] of Object.entries(NO_ROOM)) {
  test(`${who}: after a logout at the chest the loot waits for the next login`, async (t) => {
    const { raid, raider } = await withLoot(t, noRoom);
    await cox.logout(raider);
    assert.equal(raid.destroyed, true, "the raid closed behind them");
    // Longer than anything lies on the floor.
    cox.ticks(400);
    assert.deepEqual(lying(raider), []);
    const back = cox.comeBack(raider);
    assert.deepEqual(lying(back), LOOT);
    assert.ok(back.lines.includes(LINE));
    assert.equal(await takeBow(back), 1);
    await cox.logout(back);
    const again = cox.comeBack(raider);
    assert.equal(again.lines.includes(LINE), false, "only once");
    assert.equal(cox.amount(again, TWISTED_BOW), 1);
  });
}

test("back in a raid that still runs, the loot lies at their feet there", async (t) => {
  const { raid, raider } = await withLoot(t, NO_ROOM["an Ultimate Ironman"], 2);
  await cox.logout(raider);
  assert.equal(raid.destroyed, false);
  const back = cox.comeBack(raider);
  assert.equal(raid.map.contains(back.player.getLocation()), true);
  assert.deepEqual(lying(back), LOOT);
  assert.equal(await takeBow(back), 1);
});

for (const wait of [0, 1, 2]) {
  test(`a connection lost ${wait} ticks after leaving costs nothing`, async (t) => {
    const { raid, raider } = await withLoot(t, NO_ROOM["an Ultimate Ironman"]);
    raid.leave(raider.player);
    cox.until(() => raider.player.getAttribute(OWED) != null);
    cox.ticks(wait);
    await cox.logout(raider);
    cox.ticks(400);
    const back = cox.comeBack(raider);
    assert.deepEqual(lying(back), LOOT);
    assert.equal(await takeBow(back), 1);
  });
}

test("a raider who leaves and stays finds it at their feet, and not again at the next login", async (t) => {
  const { raid, raider } = await withLoot(t, NO_ROOM["an Ultimate Ironman"]);
  raid.leave(raider.player);
  cox.until(() => lying(raider).length > 0);
  assert.deepEqual(lying(raider), LOOT);
  assert.equal(raider.player.getAttribute(OWED) ?? null, null);
  assert.equal(await takeBow(raider), 1);
  await cox.logout(raider);
  assert.equal(cox.comeBack(raider).lines.includes(LINE), false);
});

test("a damaged record gives what is sound in it", async (t) => {
  const { clients: [raider] } = await cox.party(t, 1);
  for (const [saved, expected] of [
    [[null, 5, { id: "560", amount: 1 }, { id: 560, amount: -1 }, { id: 560, amount: 1.5 }, { id: 560, amount: 3 }], [[560, 3]]],
    [{ 0: { id: 560, amount: 3 } }, []], ["x", []], [7, []],
  ]) {
    raider.player.setAttribute(OWED, saved);
    PM.emitPlayerLogin({ player: raider.player, username: raider.name });
    cox.ticks(4);
    assert.deepEqual(lying(raider), expected, JSON.stringify(saved));
    for (const entry of World.getItems()) if (entry.getOwner() === raider.name) cox.core.ItemOnGroundManager.deregister(entry);
    cox.ticks(1);
  }
});
