// Run after `yarn build`: node --test tests/current-affairs-catch.test.cjs
// Catching the mayor in Harry's aquarium. Beside the tank the net goes in as the click is answered (rsprox.com a1f3b1ae t1023,
// ec55f06b t4059), after a walk two ticks after its last step (rsprox.net 3467 t4623-4625).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, AWAY, CLICKS, readyToTeleport, setup, actor, box, SHOP, TANK, TINY_NET, BOWL, MAYOR, AQUARIUM, ANSWERED, BOUGHT, CHARCOAL, HARRY, slotOf } = require("./helpers/current-affairs.cjs");

const CATCH_ANIMATION = 827, CATCH_SOUND = 2603, FURTHER = [2831, 3447, 0], REACH_TICKS = 12;
h.tick = h.worldTick;
before(setup);
after(() => h.teardown());

function fisher(t, at) {
  const f = actor(t, { at, stage: 20, items: [TINY_NET, BOWL], attributes: { ...ANSWERED, ...BOUGHT } }), sender = f.player.getPacketSender();
  const send = sender.sendSound;
  f.sounds = [];
  sender.sendSound = function (id, ...rest) {
    f.sounds.push([f.tick, id]);
    return send.call(this, id, ...rest);
  };
  readyToTeleport(f);
  h.tick(f);
  return f;
}
const netOnTank = (f) => ({ type: "item_on_object", itemId: TINY_NET, slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === TINY_NET), widgetId: 149 << 16, objectId: AQUARIUM, x: TANK[0], y: TANK[1] });
const fishIn = { type: "object_option", id: AQUARIUM, x: TANK[0], y: TANK[1], clickType: 1 };
const caught = (f) => [MAYOR, BOWL].map((id) => f.player.getInventory().getAmount(id));
const fishing = (f) => f.player.getSkillManager().getExperience(h.core.Skill.FISHING);
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];

for (const [way, click] of Object.entries({ "the net used on it": netOnTank, "its Fish-in": () => fishIn })) {
  test(`beside the tank, ${way}: the mayor on the tick the click is answered`, async (t) => {
    const f = fisher(t, SHOP), xp = fishing(f);
    await f.connection.dispatch([click(f)]);
    h.tick(f);
    assert.deepEqual(caught(f), [1, 0]);
    assert.deepEqual(f.animations.filter(({ id }) => id === CATCH_ANIMATION), [{ tick: f.tick, id: CATCH_ANIMATION }]);
    assert.deepEqual(f.sounds, [[f.tick, CATCH_SOUND]]);
    assert.equal(fishing(f), xp + 1);
    assert.equal(h.shown(f).text, "You wave the net around and you catch a tiny mayorfish!");
  });
}

/** From a few tiles away, up to the tick of the last step. */
async function walkUp(f) {
  await f.connection.dispatch([netOnTank(f)]);
  let last = at(f).join();
  for (let i = 0, moved = false; i < REACH_TICKS; i++) {
    h.tick(f);
    const now = at(f).join();
    if (moved && now === last) assert.fail("the walk was over before the check");
    moved ||= now !== last;
    last = now;
    if (Math.abs(at(f)[0] - TANK[0]) + Math.abs(at(f)[1] - TANK[1]) === 1) return;
  }
  assert.fail(`never reached the tank: ${at(f)}`);
}

test("after a walk: the mayor two ticks after its last step", async (t) => {
  const f = fisher(t, FURTHER);
  await walkUp(f);
  assert.deepEqual(caught(f), [0, 1]);
  h.tick(f);
  assert.deepEqual(caught(f), [0, 1]);
  h.tick(f);
  assert.deepEqual(caught(f), [1, 0]);
});

for (const [way, leave] of Object.entries(AWAY)) {
  test(`${way} right after the last step: nothing is caught`, async (t) => {
    const f = fisher(t, FURTHER);
    await walkUp(f);
    await leave(f);
    f.connection.processTurnPackets();
    h.ticks(f, 12);
    assert.equal(caught(f)[0], 0);
    assert.deepEqual(f.sounds.filter(([, id]) => id === CATCH_SOUND), []);
  });
}

test("a creation menu opened on the tick before the catch: nothing is caught and it stays", async (t) => {
  const f = fisher(t, FURTHER);
  await walkUp(f);
  h.tick(f);
  f.player.getPacketSender().sendCreationMenu(new h.core.CreationMenu("How many?", [TINY_NET], { execute: () => {} }));
  h.ticks(f, 3);
  assert.deepEqual([caught(f), box(f)[0], f.player.getCreationMenu() != null], [[0, 1], -1, true]);
});

