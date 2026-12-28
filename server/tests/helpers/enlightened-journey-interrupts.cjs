// Breaking off a balloon flight, a scene or a talk of Enlightened Journey: what enlightened-journey-flight-interrupts,
// enlightened-journey-scene-interrupts and enlightened-journey-stale-lines share. Real players, packets, maps and every plugin.
const assert = require("node:assert/strict");
const h = require("../quest-capture-harness.cjs");
const Controls = require("../../plugins/world/balloontransport/Controls.BalloonTransport");

const LUMBRIDGE = [3222, 3218], FADE = 174, INVENTORY = 149, INVENTORY_TAB = (161 << 16) | 79, RUN_VARP = 173;
const VARBITS = { cutscene: 542, minimap: 6719, sidepanel: 12154, tli: 12139 };

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const mounted = (f, group) => f.player.getPacketSender().subInterfaceTargets.has(group);
const lastVarbit = (f, id) => f.calls.findLast(({ name, args }) => name === "sendVarbit" && args[0] === id)?.args[1];
const musicHeld = (f) => f.player.getAttribute(h.core.PlayerSession.MUSIC_HOLD_ATTRIBUTE) === true;
const lumbridge = () => new h.core.Location(...LUMBRIDGE, 0);

/** One actor's test scope: `each` runs `play` with it and takes the actor out of the world after, so a sweep over the ticks stays quick. */
async function each(play) {
  const hooks = [];
  try { return await play({ after: (hook) => hooks.push(hook) }); } finally {
    for (const hook of hooks.reverse()) hook();
    h.core.World.getNpcs().releaseHeldSlots(); // as the world does at the end of a cycle
  }
}

const INTERRUPTIONS = {
  death: (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  teleport: (f) => h.core.TeleportHandler.teleport(f.player, lumbridge(), h.core.TeleportType.NORMAL, false),
  tablet: (f) => h.core.TeleportHandler.teleport(f.player, lumbridge(), h.core.TeleportType.TELE_TAB, false),
  move: (f) => f.player.moveTo(lumbridge()),
};

const near = (f, [x, y]) => Math.abs(at(f)[0] - x) < 12 && Math.abs(at(f)[1] - y) < 12;

/** What only a scene or a flight sends: its jingle, song, sounds, camera, projectiles, fades and animations. */
const SCENE_SOUNDS = new Set([3239, 3241, 3242, 3243, 3245, 3246, 3249, 3251, 2708]), SCENE_ANIMATIONS = new Set([5142, 2113]);
const SCENE_PACKETS = {
  sendJingle: ([id]) => id === 116,
  sendSong: ([id]) => id === 206,
  sendSoundEffect: ([id]) => SCENE_SOUNDS.has(id),
  sendSound: ([id]) => SCENE_SOUNDS.has(id),
  sendCameraMoveTo: () => true,
  sendCameraLookAt: () => true,
  sendProjectile: () => true,
  mountSubInterface: ([, group]) => group === FADE,
  sendInterface: () => true,
};

/** Records every scene packet from now on. */
function scenePackets(f) {
  const sent = [], sender = f.player.getPacketSender();
  for (const [name, ofScene] of Object.entries(SCENE_PACKETS)) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => {
      if (ofScene(args)) sent.push([f.tick, name, args[name === "mountSubInterface" ? 1 : 0]]);
      return send(...args);
    };
  }
  return () => [...sent, ...f.animations.filter(({ id }) => SCENE_ANIMATIONS.has(id)).slice(f.animated)];
}

/**
 * Interrupts, and plays on: in Lumbridge for good, and from that moment on nothing of the flight or scene comes or is left.
 * `line`: a talk's line already on screen, which may stay.
 */
function left(f, interrupt, what, line = null) {
  f.animated = f.animations.filter(({ id }) => SCENE_ANIMATIONS.has(id)).length;
  const sent = scenePackets(f);
  interrupt(f);
  let away = null;
  for (let i = 0; i < 25; i++) {
    h.tick(f);
    if (near(f, LUMBRIDGE)) away ??= f.tick;
    if (away === null) continue;
    assert.ok(near(f, LUMBRIDGE), `${what}: pulled back to ${at(f)}`);
    if (f.tick > away) clean(f, `${what}, ${f.tick - away} after`, line);
  }
  assert.ok(away, `${what}: still at ${at(f)}`);
  assert.deepEqual(sent(), [], `${what}: packets of the scene`);
}

