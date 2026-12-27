// A Soul's Bane's scenes and talks, played with real players, packets, maps and every plugin: what the souls-bane-* tests share.
const assert = require("node:assert/strict");
const h = require("../quest-capture-harness.cjs");
require("./clean-hook-log.cjs");
// The ticks run far enough for a star to land: the noticeboard stays in memory and writes no save.
require("../../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
const { MapObjects } = require("../../dist/game/entity/impl/object/MapObjects");
const { CreationMenu } = require("../../dist/game/model/menu/CreationMenu");
const { ForceMovementTask } = require("../../dist/game/task/impl/ForceMovementTask");

const LUMBRIDGE = [3222, 3218], RIFT = [3309, 3452], EDGE = { id: 13968, x: 3310, y: 3452 };
const ROPE = "souls-bane:rope-attached", OWED = "souls-bane:cutscene-owed";
const FADE = 174, FACES = 168, RAGE_BAR = 315, INVENTORY = 149, INVENTORY_TAB = (161 << 16) | 79, SPELLBOOK = 218, EMOTES = 216, PRAYERS = 541, THICK_SKIN = 9, RUN_VARP = 173;
const VARBITS = { cutscene: 542, minimap: 6719, gravestones: 12139, fov: 4606 };
const RACK = { SWORD: 7806, BATTLEAXE: 7807, MACE: 7808, SPEAR: 7809 };
const LOC = { RACK: 13993, TUNNEL: 13882, HOLE: 13891, LIT_HOLE: 13898, FIRST_DOOR: 13907, LAST_DOOR: 13912, BRIDGE_EXIT: 13933, WAY_UP: 13878 };

/** Loads the world and the maps of the rift. */
async function setup() {
  h.key = "a_souls_bane";
  await h.setup([[3310, 3455], LUMBRIDGE, [3020, 5230], [3060, 5230], [3060, 5200], [3085, 5200], [2980, 5210]], { definitions: true });
}

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const near = (f, [x, y]) => Math.abs(at(f)[0] - x) < 12 && Math.abs(at(f)[1] - y) < 12;
const inside = (f) => f.player.getPrivateArea() != null;
/** The tile of the real map the player's copy shows. */
const source = (f) => {
  const area = f.player.getPrivateArea();
  const tile = area?.toSource ? area.toSource(f.player.getLocation()) : f.player.getLocation();
  return [tile.getX(), tile.getY()];
};
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const mounted = (f, group) => f.player.getPacketSender().subInterfaceTargets.has(group);
const lastCall = (f, test) => f.calls.findLast(test);

const PACKETS = /^send(Camera(MoveTo|LookAt|Reset)|Jingle|Song|AreaSound|Projectile|ObjectAnimation|ChatboxInterface|InterfaceAnimation|InterfacePosition|NpcHeadOnInterface)$|^mountSubInterface$|^closeSubInterface$/;

/** A player beside the rift at `stage`, their rope on it from stage 2 on. */
function visitor(t, stage, { owed = false, items = [], rope = stage > 1 } = {}) {
  const f = h.actor(t, { stage, at: [...RIFT, 0], done: [], items, attributes: { [ROPE]: rope ? 1 : 0, [OWED]: owed, "account:onboarded": true } });
  const sender = f.player.getPacketSender();
  for (let proto = Object.getPrototypeOf(sender); proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (!PACKETS.test(name) || Object.hasOwn(sender, name)) continue;
      const original = sender[name].bind(sender);
      sender[name] = (...args) => { f.calls.push({ tick: f.tick, name, args }); return original(...args); };
    }
  }
  trace(f);
  f.overhead = [];
  const forceChat = f.player.forceChat.bind(f.player);
  f.player.forceChat = (text) => { f.overhead.push({ tick: f.tick, text }); return forceChat(text); };
  f.beasts = [];
  h.PM.spawnNpc = Object.assign(function spawnNpc(...args) {
    const npc = spawn.apply(this, args);
    if (npc?.isOwnerOnly?.()) {
      f.beasts.push(npc);
      traceNpc(f, npc);
    }
    return npc;
  }, {});
  t.after(() => { h.PM.spawnNpc = spawn; });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() }); // the surface follows the stage
  h.ticks(f, 2);
  return f;
}
const spawn = h.PM.spawnNpc;

