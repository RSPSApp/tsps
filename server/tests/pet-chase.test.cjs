// Run after `yarn build`: node --test tests/pet-chase.test.cjs
//
// Chasing hell-rats in Evil Dave's basement (#8298): one chase at a time, whatever the player clicks meanwhile.
// Real plugins, client packets, map and ticks. The ticks are from the user's revision 243 recording RFD-EvilDave
// (44 chases, ticks 1194-1650 and 2395-3163): the leap at +2, the outcome at +4, the praise at +7; the cat turns back
// at +7 after a catch and +8 after an escape, and takes no other Chase until then. No client ran.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "recipe_for_disaster";
const CAT = 1620, HELLCAT = 1625, HELL_RAT = 4809, RAT = 2854, ASHES = 592;
const GO = "Go on puss...kill that rat!", ESCAPED = "The rat manages to get away!";
const DAVE_STATE = "recipe-for-disaster:evil-dave-state";
let Pets;

before(async () => {
  await h.setup([[3080, 9890]], { definitions: true });
  Pets = require("../plugins/npcs/Pets.plugin").__internals;
});
after(() => h.teardown());

/** A player in the basement with a grown cat beside them and a hell-rat three tiles off. */
function hunt(t, { roll, dave = 3, prey = HELL_RAT }) {
  const f = h.actor(t, { stage: 4, at: [3080, 9890, 0], done: ["gertrudes_cat", "shadow_of_the_storm"], attributes: { [DAVE_STATE]: dave } });
  f.player.setRegistered(true);
  t.mock.method(Math, "random", () => roll);
  f.cat = h.spawn(f, CAT, [3081, 9890, 0]);
  f.cat.setPet(true);
  f.cat.setOwner(f.player);
  f.cat.setFollowing(f.player);
  f.cat.setMobileInteraction(f.player);
  f.player.setAttribute("pets:current", f.cat);
  Pets.trackCatFollower(f.player, f.cat, Pets.PET_BY_ID.get(CAT));
  f.rat = h.spawn(f, prey, [3081, 9887, 0]);
  f.shouts = [];
  const say = f.player.forceChat.bind(f.player);
  f.player.forceChat = (text) => { f.shouts.push([f.tick, text]); return say(text); };
  f.removed = null;
  h.tick(f);
  f.calls.length = 0;
  f.messages.length = 0;
  return f;
}

const follower = (f) => f.player.getAttribute("pets:current");
const gone = (f) => h.core.World.getRemoveNPCQueue().includes(f.rat) || !f.rat.isRegistered();
const floor = (f) => [...h.core.World.getItems().values()].filter((item) => item && !item.isPendingRemoval() && item.getOwner() === f.player.getUsername());

/** The client's own click on the cat's Chase option, handled in the coming tick; then the followers' turn. */
async function tick(f, click = false) {
  if (click) {
    const cat = follower(f);
    const clickType = cat.getCurrentDefinition(f.player).getActions().indexOf("Chase") + 1;
    assert.ok(clickType > 0, "the cat has a Chase option");
    await f.connection.dispatch([{ type: "npc_option", index: cat.getIndex(), clickType }]);
  }
  h.tick(f);
  follower(f).getMovementQueue().process();
}

/** Clicks Chase every tick from the first for `ticks` ticks; `seen` runs after each, with ticks since the first click. */
async function spam(f, ticks, seen = () => {}) {
  await tick(f, true);
  const start = f.tick;
  seen(0);
  for (let at = 1; at <= ticks; at++) {
    await tick(f, true);
    seen(at);
  }
  return start;
}

test("spam clicking a cat whose rat escapes starts a chase every nine ticks, not one a click", async (t) => {
  const f = hunt(t, { roll: 0.99 });
  const start = await spam(f, 26);
  assert.deepEqual(f.shouts.map(([at, text]) => [at - start, text]), [[0, GO], [9, GO], [18, GO]]);
  assert.deepEqual(f.messages.map(({ tick: at, text }) => [at - start, text]), [[4, ESCAPED], [13, ESCAPED], [22, ESCAPED]]);
  assert.equal(gone(f), false, "a rat that escapes lives");
});

