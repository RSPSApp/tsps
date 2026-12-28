// Run after `yarn build`: node --test tests/my-arms-cutscene-cast.test.cjs
// My Arm's Big Adventure: the cast of its two cutscenes. Rev 243 rsprox.com eb4e408053f84799a9a0ba42c756d1dd: the roof's
// Drunken Dwarf (4305, from 2830,3690 to 2830,3694), his "Aaaargh" from an invisible voice (716 at 2837,3693) and the
// Unnamed troll child (759, from 2847,3694 to 2841,3690), ticks 14270-14320; the village's Qutiedoll (2660), Broodoo
// victim (6411) and Jagbakoba (756) beside My Arm (741), ticks 13200-13420.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "my_arms_big_adventure";
const DONE = ["eadgars_ruse", "troll_stronghold", "jungle_potion"];
const DIBBER = 5343, PATCH = "my-arms-big-adventure:fake-patch";
const CAST = [4305, 716, 759, 741, 2660, 6411, 756];

before(() => h.setup([[2830, 3695], [2815, 3083]], { definitions: true }));
after(() => h.teardown());

const owned = (f, id) => h.core.NPC.ownedBy(f.player).filter((npc) => npc.getId() === id && npc.isRegistered());
const tileOf = (npc) => [npc.getLocation().getX(), npc.getLocation().getY()];

/** Every overhead said by an NPC, as [id, text]. */
function overheads(t) {
  const said = [];
  const proto = h.core.NPC.prototype;
  const original = proto.forceChat;
  t.mock.method(proto, "forceChat", function forceChat(text) {
    said.push([this.getId(), text]);
    return original.call(this, text);
  });
  return said;
}

/** The client's view: this player's own NPCs are local to them (the harness runs no NPC update). */
function inView(f) {
  f.player.getLocalNpcs = () => h.core.NPC.ownedBy(f.player).filter((npc) => npc.isRegistered());
}

/** Plays the conversation through, ticking while only overheads run, until `done` or it closes for good. */
async function playThrough(f, done) {
  for (let i = 0, idle = 0; i < 400 && idle < 12 && !done(); i++) {
    if (h.shown(f)) { idle = 0; await h.continueLine(f); continue; }
    // Overheads and timed waits hold the conversation without a box: only a closed one counts as idle.
    idle = f.player.getDialogueManager().getCurrent() ? 0 : idle + 1;
    h.tick(f);
    for (const npc of h.core.NPC.ownedBy(f.player)) npc.getMovementQueue().process(); // the NPCs' own turn, which the harness does not run
  }
}

test("the roof: the Drunken Dwarf walks up, is knocked away, and the troll child comes for him", async (t) => {
  const said = overheads(t);
  const f = h.actor(t, { stage: 240, at: [2829, 3694, 0], items: [DIBBER], done: DONE,
    attributes: { "my-arms-big-adventure:rake-joke": true, "my-arms-big-adventure:tubers-given": true, [PATCH]: 8 } });
  inView(f);
  h.tick(f);
  const arm = h.core.NPC.ownedBy(f.player).find((npc) => npc.getId() === 8411);
  assert.ok(arm, "My Arm on the roof");
  await h.dispatch(f, { type: "inventory_use_on", slot: 0, itemId: DIBBER, target: { kind: "npc", id: arm.getIndex() } });
  const handedIn = f.tick;
  for (let i = 0; i < 20 && !owned(f, 4305).length; i++) h.tick(f);
  const [dwarf] = owned(f, 4305);
  assert.ok(dwarf, "the dwarf appears");
  assert.ok(f.tick - handedIn >= 12, "once My Arm hands the dibber back, as recorded");
  assert.deepEqual(tileOf(dwarf), [2830, 3690]);
  let child = null;
  await playThrough(f, () => {
    child ??= owned(f, 759)[0] ?? null;
    return said.some(([, text]) => text === "Ooh. Food for me?");
  });
  assert.deepEqual(said.filter(([id]) => [4305, 716, 759].includes(id)),
    [[4305, "'Ello, matey!"], [716, "Aaaargh - matey!"], [759, "Ooh. Food for me?"]]);
  assert.equal(dwarf.isRegistered(), false, "knocked away");
  assert.deepEqual(tileOf(child), [2841, 3690]);
  assert.equal(f.player.getAttribute(PATCH), 9);
  h.ticks(f, 3);
  assert.equal(f.player.getAttribute(PATCH), 13, "the crop shoots up three ticks into the child's line (243/974863 tick 14309)");
  await playThrough(f, () => false);
  h.ticks(f, 3);
  assert.deepEqual(CAST.flatMap((id) => owned(f, id)), [], "the cast is gone with the conversation");
});

