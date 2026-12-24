// Run after `yarn build`: node --test tests/song-of-the-elves-battle-door.test.cjs
// Song of the Elves' battle of West Ardougne: the ground floor's mourners first, then "head downstairs via the trapdoor"
// (https://oldschool.runescape.wiki/w/Song_of_the_Elves), which is inside the headquarters. The battle is a private copy of the town,
// with nobody behind the front door to turn the player away; in the town itself he still does.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "song_of_the_elves";
const HIDEOUT = [2544, 9745, 0], TOWN = [2547, 3314];
const FRONT_DOOR = 2036, DOOR_AT = [2551, 3320], TRAPDOOR = 8783, TRAPDOOR_AT = [2542, 3327];
const RISEN = 50, KILLS = "quest.song_of_the_elves.west-battle-kills";
before(() => h.setup([[2544, 9745], TOWN, TRAPDOOR_AT, [2040, 4639]], { definitions: true }));
after(() => h.teardown());

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
function put(f, x, y) {
  f.player.moveTo(new h.core.Location(x, y, 0));
  h.ticks(f, 2);
}
async function openDoor(f) {
  put(f, DOOR_AT[0], DOOR_AT[1]);
  f.calls.length = 0;
  await h.clickObject(f, FRONT_DOOR, DOOR_AT);
  h.ticks(f, 2);
  f.player.getMovementQueue().addSteps(new h.core.Location(DOOR_AT[0], DOOR_AT[1] + 1, 0));
  h.ticks(f, 2);
}
const townsman = (t) => h.actor(t, { stage: RISEN, at: HIDEOUT, attributes: { "quest.song_of_the_elves.resistance-members": 80 }, done: ["lost_city", "nature_spirit", "biohazard"] });

test("in the battle the headquarters' front door opens without a mourner's outfit, and the trapdoor leads down", async (t) => {
  const f = townsman(t);
  await h.converse(f, () => h.talk(f, h.spawn(f, h.core.NpcIdentifiers.ELENA, [HIDEOUT[0] + 1, HIDEOUT[1], 0])), ["A bit of blood doesn't scare me.", "I'm ready."]);
  h.ticks(f, 3);
  assert.ok(f.player.getPrivateArea(), "the battle has begun");
  f.player.setAttribute(KILLS, 10);
  await openDoor(f);
  assert.deepEqual(at(f), [DOOR_AT[0], DOOR_AT[1] + 1], "through the front door");
  assert.ok(f.player.getPrivateArea(), "still in the battle");
  put(f, 2543, 3327);
  await h.clickObject(f, TRAPDOOR, TRAPDOOR_AT);
  h.ticks(f, 4);
  assert.ok(f.player.getLocation().getY() > 4000, `still at ${at(f)}`);
});

test("in the town the mourner behind it still turns the player away", async (t) => {
  const f = townsman(t);
  await openDoor(f);
  assert.deepEqual(at(f), DOOR_AT, "the door stays shut");
});
