"use strict";
// Real players for Olaf's Quest: every plugin loaded, the world's own locs, and the messages a client sends.
//
// Tick convention: `C` is the tick a click is sent on (rsprox's tick of the client packet), so the
// first server tick that handles it is C+1, as on live (a lever pulled at OA t2508 sounds at t2509).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after } = require("node:test");
require("../../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../../dist/plugins/PluginManager");
const { Player } = require("../../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../../dist/net/PlayerSession");
const { ClientConnection } = require("../../dist/net/NetworkBuilder");
const { getRegisteredQuests } = require("../../plugins/quests/QuestRuntime");

const PAGE = "Olaf's Quest";
const [OLAF, VOLF, INGRID, ULFRIC, ULFRIC_RISE] = [4488, 4489, 4490, 4500, 4505];
const I = {
  BRONZE_AXE: 1351, LOGS: 11035, CRUDE: 11032, CRUDER: 11033, PLANKS: 11031, MAP: 11034, TINDERBOX: 590,
  SPADE: 952, BREAD: 2309, SHARK: 385, BARREL: 11045, ROPE: 954, KEY: 11039, NOTE: 11036, COINS: 995, RUBY: 1603,
};
const V = { STAGE: 3534, VOLF: 3535, INGRID: 3536, EMBERS: 3537, ULFRIC: 3539, TREASURE: 3540, DISKS: [3541, 3542, 3543, 3544], WALL: 3545, WALK1: 3547, WALK2: 3548, FALLS: 3549 };
const WALL_UID = (child) => (253 << 16) | child;
const GATE_UID = (child) => (252 << 16) | child;
const FADE_OUT = [0, 255, 0, 0, 50];
const FADE_IN = [0, 0, 0, 255, 50];
let core, next = 9850;
const quest = (key) => getRegisteredQuests().filter((entry) => entry.key === key).at(-1);
const olaf = () => quest("olafs_quest");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, "../.."));
  PM.loadFromDirectory(path.resolve(__dirname, "../../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const [x, y] of [[2724, 3728], [2748, 3734], [2729, 3749], [2697, 10120], [2707, 10147], [2725, 10168], [2740, 10164]]) {
    core.RegionManager.loadMapFiles(x, y);
  }
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, at, stage = 0) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("olaf" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...at)); p.needsPlacement = false;
  const f = {
    p, c: new ClientConnection(channel), tick: 0, log: [], sounds: [], anims: [], gfx: [], varbits: [], scripts: [], subs: {},
    overlays: [], closed: [], opened: [], camera: [], hints: [], models: [], angles: [], ifanims: [], forced: [], jingles: [], scroll: {}, path: [],
  };
  f.c.player = p;
  const sender = p.getPacketSender();
  const spy = (target, name, record) => {
    const original = target[name].bind(target);
    target[name] = (...args) => { record(...args); return original(...args); };
  };
  spy(sender, "sendTypedMessage", (type, text) => f.log.push([f.tick, type === core.ChatType.SPAM ? "spam" : "game", text]));
  spy(sender, "sendSoundEffect", (id) => f.sounds.push([f.tick, id]));
  spy(sender, "sendVarbit", (id, value) => f.varbits.push([f.tick, id, value]));
  spy(sender, "sendClientScript", (id, ...args) => f.scripts.push([f.tick, id, args]));
  spy(sender, "sendSubInterface", (target, group, type, options) => {
    f.subs[target] = group; f.overlays.push([f.tick, "open", group]);
    for (const script of options?.postScripts ?? []) f.scripts.push([f.tick, script.scriptId, script.args]);
  });
  spy(sender, "closeSubInterface", (target) => { f.overlays.push([f.tick, "close", f.subs[target]]); });
  spy(sender, "sendInterface", (id) => f.opened.push([f.tick, id]));
  spy(sender, "closeInterface", (id) => f.closed.push([f.tick, id]));
  spy(sender, "sendCameraMoveTo", (x, y, height) => f.camera.push([f.tick, "moveto", x, y, height]));
  spy(sender, "sendCameraLookAt", (x, y, height) => f.camera.push([f.tick, "lookat", x, y, height]));
  spy(sender, "sendCameraReset", () => f.camera.push([f.tick, "reset"]));
  spy(sender, "sendEntityHint", (mobile) => f.hints.push([f.tick, mobile?.getId?.()]));
  spy(sender, "sendInterfaceRawModel", (uid, model) => f.models.push([uid, model]));
  spy(sender, "sendInterfaceModel", (uid, itemId) => f.models.push([uid, "item", itemId]));
  spy(sender, "sendInterfaceAngle", (uid, ax, ay, zoom) => f.angles.push([f.tick, uid, ax, ay, zoom]));
  spy(sender, "sendInterfaceAnimation", (uid, anim) => f.ifanims.push([f.tick, uid, anim]));
  spy(sender, "sendJingle", (id) => f.jingles.push([f.tick, id]));
  spy(sender, "sendItemOnInterfaces", (uid, item, zoom) => { f.scroll[uid] = [item, zoom]; });
  spy(sender, "sendInterfacePosition", (uid, x, y) => { f.scroll.position = [x, y]; });
  spy(sender, "sendString", (text, uid) => { f.scroll["text" + uid] = text; });
  spy(p, "performAnimation", (animation) => f.anims.push([f.tick, animation?.getId?.()]));
  spy(p, "performGraphic", (graphic) => f.gfx.push([f.tick, graphic?.getId?.(), graphic?.getDelay?.(), graphic?.getHeight?.()]));
  spy(p, "setForceMovement", (movement) => { if (movement) { f.forced.push(f.tick); f.forcedDirection = movement.getDirection(); f.anims.push([f.tick, movement.getAnimation()]); } });
  const send = p.sendMessage.bind(p);
  p.sendMessage = (text, ...rest) => { f.log.push([f.tick, "game", text]); return send(text, ...rest); };
  if (stage) olaf().setStage(p, stage);
  t.after(() => { core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex()); p.getDialogueManager().reset(); p.setRegistered(false); });
  return f;
}

