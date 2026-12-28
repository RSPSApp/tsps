// Run after `yarn build`: node --test tests/treasure-trails-outfits-native.test.cjs
// Two master emote clues accept any one of several outfits: a full Barrows set of any brother, and Menaphite robes of
// either colour (Wiki "Treasure Trails/Guide/Emote clues/Master", "STASH"). By emote-tab and STASH clicks with every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const EMOTES = (216 << 16) | 2;
let I, C, Runtime, Stash, Plunder, master, barrows, plunder;
before(async () => {
  h.key = "tai_bwo_wannai_trio"; // the harness's actor sets a quest stage
  await h.setup([[3209, 3392]]);
  I = h.core.ItemIdentifiers;
  C = h.core.CacheDefinitions;
  master = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails").byName.get("master");
  Runtime = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
  Stash = require("../plugins/treasuretrails/trails/Stash.TreasureTrails");
  Plunder = require("../plugins/minigames/PyramidPlunder.plugin")._test.Common;
  [barrows, plunder] = ["cluehelper_emote_master_9", "cluehelper_emote_master_21"].map(key => Runtime.data(master).steps.find(step => step.key === key));
  for (const { location } of [barrows, plunder, barrows.stash, plunder.stash]) h.core.RegionManager.loadMapFiles(location.x, location.y);
});
after(() => h.teardown());

const SETS = {
  Ahrim: ["AHRIMS_HOOD", "AHRIMS_STAFF", "AHRIMS_ROBETOP", "AHRIMS_ROBESKIRT"],
  Dharok: ["DHAROKS_HELM", "DHAROKS_GREATAXE", "DHAROKS_PLATEBODY", "DHAROKS_PLATELEGS"],
  Guthan: ["GUTHANS_HELM", "GUTHANS_WARSPEAR", "GUTHANS_PLATEBODY", "GUTHANS_CHAINSKIRT"],
  Karil: ["KARILS_COIF", "KARILS_CROSSBOW", "KARILS_LEATHERTOP", "KARILS_LEATHERSKIRT"],
  Torag: ["TORAGS_HELM", "TORAGS_HAMMERS", "TORAGS_PLATEBODY", "TORAGS_PLATELEGS"],
  Verac: ["VERACS_HELM", "VERACS_FLAIL", "VERACS_BRASSARD", "VERACS_PLATESKIRT"],
};
const ROBES = {
  "purple robe": ["MENAPHITE_PURPLE_HAT", "MENAPHITE_PURPLE_TOP", "MENAPHITE_PURPLE_ROBE", "PHARAOHS_SCEPTRE_5"],
  "purple kilt": ["MENAPHITE_PURPLE_HAT", "MENAPHITE_PURPLE_TOP", "MENAPHITE_PURPLE_KILT", "PHARAOHS_SCEPTRE_5"],
  "red robe": ["MENAPHITE_RED_HAT", "MENAPHITE_RED_TOP", "MENAPHITE_RED_ROBE", "PHARAOHS_SCEPTRE_5"],
  "red kilt": ["MENAPHITE_RED_HAT", "MENAPHITE_RED_TOP", "MENAPHITE_RED_KILT", "PHARAOHS_SCEPTRE_5"],
};
/** A free tile next to `target`. */
function beside({ x, y, z }) {
  for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    if (!h.core.RegionManager.blocked(new h.core.Location(x + dx, y + dy, z), null)) return [x + dx, y + dy, z];
  }
  return assert.fail(`no free tile by ${x}, ${y}`);
}
const id = name => I[name] ?? assert.fail(`no item ${name}`);

/** Room 7 puts out anyone without a run of its own. */
function atStep(t, step, [x, y, z]) {
  const f = h.actor(t, { at: [x, y, z] });
  if (step === plunder) {
    Plunder.startRun(f.player);
    Plunder.enterRoom(f.player, Plunder.sessionOf(f.player), 7);
    f.player.moveTo(new h.core.Location(x, y, z));
    t.after(() => Plunder.endRun(f.player, { silent: true }));
  }
  return f;
}

