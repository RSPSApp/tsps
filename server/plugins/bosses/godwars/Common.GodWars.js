"use strict";

/**
 * Shared God Wars Dungeon state: the data file, the four factions (and Zaros's essence), essence, the general kill
 * counts and small helpers the other units use. See docs/god-wars-dungeon.md.
 */
const fs = require("fs");
const path = require("path");
const { sendBossKillCount } = require("../../interface/BossKillCount.plugin");

const data = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "godwars.json"), "utf8"));

/** Per god: the essence kept for the trip (also on the god's varbit) and the general's kills. */
const essenceAttribute = (key) => `godwars:essence-${key}`;
const killsAttribute = (key) => `godwars:kills-${key}`;
const ALTAR_ATTRIBUTE = "godwars:altar-prayed-at";
/** The god whose private chamber the player is in, so a login after a crash lands outside it. */
const CHAMBER_ATTRIBUTE = "godwars:private-chamber";
const ENTRANCE_ROPE_ATTRIBUTE = "godwars:entrance-rope";
const ropeAttribute = (varbit) => `godwars:rope-${varbit}`;

/**
 * A god's protection items from the Wiki's table: cache names, compared without case, and ids for the painted
 * heraldic and scimitar items that share their name with every other crest's.
 */
const protectionOf = (god) => ({
  names: new Set(god.protectionItems.map((name) => name.toLowerCase())),
  ids: new Set(god.protectionItemIds ?? []),
});

const factions = Object.entries(data.factions).map(([key, faction]) => ({ key, ...faction, protection: protectionOf(faction) }));
/** Every god whose essence the dungeon keeps: the four factions and Zaros (the Ancient Prison's). */
const essenceGods = [...factions, { key: "ancient", ...data.ancient, protection: protectionOf(data.ancient) }];

let api = null;
let core = null;

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

const toLocation = ([x, y, z]) => new core.Location(x, y, z ?? 0);

function inBox(box, x, y, z) {
  return x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY && (box.z === undefined || box.z === z);
}

function inDungeon(location) {
  const { dungeon } = data;
  return inBox(dungeon, location.getX(), location.getY()) && dungeon.planes.includes(location.getZ());
}

const factionByKey = (key) => essenceGods.find((faction) => faction.key === key) ?? null;
const factionForDoor = (id) => factions.find((faction) => faction.door.id === id) ?? null;
const factionForAltar = (id) => factions.find((faction) => faction.altar === id) ?? null;

/** The god an NPC id follows, the general and bodyguards included. */
function factionForNpc(id) {
  return factions.find((faction) => faction.followers.some(([lo, hi]) => id >= lo && id <= hi)) ?? null;
}

/** The faction whose (real) chamber holds this tile. */
function factionForRoom(location) {
  return factions.find((faction) => inBox(faction.room, location.getX(), location.getY(), location.getZ())) ?? null;
}

function getEssence(player, faction) {
  return Math.max(0, Math.trunc(Number(player.getAttribute(essenceAttribute(faction.key))) || 0));
}

function setEssence(player, faction, value) {
  const essence = Math.max(0, Math.min(data.essence.max, Math.trunc(value)));
  player.setAttribute(essenceAttribute(faction.key), essence);
  player.getPacketSender().sendVarbit(faction.essenceVarbit, essence);
}

function syncEssence(player) {
  for (const faction of essenceGods) player.getPacketSender().sendVarbit(faction.essenceVarbit, getEssence(player, faction));
}

/** `godwars:keep-essence` { player, keep }: a game mode may keep the kill count (Deadman, leagues). */
function keepsEssence(player) {
  const query = { player, keep: false };
  api?.emitCustomEvent("godwars:keep-essence", query);
  return query.keep === true;
}

/** Whether a Combat Achievements tier's rewards are claimed and its points still held. */
function tierClaimed(player, tier) {
  const request = { player, tier, claimed: false, currentThresholdMet: false };
  api?.emitCustomEvent("combat-achievements:tier", request);
  return request.claimed === true && request.currentThresholdMet === true;
}

