// Run after `yarn build`: node --test tests/olafs-quest-capture.test.cjs
// Olaf's Quest from live playthroughs (rsprox, revision 243):
//   OA = 5c233a3a07df4e2fa5e7d38ec2bddf4c (the whole quest, ticks 1843-2784)
//   OB = 262fc23ac5d74db8bb3016c683aefb16 (two falls off the walkway, ticks 11350-11590)
//   OL = 9834b296c050474f88565f5f718f2e42 (the "can't run" walkway message, tick 768)
// Links: https://rsprox.com/recordings/<id>/?from=A&to=B#tN
// Real engine: every plugin loaded, a real Player, the world's own locs, and the messages a client sends.
//
// Tick convention: `C` is the tick a click is sent on (rsprox's tick of the client packet), so the
// first server tick that handles it is C+1, as on live (a lever pulled at OA t2508 sounds at t2509).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");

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
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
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

// https://rsprox.com/recordings/5c233a3a07df4e2fa5e7d38ec2bddf4c/?from=1800&to=1847#t1843
test("starting: the stage goes 0 -> 10 on \"Wow, you must have pretty good eyes...\" [OA 1843]", async (t) => {
  const f = actor(t, [2723, 3727, 0]);
  finishTrials(f.p);
  start(f, OLAF, "starting-off-if-the-fremennik-trials-has-been-completed");
  for (let i = 0; i < 20 && !menu(f); i++) await resume(f);
  await answer(f, "Yes.");
  await until(f, "Could you bring me some of that wood so I can work it?");
  assert.equal(varbit(f, V.STAGE), 0);
  await resume(f);
  assert.match(line(f), /^Wow, you must have pretty good eyes/);
  assert.equal(varbit(f, V.STAGE), 10, "the stage comes with this line");
  assert.equal(olaf().getStage(f.p), 10);
});

// https://rsprox.com/recordings/5c233a3a07df4e2fa5e7d38ec2bddf4c/?from=1870&to=1885#t1876
test("chop: \"You swing your axe\" with the axe animation, then the logs 4 ticks later and the animation stops [OA 1876-1880]", async (t) => {
  const f = actor(t, [2748, 3732, 0], 10);
  give(f, I.BRONZE_AXE);
  level(f, core.Skill.WOODCUTTING, 60);
  await clickLoc(f, 18137, 2748, 3734);
  for (let i = 0; i < 10 && !said(f, "You swing your axe at the tree.").length; i++) tick(f);
  const [swing] = said(f, "You swing your axe at the tree.");
  assert.ok(swing, "the swing message");
  const s = swing[0];
  assert.equal(swing[1], "spam");
  assert.ok(at(f.anims, s).some(([, id]) => id === 879), `bronze axe animation 879 with the swing: ${JSON.stringify(f.anims)}`);
  ticks(f, 3);
  assert.equal(has(f, I.LOGS), 0, "no logs before the fourth tick");
  tick(f);
  assert.deepEqual(said(f, "You get some logs from the windswept tree.").map(([at]) => at - s), [4]);
  assert.equal(has(f, I.LOGS), 1);
  assert.ok(at(f.anims, s + 4).some(([, id]) => reset(id)), `the animation is reset with the logs: ${JSON.stringify(f.anims)}`);
  ticks(f, 8);
  assert.equal(has(f, I.LOGS), 1, "one log only");
});

// https://rsprox.com/recordings/5c233a3a07df4e2fa5e7d38ec2bddf4c/?from=1909&to=1944#t1921
test("carve: \"Olaf carves furiously.\" is a box, and the logs become two carvings and stage 20 only on \"Done!\" [OA 1921]", async (t) => {
  const f = actor(t, [2723, 3727, 0], 10);
  give(f, I.LOGS);
  start(f, OLAF, "starting-off-talking-to-olaf-with-the-windswept-logs");
  await until(f, "Olaf carves furiously.");
  assert.equal(has(f, I.LOGS), 1);
  assert.equal(olaf().getStage(f.p), 10);
  await resume(f);
  assert.equal(line(f), "Done!");
  assert.deepEqual([has(f, I.LOGS), has(f, I.CRUDE), has(f, I.CRUDER)], [0, 1, 1]);
  assert.equal(varbit(f, V.STAGE), 20);
});

// https://rsprox.com/recordings/5c233a3a07df4e2fa5e7d38ec2bddf4c/?from=2020&to=2114#t2040
test("Ingrid and Volf: each carving goes on the hand-over line, the gift on the thank-you line, and the second delivery lights the embers and sets stage 30 [OA 2020-2114]", async (t) => {
  const f = actor(t, [2670, 3670, 0], 20);
  give(f, I.CRUDE); give(f, I.CRUDER);
  start(f, INGRID, "delivering-the-presents-ingrid-s-present");
  for (let i = 0; i < 10 && line(f) !== "Certainly! Here it is. He sends his best wishes along with it."; i++) {
    assert.equal(varbit(f, V.INGRID), 0, "nothing before the hand-over line");
    assert.equal(has(f, I.CRUDE), 1);
    await resume(f);
  }
  assert.equal(line(f), "Certainly! Here it is. He sends his best wishes along with it.");
  assert.equal(varbit(f, V.INGRID), 1);
  assert.equal(has(f, I.CRUDE), 0);
  assert.equal(has(f, I.BREAD), 0);
  for (let i = 0; i < 10 && !/^Well, since you have come/.test(line(f) ?? ""); i++) await resume(f);
  assert.match(line(f), /^Well, since you have come/);
  assert.equal(varbit(f, V.INGRID), 2);
  assert.equal(has(f, I.BREAD), 1);
  assert.equal(olaf().getStage(f.p), 20, "one delivery is not stage 30");
  f.p.getDialogueManager().reset();

  start(f, VOLF, "delivering-the-presents-volf-s-present");
  for (let i = 0; i < 10 && line(f) !== "Right here. Enjoy!"; i++) {
    assert.equal(varbit(f, V.VOLF), 0);
    await resume(f);
  }
  assert.equal(line(f), "Right here. Enjoy!");
  assert.equal(varbit(f, V.VOLF), 1);
  assert.equal(has(f, I.CRUDER), 0);
  assert.equal(varbit(f, V.EMBERS), 1, "the embers come with the second delivery");
  assert.equal(varbit(f, V.STAGE), 30);
  assert.equal(has(f, I.SHARK), 0);
  for (let i = 0; i < 10 && !/^Wait! Here, take this/.test(line(f) ?? ""); i++) await resume(f);
  assert.match(line(f), /^Wait! Here, take this/);
  assert.equal(varbit(f, V.VOLF), 2);
  assert.equal(has(f, I.SHARK), 1);
});

