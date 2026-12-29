"use strict";

/**
 * Pelting another player with a wielded snowball.
 *
 * Wiki Snowball: the snowball must be equipped; outside PvP a left-click on a player throws it,
 * and in a PvP area the throw is the right-click option "Pelt". The hit chance uses visible
 * Ranged: Mod Ash, 16 December 2022, "59% at level 1, 118% at level 99, interpolate linearly",
 * capped at 100%. A hit and a throw deal no damage.
 *
 * rsprox 229/2392, world 301 Trade-Free, ticks 526-577: each throw plays sequence 5063 and
 * spotanim 860, area sound 2708 range 5 on the thrower, and projectile 861 (start 62, angle 15,
 * progress 11, start height 15, end 40+10 per tile). A hit locks the projectile (end height 11)
 * and, delayed to the landing, plays the target's own block and spotanim 862 on the target with
 * area sound 3292 range 3. A miss does not lock, ends at height 0, and plays tile spotanim 858
 * and area sound 3295 range 3 on a tile beside the target (rsprox.com 6366d6da84db489b8ef6bed2074c1e25
 * ticks 1938, 1948, 1958 and 1968: target on (3169, 3491), misses on (3170, 3492), (3168, 3491),
 * (3168, 3490) and (3170, 3491); the same beside-the-target landing in b3eefa68d8784f479bce7777e1decbe7
 * tick 4199 and babfd30feea449b28afc486f74586d88 tick 16910). Flight time follows the distance to
 * that landing tile. Throws in 2392 land 5 ticks apart. The recording is an observer view and has
 * no click packets: the thrower is seen running on ticks 546, 552 and 557, and nothing in the clip
 * shows a cancel. Chris: one Pelt keeps throwing every 5 ticks while the player does nothing else,
 * and any action, including a walk, stops that loop. A new Pelt can start a new loop. The farthest
 * recorded throw is 10 tiles. Wiki "damaged-in-combat" does not match these sounds; the recording
 * wins for the throw itself.
 *
 * A hit plays the target's block (rsprox.com 895a5b0defb74ee892310b77cafecab6 tick 4997,
 * human_shield_defence 1156; 906d6a4b1d644dd2bb7e1dbba6ad3cf2 tick 794, human_unarmedblock 424).
 * A hit on someone seated on a POH chair or a workbench stool (not the Sit down emote): Chris,
 * live — no flinch, impact spotanim and hit sound still play; they stay seated. Recording 2392 has
 * no seated target. Wiki: a hit interrupts emotes; POH Sit-on is furniture, not that emote. The
 * stool ends its seat on any other animation (Workbench.Construction.js).
 *
 * Ours, not in that observer recording: option slot 5 (this client keeps Attack, Trade and Follow
 * on 1-3; Clans puts Recruit there, and WhackWeapons takes it for a fun weapon), one snowball
 * consumed from the weapon slot, a miss aimed at one of the eight tiles around the target, and
 * walking into the 10-tile reach. Slot 5 is left alone until a snowball is wielded; Recruit comes
 * back when it goes, unless a Whack weapon is taking the slot.
 */
const PELT_SLOT = 5;
const PELT = "Pelt";
const RECRUIT = "Recruit";
const RANGE = 10;
const THROW_TICKS = 5;
const SNOWBALL = "gublinch_snowball";
const THROW_SEQ = "gub_xmas_human_snowball_throw";
const THROW_SPOT = "gub_xmas_2006_snowball_throw_spotanim";
const PROJECTILE = "gub_xmas_2006_snowball_throw_proj_anim";
const IMPACT_SPOT = "gub_xmas_2006_snowball_impact_anim";
const MISS_SPOT = "gublinch_miss_spotanim";
const THROW_SOUND = 2708;
const HIT_SOUND = 3292;
const MISS_SOUND = 3295;
/** The eight tiles around the target. A miss picks one of them. */
const MISS_OFFSETS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];

const shown = new WeakMap();
const readyAt = new WeakMap();
const peltingTarget = new WeakMap();
/** Packets the client sends on its own, or that only turn the camera. They are not a player action. */
const NOT_A_PLAYER_ACTION = new Set([
  "hello", "ping", "login", "login_forget", "handshake", "logout", "raw",
  "varp_transmit", "plugin_message", "local_trigger",
  "character_select", "character_create", "character_delete",
  "chat_filter", "face",
]);
/** POH Sit-on and the workbench stool; Construction registers the real check at attach time. */
let sittingCheck = () => false;
let api = null;
let core = null;
let ids = null;
let whackWeapons = null;

