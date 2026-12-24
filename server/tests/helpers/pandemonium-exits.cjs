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
function actor(t, { stage = 0, at: tile = SARIM, items = () => [], attributes = {}, raft = stage >= 28, task = stage >= 34 && stage < 44 }) {
  const f = h.actor(t, { stage, at: tile, items: [I.TINDERBOX, ...items()], done: [], attributes: { "pandemonium:stage-version": 3, ...attributes } });
  if (raft) core.Sailing.giveBoat(f.player, "raft", "the_pandemonium");
  if (task) Ports.setSlots(f.player, [{ id: TASK, taken: 0, delivered: 0 }, null, null, null, null]);
  f.view = { hidden: false, moved: false };
  f.opened = [];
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
/** Something else takes the chatbox, as a random event or another plugin's box does. */
function replaceTalk(f) {
  f.player.getPacketSender().sendInterfaceRemoval();
  const box = new core.StatementDialogue(0, OTHER);
  f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(box));
  assert.equal(f.player.getDialogueManager().getCurrent(), box);
  return box;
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
  const manager = f.player.getDialogueManager();
  assert.equal(manager.isActive() ? manager.getCurrent() : undefined, other, `${what}: a talk`);
  if (other) assert.equal(h.shown(f)?.text, OTHER, what);
  else assert.equal(h.shown(f), null, what);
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

module.exports = { h, LUMBRIDGE, PUB, DOCK, SARIM, LEDGER, TASK, CRATE, FOV, MINIMAP, setup, at, near, varbit, own, ship, tick, send, each, actor, state, kept, AWAY, CLICKS, logout, login, replaceTalk, free,
  talkTo, npcAt, will, dockJim, aboard, steve, grog, inYard, yardJim, OLD_GROG };
