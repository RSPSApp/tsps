// Run after `yarn build`: node --test tests/land-of-the-goblins-enclave-throw-out.test.cjs
// Taking a tribe's mail off in its enclave of the Goblin Temple: rsprox 1694 ticks 1748-1752, revision 226.
// Every plugin is loaded, on the real cache and map, and the mail comes off by the client's own packet.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const KEYS_STAGE = 34, EQUIPMENT_TAB = 387, BODY_WIDGET = 19, GOBLIN_FORM_BIT = 1 << 6, GOBLIN_FORM_VARBIT = 13612;
const LUMBRIDGE = [3222, 3218, 0], HALL = [3744, 4320, 0];
// Mail, enclave, the tile inside past the guard, the tile outside and the guard.
const ENCLAVES = [
  ["WHITE_GOBLIN_MAIL", "Saragorgak", [3731, 4320], [3733, 4320], 11319],
  ["YELLOW_GOBLIN_MAIL", "Yurkolgokh", [3734, 4330], [3736, 4328], 11321],
  ["BLACK_GOBLIN_MAIL", "Huzamogaarb", [3754, 4330], [3752, 4328], 11318],
  ["BLUE_GOBLIN_MAIL", "Ekeleshuun", [3757, 4320], [3755, 4320], 11316],
  ["ORANGE_GOBLIN_MAIL", "Narogoshuun", [3754, 4310], [3752, 4312], 11317],
  ["PURPLE_GOBLIN_MAIL", "Horogothgar", [3734, 4310], [3736, 4312], 11320],
];
const YELLOW = ENCLAVES[1], RECORDED_TILE = [3726, 4332, 0];
const PASS = 1;
const thrownOut = (tribe) => `You are thrown out of the ${tribe} enclave.`;
let core;

before(async () => {
  h.key = "land_of_the_goblins";
  await h.setup([[3744, 4320], [3720, 4300], [3770, 4340], [3222, 3218]]);
  core = h.core;
});
after(() => h.teardown());

/** A goblin who has just logged in at `at` wearing `mail` (GoblinMail.plugin.js takes the mail off a human). */
function wearer(t, mail, at) {
  const f = h.actor(t, { stage: KEYS_STAGE, at: [...at.slice(0, 2), 0], done: [], attributes: { "land-of-the-goblins:migration": 3, "quest.land_of_the_goblins.bits": GOBLIN_FORM_BIT } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(f.player.getPacketSender().getVarbit(GOBLIN_FORM_VARBIT), 1);
  f.player.getEquipment().setItem(core.Equipment.BODY_SLOT, new core.Item(core.ItemIdentifiers[mail], 1));
  h.ticks(f, 2);
  f.calls.length = 0;
  return f;
}
const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const teleport = (f, tile) => f.player.moveTo(new core.Location(...tile));
const undress = (f) => f.connection.dispatch([{
  type: "widget_action", widgetId: (EQUIPMENT_TAB << 16) | BODY_WIDGET, groupId: EQUIPMENT_TAB, childId: BODY_WIDGET, buttonNum: 1,
  itemId: f.player.getEquipment().getItems()[core.Equipment.BODY_SLOT].getId(), slot: -1,
}]);
const walk = (f, [x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false }]);
const boxes = (f) => f.messages.filter(({ text }) => text.startsWith("You are thrown out")).length;

test("the throw-out: a tick after the mail is off, outside two ticks later, the box a tick after that", async (t) => {
  const f = wearer(t, YELLOW[0], RECORDED_TILE);
  await undress(f);
  h.tick(f); // 1748
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.YELLOW_GOBLIN_MAIL), 1);
  assert.deepEqual([where(f), h.shown(f)?.text], [RECORDED_TILE.slice(0, 2), undefined]);
  h.tick(f); // 1749
  assert.deepEqual([boxes(f), h.shown(f)], [1, null], "a box without a continue");
  await walk(f, [3724, 4332]);
  h.tick(f); // 1750
  assert.deepEqual(where(f), RECORDED_TILE.slice(0, 2), "held while the screen fades");
  h.tick(f); // 1751
  assert.deepEqual(where(f), YELLOW[3]);
  h.tick(f); // 1752
  assert.deepEqual([boxes(f), h.shown(f).text], [2, thrownOut("Yurkolgokh")]);
  await h.continueLine(f);
  await walk(f, [3740, 4328]);
  h.ticks(f, 5);
  assert.deepEqual(where(f), [3740, 4328], "free to walk again");
});

test("each tribe's enclave throws out to its own guard's hall side; the hall and the mail kept on do not", async (t) => {
  for (const [mail, tribe, inside, outside] of ENCLAVES) {
    const f = wearer(t, mail, inside);
    await undress(f);
    h.ticks(f, 5);
    assert.deepEqual([where(f), h.shown(f)?.text], [outside, thrownOut(tribe)], mail);
  }
  for (const at of [HALL, ...ENCLAVES.map((enclave) => enclave[3])]) {
    const f = wearer(t, YELLOW[0], at);
    await undress(f);
    h.ticks(f, 5);
    assert.deepEqual([where(f), h.shown(f)?.text], [at.slice(0, 2), undefined]);
  }
  const f = wearer(t, YELLOW[0], RECORDED_TILE);
  f.player.getEquipment().refreshItems();
  h.ticks(f, 5);
  assert.deepEqual(where(f), RECORDED_TILE.slice(0, 2));
});

