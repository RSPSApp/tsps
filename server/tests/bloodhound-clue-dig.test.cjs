// Run after `yarn build`: node --test tests/bloodhound-clue-dig.test.cjs
// Wiki (Bloodhound, 8 September 2026): its right-click Dig "can be used in place of a spade for clue scroll steps". A real
// Player with no spade and their own follower, the client's npc_option packet, every plugin loaded.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BLOODHOUND = 7232, HUMAN_DIG = 830, DIG_SOUND = 1470;
let core, I, Runtime, Beginner, master, medium;

before(async () => {
  await h.setup([[3222, 3218]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
  Runtime = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
  Beginner = require("../plugins/treasuretrails/beginner/Runtime.BeginnerTreasureTrails");
  ({ master, medium } = Object.fromEntries(require("../plugins/treasuretrails/trails/Tiers.TreasureTrails").byName));
});
after(() => h.teardown());

/** A player at `location` with `clue` in the first slot and their Bloodhound beside them. */
function actor(t, location, clue) {
  core.RegionManager.loadMapFiles(location.x, location.y);
  const f = h.actor(t, { at: [location.x, location.y, location.z] });
  f.player.getInventory().setItem(0, clue);
  const pet = h.spawn(f, BLOODHOUND, [location.x + 1, location.y, location.z]);
  pet.setPet(true);
  pet.setOwner(f.player);
  f.player.setAttribute("pets:current", pet);
  f.pet = pet;
  f.animations = [];
  const animate = f.player.performAnimation.bind(f.player);
  f.player.performAnimation = (animation) => { f.animations.push(animation.getId()); return animate(animation); };
  f.sounds = [];
  const sender = f.player.getPacketSender(), sound = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (...args) => { f.sounds.push(args[0]); return sound(...args); };
  h.ticks(f, 3);
  for (const list of [f.animations, f.sounds, f.messages]) list.length = 0;
  assert.equal(f.player.getInventory().getAmount(I.SPADE), 0);
  return f;
}

async function dig(f) {
  const clickType = f.pet.getCurrentDefinition(f.player).getActions().indexOf("Dig") + 1;
  assert.ok(clickType > 0, "the Bloodhound has a Dig option");
  await f.connection.dispatch([{ type: "npc_option", index: f.pet.getIndex(), clickType }]);
  h.ticks(f, 2);
}

const texts = (f) => f.messages.map((message) => message.text ?? message);
const dug = (f) => {
  assert.ok(f.sounds.includes(DIG_SOUND), "the dig sound");
  assert.equal(f.animations.includes(HUMAN_DIG), false, "the player swings no spade");
  assert.equal(texts(f).includes("Nothing interesting happens."), false);
};
const clue = (tier, itemId, state) => new core.Item(itemId, 1).setMetaValue(Runtime.metaKey(tier),
  { version: 1, token: "hound", revision: 0, completed: 1, length: 6, ...state });
const held = (f, tier) => f.player.getInventory().getItems()[0]?.getMetaValue(Runtime.metaKey(tier));

test("a coordinate clue's spot is dug up by the Bloodhound, and only on its tile", async (t) => {
  const step = Runtime.data(medium).steps.find((entry) => entry.family === "coordinate" && entry.target === "coord" && !entry.encounter);
  const f = actor(t, step.location, clue(medium, step.itemId, { row: step.row, length: 4 }));
  f.player.setLocation(new core.Location(step.location.x + 2, step.location.y, step.location.z));
  await dig(f);
  assert.equal(held(f, medium).completed, 1, "two tiles off: no step");
  assert.ok(texts(f).includes("Nothing interesting happens."));
  assert.equal(f.sounds.includes(DIG_SOUND), false);
  f.messages.length = 0;
  f.player.setLocation(new core.Location(step.location.x, step.location.y, step.location.z));
  await dig(f);
  assert.equal(held(f, medium).completed, 2, "the step is done");
  dug(f);
});

test("a beginner map's spot", async (t) => {
  const step = Beginner.data().steps.find((entry) => entry.kind === "map");
  const scroll = new core.Item(23182, 1);
  scroll.setMetaValue(Beginner.TRAIL_META, { ...Beginner.stateOf(scroll), row: step.row, length: 1, completed: 0, task: null });
  const f = actor(t, step.location, scroll);
  await dig(f);
  assert.equal(f.player.getInventory().getItems()[0].getId(), 23245, "the last step gives the casket");
  dug(f);
});

test("a master hot and cold target, once its fight is won", async (t) => {
  const row = Runtime.data(master).steps.find((entry) => entry.family === "anagram" || entry.target === "none").row;
  const target = Runtime.data(master).hotcold.find((entry) => !entry.encounter) ?? Runtime.data(master).hotcold[0];
  const f = actor(t, target.location, clue(master, I.CLUE_SCROLL_MASTER_, { row, hotcold: target.row, previous: null, defeated: true }));
  await dig(f);
  assert.equal(held(f, master).completed, 2);
  dug(f);
});

test("a torn part buried on a three-part step", async (t) => {
  const parts = Runtime.data(master).parts, buried = parts.find((entry) => entry.target === "coord" && !Runtime.MASTER_PARTS.conditions[entry.key]);
  assert.ok(buried);
  const others = parts.filter((entry) => entry !== buried && entry.target !== "coord").slice(0, 2);
  const row = Runtime.data(master).steps.find((entry) => entry.family === "skillchallenge" && entry.target === "none").row;
  const f = actor(t, buried.location, clue(master, I.CLUE_SCROLL_MASTER_, { row, parts: [buried, ...others].map((entry) => entry.row), found: [false, false, false] }));
  await dig(f);
  assert.deepEqual(held(f, master).found, [true, false, false]);
  dug(f);
});

test("another player's Bloodhound digs nothing", async (t) => {
  const step = Runtime.data(medium).steps.find((entry) => entry.family === "coordinate" && entry.target === "coord" && !entry.encounter);
  const f = actor(t, step.location, clue(medium, step.itemId, { row: step.row, length: 4 }));
  f.player.setAttribute("pets:current", null);
  await dig(f);
  assert.equal(held(f, medium).completed, 1);
});
