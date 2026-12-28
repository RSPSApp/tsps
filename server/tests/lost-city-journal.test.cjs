// Run after `yarn build`: node --test tests/lost-city-journal.test.cjs
// Lost City's journal from the start to completion, as rsprox.com f4478f73c7bc4581a3e045833ec148e6 (revision 241, a
// normal world) was sent it at t140, t179, t924, t951, t987 and t1406. The journal is opened from the quest list with real packets.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const N = "<col=000080>";
const R = "<col=800000>";
const HEAD = [
  "<str>According to one of the adventurers in Lumbridge Swamp <str>the",
  "<str>entrance to Zanaris is somewhere around there.",
];
const FOUND = "<str>I found a Leprechaun hiding in a nearby tree.";
const SPIRIT = [
  ...HEAD,
  FOUND,
  "<str>He told me that the entrance to Zanaris is in the shed in",
  "<str><str>Lumbridge swamp but only if I am carrying a Dramen Staff.",
  "<str>The Dramen Tree was guarded by a powerful Tree Spirit.",
];
const JOURNAL = {
  1: [
    ...HEAD,
    `${N}Apparently there is a ${R}leprechaun${N} hiding in a ${R}tree${N} nearby ${N}who`,
    `${N}can tell me how to enter the ${R}Lost City of Zanaris`,
  ],
  2: [
    ...HEAD,
    FOUND,
    `${N}He told me that the entrance to ${R}Zanaris${N} is in the ${R}shed${N} in`,
    `${N}${R}Lumbridge swamp${N} but only if I am carrying a ${R}Dramen Staff`,
    `${N}I can find a ${R}Dramen Tree${N} in a cave on ${R}Entrana${N} somewhere`,
  ],
  3: [...SPIRIT, `${N}With the ${R}Spirit${N} defeated I can cut a ${R}branch${N} from the tree`],
  4: [...SPIRIT, `${N}I should ${R}craft${N} the ${R}branch${N} from the tree into a ${R}staff`],
  5: [
    ...SPIRIT,
    "<str>I cut a branch from the tree and crafted a Dramen Staff.",
    `${N}I should enter ${R}Zanaris${N} by going to the ${R}shed${N} in ${R}Lumbridge`,
    `${R}${R}Swamp${N} while keeping the ${R}Dramen staff${N} with me`,
  ],
  6: [
    ...SPIRIT,
    "<str>I cut a branch from the tree and crafted a Dramen Staff.",
    "<str>With the mystical Dramen Staff in my possession I was <str>able to",
    "<str>enter Zanaris through the shed in Lumbridge swamp.",
    "",
    "<col=ff0000>QUEST COMPLETE!",
  ],
};

before(async () => {
  h.key = "lost_city";
  await h.setup([[3149, 3207]], { definitions: true });
});
after(() => h.teardown());

async function open(f) {
  const from = f.calls.length;
  // questlist:list (399:7), sub 19, op 2: the row the recording clicks.
  await f.connection.dispatch([{ type: "widget_action", widgetId: (399 << 16) | 7, groupId: 399, childId: 7, slot: 19, buttonNum: 2 }]);
  h.ticks(f, 2);
  const text = new Map();
  for (const { name, args } of f.calls.slice(from)) if (name === "sendString" && args[1] >> 16 === 119) text.set(args[1] & 0xffff, args[0]);
  return text;
}

test("the journal reads as live's at every stage recorded", async (t) => {
  for (const [stage, lines] of Object.entries(JOURNAL)) {
    const f = h.actor(t, { stage: Number(stage), at: [3150, 3207, 0], done: [] });
    h.ticks(f, 4);
    const text = await open(f);
    assert.equal(text.get(5), "<col=7f0000>Lost City</col>", `stage ${stage}`);
    assert.deepEqual(lines.map((_, i) => text.get(11 + i)), lines, `stage ${stage}`);
    assert.ok(!text.get(11 + lines.length), `stage ${stage}: nothing after the last line`);
  }
});

test("the overview before the start still says where to begin", async (t) => {
  const f = h.actor(t, { stage: 0, at: [3150, 3207, 0], done: [] });
  h.ticks(f, 4);
  const scripts = [];
  const sender = f.player.getPacketSender();
  const original = sender.sendInterfaceScript.bind(sender);
  sender.sendInterfaceScript = (id, args, ...rest) => { scripts.push(JSON.stringify(args)); return original(id, args, ...rest); };
  await open(f);
  assert.ok(scripts.some((args) => /speaking to the .*adventurers.* in Lumbridge Swamp/.test(args)), scripts.join());
});
