// Run after `yarn build`: node --test tests/land-of-the-goblins-crypt-graves.test.cjs
// The high priests' graves in Land of the Goblins: rsprox 1694 ticks 1913-2208; the step back is the same in Hopespear's
// Will, 1702 ticks 4831-4837. Both revision 226. Every plugin is loaded, on the real cache and map, and each click is
// the client's own packet.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SNOTHEAD_STAGE = 38, COMPLETE_STAGE = 56;
const FORM_BIT = 1 << 6, UNLOCKED_BIT = 1 << 12, FORM_VARBIT = 13612;
// Object, its tile, where the player arrives, where they step back to, the priest's tile.
const SNOTHEAD = { grave: 43122, tile: [3738, 4385], arrive: [3739, 4385], caller: [3740, 4385], rises: [3739, 4385], fighter: 11269, ghost: 11274 };
const SNAILFEET = { grave: 43123, tile: [3746, 4385], arrive: [3745, 4385], caller: [3744, 4385], rises: [3745, 4385], fighter: 11270 };
const CRYPT = [3742, 4382, 0], LUMBRIDGE = [3222, 3218, 0];
const CALL = 9289, GOBLIN_CALL = 9290, HUMAN_AGAIN = 9285, GIVING_UP = 9312, GIVING_UP_SOUND = 5328, HUMAN_AGAIN_SOUND = 5323;
const RISES = "An undead goblin high priest rises from the grave...", BEATEN = "You beat me. What you want?";
let core;

before(async () => {
  h.key = "land_of_the_goblins";
  await h.setup([[3742, 4385], [3744, 4320], [3222, 3218]]);
  core = h.core;
});
after(() => h.teardown());

function actor(t, { stage = SNOTHEAD_STAGE, goblin = 0, done = [] } = {}) {
  const f = h.actor(t, { stage, at: CRYPT, done, attributes: {
    "land-of-the-goblins:migration": 3, "land-of-the-goblins:goblin-type": goblin || 1,
    "quest.land_of_the_goblins.bits": UNLOCKED_BIT | (goblin ? FORM_BIT : 0),
  } });
  login(f);
  h.tick(f);
  f.messages.length = f.calls.length = f.animations.length = 0;
  return f;
}
const login = (f) => h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
const where = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
const teleport = (f, tile) => f.player.moveTo(new core.Location(...tile));
const own = (f, id) => [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && npc.getId() === id && npc.isRegistered());
const click = (f, { grave, tile: [x, y] }) => f.connection.dispatch([{ type: "object_option", id: grave, x, y, clickType: 1 }]);
const animated = (f, id) => f.animations.filter((entry) => entry.id === id).map((entry) => entry.tick);
const sounds = (f, id) => f.calls.filter((call) => call.name === "sendSoundEffect" && call.args[0] === id).map((call) => call.tick);
const rises = (f) => f.messages.filter(({ text }) => text === RISES).length;
/** The names are the plugin's own OptionDialogue, which h.shown does not see. */
function names(f) {
  const current = f.player.getDialogueManager().getCurrent();
  return current instanceof core.OptionDialogue ? current.getOptions() : null;
}
async function choose(f, name) {
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: names(f).indexOf(name) + 1 }]);
  h.tick(f);
}
function until(f, done, limit = 30) {
  for (let i = 0; i < limit && !done(); i++) h.tick(f);
  assert.ok(done(), `not within ${limit} ticks; at ${where(f.player)}, ${JSON.stringify(h.shown(f))}`);
  return f.tick;
}
async function arrive(f, place) {
  await click(f, place);
  return until(f, () => where(f.player).join() === place.arrive.join());
}
/** Snothead up and fighting. */
async function fight(f) {
  await arrive(f, SNOTHEAD);
  until(f, () => h.shown(f)?.text === "Snothead.");
  await h.continueLine(f);
  h.tick(f);
  const [priest] = own(f, SNOTHEAD.fighter);
  assert.ok(priest, "the priest rose");
  return priest;
}

test("the first grave asks nothing: a step back, the name six ticks after arriving, and the goblin form ends as the priest rises", async (t) => {
  for (const [goblin, graphic] of [[4, 2045], [2, 2043], [1, 2042]]) {
    const f = actor(t, { goblin });
    assert.equal(f.player.getPacketSender().getVarbit(FORM_VARBIT), 1);
    const graphics = [];
    const show = f.player.performGraphic.bind(f.player);
    f.player.performGraphic = (shown) => { graphics.push(shown.getId()); return show(shown); };
    const arrived = await arrive(f, SNOTHEAD); // 1914
    const called = until(f, () => h.shown(f));
    assert.equal(called - arrived, 6); // 1920
    assert.deepEqual([where(f.player), h.shown(f).who, h.shown(f).text, names(f)], [SNOTHEAD.caller, "PLAYER", "Snothead.", null]);
    assert.deepEqual(animated(f, GOBLIN_CALL), [called]);
    await h.continueLine(f);
    until(f, () => rises(f) === 1); // 1922
    const risen = f.tick;
    assert.deepEqual(own(f, SNOTHEAD.fighter).map(where), [SNOTHEAD.rises]);
    until(f, () => f.player.getPacketSender().getVarbit(FORM_VARBIT) === 0, 2); // 1923
    assert.ok(f.tick - risen <= 1, "a tick after the rise");
    assert.deepEqual([graphics, animated(f, HUMAN_AGAIN).length, sounds(f, HUMAN_AGAIN_SOUND).length], [[graphic], 1, 1]);
  }
});

