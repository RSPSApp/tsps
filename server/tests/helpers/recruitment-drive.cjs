// What the recruitment-drive-* tests share: players in the training grounds, and the check that nothing of a run is left on one.
// Real players, packets, maps and every plugin.
const assert = require("node:assert/strict");
const { h, LUMBRIDGE, OTHER_BOXES, box, send, readyToTeleport } = require("./tears-of-guthix-interrupts.cjs");
const Drive = require("../../plugins/quests/quests/RecruitmentDrive.Quest");

const ROOM = { spishyus: 1, table: 2, kuam: 3, tinley: 4, ren: 5, cheevers: 6, hynn: 7 };
const FALADOR = [2996, 3375], BESIDE_TIFFY = [2997, 3374], TIFFY = 4687, AMIK = 4771;
const FADE_UID = (161 << 16) | 1, MINIMAP = 6719;
const SIDE_VARBITS = [658, 666, 667, 670, 671, 672, 673, 674, 675, 676, 677, 678, 679, 680, 681, 682, 683, 684, 685, 686, 687, 688, 689, 690, 691];
const ROOM_ITEMS = [5605, 5607, 5608, 5609, 5582, 5586];

async function setup() {
  h.key = "recruitment_drive";
  await h.setup([[2997, 3374], [2958, 3336], [2440, 4956], [2470, 4956], [2460, 4979], [2455, 4964], [2467, 4940], [2490, 4972], [2451, 4935], LUMBRIDGE], { definitions: true });
}

const course = () => Drive.instance.course;
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);

function actor(t, { stage = 2, tile = [...BESIDE_TIFFY, 0] } = {}) {
  const f = h.actor(t, { stage, at: tile, done: ["black_knights_fortress", "druidic_ritual"], attributes: { "account:onboarded": true } });
  f.faded = false;
  const sender = f.player.getPacketSender();
  const open = sender.sendSubInterface.bind(sender), close = sender.closeSubInterface.bind(sender);
  sender.sendSubInterface = (uid, ...rest) => {
    if (uid === FADE_UID) f.faded = rest[2]?.postScripts?.[0]?.args?.[1] === 255;
    return open(uid, ...rest);
  };
  sender.closeSubInterface = (uid, ...rest) => {
    if (uid === FADE_UID) f.faded = false;
    return close(uid, ...rest);
  };
  h.ticks(f, 2);
  return f;
}

async function finishChat(f, limit = 40) {
  for (let i = 0; i < limit && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
}

/** In the first room of `order`, as the trip lands there, its observer heard out. */
async function inRoom(t, order, { heard = true } = {}) {
  const f = actor(t);
  course().travel(f.player, order);
  h.ticks(f, 13);
  if (heard) await finishChat(f);
  h.ticks(f, 2);
  if (heard && h.shown(f)) f.player.getPacketSender().sendInterfaceRemoval();
  // The grounds are entered empty-handed: what a teleport needs comes now.
  readyToTeleport(f);
  return f;
}

const orderFrom = (room) => [room, ...[ROOM.kuam, ROOM.table, ROOM.hynn, ROOM.tinley, ROOM.cheevers].filter((other) => other !== room)].slice(0, 5);

function lastRoom(f, room) {
  const run = course().run(f.player);
  run.order = [ROOM.kuam, ROOM.table, ROOM.hynn, ROOM.tinley, ROOM.cheevers].filter((other) => other !== room).slice(0, 4).concat(room);
  run.index = 4;
  run.done = new Set(run.order.slice(0, 4));
}

/** Nothing of the run is left on a player who is out of it. */
function free(f, what, { dying = false } = {}) {
  assert.equal(course().run(f.player), null, `${what}: still on a run`);
  if (!dying) assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
  assert.equal(f.faded, false, `${what}: the screen is black`);
  assert.equal(varbit(f, MINIMAP), 0, `${what}: no minimap`);
  for (const id of SIDE_VARBITS) assert.equal(varbit(f, id), 0, `${what}: varbit ${id}`);
  for (const id of ROOM_ITEMS) {
    assert.equal(f.player.getInventory().getAmount(id), 0, `${what}: item ${id}`);
    assert.ok(!f.player.getEquipment().getValidItems().some((item) => item.getId() === id), `${what}: worn ${id}`);
  }
  assert.ok(h.stage(f) < 4, `${what}: complete`);
}

const OTHER_TEXT = "An unrelated line.";
/** Another's boxes, opened as other features open them: straight over what is up. The last two are sent on their own, without a talk. */
const BOXES = {
  ...OTHER_BOXES,
  "a lone NPC line": (f) => new h.core.NpcDialogue(0, h.core.NpcIdentifiers.HANS, OTHER_TEXT).send(f.player),
  "a lone player line": (f) => new h.core.PlayerDialogue(0, OTHER_TEXT).send(f.player),
};
const CONTINUES = { 193: 0, 217: 5, 219: 1, 229: 4, 231: 5 };

/** The continue of the other box that is up (a menu's first option), on this very tick: the box answers it and closes, or its own talk goes on. */
async function answerBox(f, name, what) {
  const own = box(f), current = f.player.getDialogueManager().getCurrent();
  await send(f, { type: "dialogue_continue", widgetId: (own[0] << 16) | CONTINUES[own[0]], childIndex: own[0] === 219 ? 1 : -1 });
  if (name === "another talk") {
    assert.notEqual(f.player.getDialogueManager().getCurrent(), current, `${what}: the other talk goes on`);
    // Its next line is of no interest: the client closes it.
    await send(f, { type: "interface_close" });
  }
  assert.equal(box(f)[0], -1, `${what}: the box takes its own continue`);
}

/** The scenes are random: every one of these tests plays the same run. */
function steady(t) {
  const random = Math.random;
  Math.random = () => 0.5;
  t.after(() => { Math.random = random; });
}

module.exports = { ROOM, FALADOR, BESIDE_TIFFY, TIFFY, AMIK, FADE_UID, MINIMAP, setup, course, varbit, actor, finishChat, inRoom, orderFrom, lastRoom, free, steady, BOXES, answerBox };
