// Run after `yarn build`: node --test tests/song-of-the-elves-battle-door.test.cjs
// Song of the Elves' battle of West Ardougne: the ground floor's mourners first, then "head downstairs via the trapdoor"
// (https://oldschool.runescape.wiki/w/Song_of_the_Elves), which is inside the headquarters. The battle is a private copy of the town,
// where the entrance is walked through (rsprox 236/911323, ticks 2724 and 2793-2794); in the town itself a mourner turns the player away.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "song_of_the_elves";
const HIDEOUT = [2544, 9745, 0], TOWN = [2547, 3314];
const FRONT_DOOR = 2036, DOOR_AT = [2551, 3320], TRAPDOOR = 8783, TRAPDOOR_AT = [2542, 3327];
const OPEN_ENTRANCE = 27122, SHUT_DOOR = 34932, BACK_DOOR_AT = [2551, 3328];
const RISEN = 50, KILLS = "quest.song_of_the_elves.west-battle-kills";
before(() => h.setup([[2544, 9745], TOWN, TRAPDOOR_AT, [2040, 4639]], { definitions: true }));
after(() => h.teardown());

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
function put(f, x, y) {
  f.player.moveTo(new h.core.Location(x, y, 0));
  h.ticks(f, 2);
}
/** A click on the ground, as the client sends it. */
async function walkTo(f, x, y) {
  await h.dispatch(f, { type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false });
  h.ticks(f, 6);
}
async function openDoor(f) {
  put(f, DOOR_AT[0], DOOR_AT[1]);
  await h.clickObject(f, FRONT_DOOR, DOOR_AT);
  h.ticks(f, 2);
  f.player.getMovementQueue().addSteps(new h.core.Location(DOOR_AT[0], DOOR_AT[1] + 1, 0));
  h.ticks(f, 2);
}
const townsman = (t) => h.actor(t, { stage: RISEN, at: HIDEOUT, attributes: { "quest.song_of_the_elves.resistance-members": 80 }, done: ["lost_city", "nature_spirit", "biohazard"] });

async function startBattle(t) {
  const f = townsman(t), sent = [], sender = f.player.getPacketSender(), send = sender.sendObject;
  sender.sendObject = function (object, ...rest) {
    sent.push([object.getId(), object.getLocation().getX(), object.getLocation().getY()].join());
    return send.call(this, object, ...rest);
  };
  await h.converse(f, () => h.talk(f, h.spawn(f, h.core.NpcIdentifiers.ELENA, [HIDEOUT[0] + 1, HIDEOUT[1], 0])), ["A bit of blood doesn't scare me.", "I'm ready."]);
  h.ticks(f, 3);
  assert.ok(f.player.getPrivateArea(), "the battle has begun");
  return Object.assign(f, { sent });
}

test("in the battle the headquarters' entrance is walked through, and the trapdoor leads down", async (t) => {
  const f = await startBattle(t);
  assert.ok(f.sent.includes([OPEN_ENTRANCE, ...DOOR_AT].join()), "the client is shown the open entrance");
  assert.ok(f.sent.includes([SHUT_DOOR, ...BACK_DOOR_AT].join()), "and a back door without options");
  assert.ok(!h.core.ObjectDefinition.forId(SHUT_DOOR).interactions, "no options");
  f.player.setAttribute(KILLS, 10);
  put(f, DOOR_AT[0], DOOR_AT[1] - 2);
  await walkTo(f, DOOR_AT[0], DOOR_AT[1] + 1);
  assert.deepEqual(at(f), [DOOR_AT[0], DOOR_AT[1] + 1], "straight in, no door to open");
  assert.ok(f.player.getPrivateArea(), "still in the battle");
  put(f, 2543, 3327);
  await h.clickObject(f, TRAPDOOR, TRAPDOOR_AT);
  h.ticks(f, 4);
  assert.ok(f.player.getLocation().getY() > 4000, `still at ${at(f)}`);
});

test("the back door stays shut in the battle", async (t) => {
  const f = await startBattle(t);
  const { RegionManager, Location } = h.core, area = f.player.getPrivateArea();
  const through = (x, y) => RegionManager.canMovestart(new Location(x, y, 0), new Location(x, y + 1, 0), 1, 1, area);
  assert.equal(through(...DOOR_AT), true, "the front is open");
  assert.equal(through(BACK_DOOR_AT[0], BACK_DOOR_AT[1] - 1), false, "the back is not");
});

test("while a battle runs, and in the town at any time, the mourner still turns the player away", async (t) => {
  await startBattle(t);
  const f = townsman(t);
  put(f, DOOR_AT[0], DOOR_AT[1] - 2);
  await walkTo(f, DOOR_AT[0], DOOR_AT[1] + 1);
  assert.notDeepEqual(at(f), [DOOR_AT[0], DOOR_AT[1] + 1], "nobody walks in");
  await openDoor(f);
  assert.deepEqual(at(f), DOOR_AT, "the door stays shut");
});
