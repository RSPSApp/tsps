// "Shows other options" through the real plugins and the dialogue engine together, for the quest plugins that leave the
// option just asked out themselves, where their captures show it: the engine shows a plain "other options" menu whole
// (its own tests: npc-dialogue-other-options.test.cjs).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

// Varrock square. The talks below pick their transcripts by quest stage, not by where the NPC stands.
const AT = [3212, 3424, 0];
let core;

before(async () => {
  await h.setup([[AT[0], AT[1]]]);
  core = h.core;
});
after(() => h.teardown());

function talker(t, key, npcId, options = {}) {
  h.key = key;
  const f = h.actor(t, { at: [AT[0] + 1, AT[1], AT[2]], done: [], ...options });
  f.npc = h.spawn(f, npcId, AT);
  return f;
}
const menus = (said) => said.filter((line) => line.startsWith("MENU"));
const menu = (...options) => `MENU[Select an option]: ${options.join("|")}`;

test("Charlie the Tramp leaves out the question just asked (Shield of Arrav BA376)", async (t) => {
  const f = talker(t, "shield_of_arrav", core.NpcIdentifiers.CHARLIE_THE_TRAMP);
  const all = ["Who are you?", "Sorry, I haven't got any.", "Go get a job!", "Ok. Here you go.",
    "Is there anything down this alleyway?"];
  const said = await h.converse(f, () => h.talk(f, f.npc), ["Who are you?"]);
  assert.deepEqual(menus(said), [menu(...all), menu(...all.slice(1))]);
});

test("Straven leaves out the topic just asked, and the one asked before comes back (Shield of Arrav PH1308-1324)", async (t) => {
  // A Phoenix Gang member with the weapon store key: his member menu.
  const f = talker(t, "shield_of_arrav", core.NpcIdentifiers.STRAVEN,
    { stage: 4, items: [core.ItemIdentifiers.WEAPON_STORE_KEY], attributes: { "shield-of-arrav.gang": 1 } });
  const all = ["I've heard you've got some cool treasures in this place.", "Any suggestions for where I can go thieving?",
    "Where's the Black Arm Gang hideout?", "I'd better get going."];
  const said = await h.converse(f, () => h.talk(f, f.npc), [all[1], all[0]]);
  assert.deepEqual(menus(said), [menu(...all), menu(all[0], all[2], all[3]), menu(all[1], all[2], all[3])]);
});

test("the Costumer leaves out the question just asked and words the exit \"keep looking around\" (Death on the Isle 1106 ticks 6823-6842)", async (t) => {
  // Backstage, the crate of poison searched: its question is offered.
  const f = talker(t, "death_on_the_isle", core.NpcIdentifiers.COSTUMER,
    { stage: 36, attributes: { "quest.death_on_the_isle.backstage.poison": true } });
  const actors = "What can you tell me about the actors?";
  const crate = "What's the crate of poison for?";
  const said = await h.converse(f, () => h.talk(f, f.npc), [actors]);
  assert.deepEqual(menus(said).slice(-2),
    [menu(actors, crate, "I'm going to get looking around."), menu(crate, "I'm going to keep looking around.")]);
});

test("the Key Master leaves out the question just answered (Bear Your Soul, RSProx 3250 ticks 3492 and 3928)", async (t) => {
  const f = talker(t, "bear_your_soul", core.NpcIdentifiers.KEY_MASTER, { stage: 3 });
  const questions = ["What do you mean they changed you?", "What was the curse?",
    "Can you hear many other people around here?", "Goodbye."];
  const said = await h.converse(f, () => h.talk(f, f.npc),
    ["Uh-oh! Tell me about those voices.", questions[0], questions[1]]);
  assert.deepEqual(menus(said).slice(-3), [menu(...questions),
    ...questions.slice(0, 2).map((asked) => menu(...questions.filter((question) => question !== asked)))]);
});
