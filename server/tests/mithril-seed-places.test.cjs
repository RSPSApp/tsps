// Where a mithril seed is refused whatever is on the tile (plugins/items/data/mithril-seed-places.json). Run with
// node --test tests/mithril-seed-places.test.cjs after a build. A real player clicks Plant, with every plugin loaded.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const INVENTORY = 149;
const PLANTED = "You open the small mithril case.<br>You drop a seed by your feet.";
/** Our line where the Wiki names the place but no line, the Wiki's in Death's Office, and live's at the PvP Arena. */
const USUAL = "You can't plant your flowers here.";
const OUTSIDE = [3222, 3218, 0];
/**
 * [the refusal, tiles]. The tiles are the last a player can walk to in the west, east, south and north of each place that
 * have nothing on them but plain floor. A player can walk over the edge near the Chaos Temple, around Gilbert, through the
 * doorway at the PvP Arena (ALLOWED has the tiles next to it there) and onto the rail of Tempoross' ship, where nothing
 * grows either. The Realm of Memories has a map only during its event.
 */
const REFUSED = {
  "Wintertodt": ["It's far too cold for you to plant your flowers here.", [[1611, 4000, 0], [1649, 3999, 0], [1630, 3968, 0], [1634, 4026, 0]]],
  "the Ancient Guthixian Temple": ["A strange magical force won't let you plant your flowers here.",
    [[4035, 4381, 0], [4155, 4426, 0], [4140, 4358, 0], [4101, 4472, 0]]],
  "the sea floor off Fossil Island": ["It's just a little too damp for you to plant your flowers here.",
    [[3720, 10256, 1], [3764, 10291, 1], [3738, 10250, 1], [3756, 10299, 1]]],
  "Pest Control": [USUAL, [[2642, 2611, 0], [2669, 2602, 0], [2657, 2586, 0], [2644, 2617, 0]]],
  "Clan Wars' free-for-all": [USUAL, [[3274, 4757, 0], [3379, 4763, 0], [3327, 4751, 0], [3333, 4853, 0]]],
  "the Kalphite Queen's chamber": [USUAL, [[3466, 9494, 0], [3508, 9493, 0], [3486, 9482, 0], [3489, 9517, 0]]],
  "the Elemental Workshop's upper level": [USUAL, [[2690, 9902, 0], [2739, 9895, 0], [2699, 9864, 0], [2698, 9917, 0]]],
  "the ship to Tempoross Cove": [USUAL, [[3129, 2831, 0], [3134, 2840, 0], [3131, 2829, 0], [3133, 2842, 0]]],
  "outside the Chaos Temple": ["The dwarves won't be happy if you plant your flowers here.",
    [[2880, 3463, 0], [2943, 3517, 0], [2942, 3456, 0], [2907, 3519, 0]]],
  "around Gilbert": ["A colourful magical force won't let you plant your flowers here.",
    [[3118, 3399, 0], [3135, 3398, 0], [3127, 3392, 0], [3127, 3407, 0]]],
  // rsprox.net 1604 has the first refused on tick 40, and one growing outside on tick 45.
  "the PvP Arena's room with the bank chests": [USUAL,
    [[3382, 3268, 0], [3381, 3268, 0], [3387, 3268, 0], [3383, 3267, 0], [3383, 3272, 0]]],
  "the Realm of Memories": ["The archaic atmosphere won't let you plant your flowers here.", [[1856, 6212, 2]]],
};
const ALLOWED = {
  "Lumbridge": OUTSIDE,
  "in front of Wintertodt's doors": [1633, 3963, 0],
  "at Clan Wars' portals in Ferox Enclave": [3128, 3629, 0],
  "a step east of the Chaos Temple's edge": [2944, 3517, 0],
  "a step south of the Chaos Temple's edge": [2942, 3455, 0],
  "a step west of the Chaos Temple's edge": [2879, 3463, 0],
  "a step north of the Chaos Temple's edge": [2907, 3520, 0],
  "a step west of Gilbert's edge": [3117, 3399, 0],
  "a step east of Gilbert's edge": [3136, 3398, 0],
  "a step north of Gilbert's edge": [3127, 3408, 0],
  "at the PvP Arena, where rsprox.net 1604 has it": [3383, 3265, 0],
  "a step out of the PvP Arena's room with the bank chests": [3383, 3266, 0],
  "above the Kalphite Queen's chamber": [3501, 9519, 2],
  "on the jetty beside the ship to Tempoross Cove": [3137, 2840, 0],
  "on the Void Knights' Outpost, where Pest Control's landers lie": [2657, 2649, 0],
};

before(async () => {
  await h.setup([...Object.values(REFUSED).flatMap(([, tiles]) => tiles), ...Object.values(ALLOWED)]);
});
after(() => h.teardown());

function planter(t, at, more = {}) {
  return h.actor(t, { at, items: [h.core.ItemIdentifiers.MITHRIL_SEEDS], ...more });
}

/**
 * What the click is answered with (some places have messages of their own at any time), how many seeds are left, and
 * whether flowers stand there. Those are taken away again: they would be in the next one's way.
 */
