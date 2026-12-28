// Real server, packets, definitions and ticks shared by Shadows of Custodia's tests.
const assert = require("node:assert/strict");
const h = require("../quest-capture-harness.cjs");
const { PlayerDialogue } = require("../../dist/game/model/dialogues/entries/impl/PlayerDialogue");
const LUMBRIDGE = [3222, 3218, 0], MINIMAP = 6719, FADE = (161 << 16) | 1;
const openedBy = new WeakMap(), actors = new WeakMap();
let core;
const TOWN = [1369, 3344, 0], PUB = [1396, 3355, 0], UPSTAIRS = [1382, 3359, 1], MOUTH = [1295, 3376, 0], DEN = [1296, 9767, 0];
const STAGE = "quest.shadows_of_custodia.stage", FLAGS = "quest.shadows_of_custodia.flags", BOWS = "quest.shadows_of_custodia.bows";
const FLAG = {
  BARKEEP: 1 << 0, SHOPKEEP: 1 << 1, CITIZEN: 1 << 2, SILLYMAN: 1 << 3, WALL_REPAIR: 1 << 4, PARENTS: 1 << 5, PREBOYS_CHAT: 1 << 10,
  CREATURES_SLAIN: 1 << 11, ARIADNA_MET: 1 << 12, POSTBOW_CHAT: 1 << 13, PARENTS_REFUSED: 1 << 15,
};
const LOC = { BOARD: 56416, PLANK: 56417, PUDDLE: 56422, WALL: 56432, LADDER: 56427, CAVE: 56439 };
const SKILLS = ["SLAYER", "FISHING", "CONSTRUCTION", "HUNTER", "HITPOINTS"];
let N, I;

async function setup() {
  h.key = "shadows_of_custodia";
  require("../../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  await h.setup([TOWN, PUB, MOUTH, DEN, [1331, 3330], LUMBRIDGE], { definitions: true });
  core = h.core;
  N = core.NpcIdentifiers;
  I = core.ItemIdentifiers;
  const { ShopManager } = core, open = ShopManager.open;
  ShopManager.open = (player, ...rest) => { openedBy.get(player)?.push("shop"); return open.call(ShopManager, player, ...rest); };
  h.PM.createApi("CustodiaTest").onCustomEvent("interface:opened", ({ player, groupId }) => {
    if (groupId === 270 && actors.has(player)) actors.get(player).menuOpens++;
  });
  h.continueLine = async (f) => { await send(f, packetFor(f)); tick(f); };
  return { core, N, I };
}

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const near = (f, [x, y], reach = 12) => Math.abs(at(f)[0] - x) <= reach && Math.abs(at(f)[1] - y) <= reach;
const varbit = (f, id) => Number(f.player.getPacketSender().getVarbit(id)) || 0;
const own = (f, id) => [...core.World.getNpcs()].find((npc) => npc?.getId?.() === id && npc.getOwner?.() === f.player);
const tick = (f, count = 1) => h.ticks(f, count);
const send = (f, packet) => f.connection.dispatch([packet]);

/** One actor's scope, taken out of the world after: a sweep over lines and ticks stays quick. */
async function each(play) {
  const hooks = [];
  try { return await play({ after: (hook) => hooks.push(hook) }); } finally {
    for (const hook of hooks.reverse()) hook();
    core.World.getNpcs().releaseHeldSlots();
  }
}

/** Logged in at `stage`, with the quest's requirements; Death, met already, keeps no one after a real death. */
function actor(t, { stage = 0, at = TOWN, items = () => [], flags = 0, bows = 0, done = ["children_of_the_sun"], name = null } = {}) {
  const f = h.actor(t, { stage, at, items: [I.TINDERBOX, ...items()], done, attributes: { [FLAGS]: flags, [BOWS]: bows, "account:onboarded": true } });
  f.view = { hidden: false, moved: false };
  f.menuOpens = 0;
  actors.set(f.player, f);
  f.opened = [];
  f.boxes = [];
  openedBy.set(f.player, f.opened);
  let dark = false;
  f.dark = () => dark && f.player.getPacketSender().getSubInterfaceAt(FADE) !== undefined;
  const sender = f.player.getPacketSender();
  const spy = (name, note) => {
    const real = sender[name];
    assert.equal(typeof real, "function", name);
    sender[name] = function (...args) { note(...args); return real.apply(this, args); };
  };
  spy("sendHideNpcOps", (on) => { f.view.hidden = on; });
  spy("sendCameraMoveTo", () => { f.view.moved = true; });
  spy("sendCameraReset", () => { f.view.moved = false; });
  spy("sendInterface", (id) => f.opened.push(id));
  spy("sendChatboxInterface", (id) => f.boxes.push(id));
  // The overlay may stay up once it has faded in: its script's last fade says which.
  for (const name of ["sendSubInterface", "mountSubInterface"]) {
    spy(name, (uid, group, type, { postScripts = [] } = {}) => { if (uid === FADE) dark = postScripts[0]?.args[3] === 0; });
  }
  if (stage > 0) h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  tick(f, 3);
  if (name) f.player.setUsername(name);
  for (const skill of SKILLS) f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], 60).setCurrentLevel(h.core.Skill[skill], 60, false);
  return f;
}

