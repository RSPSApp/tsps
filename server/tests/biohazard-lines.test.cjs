// Run after `yarn build`: node --test tests/biohazard-lines.test.cjs
//
// The lines that move Biohazard on, as public rsprox.com recordings on normal worlds show them (named at each row).
// Real packets, every plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PLAYER_AT = [2591, 3338, 0], NPC_AT = [2592, 3338, 0];
const PAPER_BOX = "The chemist gives you some touch paper.";
let I, TALKS;

before(async () => {
  h.key = "biohazard";
  await h.setup([[2591, 3338]], { definitions: true });
  I = h.core.ItemIdentifiers;
  const N = h.core.NpcIdentifiers;
  TALKS = [
    // 3dbbd0ed t395, a8eb6d76 t543
    { npc: N.JERICO, from: 1, to: 2, line: /^I have arranged for two of them to aid you with a rope ladder\./ },
    // 3dbbd0ed t1163
    { npc: N.CHEMIST, from: 10, to: 12, picks: ["Your quest."], line: new RegExp(`^${PAPER_BOX}$`) },
    // a8eb6d76 t1861
    { npc: N.ELENA_2, from: 14, to: 15, line: /^Yes\. King Lathas of East Ardougne\./ },
  ];
});
after(() => h.teardown());

function meet(t, { npc, from }, items = []) {
  const f = h.actor(t, { at: PLAYER_AT, stage: from, done: ["plague_city"], items });
  return { f, npc: h.spawn(f, npc, NPC_AT) };
}

/** Plays the talk until `line` shows, checking the stage has not moved before it; `stop` ends it one line sooner. */
async function play({ f, npc }, { from, picks = [], line }, stop = false) {
  const queue = [...picks];
  await h.talk(f, npc);
  for (let i = 0; i < 30; i++) {
    const shown = h.shown(f);
    assert.ok(shown, "the line was never said");
    if (line.test(shown.text)) return i;
    assert.equal(h.stage(f), from, `not on "${shown.text}"`);
    if (i === stop) return i;
    if (shown.who === "menu") await h.choose(f, queue.shift()); else await h.continueLine(f);
  }
  return assert.fail("the line was never said");
}

test("each stage moves as its line is shown, not as the talk opens", async (t) => {
  for (const talk of TALKS) {
    const met = meet(t, talk);
    await play(met, talk);
    assert.equal(h.stage(met.f), talk.to, String(talk.line));
  }
});

test("a player who leaves a line sooner has the whole talk again", async (t) => {
  for (const talk of TALKS) {
    const counted = meet(t, talk);
    const at = await play(counted, talk);
    const met = meet(t, talk);
    await play(met, talk, at - 1);
    await h.dispatch(met.f, { type: "move", worldX: 2591, worldY: 3336, modifierFlags: 0 });
    h.ticks(met.f, 4);
    assert.equal(h.shown(met.f), null);
    assert.equal(h.stage(met.f), talk.from, String(talk.line));
    await play(met, talk);
    assert.equal(h.stage(met.f), talk.to, String(talk.line));
  }
});

test("with a full backpack the chemist's touch paper, and the stage, wait", async (t) => {
  const talk = TALKS[1];
  const met = meet(t, talk, Array(28).fill(I.LOBSTER));
  await h.talk(met.f, met.npc);
  await h.choose(met.f, "Your quest.");
  for (let i = 0; i < 20 && h.shown(met.f); i++) await h.continueLine(met.f);
  assert.deepEqual([h.stage(met.f), met.f.player.getInventory().getAmount(I.TOUCH_PAPER)], [10, 0]);
  met.f.player.getInventory().deleteNumber(I.LOBSTER, 1);
  await play(met, talk);
  assert.deepEqual([h.stage(met.f), met.f.player.getInventory().getAmount(I.TOUCH_PAPER)], [12, 1]);
});

// Transcript:Biohazard, "Talking to the Chemist again": "Touch paper falls to ground with full inventory."
test("a second touch paper lands at the player's feet when the backpack is full", async (t) => {
  for (const full of [false, true]) {
    const { f, npc } = meet(t, { npc: h.core.NpcIdentifiers.CHEMIST, from: 12 }, full ? Array(28).fill(I.LOBSTER) : []);
    await h.talk(f, npc);
    let box = false;
    for (let i = 0; i < 20 && h.shown(f); i++) {
      const { who, text } = h.shown(f);
      box ||= text === PAPER_BOX;
      if (who === "menu") await h.choose(f, "Your quest."); else await h.continueLine(f);
    }
    const ground = h.core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), I.TOUCH_PAPER, new h.core.Location(...PLAYER_AT), null);
    assert.deepEqual([box, f.player.getInventory().getAmount(I.TOUCH_PAPER), ground?.getItem().getAmount() ?? 0], full ? [true, 0, 1] : [true, 1, 0]);
  }
});
