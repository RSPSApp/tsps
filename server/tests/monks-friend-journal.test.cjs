// Run after `yarn build`: node --test tests/monks-friend-journal.test.cjs
//
// Monk's Friend's quest journal at each stage, as public rsprox.com recording 29dea3267cbf4eecba1aada91edf2acd
// (revision 241, 2026-10-16, normal world) opens it. The quest list click is the real packet.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const JOURNAL = 119;
const JOURNAL_TITLE = 5;
const FIRST_LINE = 11;
const LINES_VARP = 4398;
const QUEST_LIST = (399 << 16) | 7;
const QUEST_ROW = 28; // the click's sub in the recording, t552

before(async () => {
  h.key = "monks_friend";
  await h.setup([[2606, 3210]], { definitions: true });
});
after(h.teardown);

const RETURNED = [
  "<str>Brother Omad asked me to recover a child's blanket. I found",
  "<str>the secret cave and gave back the blanket.",
  "",
];
const FOUND = "<str>I found Brother Cedric in the forest south of Ardougne. I";
const RECORDED = [
  [10, 552, [
    "<col=800000>Brother Omad<col=000080> asked me to recover a <col=800000>child's blanket<col=000080>. I need to",
    "<col=000080>find a <col=800000>secret cave<col=000080> that is hidden under a <col=800000>ring of stones<col=000080> in the",
    "<col=000080><col=800000>forest<col=000080> south of <col=800000>Ardougne",
  ]],
  [20, 744, RETURNED],
  [30, 773, [...RETURNED,
    "<col=000080>I agreed to find <col=800000>Brother Cedric<col=000080>. He is somewhere in the <col=800000>forest<col=000080>",
    "<col=000080>south of <col=800000>Ardougne",
  ]],
  [40, 898, [...RETURNED,
    "<str>I found Brother Cedric in the forest south of Ardougne.",
    "<col=000080>I need to take him a <col=800000>jug of water",
  ]],
  [50, 917, [...RETURNED, FOUND, "<str>sobered him up."]],
  [60, 929, [...RETURNED, FOUND, "<str>sobered him up.", "<col=000080>He needs some <col=800000>wood<col=000080> for his cart"]],
  [70, 940, [...RETURNED, FOUND, "<str>sobered him up and I helped him fix his cart.",
    "<col=800000>Brother Cedric <col=000080>said that I should tell <col=800000>Brother Omad<col=000080> that he is",
    "<col=000080>on the way.",
  ]],
  [80, 1038, [...RETURNED, FOUND, "<str>sobered him up and I helped him fix his cart.", "",
    "<str>I had a party with the Monks. There were party balloons and we",
    "<str>danced the night away!",
    "",
    "<col=ff0000>QUEST COMPLETE!",
  ]],
];

for (const [stage, tick, lines] of RECORDED) {
  test(`stage ${stage} reads as at t${tick}`, async (t) => {
    const f = h.actor(t, { stage, at: [2606, 3212, 0], done: [] });
    f.calls.length = 0;
    await h.dispatch(f, { type: "widget_action", widgetId: QUEST_LIST, option: "", opId: 2, slot: QUEST_ROW, itemId: -1, groupId: 399, childId: 7 });
    const shown = f.calls.filter((call) => call.name === "sendString" && (call.args[1] >>> 16) === JOURNAL);
    assert.ok(shown.some((call) => (call.args[1] & 0xffff) === JOURNAL_TITLE && call.args[0].includes("Monk's Friend")));
    assert.deepEqual(shown.filter((call) => (call.args[1] & 0xffff) >= FIRST_LINE).map((call) => call.args[0]), lines);
    assert.deepEqual(f.calls.filter((call) => call.name === "sendConfig" && call.args[0] === LINES_VARP).map((call) => call.args[1]), [lines.length]);
  });
}

test("before the start, the overview's sentence is as it was", async (t) => {
  const f = h.actor(t, { at: [2606, 3212, 0], done: [] });
  const sender = f.player.getPacketSender();
  const send = sender.sendInterfaceScript.bind(sender);
  const texts = [];
  sender.sendInterfaceScript = (id, args) => { texts.push(...args.map(String)); return send(id, args); };
  await h.dispatch(f, { type: "widget_action", widgetId: QUEST_LIST, option: "", opId: 2, slot: QUEST_ROW, itemId: -1, groupId: 399, childId: 7 });
  assert.deepEqual(texts.filter((text) => text.includes("Brother Omad")), [
    "speaking to <col=800000>Brother Omad<col=000080> at the monastery south of <col=800000>Ardougne<col=000080>.",
  ]);
});
