// What Tower of Life's interruption tests share (tower-of-life-interruptions.test.cjs, tower-of-life-timers.test.cjs): an
// actor whose client's state is followed, the ways a player is taken away mid-way and what they must be left with.
const assert = require("node:assert/strict");
const h = require("../quest-capture-harness.cjs");
const { TeleportHandler } = require("../../dist/game/model/teleportation/TeleportHandler");
const { TeleportType } = require("../../dist/game/model/teleportation/TeleportType");

const YARD = [2649, 3230, 0], LUMBRIDGE = [3222, 3218, 0];
const SAVED = { "quest.tower_of_life.stage-scale": 1 };
const CUTSCENE_VARBIT = 542, MINIMAP_VARBIT = 6719, SCARE_VARBIT = 3359;
const FADE_UID = (161 << 16) | 1, FADE_GROUP = 174, HUD_UID = (161 << 16) | 8, MIND_OVERLAY = 508;
const INVENTORY_TAB_UID = (161 << 16) | 79, INVENTORY_GROUP = 149, EMOTES = 216, RUN_VARP = 173;
/** Longer than any of the quest's timers, a death (seven ticks) or a cast. */
const SETTLE = 20;

async function setup() {
  h.key = "tower_of_life";
  // These run for more ticks than a star's first landing takes: none of it goes to the world's save.
  require("../../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  await h.setup([[2649, 3225], [3038, 4376], [3222, 3218]], { definitions: true });
}

/** An actor, and what their client is left with: `view` { faded, camera, overlay, varbits, tabs }. */
function actor(t, stage, { at = YARD, items = [], attributes = {}, done = [] } = {}) {
  const f = h.actor(t, { at, stage, items, done, attributes: { ...SAVED, ...attributes } });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.CONSTRUCTION, 50);
  const view = f.view = { faded: false, camera: false, overlay: false, tabs: true, varbits: {} };
  const sender = f.player.getPacketSender();
  const wrap = (name, note) => {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { note(...args); return original(...args); };
  };
  wrap("mountSubInterface", (uid, group, _type, { postScripts = [] } = {}) => {
    if (group === FADE_GROUP) view.faded = postScripts[0].args[1] === 255;
  });
  wrap("closeSubInterface", (uid) => {
    if (uid === FADE_UID) view.faded = false;
    if (uid === HUD_UID) view.overlay = false;
    if (uid === INVENTORY_TAB_UID) view.tabs = false;
  });
  wrap("sendSubInterface", (uid, group) => { if (group === MIND_OVERLAY) view.overlay = true; });
  wrap("sendTabInterface", (_tab, group) => { if (group === INVENTORY_GROUP) view.tabs = true; });
  wrap("sendCameraMoveTo", () => { view.camera = true; });
  wrap("sendCameraReset", () => { view.camera = false; });
  wrap("sendVarbit", (id, value) => { view.varbits[id] = value; });
  return f;
}

const tileOf = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const far = () => new h.core.Location(...LUMBRIDGE);
const WAYS_OUT = {
  death: (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  teleport: (f) => TeleportHandler.teleport(f.player, far(), TeleportType.NORMAL, false),
  tablet: (f) => TeleportHandler.teleport(f.player, far(), TeleportType.TELE_TAB, false),
  move: (f) => f.player.moveTo(far()),
  logout: (f) => { f.player.onLogout(); h.core.World.getPlayers().remove(f.player); },
};
/** Takes a finished actor and its NPCs out, so that a test's many tries don't crowd the world. */
function done(f) {
  if (f.player.isRegistered()) WAYS_OUT.logout(f);
  const npcs = h.core.World.getNpcs();
  for (const npc of [...f.npcs.splice(0), ...h.core.World.getRemoveNPCQueue().splice(0)]) npcs.remove(npc);
  npcs.releaseHeldSlots(); // the world's cycle does this at its end; the harness has none
}
const CLICKS = {
  step: (f) => ({ type: "move", worldX: tileOf(f)[0] + 1, worldY: tileOf(f)[1], modifierFlags: 0, run: false }),
  escape: () => ({ type: "interface_close" }),
  "run orb": () => ({ type: "varp_transmit", varpId: RUN_VARP, value: 1 }),
  emote: () => ({ type: "emote", index: 0, loop: false }),
  "side tab": () => ({ type: "widget_action", widgetId: (EMOTES << 16) | 2, groupId: EMOTES, childId: 2, buttonNum: 1, opId: 1, slot: 0 }),
};

/** Nothing holds the player, and nothing of the scene is left on the client; `over`: its last line may still be up. */
async function assertFree(f, label, { over = false } = {}) {
  assert.deepEqual(tileOf(f), LUMBRIDGE, `${label}: where they went`);
  const { faded, camera, overlay, tabs, varbits } = f.view;
  assert.deepEqual({ faded, camera, overlay, tabs }, { faded: false, camera: false, overlay: false, tabs: true }, label);
  for (const id of [CUTSCENE_VARBIT, MINIMAP_VARBIT, SCARE_VARBIT]) assert.equal(varbits[id] ?? 0, 0, `${label}: varbit ${id}`);
  if (!over) assert.equal(h.shown(f), null, `${label}: no line left up`);
  assert.equal(f.player.getInterfaceId(), -1, `${label}: no interface left up`);
  assert.equal(f.player.isUntargetable(), false, `${label}: targetable`);
  await h.dispatch(f, CLICKS.step(f));
  h.ticks(f, 2);
  assert.deepEqual(tileOf(f), [LUMBRIDGE[0] + 1, LUMBRIDGE[1], 0], `${label}: can walk`);
}

module.exports = { h, setup, actor, tileOf, WAYS_OUT, CLICKS, done, assertFree, YARD, SETTLE };
