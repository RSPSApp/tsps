// Run after `yarn build`: node --test tests/priest-in-peril-journal.test.cjs
//
// The Priest in Peril journal, against the public rsprox.com recording that opens it at almost every step,
// b63de824bdba4e69aa92d65753388aa8 (normal world, revision 241). Opened with the quest list's own packet; every line is the one
// the client is sent.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const QUEST_LIST = (399 << 16) | 7, QUEST_ROW = 56; // questlist:list sub 56, op 2 (tick 1994)
const TITLE = (119 << 16) | 5, FIRST_LINE = (119 << 16) | 11;
const GOLDEN_KEY = 2944, IRON_KEY = 2945, MURKY_WATER = 2953;
const AGREED = "priest-in-peril:door-answered", HANDED_IN = "priest-in-peril:essence-handed-in", AWAITING = "priest-in-peril:awaiting-blessing";
const COMPLETE = "<col=ff0000>QUEST COMPLETE!";
const NEEDS = "<col=000080>to bring <col=800000>Drezel<col=000080> some <col=800000>Rune Essence<col=000080>. ";
// The recorded paragraphs, and the pages they make, by tick.
const SENT = [
  "I spoke to King Roald in Varrock Palace and asked him if he",
  "needed help with anything. He told me about Paterdomus, a",
  "temple east of Varrock guarding the only passage into the",
  "dark vampyre-infested land of Morytania. He asked me to",
  "head to Paterdomus and check in with Drezel, the priest living",
  "there."
].map((line) => `<str>${line}`);
const DOG = [
  "I travelled to Paterdomus and spoke to someone claiming to",
  "be Drezel. At his request, I headed into the Mausoleum below",
  "the temple and killed a Dog-like Thing causing trouble down",
  "there."
].map((line) => `<str>${line}`);
const KING = [
  "I returned to King Roald in Varrock Palace, but he was furious",
  "when I told him what happened. He revealed that the Dog-like",
  "Thing was guarding the passage into Morytania and that",
  "someone must have pretended to be Drezel to get me to kill it."
].map((line) => `<str>${line}`);
const DREZEL = [
  "I headed back to Paterdomus and found that the real Drezel",
  "had been imprisoned there by some Monks of Zamorak. Drezel",
  "explained to me that the vampyres of Morytania had been",
  "unable to invade Misthalin because of blessings placed on",
  "the River Salve, the river marking the border between the two",
  "regions, but that the Monks of Zamorak were likely trying to",
  "sabotage the blessings."
].map((line) => `<str>${line}`);
const VAMPYRE = [
  "I found a Key down in the Mausoleum and used it to unlock the",
  "Cell that Drezel was imprisoned in. However, he was still",
  "unable to leave due to a Vampyre trapped in a Coffin that the",
  "Monks of Zamorak had brought with them. I obtained a Bucket",
  "of Water from the River Salve and Drezel blessed it for me. I",
  "then used it to deal with the Vampyre."
].map((line) => `<str>${line}`);
const POLLUTED = [
  "<col=000080>With the <col=800000>Vampyre<col=000080> dealt with, <col=800000>Drezel<col=000080> and I headed down into",
  "<col=000080>the <col=800000>Mausoleum<col=000080>. <col=800000>Drezel<col=000080> found that the <col=800000>Monks of Zamorak<col=000080> had",
  "<col=000080>polluted the <col=800000>River Salve<col=000080> using the <col=800000>Well<col=000080> down there, meaning",
  "<col=000080>the blessings upon it are now at risk. To address this, I'll need"
];
const PAST = [...SENT, ...DOG, ...KING, ...DREZEL, ...VAMPYRE];
const PAGES = {
  275: [
    "<col=000080>I spoke to <col=800000>King Roald<col=000080> in <col=800000>Varrock Palace<col=000080> and asked him if he",
    "<col=000080>needed help with anything. He told me about <col=800000>Paterdomus<col=000080>, a",
    "<col=000080>temple east of <col=800000>Varrock<col=000080> guarding the only passage into the",
    "<col=000080>dark vampyre-infested land of <col=800000>Morytania<col=000080>. He asked me to",
    "<col=000080>head to <col=800000>Paterdomus<col=000080> and check in with <col=800000>Drezel<col=000080>, the priest living",
    "<col=000080>there.",
  ],
  507: [...SENT,
    "<col=000080>I travelled to <col=800000>Paterdomus<col=000080> and spoke to someone claiming to",
    "<col=000080>be <col=800000>Drezel<col=000080>. He asked me to head into the <col=800000>Mausoleum<col=000080> below the",
    "<col=000080>temple to kill a <col=800000>Dog-like Thing<col=000080> causing trouble down there.",
    "<col=000080>However, something seemed a bit off about the whole thing. I",
    "<col=000080>could go down into the <col=800000>Mausoleum<col=000080> and do as requested,",
    "<col=000080>though it might be wiser for me to head back to <col=800000>Varrock<col=000080> and",
    "<col=000080>check in with <col=800000>King Roald<col=000080> first.",
  ],
  559: [...SENT,
    "<col=000080>I travelled to <col=800000>Paterdomus<col=000080> and spoke to someone claiming to",
    "<col=000080>be <col=800000>Drezel<col=000080>. At his request, I headed into the <col=800000>Mausoleum<col=000080> below",
    "<col=000080>the temple and killed a <col=800000>Dog-like Thing<col=000080> causing trouble down",
    "<col=000080>there. I should now report back to <col=800000>King Roald<col=000080> in <col=800000>Varrock",
    "<col=800000>Palace<col=000080>.",
  ],
  660: [...SENT, ...DOG,
    "<col=000080>I returned to <col=800000>King Roald<col=000080> in <col=800000>Varrock Palace<col=000080>, but he was furious",
    "<col=000080>when I told him what happened. He revealed that the <col=800000>Dog-like",
    "<col=800000>Thing<col=000080> was guarding the passage into <col=800000>Morytania<col=000080> and that",
    "<col=000080>someone must have pretended to be <col=800000>Drezel<col=000080> to get me to kill it.",
    "<col=000080>I need to head back to <col=800000>Paterdomus<col=000080> and find out what's",
    "<col=000080>happened to the real <col=800000>Drezel<col=000080>.",
  ],
  1005: [...SENT, ...DOG, ...KING,
    "<col=000080>I headed back to <col=800000>Paterdomus<col=000080> and found that the real <col=800000>Drezel<col=000080>",
    "<col=000080>had been imprisoned there by some <col=800000>Monks of Zamorak<col=000080>. <col=800000>Drezel<col=000080>",
    "<col=000080>explained to me that the vampyres of <col=800000>Morytania<col=000080> have been",
    "<col=000080>unable to invade <col=800000>Misthalin<col=000080> because of blessings placed on",
    "<col=000080>the <col=800000>River Salve<col=000080>, the river that marks the border between the",
    "<col=000080>two regions, but that the <col=800000>Monks of Zamorak<col=000080> are likely trying",
    "<col=000080>to sabotage the blessings. To stop them, I'll first need to free",
    "<col=000080><col=800000>Drezel<col=000080>. I killed the leader of the <col=800000>Monks of Zamorak<col=000080> and took a",
    "<col=000080><col=800000>Key<col=000080> from him. I should see if this <col=800000>Key<col=000080> unlocks the <col=800000>Cell<col=000080> that",
    "<col=000080><col=800000>Drezel<col=000080> has been imprisoned in.",
  ],
  1271: [...SENT, ...DOG, ...KING, ...DREZEL,
    "<col=000080>I found a <col=800000>Key<col=000080> down in the <col=800000>Mausoleum<col=000080> and used it to unlock the",
    "<col=000080><col=800000>Cell<col=000080> that <col=800000>Drezel<col=000080> was imprisoned in. However, he is still unable",
    "<col=000080>to leave due to a <col=800000>Vampyre<col=000080> trapped in a <col=800000>Coffin<col=000080> that the <col=800000>Monks",
    "<col=800000>of Zamorak<col=000080> had brought with them. I obtained a <col=800000>Bucket of",
    "<col=800000>Water<col=000080> from the <col=800000>River Salve<col=000080>. I should check with <col=800000>Drezel<col=000080> and see",
    "<col=000080>if it can be used against the <col=800000>Vampyre<col=000080>.",
  ],
  1298: [...PAST,
    "<col=000080>With the <col=800000>Vampyre<col=000080> dealt with, <col=800000>Drezel<col=000080> and I can now head down",
    "<col=000080>into the <col=800000>Mausoleum<col=000080> to see what damage the <col=800000>Monks of",
    "<col=800000>Zamorak<col=000080> have done. I should meet him down there when ready.",
  ],
  1415: [...PAST, ...POLLUTED, NEEDS + "He needs <col=800000>50 Essence<col=000080> in", "<col=000080>total."],
  1426: [...PAST, ...POLLUTED, NEEDS + "He still needs <col=800000>26", "<col=800000>Essence<col=000080>."],
  1442: [...PAST, ...POLLUTED, NEEDS + "He still needs <col=800000>25 Essence<col=000080>."],
  1994: [...PAST,
    "<str>With the Vampyre dealt with, Drezel and I headed down into",
    "<str>the Mausoleum. Drezel found that the Monks of Zamorak had",
    "<str>polluted the river, putting the blessings on it at risk. However,",
    "<str>we were able to undo the damage, ensuring Misthalin would be",
    "<str>safe once more.",
    "",
    COMPLETE,
    "",
    "<col=000080>If I wish to travel into <col=800000>Morytania<col=000080>, I should speak to <col=800000>Drezel<col=000080> in",
    "<col=000080>the <col=800000>Paterdomus Mausoleum<col=000080>.",
  ],
  2026: [...PAST,
    "<str>With the Vampyre dealt with, Drezel and I headed down into",
    "<str>the Mausoleum. Drezel found that the Monks of Zamorak had",
    "<str>polluted the river, putting the blessings on it at risk. However,",
    "<str>we were able to undo the damage. With Misthalin safe once",
    "<str>more, Drezel thanked me and gave me permission to travel",
    "<str>into Morytania.",
    "",
    COMPLETE,
  ],
};


