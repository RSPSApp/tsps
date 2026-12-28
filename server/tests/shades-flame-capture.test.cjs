// Run after `yarn build`: node --test tests/shades-flame-capture.test.cjs
// Mort'ton's sacred flame and sacred oil against rsprox.com ea2716803db74e4eaff10031ee015b01 (t171-t226),
// 5da7a0577277491b8173df00b3aa4767 (t236-t243) and 9e40ac5d69c94d94b0438fc9987bea4f (t12), rev 243, normal worlds.
// Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeVarp } = require("../dist/net/protocol/ClientProtocol");

const ALTAR = [3506, 3316], INSIDE = [3505, 3316], WALL = [3504, 3316];
const SANCTITY = "shades-of-mortton:sanctity-tenths";
const OIL_LINE = "You carefully sanctify the oil in the sacred flame.";
const SERUM_LINE = "You sanctify serum 207 in the sacred flame and rename it to serum 208.";
const REFUSAL = "You need to increase your sanctity to at least 20% before you can use the sacred flame for this purpose. Using the sacred flame reduces your sanctity.";
let core, I, O;

before(async () => {
  h.key = "shades_of_mortton";
  await h.setup([ALTAR]);
  core = h.core;
  I = core.ItemIdentifiers;
  O = core.ObjectIdentifiers;
});
after(() => h.teardown());

const is = (id, [x, y]) => core.MapObjects.get(id, new core.Location(x, y, 0), null) != null;
const lit = () => is(O.FLAMING_FIRE_ALTAR, ALTAR);
async function click(f, id, [x, y]) {
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  h.tick(f);
}

const VARP_SANCTITY = 345, STATUS = 171;
/** What the client is sent for the sanctity, as [ticks after `from`, value]. */
const shownSanctity = (f, from) => f.packets.filter((p) => p.tick >= from)
  .map((p) => [p.tick - from, Buffer.from(p.packet)])
  .flatMap(([at, packet]) => [...Array(101).keys()].filter((value) => packet.equals(encodeVarp(VARP_SANCTITY, value))).map((value) => [at, value]));

let litAt = 0;
/** A player beside the lit altar with `items` and `sanctity` tenths of a percent. */
async function actor(t, items, sanctity) {
  const f = h.actor(t, { stage: 85, done: ["priest_in_peril"], at: [...INSIDE, 0], items: [I.HAMMER, I.TINDERBOX] });
  f.player.getSkillManager().setMaxLevels(core.Skill.CRAFTING, 99);
  f.player.getSkillManager().setCurrentLevel(core.Skill.CRAFTING, 99, false);
  f.player.getSkillManager().setMaxLevels(core.Skill.FIREMAKING, 99);
  f.player.getSkillManager().setCurrentLevel(core.Skill.FIREMAKING, 99, false);
  f.player.getSkillManager().setMaxLevels(core.Skill.HERBLORE, 15);
  f.player.getSkillManager().setCurrentLevel(core.Skill.HERBLORE, 15, false);
  f.player.setAttribute("shades-of-mortton:temple-resources", 100);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  // A flame lasts 100 ticks: one about to go out is let go, and lit anew.
  if (core.World.getProcessCycle() - litAt > 70) for (let i = 0; i < 100 && lit(); i++) h.tick(f);
  if (!lit()) {
    const random = t.mock.method(Math, "random", () => 0.82); // 41 units a build
    for (let i = 0; i < 900 && !is(O.FIRE_ALTAR, ALTAR); i++) {
      if (i % 110 === 0) await click(f, [...Array(11)].map((_, step) => O.BROKEN_WALL + step).find((id) => is(id, WALL)), WALL);
      else h.tick(f);
    }
    random.mock.restore();
    await click(f, O.FIRE_ALTAR, ALTAR);
    h.ticks(f, 8);
    assert.ok(lit());
    litAt = core.World.getProcessCycle();
  }
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  f.packets = [];
  session.sendClientPacket = (packet, ...rest) => { f.packets.push({ tick: f.tick, packet }); return send(packet, ...rest); };
  for (const id of items) f.player.getInventory().add(new core.Item(id, 1), false);
  f.player.setAttribute(SANCTITY, sanctity);
  return f;
}
/** Opens the temple status as a shade's death at the temple does; it stays open until the player leaves. The 2% sanctity is taken back. */
function openStatus(f) {
  // One who built the temple up has it open: they leave and come back without it.
  const at = f.player.getLocation().clone();
  f.player.setLocation(new core.Location(3490, 3316, 0));
  h.tick(f);
  f.player.setLocation(at);
  const was = f.player.getAttribute(SANCTITY), opened = () => f.calls.filter((c) => c.name === "sendSubInterface" && c.args[1] === STATUS).length;
  const shade = h.spawn(f, core.NpcIdentifiers.LOAR_SHADE, [3506, 3312, 0]), before = opened();
  shade.getCombat().addDamage(f.player, shade.getHitpoints());
  shade.setHitpoints(0);
  for (let i = 0; i < 20 && opened() === before; i++) h.tick(f);
  assert.equal(opened(), before + 1, "the kill opens the status");
  f.player.setAttribute(SANCTITY, was);
}
const count = (f, id) => f.player.getInventory().getAmount(id);
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
async function useOnFlame(f, id) {
  await f.connection.dispatch([{ type: "inventory_use_on", slot: slotOf(f, id), itemId: id, target: { kind: "loc", id: O.FLAMING_FIRE_ALTAR, x: ALTAR[0], y: ALTAR[1] } }]);
  h.tick(f);
  return f.tick;
}
const lines = (f, from) => f.messages.filter((m) => m.tick >= from && [OIL_LINE, SERUM_LINE, REFUSAL].includes(m.text)).map((m) => [m.tick - from, m.type, m.text]);
const pours = (f, from) => f.calls.filter((c) => c.name === "sendSoundEffect" && c.tick >= from).map((c) => [c.tick - from, c.args[0]]);
const reaches = (f, from) => f.animations.filter((a) => a.tick >= from).map((a) => [a.tick - from, a.id]);
const sanctity = (f) => f.player.getAttribute(SANCTITY);

