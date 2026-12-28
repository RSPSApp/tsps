// Run after `yarn build`: node --test tests/client-of-kourend-resumed-talks.test.cjs
//
// Veos's two talks about his client, cut short and picked up again, as the public rsprox.com recording
// 68af9cfd89fc42c7ba5ec91a8eedd215 (revision 241, normal world) plays them: ticks 4997-5011 and 5391-5423.
// The chat is closed as there, by opening the quest's journal. Real packets, plugins, transcripts, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const VEOS_PROGRESS = 5619;
const VEOS = [1825, 3691, 0];
const BY_VEOS = [1824, 3691, 0];
const JOURNAL_GROUP = 119;
const QUEST_ROW = 142; // the row the recording clicks (tick 4999)
const SHOCK = [560, 3170]; // the possession's graphic and animation on Veos
const CLIENT = "Let's talk about your client...";
const GREETING = /^Hello again, .*! What can I do for you\?$/;
const AGREED = "Well, I don't necessarily believe I have much of a choice!";
const TASK = [
  "What should I do now?",
  "I'm certainly glad you're able to assist once again.",
  "My client will be most pleased.",
  "My client requires... another simple task. They assure me that it will be the last. Take this orb. You must activate it beside the Dark Altar, north of Arceuus.",
];
const POSSESSED = [
  "Veos, this isn't funny anymore... Are you alright? I did all that your client asked of me...",
  "Indeed you have.",
  "Uhm... Veos?",
  "You have done well. For that, you have my thanks.",
  "Who are you? What have you done with Veos?",
  "You need not fear for him. I will ensure no harm comes his way.",
  "As for who I am... Well, that is of no importance.",
  "I have a right to know!",
  "Knowledge can be a curse. Sometimes, it is better to remain unaware.",
];
let I;