const TEXTS = new Map([[(229 << 16) | 3, ""], [(231 << 16) | 6, ""], [(217 << 16) | 6, "you: "]]);
const rates = ({ rate, rate2 }) => `${rate},${rate2}`;

/** Notes what a scene sends as [tick, words], on the real map's tiles: cameras, fades, boxes, heads, jingles, songs, sounds, looks and animations. */
function trace(f) {
  f.trace = [];
  f.continued = [];
  const { player } = f, sender = player.getPacketSender();
  const note = (words) => f.trace.push([f.tick, words]);
  f.note = note;
  const tile = (x, y) => {
    const area = player.getPrivateArea();
    const real = new h.core.Location(x, y, 0), there = area?.toSource?.(real) ?? real;
    return `${there.getX()},${there.getY()}`;
  };
  f.tileOf = (location) => tile(location.getX(), location.getY());
  const NOTES = {
    sendCameraMoveTo: (x, y, height, speed) => `camera at ${tile(x, y)},${height} ${rates(speed)}`,
    sendCameraLookAt: (x, y, height, speed) => `camera on ${tile(x, y)},${height} ${rates(speed)}`,
    sendJingle: (id, length = 0) => `jingle ${id} ${length}ms`,
    sendSoundEffect: (id) => `sound ${id}`,
    sendInterfaceAnimation: (uid, id) => `head ${id}`,
    mountSubInterface: (uid, group, type, { postScripts } = {}) => group === FADE && (postScripts[0].args[1] ? "dark" : "light"),
    sendString: (text, uid) => {
      if (uid === ((229 << 16) | 4)) return text ? "may go on" : null;
      return TEXTS.has(uid) ? `"${TEXTS.get(uid)}${String(text).replace(/<br>/g, " ")}"` : null;
    },
    sendObjectAnimation: (object, animation) => `loc ${object.getId()} plays ${animation.getId()}`,
  };
  for (const [name, words] of Object.entries(NOTES)) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => {
      const said = words(...args);
      if (said) note(said);
      return original(...args);
    };
  }
  traceMobile(f, player, "you");
}

function traceMobile(f, mobile, name) {
  const NOTES = {
    performAnimation: (animation) => `${name} play ${animation.getId()}`,
    forceChat: (text) => `${name} shout "${text}"`,
    setPositionToFace: (location) => location && `${name} face ${f.tileOf(location)}`,
  };
  for (const [method, words] of Object.entries(NOTES)) {
    const original = mobile[method].bind(mobile);
    mobile[method] = (...args) => {
      const said = words(...args);
      if (said) f.note(said);
      return original(...args);
    };
  }
}

function traceNpc(f, npc) {
  f.note(`${npc.getId()} at ${f.tileOf(npc.getLocation())}`);
  traceMobile(f, npc, String(npc.getId()));
}

/**
 * What was sent from tick `from` on, in parts: the first counts its ticks from there, each next one from a continue.
 * [{ 0: [...], 3: [...] }, ...]
 */
function sent(f, from) {
  const starts = [from, ...f.continued.filter((tick) => tick > from)];
  return starts.map((start, part) => {
    const byTick = {};
    for (const [tick, words] of f.trace) {
      if (tick < start || tick >= (starts[part + 1] ?? Infinity) || byTick[tick - start]?.includes(words)) continue;
      (byTick[tick - start] ??= []).push(words);
    }
    return byTick;
  });
}

/** A tick of the world, in which the scene's own creatures walk too. */
function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    h.tick(f);
    for (const npc of f.beasts) if (npc.getPrivateArea() === f.player.getPrivateArea() && npc.isRegistered()) npc.getMovementQueue().process();
  }
}

/** The scene's NPCs with one of these ids still standing. */
const standing = (f, ...ids) => f.beasts.filter((npc) => ids.includes(npc.getCurrentDefinition().getId()) && npc.__questSceneOwner === f.player
  && npc.isRegistered() && f.player.getPrivateArea() != null && npc.getPrivateArea() === f.player.getPrivateArea() && npc.getHitpoints() > 0);