// https://rsprox.com/recordings/5c233a3a07df4e2fa5e7d38ec2bddf4c/?from=2256&to=2330#t2282
test("planks and fire: Olaf's planks give stage 40; planks on the embers animate next tick and light the fire 2 ticks after [OA 2282, 2316-2318]", async (t) => {
  const f = actor(t, [2723, 3727, 0], 30);
  start(f, OLAF, "talking-to-olaf-after-the-presents-have-been-delivered");
  for (let i = 0; i < 15 && line(f) !== "Well, at least give me the map like you promised!"; i++) await resume(f);
  assert.equal(olaf().getStage(f.p), 40);
  assert.equal(has(f, I.PLANKS), 1);
  f.p.getDialogueManager().reset();

  give(f, I.TINDERBOX);
  level(f, core.Skill.FIREMAKING, 45);
  f.p.getPacketSender().sendVarbit(V.EMBERS, 1); // as Volf's delivery left it
  f.p.setLocation(new core.Location(2723, 3728, 0));
  const c = f.tick;
  await useOn(f, I.PLANKS, 14172, 2724, 3728);
  assert.ok(at(f.anims, c + 1).some(([, id]) => id === 733), `animation 733 at C+1: ${JSON.stringify(f.anims)}`);
  assert.equal(has(f, I.PLANKS), 0, "the planks go with the animation");
  assert.equal(varbit(f, V.EMBERS), 1, "still embers");
  tick(f);
  assert.equal(olaf().getStage(f.p), 40);
  tick(f);
  assert.equal(varbit(f, V.EMBERS), 0);
  assert.equal(varbit(f, V.STAGE), 50);
  assert.ok(at(f.anims, c + 3).some(([, id]) => reset(id)), `animation reset at C+3: ${JSON.stringify(f.anims)}`);
  assert.deepEqual(f.sounds.filter(([, id]) => id === 2596).map(([at]) => at - c), [3]);
  assert.equal(line(f), "You managed to get the fire going!");
});

// https://rsprox.com/recordings/5c233a3a07df4e2fa5e7d38ec2bddf4c/?from=2323&to=2391#t2342
test("food for the map: one food goes on Olaf's banquet line, the refuse lines never play, and the map comes in an item box with stage 60 [OA 2338-2391]", async (t) => {
  const f = actor(t, [2723, 3727, 0], 50);
  give(f, I.SHARK); give(f, I.BREAD);
  start(f, OLAF, "talking-to-olaf-after-the-presents-have-been-delivered-talking-to-olaf-afterwards");
  for (let i = 0; i < 10 && !menu(f); i++) await resume(f);
  assert.equal(has(f, I.SHARK) + has(f, I.BREAD), 2);
  await answer(f, "Alright, here, have some food. Now give me the map.");
  if (line(f) === "Alright, here, have some food. Now give me the map.") {
    assert.equal(has(f, I.SHARK) + has(f, I.BREAD), 2, "the food is still held while the player speaks");
    await resume(f);
  }
  assert.equal(line(f), "Oh... That was a banquet compared to the stuff I've been living off.");
  assert.equal(has(f, I.SHARK) + has(f, I.BREAD), 1, "one food is eaten by Olaf");
  const seen = [];
  for (let i = 0; i < 20 && line(f) !== "Olaf hands you the map."; i++) { await resume(f); seen.push(line(f)); }
  assert.ok(!seen.includes("Not a chance.") && !seen.includes("Okay, okay, I was only asking."), JSON.stringify(seen));
  assert.equal(line(f), "Olaf hands you the map.");
  assert.equal(current(f)?.getItemId?.(), I.MAP, "an item box with the map");
  assert.equal(varbit(f, V.STAGE), 60);
  assert.equal(has(f, I.MAP), 1);
  assert.equal(has(f, I.SHARK) + has(f, I.BREAD), 1, "no second food");
});

