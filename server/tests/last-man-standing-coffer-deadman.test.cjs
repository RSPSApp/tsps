// Run after `yarn build`: node --test tests/last-man-standing-coffer-deadman.test.cjs
//
// Permanent Deadman closes Lisa (plugins/modes/deadman/Closed.DeadmanMode.js) but not Last Man Standing's coffer, so a
// player there can never have her introduction. What they put in the coffer before comes out all the same; only an empty one asks for her.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario, boot } = require("./helpers/scenario.cjs");
require("./helpers/deadman-on.cjs"); // before the plugins load, which is at the first boot()
const Lms = require("../plugins/minigames/lms/Common.LastManStanding");

const INSIDE = [3141, 3636, 0];

for (const introduced of [true, false]) {
  test(`permanent Deadman: coins in the coffer come out, ${introduced ? "with" : "without"} Lisa's introduction`, async (t) => {
    const core = await boot();
    const s = await scenario(t, { at: [3222, 3218, 0] });
    const { player, sdk } = s, { read, write } = sdk.client;
    player.setProfile("deadman");
    if (introduced) player.setAttribute(Lms.ATTRIBUTES.tutorial, true);
    player.setAttribute(Lms.ATTRIBUTES.coffer, 500000);
    for (const dx of [-64, 0]) core.RegionManager.loadMapFiles(INSIDE[0] + dx, INSIDE[1]);
    read.getDialog();
    player.moveTo(new core.Location(...INSIDE));
    const lisa = core.NPC.create(Lms.npcId("br_host_main"), new core.Location(3140, 3636, 0));
    core.World.getNpcs().add(lisa);
    t.after(() => core.World.getNpcs().remove(lisa));
    await s.ticks(2);
    const until = async (done, what) => {
      for (let tick = 0; tick < 20; tick++) { await s.ticks(1); if (done()) return; }
      assert.fail(`${what}; the box is ${read.getDialog()?.text}`);
    };

    write.interactNpc(lisa.getIndex(), 1);
    await until(() => read.getChat().some((entry) => (entry.text ?? entry.message) === "Last Man Standing is not available on this world."), "Lisa refuses");
    assert.equal(read.getDialog()?.text ?? null, null, "Lisa does not talk here");

    const coffer = read.getNearbyLocs().find((loc) => loc.id === Lms.locId("br_coffer"));
    write.interactLoc(coffer.x, coffer.y, coffer.id, 1);
    await until(() => read.getDialog()?.text, "the coffer answers");
    write.continueDialog();
    await until(() => read.getDialog()?.options?.includes("Withdraw money."), "the coffer offers Withdraw money.");
    write.clickDialog(read.getDialog().options.indexOf("Withdraw money."));
    await until(() => read.getPrompt(), "the amount prompt opens");
    write.countDialog(500000);
    await until(() => player.getInventory().getAmount(core.ItemIdentifiers.COINS) > 0, "the coins");
    assert.deepEqual([player.getInventory().getAmount(core.ItemIdentifiers.COINS), player.getAttribute(Lms.ATTRIBUTES.coffer)], [500000, 0]);
  });
}

test("permanent Deadman: an empty coffer asks for Lisa, and the coins stay in the pack", async (t) => {
  const core = await boot();
  const s = await scenario(t, { at: [3222, 3218, 0] });
  const { player, sdk } = s, { read, write } = sdk.client;
  player.setProfile("deadman");
  player.getInventory().add(new core.Item(core.ItemIdentifiers.COINS, 5000));
  for (const dx of [-64, 0]) core.RegionManager.loadMapFiles(INSIDE[0] + dx, INSIDE[1]);
  read.getDialog();
  player.moveTo(new core.Location(...INSIDE));
  await s.ticks(2);
  const coffer = read.getNearbyLocs().find((loc) => loc.id === Lms.locId("br_coffer"));
  write.interactLoc(coffer.x, coffer.y, coffer.id, 1);
  for (let tick = 0; tick < 20 && !read.getDialog()?.text; tick++) await s.ticks(1);
  assert.equal(read.getDialog()?.text, "You must talk to Lisa before using the coffer.");
  write.continueDialog();
  await s.ticks(3);
  assert.deepEqual([read.getDialog()?.options ?? null, player.getInventory().getAmount(core.ItemIdentifiers.COINS), player.getAttribute(Lms.ATTRIBUTES.coffer) ?? 0], [null, 5000, 0]);
});