/** The essence a boss door takes and a private chamber's fee, by the highest tier claimed (Wiki, Combat Achievements). */
function bossPrice(player) {
  return data.combatTiers.find(({ tier }) => tierClaimed(player, tier))
    ?? { essence: data.essence.required, instanceCost: data.instanceCost };
}

function resetEssence(player) {
  for (const faction of essenceGods) setEssence(player, faction, 0);
}

/**
 * Whether an item is one of the god's. A variant named after its base item with a suffix ("Armadyl godsword (or)",
 * "Craw's bow (u)", "Holy Scythe of Vitur (uncharged)") counts as that item, as the Wiki's item pages say, and so
 * does an alias of it (the Deadman forms are ItemAliases of their plain items).
 */
function isGodItem(faction, id, name) {
  if (faction.protection.ids.has(id)) return true;
  const matches = (text) => {
    const lower = text.toLowerCase();
    return faction.protection.names.has(lower) || faction.protection.names.has(lower.replace(/ \([^()]*\)$/, ""));
  };
  if (matches(name)) return true;
  const baseId = core?.ItemAliases?.baseOf?.(Number(id)) ?? null;
  return baseId !== null && matches(String(core.ItemDefinition?.forId?.(baseId)?.getName?.() ?? ""));
}

/** How many of the god's items the player wears. */
function godItemCount(player, faction) {
  let count = 0;
  for (const item of player.getEquipment().getItems()) {
    if (!item || item.getId() <= 0) continue;
    const name = core.ItemDefinition.forId(item.getId())?.getName?.() ?? "";
    if (isGodItem(faction, item.getId(), name)) count++;
  }
  return count;
}

/**
 * Whether `npc` is a general or bodyguard whose chamber the player isn't in. They fight whoever enters it (Wiki) and nobody
 * outside: in rsprox 234/801 and 234/3282 (Grid Master world 679) a player waits a tile outside each of the four doors, and no
 * general turns to them. Ours: the door's own tile, which the room's box leaves out, counts as inside.
 */
function outsideChamber(npc, player) {
  const faction = factionForNpc(npc.getId());
  const guards = faction && (npc.getId() === faction.general || faction.bodyguards.includes(npc.getId()));
  if (!guards) return false;
  const at = player.getLocation(), [x, y, z] = faction.door.tile;
  return factionForRoom(at) !== faction && !(at.getX() === x && at.getY() === y && at.getZ() === z);
}

/**
 * `Area.npcAggression` for the gods' followers: true attacks whatever the player's level, false never does, null is
 * any other monster. One item of its god keeps a follower calm, but not a general or bodyguard (Wiki).
 */
function followerAggression(player, npc) {
  const faction = factionForNpc(npc.getId());
  if (!faction) return null;
  if (npc.getId() === faction.general || faction.bodyguards.includes(npc.getId())) return !outsideChamber(npc, player);
  return godItemCount(player, faction) === 0;
}

/** The general's kill count: varp, attribute and the captured message. */
function addGeneralKill(player, faction, npcName) {
  const kills = (Number(player.getAttribute(killsAttribute(faction.key))) || 0) + 1;
  player.setAttribute(killsAttribute(faction.key), kills);
  player.getPacketSender().sendConfig(faction.killsVarp, kills);
  sendBossKillCount(player, `Your ${npcName} kill count is: <col=ff0000>${kills}</col>.`);
}

function syncKills(player) {
  for (const faction of factions) {
    const kills = Number(player.getAttribute(killsAttribute(faction.key))) || 0;
    if (kills > 0) player.getPacketSender().sendConfig(faction.killsVarp, kills);
  }
}

function later(ticks, action) {
  core.TaskManager.submit(new (class extends core.Task {
    constructor() {
      super(ticks, false);
    }

    execute() {
      this.stop();
      action();
    }
  })());
}

/** A sound everyone near the source hears. */
function areaSound(source, id, delay = 0) {
  core.Sounds.sendSound(source, new core.Sound(id, 1, delay, 0));
}

function graphic(id, { delay = 0, height = 0 } = {}) {
  const gfx = new core.Graphic(id);
  gfx.delay = delay;
  gfx.height = height;
  return gfx;
}

// ------------------------------------------------------------------ the altars