before(async () => {
  h.key = "client_of_kourend";
  await h.setup([[1825, 3691]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const plain = (text) => String(text).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const progress = (f) => f.player.getPacketSender().getVarbit(VEOS_PROGRESS);
const orbs = (f) => f.player.getInventory().getAmount(I.MYSTERIOUS_ORB);

function meet(t, options) {
  const f = h.actor(t, { at: BY_VEOS, done: ["x_marks_the_spot"], ...options });
  f.shocks = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendNpcAnimationSpecific", "sendNpcSpotAnimationSpecific"]) {
    const original = sender[name].bind(sender);
    sender[name] = (npc, effect, ...rest) => {
      if (SHOCK.includes(effect.getId())) f.shocks.push(effect.getId());
      return original(npc, effect, ...rest);
    };
  }
  f.veos = h.spawn(f, h.core.NpcIdentifiers.VEOS_7, VEOS);
  h.ticks(f, 2);
  return f;
}

/** Talks to Veos, picking from the menus, until a line starting with `until` shows (or the chat closes). The lines shown. */
async function talk(f, picks, until) {
  const seen = [];
  const left = [...picks];
  await h.talk(f, f.veos);
  for (let i = 0; i < 90; i++) {
    const line = h.shown(f);
    if (!line) break;
    if (line.who === "menu") {
      const next = left.findIndex((pick) => line.text.split("|").includes(pick));
      if (next < 0) break;
      await h.choose(f, left.splice(next, 1)[0]);
      continue;
    }
    seen.push(plain(line.text));
    if (until && seen.at(-1).startsWith(until)) break;
    await h.continueLine(f);
  }
  return seen;
}

/** Opens the quest's journal from the list, which closes the chat; its lines. */
async function journal(f) {
  const from = f.calls.length;
  await f.connection.dispatch([{ type: "widget_action", widgetId: (399 << 16) | 7, option: "", opId: 2, slot: QUEST_ROW, itemId: -1, groupId: 399, childId: 7 }]);
  h.tick(f);
  assert.equal(h.shown(f), null, "the chat is closed");
  const lines = f.calls.slice(from).filter((c) => c.name === "sendString" && c.args[1] >>> 16 === JOURNAL_GROUP && (c.args[1] & 0xffff) >= 11);
  // The shared journal puts its default colour before a line that starts with another one: no visible difference.
  return lines.map((c) => c.args[0].replace(/^<col=000080>(?=<col=)/, "")).filter(Boolean);
}

/** The same player after a save, a logout and a login. */
function relog(t, f) {
  const save = PlayerSave.fromPlayer(f.player);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  const g = meet(t, {});
  save.applyToPlayer(g.player);
  h.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername(), isNewAccount: false });
  return g;
}

const gathered = { stage: 2 };
const withItems = () => ({ ...gathered, items: [I.ENCHANTED_SCROLL, I.ENCHANTED_QUILL] });

test("the agreed task, cut short, goes on at \"What should I do now?\"", async (t) => {
  const f = meet(t, withItems());
  await talk(f, [CLIENT], AGREED);
  assert.equal(progress(f), 3);
  assert.equal((await journal(f)).at(-1), "<col=000080>had another task for me. I should ask him what it is.");

  const seen = await talk(f, [CLIENT], "Can I ask why I would do that?");
  assert.match(seen[0], GREETING);
  assert.deepEqual(seen.slice(1), [CLIENT, ...TASK, "Can I ask why I would do that?"]);
  assert.equal(orbs(f), 1);
  assert.equal(progress(f), 4);
  assert.equal(h.stage(f), 3);
});

test("Veos taken over, cut short: 6 stays, the journal tells of it, and the talk goes on without a second shock", async (t) => {
  const f = meet(t, { stage: 4 });
  await talk(f, [CLIENT], "ARGH!");
  assert.equal(progress(f), 6);
  const lines = await journal(f);
  // Tick 5394, after the struck start, gathering and orb.
  assert.equal(lines.length, 19);
  assert.deepEqual(lines.slice(-6), [
    "<str>I activated the Mysterious Orb near the Dark Altar and it",
    "<str>exploded with power.",
    "<col=000080>I returned to <col=800000>Veos<col=000080> to let him know what had happened but he",
    "<col=000080>had no memory of the previous events. Suddenly, his eyes",
    "<col=000080>glowed red and his body was taken over by his <col=800000>Mysterious",
    "<col=800000>Client<col=000080>. I should talk to him to find out what's going on.",
  ]);
  assert.deepEqual(f.shocks, []);

  const seen = await talk(f, [CLIENT]);
  assert.match(seen[0], GREETING);
  assert.deepEqual(seen.slice(1, -1), [CLIENT, ...POSSESSED]);
  assert.match(seen.at(-1), /^Now, time to release this mind back to consciousness\.\.\./);
  assert.deepEqual(f.shocks, [], "no shock on the talk picked up");
  assert.equal(h.stage(f), 5);
  assert.equal(progress(f), 7);
});

test("a talk that is not cut short plays whole, with the shock once", async (t) => {
  const f = meet(t, { stage: 4 });
  const seen = await talk(f, [CLIENT]);
  assert.ok(seen.some((line) => line.startsWith("Veos, enough is enough!")));
  assert.ok(seen.includes("ARGH!"));
  assert.deepEqual(seen.slice(-1 - POSSESSED.length, -1), POSSESSED);
  assert.deepEqual(f.shocks.toSorted(), SHOCK.toSorted());
  assert.equal(h.stage(f), 5);
});

test("cut short before the agreement or the possession, the talk starts over", async (t) => {
  const f = meet(t, withItems());
  await talk(f, [CLIENT], "The Dark Altar...");
  await journal(f);
  assert.equal(progress(f), 2);
  const again = await talk(f, [CLIENT], AGREED);
  assert.ok(again.includes("I have gathered information from all of the cities."));

  const g = meet(t, { stage: 4 });
  await talk(g, [CLIENT], "You know darn well");
  await journal(g);
  assert.equal(progress(g), 5);
  const whole = await talk(g, [CLIENT], "ARGH!");
  assert.ok(whole.some((line) => line.startsWith("Veos, enough is enough!")));
});

// Inferred: the recording has neither a logout nor a talk cut later than the line that sets the value.
test("both stay after a logout, and a possession cut later goes on from the same line", async (t) => {
  const f = meet(t, withItems());
  await talk(f, [CLIENT], AGREED);
  const task = relog(t, f);
  assert.equal(progress(task), 3);
  assert.deepEqual((await talk(task, [CLIENT], "My client requires")).slice(1), [CLIENT, ...TASK]);
  assert.equal(orbs(task), 1);

  const g = meet(t, { stage: 4 });
  await talk(g, [CLIENT], "Uhm... Veos?");
  const possessed = relog(t, g);
  assert.equal(progress(possessed), 6);
  assert.deepEqual((await talk(possessed, [CLIENT])).slice(1, -1), [CLIENT, ...POSSESSED]);
  assert.equal(h.stage(possessed), 5);
});

test("a full backpack is refused the orb and Veos offers it again", async (t) => {
  const f = meet(t, { ...gathered, attributes: { "client-of-kourend:task-offered": true } });
  const inventory = f.player.getInventory();
  while (inventory.getFreeSlots() > 0) inventory.add(new h.core.Item(I.BUCKET, 1), false);
  assert.deepEqual((await talk(f, [CLIENT])).slice(1), [CLIENT, ...TASK]);
  assert.equal(orbs(f), 0);
  assert.equal(progress(f), 3);
  assert.ok(f.messages.some((m) => m.text === "You need a free inventory space."));
  inventory.deleteNumber(I.BUCKET, 1);
  assert.deepEqual((await talk(f, [CLIENT], "My client requires")).slice(1), [CLIENT, ...TASK]);
  assert.equal(orbs(f), 1);
  assert.equal(progress(f), 4);
});

test("the option reached through another one goes on at the same line, and the other options still answer", async (t) => {
  const f = meet(t, { ...gathered, attributes: { "client-of-kourend:task-offered": true } });
  const seen = await talk(f, ["Where am I exactly?", CLIENT], "My client requires");
  assert.ok(seen.some((line) => line.startsWith("This is the port of Piscarilius.")));
  assert.deepEqual(seen.slice(-TASK.length), TASK);
  assert.ok(!seen.includes("I have gathered information from all of the cities."));
});