function resolve() {
  if (ids) return ids;
  const cache = core.CacheDefinitions;
  const need = (value, name) => {
    if (value == null) throw new Error(`HolidayToys: ${name} is missing from the active cache`);
    return value;
  };
  ids = {
    snowball: need(cache.getObjId(SNOWBALL), SNOWBALL),
    throwSeq: need(cache.getSeqId(THROW_SEQ), THROW_SEQ),
    throwSpot: need(cache.getSpotanimId(THROW_SPOT), THROW_SPOT),
    projectile: need(cache.getSpotanimId(PROJECTILE), PROJECTILE),
    impact: need(cache.getSpotanimId(IMPACT_SPOT), IMPACT_SPOT),
    miss: need(cache.getSpotanimId(MISS_SPOT), MISS_SPOT),
  };
  return ids;
}

function wielding(player) {
  const weapon = player.getEquipment()?.get(core.Equipment.WEAPON_SLOT);
  return weapon?.getId?.() === resolve().snowball && weapon.getAmount() > 0;
}

/** The same four weapons WhackWeapons.plugin.js puts Whack on. */
function wieldsWhack(player) {
  if (!whackWeapons) {
    const { GOLDEN_TENCH, RUBBER_CHICKEN, SEVERED_LEG_2, STALE_BAGUETTE } = core.ItemIdentifiers;
    whackWeapons = new Set([GOLDEN_TENCH, RUBBER_CHICKEN, SEVERED_LEG_2, STALE_BAGUETTE]);
  }
  return whackWeapons.has(player.getEquipment()?.get(core.Equipment.WEAPON_SLOT)?.getId?.());
}

function inPvp(player) {
  return (player.getWildernessLevel?.() ?? 0) > 0 || core.Wilderness.isInLocation(player.getLocation());
}

/** Visible Ranged, as a percentage. 118 at 99 is the unclamped line; a throw cannot beat 100. */
function hitChance(player) {
  const level = Math.max(1, player.getSkillManager().getCurrentLevel(core.Skill.RANGED));
  return Math.min(100, 59 + (59 * (level - 1)) / 98);
}

function missTile(target) {
  const [dx, dy] = MISS_OFFSETS[Math.floor(Math.random() * MISS_OFFSETS.length)];
  return target.getLocation().transform(dx, dy);
}

function refresh(player) {
  if (!player?.getPacketSender) return;
  const want = wielding(player);
  if (!want && !shown.has(player)) return;
  if (want) {
    const priority = !inPvp(player);
    const state = `1:${priority ? 1 : 0}`;
    if (shown.get(player) === state) return;
    shown.set(player, state);
    player.getPacketSender().sendPlayerOption(PELT_SLOT, PELT, priority);
    return;
  }
  shown.delete(player);
  if (wieldsWhack(player)) return;
  player.getPacketSender().sendPlayerOption(PELT_SLOT, RECRUIT, false);
}

function stopPelting(player) {
  peltingTarget.delete(player);
}

function canPelt(player, target) {
  return wielding(player) && player.isRegistered() && player.getHitpoints() > 0
    && target?.isRegistered?.() && target.getHitpoints() > 0
    && player.getLocation().isWithinDistance(target.getLocation(), RANGE);
}

function continuePelting(player) {
  const target = peltingTarget.get(player);
  if (!target) return;
  if (!canPelt(player, target)) {
    stopPelting(player);
    return;
  }
  const now = core.World.getProcessCycle();
  if ((readyAt.get(player) ?? 0) > now) return;
  throwAt(player, target);
}

function route(event) {
  if (!wielding(event.player)) return;
  if (event.option !== PELT_SLOT) {
    stopPelting(event.player);
    return;
  }
  event.handled = true;
  peltingTarget.set(event.player, event.target);
  approach(event.player, event.target);
}

/** A walk click, and the walk route it starts, ends the repeat. The approach walk does not emit this. */
function onWalk({ player }) {
  stopPelting(player);
}

/** Any other player action ends the repeat. The Pelt click itself arrives first, then route starts a new loop. */
function cancelOnAction({ player }) {
  stopPelting(player);
}

function cancelOnInput({ player, packet }) {
  if (NOT_A_PLAYER_ACTION.has(packet?.type)) return;
  stopPelting(player);
}