/** The player leaves the game, as the world's own logout does it: their area first, then every plugin, then out of the world. */
function logout(f) {
  const area = f.player.getArea();
  if (area) h.PM.callArea(area, "leave", f.player, true);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
}

/** Nothing holds the player, and no talk is open. */
function clean(f, what, line = null) {
  const { player } = f;
  assert.equal(player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
  assert.equal(player.isUntargetable(), false, `${what}: untargetable`);
  assert.equal(musicHeld(f), false, `${what}: the music is held`);
  assert.equal(mounted(f, FADE), false, `${what}: the fade overlay is up`);
  assert.equal(player.getPacketSender().subInterfaceTargets.get(INVENTORY)?.targetUid ?? INVENTORY_TAB, INVENTORY_TAB, `${what}: no inventory tab`);
  for (const [name, id] of Object.entries(VARBITS)) assert.equal(lastVarbit(f, id) ?? 0, 0, `${what}: ${name}`);
  assert.equal(Controls.inFlight(player), false, `${what}: still in flight`);
  if (h.shown(f)) assert.deepEqual(h.shown(f), line, `${what}: a line is up`);
}

const widget = (groupId, childId, extra = {}) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, ...extra });
const component = (name) => h.core.CacheDefinitions.getComponentId(name);
const THICK_SKIN = [541, 9], HEAD_SLOT = [387, 15], SPELLBOOK = 218, EMOTES = 216;
/** The spellbook's child with this spell. */
function spellChild(name) {
  for (let child = 0; child < 400; child++) {
    if (h.core.CacheDefinitions.getSpellName((SPELLBOOK << 16) | child, -1)?.toLowerCase() === name) return child;
  }
  return assert.fail(`no spell ${name}`);
}

/** What the clicks need to work: a worn cap, a teleport tablet, and Varrock Teleport's level and runes. */
function equip(f) {
  const { Item, ItemIdentifiers: I, Equipment, Skill } = h.core, inventory = f.player.getInventory();
  f.player.getEquipment().setItem(Equipment.HEAD_SLOT, new Item(I.BOMBER_CAP, 1));
  f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 50, false).setCurrentLevel(Skill.MAGIC, 50, false);
  for (const [id, amount] of [[I.VARROCK_TELEPORT, 1], [I.LAW_RUNE, 10], [I.AIR_RUNE, 30], [I.FIRE_RUNE, 10]]) inventory.add(new Item(id, amount), false);
}

/** Everything a player can click while held, as packets. */
function clicks(f) {
  const [x, y] = at(f), orb = component("orbs:prayerbutton"), itemId = h.core.ItemIdentifiers.VARROCK_TELEPORT;
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  return {
    "a walk": { type: "move", worldX: x + 1, worldY: y, modifierFlags: 0 },
    "Escape": { type: "interface_close" },
    "the run orb": { type: "varp_transmit", varpId: RUN_VARP, value: f.player.isRunningReturn() ? 0 : 1 },
    "a prayer": widget(...THICK_SKIN),
    "the quick prayers": widget(orb >>> 16, orb & 0xffff),
    "a worn item": widget(...HEAD_SLOT),
    "an emote": widget(EMOTES, 2, { slot: 0 }),
    "a teleport spell": widget(SPELLBOOK, spellChild("varrock teleport")),
    "a teleport tablet": { type: "inventory_action", itemId, slot, widgetId: 3214, option: "Break" },
  };
}

/** What those clicks would change. */
const state = (f) => ({
  at: at(f), line: h.shown(f)?.text ?? null, running: f.player.isRunningReturn(), teleporting: f.player.isTeleportingReturn(),
  prayers: [...f.player.getPrayerActive()], worn: f.player.getEquipment().getItems().map((item) => item?.getId()),
  carried: f.player.getInventory().getItems().map((item) => item?.getId()), emotes: f.animations.length,
  blocked: f.player.getMovementQueue().isMovementBlocked(),
});

/** Sends a packet and has it answered now, not on the next tick's turn. */
async function send(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}

/** Sends each of them; none may change a thing. */
async function clicksDoNothing(f, what) {
  const before = state(f);
  for (const [name, packet] of Object.entries(clicks(f))) {
    await send(f, packet);
    assert.deepEqual(state(f), before, `${name}, ${what}`);
  }
}

module.exports = { h, Controls, LUMBRIDGE, FADE, RUN_VARP, INTERRUPTIONS, at, near, mounted, lastVarbit, musicHeld, each, left, logout, clean, equip, state, send, clicks, clicksDoNothing, widget, component };