// Review of #10619: a player who teleports off the roof while My Arm plants gets no scene where they land; the next talk
// with My Arm plays it (the test below).
test("teleporting away during the planting leaves the roof scene for the next talk", async (t) => {
  const f = h.actor(t, { stage: 240, at: [2829, 3694, 0], items: [DIBBER], done: DONE,
    attributes: { "my-arms-big-adventure:rake-joke": true, "my-arms-big-adventure:tubers-given": true, [PATCH]: 8 } });
  inView(f);
  h.tick(f);
  const arm = h.core.NPC.ownedBy(f.player).find((npc) => npc.getId() === 8411);
  assert.ok(arm, "My Arm on the roof");
  await h.dispatch(f, { type: "inventory_use_on", slot: 0, itemId: DIBBER, target: { kind: "npc", id: arm.getIndex() } });
  h.tick(f);
  f.player.moveTo(new h.core.Location(3222, 3218, 0)); // Lumbridge
  h.ticks(f, 20);
  assert.ok(!f.player.getDialogueManager().getCurrent(), "no talk opens away from the roof");
  assert.ok(!h.shown(f));
  assert.deepEqual(owned(f, 4305), [], "and no dwarf is spawned for an owner who is not there");
  assert.equal(f.player.getAttribute(PATCH), 9, "the tubers are planted, so the next talk plays the scene");
});

// A player who left while My Arm was planting has the whole scene, cast included, when they next talk to him; once past
// it (stage 250) My Arm starts again at "You're worried about that?", after both of the variant's cutscenes.
test("the roof scene missed during the planting plays with its cast on the next talk", async (t) => {
  const said = overheads(t);
  const f = h.actor(t, { stage: 240, at: [2829, 3694, 0], done: DONE,
    attributes: { "my-arms-big-adventure:rake-joke": true, "my-arms-big-adventure:tubers-given": true, [PATCH]: 9 } });
  inView(f);
  h.tick(f);
  const arm = h.core.NPC.ownedBy(f.player).find((npc) => npc.getId() === 8411);
  assert.ok(arm, "My Arm on the roof");
  await h.talk(f, arm);
  await playThrough(f, () => said.some(([, text]) => text === "Ooh. Food for me?"));
  assert.deepEqual(said.filter(([id]) => [4305, 716, 759].includes(id)),
    [[4305, "'Ello, matey!"], [716, "Aaaargh - matey!"], [759, "Ooh. Food for me?"]]);
});

test("Tai Bwo Wannai: Qutiedoll, the broodoo victim and Jagbakoba meet My Arm, then leave with the scene", async (t) => {
  const said = overheads(t);
  const f = h.actor(t, { stage: 180, at: [2814, 3082, 0], done: DONE });
  inView(f);
  h.ticks(f, 3);
  h.PM.emitCustomEvent("tai-bwo-wannai-cleanup:add-favour", { player: f.player, percentage: 100 });
  const murcaily = [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === 6430 && npc.isRegistered() && npc.getOwner?.() === f.player);
  assert.ok(murcaily, "the quest's Murcaily");
  await h.talk(f, murcaily);
  await h.continueLine(f);
  await h.choose(f, "A troll called My Arm wants a favour...");
  const seen = new Set();
  await playThrough(f, () => {
    for (const id of CAST) if (owned(f, id).length) seen.add(id);
    return f.said.some((line) => line.text === "What the heck was all THAT about?"); // the first line after the cutscene
  });
  assert.equal(h.stage(f), 210, "the tubers are handed over");
  assert.deepEqual([741, 2660, 6411, 756].filter((id) => seen.has(id)), [741, 2660, 6411, 756]);
  const by = (id) => said.filter(([who]) => who === id).map(([, text]) => text);
  assert.deepEqual(by(2660), ["Agh - a troll!", "Eek!"]);
  assert.deepEqual(by(756), ["Prepare to die!"], "the transcript's Jagdakobo is said over Jagbakoba");
  assert.ok(by(741).includes("My Arm bored..."));
  assert.deepEqual(CAST.flatMap((id) => owned(f, id)), [], "the cast leaves when the cutscene ends");
});