test("oil on the flame, then the serum 4 ticks later without another click (5da7a057 t236-t243)", async (t) => {
  const f = await actor(t, [I.OLIVE_OIL_4_, I.SERUM_207_3_], 340);
  const at = await useOnFlame(f, I.OLIVE_OIL_4_);
  assert.deepEqual(lines(f, at), [[0, core.ChatType.SPAM, OIL_LINE]]);
  assert.equal(sanctity(f), 304, "a 4-dose vial costs 3.6%");
  h.ticks(f, 4);
  assert.deepEqual(lines(f, at), [[0, core.ChatType.SPAM, OIL_LINE], [4, core.ChatType.MESBOX, SERUM_LINE.slice(0, 200)]]);
  assert.deepEqual(pours(f, at), [[0, 1772], [4, 1772]]);
  assert.deepEqual(reaches(f, at), [[0, 832], [4, 832]]);
  assert.equal(sanctity(f), 154, "3 doses of serum cost 15%");
  const box = f.calls.filter((c) => c.name === "sendItemOnInterfaces").at(-1);
  assert.deepEqual(box.args, [(193 << 16) | 1, I.SERUM_207_3_, 400]);
  assert.equal(count(f, I.SACRED_OIL_4_), 1);
  assert.equal(count(f, I.SERUM_208_3_), 1);
  h.ticks(f, 6);
  assert.equal(pours(f, at).length, 2);
});

test("below 20% the serum is refused in a message box, with no reach or pour, and kept (ea271680 t173-t177)", async (t) => {
  const f = await actor(t, [I.OLIVE_OIL_4_, I.SERUM_207_2_], 200);
  const at = await useOnFlame(f, I.OLIVE_OIL_4_);
  h.ticks(f, 8);
  assert.deepEqual(lines(f, at), [[0, core.ChatType.SPAM, OIL_LINE], [4, core.ChatType.MESBOX, REFUSAL]]);
  assert.deepEqual(pours(f, at), [[0, 1772]]);
  assert.deepEqual(reaches(f, at), [[0, 832]]);
  assert.equal(count(f, I.SERUM_207_2_), 1);
  assert.equal(sanctity(f), 164);
});

/** Runs until the status has just been refreshed: the next refresh is 4 ticks on. */
async function onTheBeat(f) {
  const was = f.player.getAttribute(SANCTITY);
  for (let i = 0; i < 8; i++) {
    f.player.setAttribute(SANCTITY, was - 10 * (1 + i % 3)); // one of two refreshes differs from what the client has
    const from = f.tick + 1;
    h.tick(f);
    if (!shownSanctity(f, from).length) continue;
    f.player.setAttribute(SANCTITY, was);
    for (let n = 0; n < 4; n++) h.tick(f);
    assert.equal(shownSanctity(f, f.tick).length, 1);
    return;
  }
  assert.fail("the status is not refreshed");
}