// https://rsprox.com/recordings/5c233a3a07df4e2fa5e7d38ec2bddf4c/?from=2414&to=2425#t2414
test("dig: animation and sound, \"You dig a hole...\", a fade, the drop, the pit message with stage 70 and the slime, and the overlay gone at +11 [OA 2414-2425]", async (t) => {
  const f = actor(t, [2748, 3732, 0], 60);
  give(f, I.SPADE); give(f, I.MAP);
  const c = f.tick;
  const dig = () => send(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 2, slot: slotOf(f, I.SPADE), itemId: I.SPADE });
  await dig();
  assert.ok(at(f.anims, c + 1).some(([, id]) => id === 830), JSON.stringify(f.anims));
  assert.deepEqual(at(f.sounds, c + 1).map(([, id]) => id), [1470]);
  tick(f);
  await dig(); // OA clicks Dig again at t2417 and t2421: ignored
  assert.deepEqual(said(f, "You dig a hole...").map(([at, kind]) => [at - c, kind]), [[3, "game"]]);
  tick(f);
  assert.ok(f.overlays.some(([at, kind, group]) => at === c + 4 && kind === "open" && group === 174), `fade overlay 174 at +4: ${JSON.stringify(f.overlays)}`);
  assert.ok(f.scripts.some(([at, id, args]) => at === c + 4 && id === 948 && JSON.stringify(args) === JSON.stringify(FADE_OUT)), JSON.stringify(f.scripts));
  ticks(f, 2);
  assert.deepEqual(xyz(f), [2748, 3732, 0], "still above ground at +6");
  await dig();
  const [x, y, z] = xyz(f);
  assert.ok(Math.abs(x - 2697) <= 1 && Math.abs(y - 10120) <= 1 && z === 0, `dropped within 1 of (2697,10120) at +7: ${[x, y, z]}`);
  assert.equal(olaf().getStage(f.p), 60, "stage 70 comes with the pit message");
  tick(f);
  assert.deepEqual(said(f, "...and fall into a dark and slimy pit!").map(([at, kind]) => [at - c, kind]), [[8, "game"]]);
  assert.equal(varbit(f, V.STAGE), 70);
  assert.deepEqual(at(f.gfx, c + 8).map((entry) => entry.slice(1)), [[245, 20, 124]]);
  assert.deepEqual(at(f.sounds, c + 8).map(([, id]) => id), [3553]);
  assert.ok(f.scripts.some(([at, id, args]) => at === c + 8 && id === 948 && JSON.stringify(args) === JSON.stringify(FADE_IN)), JSON.stringify(f.scripts));
  ticks(f, 3);
  assert.ok(f.overlays.some(([at, kind, group]) => at === c + 11 && kind === "close" && group === 174), `overlay closed at +11: ${JSON.stringify(f.overlays)}`);
  assert.equal(said(f, "You dig a hole...").length, 1, "the extra clicks dug nothing");
  assert.ok(f.path.filter(([at]) => at > c + 7).every(([, px, py]) => px === x && py === y), "no second drop");
});

// https://rsprox.com/recordings/5c233a3a07df4e2fa5e7d38ec2bddf4c/?from=2499&to=2537#t2500
test("picture wall: the message box, the puzzle, four levers, confirm, and the solved wall walked through [OA 2500-2537]", async (t) => {
  const f = actor(t, [2707, 10147, 0], 70);
  let c = f.tick;
  await clickLoc(f, 23156, 2707, 10147);
  for (let i = 0; i < 2 && !line(f); i++) tick(f);
  assert.equal(line(f), "This 'wall' has some disks set into it showing a picture and some levers. I should try pulling the levers to see what happens.");
  assert.equal(f.tick - c, 1, "the box comes at C+1");
  assert.ok(!f.opened.some(([, id]) => id === 253), "the puzzle is not open yet");
  f.angles.length = 0;
  await resume(f);
  assert.ok(f.opened.some(([, id]) => id === 253), "continue opens 253");
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), -1, "and closes the text box (OA t2507)");
  // OA t2507: right (4) at 512, bottom (7) 1024, left (6) 1536, top (5) 1024: right 3, bottom 2, left 1, top 2
  const angleOf = (child) => f.angles.filter(([, uid]) => uid === WALL_UID(child)).at(-1)?.slice(2);
  assert.deepEqual([angleOf(4), angleOf(7), angleOf(6), angleOf(5)], [[512, 512, 420], [512, 1024, 420], [512, 1536, 420], [512, 1024, 420]]);

  // OA t2508-2525: right lever (8), bottom (11), top (9), left (10), each sounding at +1 and turning at +2
  const after = [
    [8, [0, 1024, 1024, 1024]],
    [11, [0, 512, 1024, 512]],
    [9, [0, 512, 512, 0]],
    [10, [0, 0, 0, 0]],
  ];
  for (const [lever, angles] of after) {
    c = f.tick;
    await button(f, WALL_UID(lever));
    const anim = [...f.anims.filter(([at, id]) => at === c + 1 && id === 6125), ...f.ifanims.filter(([at, , id]) => at === c + 1 && id === 6125)];
    assert.ok(anim.length, `lever ${lever}: animation 6125 at +1`);
    assert.deepEqual(at(f.sounds, c + 1).map(([, id]) => id), [2400], `lever ${lever}: sound 2400 at +1`);
    assert.equal(f.angles.filter(([at]) => at === c + 1).length, 0, `lever ${lever}: the disks turn at +2, not +1`);
    tick(f);
    assert.deepEqual([angleOf(4), angleOf(7), angleOf(6), angleOf(5)].map((angle) => angle?.[1]), angles, `lever ${lever}`);
    ticks(f, 3);
  }
  c = f.tick;
  await button(f, WALL_UID(12));
  assert.deepEqual(at(f.sounds, c + 1).map(([, id]) => id), [2400]);
  assert.equal(varbit(f, V.WALL), 0);
  tick(f);
  assert.equal(varbit(f, V.WALL), 1, "3545 at +2");
  assert.deepEqual(said(f, "Something in the wall goes 'clunk'.").map(([at, kind]) => [at - c, kind]), [[2, "game"]]);
  assert.ok(!f.closed.some(([at, id]) => id === 253 && at <= c + 2), "still open at +2");
  tick(f);
  assert.ok(f.closed.some(([at, id]) => id === 253 && at === c + 3) || f.overlays.some(([at, kind, group]) => at === c + 3 && kind === "close" && group === 253), "253 closes at +3");
  for (const id of V.DISKS) assert.equal(varbit(f, id), 0, `disk varbit ${id} cleared at +3`);
  assert.equal(line(f), undefined, "no message box for the clunk");

  // OA t2533-2537: walking through the solved wall
  ticks(f, 2);
  f.log.length = 0; f.sounds.length = 0;
  c = f.tick;
  await clickLoc(f, 23156, 2707, 10147);
  tick(f);
  assert.deepEqual(xyz(f), [2706, 10147, 0], "through at +2");
  assert.deepEqual([loc(38848, 2707, 10147)?.getType(), loc(38848, 2707, 10147)?.getFace()], [0, 0]);
  assert.deepEqual([loc(14198, 2706, 10147)?.getType(), loc(14198, 2706, 10147)?.getFace()], [0, 1]);
  assert.deepEqual(f.sounds.map(([at, id]) => [at - c, id]), [[2, 62]]);
  ticks(f, 2);
  assert.ok(loc(23156, 2707, 10147) && !loc(38848, 2707, 10147) && !loc(14198, 2706, 10147), "shut again 2 ticks later");
  assert.deepEqual(f.log, [], "no message");
});

