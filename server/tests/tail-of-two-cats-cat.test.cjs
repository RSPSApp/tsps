// Run after `yarn build`: node --test tests/tail-of-two-cats-cat.test.cjs
// A cat carried in the pack jumps out as A Tail of Two Cats' talks begin: rsprox.com dee90af81a064f0c9aef3eb9bf6127e5
// (t16604, t16726, t17444, t17579, t17772), f9b30c6f79494ebc8a358e863230864c (t697, t872, t2778, t2798, t2928) and
// 91ccd60ef3f64047adcb3029131b470a (t501, t738), revision 243.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const { h, ITEM, NPC, REGIONS, actor, talkTo, count } = require("./tail-of-two-cats-harness.cjs");
before(() => h.setup(REGIONS));
after(() => h.teardown());

function current(f) {
  const request = { player: f.player, pet: null };
  h.PM.emitCustomEvent("pets:current", request);
  return request.pet;
}
/** What the player's cat says overhead from here on. */
function hear(t, f) {
  const said = [], { NPC: Npc } = h.core, force = Npc.prototype.forceChat;
  Npc.prototype.forceChat = function (text) { if (this.getId() === NPC.HELL_KITTEN) said.push([this === current(f), f.tick, text]); return force.call(this, text); };
  t.after(() => { Npc.prototype.forceChat = force; });
  return said;
}

function checkSpeech(f, said, delay) {
  const release = f.tick;
  const expected = [[true, release + delay, "Miaow!"]];
  assert.deepEqual(said, delay ? [] : expected);
  h.tick(f);
  assert.deepEqual(said, expected);
  h.tick(f);
  assert.deepEqual(said, expected);
}

for (const [name, stage, npc, first] of [
  ["Unferth's first talk", 0, NPC.UNFERTH, "Hello, I see you have a cat."], ["Hild's", 1, NPC.HILD, "Greetings Adventurer"],
  ["Bob found", 2, NPC.BOB, "Bob! I've found you at last!"], ["Bob's memory", 5, NPC.BOB, "Hi Bob!"], ["Unferth ill", 20, NPC.UNFERTH, "Hi Unferth"],
  ["Bob back", 50, NPC.BOB, "Hi Bob! How's it hang... going?"], ["Unferth's last", 60, NPC.UNFERTH, "Hi Unferth!"],
]) {
  test(`${name}: the cat jumps out with the first line and miaows a tick later`, async (t) => {
    const f = actor(t, stage, { cat: "carried" }), said = hear(t, f);
    await talkTo(f, npc, first);
    assert.equal(count(f, ITEM.HELL_KITTEN), 0);
    assert.equal(current(f)?.getId(), NPC.HELL_KITTEN);
    checkSpeech(f, said, 1);
  });
}

for (const [name, stage, npc, option, next] of [
  ["Gertrude", 3, NPC.GERTRUDE, "Ask about Bob's parents.", "Hello again Gertrude!"], ["Reldo", 4, NPC.RELDO, "I have a cat related question.", "I have a cat related question."],
  ["the Sphinx", 6, NPC.SPHINX, "Ask the Sphinx for help for Bob.", "Good day."],
  ["the Apothecary", 30, NPC.APOTHECARY, "Talk about A Tail of Two Cats.", "Hello Apothecary"],
]) {
  test(`${name}: the cat jumps out at the option, not before`, async (t) => {
    const f = actor(t, stage, { cat: "carried" });
    const said = hear(t, f);
    const menu = await (async () => {
      f.npc = h.spawn(f, npc, [2920, 3557, 0]);
      await h.talk(f, f.npc);
      for (let i = 0; i < 5 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
      return h.shown(f);
    })();
    assert.equal(menu.who, "menu");
    assert.equal(count(f, ITEM.HELL_KITTEN), 1);
    assert.deepEqual(said, []);
    await h.choose(f, option);
    assert.ok(h.shown(f).text.startsWith(next));
    assert.deepEqual([count(f, ITEM.HELL_KITTEN), current(f)?.getId()], [0, NPC.HELL_KITTEN]);
    checkSpeech(f, said, 0);
  });
}

test("the last chore brings the cat out to say they are finished (t2778)", (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const ALL_BUT_GROWN = 1 | (2 << 1) | (4 << 3) | (8 << 6) | (4 << 10);
  const f = actor(t, 10, { cat: "carried", attributes: { "quest.a_tail_of_two_cats.chores": ALL_BUT_GROWN, "quest.a_tail_of_two_cats.patch": now + 6000 } });
  const said = hear(t, f);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  for (let i = 0; i < 40 && h.stage(f) === 10; i++) { now += 600; h.tick(f); }
  assert.equal(h.stage(f), 20);
  assert.equal(h.shown(f)?.text, "Well done, that's all the chores finished!");
  assert.deepEqual([current(f)?.getId(), count(f, ITEM.HELL_KITTEN)], [NPC.HELL_KITTEN, 0]);
  checkSpeech(f, said, 1);
});

test("with another follower out, or no cat, the pack stays as it is", async (t) => {
  const f = actor(t, 60, { cat: "following", items: [[ITEM.HELL_KITTEN]] });
  const pet = current(f), said = hear(t, f);
  await talkTo(f, NPC.UNFERTH, "Hi Unferth!");
  assert.deepEqual(said, []);
  h.ticks(f, 2);
  assert.equal(current(f), pet);
  assert.deepEqual(said, []);
  assert.equal(count(f, ITEM.HELL_KITTEN), 1);
  const none = actor(t, 60, { cat: null });
  await talkTo(none, NPC.UNFERTH, "Hi Unferth!");
  assert.equal(current(none), null);
});

test("a topic leaves the current pet alone and silent", async (t) => {
  const f = actor(t, 6, { items: [[ITEM.HELL_KITTEN]] });
  const pet = current(f), said = hear(t, f);
  await talkTo(f, NPC.SPHINX, "Good day.", ["Ask the Sphinx for help for Bob."]);
  for (let tick = 0; tick < 3; tick++) {
    assert.equal(current(f), pet);
    assert.equal(count(f, ITEM.HELL_KITTEN), 1);
    assert.deepEqual(said, []);
    h.tick(f);
  }
});