/** The packet, answered now rather than on the next tick's turn. */
async function send(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}

async function climbDown(f, ticks = 8) {
  await f.connection.dispatch([{ type: "object_option", id: EDGE.id, x: EDGE.x, y: EDGE.y, clickType: 1 }]);
  tick(f, ticks);
}

/** Where the rooms' scenery stands on the real map (the recordings' clicks). */
const PLACES = {
  13993: [3012, 5243], 13882: [3038, 5228], 13891: [3065, 5245], 13892: [3068, 5227], 13893: [3063, 5219], 13894: [3052, 5219], 13895: [3046, 5229],
  13896: [3046, 5239], 13898: [3046, 5235], 13907: [3055, 5205], 13912: [3051, 5200], 13933: [3020, 5188],
};

/** Clicks a room's scenery wherever the copy has put it. */
async function click(f, id) {
  const place = PLACES[id];
  if (place) {
    const tile = f.player.getPrivateArea().sourceTile(...place, 0);
    await f.connection.dispatch([{ type: "object_option", id, x: tile.getX(), y: tile.getY(), clickType: 1 }]);
    return;
  }
  const [px, py] = at(f);
  for (let x = px - 45; x <= px + 45; x++) {
    for (let y = py - 45; y <= py + 45; y++) {
      if (!MapObjects.getPrivateArea(f.player, id, new h.core.Location(x, y, 0))) continue;
      await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
      return;
    }
  }
  assert.fail(`no ${id} near ${source(f)}`);
}

const continues = (f) => {
  const group = f.player.getPacketSender().getChatboxGroupId();
  return group >= 0 && !f.player.getPacketSender().isChatboxPauseOff((group << 16) | (group === 229 ? 4 : 5));
};

/** One tick of a player who continues each line two ticks after it came. */
async function watchTick(f) {
  const line = h.shown(f);
  if (line && line.who !== "menu" && continues(f)) {
    if (f.lineUp?.text !== line.text) f.lineUp = { text: line.text, since: f.tick };
    if (f.tick - f.lineUp.since >= 2) {
      f.lineUp = null;
      f.continued.push(f.tick + 1);
      const group = f.player.getPacketSender().getChatboxGroupId();
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : 5), childIndex: -1 }]);
    }
  }
  tick(f);
}

/** Watches until `done`. */
async function watch(f, done, limit = 250) {
  for (let i = 0; i < limit; i++) {
    if (done()) return;
    await watchTick(f);
  }
  assert.fail(`not reached: stage ${h.stage(f)} at ${source(f)}, ${h.shown(f)?.text}`);
}

/** Nothing holds the player and nothing of a scene is on their screen. */
function assertFree(f, what) {
  const { player } = f, sender = player.getPacketSender();
  assert.equal(player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
  assert.equal(player.isUntargetable(), false, `${what}: untargetable`);
  assert.equal(player.isWalkOnly?.() ?? false, false, `${what}: walk only`);
  assert.equal(mounted(f, FADE), false, `${what}: the fade is up`);
  assert.equal(mounted(f, FACES), false, `${what}: the reaper's faces are up`);
  const [x, y] = source(f), angry = inside(f) && x >= 3008 && x < 3040 && y >= 5216 && y < 5248;
  if (!angry) assert.equal(mounted(f, RAGE_BAR), false, `${what}: the rage bar is up`);
  for (const [name, id] of Object.entries(VARBITS)) assert.equal(varbit(f, id) ?? 0, 0, `${what}: ${name}`);
  assert.equal(sender.subInterfaceTargets.get(INVENTORY)?.targetUid ?? INVENTORY_TAB, INVENTORY_TAB, `${what}: no inventory tab`);
  const camera = lastCall(f, ({ name }) => /^sendCamera(MoveTo|LookAt|Reset)$/.test(name));
  if (camera) assert.equal(camera.name, "sendCameraReset", `${what}: the camera is held`);
}

const widget = (group, child, extra = {}) => ({ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, ...extra });

function spellChild(name) {
  for (let child = 0; child < 400; child++) {
    if (h.core.CacheDefinitions.getSpellName((SPELLBOOK << 16) | child, -1)?.toLowerCase() === name) return child;
  }
  return assert.fail(`no spell ${name}`);
}

/** Gives what the spell, the tablet and the equip click need. */
function equipped(f) {
  const { Item, ItemIdentifiers: I, Skill } = h.core;
  f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 50, false).setCurrentLevel(Skill.MAGIC, 50, false);
  for (const [id, amount] of [[I.LUMBRIDGE_TELEPORT, 1], [I.LAW_RUNE, 10], [I.AIR_RUNE, 30], [I.EARTH_RUNE, 10], [I.BRONZE_FULL_HELM, 1]]) {
    f.player.getInventory().add(new Item(id, amount), false);
  }
}