// https://rsprox.com/recordings/9834b296c050474f88565f5f718f2e42/?from=764&to=770#t768
// https://rsprox.com/recordings/5c233a3a07df4e2fa5e7d38ec2bddf4c/?from=2647&to=2658#t2647
test("walkway: running stops onto (2722,10168); each section takes a barrel and 3 ropes, animates at +1 and sets its varbit at +2, with no message [OL 768, OA 2647-2658]", async (t) => {
  mockRandom(t, 0.999);
  const f = actor(t, [2721, 10168, 0], 70);
  f.p.setRunning(true);
  await send(f, { type: "move", worldX: 2722, worldY: 10168, modifierFlags: 0, run: true }, 3);
  assert.deepEqual(xyz(f), [2722, 10168, 0]);
  assert.equal(f.p.isRunningReturn(), false, "run is turned off");
  assert.equal(said(f, "You can't run on this walkway - it is far, far too slippery.").length, 1);

  for (const [stand, objectId, objectX, bit] of [[2721, 23213, 2722, V.WALK1], [2723, 23214, 2724, V.WALK2]]) {
    f.p.setLocation(new core.Location(stand, 10168, 0));
    give(f, I.BARREL); give(f, I.ROPE, 1); give(f, I.ROPE, 1); give(f, I.ROPE, 1);
    const ropes = has(f, I.ROPE);
    f.log.length = 0;
    const c = f.tick;
    await useOn(f, I.BARREL, objectId, objectX, 10168);
    assert.ok(at(f.anims, c + 1).some(([, id]) => id === 827), `${objectId}: animation 827 at +1: ${JSON.stringify(f.anims)}`);
    assert.deepEqual(at(f.sounds, c + 1).map(([, id]) => id), [3555]);
    assert.equal(varbit(f, bit), 0);
    tick(f);
    assert.equal(varbit(f, bit), 1, `${objectId}: varbit ${bit} at +2`);
    assert.equal(has(f, I.BARREL), 0);
    assert.equal(ropes - has(f, I.ROPE), 3, "three ropes (item 954)");
    ticks(f, 2);
    assert.deepEqual(f.log, [], "no message");
    assert.equal(varbit(f, V.FALLS), 0);
  }
});

// https://rsprox.com/recordings/262fc23ac5d74db8bb3016c683aefb16/?from=11350&to=11366#t11354
// https://rsprox.com/recordings/262fc23ac5d74db8bb3016c683aefb16/?from=11577&to=11592#t11580
test("repeated falls at the first section: keeping the barrel and ropes, holding the player, then the coast [OB 11354-11364]", async (t) => {
  mockRandom(t, 0);
  const f = actor(t, [2721, 10168, 0], 70);
  for (const falls of [1, 2, 3]) {
    ticks(f, 5); // back from the coast: OB's second fall is ~200 ticks after the first
    f.p.setLocation(new core.Location(2721, 10168, 0));
    f.p.needsPlacement = false; // the session clears it once the client is placed
    if (!has(f, I.BARREL)) give(f, I.BARREL);
    while (has(f, I.ROPE) < 3) give(f, I.ROPE);
    f.log.length = 0; f.sounds.length = 0; f.anims.length = 0;
    const c = f.tick;
    const t0 = c + 1; // OB t11354, the tick the barrel would have gone down
    await useOn(f, I.BARREL, 23213, 2722, 10168);
    assert.equal(varbit(f, V.FALLS), falls, `fall ${falls}: 3549 at T0`);
    assert.equal(varbit(f, V.WALK1), 0);
    tick(f);
    assert.deepEqual(said(f, "You slip and fall off the slippery, rotten walkway!").map(([at, kind]) => [at - t0, kind]), [[1, "game"]]);
    assert.ok(f.forced.includes(t0 + 1), `exact move at T0+1: ${JSON.stringify(f.forced)}`);
    assert.equal(f.forcedDirection, 2, "facing north, angle 1024");
    assert.deepEqual(xyz(f), [2721, 10170, 0], "(2721,10168) -> (2721,10170)");
    assert.ok(at(f.anims, t0 + 1).some(([, id]) => id === 6124), JSON.stringify(f.anims));
    // the player's clicks do nothing while it plays
    await send(f, { type: "move", worldX: 2716, worldY: 10165, modifierFlags: 0, run: false });
    assert.deepEqual(at(f.sounds, t0 + 2).map(([, id]) => id), [1436]);
    assert.ok(f.overlays.some(([at, kind, group]) => at === t0 + 2 && kind === "open" && group === 174), JSON.stringify(f.overlays));
    assert.ok(f.scripts.some(([at, id, args]) => at === t0 + 2 && id === 948 && JSON.stringify(args) === JSON.stringify(FADE_OUT)));
    await clickLoc(f, 23213, 2722, 10168);
    tick(f);
    assert.deepEqual(xyz(f), [2721, 10170, 0], "held in the water until T0+5");
    tick(f);
    assert.deepEqual(xyz(f), [2729, 3749, 0], "washed up at T0+5");
    await send(f, { type: "move", worldX: 2729, worldY: 3745, modifierFlags: 0, run: false });
    tick(f);
    assert.ok(f.scripts.some(([at, id, args]) => at === t0 + 7 && id === 948 && JSON.stringify(args) === JSON.stringify(FADE_IN)), JSON.stringify(f.scripts));
    ticks(f, 3);
    assert.deepEqual(said(f, "You end up washed up on the coast a little north of Olaf Hradson's camp.").map(([at, kind]) => [at - t0, kind]), [[10, "game"]]);
    assert.ok(f.overlays.some(([at, kind, group]) => at === t0 + 10 && kind === "close" && group === 174), JSON.stringify(f.overlays));
    assert.deepEqual(xyz(f), [2729, 3749, 0], "the clicks during the fall did not move the player");
    assert.deepEqual([has(f, I.BARREL), has(f, I.ROPE)], [1, 3], "barrel and ropes kept");
  }
});