test("a step away right after the last step: nothing is caught", async (t) => {
  const f = fisher(t, FURTHER);
  await walkUp(f);
  await CLICKS["a one-tile walk"](f);
  h.ticks(f, 6);
  assert.notDeepEqual(at(f), SHOP.slice(0, 2));
  assert.deepEqual(caught(f), [0, 1]);
});

test("the bank opened right after the last step: nothing is caught and it stays", async (t) => {
  const f = fisher(t, FURTHER);
  await walkUp(f);
  f.player.getBank(0).open();
  h.ticks(f, 3);
  assert.deepEqual([caught(f), box(f)[0], f.player.getInterfaceId()], [[0, 1], -1, 12]);
});

test("two clicks on one tick catch one mayor", async (t) => {
  const f = fisher(t, SHOP), xp = fishing(f);
  await f.connection.dispatch([netOnTank(f), netOnTank(f)]);
  h.ticks(f, 4);
  assert.deepEqual([caught(f), fishing(f)], [[1, 0], xp + 1]);
});

const covers = {
  creation: [(f, s) => s.sendCreationMenu(new h.core.CreationMenu("How many?", [TINY_NET], { execute() {} })), (s) => s.isSubInterfaceOpen(270)],
  amount: [(f, s) => { f.player.setEnteredAmountAction({ execute() {} }); s.sendEnterAmountPrompt("How many?"); }, (s) => s.hasInputPrompt()],
  text: [(f, s) => { f.player.setEnteredSyntaxAction({ execute() {} }); s.sendEnterInputPrompt("Name?"); }, (s) => s.hasInputPrompt()],
  message: [(f) => h.core.StatementDialogue.send(f.player, "Other."), (s) => s.getChatboxGroupId() === 229],
  menu: [(f) => h.PM.createApi("OtherTankMenu").sendMultiChatboxPrompt(f.player, "Other", "One", () => {}, "Two", () => {}), (s) => s.getChatboxGroupId() === 219],
};
for (const target of [(161 << 16) | 16, (161 << 16) | 18, (164 << 16) | 16]) {
  covers[target] = [(f, s) => s.sendSubInterface(target, 119, 0), (s) => s.getSubInterfaceAt(target)?.groupId === 119];
}
for (const [way, click] of Object.entries(CLICKS)) covers[way] = [click, () => true];
for (const wait of [0, 1]) for (const [way, [open, stays]] of Object.entries(covers)) {
  test(`walk T+${wait}: ${way} cancels the catch`, async (t) => {
    const f = fisher(t, FURTHER), sender = f.player.getPacketSender(), xp = fishing(f);
    await walkUp(f);
    h.ticks(f, wait);
    await open(f, sender);
    h.ticks(f, 4);
    assert.deepEqual([caught(f), fishing(f), stays(sender)], [[0, 1], xp, true]);
    assert.ok(!f.sounds.some(([, id]) => id === CATCH_SOUND));
  });
}

for (const action of ["Drop", "Talk-to"]) test(`walk T+1: ${action} cancels the catch`, async (t) => {
  const f = fisher(t, FURTHER), xp = fishing(f);
  f.player.getInventory().add(new h.core.Item(CHARCOAL, 1), false);
  const harry = h.spawn(f, HARRY, FURTHER);
  await walkUp(f);
  h.tick(f);
  assert.deepEqual(caught(f), [0, 1]);
  await f.connection.dispatch([action === "Drop"
    ? { type: "inventory_action", itemId: CHARCOAL, slot: slotOf(f, CHARCOAL), widgetId: 3214, option: "Drop" }
    : { type: "npc_option", index: harry.getIndex(), clickType: 1 }]);
  f.connection.processTurnPackets();
  h.ticks(f, 4);
  assert.deepEqual([caught(f), fishing(f)], [[0, 1], xp]);
  assert.ok(!f.sounds.some(([, id]) => id === CATCH_SOUND));
  if (action === "Drop") assert.equal(slotOf(f, CHARCOAL), -1);
  else {
    for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
    assert.ok(h.shown(f), JSON.stringify([at(f), f.messages, f.said]));
  }
});

for (const type of [0, 1, 3]) test(`walk T+1: only a non-modal window lets the catch land (type ${type})`, async (t) => {
  const f = fisher(t, FURTHER), sender = f.player.getPacketSender();
  await walkUp(f);
  h.tick(f);
  sender.sendSubInterface((161 << 16) | 18, 119, type);
  h.tick(f);
  assert.deepEqual(caught(f), type === 1 ? [1, 0] : [0, 1]);
  assert.ok(sender.isSubInterfaceOpen(119));
});
