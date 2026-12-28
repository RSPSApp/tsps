// Run after `yarn build`: node --test tests/land-of-the-goblins-crypt-graves.test.cjs
// The high priests' graves in Land of the Goblins: rsprox 1694 ticks 1913-2208; the step back is the same in Hopespear's
// Will, 1702 ticks 4831-4837. Both revision 226. Every plugin is loaded, on the real cache and map, and each click is
// the client's own packet, acted on in the player's turn of World.process(): the harness's own tick runs walk-to clicks
// before movement, which handles a click on arrival a tick later than the server does.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SNOTHEAD_STAGE = 38, COMPLETE_STAGE = 56;
const FORM_BIT = 1 << 6, UNLOCKED_BIT = 1 << 12, FORM_VARBIT = 13612;
// Object, its tile, where the player arrives, where they step back to, the priest's tile.
const SNOTHEAD = { grave: 43122, tile: [3738, 4385], arrive: [3739, 4385], caller: [3740, 4385], rises: [3739, 4385], fighter: 11269, ghost: 11274 };
const SNAILFEET = { grave: 43123, tile: [3746, 4385], arrive: [3745, 4385], caller: [3744, 4385], rises: [3745, 4385], fighter: 11270 };
const MOSSCHIN = { grave: 43124, tile: [3738, 4389], arrive: [3739, 4389], fighter: 11271, ghost: 11298 };
const CRYPT = [3742, 4382, 0], LUMBRIDGE = [3222, 3218, 0];
const CALL = 9289, GOBLIN_CALL = 9290, HUMAN_AGAIN = 9285, GIVING_UP = 9312, GIVING_UP_SOUND = 5328, HUMAN_AGAIN_SOUND = 5323;
const RISES = "An undead goblin high priest rises from the grave...", BEATEN = "You beat me. What you want?";
let core;