test("spam clicking never catches a hell-rat before the cat has leapt at it, and catches one rat once", async (t) => {
  const f = hunt(t, { roll: 0 });
  let died = null;
  const start = await spam(f, 7, (at) => {
    if (died === null && gone(f)) died = at;
    if (at === 1) assert.equal(f.cat.getExactMove(), null, "still beside its owner");
    if (at === 2) assert.ok(f.cat.getExactMove(), "the leap");
    if (at === 3) assert.equal(floor(f).length, 0);
  });
  assert.equal(died, 4);
  assert.deepEqual(f.shouts.map(([at, text]) => [at - start, text]), [[0, GO], [7, "Hey well done puss, you got it!"]]);
  const loot = floor(f);
  assert.equal(loot.length, 2, "ashes and one spice, once");
  const ashes = loot.find((item) => item.getItem().getId() === ASHES);
  assert.ok(ashes);
  assert.deepEqual(loot.map((item) => item.getDespawnDelay()), [200, 200]);
  assert.equal(ashes.getgoesGlobal(), true);
  assert.equal(loot.find((item) => item !== ashes).getgoesGlobal(), false, "the spice stays the player's");
  assert.equal(f.player.getAttribute("pets:cat").ratsCaught, 1);
});

test("the cat stays where it landed until the chase is over, then follows again", async (t) => {
  for (const [roll, back] of [[0.99, 8], [0, 7]]) {
    const f = hunt(t, { roll });
    await tick(f, true);
    for (let at = 1; at < back; at++) {
      await tick(f);
      if (at >= 2) {
        assert.equal(f.cat.getFollowing(), null, `+${at}`);
        assert.equal(f.cat.getLocation().getDistance(f.rat.getLocation()), 0, `+${at}: on the rat's tile`);
      }
    }
    await tick(f);
    assert.equal(f.cat.getFollowing(), f.player, `back at +${back}`);
  }
});

test("the seventh hell-rat turns the cat as the rat dies, and the hellcat is the one praised", async (t) => {
  const f = hunt(t, { roll: 0 });
  f.player.getAttribute("pets:cat").hellRats = 6;
  await tick(f, true);
  for (let at = 1; at <= 3; at++) await tick(f);
  assert.equal(follower(f), f.cat);
  await tick(f);
  const hellcat = follower(f);
  assert.equal(hellcat.getId(), HELLCAT);
  assert.deepEqual(f.messages.map((m) => m.text), ["Your cat suddenly transforms!"]);
  assert.ok(f.calls.some((c) => c.name === "sendSoundEffect" && c.args[0] === 1008));
  assert.equal(hellcat.getFollowing(), null, "it holds its place too");
  assert.equal(hellcat.getInteractingMobile(), f.player, "facing its owner");
  for (let at = 5; at <= 7; at++) h.tick(f);
  assert.equal(f.shouts.at(-1)[1], "Hey well done puss, you got it!");
  assert.equal(hellcat.getForcedChat(), "MeeeoooooW!");
  assert.equal(hellcat.getFollowing(), f.player);
  assert.equal(f.player.getAttribute("pets:cat").ratsCaught, 1);
  h.core.World.getNpcs().remove(hellcat);
});

test("a cat picked up in mid-chase ends it, and the next cat can be sent out at once", async (t) => {
  const f = hunt(t, { roll: 0 });
  await tick(f, true);
  await tick(f);
  const other = h.spawn(f, CAT, [3081, 9890, 0]);
  other.setPet(true);
  other.setOwner(f.player);
  other.setFollowing(f.player);
  f.player.setAttribute("pets:current", other);
  await tick(f, true);
  assert.equal(f.shouts.length, 2);
  for (let at = 1; at <= 3; at++) await tick(f);
  assert.equal(gone(f), false, "the first cat's chase came to nothing");
  await tick(f);
  assert.equal(gone(f), true, "the second's is on its own clock");
});