/** Someone of the quest's, spawned beside the player and talked to. */
const talkTo = (id) => async (f) => {
  const [x, y] = at(f);
  await h.talk(f, h.spawn(f, N[id] ?? id, [x, y + 1, f.player.getLocation().getZ()]));
};
const flagsOf = (f) => Number(f.player.getAttribute(FLAGS)) || 0;
const pack = (f, id) => f.player.getInventory().getAmount(id);

/** Everything the quest changes on a player. */
const state = (f) => ({
  stage: h.stage(f), flags: flagsOf(f), bows: Number(f.player.getAttribute(BOWS)) || 0, points: f.player.getPoints?.()?.getQuestPoints?.(),
  scrap: pack(f, I.WET_FABRIC_SCRAP), longbows: pack(f, I.WILLOW_LONGBOW), logs: pack(f, I.MAPLE_LOGS),
});
/** A real click on a loc of the quest's, which the map or the player's varbits show at `tile`. */
const click = (id, tile, option = 1) => async (f) => { await h.clickObject(f, id, tile, option); };

/** An op of the wet fabric scrap's, as the client sends it from the inventory. */
async function onScrap(f, buttonNum) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === I.WET_FABRIC_SCRAP);
  await send(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum, slot, itemId: I.WET_FABRIC_SCRAP });
  tick(f);
}

const destroyScrap = (f) => onScrap(f, 7);

const widget = (groupId, childId, extra) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, itemId: -1, ...extra });
const teleport = (type) => (f) => core.TeleportHandler.teleport(f.player, new core.Location(...LUMBRIDGE), core.TeleportType[type], false);
/** These take the player away. */
const AWAY = {
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a spell": teleport("NORMAL"),
  "a teleport tab": teleport("TELE_TAB"),
  "a move by the server": (f) => { f.player.moveTo(new core.Location(...LUMBRIDGE)); },
};
/** These are the player's own clicks: outside a held scene they close the chat. */
const CLICKS = {
  "a one-tile walk": (f) => send(f, { type: "move", worldX: at(f)[0], worldY: at(f)[1] - 1, modifierFlags: 0, run: false }),
  "a longer walk": (f) => send(f, { type: "move", worldX: at(f)[0] - 3, worldY: at(f)[1] - 2, modifierFlags: 0, run: true }),
  Escape: (f) => send(f, { type: "interface_close" }),
  "the run orb": (f) => send(f, { type: "varp_transmit", varpId: 173, value: f.player.isRunningReturn() ? 0 : 1 }),
  "an emote": (f) => send(f, widget(216, 2, { slot: 0 })),
  "a side tab": (f) => send(f, widget(149, 0, { buttonNum: 2, slot: 0, itemId: I.TINDERBOX })),
};
/** As the world logs a player out: their area, every plugin, their tasks. */
function logout(f) {
  const area = f.player.getArea();
  if (area) h.PM.callArea(area, "leave", f.player, true);
  f.player.onLogout();
  f.player.setRegistered(false);
}

function login(f) {
  f.player.setRegistered(true);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
}

const OTHER = "Something else has your attention.";
const COINS = 995;
/** The kinds of chat something else can open: how, on which interface, and what its Continue or first option sends. None closes the existing box first. */
const chats = () => ({
  "another dialogue": [(f) => {
    f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, OTHER)));
  }, 229, { widgetId: (229 << 16) | 4, childIndex: -1 }],
  "a lone message box": [(f) => core.StatementDialogue.send(f.player, OTHER), 229, { widgetId: (229 << 16) | 4, childIndex: -1 }],
  "a lone item box": [(f) => core.ItemStatementDialogue.send(f.player, COINS, OTHER), 193, { widgetId: core.ItemStatementDialogue.UNIVERSE_UID, childIndex: -1 }],
  "a double item box": [(f) => core.DoubleItemStatementDialogue.send(f.player, COINS, I.TINDERBOX, OTHER), 11,
    { widgetId: (11 << 16) | 4, childIndex: -1 }],
  "a player line": [(f) => PlayerDialogue.send(f.player, OTHER, 588), 217, { widgetId: (217 << 16) | 5, childIndex: -1 }],
  "an NPC line": [(f) => new core.NpcDialogue(0, N.ICTUS, OTHER, "Ictus", 588).send(f.player), 231, { widgetId: (231 << 16) | 5, childIndex: -1 }],
  "a menu": [(f) => core.MultiChatboxPrompt.showPrompt("CustodiaTest", f.player, OTHER, ["One", () => { f.picked = 1; }, "Two", () => {}]), 219,
    { widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 }],
});
const KINDS = ["another dialogue", "a lone message box", "a lone item box", "a menu", "a player line", "an NPC line"];
/** Something else takes the chatbox, as a random event or another plugin's box does. */
function replaceTalk(f, kind = KINDS[0]) {
  const [open, group, answer] = chats()[kind];
  open(f);
  const other = { kind, group, answer, boxes: f.boxes.length, current: f.player.getDialogueManager().getCurrent() };
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), group, kind);
  return other;
}
/** That chat is still the one up, nothing has been opened over or behind it, and it has no dialogue but its own. */
function stillUp(f, other, what) {
  const manager = f.player.getDialogueManager();
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), other.group, `${what}: ${other.kind} is up`);
  assert.deepEqual(f.boxes.slice(other.boxes), [], `${what}: a box over ${other.kind}`);
  assert.equal(manager.isActive() ? manager.getCurrent() : undefined, other.kind === KINDS[0] ? other.current : undefined, `${what}: a talk behind ${other.kind}`);
}
/** Its Continue, or a pick from its menu, closes it, a tick later at the most. */
async function answer(f, other) {
  await send(f, { type: "dialogue_continue", ...other.answer });
  tick(f);
}