before(async () => {
  h.key = "priest_in_peril";
  await h.setup([[3222, 3472]], { definitions: true });
});
after(() => h.teardown());

async function journal(t, { stage, items = [], attributes = {} }) {
  const f = h.actor(t, { stage, at: [3222, 3473, 0], items, attributes, done: [] });
  for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(key, value);
  h.quest().setStage(f.player, stage);
  h.ticks(f, 8);
  f.calls.length = 0;
  await f.connection.dispatch([{ type: "widget_action", widgetId: QUEST_LIST, groupId: 399, childId: 7, slot: QUEST_ROW, buttonNum: 2 }]);
  h.ticks(f, 2);
  const text = new Map(f.calls.filter(({ name }) => name === "sendString").map(({ args: [value, uid] }) => [uid, value]));
  assert.equal(text.get(TITLE), "<col=7f0000>Priest in Peril</col>");
  const lines = [];
  for (let i = 0; text.has(FIRST_LINE + i); i++) lines.push(text.get(FIRST_LINE + i));
  return lines;
}

for (const [tick, state] of [
  [275, { stage: 10 }],
  [507, { stage: 10, attributes: { [AGREED]: true } }],
  [559, { stage: 20 }],
  [660, { stage: 30 }],
  [1005, { stage: 40, items: [GOLDEN_KEY] }],
  [1271, { stage: 43, items: [MURKY_WATER] }],
  [1298, { stage: 50 }],
  [1415, { stage: 55 }],
  [1426, { stage: 55, attributes: { [HANDED_IN]: 24 } }],
  [1442, { stage: 55, attributes: { [HANDED_IN]: 25 } }],
  [1994, { stage: 60, attributes: { [AWAITING]: true } }],
  [2026, { stage: 60 }],
]) {
  test(`the journal as at tick ${tick}`, async (t) => {
    assert.deepEqual(await journal(t, state), PAGES[tick]);
  });
}

