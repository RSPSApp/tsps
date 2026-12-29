// Run after `yarn build`: node --test tests/song-of-the-elves-first-meeting.test.cjs
//
// Fetching Elena: every way through the talk ends with "Elena leaves for the meeting.", and each has to move the quest on.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

const PROGRESS = "song-of-the-elves:first-meeting-progress";

before(async () => { h.key = "song_of_the_elves"; await h.setup([[2240, 3136]], { definitions: true }); });
after(() => h.teardown());

async function talk(t, ...picks) {
  const f = h.actor(t, { stage: 90, at: [2300, 3150, 0], done: [], attributes: { [PROGRESS]: 2 } });
  require("../plugins/quests/QuestRuntime").startTranscript(PM.createApi("SongOfTheElvesFirstMeetingTest"), f.player,
    h.core.NpcIdentifiers.ELENA_3, "Song of the Elves", "retreating-to-lletya-fetching-elena");
  h.tick(f);
  for (let i = 0; i < 100; i++) {
    const line = h.shown(f);
    if (!line) { h.tick(f); if (!h.shown(f)) break; continue; }
    if (line.who === "menu") { const options = line.text.split("|"); await h.choose(f, options.includes(picks[0]) ? picks.shift() : options[0]); }
    else await h.continueLine(f);
  }
  return f.player.getAttribute(PROGRESS);
}

for (const answer of ["Of course.", "Well a reward's always nice, but yes.", "Actually, I think I'd want a reward."]) {
  test(`hearing her question out, then "${answer}"`, async (t) => {
    assert.equal(await talk(t, "Go ahead.", answer), 3);
  });
}
test("putting her question off", async (t) => { assert.equal(await talk(t, "Maybe later."), 3); });
