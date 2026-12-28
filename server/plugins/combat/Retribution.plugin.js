"use strict";

/**
 * Retribution (https://oldschool.runescape.wiki/w/Retribution; docs/retribution.md): when a
 * player with the prayer active dies (Ruinous Powers' Wrath does the same over a 5x5 area), it hurts the enemies around them for up to a quarter of
 * their base Prayer level, rounded down. It doesn't go off when the killing blow was reflected
 * damage (Vengeance, a recoil ring, another Retribution) or came from a failed pickpocket.
 *
 * rsprox capture 1754: the tick after the player's Hitpoints reach 0 they play
 * retribution_spotanim (437, delay 30), area sound 159 (radius 5) plays on their tile, and one
 * retfirebreath_travel (438) projectile flies from their tile to each of the eight tiles
 * around it (cycle 36 to 48, no slope, height 23 both ends). So the fire reaches the adjacent
 * tiles only, not a wider radius, and whoever stands there when it lands is hit.
 */
const PRAYER_LEVEL_DIVISOR = 4;
const GRAPHIC = 437; // retribution_spotanim
const GRAPHIC_DELAY = 30;
const PROJECTILE = { ID: 438, START: 36, END: 48, ANGLE: 0, PROGRESS: 0, HEIGHT: 23 / 4 }; // retfirebreath_travel
const SOUND = { ID: 159, RADIUS: 5 };
/** The widest NPC that can be found by its south-west tile and still cover a tile next to the wearer. */
const MOST_NPC_SIZE = 9;
const ring = (radius) => {
  const tiles = [];
  for (let dx = -radius; dx <= radius; dx++) for (let dy = -radius; dy <= radius; dy++) if (Math.max(Math.abs(dx), Math.abs(dy)) === radius) tiles.push([dx, dy]);
  return tiles;
};

let core;
let api;

/** Tiles around the dying player the fire reaches: Retribution 1 (3x3), Ruinous Powers' Wrath 2 (5x5), else 0. */
function radiusOf(player) {
  if (core.PrayerHandler.isActivated(player, core.PrayerHandler.WRATH)) return 2;
  return core.PrayerHandler.isActivated(player, core.PrayerHandler.RETRIBUTION) ? 1 : 0;
}

function maxHit(player) {
  return Math.floor(player.getSkillManager().getMaxLevel(core.Skill.PRAYER) / PRAYER_LEVEL_DIVISOR);
}

/** Content may say the death doesn't set Retribution off: `retribution:trigger` with `allow = false`. */
function setsOff(player) {
  if (radiusOf(player) === 0) return false;
  const blow = player.getCombat().getHitQueue().getLastAppliedHit();
  if (blow?.isReflected()) return false;
  const check = { player, hit: blow, allow: true };
  api.emitCustomEvent("retribution:trigger", check);
  return check.allow !== false;
}

/**
 * Packet sender members that only read. PacketSender names its reads get*, has* and is*, apart
 * from the world map's two lookups; its other methods write to the client. Symbols and Object's
 * own members (toString, valueOf) read too, so the sender can still be printed.
 */
const READ_NAME = /^(?:get|has|is)[A-Z]|^worldMap(?:Grave|Location)$/;
const readsOnly = (key) => typeof key !== "string" || key in Object.prototype || READ_NAME.test(key);

/**
 * The area policy as the dying player would meet it, without telling them. Areas answer a refused
 * attack with a message to the attacker (the Wilderness level range, quest rules); the fire is not
 * an attack the player chose, so for the check only reads reach their real packet sender. Every
 * other call is dropped: messages, and writes named otherwise, such as closing an interface or
 * updating the special attack orb. Reads must still be real: PK Skull Prevention reads its varbit
 * there, and a stand-in that answered every read with itself made the setting look on for every
 * player, so the fire skipped anyone the dying player would be skulled for attacking. With the
 * setting off, attacks that hit several targets do hit players who have not attacked yet (Wiki:
 * Skull (status) 15409474).
 */
