// Leaving Pandemonium's talks and scenes: what pandemonium-talk-exits and pandemonium-scene-exits share. Real packets, a real
// death, real teleports, every plugin.
const assert = require("node:assert/strict");
const h = require("../quest-capture-harness.cjs");

const LUMBRIDGE = [3222, 3218, 0], PUB = [3050, 2968, 0], DOCK = [3059, 2978, 0], SARIM = [3025, 3209, 0], LEDGER = [3060, 2985, 0];
const WILL_ABOARD = 14958, STEVE = 14967, SHIPYARD_JIM = 14973, OLD_GROG = 14976, TASK = 599, CRATE = 32807;
const FOV = 4606, ARROW = 14192, MINIMAP = 6719, OVERLAY_HUD = (161 << 16) | 8, FADE = (161 << 16) | 1;
const PORTS = "../../plugins/skills/sailing/porttasks/Common.PortTasks", SHIPYARD = "../../plugins/skills/sailing/Shipyard.Sailing.js";
/** Player -> what opened on their screen; the harness loads no shops, so a shop counts as it is asked for. */
const openedBy = new WeakMap();
let core, N, I, Ports, Shipyard;

async function setup() {
  h.key = "pandemonium";
  require("../../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  await h.setup([[3025, 3208], [3054, 3193], [3032, 3040], [3050, 2968], [3069, 2987], [2084, 2730], LUMBRIDGE], { definitions: true });
  core = h.core;
  N = core.NpcIdentifiers;
  I = core.ItemIdentifiers;
  Ports = require(PORTS);
  Shipyard = require(SHIPYARD);
  const { ShopManager } = core, open = ShopManager.open;
  ShopManager.open = (player, ...rest) => { openedBy.get(player)?.push("shop"); return open.call(ShopManager, player, ...rest); };
  return { core, N, I, Ports, Shipyard };
}

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const near = (f, [x, y], reach = 12) => Math.abs(at(f)[0] - x) <= reach && Math.abs(at(f)[1] - y) <= reach;
const varbit = (f, id) => Number(f.player.getPacketSender().getVarbit(id)) || 0;
const own = (f, id) => [...core.World.getNpcs()].find((npc) => npc?.getId?.() === id && npc.getOwner?.() === f.player);
const ship = (f) => require("../../plugins/skills/sailing/StaticShips.Sailing").all().find((s) => s.boat.ownerPlayerId === f.player.getIndex());
const tick = (f, count = 1) => { for (let i = 0; i < count; i++) { h.tick(f); core.BoatManager.tick(); } };
const send = (f, packet) => f.connection.dispatch([packet]);

/** One actor's scope, taken out of the world after: a sweep over lines and ticks stays quick. */
async function each(play) {
  const hooks = [];
  try { return await play({ after: (hook) => hooks.push(hook) }); } finally {
    for (const hook of hooks.reverse()) hook();
    core.World.getNpcs().releaseHeldSlots();
  }
}

/** Logged in at `stage`, with what a player there has. */
function actor(t, { stage = 0, at: tile = SARIM, items = () => [], attributes = {}, raft = stage >= 28, task = stage >= 34 && stage < 44, done = [] }) {
  const f = h.actor(t, { stage, at: tile, items: [I.TINDERBOX, ...items()], done, attributes: { "pandemonium:stage-version": 3, ...attributes } });
  if (raft) core.Sailing.giveBoat(f.player, "raft", "the_pandemonium");
  if (task) Ports.setSlots(f.player, [{ id: TASK, taken: 0, delivered: 0 }, null, null, null, null]);
  f.view = { hidden: false, moved: false };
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
  return f;
}

const state = (f) => {
  const pack = f.player.getInventory();
  return {
    stage: h.stage(f), cup: pack.getAmount(I.OLD_CUP), log: pack.getAmount(I.CAPTAINS_LOG), fullLog: pack.getAmount(I.CAPTAINS_LOG_2),
    tools: [I.HAMMER, I.SAW].map((id) => pack.getAmount(id)), coupons: pack.getAmount(I.SAWMILL_COUPON_WOOD_PLANK_), kits: varbit(f, 18316),
    task: Ports.slots(f.player).some((slot) => slot?.id === TASK), crate: Ports.heldCrate(f.player), boats: f.player.getSailing().boats.length,
    grog: Boolean(own(f, OLD_GROG)),
  };
};
/** A death takes items and a logout the owner's NPCs; the rest is as it was. */
const kept = (name, now) => {
  const { stage, kits, task, boats, ...pack } = now;
  if (name === "a death") return { stage, kits, task, boats, grog: pack.grog };
  if (name === "a logout") return { stage, kits, task, boats, cup: pack.cup, log: pack.log, fullLog: pack.fullLog, coupons: pack.coupons };
  return now;
};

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
/** The kinds of chat something else can open: how, on which interface, and what its Continue or first option sends. The last three close nothing first. */
const chats = () => ({
  "another dialogue": [(f) => {
    f.player.getPacketSender().sendInterfaceRemoval();
    f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, OTHER)));
  }, 229, { widgetId: (229 << 16) | 4, childIndex: -1 }],
  "a lone message box": [(f) => core.StatementDialogue.send(f.player, OTHER), 229, { widgetId: (229 << 16) | 4, childIndex: -1 }],
  "a lone item box": [(f) => core.ItemStatementDialogue.send(f.player, COINS, OTHER), 193, { widgetId: core.ItemStatementDialogue.UNIVERSE_UID, childIndex: -1 }],
  "a menu": [(f) => core.MultiChatboxPrompt.showPrompt("PandemoniumTest", f.player, OTHER, ["One", () => {}, "Two", () => {}]), 219,
    { widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 }],
});
const KINDS = ["another dialogue", "a lone message box", "a lone item box", "a menu"];
/** Something else takes the chatbox, as a random event or another plugin's box does. */
function replaceTalk(f, kind = KINDS[0]) {
  const [open, group, answer] = chats()[kind];
  open(f);
  const other = { kind, group, answer, boxes: f.boxes.length, current: f.player.getDialogueManager().getCurrent(), serial: f.player.getTeleportSerial() };
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), group, kind);
  return other;
}
/** A menu still waiting for its answer closes when the game moves the player (docs/dialogue-click-close.md). */
const movedFrom = (f, other) => other.kind === "a menu" && f.player.getTeleportSerial() !== other.serial;
/** That chat is still the one up, nothing has been opened over or behind it, and it has no dialogue but its own. */
function stillUp(f, other, what) {
  const manager = f.player.getDialogueManager();
  const closed = movedFrom(f, other);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), closed ? -1 : other.group, `${what}: ${other.kind} is ${closed ? "closed by the move" : "up"}`);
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
  assert.deepEqual({ fov: varbit(f, FOV), arrow: varbit(f, ARROW), minimap: varbit(f, MINIMAP), ...f.view },
    { fov: 0, arrow: 0, minimap: 0, hidden: false, moved: false }, what);
  assert.equal(sender.getSubInterfaceAt(OVERLAY_HUD), undefined, `${what}: the intro HUD`);
  assert.equal(f.dark(), false, `${what}: the dark`);
  if (other) return stillUp(f, other, what);
  assert.equal(f.player.getDialogueManager().isActive(), false, `${what}: a talk`);
  assert.equal(h.shown(f), null, what);
  assert.equal(sender.getChatboxGroupId(), -1, `${what}: a chatbox`);
}

