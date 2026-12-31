// Run after `yarn build`: node --test tests/leviathan-arena-edge.test.cjs
// The Leviathan's aimed rocks reach a player at every edge of the arena. Every plugin is loaded and the world ticks: rowed out
// from the camp, climbed in over the brain holds, the Awakener's orb used at its prompt, and each edge tile walked to.
// Supplied, not played: the account, its finished quest, its hitpoints between ticks, when the boss roars or spits, and the
// player's place beside the brain holds and back on the edge tile between the two attacks.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");

const AWAKENERS_ORB = 28334;
/** The outermost tiles a player can walk to on each side, and one by each corner. */
const EDGES = [
  [2075, 6382], [2077, 6382], [2083, 6382], [2088, 6382], [2085, 6383], [2076, 6362], [2078, 6362], [2080, 6362],
  [2070, 6371], [2071, 6374], [2092, 6372], [2091, 6375], [2072, 6381], [2090, 6380], [2073, 6363], [2090, 6364],
];

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});

/** In the arena with the boss risen: every plugin loaded, rowed out from the camp and climbed in over the brain holds. */
async function visit(t, awakened) {
  const v = await bossVisit(t, { at: [2063, 6435], quests: { all: "complete" }, inventory: awakened ? [{ item: AWAKENERS_ORB, amount: 1 }] : [] });
  const { player } = v;
  v.input(() => v.clickObject(49212, [2065, 6435], "Travel"));
  v.ticks(8);
  const session = require("../plugins/bosses/leviathan/Site.Leviathan").sessionOf(player);
  v.stand(session.tile([2069, 6368]));
  v.ticks(1);
  v.input(() => v.clickObject(47593, session.tile([2070, 6368]), "Climb"));
  if (awakened) {
    const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
    v.until(() => MultiChatboxPrompt.getPending(player), 6, "the orb's prompt");
    v.input(() => MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: MultiChatboxPrompt.INTERFACE_ID, childId: 1, slot: 1 }));
  }
  v.until(() => session.fight?.boss?.isRegistered(), 14, "the Leviathan rises");
  assert.equal(session.fight.awakened, awakened);
  const source = (location) => session.sourceTile(location).slice(0, 2).join();
  return Object.assign(v, {
    session, fight: session.fight, at: () => source(player.getLocation()),
    rubble: () => session.area.getObjects().filter((object) => object.getId() === 47590).map((object) => source(object.getLocation())),
  });
}

for (const awakened of [false, true]) test(`the ${awakened ? "awakened" : "ordinary"} boss's roar and smoke attack drop their rocks on a player at any edge`, async (t) => {
  const v = await visit(t, awakened), { fight, session } = v, { PathFinder } = require("../dist/game/model/movement/path/PathFinder");
  for (const spot of EDGES) {
    const where = `at ${spot}`, tile = session.tile(spot);
    fight.nextAttack = fight.tick + 100; // the rocks alone: no volley meanwhile
    fight.hazards.clearRubble();
    v.input(() => PathFinder.calculateWalkRoute(v.player, tile.getX(), tile.getY()));
    v.until(() => v.at() === spot.join(), 40, `the player walks there, ${where}`);
    fight.roar();
    v.ticks(6);
    assert.ok(!v.rubble().includes(spot.join()), `still falling, ${where}`);
    v.ticks(1);
    assert.ok(v.rubble().includes(spot.join()), `the roar's rock lies ${where}`);
    fight.hazards.clearRubble();
    v.stand(tile);
    fight.nextSpecial = "smoke";
    fight.beginSpecial();
    v.until(() => fight.special !== "smoke", 40, `the smoke attack ends, ${where}`);
    assert.ok(v.rubble().includes(spot.join()), `a smoke boulder lies ${where}`);
  }
});

// Live's boat is the way out from the first kill on, through respawns (rsprox 1751).
for (const [from, onto, respawn] of [[[2071, 6371], [2070, 6370]], [[2071, 6372], [2070, 6371]], [[2071, 6373], [2070, 6372], true]])
  test(`a player shoved to ${onto} at the arena's west side can Travel from there ${respawn ? "once the boss is back" : "after the kill"}`, async (t) => {
    const v = await visit(t, false), { fight, session, player } = v, { PathFinder } = require("../dist/game/model/movement/path/PathFinder");
    const tile = session.tile(from), boat = session.tile([2065, 6371]);
    fight.nextAttack = fight.tick + 100;
    v.input(() => PathFinder.calculateWalkRoute(player, tile.getX(), tile.getY()));
    v.until(() => v.at() === from.join(), 40, "the player walks there");
    fight.roar();
    v.until(() => v.at() === onto.join(), 9, "the roar's rock shoves the player west");
    v.ticks(2);
    v.lethalHit(fight.boss);
    v.until(() => fight.rewarded, 12, "the kill counts");
    if (respawn) v.until(() => session.fight !== fight, 32, "the next Leviathan rises");
    assert.equal(v.at(), onto.join());
    v.input(() => v.clickObject(49214, boat, "Travel"));
    v.ticks(2);
    assert.equal(session.ended, true, "the boat leaves");
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2063, 6435]);
  });

test('clicking the post-kill rowboat from across the arena walks toward it and leaves only within ten tiles (rsprox 243)', async (t) => {
  const v = await visit(t, false), { fight, session, player } = v, { PathFinder } = require("../dist/game/model/movement/path/PathFinder");
  const tile = session.tile([2082, 6378]), boat = session.tile([2065, 6371]);
  fight.nextAttack = fight.tick + 100;
  v.input(() => PathFinder.calculateWalkRoute(player, tile.getX(), tile.getY()));
  v.until(() => v.at() === "2082,6378", 40, "the player walks there");
  v.lethalHit(fight.boss);
  v.until(() => fight.rewarded, 12, "the kill counts");
  const departures = [], moveTo = player.moveTo.bind(player);
  t.mock.method(player, "moveTo", (location) => { departures.push(v.at()); return moveTo(location); });
  v.input(() => v.clickObject(49214, boat, "Travel"));
  assert.equal(session.ended, false, "a click from across the arena does not leave at once");
  v.ticks(1);
  assert.equal(session.ended, false, "nor on the click tick");
  for (let i = 0; i < 10 && !session.ended; i++) v.ticks(1);
  assert.equal(session.ended, true, "the boat leaves once the player is in reach");
  assert.equal(departures.length, 1);
  const [x, y] = departures[0].split(",").map(Number);
  assert.notDeepEqual([x, y], [2082, 6378], "the player walked toward the boat first");
  const dx = Math.max(2065 - x, 0, x - 2067), dy = Math.max(6371 - y, 0, y - 6372);
  assert.ok(Math.max(dx, dy) <= 10, `left from ${departures[0]}, within ten tiles of the boat footprint`);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2063, 6435]);
});