// Ours: the recording does not open the journal here. What is behind the player is live's; the rest was ours before.
test("the steps the recording does not show keep the recorded past, struck through", async (t) => {
  const past = (tick) => PAGES[tick].filter((line) => line.startsWith("<str>"));
  for (const [state, tick, now] of [
    [{ stage: 40 }, 1005, /key to his cell/i],
    [{ stage: 40, items: [IRON_KEY] }, 1005, /key to his cell/i],
    [{ stage: 43 }, 1271, /can bless water/],
    [{ stage: 46 }, 1298, /talk to .*Drezel.* again/],
  ]) {
    const lines = await journal(t, state);
    assert.deepEqual(lines.filter((line) => line.startsWith("<str>")), past(tick));
    const rest = lines.slice(past(tick).length);
    assert.match(rest.join(" ").replace(/<[^>]*>/g, ""), now);
    assert.ok(rest.length > 0 && rest.every((line) => /^<col=(000080|800000)>/.test(line)));
  }
});

test("every number of essence still owed fits the journal's lines", async (t) => {
  for (const handedIn of [1, 10, 24, 25, 31, 49]) {
    const lines = await journal(t, { stage: 55, attributes: { [HANDED_IN]: handedIn } });
    const words = lines.slice(-2).join(" ").replace(/<[^>]*>/g, "");
    assert.match(words, new RegExp(`He still needs ${50 - handedIn} Essence\.$`));
  }
});
