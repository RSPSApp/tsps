// Run after `yarn build`: node --test tests/blood-moon-old-cog.test.cjs
//
// The Blood Moon Rises' old cog and a teleport out of Sangvesti (Wiki: The Blood Moon Rises, Old cog). Real teleport,
// quest plugin, player, cache and map. No client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const HUNT = "quest.the_blood_moon_rises.blood-hunt";
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()].join(); };

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2582, 7817], [2633, 7827], [3222, 3218]], { definitions: true });
});
after(() => h.teardown());

async function teleport(f, tile) {
  const { TeleportHandler, TeleportType, Location } = h.core;
  TeleportHandler.teleport(f.player, new Location(...tile), TeleportType.NORMAL, false);
  for (let i = 0; i < 15 && at(f) !== tile.join(); i++) h.tick(f);
  assert.equal(at(f), tile.join());
  h.ticks(f, 3);
}

test("the cog stays behind on a teleport out, and can be taken again where it was found", async (t) => {
  const { OLD_COG } = h.core.ItemIdentifiers;
  const hunt = { nativeStage: 86, chapelPuzzleSolved: true, jovkaiDoorUnlocked: true };
  const f = h.actor(t, { at: [2633, 7827, 0], stage: 45, attributes: { [HUNT]: hunt }, items: [OLD_COG] });
  const cogs = () => f.player.getInventory().getAmount(OLD_COG);
  h.ticks(f, 3);
  assert.equal(cogs(), 1);
  await teleport(f, [3222, 3218, 0]);
  assert.equal(cogs(), 0);
  assert.equal(h.stage(f), 45);
  assert.deepEqual(f.player.getAttribute(HUNT), hunt);

  // From the street, through the smithy's door, which stays unlocked.
  f.player.moveTo(new h.core.Location(2580, 7809, 0));
  h.ticks(f, 3);
  await h.dispatch(f, { type: "object_option", id: h.core.ObjectIdentifiers.JOVKAI_DOOR, x: 2580, y: 7812, clickType: 1 });
  h.ticks(f, 8);
  await f.connection.dispatch([{ type: "move", worldX: 2581, worldY: 7816, modifierFlags: 0, run: false }]);
  h.ticks(f, 10);
  assert.equal(at(f), "2581,7816,0", "inside the smithy");
  h.PM.emitPlayerProcess({ player: f.player });
  await h.dispatch(f, { type: "ground_item_action", itemId: OLD_COG, x: 2582, y: 7817, option: "Take" });
  h.ticks(f, 15);
  assert.equal(cogs(), 1, `taken again from ${at(f)}`);
});

test("once the drawbridge is repaired a teleport takes nothing", async (t) => {
  const { SHARK } = h.core.ItemIdentifiers;
  const f = h.actor(t, { at: [2633, 7827, 0], stage: 50, attributes: { [HUNT]: { nativeStage: 88, drawbridgeRepaired: true, chapelPuzzleSolved: true } }, items: [SHARK] });
  await teleport(f, [3222, 3218, 0]);
  assert.equal(f.player.getInventory().getAmount(SHARK), 1);
});