// https://rsprox.com/recordings/b2614bb21a4d4a9c917e44aaf5e3671b/?from=21923&to=21954#t21944
test("a fall at the rusty gate after both repairs keeps the key and survives logout", async (t) => {
  mockRandom(t, 0);
  const f = actor(t, [2724, 10168, 0], 70);
  f.p.setAttribute("quest.olafs_quest.bits", 0b1100);
  give(f, 11041);
  await clickLoc(f, 23216, 2725, 10168);
  assert.deepEqual(xyz(f), [2725, 10168, 0]);
  tick(f);
  assert.deepEqual(f.varbits.filter(([, id]) => id === V.FALLS), [[2, V.FALLS, 1]]);
  tick(f);
  assert.deepEqual(xyz(f), [2725, 10170, 0]);
  assert.equal(said(f, "You slip and fall off the slippery, rotten walkway!").length, 1);
  assert.equal(line(f), undefined);
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  assert.deepEqual(xyz(f), [2729, 3749, 0]);
  assert.equal(has(f, 11041), 1);
  const sent = login(f);
  assert.deepEqual([sent[V.WALK1], sent[V.WALK2], sent[V.FALLS]], [1, 1, 1]);
});

test("the fall is safe on logout: a player who leaves mid-fall is left on the walkway or the coast, never in the water, and keeps the barrel and ropes", async (t) => {
  mockRandom(t, 0);
  for (const leaveAt of [1, 3, 6]) {
    const f = actor(t, [2721, 10168, 0], 70);
    give(f, I.BARREL); give(f, I.ROPE); give(f, I.ROPE); give(f, I.ROPE);
    const t0 = f.tick + 1;
    await useOn(f, I.BARREL, 23213, 2722, 10168);
    while (f.tick < t0 + leaveAt) tick(f);
    PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
    f.p.setRegistered(false);
    assert.doesNotThrow(() => ticks(f, 12), `ticks after a logout at T0+${leaveAt}`);
    const where = xyz(f).join(",");
    assert.ok(["2721,10168,0", "2729,3749,0"].includes(where), `logout at T0+${leaveAt}: saved at ${where}`);
    assert.deepEqual([has(f, I.BARREL), has(f, I.ROPE)], [1, 3]);
    assert.equal(f.p.isLocked?.() ?? false, false, "not left locked");
  }
});

// OL t779 and b2614bb21a4d4a9c917e44aaf5e3671b t22187 show 24147. All five models come from the cache.
test("the gate shows the model of each rusty key", async (t) => {
  mockRandom(t, 0.999);
  for (const [key, model] of [[11039, 24144], [11040, 24145], [11041, 24147], [11042, 24143], [11043, 24146]]) {
    const f = actor(t, [2725, 10168, 0], 70);
    give(f, key);
    await openBox(f, 23216, 2725, 10168);
    assert.deepEqual(f.models, [[GATE_UID(14), model]], `key ${key}`);
  }
});

// rsprox.net 1858 (Leagues V), stage 80 at login, keys at t29737/29744/29746, none while held at t29797.
test("skeletons still drop keys after unlocking the gate and completing the quest unless one is held", async (t) => {
  mockRandom(t, 0.999);
  const f = actor(t, [2725, 10168, 0], 70);
  const ground = core.ItemOnGroundManager;
  const keys = () => ground.ownedBy(f.p.getUsername()).filter((item) => item.getItem().getId() >= 11039 && item.getItem().getId() <= 11043).length;
  const skeleton = { getId: () => 4491, getOwner: () => null, getLocation: () => new core.Location(2725, 10160, 0) };
  const kill = () => PM.emitNpcDeath({ killer: f.p, npc: skeleton, npcId: 4491 });
  kill();
  assert.equal(keys(), 1);
  give(f, I.KEY);
  kill();
  assert.equal(keys(), 1, "no more while a key is held");
  await openBox(f, 23216, 2725, 10168);
  await button(f, GATE_UID(10));
  ticks(f, 2);
  assert.equal(has(f, I.KEY), 0);
  kill();
  assert.equal(keys(), 2, "the open gate and a key on the ground do not prevent a drop");
  olaf().complete(f.p);
  assert.equal(varbit(f, V.STAGE), 80);
  kill();
  assert.equal(keys(), 3, "still drops after completion");
  give(f, 11041);
  kill();
  assert.equal(keys(), 3, "no more while a key is held after completion");
});

