// Run after `yarn build`: node --test tests/draynor-bank-recording.test.cjs
//
// The Draynor bank guard's robbery recording (guard 2123 by the bank door): before knowing of
// the robbery, after hearing of it, and after watching the recording, plus the Wise Old Man
// confrontation the recording leads to. States live in DraynorGuardTree.plugin.js.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "a_tail_of_two_cats"; // harness quest key only; the guard is area content
before(() => h.setup([[3088, 3247], [3103, 3252]], { definitions: true }));
after(() => h.teardown());

const GUARD = 2123, WOM = 2108;
const HEARD = "draynor-bank-robbery:heard";
const WATCHED = "draynor-bank-robbery:watched";
const CONFRONTED = "draynor-bank-robbery:confronted-wom";
const COINS = () => h.core.CacheDefinitions.getObjId("coins");

async function drive(f, npc, picks = []) {
  await h.talk(f, npc);
  const seen = [];
  const queue = [...picks];
  for (let i = 0; i < 90; i++) {
    const line = h.shown(f);
    if (!line) { h.tick(f); continue; }
    if (line.who === "menu") {
      seen.push("[MENU " + line.text + "]");
      if (!queue.length) break;
      await h.choose(f, queue.shift());
      continue;
    }
    if (seen.at(-1) !== line.text) seen.push(line.text);
    await h.continueLine(f);
  }
  return seen;
}

function guardPlayer(t, attributes = {}) {
  // South of the guard is unreachable (the bank door wall); stand at his north side.
  const f = h.actor(t, { stage: 0, at: [3088, 3248, 0], done: [], attributes });
  return { f, npc: h.spawn(f, GUARD, [3088, 3247, 0]) };
}

test("before knowing: the wall topic tells of the robbery and marks it heard", async (t) => {
  const { f, npc } = guardPlayer(t);
  const seen = await drive(f, npc, ["That wall doesn't look very good.", "Are you going to tell me what happened?"]);
  assert.ok(seen.includes("Someone smashed the wall when they were robbing the bank."), seen.join(" | "));
  assert.equal(f.player.getAttribute(HEARD), true);
});

test("after hearing: accepting a viewing plays nothing yet and marks nothing watched", async (t) => {
  const { f, npc } = guardPlayer(t, { [HEARD]: true });
  const seen = await drive(f, npc, ["Can I see the recording?", "That's ok, show me the recording."]);
  assert.ok(seen.includes("Do you have any idea who robbed the bank yet?"), seen.join(" | "));
  assert.ok(seen.includes("Yes. Our insurers insisted that we install a magical scrying orb."), seen.join(" | "));
  // The recording's playback is an unavailable marker: no scene plays, so nothing is marked watched.
  assert.notEqual(f.player.getAttribute(WATCHED), true);
});

test("after watching: the familiar robber, not yet confronted", async (t) => {
  const { f, npc } = guardPlayer(t, { [HEARD]: true, [WATCHED]: true });
  const seen = await drive(f, npc, ["The robber in the recording looked familiar."]);
  assert.ok(seen.includes("Oh, you recognised him too?"), seen.join(" | "));
  assert.ok(seen.includes("Yes, and I can tell you where he lives."), seen.join(" | "));
});

test("the Wise Old Man, watched: accusing him marks the confrontation", async (t) => {
  const f = h.actor(t, { stage: 0, at: [3103, 3251, 0], done: [], attributes: { [HEARD]: true, [WATCHED]: true } });
  const npc = h.spawn(f, WOM, [3103, 3252, 0]);
  const seen = await drive(f, npc, ["I'd just like to ask you something.", "Something to do with you...", "Your hat!", "You stole it off that woman in the bank!"]);
  assert.ok(seen.some((text) => text.includes("I've seen a security recording")), seen.join(" | "));
  assert.equal(f.player.getAttribute(CONFRONTED), true);
});

test("after watching and confronting: the guard knows he admitted it", async (t) => {
  const { f, npc } = guardPlayer(t, { [HEARD]: true, [WATCHED]: true, [CONFRONTED]: true });
  const seen = await drive(f, npc, ["The robber in the recording looked familiar."]);
  assert.ok(seen.includes("Yes, and he's admitted that he did the robbery!"), seen.join(" | "));
});

test("rewatching from pocket money takes nothing while playback is unavailable", async (t) => {
  const { f, npc } = guardPlayer(t, { [HEARD]: true, [WATCHED]: true });
  f.player.getInventory().add(new h.core.Item(COINS(), 100), false);
  const seen = await drive(f, npc, ["Can I see that recording again, please?", "Ok, here's 50 gp."]);
  assert.ok(seen.includes("I'd like you to pay me 50 gp first."), seen.join(" | "));
  assert.equal(f.player.getInventory().getAmount(COINS()), 100);
});

test("rewatching from the bank takes nothing while playback is unavailable", async (t) => {
  const { f, npc } = guardPlayer(t, { [HEARD]: true, [WATCHED]: true });
  f.player.getBank().add(new h.core.Item(COINS(), 100), false);
  const seen = await drive(f, npc, ["Can I see that recording again, please?", "Ok, you can take 50 gp from my bank account."]);
  assert.ok(seen.includes("As a bank employee, I suppose I could take the money directly from your bank account."), seen.join(" | "));
  assert.equal(f.player.getBank().getAmount(COINS()), 100);
  assert.equal(f.player.getInventory().getAmount(COINS()), 0);
});

test("the Wise Old Man unwatched: suspicion without the recording, still a confrontation", async (t) => {
  const f = h.actor(t, { stage: 0, at: [3103, 3251, 0], done: [], attributes: { [HEARD]: true } });
  const npc = h.spawn(f, WOM, [3103, 3252, 0]);
  const seen = await drive(f, npc, ["I'd just like to ask you something.", "Something to do with you...", "Your hat!"]);
  assert.ok(seen.includes("Did you steal it from the bank?"), seen.join(" | "));
  assert.equal(f.player.getAttribute(CONFRONTED), true);
});
