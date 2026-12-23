// Run after `yarn build`: node --test tests/mixology-hopper.test.cjs
// The hopper: the animation first, the paste and its box a tick later. rsprox.net recordings 4186 (ticks 129-132) and
// 4187 (ticks 103-105), normal world 367, revision 238.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const M = require("./mixology-harness.cjs");
const { Shared, PM } = M;

const HOPPER = { id: Shared.OBJECT.HOPPER_ID, x: 1394, y: 9322 };
const AT_HOPPER = [1394, 9321];
const TWO_AWAY = [1395, 9319];
const { mox: MOX, aga: AGA } = Shared.ITEM.PASTE;
const IN_MIXER = Shared.VARBIT.AVAILABLE;
const BUSY = 12393;
const MESBOX = 115; // ChatType.MESBOX
const SHOWN = /^(anim|varbit|sound|chat|loc)/;
const paste = (id, amount) => new (PM.getCoreApi().Item)(id, amount);
const withPaste = (t, at = AT_HOPPER, options = {}) => M.actor(t, at, { items: [paste(MOX, 60)], ...options });

before(M.start);
after(M.stop);

test("walked up to: the animation the tick after arriving, the paste and the box one tick on (4186 t129-130, 4187 t103-104)", async (t) => {
  const f = withPaste(t, TWO_AWAY);
  await M.click(f, HOPPER);
  for (let i = 0; i < 6; i++) M.tick(f);
  const arrived = Number(f.seen.filter((line) => line.includes(" step ")).at(-1).split(" ")[0]);
  assert.deepEqual(M.at(f, arrived + 1, SHOWN), ["anim human_alchemy01_hopper01_interact01"]);
  assert.deepEqual(M.at(f, arrived + 2, SHOWN).sort(), [
    `chat ${MESBOX} You deposit the following into the mixer: 60 Mox paste`, "sound 2739 0", `varbit ${IN_MIXER.mox}=60`, `varbit ${BUSY}=1`,
  ].sort());
  assert.equal(M.count(f, MOX), 0);
});

test("walking off closes the box and ends busy (4186 t132, 4187 t105)", async (t) => {
  const f = withPaste(t);
  await M.click(f, HOPPER);
  M.tick(f);
  M.tick(f);
  assert.equal(M.varbit(f, BUSY), 1);
  await M.walk(f, 1392, 9322);
  M.tick(f);
  assert.equal(M.varbit(f, BUSY), 0);
});

const onDepositTick = {
  "a walk click": (f) => M.walk(f, 1392, 9322),
  "a second hopper click": (f) => M.click(f, HOPPER),
  "a click on the refiner": (f) => M.click(f, { id: Shared.OBJECT.REFINER_ID, x: 1399, y: 9312 }),
};
for (const [what, act] of Object.entries(onDepositTick)) {
  test(`${what} on the tick the paste goes in is ignored: the box stays up, still busy`, async (t) => {
    const f = withPaste(t);
    await M.click(f, HOPPER);
    M.tick(f);
    await act(f);
    for (let i = 0; i < 3; i++) M.tick(f);
    assert.deepEqual(f.seen.filter((line) => / (chat|varbit 12393)/.test(line)), [
      `2 chat ${MESBOX} You deposit the following into the mixer: 60 Mox paste`, `2 varbit ${BUSY}=1`,
    ]);
    assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], AT_HOPPER);
    await M.walk(f, 1392, 9322);
    M.tick(f);
    assert.equal(M.varbit(f, BUSY), 0);
    assert.notDeepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], AT_HOPPER);
  });
}

test("a walk click in the hopper click's own tick: no deposit, and the walk goes on", async (t) => {
  const f = withPaste(t);
  await M.click(f, HOPPER);
  await M.walk(f, 1392, 9322);
  for (let i = 0; i < 4; i++) M.tick(f);
  assert.equal(M.count(f, MOX), 60);
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [1392, 9322]);
});

test("Continue closes the box and ends busy", async (t) => {
  const f = withPaste(t);
  await M.click(f, HOPPER);
  M.tick(f);
  M.tick(f);
  f.p.getDialogueManager().advance();
  assert.equal(M.varbit(f, BUSY), 0);
});

test("two pastes, one over what the hopper holds: the rest stays in the inventory", async (t) => {
  const f = M.actor(t, AT_HOPPER, { items: [paste(MOX, 410), paste(AGA, 400)], vars: { [IN_MIXER.aga]: 2700 } });
  await M.click(f, HOPPER);
  M.tick(f);
  M.tick(f);
  assert.deepEqual(M.at(f, 2, /^chat/), [`chat ${MESBOX} You deposit the following into the mixer: 410 Mox paste 300 Aga paste`]);
  assert.deepEqual([M.count(f, MOX), M.count(f, AGA)], [0, 100]);
});

test("paste used on the hopper goes in the same way", async (t) => {
  const f = withPaste(t);
  await f.c.dispatch([{ type: "item_on_object", itemId: MOX, slot: 0, objectId: HOPPER.id, x: HOPPER.x, y: HOPPER.y }]);
  M.tick(f);
  M.tick(f);
  assert.equal(M.varbit(f, IN_MIXER.mox), 60);
});

const interruptions = {
  "a teleport": (f) => f.p.moveTo(new (PM.getCoreApi().Location)(3222, 3218, 0)),
  "a logout": (f) => M.logout(f),
  "death": (f) => f.p.setHitpoints(0),
  "the paste gone": (f) => f.p.getInventory().setItem(0, paste(-1, 0)),
};
for (const [what, interrupt] of Object.entries(interruptions)) {
  test(`${what} between the animation and the deposit: nothing goes in, no box, not busy`, async (t) => {
    const f = withPaste(t);
    await M.click(f, HOPPER);
    M.tick(f);
    const before = M.count(f, MOX);
    interrupt(f);
    const left = M.count(f, MOX);
    for (let i = 0; i < 3; i++) M.tick(f);
    assert.equal(before, 60);
    assert.equal(M.count(f, MOX), left);
    assert.equal(Shared.get(f.p, IN_MIXER.mox), 0);
    assert.notEqual(M.varbit(f, BUSY), 1);
    assert.ok(!f.seen.some((line) => line.includes("deposit the following")));
  });
}

test("clicked twice in one tick: one deposit, one box", async (t) => {
  const f = withPaste(t);
  await M.click(f, HOPPER);
  await M.click(f, HOPPER);
  M.tick(f);
  M.tick(f);
  M.tick(f);
  assert.equal(M.varbit(f, IN_MIXER.mox), 60);
  assert.equal(f.seen.filter((line) => line.includes(" chat ")).length, 1);
});

test("the refusals still come at once and set nothing", async (t) => {
  const none = M.actor(t, AT_HOPPER);
  await M.click(none, HOPPER);
  M.tick(none);
  assert.deepEqual(M.at(none, 1, SHOWN), [`chat ${MESBOX} You'll need some Mox, Aga or Lyre paste to deposit here.`]);
  const full = withPaste(t, AT_HOPPER, { vars: { [IN_MIXER.mox]: Shared.HOPPER_CAPACITY } });
  await M.click(full, HOPPER);
  M.tick(full);
  assert.deepEqual(M.at(full, 1, SHOWN), [`chat ${MESBOX} The mixer can't hold any more of the paste you're carrying.`]);
});