test("before Doris a hell-rat leaves only ashes (Wiki), and after Dave is freed still a spice", async (t) => {
  for (const [dave, freed, stacks] of [[0, false, 1], [3, true, 2]]) {
    const f = hunt(t, { roll: 0, dave });
    if (freed) f.player.setAttribute("recipe-for-disaster:rescues", 16);
    await tick(f, true);
    for (let at = 1; at <= 4; at++) await tick(f);
    const loot = floor(f).map((item) => item.getItem().getId());
    assert.equal(loot.length, stacks, `state ${dave}: ${loot}`);
    assert.ok(loot.includes(ASHES));
  }
});

test("what a hell-rat leaves lies in the basement for a player who is at home by then", async (t) => {
  const House = require("../plugins/skills/construction/House.Construction");
  const { createDefaultHouseSave } = require("../plugins/skills/construction/StorageState.Construction");
  const f = hunt(t, { roll: 0 });
  f.player.setAttribute("construction:house", { ...createDefaultHouseSave(), owned: true });
  f.player.getSession().sendClientPacket = () => true;
  t.after(() => House.releaseHouse(f.player, true));
  await tick(f, true);
  for (let at = 1; at <= 3; at++) await tick(f);
  assert.equal(floor(f).length, 0);
  assert.equal(House.enterHouse(f.player, false), true);
  h.tick(f); // the tick of the catch
  assert.ok(f.player.getPrivateArea() && gone(f));
  const loot = floor(f);
  assert.equal(loot.length, 2, "ashes and a spice");
  for (const pile of loot) {
    assert.ok(pile.getPrivateArea() === null && pile.getPosition().equals(new h.core.Location(3081, 9887, 0)), pile.getItem().getDefinition().getName());
  }
});

test("a rat killed by a cat picked up before the praise still counts", async (t) => {
  const f = hunt(t, { roll: 0 });
  await tick(f, true);
  for (let at = 1; at <= 4; at++) await tick(f);
  assert.equal(gone(f), true);
  f.player.setAttribute("pets:current", null);
  h.ticks(f, 5);
  assert.equal(f.player.getAttribute("pets:cat").ratsCaught, 1);
  assert.equal(f.shouts.length, 1, "no praise with no cat there");
});

/** World ticks from the caught rat going until the world has another in its place. */
async function returns(f) {
  const { World } = h.core;
  const queued = () => World.getAddNPCQueue().filter((npc) => npc.getId() === f.rat.getId() && npc !== f.rat).length;
  await tick(f, true);
  while (!gone(f)) await tick(f);
  const before = queued();
  for (let wait = 1; wait <= 30; wait++) {
    h.tick(f);
    if (queued() > before) return wait;
  }
  return null;
}

test("a caught hell-rat is back 5 ticks after it goes, a common rat 3 (rsprox 243/930083, 243/930115)", async (t) => {
  assert.equal(await returns(hunt(t, { roll: 0 })), 5);
  assert.equal(await returns(hunt(t, { roll: 0, prey: RAT })), 3);
});

test("a logout between the rat's death and the praise keeps the catch, once; one before its death has none", async (t) => {
  for (const [ticks, caught] of [[3, 0], [4, 1], [5, 1], [6, 1], [7, 1]]) {
    const f = hunt(t, { roll: 0 });
    const counts = [];
    h.PM.createApi(`ChaseLogout${ticks}`).onCustomEvent("pets:vermin-caught", (event) => { if (event.player === f.player) counts.push(event.verminName); });
    await tick(f, true);
    for (let at = 1; at <= ticks; at++) await tick(f);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    assert.equal(Number(f.player.getAttribute("pets:cat").ratsCaught) || 0, caught, `+${ticks}`);
    h.ticks(f, 6);
    assert.equal(Number(f.player.getAttribute("pets:cat").ratsCaught) || 0, caught, `+${ticks}, later`);
    assert.deepEqual(counts, Array(caught).fill("Hell-Rat"), `+${ticks}: the quests hear it as often`);
  }
});

test("cancelling the player's tasks in mid-chase does not strand the cat", async (t) => {
  const f = hunt(t, { roll: 0.99 });
  await tick(f, true);
  for (let at = 1; at <= 3; at++) await tick(f);
  assert.equal(f.cat.getFollowing(), null);
  h.core.TaskManager.cancelTasks(f.player);
  for (let at = 4; at <= 8; at++) await tick(f);
  assert.equal(f.cat.getFollowing(), f.player);
});