/** Nothing of the quest is left on a player who is elsewhere; `other`: the unrelated box that stays up. */
function free(f, what, other) {
  const sender = f.player.getPacketSender();
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
  assert.equal(f.player.isUntargetable(), false, `${what}: untargetable`);
  assert.deepEqual({ minimap: varbit(f, MINIMAP), ...f.view },
    { minimap: 0, hidden: false, moved: false }, what);
  assert.equal(f.dark(), false, `${what}: the dark`);
  if (other) return stillUp(f, other, what);
  assert.equal(f.player.getDialogueManager().isActive(), false, `${what}: a talk`);
  assert.equal(h.shown(f), null, what);
  assert.equal(sender.getChatboxGroupId(), -1, `${what}: a chatbox`);
}

const says = (text) => (f) => h.shown(f)?.who !== "menu" && h.shown(f)?.text?.startsWith(text);
const packetFor = (f) => {
  const group = f.player.getPacketSender().getChatboxGroupId();
  return { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : [11, 229].includes(group) ? 4 : 0), childIndex: -1 };
};
/** Reads on until `done`, a tick at a time. */
async function until(f, done, picks = [], limit = 400) {
  const left = [...picks];
  for (let i = 0; i < limit; i++) {
    if (done(f)) return;
    await onward(f, left);
  }
  assert.fail(`not reached; stage ${h.stage(f)}, "${h.shown(f)?.text}", ${at(f)}`);
}
async function onward(f, left = []) {
  const line = h.shown(f);
  if (line?.who === "menu") {
    const pick = left.findIndex((option) => line.text.split("|").includes(option));
    if (pick < 0) return tick(f);
    await h.choose(f, left.splice(pick, 1)[0]);
  } else if (line?.text) await h.continueLine(f);
  else tick(f);
}
/** The last line continued, and no tick after it: what it starts is still to come. */
const proceed = async (f) => { await send(f, packetFor(f)); };

const MAIN = (161 << 16) | 16;
const WINDOWS = {
  bank: [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === 12 && f.player.getPacketSender().isSubInterfaceOpen(12)],
  modal: [(f) => f.player.getPacketSender().sendSubInterface(MAIN, 134, 0), (f) => f.player.getPacketSender().getSubInterfaceAt(MAIN)?.groupId === 134],
  creation: [(f) => {
    f.menu = new core.CreationMenu("How many?", [I.BRONZE_DAGGER], { execute() { f.created = true; } });
    f.player.getPacketSender().sendCreationMenu(f.menu);
  }, (f) => f.player.getCreationMenu() === f.menu && f.player.getPacketSender().isSubInterfaceOpen(270) && f.menuOpens === 1],
  amount: [(f) => {
    f.player.setEnteredAmountAction(f.input = { execute() { f.answered = true; } });
    f.player.getPacketSender().sendEnterAmountPrompt("How many?");
  }, (f) => f.player.getEnteredAmountAction() === f.input],
  text: [(f) => {
    f.player.setEnteredSyntaxAction(f.input = { execute() { f.answered = true; } });
    f.player.getPacketSender().sendEnterInputPrompt("What name?");
  }, (f) => f.player.getEnteredSyntaxAction() === f.input],
};

async function answerPrompt(f, kind) {
  WINDOWS[kind][0](f);
  assert.ok(WINDOWS[kind][1](f));
  await send(f, kind === "amount" ? { type: "dialogue_amount", amount: 5 } : { type: "dialogue_input", value: "abc" });
  f.connection.processTurnPackets();
  assert.equal(f.answered, true);
  assert.equal(f.player.getPacketSender().hasInputPrompt(), false);
}

function force(f, delay = 2) {
  const move = new core.ForceMovement(f.player.getLocation().clone(), new core.Location(0, 2, 0), 0, 60, 0, 0xffff);
  core.TaskManager.submit(new core.ForceMovementTask(f.player, delay, move));
}

module.exports = { h, LUMBRIDGE, MINIMAP, at, near, varbit, own, tick, send, each, AWAY, CLICKS, logout, login, KINDS, replaceTalk, stillUp, answer, free,
  says, until, proceed, packetFor, WINDOWS, answerPrompt, force, setup, onScrap, destroyScrap, actor, talkTo, state, click, flagsOf, pack, TOWN, PUB, UPSTAIRS, MOUTH, DEN, STAGE, FLAGS, BOWS, FLAG, LOC };