function allowedQuietly(dying, target) {
  const hadOwn = Object.prototype.hasOwnProperty.call(dying, "getPacketSender");
  const own = dying.getPacketSender;
  const sender = own.call(dying) ?? {};
  const mute = new Proxy(sender, {
    get(real, key) {
      const value = Reflect.get(real, key);
      // A send* the sender lacks is dropped too, so a player without a sender still gets a quiet check.
      if (!readsOnly(key) && (typeof value === "function" || key.startsWith("send"))) return () => mute;
      return typeof value === "function" ? value.bind(real) : value;
    },
  });
  dying.getPacketSender = () => mute;
  try {
    return core.CombatFactory.canAttackByPolicy(dying, target) === core.CanAttackResponse.CAN_ATTACK;
  } finally {
    if (hadOwn) dying.getPacketSender = own;
    else delete dying.getPacketSender;
  }
}

/** Whether Retribution may hurt `target`: a living enemy in an area that lets the dying player attack it. */
function isEnemy(dying, target) {
  if (!target || target === dying || !target.isRegistered() || target.getHitpoints() <= 0 || target.isUntargetable()) return false;
  if (target.isNpc()) return target.getAsNpc().getCurrentDefinition().isAttackable() && allowedQuietly(dying, target);
  return !target.getAsPlayer().getDueling().inDuel() && allowedQuietly(dying, target);
}

/** Tiles from `centre` to the nearest tile a mobile covers (a big NPC's location is its south-west tile). */
function reach(centre, mobile) {
  const at = mobile.getLocation();
  const size = Math.max(1, mobile.getSize());
  const dx = Math.max(0, at.getX() - centre.getX(), centre.getX() - (at.getX() + size - 1));
  const dy = Math.max(0, at.getY() - centre.getY(), centre.getY() - (at.getY() + size - 1));
  return Math.max(dx, dy);
}

/** Everything standing on, or covering, a tile around `centre` within `radius` (not the centre itself). */
function occupants(centre, area, radius = 1) {
  const near = (mobile) => reach(centre, mobile) >= 1 && reach(centre, mobile) <= radius;
  const found = core.World.getNpcsNear(centre, radius + MOST_NPC_SIZE, area).filter(near);
  for (const other of core.World.getPlayers()) {
    if (other.getPrivateArea() === area && other.getLocation().getZ() === centre.getZ() && near(other)) found.push(other);
  }
  return found;
}

function fire(player, centre, area, radius) {
  player.performGraphic(core.Graphic.delayed(GRAPHIC, GRAPHIC_DELAY));
  core.Sounds.playAreaSound({ soundId: SOUND.ID, x: centre.getX(), y: centre.getY(), level: centre.getZ(), radius: SOUND.RADIUS, source: player });
  for (let r = 1; r <= radius; r++) for (const [dx, dy] of ring(r)) {
    new core.Projectile(centre, centre.transform(dx, dy), null, PROJECTILE.ID, PROJECTILE.START, PROJECTILE.END,
      PROJECTILE.HEIGHT, PROJECTILE.HEIGHT, area).withAngle(PROJECTILE.ANGLE).withProgress(PROJECTILE.PROGRESS).sendProjectile();
  }
}

function land(player, centre, area, most, radius = 1) {
  for (const target of occupants(centre, area, radius)) {
    if (!isEnemy(player, target)) continue;
    target.getCombat().getHitQueue().addPendingDamage([
      new core.HitDamage(core.Misc.randomInclusive(0, most), core.HitMask.RED).markReflected().setSource(player),
    ]);
  }
}

function retribute({ player }) {
  if (!setsOff(player)) return;
  const centre = player.getLocation().clone();
  const area = player.getPrivateArea();
  const most = maxHit(player);
  const radius = radiusOf(player);
  fire(player, centre, area, radius);
  core.TaskManager.submit(new core.CountdownTask({}, core.Projectile.ticksToLand(PROJECTILE.END), () => land(player, centre, area, most, radius)));
}

module.exports = {
  name: "Retribution",
  description: "The Retribution prayer: when its user dies, nearby enemies take damage up to a quarter of their Prayer level, with its graphic and sound.",
  _test: { maxHit, setsOff, isEnemy, occupants, land, reach },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    pluginApi.onCustomEvent("player:death-held", retribute);
  },
};