async function plant(f) {
  const { CacheDefinitions, ItemIdentifiers: { MITHRIL_SEEDS }, ObjectIdentifiers, ObjectManager } = h.core;
  const op = CacheDefinitions.getItem(MITHRIL_SEEDS).inventoryActions.indexOf("Plant");
  const slot = f.player.getInventory().getSlotForItemId(MITHRIL_SEEDS);
  const at = f.player.getLocation().clone();
  f.messages.length = 0;
  await h.dispatch(f, { type: "widget_action", widgetId: INVENTORY << 16, groupId: INVENTORY, childId: 0, buttonNum: op + 2, slot, itemId: MITHRIL_SEEDS });
  h.tick(f);
  const flowers = ObjectManager.objectsAt(at).filter((object) => object.getId() === ObjectIdentifiers.FLOWERS_12
    && object.getPrivateArea() === f.player.getPrivateArea());
  flowers.forEach((object) => ObjectManager.deregister(object, true));
  const answers = f.messages.map(({ text }) => text).filter((text) => /flowers|seed/.test(text));
  return [answers.join("|"), f.player.getInventory().getAmount(MITHRIL_SEEDS), flowers.length === 1];
}

/** Puts the player in an instance of the 9 by 9 tiles around them, and returns it. */
function enterCopy({ player }) {
  const { Boundary, PrivateArea } = h.core, at = player.getLocation();
  const copy = new (class extends PrivateArea {})([new Boundary(at.getX() - 4, at.getX() + 4, at.getY() - 4, at.getY() + 4, at.getZ())]);
  copy.enter(player);
  return copy;
}

const refused = (line) => [line, 1, false];
const GROWS = [PLANTED, 0, true];

for (const [name, [line, tiles]] of Object.entries(REFUSED)) test(`no flowers grow up to the edge: ${name}`, async (t) => {
  for (const at of tiles) assert.deepEqual(await plant(planter(t, at)), refused(line), String(at));
});

for (const [name, at] of Object.entries(ALLOWED)) test(`they do: ${name}`, async (t) => {
  assert.deepEqual(await plant(planter(t, at)), GROWS);
});

test("a private copy on the same tiles is the same place: While Guthix Sleeps' temple, a game of Pest Control", async (t) => {
  for (const name of ["the Ancient Guthixian Temple", "Pest Control"]) {
    const [line, [at]] = REFUSED[name];
    const f = planter(t, at);
    const copy = enterCopy(f);
    assert.deepEqual(await plant(f), refused(line), name);
    assert.equal(f.player.getPrivateArea() === copy, true, name);
  }
});

test("the PvP Arena's room goes on to its northern gate, also when that is open", async (t) => {
  const { Location, RegionManager } = h.core;
  const open = () => RegionManager.canMovestart(new Location(3382, 3273, 0), new Location(3382, 3274, 0), 1, 1, null);
  const f = planter(t, [3382, 3272, 0]);
  await h.clickObject(f, 44920, [3382, 3273]);
  assert.equal(open(), true);
  for (const x of [3382, 3383]) assert.deepEqual(await plant(planter(t, [x, 3273, 0])), refused(USUAL), String(x));
  for (let i = 0; i < 600 && open(); i++) h.tick(f); // It shuts by itself.
  assert.equal(open(), false);
});

test("Death's Office", async (t) => {
  const f = planter(t, OUTSIDE);
  h.PM.emitCustomEvent("deaths-office:enter", { player: f.player });
  for (let i = 0; i < 12 && !f.player.getPrivateArea(); i++) h.tick(f);
  assert.equal(f.player.getPrivateArea()?.getName(), "Death's Office");
  assert.deepEqual(await plant(f), refused(USUAL));
});

test("Yama's Domain", async (t) => {
  const f = planter(t, OUTSIDE, { done: ["a_kingdom_divided"] });
  require("../plugins/bosses/yama/Domain.Yama").enter(f.player);
  for (let i = 0; i < 12 && !f.player.getPrivateArea(); i++) h.tick(f);
  assert.equal(f.player.getPrivateArea()?.getName(), "Yama's Domain");
  f.player.getDialogueManager().advance();
  assert.deepEqual(await plant(f), refused("Yama's presence won't let you plant your flowers here."));
});

test("a battle of Clan Wars, but not every instance", async (t) => {
  const Match = require("../plugins/minigames/clanwars/Match.ClanWars");
  const Rules = require("../plugins/minigames/clanwars/Rules.ClanWars");
  const battle = Match.start({ rules: Rules.create(), channelKeys: ["nobody", "no one"] });
  t.after(() => battle.finish(null));
  const f = planter(t, OUTSIDE);
  f.player.setLocation(battle.area.at(battle.layout.landings[0]));
  battle.area.enter(f.player);
  assert.equal(f.player.getPrivateArea()?.getName(), "Clan Wars");
  assert.deepEqual(await plant(f), refused(USUAL));
  assert.equal(f.player.getPrivateArea() === battle.area, true, "still in the battle");

  const g = planter(t, OUTSIDE);
  const copy = enterCopy(g);
  assert.deepEqual(await plant(g), GROWS);
  assert.equal(g.player.getPrivateArea() === copy, true, "still in the copy");
});
