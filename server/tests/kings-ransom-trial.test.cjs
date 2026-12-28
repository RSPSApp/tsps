// Run after `yarn build`: node --test tests/kings-ransom-trial.test.cjs
// King's Ransom: Anna's trial, played from the desk in the player's own courtroom (recording local 1003265, t1273-1897).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { h, converse, actor, tile, varbit, varbits, has, camera, offset, npcsOf, assertRestored, until } = require("./kings-ransom-harness.cjs");

const DESK = [1821, 4271], STAND = 4338, JURY = 4334, PROSECUTOR = 4337, ANNA = 969, THREAD = 1809;
before(() => h.setup([[1819, 4270], [2737, 3469]]));
after(() => h.teardown());

async function enterCourt(t, { stage = 30, items = [THREAD] } = {}) {
  const f = actor(t, stage, [2737, 3470, 0], { items });
  await h.clickObject(f, 26017, [2737, 3469]);
  await h.continueLine(f);
  await h.choose(f, "Yes, I'm ready.");
  await until(f, () => tile(f)[1] !== 3470);
  f.at = offset(f, DESK);
  return f;
}
const opened = async (t, options) => {
  const f = await enterCourt(t, options);
  await until(f, () => h.shown(f), 20);
  await converse(f, () => {});
  return f;
};
const local = (f, [x, y]) => [x + f.at[0], y + f.at[1]];
const clickJudge = (f) => () => h.clickObject(f, 25956, local(f, [1819, 4275]));
async function call(f, ...picks) {
  if (!h.shown(f)) await clickJudge(f)();
  const lines = await converse(f, () => {}, picks);
  h.ticks(f, 3);
  return lines;
}
const ask = (f, ...picks) => converse(f, () => h.talk(f, npcsOf(f, STAND)[0]), picks);
const closeMenu = (f) => { f.player.getPacketSender().sendInterfaceRemoval(); f.player.getDialogueManager().reset(); h.tick(f); };
const DOG = ["Dog handler"], BUTLER = ["Butler"], MAID = ["Next page", "Maid"], COOK = ["Next page", "Cook"];

test("the opening: seated in a copy, the cameras in order, the gavel, the case and the witness menu", async (t) => {
  const f = await enterCourt(t);
  assert.notDeepEqual(f.at, [0, 0], "a copy, not the shared room");
  assert.deepEqual([PROSECUTOR, ANNA, STAND, JURY].map((id) => npcsOf(f, id).length), [1, 1, 0, 1], "nobody on the stand yet");
  assert.equal(varbit(f, 6719), 2, "the minimap is off");
  assert.equal(f.calls.findLast((c) => c.name === "sendHideNpcOps").args[0], false, "the witnesses can be clicked");
  await until(f, () => h.shown(f), 20);
  assert.equal(h.shown(f).text, "This court is now in session.");
  assert.deepEqual(camera(f).filter((c) => c.name === "sendCameraMoveTo").slice(0, 5).map((c) => [c.args[0] - f.at[0], c.args[1] - f.at[1], c.args[2]]),
    [[1819, 4258, 500], [1819, 4264, 500], [1819, 4266, 500], [1819, 4267, 500], [1819, 4267, 500]]);
  const lines = await converse(f, () => {});
  for (const thing of ["dagger", "thread", "poison"]) assert.ok(lines.some((l) => l.includes(`The prosecution presents the ${thing} as evidence.`)));
  assert.match(lines.at(-1), /^MENU\[Choose your witness:\]: Handyman\|Dog handler\|Butler\|Next page$/);
  assert.ok(f.calls.some((c) => c.name === "sendObjectAnimation" && c.args[1].getId() === 6899), "the gavel");
});