before(async () => {
  h.key = "land_of_the_goblins";
  await h.setup([[3742, 4385], [3744, 4320], [3222, 3218]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

/** One tick of the server for every player in it; `f` and the others given count it. */
function worldTick(...all) {
  for (const f of all) f.tick++;
  core.World.process();
  for (const f of all) {
    const line = h.shown(f);
    if (line && f.said.at(-1)?.text !== line.text) f.said.push({ tick: f.tick, ...line });
  }
}
h.tick = (f) => worldTick(f);

function actor(t, { stage = SNOTHEAD_STAGE, goblin = 0, done = [] } = {}) {
  const f = h.actor(t, { stage, at: CRYPT, done, attributes: {
    "land-of-the-goblins:migration": 3, "land-of-the-goblins:goblin-type": goblin || 1,
    "quest.land_of_the_goblins.bits": UNLOCKED_BIT | (goblin ? FORM_BIT : 0),
  } });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS]) {
    f.player.getSkillManager().setMaxLevels(skill, 99);
    f.player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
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
    const human = f.tick;
    until(f, () => f.player.heldPose === null, 5);
    assert.equal(f.tick - human, 3, "1923 to 1926");
  }
});

test("a beaten priest gives up into its ghost a tick later, and speaks two ticks after that", async (t) => {
  const f = actor(t);
  const priest = await fight(f);
  const played = [];
  const animate = core.NPC.prototype.performAnimation;
  t.mock.method(core.NPC.prototype, "performAnimation", function (animation) {
    if (this.getId() === SNOTHEAD.ghost) played.push([f.tick, animation.getId()]);
    return animate.call(this, animation);
  });
  priest.setHitpoints(0); // 1952
  const beaten = f.tick;
  priest.setHitpoints(0);
  h.tick(f); // 1953
  assert.deepEqual([own(f, SNOTHEAD.fighter).length, own(f, SNOTHEAD.ghost).map(where)], [0, [SNOTHEAD.rises]]);
  assert.deepEqual(sounds(f, GIVING_UP_SOUND), [f.tick]);
  assert.deepEqual(played, [[f.tick, GIVING_UP]]);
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

test("the step back shows two ticks after arriving and the turn to the grave four; both a tick sooner for a player already there", async (t) => {
  for (const stage of [SNOTHEAD_STAGE, COMPLETE_STAGE]) {
    /** The tick of the step back, of the second turn to the grave and of the name or menu, counted from the player's arrival or click. */
    const timed = async (standing) => {
      const f = actor(t, { stage });
      let from;
      if (standing) {
        teleport(f, [...SNOTHEAD.arrive, 0]);
        h.ticks(f, 3);
        await click(f, SNOTHEAD);
        from = f.tick + 1; // the click is handled in the next tick
      } else from = await arrive(f, SNOTHEAD);
      const turns = [];
      const face = f.player.setPositionToFace.bind(f.player);
      f.player.setPositionToFace = (tile, ...rest) => {
        if (tile) turns.push(f.tick);
        return face(tile, ...rest);
      };
      const stepped = until(f, () => where(f.player).join() === SNOTHEAD.caller.join());
      const called = until(f, () => names(f) ?? h.shown(f));
      return [stepped - from, turns.at(-1) - from, called - from];
    };
    assert.deepEqual(await timed(false), [2, 4, 6], "1702 ticks 4831-4837");
    assert.deepEqual(await timed(true), [1, 3, 5], "no arrive delay");
  }
});

/** Mosschin called, fought with real clicks and beaten by 50 players at once, each attacking 1 to 8 ticks after he rises. */
async function fiftyFights(t) {
  const fights = [];
  for (let i = 0; i < 50; i++) {
    const f = Object.assign(actor(t, { stage: SNOTHEAD_STAGE + 4 }), { waits: 1 + (i % 8), hurt: [], beaten: 0 });
    const lose = f.player.decrementHealth.bind(f.player);
    f.player.decrementHealth = (hit) => {
      const applied = lose(hit);
      if (applied.getHealthLost() > 0) f.hurt.push(f.tick);
      return applied;
    };
    fights.push(f);
    await click(f, MOSSCHIN);
  }
  const tickUntil = (check, limit) => {
    for (let i = 0; i < limit && !fights.every(check); i++) worldTick(...fights);
    assert.equal(fights.filter((f) => !check(f)).length, 0, `not within ${limit} ticks`);
  };
  const sendAll = async (packet) => { for (const f of fights) await f.connection.dispatch([packet(f)]); };
  tickUntil((f) => names(f), 30);
  await sendAll(() => ({ type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: 3 }));
  tickUntil((f) => h.shown(f)?.text === "Mosschin.", 3);
  await sendAll((f) => ({ type: "dialogue_continue", widgetId: f.player.getPacketSender().getChatboxGroupId() << 16, childIndex: -1 }));
  tickUntil((f) => (f.priest = own(f, MOSSCHIN.fighter)[0]), 4);
  for (let tick = 1; tick <= 300 && fights.some((f) => !f.beaten); tick++) {
    for (const f of fights) {
      if (tick === f.waits) await f.connection.dispatch([{ type: "npc_option", index: f.priest.getIndex(), clickType: 2 }]);
      if (!f.beaten) f.player.setHitpoints(99);
    }
    worldTick(...fights);
    for (const f of fights) if (!f.beaten && f.priest.isUntargetable()) f.beaten = f.tick;
  }
  assert.equal(fights.filter((f) => !f.beaten).length, 0, "every priest was beaten");
  for (let i = 0; i < 4; i++) worldTick(...fights);
  return fights;
}

test("a beaten priest hurts nobody: none of his hits lands on or after the tick he is beaten, in 200 real fights", async () => {
  let hurtBefore = 0, hurtAfter = 0;
  for (let round = 0; round < 4; round++) {
    const cleanups = [];
    try {
      for (const f of await fiftyFights({ after: (run) => cleanups.push(run) })) {
        if (f.hurt.some((tick) => tick < f.beaten)) hurtBefore++;
        if (f.hurt.some((tick) => tick >= f.beaten)) hurtAfter++;
        assert.deepEqual([own(f, MOSSCHIN.fighter).length, own(f, MOSSCHIN.ghost).length], [0, 1], "he still gives up into his ghost");
        assert.equal(f.said.at(-1).tick - f.beaten, 3, "which speaks three ticks after the last hit");
      }
    } finally {
      for (const run of cleanups) run();
    }
  }
  assert.ok(hurtBefore > 50, `the priests do fight back (${hurtBefore})`);
  assert.equal(hurtAfter, 0, "fights in which a beaten priest hurt the player");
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