test("the sanctity shown falls on the status's next 4-tick refresh, not with the vial (ea271680 t173-t177, 5da7a057 t236-t243)", async (t) => {
  // The ticks between the last refresh and the oil: ea271680 (t173, sent t177), 5da7a057 (t235, oil t236, sent t239).
  for (const [wait, first] of [[0, 4], [1, 3]]) {
    const f = await actor(t, [I.OLIVE_OIL_4_], 340);
    openStatus(f);
    await onTheBeat(f);
    // An action on a refresh tick comes after it.
    if (wait === 0) for (let n = 0; n < 3; n++) h.tick(f);
    const at = await useOnFlame(f, I.OLIVE_OIL_4_);
    for (let n = 0; n < 6; n++) h.tick(f);
    assert.equal(sanctity(f), 304);
    assert.deepEqual(shownSanctity(f, at), [[first, 30]], `oil ${wait} ticks after a refresh`);
  }
});

test("a refresh due while the serum's box is open comes as it closes, and the next 4 ticks later (ea271680 t219-t230)", async (t) => {
  const f = await actor(t, [I.SERUM_207_2_], 340);
  // The minute's 1% can fall anywhere in this: a second player, who only stands by, shows whether it has.
  const bystander = h.actor(t, { at: [...INSIDE, 0] });
  const from = (value) => { f.player.setAttribute(SANCTITY, value); bystander.player.setAttribute(SANCTITY, 1000); };
  const minute = () => (1000 - sanctity(bystander)) / 10;
  openStatus(f);
  await onTheBeat(f);
  h.tick(f);
  from(340);
  const at = await useOnFlame(f, I.SERUM_207_2_);
  for (let n = 0; n < 6; n++) h.tick(f);
  assert.deepEqual(shownSanctity(f, at), [], "held while the box is open");
  const group = f.player.getPacketSender().getChatboxGroupId();
  assert.equal(group, 193);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: group << 16, childIndex: -1 }]);
  h.tick(f);
  const closed = f.tick;
  assert.deepEqual(shownSanctity(f, at), [[closed - at, 24 - minute()]], "sent as it closes");
  from(220);
  for (let n = 0; n < 4; n++) h.tick(f);
  const next = 22 - minute();
  h.tick(f);
  assert.deepEqual(shownSanctity(f, closed + 1).map(([after, value]) => [after + 1, value]), [[4, next]]);
});

/**
 * Changes the sanctity every tick, so each refresh is seen, and returns the ticks (from the next one) it was sent on.
 * While the status is closed the minute's 1% is sent as it falls: `closed`, a player who only stands by, shows that tick, and it is left out.
 */
function refreshes(f, ticks, closed) {
  const from = f.tick + 1, minutes = [];
  for (let n = 0; n < ticks; n++) {
    f.player.setAttribute(SANCTITY, 500 + (n % 3) * 10);
    closed?.player.setAttribute(SANCTITY, 1000);
    h.tick(f);
    if (closed && sanctity(closed) < 1000) minutes.push(n);
  }
  return shownSanctity(f, from).map(([at]) => at).filter((at) => !minutes.includes(at));
}

test("the status is refreshed from the tick after a kill opens it until the player leaves, on one beat however often they return", async (t) => {
  const f = await actor(t, [], 500);
  const bystander = h.actor(t, { at: [...INSIDE, 0] });
  const inside = new core.Location(...INSIDE, 0), outside = new core.Location(3490, 3316, 0);
  f.player.moveTo(outside);
  h.ticks(f, 2);
  assert.deepEqual(refreshes(f, 12, bystander), [], "not outside the temple");
  f.player.moveTo(inside);
  assert.deepEqual(refreshes(f, 12, bystander), [], "nor on walking back in");
  openStatus(f);
  assert.deepEqual(refreshes(f, 12), [0, 4, 8], "opened by the kill, sent from the next tick");
  for (let n = 0; n < 3; n++) {
    f.player.moveTo(outside);
    h.tick(f);
    f.player.moveTo(inside);
    openStatus(f);
  }
  const beat = refreshes(f, 13);
  assert.deepEqual(beat.map((at) => at - beat[0]), beat.map((_, n) => n * 4));
  assert.ok(beat.length >= 3);
  f.player.moveTo(outside);
  h.tick(f);
  assert.deepEqual(refreshes(f, 12, bystander), [], "stops on leaving");
  f.player.moveTo(inside);
  openStatus(f);
  h.ticks(f, 3);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  core.World.getPlayers().remove(f.player);
  h.tick(f);
  assert.deepEqual(refreshes(f, 12, bystander), [], "stops on logging out");
});

