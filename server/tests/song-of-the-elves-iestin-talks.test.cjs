// Run after `yarn build`: node --test tests/song-of-the-elves-iestin-talks.test.cjs
// Song of the Elves: Iestin's chapter talks. The camp form (8926) is indexed and talks at the
// dwarf camp in chapter 17; his Prifddinas forms (4556, 4557) are not in the dialogue index,
// so 4556 got no talk at all and 4557 none after the quest.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const AREA = "quest.song_of_the_elves.camp-area";

before(async () => {
  h.key = "song_of_the_elves";
  await h.setup([[2464, 6082], [2704, 6111]], { definitions: true });
});
after(() => h.teardown());

async function firstLines(f, npc) {
  await h.talk(f, npc);
  const seen = [];
  for (let i = 0; i < 12; i++) {
    const line = h.shown(f);
    if (!line) { h.tick(f); continue; }
    if (seen.at(-1) !== line.text) seen.push(line.text);
    if (line.who === "menu") break;
    await h.continueLine(f);
  }
  return seen;
}

test("at the camp in chapter 17, Iestin talks", async (t) => {
  const f = h.actor(t, { at: [2464, 6082, 0], stage: 180, done: [] });
  h.ticks(f, 2);
  assert.ok(f.player.getAttribute(AREA), "in the camp");
  f.player.getDialogueManager().reset();
  const npc = [...h.core.World.getNpcs()].find((candidate) => candidate?.getId() === 8926 // camp Iestin form
    && candidate.getArea?.() === f.player.getArea());
  assert.ok(npc, "camp Iestin spawned");
  assert.equal((await firstLines(f, npc))[0], "Those are my people coming for us. My brothers and sisters.");
});

for (const [stage, first] of [
  [170, "Still here, Iestin?"],
  [180, "Those are my people coming for us. My brothers and sisters."],
]) {
  test(`Prifddinas form 4556 talks in chapter ${stage === 170 ? 16 : 17}`, async (t) => {
    const f = h.actor(t, { at: [2704, 6112, 0], stage, done: [] });
    const npc = h.spawn(f, 4556, [2704, 6111, 0]);
    assert.equal((await firstLines(f, npc))[0], first);
  });
}

test("Prifddinas forms talk after the quest", async (t) => {
  for (const id of [4556, 4557]) {
    const f = h.actor(t, { at: [2704, 6112, 0], stage: 200, done: ["song_of_the_elves"] });
    const npc = h.spawn(f, id, [2704, 6111, 0]);
    const seen = await firstLines(f, npc);
    assert.ok(seen.some((text) => text.includes("new Lord Iorwerth")), `${id}: ${seen.join(" | ")}`);
  }
});
