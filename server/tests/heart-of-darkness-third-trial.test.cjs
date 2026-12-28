// Run after `yarn build`: node --test tests/heart-of-darkness-third-trial.test.cjs
// The Tower of Ascension's third and fourth trials. In the third, the prince is asked for a plan first, and varbit 11134 (vmq3_tower_trial_3_itzla_consulted)
// says so. No capture shows the talk itself; every account recorded past it logs in with the varbit at 1 (RSProx 1053, 1161),
// and the quest guide sends the player to the four acolytes only once it is set.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "the_heart_of_darkness";
const STATE = "the-heart-of-darkness:tower", STAIRS = 54369, TRIAL_3 = 40, ITZLA = 13770, CONSULTED = 11134;
const TRAITOR = 42, TRIAL_4 = 44, YIELDED = 46, EXIT = 54371, JANUS = 13766, OPPONENT = 13784;
const BELIEFS = "What do we know about the Emissaries and their beliefs?", QUESTIONING = "I still have some questioning to do.";

before(() => h.setup([[1640, 3221]], { definitions: true }));
after(() => h.teardown());

const actorOf = (f, id) => { let found = null; h.core.World.getNpcs().forEach((npc) => { if (npc?.__questSceneOwner === f.player && npc.getId() === id) found = npc; }); return found; };
const lastVarbit = (f, id) => f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === id).at(-1)?.args[1];

async function climb(f) {
  await h.clickObject(f, STAIRS, [1635, 3221]);
  for (let i = 0; i < 20 && !actorOf(f, ITZLA); i++) h.tick(f);
  h.ticks(f, 4);
}

async function inTrial(t, values = {}) {
  const f = h.actor(t, { stage: TRIAL_3, at: [1636, 3222, 0], done: [],
    attributes: { [STATE]: { letters: "DAWN", directions: [2, 2, 0, 3], phrase: ["Chua", "Chaki", "Iknil"], traitor: 0, ...values } } });
  await climb(f);
  // Janus asks at the top whether he is ready.
  await h.converse(f, () => {}, ["Yes."]);
  return f;
}

test("the prince is asked for a plan first, and has been consulted from then on", async (t) => {
  const f = await inTrial(t);
  assert.ok(!lastVarbit(f, CONSULTED), "not consulted yet");
  const plan = await h.converse(f, () => h.talk(f, actorOf(f, ITZLA)));
  assert.equal(plan[0], "PLAYER: So, what's our plan here?");
  assert.equal(plan.at(-1), "PLAYER: Fair enough. I guess I'd better get questioning.");
  assert.equal(plan.length, 9);
  assert.equal(lastVarbit(f, CONSULTED), 1);
  const again = await h.converse(f, () => h.talk(f, actorOf(f, ITZLA)), [QUESTIONING]);
  assert.match(again[0], /^Prince Itzla Arkan: How's it going, /);
  assert.ok(again[1].endsWith(`: ${BELIEFS}|${QUESTIONING}`), again[1]);
});

test("a plan broken off is asked for again", async (t) => {
  const f = await inTrial(t);
  await h.talk(f, actorOf(f, ITZLA));
  await h.continueLine(f);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 2);
  assert.ok(!lastVarbit(f, CONSULTED));
  const plan = await h.converse(f, () => h.talk(f, actorOf(f, ITZLA)));
  assert.equal(plan[0], "PLAYER: So, what's our plan here?");
});

test("once consulted, coming back up the stairs goes on with the questioning", async (t) => {
  const f = await inTrial(t, { consulted: 1 });
  assert.equal(lastVarbit(f, CONSULTED), 1);
  const again = await h.converse(f, () => h.talk(f, actorOf(f, ITZLA)), [QUESTIONING]);
  assert.match(again[0], /^Prince Itzla Arkan: How's it going, /);
});

// After the traitor is found, leaving the duel keeps the journal on "I must defeat Itzla".
// Exercise both Janus's automatic prompt and talking to him after closing it.
for (const reopen of [false, true]) {
  test("Itzla fights again after leaving the fourth trial and " + (reopen ? "asking Janus again" : "accepting upstairs"), async (t) => {
    const f = h.actor(t, { stage: TRAITOR, at: [1636, 3222, 0], done: [] });
    await climb(f);
    await h.converse(f, () => {}, ["Yes."]);
    const first = actorOf(f, OPPONENT);
    assert.ok(first, "the first duel starts");
    assert.equal(h.stage(f), TRIAL_4);
    await h.clickObject(f, EXIT, [1635, 3221]);
    assert.equal(f.player.getLocation().getZ(), 0);
    assert.equal(h.stage(f), TRIAL_4);

    // The harness records only its RECORDED sender methods in f.calls, and the camera packets are not
    // among them, so spy on the sender directly, as heart-of-darkness-cutscenes.test.cjs does.
    const sender = f.player.getPacketSender();
    const cameras = [];
    for (const [name, label] of [["sendCameraMoveTo", "from"], ["sendCameraLookAt", "at"]]) {
      const real = sender[name];
      sender[name] = function (...args) { cameras.push([label, args[0], args[1], args[2]]); return real.apply(this, args); };
    }
    await climb(f);
    assert.ok(cameras.some((entry) => entry[0] === "from" && entry[1] === 1640 && entry[2] === 3215 && entry[3] === 500), "the restart climb sets the fourth-trial camera up again");
    assert.ok(cameras.some((entry) => entry[0] === "at" && entry[1] === 1640 && entry[2] === 3224 && entry[3] === 20), "the restart climb aims the camera at Janus's lines");
    let janusCount = 0;
    h.core.World.getNpcs().forEach((npc) => { if (npc?.__questSceneOwner === f.player && npc.getId() === JANUS) janusCount++; });
    assert.equal(janusCount, 1, "the restart stages Janus once, not twice");
    assert.ok(!actorOf(f, OPPONENT), "no opponent before accepting");
    if (reopen) {
      await h.converse(f, () => {});
      assert.equal(h.shown(f)?.who, "menu");
      await f.connection.dispatch([{ type: "interface_close" }]);
      h.ticks(f, 2);
      assert.equal(h.shown(f), null);
      await h.converse(f, () => h.talk(f, actorOf(f, JANUS)), ["Yes."]);
    } else {
      await h.converse(f, () => {}, ["Yes."]);
    }
    // A staged fourth trial starts the duel behind its recorded two-tick fade (RSProx 1140 6779-6781).
    for (let i = 0; i < 4 && !(actorOf(f, OPPONENT) && actorOf(f, OPPONENT) !== first); i++) h.tick(f);
    const prince = actorOf(f, OPPONENT);
    assert.ok(prince && prince !== first, "a new opponent appears");
    assert.ok(prince.getCombat().getTarget() === f.player, "the prince targets the returning player");
    for (let i = 0; i < 12 && !prince.__hodAttacks; i++) {
      h.tick(f);
      prince.process();
    }
    assert.ok(prince.__hodAttacks, "the prince reaches the player and attacks");
    assert.equal(h.stage(f), TRIAL_4);
    prince.setHitpoints(0);
    assert.equal(h.stage(f), YIELDED, "defeating him completes the trial");
  });
}