test("in the temple's rows south of the swamp's area a held refresh comes one tick after the box closes", async (t) => {
  for (const [y, late] of [[3316, 0], [3308, 1]]) {
    const f = await actor(t, [], 500);
    openStatus(f);
    f.player.moveTo(new core.Location(3505, y, 0));
    h.ticks(f, 6);
    f.player.getPacketSender().sendInterfaceRemoval(true);
    core.StatementDialogue.send(f.player, "A box.");
    assert.deepEqual(refreshes(f, 9), [], `y ${y}: held`);
    const from = f.tick + 1;
    f.player.setAttribute(SANCTITY, 520);
    const group = f.player.getPacketSender().getChatboxGroupId();
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: group << 16, childIndex: -1 }]);
    h.ticks(f, 3);
    assert.deepEqual(shownSanctity(f, from), [[late, 52]], `y ${y}`);
  }
});

test("dying between two vials ends it: the serum, the sanctity and the death animation are left alone", async (t) => {
  const f = await actor(t, [I.OLIVE_OIL_4_, I.SERUM_207_3_], 900);
  const at = await useOnFlame(f, I.OLIVE_OIL_4_);
  f.player.setHitpoints(0);
  h.ticks(f, 4);
  assert.deepEqual(reaches(f, at), [[0, 832], [3, 836]]);
  assert.deepEqual(pours(f, at).filter(([, sound]) => sound === 1772), [[0, 1772]]);
  assert.deepEqual(lines(f, at), [[0, core.ChatType.SPAM, OIL_LINE]]);
  assert.equal(count(f, I.SERUM_208_3_), 0);
  assert.equal(sanctity(f), 864);
});

test("walking off, a teleport or losing the vial before the 4 ticks are up ends it", async (t) => {
  for (const leave of ["walk", "teleport", "drop"]) {
    const f = await actor(t, [I.OLIVE_OIL_4_, I.SERUM_207_3_], 900);
    await useOnFlame(f, I.OLIVE_OIL_4_);
    if (leave === "walk") {
      await f.connection.dispatch([{ type: "move", worldX: INSIDE[0], worldY: INSIDE[1] - 1, modifierFlags: 0, run: false }]);
    } else if (leave === "teleport") f.player.moveTo(new core.Location(3222, 3218, 0));
    else f.player.getInventory().delete(I.SERUM_207_3_, 1);
    h.ticks(f, 8);
    assert.equal(count(f, I.SERUM_208_3_), 0, leave);
    assert.ok(sanctity(f) > 800, `${leave}: no serum paid for (it falls 1% a minute by itself)`);
  }
});

test("the same click twice in one tick sanctifies one vial", async (t) => {
  const f = await actor(t, [I.OLIVE_OIL_4_, I.OLIVE_OIL_4_], 900);
  const packet = { type: "inventory_use_on", slot: slotOf(f, I.OLIVE_OIL_4_), itemId: I.OLIVE_OIL_4_, target: { kind: "loc", id: O.FLAMING_FIRE_ALTAR, x: ALTAR[0], y: ALTAR[1] } };
  await f.connection.dispatch([packet, packet]);
  h.tick(f);
  assert.equal(count(f, I.SACRED_OIL_4_), 1);
  h.ticks(f, 4);
  assert.equal(count(f, I.SACRED_OIL_4_), 2);
});

/** The vials made after each tick; `uses(i)` gives tick i's packets. */
async function madeEachTick(f, ticks, ids, uses) {
  const made = [];
  for (let i = 0; i < ticks; i++) {
    for (const packet of uses(i)) await f.connection.dispatch([packet]);
    h.tick(f);
    made.push(ids.reduce((sum, id) => sum + count(f, id), 0));
  }
  return made;
}
const onFlame = (slot, itemId) => ({ type: "inventory_use_on", slot, itemId, target: { kind: "loc", id: O.FLAMING_FIRE_ALTAR, x: ALTAR[0], y: ALTAR[1] } });
const EVERY_FOUR = [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3];