const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);

/** A forced move of `ticks` ticks: until it lands the player's tile and teleport serial are the old ones. */
function forcedMove(f, [x, y], ticks = 4) {
  const { ForceMovement, Location, TaskManager } = h.core, [px, py] = at(f);
  TaskManager.submit(new ForceMovementTask(f.player, ticks, new ForceMovement(f.player.getLocation().clone(), new Location(x - px, y - py, 0), 0, 30, 0, -1)));
}

/** Exits that end in Lumbridge. The death is the real one, and the spell and the tablet are the client's clicks. */
const AWAY = {
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a teleport spell": (f) => send(f, widget(SPELLBOOK, spellChild("lumbridge teleport"))),
  "a teleport tablet": (f) => {
    const itemId = h.core.ItemIdentifiers.LUMBRIDGE_TELEPORT;
    return send(f, { type: "inventory_action", itemId, slot: slotOf(f, itemId), widgetId: 3214, option: "Break" });
  },
  "a move": (f) => { f.player.moveTo(new h.core.Location(...LUMBRIDGE, 0)); },
  "a forced move": (f) => forcedMove(f, LUMBRIDGE),
};

/** Clicks that leave the player where they are, or a tile on. */
const CLICKS = {
  "a one-tile walk": (f) => send(f, { type: "move", worldX: at(f)[0], worldY: at(f)[1] - 1, modifierFlags: 0 }),
  Escape: (f) => send(f, { type: "interface_close" }),
  "the run orb": (f) => send(f, { type: "varp_transmit", varpId: RUN_VARP, value: f.player.isRunningReturn() ? 0 : 1 }),
  "a prayer": (f) => send(f, widget(PRAYERS, THICK_SKIN)),
  "a helm put on": (f) => {
    const itemId = h.core.ItemIdentifiers.BRONZE_FULL_HELM;
    return send(f, { type: "inventory_action", itemId, slot: slotOf(f, itemId), widgetId: 3214, option: "Wear" });
  },
  "an emote": (f) => send(f, widget(EMOTES, 2, { slot: 0 })),
  "a spell of the side tab": (f) => send(f, widget(SPELLBOOK, spellChild("wind strike"))),
};