// https://rsprox.com/recordings/5c233a3a07df4e2fa5e7d38ec2bddf4c/?from=2665&to=2676#t2673
test("rusty gate: the message box, then 252 with only the key slot's model; the right lock opens it, the wrong one does not [OA 2665-2676]", async (t) => {
  mockRandom(t, 0.999);
  const f = actor(t, [2725, 10168, 0], 70);
  give(f, I.KEY);
  let c = f.tick;
  await clickLoc(f, 23216, 2725, 10168);
  for (let i = 0; i < 2 && !line(f); i++) tick(f);
  assert.equal(line(f), "This gate has several locks, which seem to match with the rusty key's handle.");
  assert.equal(f.tick - c, 1);
  f.models.length = 0;
  await resume(f);
  assert.ok(f.opened.some(([, id]) => id === 252), "continue opens 252");
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), -1, "and closes the text box (OA t2672)");
  assert.deepEqual(f.models, [[GATE_UID(14), 24144]], "only 252:14 gets a model: the key's");

  // a wrong lock: nothing opens and the key stays
  f.sounds.length = 0;
  await button(f, GATE_UID(9));
  ticks(f, 3);
  assert.equal(has(f, I.KEY), 1, "the key is kept");
  assert.ok(!loc(38848, 2725, 10168), "the gate stays shut");
  assert.deepEqual(xyz(f), [2725, 10168, 0]);
  assert.equal(f.sounds.filter(([, id]) => id === 62).length, 0);

  // the right lock (cross, 252:10 for key 11039)
  if (!f.opened.slice(-1).some(([, id]) => id === 252) || f.closed.some(([, id]) => id === 252)) {
    await clickLoc(f, 23216, 2725, 10168);
    for (let i = 0; i < 2 && !line(f); i++) tick(f);
    await resume(f);
  }
  f.log.length = 0; f.sounds.length = 0; f.varbits.length = 0;
  c = f.tick;
  await button(f, GATE_UID(10));
  assert.equal(has(f, I.KEY), 0, "the key goes at +1");
  assert.ok(f.closed.some(([at, id]) => at === c + 1 && id === 252) || f.overlays.some(([at, kind, group]) => at === c + 1 && kind === "close" && group === 252), "252 closes at +1");
  assert.deepEqual(at(f.sounds, c + 1).map(([, id]) => id), [62]);
  assert.deepEqual([loc(38848, 2725, 10168)?.getType(), loc(38848, 2725, 10168)?.getFace()], [0, 2]);
  assert.deepEqual([loc(23217, 2726, 10168)?.getType(), loc(23217, 2726, 10168)?.getFace()], [0, 3]);
  assert.deepEqual(xyz(f), [2726, 10168, 0], "walked to (2726,10168)");
  ticks(f, 2);
  assert.ok(loc(23216, 2725, 10168) && !loc(38848, 2725, 10168) && !loc(23217, 2726, 10168), "restored 2 ticks later");
  assert.deepEqual(f.log, [], "no message");
  assert.deepEqual(f.varbits.filter(([, id]) => id === V.WALL), [], "the gate does not touch 3545 (the wall's varbit)");
});

async function openFirstChest(t, f) {
  const c = f.tick;
  await clickLoc(f, 14197, 2740, 10164);
  for (let i = 0; i < 3 && !loc(14196, 2740, 10164); i++) tick(f);
  const o = f.tick;
  assert.ok(loc(14196, 2740, 10164), "the chest opens");
  assert.ok(f.sounds.some(([at, id]) => at === o && id === 52), `sound 52 with the open chest: ${JSON.stringify(f.sounds)}`);
  return { c, o };
}