/** Whether the step's emote, in this outfit, brings its double agent. */
async function performed(t, step, outfit) {
  const { x, y, z } = step.location;
  const f = atStep(t, step, [x, y, z]);
  f.player.getInventory().resetItems();
  f.player.getInventory().setItem(0, new h.core.Item(I.CLUE_SCROLL_MASTER_).setMetaValue(Runtime.metaKey(master),
    { version: 1, token: "outfit", revision: 0, completed: 1, length: 7, row: step.row }));
  const worn = f.player.getEquipment();
  for (const name of outfit) worn.setItem(h.core.ItemDefinition.forId(id(name)).getEquipmentType().getSlot(), new h.core.Item(id(name)));
  await h.dispatch(f, { type: "widget_action", widgetId: EMOTES, groupId: 216, childId: 2, slot: step.emotes[0], buttonNum: 1, opId: 1, itemId: -1 });
  h.ticks(f, 3);
  const [trail] = Runtime.trails(f.player);
  return Boolean(Runtime.liveEncounter(f.player, trail));
}

test("the Barrows emote takes any brother's full set, and no mix of two", async t => {
  for (const [brother, outfit] of Object.entries(SETS)) assert.equal(await performed(t, barrows, outfit), true, brother);
  assert.equal(await performed(t, barrows, [SETS.Verac[0], ...SETS.Dharok.slice(1)]), false, "Verac's helm with Dharok's set");
  assert.equal(await performed(t, barrows, SETS.Torag.slice(1)), false, "three pieces");
});

test("the Pyramid Plunder emote takes Menaphite robes of either colour, all the same", async t => {
  for (const [robes, outfit] of Object.entries(ROBES)) assert.equal(await performed(t, plunder, outfit), true, robes);
  assert.equal(await performed(t, plunder, [ROBES["red robe"][0], ...ROBES["purple robe"].slice(1)]), false, "a red hat with purple robes");
});

test("both STASH units store and give back any one outfit, not a mix", async t => {
  for (const [step, outfits, mixed] of [[barrows, SETS, [SETS.Verac[0], ...SETS.Dharok.slice(1)]], [plunder, ROBES, [ROBES["red robe"][0], ...ROBES["purple robe"].slice(1)]]]) {
    const { locId, location } = step.stash;
    const f = atStep(t, step, beside(location));
    const inventory = f.player.getInventory();
    f.player.setAttribute(Stash.BUILT_ATTRIBUTE, [locId]);
    f.player.getPacketSender().sendVarbit(C.getObject(locId).transformVarbit, 1); // built
    const use = async () => {
      const before = f.messages.length;
      const answer = () => f.messages.slice(before).map(({ text }) => text).find(text => /STASH|reach/.test(text));
      await h.dispatch(f, { type: "object_option", id: locId, x: location.x, y: location.y, clickType: 2 });
      for (let i = 0; i < 10 && !answer(); i++) h.tick(f);
      return answer();
    };
    const carry = names => { inventory.resetItems(); names.forEach((name, slot) => inventory.setItem(slot, new h.core.Item(id(name)))); };
    for (const [label, outfit] of Object.entries(outfits)) {
      carry(outfit);
      assert.equal(await use(), "You deposit your items into the STASH unit.", label);
      assert.equal(inventory.getItems().filter(item => item?.getId() > 0).length, 0);
      assert.equal(await use(), "You withdraw your items from the STASH unit.", label);
      assert.deepEqual(outfit.map(name => inventory.getAmount(id(name))), outfit.map(() => 1), label);
    }
    carry(mixed);
    assert.equal(await use(), "You need all the items for this STASH unit's emote clue to store them.");
    assert.equal(inventory.getItems().filter(item => item?.getId() > 0).length, mixed.length);
  }
});
