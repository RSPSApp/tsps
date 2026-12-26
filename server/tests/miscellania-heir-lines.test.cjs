// Run after `yarn build`: node --test tests/miscellania-heir-lines.test.cjs
// Lines whose words the transcript leaves open ("[son/daughter]", "[He/She]", "[prince/princess]", "[darling/dear]",
// "[Kevin/Lisa/Riley]"), heard in a real talk. The player here is a man, so "She" and "princess" are the heir's.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PARTNER = "throne-of-miscellania:partner", TRUST = "throne-of-miscellania:trust", MARRIED = "throne-of-miscellania:married";
const ASTRID = 0, BRAND = 1;

before(() => h.setup([[2502, 3852], [2502, 3859], [3671, 2978], [2571, 10276]]));
after(() => h.teardown());

/** Everything said to and by a new player in one Talk-to. */
async function hear(t, { key = "throne_of_miscellania", npc: id, at, picks = [], ...state }) {
  h.key = key;
  const f = h.actor(t, { done: [], at, ...state });
  h.tick(f);
  const npc = h.spawn(f, id, [at[0] + 1, at[1], at[2]]);
  const said = await h.converse(f, () => h.talk(f, npc), picks);
  return said.map((line) => line.replace(/^[^:]*: /, ""));
}
const heard = (lines, line) => assert.ok(lines.includes(line), `"${line}" in ${JSON.stringify(lines)}`);

test("King Vargas and the player speak of the heir: \"my daughter\" and \"She will\" for Astrid, as recorded", async (t) => {
  const { NpcIdentifiers: N, ItemIdentifiers: I } = h.core;
  for (const [partner, child, pronoun] of [[ASTRID, "daughter", "She"], [BRAND, "son", "He"]]) {
    const lines = await hear(t, { npc: N.KING_VARGAS, at: [2502, 3859, 1], stage: 80, items: [I.GIANT_PEN],
      attributes: { [PARTNER]: partner, [TRUST]: 1 } });
    heard(lines, `Now, how's it going with my ${child}, will they accept you as regent?`);
    heard(lines, `${pronoun} will, your Majesty.`);
  }
});

test("Signy speaks of the heir: \"the princess\" for Astrid, as recorded", async (t) => {
  for (const [partner, title] of [[ASTRID, "princess"], [BRAND, "prince"]]) {
    for (const [married, words] of [[1, "married"], [0, "gained the trust of"]]) {
      const lines = await hear(t, { key: "royal_trouble", npc: h.core.NpcIdentifiers.SIGNY, at: [2571, 10276, 0], stage: 10,
        attributes: { "royal-trouble:royal-misc": 110, [PARTNER]: partner, ...(married && { [MARRIED]: 1 }) } });
      heard(lines, `So you're the adventurer we heard about, then. The one who ${words} the ${title}.`);
    }
  }
});

test("Prince Brand accepts with \"my darling\"", async (t) => {
  heard(await hear(t, { npc: h.core.NpcIdentifiers.PRINCE_BRAND, at: [2502, 3852, 1], stage: 100,
    attributes: { [PARTNER]: BRAND, [TRUST]: 1 }, picks: ["Prince Brand, will you marry me?"] }),
  "Oh, my darling, you've made me the happiest person alive.");
});

test("a Mos Le'Harmless pirate takes a man with the Book o' Piracy for Toothless Kevin", async (t) => {
  heard(await hear(t, { npc: 4030, at: [3671, 2978, 0], items: [h.core.ItemIdentifiers.BOOK_O_PIRACY] }), "Aren't ye Toothless Kevin?");
});