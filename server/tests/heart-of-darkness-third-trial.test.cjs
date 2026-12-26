// Run after `yarn build`: node --test tests/heart-of-darkness-third-trial.test.cjs
// The Tower of Ascension's third trial: the prince is asked for a plan first, and varbit 11134 (vmq3_tower_trial_3_itzla_consulted)
// says so. No capture shows the talk itself; every account recorded past it logs in with the varbit at 1 (RSProx 1053, 1161),
// and the quest guide sends the player to the four acolytes only once it is set.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "the_heart_of_darkness";
const STATE = "the-heart-of-darkness:tower", STAIRS = 54369, TRIAL_3 = 40, ITZLA = 13770, CONSULTED = 11134;
const BELIEFS = "What do we know about the Emissaries and their beliefs?", QUESTIONING = "I still have some questioning to do.";

before(() => h.setup([[1640, 3221]], { definitions: true }));
after(() => h.teardown());

const actorOf = (f, id) => { let found = null; h.core.World.getNpcs().forEach((npc) => { if (npc?.__questSceneOwner === f.player && npc.getId() === id) found = npc; }); return found; };
const lastVarbit = (f, id) => f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === id).at(-1)?.args[1];

async function inTrial(t, values = {}) {
  const f = h.actor(t, { stage: TRIAL_3, at: [1636, 3222, 0], done: [],
    attributes: { [STATE]: { letters: "DAWN", directions: [2, 2, 0, 3], phrase: ["Chua", "Chaki", "Iknil"], traitor: 0, ...values } } });
  await h.clickObject(f, STAIRS, [1635, 3221]);
  for (let i = 0; i < 20 && !actorOf(f, ITZLA); i++) h.tick(f);
  h.ticks(f, 4);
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