/** One server tick, in the server's order: tasks, then the player's packets, movement and walk-to. */
function tick(f) {
  f.tick++;
  core.TaskManager.process();
  f.c.processTurnPackets();
  const queue = f.p.getMovementQueue();
  queue.beginCycle(); queue.processEntityPursuit(); if (queue.hasPendingWork()) queue.process();
  core.TaskManager.processWalkTo(f.p.getIndex());
  f.path.push([f.tick, ...xyz(f)]);
}
async function send(f, packet, ticks = 1) {
  await f.c.dispatch([packet]);
  for (let i = 0; i < ticks; i++) tick(f);
}
const ticks = (f, n) => { for (let i = 0; i < n; i++) tick(f); };
const xyz = (f) => [f.p.getLocation().getX(), f.p.getLocation().getY(), f.p.getLocation().getZ()];
const current = (f) => f.p.getDialogueManager().getCurrent();
const line = (f) => current(f)?.getText?.();
const resume = (f) => send(f, { type: "dialogue_continue", widgetId: (f.p.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 }, 1);
const menu = (f) => core.MultiChatboxPrompt.getPending(f.p)?.options;
async function answer(f, option) {
  const index = menu(f)?.indexOf(option) ?? -1;
  assert.ok(index >= 0, `the menu offers "${option}": ${JSON.stringify(menu(f))}`);
  await send(f, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 });
}
async function until(f, text, max = 20) {
  for (let i = 0; i < max && line(f) !== text && !menu(f); i++) await resume(f);
  assert.equal(line(f), text);
}
function start(f, npcId, variant) {
  PM.emitCustomEvent("npc-dialogue:start", { player: f.p, npcId, variant: { page: PAGE, variant }, handled: false });
}
const varbit = (f, id) => f.p.getPacketSender().getVarbit(id);
const has = (f, id) => f.p.getInventory().getAmount(id);
const give = (f, id, amount = 1) => f.p.getInventory().add(new core.Item(id, amount), false);
const level = (f, skill, value) => { f.p.getSkillManager().setMaxLevel(skill, value); f.p.getSkillManager().setCurrentLevel(skill, value, false); };
const reset = (id) => id === -1 || id === 65535; // the reset animation, signed or not
const slotOf = (f, id) => f.p.getInventory().getItems().findIndex((item) => item?.getId?.() === id);
const said = (f, text) => f.log.filter((entry) => entry[2] === text);
const loc = (id, x, y) => core.MapObjects.get(id, new core.Location(x, y, 0), null);
const at = (list, tickNo) => list.filter((entry) => entry[0] === tickNo);
const clickLoc = (f, id, x, y) => send(f, { type: "object_option", id, x, y, clickType: 1 });
const useOn = (f, itemId, objectId, x, y) => send(f, { type: "item_on_object", objectId, x, y, itemId, slot: slotOf(f, itemId), widgetId: 149 << 16 });
const button = (f, uid) => send(f, { type: "widget_action", widgetId: uid, groupId: uid >>> 16, childId: uid & 0xffff, buttonNum: 1, opId: 1, slot: -1, itemId: -1 });
function finishTrials(p) {
  const trials = quest("fremennik_trials");
  trials.setStage(p, 1 << 20);
  assert.equal(trials.isComplete(p), true);
}
/** Math.random answers `value` until the test ends. Convention: a roll below the fall chance falls. */
function mockRandom(t, value) {
  const original = Math.random;
  Math.random = () => value;
  t.after(() => { Math.random = original; });
}
function npcsNear(ids, x, y) {
  const all = [...core.World.getNpcs().stream?.() ?? core.World.getNpcs(), ...core.World.getAddNPCQueue()];
  return all.filter((npc) => npc && ids.includes(npc.getId()) && Math.abs(npc.getLocation().getX() - x) <= 3 && Math.abs(npc.getLocation().getY() - y) <= 3);
}

module.exports = {
  quest, olaf, actor, tick, send, ticks, xyz, current, line, resume, menu, answer, until, start, varbit, has, give, level, reset, slotOf, said, loc, at, clickLoc, useOn, button, finishTrials, mockRandom, npcsNear, PAGE, OLAF, VOLF, INGRID, ULFRIC, ULFRIC_RISE, I, V, WALL_UID, GATE_UID, FADE_OUT, FADE_IN, PM,
  get core() { return core; },
};