test("the flame makes one vial every 4 ticks, also when the vials or the altar are used again (ea271680 t173-t177, 5da7a057 t236-t240)", async (t) => {
  const altar = { type: "object_option", id: O.FLAMING_FIRE_ALTAR, x: ALTAR[0], y: ALTAR[1], clickType: 1 };
  for (const [vial, product] of [[I.OLIVE_OIL_4_, I.SACRED_OIL_4_], [I.SERUM_207_1_, I.SERUM_208_1_]]) {
    // Each use clicks a vial of its own, from the back (slots 0 and 1 hold the hammer and the tinderbox).
    for (const [how, uses] of [["once", (i) => i ? [] : [onFlame(13, vial)]],
      ["again", (i) => i < 7 ? [onFlame(13 - i, vial)] : []], ["the altar", (i) => i < 7 ? [altar] : []]]) {
      const f = await actor(t, Array(12).fill(vial), 1000);
      assert.deepEqual(await madeEachTick(f, 12, [product], uses), EVERY_FOUR, `${vial} ${how}`);
    }
  }
});

test("a last vial waits out the 4 ticks too, and a walk ends the wait", async (t) => {
  for (const second of [I.OLIVE_OIL_4_, I.SERUM_207_3_]) {
    const f = await actor(t, [I.OLIVE_OIL_4_, second], 1000);
    assert.deepEqual(await madeEachTick(f, 6, [I.SACRED_OIL_4_, I.SERUM_208_3_], (i) => i < 2 ? [onFlame(2 + i, i ? second : I.OLIVE_OIL_4_)] : []),
      [1, 1, 1, 1, 2, 2]);
  }
  const f = await actor(t, [I.OLIVE_OIL_4_, I.OLIVE_OIL_4_], 1000);
  const walk = { type: "move", worldX: INSIDE[0], worldY: INSIDE[1] - 1, modifierFlags: 0, run: false };
  assert.deepEqual(await madeEachTick(f, 8, [I.SACRED_OIL_4_], (i) => [[onFlame(2, I.OLIVE_OIL_4_)], [onFlame(3, I.OLIVE_OIL_4_)], [walk]][i] ?? []), Array(8).fill(1));
});

test("sanctifying and making pyre logs or serum 207 take turns: the last one asked for goes on, once the one before is done", async (t) => {
  const onItem = (slot, itemId, other, otherId) => ({ type: "inventory_use_on", slot, itemId, target: { kind: "inventory", slot: other, itemId: otherId } });
  const products = [I.SACRED_OIL_4_, I.PYRE_LOGS, I.SERUM_207_3_, I.SERUM_208_3_];
  // One set of logs, so no menu opens. The oil used up is a sacred vial less.
  let f = await actor(t, [I.OLIVE_OIL_4_, I.OLIVE_OIL_4_, I.OLIVE_OIL_4_, I.SACRED_OIL_2_, I.LOGS], 1000);
  assert.deepEqual(await madeEachTick(f, 12, products, (i) => [[onFlame(2, I.OLIVE_OIL_4_)], [onItem(5, I.SACRED_OIL_2_, 6, I.LOGS)], [], [], [], [onFlame(3, I.OLIVE_OIL_4_)]][i] ?? []),
    EVERY_FOUR, "oil, pyre logs, oil");
  f = await actor(t, [I.OLIVE_OIL_4_, I.OLIVE_OIL_4_, I.SACRED_OIL_2_, I.LOGS], 1000);
  assert.deepEqual(await madeEachTick(f, 8, products, (i) => [[onItem(4, I.SACRED_OIL_2_, 5, I.LOGS)], [onFlame(2, I.OLIVE_OIL_4_)]][i] ?? []),
    EVERY_FOUR.slice(0, 8), "pyre logs, oil");
  f = await actor(t, [I.OLIVE_OIL_4_, I.OLIVE_OIL_4_, I.TARROMIN_POTION_UNF_, I.TARROMIN_POTION_UNF_, I.ASHES, I.ASHES], 1000);
  assert.deepEqual(await madeEachTick(f, 12, products, (i) => [[onFlame(2, I.OLIVE_OIL_4_)], [onItem(6, I.ASHES, 4, I.TARROMIN_POTION_UNF_)]][i] ?? []),
    [1, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3, 3], "oil, then both serums 3 ticks apart");
  f = await actor(t, [I.OLIVE_OIL_4_, I.OLIVE_OIL_4_, I.TARROMIN_POTION_UNF_, I.TARROMIN_POTION_UNF_, I.ASHES, I.ASHES], 1000);
  assert.deepEqual(await madeEachTick(f, 8, [I.SACRED_OIL_4_, I.SERUM_207_3_, I.SERUM_208_3_], (i) => [[onItem(6, I.ASHES, 4, I.TARROMIN_POTION_UNF_)], [onFlame(2, I.OLIVE_OIL_4_)]][i] ?? []),
    [1, 1, 1, 2, 2, 2, 2, 3], "serum 207, then the oil");
});

