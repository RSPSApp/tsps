const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, actor, begin, step, slotOf, TALKS, TINY_NET, BOWL, MAYOR, AQUARIUM, TANK, SHOP, BOUGHT } = require("./helpers/current-affairs.cjs");

before(setup);
after(() => h.teardown());

test("3467 t4016-4029: stage 5 and the start message wait for the player's thanks", async (t) => {
  const f = await begin(t, TALKS["Arhein, the start"]), seen = [];
  f.player.getPacketSender().sendVarbit(4608, 1); // transparent chatbox
  for (let i = 0; i < 30 && h.shown(f); i++) {
    const text = h.shown(f).text;
    if (/^(Anything I can do|Well, you're welcome|Thanks for the warning)/.test(text)) {
      seen.push([f.player.getPacketSender().getVarbit(18282), f.messages.filter((m) => m.text.includes("started a new quest")).map((m) => m.text)]);
    }
    await step(f);
  }
  assert.deepEqual(seen, [[0, []], [0, []], [5, ["You've started a new quest: <col=0ab0ff>Current Affairs</col>"]]]);
});

// The six group-119 pages in 3467. The first N lines are the same struck history.
const history = [
  "<str>I spoke to Arhein on the Catherby docks. He was having",
  "<str>issues in using his newly acquired Current Duck to track the",
  "<str>local currents due to a Local By-Law preventing him from",
  "<str>doing so. I offered to look into this for him and he directed me",
  "<str>to speak with Councillor Catherine in the Council Office in",
  "<str>north east Catherby.",
  "<str>I spoke to Councillor Catherine, but rather than discussing",
  "<str>the By-Law, she first insisted that I fill out a Form to register",
  "<str>as a sailor with the Catherby Council. With that done, I asked",
  "<str>her about the By-Law, but she told me that only the Mayor of",
  "<str>Catherby would be able to have it updated. However, for",
  "<str>privacy reasons, she refused to tell me who the Mayor was.",
  "<str>I spoke to Arhein and he revealed that the Mayor of Catherby",
  "<str>was a Fish, but that it died a few days earlier. To prevent",
  "<str>Catherine from finding out about this, he directed me to talk",
  "<str>to Harry in the Catherby Fishing Shop about replacing the",
  "<str>Fish.",
  "<str>I spoke to Harry in the Catherby Fishing Shop and he helped",
  "<str>me obtain a new Mayor of Catherby from one of his",
  "<str>Aquariums.",
  "<str>I took the Mayor to Catherine to get the By-Law changed.",
  "<str>However, she first insisted that I review the Form I submitted",
  "<str>earlier with her. Once that was done, she then gave me",
  "<str>another Form which I had signed by the Mayor, finalising the",
  "<str>change to the By-Law."
];
const openings = [
  [4034, 5, 0, [
    "<col=000080>I spoke to <col=800000>Arhein<col=000080> on the <col=800000>Catherby<col=000080> docks. He was having",
    "<col=000080>issues using his newly acquired <col=800000>Current Duck<col=000080> to track the",
    "<col=000080>local currents due to a <col=800000>By-Law<col=000080> preventing him from doing so. I",
    "<col=000080>offered to look into this for him and he directed me to speak",
    "<col=000080>with <col=800000>Councillor Catherine<col=000080> in the <col=800000>Council Office<col=000080> in north east",
    "<col=000080><col=800000>Catherby<col=000080>."
  ]],
  [4089, 10, 6, [
    "<col=000080>I spoke to <col=800000>Councillor Catherine<col=000080>, but rather than discussing",
    "<col=000080>the <col=800000>By-Law<col=000080>, she instead insisted that I had to fill out a <col=800000>Form<col=000080>",
    "<col=000080>to register as a sailor with the <col=800000>Catherby Council<col=000080>. I should do",
    "<col=000080>so and then return the <col=800000>Form<col=000080> to <col=800000>Catherine<col=000080>."
  ]],
  [4429, 15, 6, [
    "<col=000080>I spoke to <col=800000>Councillor Catherine<col=000080>, but rather than discussing",
    "<col=000080>the <col=800000>By-Law<col=000080>, she first insisted that I fill out a <col=800000>Form<col=000080> to register",
    "<col=000080>as a sailor with the <col=800000>Catherby Council<col=000080>. With that done, I asked",
    "<col=000080>her about the <col=800000>By-Law<col=000080>, but she told me that only the <col=800000>Mayor of",
    "<col=800000>Catherby<col=000080> can have it updated. However, for privacy reasons,",
    "<col=000080>she refused to tell me who the <col=800000>Mayor<col=000080> is. I should see if <col=800000>Arhein<col=000080>",
    "<col=000080>can help."
  ]],
  [4827, 35, 20, [
    "<col=000080>I took the <col=800000>Mayor<col=000080> to <col=800000>Catherine<col=000080> to get the <col=800000>By-Law<col=000080> changed.",
    "<col=000080>However, she first insisted that I review the <col=800000>Form<col=000080> I submitted",
    "<col=000080>earlier with her. Once that was done, she then gave me",
    "<col=000080>another <col=800000>Form<col=000080> which I had signed by the <col=800000>Mayor<col=000080>, finalising the",
    "<col=000080>change to the <col=800000>By-Law<col=000080>. I should return to <col=800000>Arhein<col=000080> and let him",
    "<col=000080>know."
  ]],
  [4882, 40, 25, [
    "<col=000080>I returned to <col=800000>Arhein<col=000080> and let him know about the <col=800000>By-Law<col=000080>",
    "<col=000080>change. He asked me to take the <col=800000>Current Duck<col=000080> out to track the",
    "<col=000080>local currents for him. To do so, I'll need to sail over to the",
    "<col=000080><col=800000>Small Island<col=000080> east of the <col=800000>Catherby<col=000080> docks, release the <col=800000>Duck<col=000080>,",
    "<col=000080>follow it, and then pick it up from wherever it goes."
  ]],
  [5127, 40, 25, [
    "<col=000080>I returned to <col=800000>Arhein<col=000080> and let him know about the <col=800000>By-Law<col=000080>",
    "<col=000080>change. He then asked me to take the <col=800000>Current Duck<col=000080> out to",
    "<col=000080>track the local currents for him, which I did. I should now",
    "<col=000080>return to him and let him know."
  ]],
];

async function journal(t, stage, items = [], charted = false) {
  const f = actor(t, { at: SHOP, stage, items, attributes: { "current-affairs:currents-charted": charted } });
  h.tick(f);
  const from = f.calls.length;
  await h.dispatch(f, { type: "widget_action", widgetId: (399 << 16) | 7, groupId: 399, childId: 7, slot: 208, buttonNum: 2, option: "Read journal" });
  return f.calls.slice(from).filter(({ name, args }) => name === "sendString" && args[1] >>> 16 === 119 && (args[1] & 65535) >= 11)
    .map(({ args }) => args[0]);
}

for (const [tick, stage, count, active] of openings) test(`3467 t${tick}: journal at ${stage}`, async (t) => {
  assert.deepEqual(await journal(t, stage, [], tick === 5127), [...history.slice(0, count), ...active]);
});

test("stage 20 sends the player to Harry before the catch and Arhein afterwards", async (t) => {
  const before = await journal(t, 20), after = await journal(t, 20, [MAYOR]);
  assert.match(before.at(-1), /Harry/);
  assert.ok(!before.includes(history[18]));
  assert.match(after.at(-1), /Arhein/);
  assert.ok(after.includes(history[18]));
});

test("3467 t4630: Fish-in after the catch sends the bowl refusal as spam", async (t) => {
  const f = actor(t, { at: SHOP, stage: 20, items: [TINY_NET, MAYOR], attributes: BOUGHT });
  h.tick(f);
  await h.clickObject(f, AQUARIUM, TANK);
  assert.equal(f.messages.at(-1)?.text, "You can't fish here as you don't have a suitable bowl to put your fish in.");
  assert.equal(f.messages.at(-1)?.type, h.core.ChatType.SPAM);
});

for (const name of ["Harry, the kit", "Harry, the kit lost"]) test(name + ": net before bowl", async (t) => {
  const f = await begin(t, TALKS[name]);
  for (let i = 0; i < 30 && await step(f); i++);
  assert.ok(slotOf(f, TINY_NET) >= 0 && slotOf(f, TINY_NET) < slotOf(f, BOWL));
});