/**
 * The five altars (the four generals' and the Ancient Prison's), as recorded at each of them (rsprox.net
 * locals 1000343, 1000349, 1000361, 1000367, 1000381 and 1000402, rev 227): the recharge and in-combat lines are
 * spam, the cooldown line a game message. The one cooldown is varbit godwars_altar_delay, which BuffTimers sends
 * from ALTAR_ATTRIBUTE, so praying at any altar starts it for all of them.
 */
const ALTAR_TEXTS = Object.freeze({
  recharged: "You recharge your Prayer.",
  inCombat: "You cannot pray at the altar while in combat.",
  teleported: "You are teleported to a place of relative safety.",
});
const ALTAR_COOLDOWN_MS = data.altarCooldownMs;
const BUSY_VARBIT = 12393;
const MINIMAP_STATE_VARBIT = 6719;
const MINIMAP_HIDDEN = 2;
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const FADE_OVERLAY = 174;
const FADE_MESSAGE_UID = (FADE_OVERLAY << 16) | 4;
const FADE_SCRIPT = 948;
/** fade_overlay straight to black, no fade (as recorded). */
const FADE_BLACK_ARGS = [0, 0, 0, 0, 0];
/**
 * An altar's Teleport, ticks after the cast (the same at every recorded altar, e.g. local 1000343 t26715, 1000367
 * t1482, 1000402 t26530): human_castteleport with teleport_casting and sound 200 (range 5) on the cast, busy a tick
 * later, the screen black (minimap off, health overlay hidden) at 3, the landing with the animation reset at 5, and
 * at 6 the God Wars overlay back with the message. Live lands through a holding tile at 4; only where it ends up shows.
 */
const ALTAR_TELEPORT_STEPS = Object.freeze({ busy: 1, black: 3, land: 5, done: 6 });

/** Players between an altar Teleport's cast and its end. */
const altarTeleporting = new WeakSet();

function sendSpam(player, text) {
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, text);
}

/** Minutes the altars still ignore the player for (0 when they can pray). */
function altarMinutesLeft(player) {
  const since = Date.now() - (Number(player.getAttribute(ALTAR_ATTRIBUTE)) || 0);
  return Math.max(0, Math.ceil((ALTAR_COOLDOWN_MS - since) / 60000));
}

/**
 * Pray at an altar: refused in combat or while the cooldown runs; otherwise the Prayer points to `prayer`, the
 * drain counter cleared and the cooldown started. Returns whether the recharge happened.
 */
function prayAtAltar(player, prayer) {
  const { CombatFactory, Skill, Sound, Sounds, Animation } = core;
  if (CombatFactory.inCombat(player)) {
    sendSpam(player, ALTAR_TEXTS.inCombat);
    return false;
  }
  const minutes = altarMinutesLeft(player);
  if (minutes > 0) {
    player.sendMessage(`The gods blessed you recently. They will ignore your prayers for another ${minutes === 1 ? "minute" : `${minutes} minutes`}.`);
    return false;
  }
  const skills = player.getSkillManager();
  player.performAnimation(new Animation(data.altarPrayAnim));
  Sounds.sendSound(player, Sound.PRAYER_RECHARGE);
  skills.setCurrentLevels(Skill.PRAYER, prayer);
  skills.updateSkill(Skill.PRAYER);
  player.setPrayerPointDrain(0);
  player.setAttribute(ALTAR_ATTRIBUTE, Date.now());
  sendSpam(player, ALTAR_TEXTS.recharged);
  return true;
}

/**
 * An altar's Teleport (in combat too, Wiki) on the recorded ticks. `land` moves the player (default: to
 * `destination`); it is skipped if they died or logged out first, and the screen comes back either way.
 */