function approach(player, target) {
  if (!player.isRegistered() || player.getHitpoints() <= 0 || player.busy()) return;
  if (!target?.isRegistered?.() || target.getHitpoints() <= 0) return;
  if (player.getLocation().isWithinDistance(target.getLocation(), RANGE)) return throwAt(player, target);
  player.getMovementQueue().walkToEntity(target, () => {
    if (!player.busy()) approach(player, target);
  }, RANGE, true);
}

function throwAt(player, target) {
  if (!wielding(player)) {
    stopPelting(player);
    return refresh(player);
  }
  const now = core.World.getProcessCycle();
  if ((readyAt.get(player) ?? 0) > now) return;
  if (!player.getLocation().isWithinDistance(target.getLocation(), RANGE)) {
    stopPelting(player);
    return;
  }
  readyAt.set(player, now + THROW_TICKS);
  peltingTarget.set(player, target);
  const id = resolve();
  const from = player.getLocation();
  const hit = Math.random() * 100 < hitChance(player);
  const to = hit ? target.getLocation().clone() : missTile(target);
  const distance = from.getDistance(to);
  const end = 40 + 10 * distance;
  player.setPositionToFace(target.getLocation().clone());
  player.performAnimation(new core.Animation(id.throwSeq));
  player.performGraphic(new core.Graphic(id.throwSpot));
  core.Sounds.playAreaSound({ soundId: THROW_SOUND, x: from.getX(), y: from.getY(), level: from.getZ(), radius: 5, source: player });
  player.getEquipment().deleteAtSlot(core.Equipment.WEAPON_SLOT, 1);
  refresh(player);
  if (!wielding(player)) stopPelting(player);
  const shot = new core.Projectile(from, to, hit ? target : null, id.projectile, 62, end, hit ? 15 : 16, hit ? 11 : 0, player.getPrivateArea())
    .withAngle(15).withProgress(11).withSource(player);
  shot.sendProjectile();
  if (hit) {
    const block = target.getBlockAnim?.() ?? -1;
    if (!sittingCheck(target) && block >= 0) target.performAnimation(new core.Animation(block, end));
    target.performGraphic(core.Graphic.delayed(id.impact, end));
    const at = target.getLocation();
    core.Sounds.playAreaSound({ soundId: HIT_SOUND, x: at.getX(), y: at.getY(), level: at.getZ(), radius: 3, delay: end, source: target });
  } else {
    player.getPacketSender().sendGlobalGraphic(core.Graphic.delayed(id.miss, end), to);
    core.Sounds.playAreaSound({ soundId: MISS_SOUND, x: to.getX(), y: to.getY(), level: to.getZ(), radius: 3, delay: end, source: player });
  }
}

/** A new gameframe (login, or returning from Watch) needs Pelt sent again even if the weapon is unchanged. */
function onBootstrap({ player }) {
  shown.delete(player);
  refresh(player);
}

function register(pluginApi) {
  api = pluginApi;
  core = api.core;
  api.onCustomEvent("equipment:changed", ({ player }) => {
    refresh(player);
    if (!wielding(player)) stopPelting(player);
  });
  api.onCustomEvent("player:bootstrap-complete", onBootstrap);
  api.onCustomEvent("player:option-route", route);
  api.onWalkRoute(onWalk);
  api.onCustomEvent("player:input", cancelOnInput);
  api.onCustomEvent("player:world-input", cancelOnAction);
  api.onCustomEvent("player:widget-action", cancelOnAction);
  api.onCustomEvent("player:movement-input", cancelOnAction);
  api.onCustomEvent("player:interaction-cleared", cancelOnAction);
  api.onCustomEvent("player:interaction-stop", cancelOnAction);
  api.onPlayerProcess(({ player }) => {
    refresh(player);
    continuePelting(player);
  });
  api.onPlayerLogout(({ player }) => {
    shown.delete(player);
    readyAt.delete(player);
    stopPelting(player);
  });
  api.onPlayerDeath(({ player }) => stopPelting(player));
}

function setSittingOnChairCheck(check) {
  sittingCheck = typeof check === "function" ? check : () => false;
}

module.exports = { register, setSittingOnChairCheck, _test: { hitChance, throwAt, refresh, continuePelting, stopPelting, setSittingOnChairCheck, PELT_SLOT, RANGE, THROW_TICKS } };