test("with nothing left to sanctify the flame says so at once", async (t) => {
  const f = await actor(t, [I.OLIVE_OIL_4_], 1000);
  await useOnFlame(f, I.OLIVE_OIL_4_);
  await click(f, O.FLAMING_FIRE_ALTAR, ALTAR);
  assert.equal(f.messages.at(-1).text, "You have nothing to sanctify.");
});

test("sacred oil on logs: a spam line and the pour, with no animation (ea271680 t226, 9e40ac5d t12)", async (t) => {
  const f = await actor(t, [I.SACRED_OIL_4_, I.LOGS], 0);
  const from = f.tick + 1;
  await f.connection.dispatch([{ type: "inventory_use_on", slot: slotOf(f, I.SACRED_OIL_4_), itemId: I.SACRED_OIL_4_, target: { kind: "inventory", slot: slotOf(f, I.LOGS), id: I.LOGS } }]);
  h.tick(f);
  assert.equal(count(f, I.PYRE_LOGS), 1);
  assert.deepEqual(f.messages.filter((m) => m.tick >= from).map((m) => [m.type, m.text]), [[core.ChatType.SPAM, "You use the sacred oil on the logs and get pyre logs."]]);
  assert.deepEqual(pours(f, from), [[0, 1772]]);
  assert.deepEqual(reaches(f, from), []);
});

test("below 10% the oil is refused in a message box and kept (rsprox 227/1000574 t71)", async (t) => {
  const f = await actor(t, [I.OLIVE_OIL_4_], 99);
  const at = await useOnFlame(f, I.OLIVE_OIL_4_);
  h.ticks(f, 8);
  assert.deepEqual(f.messages.filter((m) => m.tick >= at && /sanctity|sanctify/.test(m.text)).map((m) => [m.type, m.text]), [[core.ChatType.MESBOX,
    "You need to increase your sanctity to at least 10% before you can use the sacred flame. Using the sacred flame reduces your sanctity."]]);
  assert.equal(count(f, I.OLIVE_OIL_4_), 1);
});

test("serum 208 needs 15 Herblore, a boost counting (Wiki)", async (t) => {
  for (const [level, made] of [[14, 0], [15, 1]]) {
    const f = await actor(t, [I.SERUM_207_2_], 500);
    f.player.getSkillManager().setMaxLevels(core.Skill.HERBLORE, 14);
    f.player.getSkillManager().setCurrentLevel(core.Skill.HERBLORE, level, false);
    await useOnFlame(f, I.SERUM_207_2_);
    h.ticks(f, 6);
    assert.deepEqual([count(f, I.SERUM_207_2_), count(f, I.SERUM_208_2_)], [1 - made, made], `level ${level}: ${JSON.stringify(f.messages.slice(-2))}`);
    assert.equal(f.messages.some(({ text }) => text === "You need a Herblore level of 15 to make serum 208."), !made);
  }
});

// ea271680 t51 clears slot 3, but the oil in slot 4 stays there at t173.
// 5da7a057 t236-240 converts the oil and then the serum four ticks apart.
test("the sacred flame keeps each vial in place across an earlier gap", async (t) => {
  const f = await actor(t, [I.LOGS, I.ASHES, I.OLIVE_OIL_4_, I.SERUM_207_3_], 340);
  const inventory = f.player.getInventory();
  inventory.deleteAtSlot(3, 1);
  const at = await useOnFlame(f, I.OLIVE_OIL_4_);
  h.ticks(f, 4);
  assert.deepEqual(lines(f, at), [[0, core.ChatType.SPAM, OIL_LINE], [4, core.ChatType.MESBOX, SERUM_LINE]]);
  assert.deepEqual([3, 4, 5].map(slot => inventory.get(slot).getId()), [-1, I.SACRED_OIL_4_, I.SERUM_208_3_]);
  assert.equal(sanctity(f), 154);
});

test("the sacred flame keeps a directly used two-dose serum in place", async (t) => {
  const f = await actor(t, [I.LOGS, I.SERUM_207_2_], 340);
  f.player.getInventory().deleteAtSlot(2, 1);
  await useOnFlame(f, I.SERUM_207_2_);
  assert.equal(slotOf(f, I.SERUM_208_2_), 3);
  assert.equal(sanctity(f), 240);
});