function altarTeleport(player, destination, land = () => player.moveTo(destination)) {
  // A second click mid-cast changes nothing: one teleport at a time.
  if (altarTeleporting.has(player)) return;
  altarTeleporting.add(player);
  const { Animation, Sound, Sounds } = core;
  const sender = player.getPacketSender();
  const movement = player.getMovementQueue();
  let failed = false;
  const going = () => !failed && player.isRegistered() && player.getHitpoints() > 0;
  let landed = false;
  later(ALTAR_TELEPORT_STEPS.busy, () => going() && sender.sendVarbit(BUSY_VARBIT, 1));
  later(ALTAR_TELEPORT_STEPS.black, () => {
    if (!going()) return;
    sender.sendVarbit(MINIMAP_STATE_VARBIT, MINIMAP_HIDDEN);
    sender.sendString("", FADE_MESSAGE_UID);
    sender.sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args: FADE_BLACK_ARGS }] });
    api.emitCustomEvent("boss-hud:hide", { player, fade: false, afterTicks: 0 });
  });
  later(ALTAR_TELEPORT_STEPS.land, () => {
    if (!going()) return;
    land();
    landed = true;
    player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
  });
  later(ALTAR_TELEPORT_STEPS.done, () => {
    altarTeleporting.delete(player);
    player.setTeleporting(false);
    // A player who died mid-cast stays locked by the death; the respawn unblocks them.
    if (player.getHitpoints() > 0) movement.setBlockMovement(false);
    if (!player.isRegistered()) return;
    try {
      sender.sendVarbit(MINIMAP_STATE_VARBIT, 0);
    } finally {
      sender.sendVarbit(BUSY_VARBIT, 0);
    }
    if (!landed) {
      sender.closeSubInterface(OVERLAY_ATMOSPHERE_UID);
      return;
    }
    // The God Wars overlay takes the fade's place.
    sender.sendSubInterface(OVERLAY_ATMOSPHERE_UID, data.overlay.group, 1);
    syncEssence(player);
    player.sendMessage(ALTAR_TEXTS.teleported);
  });
  // After the steps that let go of them. A start that fails ends the teleport: only the last step still runs.
  try {
    movement.reset().setBlockMovement(true);
    // Busy for the cast, as TeleportHandler: Player.busy() then turns away object, NPC and item clicks (a Pray).
    player.setTeleporting(true);
    player.getCombat().reset();
    player.performAnimation(new Animation(714));
    player.performGraphic(graphic(111, { height: 92 }));
    Sounds.playAreaSoundAt(player, Sound.TELEPORT, 5);
  } catch (error) {
    failed = true;
    throw error;
  }
}

/**
 * The boss door opening for a moment, as captured: the open door and its swung leaf replace the
 * closed door, and two ticks later the closed door is back.
 */
function swingDoor(faction) {
  const { GameObject, MapObjects, ObjectManager } = core;
  const [openId, openShape, face] = faction.door.open;
  const [wallId, wallShape, wallFace] = faction.door.openWall;
  const at = toLocation(faction.door.tile);
  const closed = MapObjects.get(faction.door.id, at, null);
  if (!closed) return;
  const open = new GameObject(openId, at, openShape, face, null);
  const wall = new GameObject(wallId, at, wallShape, wallFace, null);
  ObjectManager.deregister(closed, false);
  ObjectManager.register(open, true);
  ObjectManager.register(wall, true);
  later(2, () => {
    ObjectManager.deregister(wall, true);
    ObjectManager.deregister(open, false);
    ObjectManager.register(new GameObject(faction.door.id, at, 10, face, null), true);
  });
}

module.exports = {
  data,
  factions,
  essenceGods,
  ALTAR_ATTRIBUTE,
  CHAMBER_ATTRIBUTE,
  ENTRANCE_ROPE_ATTRIBUTE,
  essenceAttribute,
  killsAttribute,
  ropeAttribute,
  init,
  get api() {
    return api;
  },
  get core() {
    return core;
  },
  toLocation,
  inBox,
  inDungeon,
  factionByKey,
  factionForDoor,
  factionForAltar,
  factionForNpc,
  factionForRoom,
  getEssence,
  setEssence,
  syncEssence,
  resetEssence,
  keepsEssence,
  tierClaimed,
  bossPrice,
  isGodItem,
  godItemCount,
  outsideChamber,
  followerAggression,
  addGeneralKill,
  syncKills,
  later,
  ALTAR_TEXTS,
  ALTAR_TELEPORT_STEPS,
  sendSpam,
  altarMinutesLeft,
  prayAtAltar,
  altarTeleport,
  areaSound,
  graphic,
  swingDoor,
};
