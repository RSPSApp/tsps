// The Final Dawn, stage 55: the first talk to Prince Itzla in the Sun Chamber is the crypt opening that ends "I wonder if
// this room might play a role in finding a way forward..." and goes straight to the chamber's menu, setting
// vmq4_itzla_puzzle_initial_chat (16706) as that line shows (rsprox 237/1162 ticks 9982-9987, 232/3128 ticks 3279-3286).
// From server/: node --test tests/final-dawn-sun-chamber-itzla.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SUN_ITZLA = 14282;
const INITIAL_CHAT_VARBIT = 16706;
const OPENING = [
  "Prince Itzla Arkan: Can you believe this place was down here all this time? We had no idea!",
  "PLAYER: You never knew all this was right underneath one of your holy sites?",
  "Prince Itzla Arkan: Well... sort of, I suppose. We always knew the crypt was originally built by the Old Ones, but we had no idea how far all of this stretched. It's not like anyone was ever allowed to come down here and check!",
  "Prince Itzla Arkan: Anyway, there hasn't been any sign of Metzli or Furia, but they must have come this way. I wonder if this room might play a role in finding a way forward...",
];
const MENU = "Any ideas on what to do?|Can you translate something for me?|Can you go to an altar for me?|What do you make of this essence I found?|I'll be back shortly.";

before(async () => {
  h.key = "the_final_dawn";
  await h.setup([[1325, 9445], [1310, 9438]], { definitions: true });
});
after(() => h.teardown());

/** Somebody who logs in in the Sun Chamber at stage 55, where 1162 stood when talking (1334,9449). */
function actor(t) {
  const f = h.actor(t, { stage: 55, at: [1334, 9449, 1], done: ["the_heart_of_darkness"] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 2);
  return f;
}
const itzla = (f) => [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === SUN_ITZLA && npc.getOwner?.() === f.player);
const varbitSets = (f) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === INITIAL_CHAT_VARBIT && c.args[1] === 1);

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