const OTHER_TEXT = "An unrelated line.";
/** Boxes that have nothing to do with the quest: a talk of one line, a box sent on its own (229), a menu (219), an item box (193), lines (231, 217). */
const OTHER_BOXES = {
  "a statement": (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, OTHER_TEXT))),
  "a lone message box": (f) => h.core.StatementDialogue.send(f.player, OTHER_TEXT),
  "a menu": (f) => h.PM.createApi("SoulsBaneOtherBox").sendMultiChatboxPrompt(f.player, OTHER_TEXT, "Yes.", () => {}, "No.", () => {}),
  "an item box": (f) => h.core.ItemStatementDialogue.send(f.player, h.core.ItemIdentifiers.CHISEL, OTHER_TEXT),
  "a lone line of someone else's": (f) => new h.core.NpcDialogue(0, 3080, OTHER_TEXT, "Man", 588).send(f.player),
  "a lone line of the player's": (f) => new h.core.PlayerDialogue(0, OTHER_TEXT, 588).send(f.player),
};
/** The client's continue on one of them; the menu's is its first option. */
const OTHER_CONTINUES = {
  "a statement": { widgetId: (229 << 16) | 4, childIndex: -1 }, "a lone message box": { widgetId: (229 << 16) | 4, childIndex: -1 },
  "a menu": { widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 }, "an item box": { widgetId: 193 << 16, childIndex: -1 },
  "a lone line of someone else's": { widgetId: (231 << 16) | 5, childIndex: -1 }, "a lone line of the player's": { widgetId: (217 << 16) | 5, childIndex: -1 },
};
/** What opens over a chat without closing it, by the calls the game itself makes: [open, whether it is still there]. */
const WINDOWS = {
  "the bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === 12 && mounted(f, 12)],
  "a main interface": [(f) => f.player.getPacketSender().sendInterface(311), (f) => f.player.getInterfaceId() === 311 && mounted(f, 311)],
  "a modal on its own": [(f) => f.player.getPacketSender().mountSubInterface((161 << 16) | 16, 300, 0), (f) => mounted(f, 300)],
  "a make menu": [(f) => f.player.getPacketSender().sendCreationMenu(new CreationMenu("What would you like to make?", [h.core.ItemIdentifiers.CHISEL], { execute() {} })),
    (f) => f.player.getCreationMenu() != null && mounted(f, 270)],
  "an amount prompt": [(f) => {
    f.player.setEnteredAmountAction({ execute() {} });
    f.player.getPacketSender().sendEnterAmountPrompt("How many?");
  }, (f) => f.player.getPacketSender().hasInputPrompt()],
};
/** What is on screen in the chatbox: the box and whose it is. */
const box = (f) => [f.player.getPacketSender().getChatboxGroupId(), f.player.getPacketSender().getChatboxOwner()];

/** The player leaves the game as the world's own logout does it: their area first, then every plugin. */
function logout(f) {
  const area = f.player.getArea();
  if (area) h.PM.callArea(area, "leave", f.player, true);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.setRegistered(false);
}

/** The client gone, as the world takes a player out: after a tick's tasks, once no death holds them. The tile they were on just before. */
function queuedLogout(f) {
  const { World, TaskManager } = h.core;
  for (let i = 0; i < 40; i++) {
    World.processCycle++;
    TaskManager.process();
    if (!f.player.readyToLeaveWorld()) continue;
    const from = at(f);
    f.player.onLogout();
    f.player.setRegistered(false);
    return from;
  }
  return assert.fail("still in the world");
}

/**
 * One melee swing at `target`, as the engine queues it ("combat:hit-queued"). Every plugin on that event reads the hit through
 * the real PendingHit's methods (the Arclight asks isAccurate, getCombatType and getCombatMethod first), so the stand-in has them all.
 */
function queueSwing(f, target, damage = 9) {
  const splat = { getDamage: () => damage, setDamage: (value) => { damage = value; } };
  h.PM.emitCustomEvent("combat:hit-queued", { player: f.player, target, hit: {
    getHits: () => [splat], updateTotalDamage() {}, getTotalDamage: () => damage,
    isAccurate: () => true, getCombatType: () => h.core.CombatType.MELEE, getCombatMethod: () => null,
  } });
}

/** One actor's test scope: the actor leaves the world after `play`, so a sweep over every tick stays quick. */
async function each(play) {
  const hooks = [];
  try { return await play({ after: (hook) => hooks.push(hook) }); } finally {
    for (const hook of hooks.reverse()) hook();
    h.core.World.getNpcs().releaseHeldSlots();
  }
}

module.exports = {
  h, setup, LUMBRIDGE, RIFT, OWED, ROPE, LOC, RACK, INVENTORY, FADE, OTHER_TEXT, AWAY, CLICKS, OTHER_BOXES, OTHER_CONTINUES, WINDOWS, forcedMove, at, near, inside, source, varbit, mounted, visitor, standing, send,
  climbDown, click, queueSwing, sent, tick, watchTick, watch, assertFree, equipped, slotOf, box, logout, queuedLogout, each, widget,
};
