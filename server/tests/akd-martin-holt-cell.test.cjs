// Run after `yarn build`: node --test tests/akd-martin-holt-cell.test.cjs
// A Kingdom Divided: Martin Holt is in a cell with no way in, so he is talked to through its bars (rsprox revision 243,
// ticks 12584-12589). Lady Lovakengj's favour needs it: his words are what put Jorra in the Graveyard of Heroes.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "a_kingdom_divided";
const MARTIN_SPAWN = [1434, 9946, 0], MARTIN = 8497, MARTIN_JAILED = 10892, JORRA_SPAWN = [1496, 3557, 0], JORRA = 11141;
const HELPED = "quest.a_kingdom_divided.helped.lovakengj", TOLD = "quest.a_kingdom_divided.martin-prison-told";
const LOVAKENGJ_VARBIT = 12320;

before(() => h.setup([[1434, 9946], [1496, 3557]], { definitions: true }));
after(() => h.teardown());

/** At the meeting, sent to Martin by Commander Fullore. The login sends the House's varbit, which Quest Helper reads. */
async function sentToMartin(t, at, helped = 6, stage = 122) {
  const f = h.actor(t, { stage, at, attributes: { "quest.a_kingdom_divided.recruited": 31, [HELPED]: helped } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  await h.dispatch(f, { type: "interface_close" }); // the login's welcome screen
  return f;
}

async function click(f, npc) {
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 30 && !h.shown(f); i++) h.tick(f);
}

const corridorCases = [
  [[1437, 9946, 0], MARTIN_SPAWN],
  [[1437, 9945, 0], MARTIN_SPAWN],
  [[1437, 9947, 0], MARTIN_SPAWN],
  [[1438, 9946, 0], MARTIN_SPAWN],
  [[1440, 9950, 0], MARTIN_SPAWN],
  [[1437, 9946, 0], [1432, 9945, 0]],
  [[1440, 9950, 0], [1433, 9947, 0]],
];

for (const [at, martinAt] of corridorCases) {
  test(`Martin answers through the bars, clicked from ${at[0]},${at[1]} with Martin at ${martinAt[0]},${martinAt[1]}`, async (t) => {
    const f = await sentToMartin(t, at);
    const martin = h.spawn(f, MARTIN, martinAt);
    assert.equal(martin.getContentId(f.player), MARTIN_JAILED);
    assert.equal(f.player.getPacketSender().getVarbit(LOVAKENGJ_VARBIT), 4);
    const said = await h.converse(f, () => click(f, martin));
    assert.ok(said.some((line) => line.includes("Evil only triumphs when the good do nothing")), said.join("\n"));
    assert.equal(f.player.getAttribute(TOLD), 1);
    assert.equal(f.player.getPacketSender().getVarbit(LOVAKENGJ_VARBIT), 6);
    assert.ok(f.player.getLocation().getX() >= 1437, "the player stays outside the cell");
  });
}

for (const helped of [0, 5]) {
  test(`Martin withholds the passphrase before Fullore sends the player (favour ${helped})`, async (t) => {
    const f = await sentToMartin(t, [1437, 9946, 0], helped);
    const martin = h.spawn(f, MARTIN, [1433, 9946, 0]);
    const before = f.player.getPacketSender().getVarbit(LOVAKENGJ_VARBIT);
    const said = await h.converse(f, () => click(f, martin));
    assert.ok(!said.some((line) => line.includes("Evil only triumphs")), said.join("\n"));
    assert.equal(f.player.getAttribute(TOLD) ?? 0, 0);
    assert.equal(f.player.getPacketSender().getVarbit(LOVAKENGJ_VARBIT), before);
  });
}

test("the earlier Legless Faun conversation is still available", async (t) => {
  const f = await sentToMartin(t, [1437, 9946, 0], 0, 76);
  const martin = h.spawn(f, 10890, [1438, 9946, 0]);
  await click(f, martin);
  assert.match(h.shown(f)?.text ?? "", /Now this is more like it!/);
  assert.equal(f.player.getAttribute(TOLD) ?? 0, 0);
});

test("the prison conversation records the passphrase when Martin says it", async (t) => {
  const f = await sentToMartin(t, [1437, 9946, 0]);
  const martin = h.spawn(f, MARTIN, [1433, 9946, 0]);
  const jorra = h.spawn(f, JORRA, JORRA_SPAWN);
  const before = jorra.getContentId(f.player);
  const assertWaiting = () => {
    assert.equal(f.player.getAttribute(TOLD) ?? 0, 0);
    assert.equal(f.player.getPacketSender().getVarbit(LOVAKENGJ_VARBIT), 4);
    assert.equal(jorra.getContentId(f.player), before);
  };

  await click(f, martin);
  assert.equal(h.shown(f)?.text, "Martin!");
  assertWaiting();
  await h.dispatch(f, { type: "interface_close" });
  assert.equal(h.shown(f), null);
  assertWaiting();

  await click(f, martin);
  assert.equal(h.shown(f)?.text, "Martin!");
  for (let i = 0; i < 30 && h.shown(f) && !h.shown(f).text.includes("Evil only triumphs"); i++) {
    assertWaiting();
    await h.continueLine(f);
  }
  assert.match(h.shown(f)?.text ?? "", /Evil only triumphs/);
  assert.equal(f.player.getAttribute(TOLD), 1);
  assert.equal(f.player.getPacketSender().getVarbit(LOVAKENGJ_VARBIT), 6);
  assert.notEqual(jorra.getContentId(f.player), before);
  await h.dispatch(f, { type: "interface_close" });
  assert.equal(f.player.getAttribute(TOLD), 1);
});

test("after the talk Jorra is in the Graveyard of Heroes and takes the passphrase", async (t) => {
  const f = await sentToMartin(t, [1437, 9946, 0]);
  const jorra = h.spawn(f, JORRA, JORRA_SPAWN);
  const before = jorra.getContentId(f.player);
  await h.converse(f, () => click(f, h.spawn(f, MARTIN, MARTIN_SPAWN)));
  assert.notEqual(jorra.getContentId(f.player), before);
  f.player.moveTo(new h.core.Location(1496, 3556, 0));
  h.tick(f);
  const said = await h.converse(f, () => click(f, jorra), ["Evil only triumphs when the good do nothing."]);
  assert.equal(f.player.getAttribute("quest.a_kingdom_divided.jorra-task"), 1, said.join("\n"));
});

for (const stage of [76, 100]) {
  test(`the prison conversation is unavailable at stage ${stage}`, async (t) => {
    const f = await sentToMartin(t, [1437, 9946, 0], 6, stage);
    const martin = h.spawn(f, MARTIN, MARTIN_SPAWN);
    assert.equal(martin.getContentId(f.player), MARTIN_JAILED);
    await click(f, martin);
    assert.equal(h.shown(f), null);
    assert.equal(f.player.getAttribute(TOLD) ?? 0, 0);
  });
}

test("a closed prison gate still blocks Talk-to from outside", async (t) => {
  const f = await sentToMartin(t, [1439, 9954, 0]);
  const martin = h.spawn(f, MARTIN, [1436, 9947, 0]);
  assert.equal(h.core.RegionManager.canMove(1439, 9954, 1439, 9953, 0, 1, 1, null), false);
  await click(f, martin);
  assert.equal(h.shown(f), null);
  assert.equal(f.player.getAttribute(TOLD) ?? 0, 0);
});

test("Talk-to near the gate starts at the bars, after walking down the corridor", async (t) => {
  const f = await sentToMartin(t, [1438, 9951, 0]);
  const martin = h.spawn(f, MARTIN, [1433, 9946, 0]);
  await f.connection.dispatch([{ type: "npc_option", index: martin.getIndex(), clickType: 1 }]);
  h.worldTick(f);
  assert.equal(h.shown(f), null, "no dialogue by the gate");
  for (let i = 0; i < 20 && !h.shown(f); i++) h.worldTick(f);
  assert.equal(h.shown(f)?.text, "Martin!");
  assert.ok(f.player.getLocation().equals(new h.core.Location(1437, 9946, 0)));
});

test("another movement click cancels the approach from the gate", async (t) => {
  const f = await sentToMartin(t, [1438, 9951, 0]);
  const martin = h.spawn(f, MARTIN, [1433, 9946, 0]);
  await f.connection.dispatch([{ type: "npc_option", index: martin.getIndex(), clickType: 1 }]);
  h.worldTick(f);
  assert.equal(h.shown(f), null);
  await f.connection.dispatch([{ type: "move", worldX: 1438, worldY: 9951, modifierFlags: 0 }]);
  for (let i = 0; i < 20; i++) h.worldTick(f);
  assert.equal(h.shown(f), null);
  assert.equal(f.player.getAttribute(TOLD) ?? 0, 0);
});

test("Martin changing form while the player approaches cancels the talk", async (t) => {
  const f = await sentToMartin(t, [1438, 9951, 0]);
  const martin = h.spawn(f, MARTIN, [1433, 9946, 0]);
  await f.connection.dispatch([{ type: "npc_option", index: martin.getIndex(), clickType: 1 }]);
  h.worldTick(f);
  assert.equal(h.shown(f), null);
  h.quest().setStage(f.player, 200);
  assert.notEqual(martin.getContentId(f.player), MARTIN_JAILED);
  for (let i = 0; i < 20; i++) h.worldTick(f);
  assert.equal(h.shown(f), null);
  assert.equal(f.player.getAttribute(TOLD) ?? 0, 0);
});

test("Talk-to cannot reach the cell from another floor", async (t) => {
  const f = await sentToMartin(t, [1437, 9946, 1]);
  const martin = h.spawn(f, MARTIN, MARTIN_SPAWN);
  await click(f, martin);
  assert.equal(h.shown(f), null);
});

const route = (f, npc, clickType = 1) => {
  const event = { player: f.player, npc, npcId: npc.getContentId(f.player), clickType, range: 1, ignoreProjectileClip: false, reachDiagonal: false };
  h.PM.emitNpcRoute(event);
  return [event.range, event.ignoreProjectileClip];
};

test("the longer reach is only from the corridor, not from behind the cell's other walls", async (t) => {
  // The cells north and south of his, and the tiles west of it.
  for (const at of [[1434, 9949, 0], [1434, 9943, 0], [1431, 9946, 0], [1431, 9945, 0]]) {
    const f = await sentToMartin(t, at);
    assert.deepEqual(route(f, h.spawn(f, MARTIN, MARTIN_SPAWN)), [1, false], at.join());
  }
  const f = await sentToMartin(t, [1431, 9946, 0]);
  await click(f, h.spawn(f, MARTIN, MARTIN_SPAWN));
  assert.equal(h.shown(f), null);
  assert.equal(f.player.getAttribute(TOLD) ?? 0, 0);
});

test("nobody else's reach changes", async (t) => {
  const f = await sentToMartin(t, [1437, 9946, 0]);
  const martin = h.spawn(f, MARTIN, MARTIN_SPAWN);
  assert.deepEqual(route(f, martin), [5, true]);
  assert.deepEqual(route(f, martin, 0), [1, false], "item-on-NPC keeps ordinary reach");
  // His other forms: at the castle, at the Forthos Ruins and at the Kingstown protest.
  for (const id of [10890, 7609, 7017]) assert.deepEqual(route(f, h.spawn(f, id, MARTIN_SPAWN)), [1, false], String(id));
  // Before the quest the cell's occupant is not him.
  const early = h.actor(t, { stage: 0, at: [1437, 9946, 0] });
  const occupant = h.spawn(early, MARTIN, MARTIN_SPAWN);
  assert.notEqual(occupant.getContentId(early.player), MARTIN_JAILED);
  assert.deepEqual(route(early, occupant), [1, false]);
});
