// Run after `yarn build`: node --test tests/mournings-end-part-i-gnome.test.cjs
//
// Mourning's End Part I, the gnome on the rack: the bargain, the tickling, the talk with everything he asked for, and only then his
// release (Wiki; Quest Helper reads the same steps from varbit 799: 3, 5, 6, 9). Real click, item and dialogue packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const GNOME = 799, DYE_CHAT = 9155, RACK = 8794, RACK_TILE = [2035, 4629], AT = [2036, 4628, 0], WORLD_GNOME = 6287;
const RECRUIT = 6, FIXED_DEVICE = 7;
const BARGAIN = "You said about toad crunchies and being tickled.";
let I;

before(async () => {
  h.key = "mournings_end_part_i";
  await h.setup([[2036, 4628]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

const bit = (f, id = GNOME) => f.player.getPacketSender().getVarbit(id) ?? 0;
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const has = (f, id) => f.player.getInventory().contains(id);
const pack = (f) => f.player.getInventory().getItems().map((item) => (item?.getId() > 0 ? item.getId() : 0)).join();
const useOnRack = async (f, itemId) => {
  await h.dispatch(f, { type: "item_on_object", itemId, slot: slotOf(f, itemId), widgetId: 149 << 16, objectId: RACK, x: RACK_TILE[0], y: RACK_TILE[1] });
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
};
const useOnGnome = async (f, npc, itemId) => {
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot: slotOf(f, itemId), widgetId: 149 << 16 });
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
};
const option = (f, name) => {
  const at = h.core.ObjectDefinition.forPlayer(RACK, f.player).getInteractions().indexOf(name);
  assert.ok(at >= 0, `the rack offers ${name}`);
  return at + 1;
};
const clickRack = (f, name) => h.clickObject(f, RACK, RACK_TILE, option(f, name));
const talk = (f, picks) => h.converse(f, () => clickRack(f, "Talk-to"), picks);
/** Reads on until a line matching `until` is on screen, then walks off. */
const leaveAt = async (f, start, until) => {
  await start();
  for (let i = 0; i < 20 && h.shown(f) && !until.test(h.shown(f).text); i++) await h.continueLine(f);
  assert.match(h.shown(f)?.text ?? "", until);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
};
const everything = () => [I.FEATHER, I.TOAD_CRUNCHIES, I.BROKEN_DEVICE, I.MAGIC_LOGS, I.LEATHER];
const recruit = (t, items) => h.actor(t, { at: AT, stage: RECRUIT, done: [], items });
async function refused(f, why) {
  const before = pack(f);
  await useOnRack(f, I.BROKEN_DEVICE);
  assert.equal(h.shown(f), null, `the device: ${why}`);
  await clickRack(f, "Release");
  assert.doesNotMatch(h.shown(f)?.text ?? "", /What do you think you are doing/, `Release: ${why}`);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 2);
  assert.equal(h.stage(f), RECRUIT, why);
  assert.equal(pack(f), before, `${why}: nothing taken`);
}

test("the gnome is let up only after the bargain, the tickling and the talk with everything he asked for", async (t) => {
  const f = recruit(t, [I.FEATHER, I.TOAD_CRUNCHIES, I.BROKEN_DEVICE]);
  assert.equal(bit(f), 0);
  await talk(f, [BARGAIN]);
  assert.equal(bit(f), 3, "his weaknesses are known");
  await h.converse(f, () => useOnRack(f, I.FEATHER));
  assert.equal(bit(f), 5, "tickled");
  assert.match((await talk(f)).join(" "), /I still need some soft leather/);
  assert.equal(bit(f), 5, "not everything yet");
  for (const id of [I.MAGIC_LOGS, I.LEATHER]) f.player.getInventory().adds(id, 1);
  await refused(f, "before he is told");
  await talk(f);
  assert.equal(bit(f), 6, "told that it has everything");
  assert.match((await h.converse(f, () => useOnRack(f, I.BROKEN_DEVICE))).join(" "), /without the proper paperwork he stays in this room.*Right, here you go/);
  assert.equal(h.stage(f), FIXED_DEVICE);
  assert.deepEqual([I.FIXED_DEVICE, I.BROKEN_DEVICE, I.MAGIC_LOGS, I.LEATHER, I.TOAD_CRUNCHIES].map((id) => has(f, id)), [true, false, false, false, false]);
  assert.equal(bit(f), 9, "released, the device mended");
  assert.equal(bit(f, DYE_CHAT), 0, "nothing said of toads yet");
});

test("Release does the same", async (t) => {
  const f = recruit(t, everything());
  await talk(f, [BARGAIN]);
  await h.converse(f, () => useOnRack(f, I.FEATHER));
  assert.equal(bit(f), 6, "with it all in the pack he hears so as he gives in");
  await h.converse(f, () => clickRack(f, "Release"));
  assert.equal(h.stage(f), FIXED_DEVICE);
});

test("with everything in the pack a step can't be skipped", async (t) => {
  const f = recruit(t, everything());
  await refused(f, "before the bargain");
  await talk(f, [BARGAIN]);
  await refused(f, "before the tickling");
  assert.equal(bit(f), 3);
});

test("a talk walked away from does not count", async (t) => {
  const f = recruit(t, everything());
  await talk(f, [BARGAIN]);
  await leaveAt(f, () => useOnRack(f, I.FEATHER), /Now will you help me/);
  assert.equal(bit(f), 3, "not beaten yet");
  await refused(f, "after a tickling cut short");
  await leaveAt(f, () => useOnRack(f, I.FEATHER), /I have all of that here/);
  assert.equal(bit(f), 5, "beaten, but he has not answered");
  await refused(f, "before he asks to be let up");
  await leaveAt(f, () => clickRack(f, "Talk-to"), /You got everything/);
  assert.equal(bit(f), 5);
  await talk(f);
  assert.equal(bit(f), 6);
  await leaveAt(f, () => useOnRack(f, I.BROKEN_DEVICE), /What do you think you are doing/);
  assert.equal(h.stage(f), RECRUIT);
  assert.equal(has(f, I.BROKEN_DEVICE), true, "a release cut short keeps the device");
});

test("the empty rack takes nothing; the gnome beside it still takes his crunchies", async (t) => {
  const f = h.actor(t, { at: AT, stage: FIXED_DEVICE, done: [], items: [I.TOAD_CRUNCHIES, I.FEATHER] });
  assert.equal(h.core.ObjectDefinition.forPlayer(RACK, f.player).getName(), "Empty rack");
  const before = pack(f);
  for (const id of [I.TOAD_CRUNCHIES, I.FEATHER]) {
    await useOnRack(f, id);
    assert.equal(h.shown(f), null, "the rack does not talk");
    assert.equal(pack(f), before);
  }
  const gnome = h.spawn(f, WORLD_GNOME, [2036, 4630, 0]);
  assert.match((await h.converse(f, () => useOnGnome(f, gnome, I.TOAD_CRUNCHIES))).join(" "), /Toads always hit the spot/);
  assert.equal(has(f, I.TOAD_CRUNCHIES), false);
});