const talkTo = (find) => async (f) => { await h.talk(f, find(f)); };
const npcAt = (id, tile) => talkTo((f) => h.spawn(f, N[id], tile));
const will = npcAt("WILL", [3025, 3208, 0]), dockJim = npcAt("JUNIOR_JIM", [3059, 2979, 0]);
const aboard = talkTo((f) => own(f, WILL_ABOARD)), steve = talkTo((f) => own(f, STEVE)), grog = talkTo((f) => own(f, OLD_GROG));

/** At the shipyard at `stage`, by Jim's own trip. */
const inYard = (stage, then) => async (f) => {
  await dockJim(f);
  for (let i = 0; i < 40 && Shipyard.visitedBoat(f.player) === undefined; i++) { if (h.shown(f)?.text) await h.continueLine(f); else tick(f); }
  for (let i = 0; i < 6 && !h.shown(f)?.text; i++) tick(f);
  await h.continueLine(f);
  h.quest().setStage(f.player, stage);
  f.player.getPacketSender().sendInterfaceRemoval();
  tick(f, 2);
  await then?.(f);
};
const yardJim = talkTo((f) => own(f, SHIPYARD_JIM));

const dark = (f) => varbit(f, MINIMAP) === 2;
const says = (text) => (f) => h.shown(f)?.who !== "menu" && h.shown(f)?.text?.startsWith(text);
const packetFor = (f) => {
  const group = f.player.getPacketSender().getChatboxGroupId();
  return { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 };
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
/** Reads on until `done`, with no tick after the continue or the pick that brings it. */
async function upTo(f, done, picks = []) {
  const left = [...picks];
  for (let i = 0; i < 400 && !done(f); i++) {
    const line = h.shown(f);
    if (line?.who === "menu") {
      const options = line.text.split("|"), pick = left.findIndex((option) => options.includes(option));
      assert.ok(pick >= 0, line.text);
      await send(f, { type: "dialogue_continue", widgetId: h.core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: options.indexOf(left.splice(pick, 1)[0]) + 1 });
    } else if (line?.text) await proceed(f);
    if (!done(f)) tick(f);
  }
  assert.ok(done(f), `not reached; stage ${h.stage(f)}, "${h.shown(f)?.text}"`);
}
const partOf = (f, part) => ship(f).spec.locs.find((entry) => entry.part === part);
async function operate(f, part, option) {
  const { boat } = ship(f), loc = partOf(f, part);
  const clickType = h.core.ObjectDefinition.forPlayer(loc.id, f.player).getActions().indexOf(option) + 1;
  await send(f, { type: "object_option", id: loc.id, x: boat.deckBaseX + loc.x, y: boat.deckBaseY + loc.y, clickType });
}
async function deploy(f) {
  const { boat } = ship(f);
  await send(f, { type: "object_option", id: h.core.CacheDefinitions.getLocId("sailing_intro_salvaging_hook"), x: boat.deckBaseX + 3, y: boat.deckBaseY + 2, clickType: 1 });
}
const portal = async (f) => { await send(f, { type: "object_option", id: h.core.ObjectIdentifiers.SHIPYARD_PORTAL, x: 2083, y: 2731, clickType: 1 }); };
const TOOLS = () => [I.SAW, I.HAMMER];

/** Jim's box with a camera -> [the player, the talk, its step]. */
const CAMERAS = [
  ["the docking point", { stage: 30, at: DOCK }, dockJim, "LhIFh_"],
  ["the notice board", { stage: 44, at: DOCK, items: () => [I.CAPTAINS_LOG] }, dockJim, "VOIS_P"],
  ["the captain's log", { stage: 44, at: DOCK, items: () => [I.CAPTAINS_LOG] }, dockJim, "mBygf3"],
];
/** Scene -> [the player, up to its first tick, how many ticks of it, its menus' picks]. */
const SCENES = {
  "aboard from Port Sarim": [{ stage: 0 }, async (f) => { await will(f); await upTo(f, () => f.dark(), ["Yes.", "I guess I'm ready..."]); }, 6],
  "ashore again": [{ stage: 8 }, async (f) => { await aboard(f); await until(f, says("This isn't the can-do attitude"), ["Actually, I want to go back to Port Sarim."]); await proceed(f); }, 4],
  "ashore by the gangplank": [{ stage: 8 }, async (f) => {
    h.PM.emitCustomEvent("sailing:disembark-supplied", { player: f.player, boat: ship(f).boat, dock: { id: "port_sarim", theName: "Port Sarim" } });
  }, 4],
  "the salvage and the way into the pub": [{ stage: 14 }, deploy, 90],
  "into the shipyard": [{ stage: 24, at: DOCK, items: () => [I.OLD_CUP] }, async (f) => { await dockJim(f); await upTo(f, () => f.dark()); }, 6],
  "out of the shipyard by Jim": [{ stage: 28, at: DOCK, items: TOOLS }, inYard(30, async (f) => { await yardJim(f); await upTo(f, () => f.dark()); }), 6],
  "out of the shipyard by the portal": [{ stage: 28, at: DOCK, items: TOOLS }, inYard(30, async (f) => { await portal(f); await until(f, dark); }), 6],
  "out of the shipyard without the quest": [{ stage: 28, at: DOCK, items: TOOLS }, inYard(50, async (f) => { await portal(f); await until(f, dark); }), 6],
  "Steve's shop": [{ stage: 24, at: PUB }, async (f) => { await steve(f); await until(f, says("Aye!"), ["Let's see what you have."]); await proceed(f); }, 3],
  "Old Grog's dark": [{ stage: 46, at: PUB }, async (f) => { await grog(f); await upTo(f, () => f.dark()); }, 7],
  "Old Grog's dark, by Steve": [{ stage: 46, at: PUB }, async (f) => { await steve(f); await upTo(f, () => f.dark()); }, 7],
  "the helm": [{ stage: 8 }, async (f) => { await operate(f, "helm", "Navigate"); }, 5],
  "the stop at the wreck": [{ stage: 10 }, async (f) => {
    await operate(f, "helm", "Navigate");
    tick(f, 5);
    await operate(f, "sails", "Set");
    tick(f, 5);
    const { boat } = ship(f);
    boat.fineX = 3032 * 128; boat.fineY = 3039 * 128 + 96; // one of the recordings' stops
    boat.moveMode = 0;
  }, 5],
};

module.exports = { h, LUMBRIDGE, PUB, DOCK, SARIM, LEDGER, TASK, CRATE, FOV, MINIMAP, setup, at, near, varbit, own, ship, tick, send, each, actor, state, kept, AWAY, CLICKS, logout, login, KINDS, replaceTalk, movedFrom, stillUp, answer, free,
  talkTo, npcAt, will, dockJim, aboard, steve, grog, inYard, yardJim, OLD_GROG, STEVE, WILL_ABOARD, SHIPYARD_JIM,
  dark, says, until, onward, proceed, upTo, operate, deploy, packetFor, SCENES, CAMERAS };