test("three good arguments and the thread acquit her", async (t) => {
  const f = await opened(t);
  await call(f, ...DOG);
  assert.equal(varbit(f, 3907), 2);
  const said = await ask(f, "Ask about the poison", "Ask about the poison");
  assert.equal(said.filter((l) => l.includes("Order! ORDER!")).length, 1, "a repeated argument moves nobody");
  assert.deepEqual([varbit(f, 3912), varbit(f, 3898)], [1, 1]);
  closeMenu(f);
  await call(f, ...BUTLER);
  await ask(f, "Ask about the dagger", "Ask about the thread");
  assert.deepEqual([varbit(f, 3913), varbit(f, 3898), varbit(f, 3900)], [1, 2, 1]);
  assert.equal(h.stage(f), 30);
  closeMenu(f);
  await call(f, ...MAID);
  const verdict = await ask(f, "Ask about the night of the murder");
  assert.ok(verdict.some((l) => l.includes("NOT GUILTY")));
  assert.deepEqual([h.stage(f), has(f, THREAD), varbit(f, 3907)], [35, 0, 0]);
  assert.deepEqual(f.calls.filter((c) => c.name === "sendJingle").map((c) => c.args[0]), [272]);
  assert.equal(varbits(f, 3898).at(-1), 3);
  // The room can still be talked round, then left.
  assert.ok((await converse(f, () => h.talk(f, npcsOf(f, PROSECUTOR)[0]))).length > 0);
  assert.ok((await converse(f, clickJudge(f))).length > 0);
  await h.clickObject(f, 26042, local(f, [1820, 4268]));
  await until(f, () => tile(f)[0] === 2737);
  h.ticks(f, 6);
  assert.deepEqual(tile(f), [2737, 3471, 0]);
  assertRestored(f);
  assert.equal(npcsOf(f, STAND).length, 0);
});

test("a careless question counts against her and wins nothing", async (t) => {
  const f = await opened(t);
  await call(f, ...COOK);
  const said = await ask(f, "Ask about the night of the murder");
  assert.ok(said.some((l) => l.includes("Order! ORDER!")));
  assert.deepEqual([varbit(f, 3914), varbit(f, 3899), varbit(f, 3898) ?? 0], [1, 1, 0]);
  assert.ok(f.calls.some((c) => c.name === "sendObjectAnimation" && c.args[1].getId() === 6908), "the jury shakes its heads");
});

test("leaving is a recess: the case starts over", async (t) => {
  const f = await opened(t);
  await call(f, ...DOG);
  await ask(f, "Ask about the poison");
  closeMenu(f);
  await h.clickObject(f, 26042, local(f, [1820, 4268]));
  await until(f, () => tile(f)[0] === 2737);
  assert.deepEqual([varbit(f, 3912), varbit(f, 3898), varbit(f, 3907), h.stage(f)], [0, 0, 0, 30]);
});

test("without the thread it cannot be argued; the gardener has only that to answer", async (t) => {
  const f = await opened(t, { items: [] });
  await call(f, ...DOG);
  const said = await ask(f);
  assert.ok(!said.at(-1).includes("thread"), said.at(-1));
  const g = await opened(t);
  await call(g, "Next page", "Gardener");
  const gardener = await ask(g, "Ask about the thread");
  assert.ok(gardener.some((l) => l.includes("You show them the thread.")), JSON.stringify(gardener));
  assert.equal(varbit(g, 3900), 1);
});

test("Anna and the prosecutor answer from the desk; a second witness replaces the first", async (t) => {
  const f = await opened(t);
  closeMenu(f);
  assert.deepEqual(await converse(f, () => h.talk(f, npcsOf(f, ANNA)[0])), ["Anna: Don't waste time talking to me, defend me!"]);
  assert.ok((await converse(f, () => h.talk(f, npcsOf(f, PROSECUTOR)[0]))).some((l) => l.includes("fingerprints of Anna Sinclair")));
  await call(f, ...DOG);
  await call(f, "Handyman");
  assert.deepEqual(varbits(f, 3907).slice(-3), [2, 0, 1]);
});

test("a logout in court is saved upstairs", async (t) => {
  const f = await enterCourt(t);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(tile(f), [2737, 3471, 0]);
});

test("a save from the courtroom that was not a copy wakes at the top of the stairs", (t) => {
  for (const stage of [30, 35]) {
    const f = actor(t, stage, [1821, 4271, 0]);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.deepEqual(tile(f), [2737, 3471, 0]);
  }
});
