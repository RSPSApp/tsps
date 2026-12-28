// The Final Dawn, stage 55: the first talk to Prince Itzla in the Sun Chamber is the crypt opening that ends "I wonder if
// this room might play a role in finding a way forward..." and goes straight to the chamber's menu, setting
// vmq4_itzla_puzzle_initial_chat (16706) as that line shows (rsprox 237/1162 ticks 9982-9987, 232/3128 ticks 3279-3286).
// A save with an altar already imbued has had that talk: it gets the progress line (1162 t10020, 3128 t3324). The Moon
// Chamber Itzla (14281) has his own talk (1162 t10088), so going there first does not use up the opening.
// From server/: node --test tests/final-dawn-sun-chamber-itzla.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SUN_ITZLA = 14282;
const MOON_ITZLA = 14281;
const SUN_ATTRIBUTE = "quest.the_final_dawn.sun";
const INITIAL_CHAT_VARBIT = 16706;
const MOON_INITIAL_CHAT_VARBIT = 16713;
const OPENING = [
  "Prince Itzla Arkan: Can you believe this place was down here all this time? We had no idea!",
  "PLAYER: You never knew all this was right underneath one of your holy sites?",
  "Prince Itzla Arkan: Well... sort of, I suppose. We always knew the crypt was originally built by the Old Ones, but we had no idea how far all of this stretched. It's not like anyone was ever allowed to come down here and check!",
  "Prince Itzla Arkan: Anyway, there hasn't been any sign of Metzli or Furia, but they must have come this way. I wonder if this room might play a role in finding a way forward...",
];
const MENU = "Any ideas on what to do?|Can you translate something for me?|Can you go to an altar for me?|What do you make of this essence I found?|I'll be back shortly.";
// The Wiki's first Moon Chamber talk; 1162 tick 10088 has its first line, with chatcon1 (575).
const MOON_FIRST = [
  "Prince Itzla Arkan: Ah, the teleporter seems to have separated us.",
  "PLAYER: What now?",
  "Prince Itzla Arkan: Well, I might still be able to be of use from here. These look like pressure plates. I might be able to use them to help you in some way.",
  "PLAYER: Any idea what that 'some way' might be?",
];

before(async () => {
  h.key = "the_final_dawn";
  await h.setup([[1325, 9445], [1310, 9438]], { definitions: true });
});
after(() => h.teardown());

/** Somebody who logs in at stage 55: by default in the Sun Chamber, where 1162 stood when talking (1334,9449). */
function actor(t, { at = [1334, 9449, 1], attributes = {} } = {}) {
  const f = h.actor(t, { stage: 55, at, attributes, done: ["the_heart_of_darkness"] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 2);
  return f;
}
const owned = (f, id) => [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === id && npc.getOwner?.() === f.player);
const itzla = (f) => owned(f, SUN_ITZLA);
const varbitSets = (f, id = INITIAL_CHAT_VARBIT) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id && c.args[1] === 1);

test("the first talk is live's opening, then the chamber's menu; the next one is the Wiki's chamber talk", async (t) => {
  const f = actor(t);
  assert.ok(itzla(f), "the Sun Chamber Itzla stands there at stage 55");
  assert.equal(varbitSets(f).length, 0, "not set before the talk");
  const first = await h.converse(f, () => h.talk(f, itzla(f)), ["I'll be back shortly."]);
  assert.deepEqual(first.slice(0, 4), OPENING, JSON.stringify(first));
  assert.ok(first[4]?.startsWith("MENU[") && first[4].endsWith(`]: ${MENU}`), `the menu follows at once: ${JSON.stringify(first)}`);
  assert.ok(!first.some((line) => line.includes("This room is fascinating")), JSON.stringify(first));
  const lastLine = f.said.find((s) => s.text === OPENING[3].slice("Prince Itzla Arkan: ".length));
  assert.equal(varbitSets(f)[0]?.tick, lastLine.tick, "16706 is set as the last line shows (1162 t9986, 3128 t3285)");

  h.ticks(f, 3);
  const again = await h.converse(f, () => h.talk(f, itzla(f)));
  assert.equal(again[0], "Prince Itzla Arkan: This room is fascinating...", JSON.stringify(again));
  assert.ok(!again.includes(OPENING[0]), "the opening is had once");
});

test("a first talk left before its last line plays the opening again", async (t) => {
  const f = actor(t);
  await h.talk(f, itzla(f));
  assert.equal(h.shown(f)?.text, OPENING[0].slice("Prince Itzla Arkan: ".length));
  await h.continueLine(f);
  f.player.getDialogueManager().reset();
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  assert.equal(varbitSets(f).length, 0, "16706 waits for the last line");
  const again = await h.converse(f, () => h.talk(f, itzla(f)));
  assert.deepEqual(again.slice(0, 4), OPENING, JSON.stringify(again));
});

for (const imbued of [1, 3]) {
  test(`a save with ${imbued} altar(s) imbued gets the progress line and the menu, not the opening`, async (t) => {
    const f = actor(t, { attributes: { [SUN_ATTRIBUTE]: imbued } });
    assert.ok(varbitSets(f).length > 0, "16706 is 1 at login: the imbue needed the talk's menu");
    const lines = await h.converse(f, () => h.talk(f, itzla(f)), ["I'll be back shortly."]);
    assert.ok(lines[0]?.startsWith("Prince Itzla Arkan: I think we're making progress, "), JSON.stringify(lines));
    assert.ok(lines[1]?.startsWith("MENU[") && lines[1].endsWith(`]: ${MENU}`), JSON.stringify(lines));
    assert.ok(!lines.includes(OPENING[0]), `no opening: ${JSON.stringify(lines)}`);
  });
}

test("the Moon Chamber Itzla has his own talk, so a player who goes there first hears the opening once, in the Sun Chamber", async (t) => {
  // Next to him: the test is about which talk plays, not how far away he can be talked to.
  const f = actor(t, { at: [1298, 9447, 1] });
  const moonItzla = owned(f, MOON_ITZLA);
  assert.ok(moonItzla, "the Moon Chamber Itzla stands there at stage 55");
  let head;
  const moon = await h.converse(f, async () => {
    await h.talk(f, moonItzla);
    head = f.player.getDialogueManager().getCurrent()?.expression;
  });
  assert.deepEqual(moon.slice(0, 4), MOON_FIRST, JSON.stringify(moon));
  assert.equal(head, 575, "chatcon1 on his first line (1162 t10088)");
  assert.equal(varbitSets(f, MOON_INITIAL_CHAT_VARBIT).length, 1, "16713 is set once the first-time lines are had");

  h.ticks(f, 3);
  const moonAgain = await h.converse(f, () => h.talk(f, moonItzla));
  assert.equal(moonAgain[0], "PLAYER: Any idea what we should be doing here?", JSON.stringify(moonAgain));

  f.player.setLocation(new h.core.Location(1334, 9449, 1));
  h.ticks(f, 3);
  const sun = await h.converse(f, () => h.talk(f, itzla(f)), ["I'll be back shortly."]);
  assert.deepEqual(sun.slice(0, 4), OPENING, JSON.stringify(sun));
  const heard = [...moon, ...moonAgain, ...sun].filter((line) => line === OPENING[0]).length;
  assert.equal(heard, 1, "the opening is heard once");
});
