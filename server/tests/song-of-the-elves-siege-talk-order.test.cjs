// Run after `yarn build`: node --test tests/song-of-the-elves-siege-talk-order.test.cjs
// Song of the Elves: the talk that follows Essyllt's death waits for his death. The chapter alone does not say so:
// chapter 18 begins before the siege and 19 as soon as Essyllt arrives.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const LATE = "quest.song_of_the_elves.late-chapter";
const BATTLE = "quest.song_of_the_elves.camp-battle";
const AREA = "quest.song_of_the_elves.camp-area";
const FRAGMENT = "quest.song_of_the_elves.fragment-area";

before(async () => {
  h.key = "song_of_the_elves";
  await h.setup([[2592, 3336], [2445, 6092]], { definitions: true });
});
after(() => h.teardown());

/** Talks to the NPC and reads on to the first menu or the end. */
async function talk(f, npc) {
  await h.talk(f, npc);
  const said = [];
  for (let i = 0; i < 80; i++) {
    const line = h.shown(f);
    if (!line) { h.tick(f); continue; }
    if (said.at(-1) !== line.text) said.push(line.text);
    if (line.who === "menu") break;
    await h.continueLine(f);
  }
  return said.join(" | ");
}

/** A player by an NPC of their own, outside the camp. */
function meet(t, id, attributes) {
  const f = h.actor(t, { at: [2592, 3337, 0], stage: 190, done: [], attributes });
  return [f, h.spawn(f, h.core.NpcIdentifiers[id], [2592, 3336, 0])];
}

for (const id of ["ELENA", "ELENA_2", "ELENA_3"]) {
  test(`in the siege chapter ${id} sends the player to Baxtorian, wherever they meet`, async (t) => {
    const [f, npc] = meet(t, id, {});
    const said = await talk(f, npc);
    assert.match(said, /Lord Iorwerth's forces are approaching/);
    assert.equal(h.stage(f), 190);
    assert.ok(!(f.player.getAttribute(LATE) >= 19), `still chapter 18, not ${f.player.getAttribute(LATE)}`);
  });
}

test("in the siege chapter Eluned gives her talk from the camp, not the one after Essyllt", async (t) => {
  const [f, npc] = meet(t, "ELUNED_4", {});
  const said = await talk(f, npc);
  assert.match(said, /Arianwyn is out there/);
  assert.ok(!(f.player.getAttribute(LATE) >= 19));
});

/** Walks in from the Underground Pass, which puts the player in their own camp. */
function atCamp(t, attributes) {
  const f = h.actor(t, { at: [2464, 6082, 0], stage: 190, done: [], attributes });
  h.ticks(f, 2);
  const area = f.player.getAttribute(AREA);
  assert.ok(area, "in the camp");
  return f;
}
const campNpc = (f, id) => [...h.core.World.getNpcs()].find((npc) => npc?.getId() === h.core.NpcIdentifiers[id]
  && npc.getArea?.() === f.player.getArea());

/** Reads whatever the camp plays on arriving until Essyllt is there. */
async function untilEssyllt(f) {
  const said = [];
  for (let i = 0; i < 60 && !campNpc(f, "ESSYLLT_5"); i++) {
    if (h.shown(f)) { said.push(h.shown(f).text); await h.continueLine(f); } else h.tick(f);
  }
  assert.ok(campNpc(f, "ESSYLLT_5"), `Essyllt arrives: ${said.join(" | ")}`);
}

test("with Essyllt still alive Baxtorian does not tell of the Fragment", async (t) => {
  const f = atCamp(t, { [LATE]: 19 });
  await untilEssyllt(f);
  f.player.getDialogueManager().reset();
  const said = await talk(f, campNpc(f, "BAXTORIAN_2"));
  assert.ok(said, "he says something");
  assert.match(said, /You made it/, "his talk from the camp");
  assert.doesNotMatch(said, /Arianwyn shoots/);
  assert.ok(!f.player.getAttribute(FRAGMENT), "no Fragment fight");
});

test("with Essyllt dead Baxtorian's talk goes on to the Fragment as before", async (t) => {
  const f = atCamp(t, { [LATE]: 19, [BATTLE]: true, "quest.song_of_the_elves.camp-arrival-started": true });
  const npc = campNpc(f, "BAXTORIAN_2");
  f.player.getDialogueManager().reset();
  await talk(f, npc);
  assert.ok(f.player.getAttribute(FRAGMENT), "the Fragment fight starts");
});

test("a save at chapter 19 with Essyllt alive gets his fight again on the way back to the camp", async (t) => {
  await untilEssyllt(atCamp(t, { [LATE]: 19 }));
});
