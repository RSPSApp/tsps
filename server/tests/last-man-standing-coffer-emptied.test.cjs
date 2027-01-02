// Run after `yarn build`: node --test tests/last-man-standing-coffer-emptied.test.cjs
//
// Last Man Standing's coffer, emptied in its own menu by a player without Lisa's introduction.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario, boot } = require("./helpers/scenario.cjs");
const Lms = require("../plugins/minigames/lms/Common.LastManStanding");

const HALL = [3141, 3636, 0];

// The coins come out, and then the coffer is an empty one: it asks for Lisa (Wiki) instead of offering a deposit.
for (const deadman of [false, true]) {
  test(`before Lisa's introduction a coffer emptied in its own menu takes no new deposit${deadman ? " (permanent Deadman)" : ""}`, async (t) => {
    const core = await boot();
    const s = await scenario(t, { at: [3222, 3218, 0] });
    const { player } = s, { read, write } = s.sdk.client;
    if (deadman) player.setProfile("deadman");
    player.getInventory().add(new core.Item(core.ItemIdentifiers.COINS, 2000));
    player.setAttribute(Lms.ATTRIBUTES.coffer, 5000);
    for (const dx of [-64, 0]) core.RegionManager.loadMapFiles(HALL[0] + dx, HALL[1]);
    read.getDialog();
    player.moveTo(new core.Location(...HALL));
    await s.ticks(2);
    const pick = async (option) => { write.clickDialog(read.getDialog().options.indexOf(option)); await s.ticks(1); };
    const coffer = read.getNearbyLocs().find((loc) => loc.id === Lms.locId("br_coffer"));
    write.interactLoc(coffer.x, coffer.y, coffer.id, 1);
    for (let n = 0; n < 15 && !read.getDialog()?.text; n++) await s.ticks(1);
    write.continueDialog();
    await s.ticks(2);
    await pick("Withdraw money.");
    write.countDialog(5000);
    await s.ticks(2);
    const held = () => [player.getInventory().getAmount(core.ItemIdentifiers.COINS), player.getAttribute(Lms.ATTRIBUTES.coffer)];
    assert.deepEqual(held(), [7000, 0], "all of it came out");
    if (read.getDialog()?.options?.includes("Deposit money.")) {
      await pick("Deposit money.");
      write.countDialog(3000);
      await s.ticks(2);
    }
    assert.deepEqual(held(), [7000, 0], "an empty coffer takes nothing before the introduction");
    assert.equal(read.getDialog()?.text, "You must talk to Lisa before using the coffer.");
  });
}