test("a teleport or a death during the throw-out is left alone", async (t) => {
  for (const wait of [1, 2, 3, 4]) {
    const f = wearer(t, YELLOW[0], RECORDED_TILE);
    await undress(f);
    h.ticks(f, wait);
    teleport(f, LUMBRIDGE);
    h.ticks(f, 5);
    assert.deepEqual([where(f), h.shown(f)?.text], [LUMBRIDGE.slice(0, 2), undefined], `teleported ${wait} ticks in`);
    await walk(f, [3222, 3221]);
    h.ticks(f, 5);
    assert.deepEqual(where(f), [3222, 3221], "free to walk");
    // The next one still works.
    teleport(f, RECORDED_TILE);
    f.player.getEquipment().refreshItems();
    h.ticks(f, 5);
    assert.deepEqual(where(f), YELLOW[3]);
  }
  const f = wearer(t, YELLOW[0], RECORDED_TILE);
  await undress(f);
  h.ticks(f, 2);
  f.player.isDying = true;
  h.ticks(f, 1);
  assert.deepEqual(where(f), RECORDED_TILE.slice(0, 2));
});

test("a logout at any point of the throw-out saves the player outside", async (t) => {
  for (const wait of [1, 2, 3, 4]) {
    const f = wearer(t, YELLOW[0], RECORDED_TILE);
    await undress(f);
    h.ticks(f, wait);
    assert.equal(f.player.getEquipment().getItems()[core.Equipment.BODY_SLOT].getId(), -1);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    assert.deepEqual(where(f), YELLOW[3], `${wait} ticks in`);
  }
  const dressed = wearer(t, YELLOW[0], RECORDED_TILE);
  h.PM.emitPlayerLogout({ player: dressed.player, username: dressed.player.getUsername() });
  assert.deepEqual(where(dressed), RECORDED_TILE.slice(0, 2), "in the mail they stay");
});

const pass = (f, enclave = YELLOW) => {
  const guard = [...core.World.getNpcs()].find((npc) => npc?.getOwner?.() === f.player && npc.getId() === enclave[4]);
  return f.connection.dispatch([{ type: "npc_option", index: guard.getIndex(), clickType: PASS }]);
};

test("in past the guard and thrown out; one who came in and left by teleport is not", async (t) => {
  const f = wearer(t, YELLOW[0], YELLOW[3]);
  await pass(f);
  h.ticks(f, 6);
  assert.deepEqual(where(f), YELLOW[2], "past the guard");
  await undress(f);
  h.ticks(f, 5);
  assert.deepEqual([where(f), boxes(f)], [YELLOW[3], 2]);

  const left = wearer(t, YELLOW[0], YELLOW[3]);
  await pass(left);
  h.ticks(left, 6);
  assert.deepEqual(where(left), YELLOW[2]);
  teleport(left, HALL);
  await undress(left);
  h.ticks(left, 5);
  assert.deepEqual([where(left), boxes(left)], [HALL.slice(0, 2), 0]);
});

test("a walk click that stops the player in the guard's gap leaves them inside, and thrown out from there", async (t) => {
  const f = wearer(t, YELLOW[0], YELLOW[3]);
  await pass(f);
  h.tick(f);
  await walk(f, [3740, 4328]);
  h.ticks(f, 6);
  assert.deepEqual(where(f), [3735, 4330]);
  await undress(f);
  h.ticks(f, 5);
  assert.deepEqual([where(f), boxes(f)], [YELLOW[3], 2]);
});

test("the mail off on the tick of the click on Pass: each enclave throws the player out as they step in", async (t) => {
  const results = [], expected = [];
  for (const enclave of ENCLAVES) {
    const [mail, tribe, inside, outside] = enclave;
    const f = wearer(t, mail, outside);
    await pass(f, enclave);
    await undress(f);
    let entered = false;
    for (let i = 0; i < 10; i++) {
      h.tick(f);
      entered ||= where(f).join() === inside.join();
    }
    results.push([mail, entered, where(f), boxes(f), h.shown(f)?.text]);
    expected.push([mail, true, outside, 2, thrownOut(tribe)]);
  }
  assert.deepEqual(results, expected);
});

test("the mail off in the guard's gap: thrown out on stepping in, also after stopping there", async (t) => {
  // These three gaps are hall tiles, outside the enclave's own floor.
  const orangeGap = [3753, 4311];
  for (const [enclave, gap] of [[ENCLAVES[0], [3732, 4320]], [ENCLAVES[3], [3756, 4320]], [ENCLAVES[4], orangeGap]]) {
    const [mail, tribe, , outside] = enclave;
    const f = wearer(t, mail, outside);
    f.player.setRunning(false);
    await pass(f, enclave);
    h.tick(f);
    assert.deepEqual(where(f), gap, mail);
    await undress(f);
    h.ticks(f, 10);
    assert.deepEqual([where(f), boxes(f), h.shown(f)?.text], [outside, 2, thrownOut(tribe)], mail);
  }
  const orange = ENCLAVES[4];
  const f = wearer(t, orange[0], orange[3]);
  f.player.setRunning(false);
  await pass(f, orange);
  h.tick(f);
  await walk(f, orangeGap);
  h.ticks(f, 3);
  await undress(f);
  h.ticks(f, 5);
  assert.deepEqual([where(f), boxes(f)], [orangeGap, 0], "stopped in the gap");
  await walk(f, orange[2]);
  h.ticks(f, 10);
  assert.deepEqual([where(f), boxes(f)], [orange[3], 2]);
});
