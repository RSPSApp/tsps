// From server/: node --test tests/rfd-awowogei-all-freed.test.cjs (after yarn build).
// Recipe for Disaster, Freeing King Awowogei as the eighth rescue, played in a real, headless world against the
// recording RFD-KingAwowogei (rev 243.1): the stuffed snake handed to the frozen King, his finish, the scroll, and once
// it is closed (tick 4532) Aris's all-freed scene, which ends at 3211,3223 (tick 4632).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const path = require("node:path");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require(path.resolve(__dirname, "../dist/plugins/PluginManager"));

const FROZEN_AWOWOGEI = [1865, 5343, 12347];
const EXIT = [3211, 3223, 0];
const EXIT_ATTRIBUTE = "recipe-for-disaster:all-freed-exit";
const SCROLL = 153;
const MINIMAP_STATE = 6719;

function tileOf(player) {
  const tile = player.getLocation();
  return [tile.getX(), tile.getY(), tile.getZ()];
}

/** The other seven freed, the snake cooked; hands it in and plays the King's finish up to the open scroll. */
async function handIn(t) {
  const s = await scenario(t, {
    at: [1865, 5345, 0],
    quests: { "Recipe for Disaster": 4, "Monkey Madness I": "complete" },
    skills: { cooking: 75, agility: 60 },
    inventory: [["Stuffed snake", 1]],
    equipment: ["M'speak amulet"],
  });
  for (const [key, value] of [["recipe-for-disaster:rescues", 127], ["recipe-for-disaster:feast-seen", true],
    ["recipe-for-disaster:awowogei-stage", 40], ["recipe-for-disaster:awowogei-state", 8191]]) s.player.setAttribute(key, value);
  PluginManager.emitPlayerLogin({ player: s.player, username: s.username, isNewAccount: false });
  await s.ticks(1);
  assert.equal(s.sdk.client.read.getVarbit(1850), 3);
  assert.equal(s.sdk.client.read.getVarbit(1852), 7);
  const tabs = [];
  const sender = s.player.getPacketSender();
  const sendTabInterface = sender.sendTabInterface;
  sender.sendTabInterface = function (slot, group) { tabs.push([slot, group]); return sendTabInterface.call(this, slot, group); };
  t.after(() => { sender.sendTabInterface = sendTabInterface; });
  const run = await s.run(async (sdk) => {
    const slot = sdk.client.read.getInventory().findIndex((item) => item?.id === s.core.ItemIdentifiers.STUFFED_SNAKE);
    sdk.client.write.useItemOnLoc(slot, ...FROZEN_AWOWOGEI);
    await sdk.client.actions.waitForTicks(3);
    // The finish, its fade (ticks 4509-4516) and the rest of the lines, up to the scroll (tick 4526).
    for (let i = 0; i < 120 && !sdk.client.read.isInterfaceOpen(SCROLL); i++) {
      if (sdk.client.read.getDialog()) await sdk.client.actions.navigateDialog([], { timeoutTicks: 4 });
      else await sdk.client.actions.waitForTicks(1);
    }
  }, { maxTicks: 300 });
  assert.equal(run.reached, true, run.why);
  assert.equal(s.sdk.client.read.isInterfaceOpen(SCROLL), true, "the scroll is open");
  assert.equal(s.player.getAttribute("recipe-for-disaster:rescues"), 255);
  assert.equal(s.sdk.client.read.getVarbit(1914), 50);
  return { s, tabs };
}

async function closeScroll(s) {
  const run = await s.run(async (sdk) => { await sdk.client.actions.closeInterface(); }, { maxTicks: 10 });
  assert.equal(run.reached, true, run.why);
}

test("the eighth rescue: 1850 is 4 only once the scroll is closed, and the all-freed scene ends free at 3211,3223", async (t) => {
  const { s, tabs } = await handIn(t);
  assert.equal(s.sdk.client.read.getVarbit(1850), 3, "1850 waits for the scroll");
  assert.equal(s.sdk.client.read.getVarbit(1852), 7, "the tally waits for the scroll");
  await closeScroll(s);
  assert.equal(s.sdk.client.read.getVarbit(1850), 4, "hundred_ilm_main is 4 as the scroll closes (tick 4532)");
  assert.equal(s.sdk.client.read.getVarbit(1852), 8);
  assert.deepEqual(s.player.getAttribute(EXIT_ATTRIBUTE), EXIT, "a logout or server stop mid-scene comes back at the exit");
  assert.equal(s.player.getMovementQueue().isMovementBlocked(), true, "the scene holds the player");
  tabs.length = 0;
  await s.ticks(110);
  assert.deepEqual(tileOf(s.player), EXIT, "the scene ends at 3211,3223 (tick 4632)");
  assert.equal(s.player.getMovementQueue().isMovementBlocked(), false, "movement is free again");
  assert.equal(s.sdk.client.read.getVarbit(MINIMAP_STATE), 0, "the minimap is back");
  assert.ok(tabs.some(([, group]) => group === 149), "the side tabs are restored (the inventory, 149)");
  assert.equal(s.player.getAttribute(EXIT_ATTRIBUTE) ?? null, null, "the saved exit is cleared");
  assert.equal(s.player.getDialogueManager().isActive?.() ?? false, false, "no chat is left open");
});

test("a logout in the middle of the all-freed scene logs in at 3211,3223", async (t) => {
  const { s } = await handIn(t);
  await closeScroll(s);
  await s.ticks(20);
  assert.notDeepEqual(tileOf(s.player), EXIT, "still in the dining room");
  // As Player.onLogout: the scene's area is left with logout set, then the logout hooks run.
  s.player.getArea()?.leave(s.player, true);
  PluginManager.emitPlayerLogout({ player: s.player, username: s.username });
  assert.deepEqual(s.player.getAttribute(EXIT_ATTRIBUTE), EXIT, "the logout keeps the exit for the login");
  PluginManager.emitPlayerLogin({ player: s.player, username: s.username, isNewAccount: false });
  await s.ticks(1);
  assert.deepEqual(tileOf(s.player), EXIT);
  assert.equal(s.player.getAttribute(EXIT_ATTRIBUTE) ?? null, null);
  assert.equal(s.sdk.client.read.getVarbit(1850), 4);
});
