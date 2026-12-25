// Run after `yarn build`: node --test tests/twilights-promise-knights.test.cjs
//
// Each knight speaks with their own face in the talks two of them share, and Velam at the judgement, as the public
// recordings in docs/quests/twilights-promise/README.md show it (rsprox.com 7c529e18 ticks 742-807, 1069-1116 and
// 1729-1743). Real packets, plugins, transcripts and cache; the head is read from what the client is sent.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("./helpers/clean-hook-log.cjs");
const { speakers: KNIGHTS } = require("../plugins/quests/data/twilights-promise-knights.json");

const ARRUN = 12902, CLAUDIA = 12904, VELAM = 12908, AZALI = 12912, VELAM_JUDGED = 12909;
const CREST = 28973, AMULET = 28976, LETTER = 28974;
const PALACE = [1684, 3157, 0], BAZAAR = [1682, 3105, 0], PUB = [1722, 3073, 0];

before(async () => {
  h.key = "twilights_promise";
  await h.setup([PALACE, BAZAAR, PUB], { definitions: true });
});
after(() => h.teardown());

/** Reads a talk to its end; every knight's line as [head sent, text]. */
async function heads(t, { stage = 14, items = [CREST], at, attributes, root, tile }) {
  const f = h.actor(t, { stage, items, at, attributes, done: ["children_of_the_sun"] });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  h.ticks(f, 2);
  await h.talk(f, h.spawn(f, root, tile));
  const said = [];
  for (let idle = 0, i = 0; i < 120 && idle < 12; i++) {
    const line = h.shown(f);
    if (!line?.text) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") break;
    if (line.who === "Knight of Varlamore") {
      said.push([f.calls.filter(({ name }) => name === "sendNpcHeadOnInterface").at(-1).args[0], line.text]);
    }
    await h.continueLine(f);
  }
  return said;
}

const cases = {
  "Arrun and Claudia, whoever is spoken to": [
    [{ at: BAZAAR, root: 13384, tile: [1682, 3104, 0] }, [ARRUN, CLAUDIA, ARRUN, CLAUDIA, ARRUN, CLAUDIA]],
    [{ at: [1684, 3105, 0], root: 13386, tile: [1683, 3105, 0] }, [ARRUN, CLAUDIA, ARRUN, CLAUDIA, ARRUN, CLAUDIA]],
    [{ at: BAZAAR, root: 13384, tile: [1682, 3104, 0], items: [AMULET], attributes: { "quest.twilights_promise.recruits": 2 } },
      [ARRUN, ARRUN, CLAUDIA]],
  ],
  "Velam and Azali at the pub": [
    [{ at: PUB, root: 13390, tile: [1722, 3074, 0] }, [AZALI, AZALI, VELAM, AZALI, AZALI, VELAM, VELAM, VELAM, AZALI]],
  ],
  "Velam at the judgement": [
    [{ stage: 28, items: [LETTER], at: PALACE, root: 13375, tile: [1684, 3156, 0] }, [VELAM_JUDGED, VELAM_JUDGED, VELAM_JUDGED]],
  ],
};
const heard = new Set();
for (const [name, talks] of Object.entries(cases)) {
  test(name, async (t) => {
    for (const [talk, expected] of talks) {
      const said = await heads(t, talk);
      assert.deepEqual(said.map(([head]) => head), expected, JSON.stringify(said));
      for (const [head, text] of said) {
        assert.equal(KNIGHTS[text], head, text);
        heard.add(text);
      }
    }
  });
}

test("every line in the table is one these talks send", () => {
  assert.deepEqual(Object.keys(KNIGHTS).filter((text) => !heard.has(text)), []);
});