test("a beaten priest gives up into its ghost a tick later, and speaks two ticks after that", async (t) => {
  const f = actor(t);
  const priest = await fight(f);
  priest.setHitpoints(0); // 1952
  const beaten = f.tick;
  priest.setHitpoints(0);
  h.tick(f); // 1953
  assert.deepEqual([own(f, SNOTHEAD.fighter).length, own(f, SNOTHEAD.ghost).map(where)], [0, [SNOTHEAD.rises]]);
  assert.deepEqual(sounds(f, GIVING_UP_SOUND), [f.tick]);
  assert.equal(own(f, SNOTHEAD.ghost)[0].getAnimation().getId(), GIVING_UP);
  assert.equal(until(f, () => h.shown(f)?.text === BEATEN) - beaten, 3); // 1955
});

test("the next grave offers the names learned so far, and the last ghost goes as the next priest rises", async (t) => {
  const f = actor(t);
  (await fight(f)).setHitpoints(0);
  until(f, () => h.shown(f)?.text === BEATEN);
  await h.converse(f, async () => {}, ["What was your predecessor's name?"]);
  assert.equal(h.stage(f), SNOTHEAD_STAGE + 2);
  const arrived = await arrive(f, SNAILFEET); // 1968
  assert.equal(until(f, () => names(f)) - arrived, 6); // 1974
  assert.deepEqual([names(f), where(f.player)], [["Snothead.", "Snailfeet."], SNAILFEET.caller]);
  assert.equal(own(f, SNOTHEAD.ghost).length, 1);
  await choose(f, "Snailfeet."); // 1976
  assert.equal(animated(f, CALL).at(-1), f.tick);
  await h.continueLine(f);
  until(f, () => own(f, SNAILFEET.fighter).length === 1, 2); // 1978
  assert.deepEqual([own(f, SNAILFEET.fighter).map(where), own(f, SNOTHEAD.ghost).length], [[SNAILFEET.rises], 0]);

  const wrong = actor(t, { stage: SNOTHEAD_STAGE + 2 });
  await arrive(wrong, SNAILFEET);
  until(wrong, () => names(wrong));
  await choose(wrong, "Snothead.");
  await h.continueLine(wrong);
  h.ticks(wrong, 3);
  assert.deepEqual([rises(wrong), own(wrong, SNAILFEET.fighter).length], [0, 0]);
});

test("one priest a grave, and none for a caller who has left or died", async (t) => {
  const f = actor(t);
  await click(f, SNOTHEAD);
  await click(f, SNOTHEAD);
  until(f, () => h.shown(f)?.text === "Snothead.");
  h.ticks(f, 3);
  assert.equal(animated(f, CALL).length, 1, "called once");
  await h.continueLine(f);
  h.ticks(f, 2);
  await click(f, SNOTHEAD);
  h.ticks(f, 12);
  assert.deepEqual([own(f, SNOTHEAD.fighter).length, rises(f)], [1, 1]);

  for (const leave of [(g) => teleport(g, LUMBRIDGE), (g) => { g.player.isDying = true; }]) {
    const early = actor(t);
    await arrive(early, SNOTHEAD);
    h.ticks(early, 3);
    leave(early);
    h.ticks(early, 8);
    assert.deepEqual([h.shown(early), animated(early, CALL)], [null, []]);
  }
});

test("a ghost left unasked by a logout is not lost: its priest can be called again", async (t) => {
  const f = actor(t);
  (await fight(f)).setHitpoints(0);
  until(f, () => own(f, SNOTHEAD.ghost).length === 1);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 2);
  assert.equal(own(f, SNOTHEAD.ghost).length, 0);
  f.player.getDialogueManager().reset();
  login(f);
  teleport(f, CRYPT);
  h.tick(f);
  await fight(f);
});

test("a caller who teleports as the priest gives up hears nothing, and the ghost waits by the grave", async (t) => {
  const f = actor(t);
  (await fight(f)).setHitpoints(0);
  teleport(f, LUMBRIDGE);
  h.ticks(f, 6);
  assert.equal(h.shown(f), null);
  const [ghost] = own(f, SNOTHEAD.ghost);
  teleport(f, CRYPT);
  h.tick(f);
  await h.talk(f, ghost);
  assert.equal(h.shown(f).text, BEATEN);
});

test("Hopespear's Will: the five names open six ticks after arriving, and its priests still die", async (t) => {
  const f = actor(t, { stage: COMPLETE_STAGE });
  const arrived = await arrive(f, SNOTHEAD); // 1702 tick 4831
  assert.equal(until(f, () => names(f)) - arrived, 6); // 4837
  assert.deepEqual(names(f), ["Snothead.", "Snailfeet.", "Mosschin.", "Redeyes.", "Strongbones."]);
  await choose(f, "Snothead.");
  await h.continueLine(f);
  until(f, () => own(f, SNOTHEAD.fighter).length === 1, 2);
  const [priest] = own(f, SNOTHEAD.fighter);
  priest.setHitpoints(0);
  assert.equal(priest.isDyingFunction(), true);
  h.ticks(f, 8);
  assert.deepEqual([own(f, SNOTHEAD.ghost).length, sounds(f, GIVING_UP_SOUND)], [0, []]);
});