// https://rsprox.com/recordings/5c233a3a07df4e2fa5e7d38ec2bddf4c/?from=2713&to=2765#t2713
test("chest and Ulfric: open, the message with the camera and the spirit at +2, Ulfric rises at +7, the chest shuts at +9, and his death sets 3539 [OA 2713-2765]", async (t) => {
  const f = actor(t, [2740, 10163, 0], 70);
  const { o } = await openFirstChest(t, f);
  tick(f);
  assert.equal(said(f, "You open the chest and the vengeful spirit of a fremennik captain appears!").length, 0);
  tick(f);
  assert.deepEqual(said(f, "You open the chest and the vengeful spirit of a fremennik captain appears!").map(([at, kind]) => [at - o, kind]), [[2, "game"]]);
  assert.deepEqual(at(f.camera, o + 2).map((entry) => entry.slice(1)), [["moveto", 2740, 10163, 300], ["lookat", 2744, 10161, 10]]);
  assert.ok(at(f.sounds, o + 2).some(([, id]) => id === 3556), JSON.stringify(f.sounds));
  const [rise] = npcsNear([ULFRIC_RISE], 2744, 10161);
  assert.ok(rise, "spirit 4505 is there at +2");
  assert.deepEqual([rise.getLocation().getX(), rise.getLocation().getY()], [2744, 10161]);
  ticks(f, 4);
  assert.equal(npcsNear([ULFRIC], 2744, 10161).length + (rise.getNpcTransformationId?.() === ULFRIC ? 1 : 0), 0, "not risen before +7");
  tick(f);
  const ulfric = npcsNear([ULFRIC], 2744, 10161)[0] ?? (rise.getNpcTransformationId?.() === ULFRIC ? rise : null);
  assert.ok(ulfric, "4505 becomes 4500 at +7");
  assert.equal(ulfric.getForcedChat?.()?.getText?.() ?? ulfric.getForcedChat?.()?.text ?? ulfric.getForcedChat?.(), "Slay... Outlander... Intruder!");
  assert.ok(f.hints.some(([at]) => at === o + 7), `a hint arrow at +7: ${JSON.stringify(f.hints)}`);
  assert.ok(at(f.camera, o + 7).some(([, kind]) => kind === "reset"), JSON.stringify(f.camera));
  assert.equal(ulfric.getCombat().getTarget(), null);
  tick(f);
  assert.equal(ulfric.getCombat().getTarget(), f.p, "he attacks at +8");
  tick(f);
  assert.ok(loc(14197, 2740, 10164) && !loc(14196, 2740, 10164), "the chest shuts at +9");
  assert.equal(varbit(f, V.ULFRIC), 0);
  PM.emitNpcDeath({ killer: f.p, npc: ulfric, npcId: ULFRIC });
  assert.equal(varbit(f, V.ULFRIC), 1, "3539 on Ulfric's death");
});

// https://rsprox.com/recordings/5c233a3a07df4e2fa5e7d38ec2bddf4c/?from=2770&to=2784#t2772
test("second chest and reward: the note, then the treasure 2 ticks later with stage 80, the scroll and 4 single rubies; it shuts 9 ticks after [OA 2772-2784]", async (t) => {
  const f = actor(t, [2740, 10163, 0], 70);
  await openFirstChest(t, f);
  ticks(f, 7);
  const ulfric = npcsNear([ULFRIC, ULFRIC_RISE], 2744, 10161).at(-1);
  assert.ok(ulfric, "Ulfric to kill");
  PM.emitNpcDeath({ killer: f.p, npc: ulfric, npcId: ULFRIC });
  ticks(f, 4);
  const defence = f.p.getSkillManager().getExperience(core.Skill.DEFENCE);
  f.log.length = 0; f.sounds.length = 0;
  const { o } = await openFirstChest(t, f);
  assert.deepEqual(said(f, "You find a note in the chest...").map(([at, kind]) => [at - o, kind]), [[0, "game"]]);
  assert.equal(has(f, I.NOTE), 1, "the note comes with the first message");
  assert.equal(varbit(f, V.STAGE), 70);
  ticks(f, 2);
  assert.deepEqual(said(f, "...and a huge heap of treasure!").map(([at, kind]) => [at - o, kind]), [[2, "game"]]);
  assert.equal(varbit(f, V.TREASURE), 1);
  assert.equal(varbit(f, V.STAGE), 80);
  assert.equal(has(f, I.COINS), 20000);
  const rubies = f.p.getInventory().getItems().filter((item) => item?.getId?.() === I.RUBY);
  assert.deepEqual(rubies.map((item) => item.getAmount()), [1, 1, 1, 1], "4 rubies, one per slot");
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.DEFENCE) - defence, 12000);
  assert.deepEqual(f.jingles.map(([, id]) => id), [152]);
  assert.deepEqual(f.scroll[(153 << 16) | 5], [I.KEY, 400]);
  assert.deepEqual(f.scroll.position, [78, 128]);
  const texts = Object.entries(f.scroll).filter(([key]) => /^text/.test(key)).map(([, text]) => text);
  for (const text of ["1 Quest Point", "12,000 Defence XP", "20,000 Coins", "4 Rubies", "Brine Rat Cavern Access"]) {
    assert.ok(texts.includes(text), `scroll line "${text}": ${JSON.stringify(texts)}`);
  }
  ticks(f, 6);
  assert.ok(loc(14196, 2740, 10164), "still open at +8");
  tick(f);
  assert.ok(loc(14197, 2740, 10164) && !loc(14196, 2740, 10164), "shut 9 ticks after it opened");
});

// ------------------------------------------------------------------ ours: what no recording shows

async function openBox(f, id, x, y) {
  await clickLoc(f, id, x, y);
  for (let i = 0; i < 2 && !line(f); i++) tick(f);
  await resume(f);
}

test("ours: a wrong picture opens nothing, another option turns nothing, and the disks stay as they were left", async (t) => {
  const f = actor(t, [2707, 10147, 0], 70);
  await openBox(f, 23156, 2707, 10147);
  await send(f, { type: "widget_action", widgetId: WALL_UID(8), groupId: 253, childId: 8, buttonNum: 2, opId: 2, slot: -1, itemId: -1 }, 3);
  assert.deepEqual(V.DISKS.map((id) => varbit(f, id)), [3, 2, 1, 2], "only the first option pulls a lever");
  await button(f, WALL_UID(12));
  ticks(f, 3);
  assert.equal(varbit(f, V.WALL), 0, "the scrambled picture does not open the wall");
  await button(f, WALL_UID(8));
  ticks(f, 2);
  assert.deepEqual(V.DISKS.map((id) => varbit(f, id)), [4, 2, 2, 2]);
  f.p.getPacketSender().sendInterfaceRemoval();
  await openBox(f, 23156, 2707, 10147);
  assert.deepEqual(V.DISKS.map((id) => varbit(f, id)), [4, 2, 2, 2]);
});

test("ours: the gate stays shut without a key and uses the selected key when several are held", async (t) => {
  mockRandom(t, 0.999);
  const f = actor(t, [2725, 10168, 0], 70);
  await clickLoc(f, 23216, 2725, 10168);
  ticks(f, 2);
  assert.equal(said(f, "The gate is locked. One of the skeletons here must carry a key.").length, 1);
  assert.ok(!f.opened.some(([, id]) => id === 252));

  give(f, 11039); give(f, 11043);
  await useOn(f, 11043, 23216, 2725, 10168);
  for (let i = 0; i < 2 && !line(f); i++) tick(f);
  f.models.length = 0;
  await resume(f);
  assert.deepEqual(f.models, [[GATE_UID(14), 24146]], "the star key that was used");
  await button(f, GATE_UID(10));
  assert.deepEqual([has(f, 11039), has(f, 11043)], [1, 1], "the cross key is held, but not in the lock");
  await button(f, GATE_UID(13));
  assert.deepEqual([has(f, 11039), has(f, 11043)], [1, 0]);
  ticks(f, 4);
});

test("ours: before the cavern stage the wall and the chest are not the quest's", async (t) => {
  for (const [at, id, x, y] of [[[2707, 10147, 0], 23156, 2707, 10147], [[2740, 10163, 0], 14197, 2740, 10164]]) {
    const f = actor(t, at, 60);
    await clickLoc(f, id, x, y);
    ticks(f, 3);
    assert.equal(line(f), undefined);
    assert.ok(!f.opened.length && loc(id, x, y), `${id} stays as it is`);
    assert.deepEqual(xyz(f), at);
  }
});

test("ours: a login sends the finished quest's varbits again, and finishing twice pays once", (t) => {
  const f = actor(t, [2740, 10163, 0], 70);
  olaf().complete(f.p);
  const coins = has(f, I.COINS);
  olaf().complete(f.p);
  assert.equal(has(f, I.COINS), coins, "paid once");
  f.varbits.length = 0;
  PM.emitPlayerLogin({ player: f.p });
  PM.emitCustomEvent("player:bootstrap-complete", { player: f.p });
  for (const [id, value] of [[V.STAGE, 80], [V.TREASURE, 1]]) {
    assert.ok(f.varbits.some(([, sent, to]) => sent === id && to === value), `varbit ${id} = ${value}`);
  }
});

function login(f) {
  f.varbits.length = 0;
  PM.emitPlayerLogin({ player: f.p });
  PM.emitCustomEvent("player:bootstrap-complete", { player: f.p });
  return Object.fromEntries(f.varbits.map(([, id, value]) => [id, value]));
}

test("ours: a login halfway sends what has been done so far, and the disks as they were left", async (t) => {
  const f = actor(t, [2707, 10147, 0], 70);
  await openBox(f, 23156, 2707, 10147);
  await button(f, WALL_UID(8));
  ticks(f, 2);
  f.p.getPacketSender().sendInterfaceRemoval();
  let sent = login(f);
  assert.deepEqual(V.DISKS.map((id) => sent[id]), [4, 2, 2, 2]);
  assert.equal(sent[V.WALL], undefined);

  // both deliveries, the wall, both sections, the gate and Ulfric
  f.p.setAttribute("quest.olafs_quest.bits", 0b10111111);
  f.p.setAttribute("quest.olafs_quest.falls", 2);
  sent = login(f);
  for (const [id, value] of [[V.STAGE, 70], [V.INGRID, 2], [V.VOLF, 2], [V.WALL, 1], [V.WALK1, 1], [V.WALK2, 1], [V.ULFRIC, 1], [V.FALLS, 2]]) {
    assert.equal(sent[id], value, `varbit ${id}`);
  }
  assert.equal(sent[V.DISKS[0]], undefined, "a solved wall sends no disks");
});

test("ours: a gift missed by closing the chat is given once, and never twice to a save from before", async (t) => {
  const thanks = /^Well, since you have come/;
  const f = actor(t, [2670, 3670, 0], 20);
  give(f, I.CRUDE); give(f, I.CRUDER);
  start(f, INGRID, "delivering-the-presents-ingrid-s-present");
  await until(f, "Certainly! Here it is. He sends his best wishes along with it.");
  f.p.getDialogueManager().reset();
  assert.equal(login(f)[V.INGRID], 1, "still owed");
  for (const want of [1, 1]) {
    start(f, INGRID, "delivering-the-presents-ingrid-s-present");
    for (let i = 0; i < 10 && !thanks.test(line(f) ?? ""); i++) await resume(f);
    assert.equal(has(f, I.BREAD), want);
    f.p.getDialogueManager().reset();
  }

  const old = actor(t, [2670, 3670, 0], 30);
  old.p.setAttribute("quest.olafs_quest.bits", 0b11);
  start(old, INGRID, "delivering-the-presents-ingrid-s-present");
  for (let i = 0; i < 10 && !thanks.test(line(old) ?? ""); i++) await resume(old);
  assert.equal(has(old, I.BREAD), 0, "an older save had its bread at the hand-over");
});

test("ours: leaving on the tick after the drop into the pit still counts as having reached it", async (t) => {
  const f = actor(t, [2748, 3732, 0], 60);
  give(f, I.SPADE);
  await send(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 2, slot: slotOf(f, I.SPADE), itemId: I.SPADE }, 1);
  for (let i = 0; i < 10 && xyz(f)[1] < 10000; i++) tick(f);
  assert.equal(olaf().getStage(f.p), 60);
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  assert.equal(olaf().getStage(f.p), 70);
});
