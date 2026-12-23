/**
 * Waking, sleeping and dying around the fight itself (combat lives in Combat.Vorkath.js,
 * specials in Specials.Vorkath.js).
 *
 * Vorkath sleeps as 8059 until poked. As rsprox captures show it: the player pokes (827,
 * sound 2581); a tick later she turns into the no-op 8058 and rises (7950, sounds 1522 and
 * 1518), turns awake (8061) 7 ticks into the rise and attacks 6 ticks after that. No message.
 * A player who attacks her on the tick after she turns awake, her first turn, is answered on that
 * tick (live, three kills; see Shared.FIRST_SPECIAL_HEAD_START).
 * Kills respawn her asleep (her NPC is removed 6 ticks after the death animation, as
 * captured). Attacks on the sleeper are denied with a poke-first message (ours).
 *
 * Her loot lands just outside her body, never under it: in rsprox captures (543 kills) always
 * on one of the 8 tiles one step out from her corners and the middles of her sides, mostly
 * the one nearest the player (either of two equally near ones).
 */
const Area = require("./Area.Vorkath");
const Shared = require("./Shared.Vorkath");
const CombatAchievements = require("./CombatAchievements.Vorkath");
const Specials = require("./Specials.Vorkath");
const Hud = require("./Hud.Vorkath");

const POKE_ANIMATION = 827;
const WAKE_ANIMATION = 7950;
const POKE_SOUND = 2581;
const WAKE_SOUNDS = Object.freeze([[1522, 25], [1518, 115]]);
const POKE_FIRST_MESSAGE = "You need to poke Vorkath awake first.";
/** The loot tiles, relative to her south-west tile (her body is 0-6 on both axes). */
const LOOT_OFFSETS = Object.freeze([[-1, -1], [3, -1], [7, -1], [-1, 3], [7, 3], [-1, 7], [3, 7], [7, 7]]);

let api = null;
let core = null;

function later(ticks, action) {
  core.TaskManager.submit(new (class extends core.Task {
    constructor() {
      super(Math.max(1, ticks), null, false);
    }
    execute() {
      this.stop();
      action();
    }
  })());
}

function alive(entity) {
  return !!entity?.isRegistered?.() && (entity.getHitpoints?.() ?? 1) > 0;
}

/** A league that locks bosses (Shattered Relics) may refuse the fight before it starts. */
function bossLocked(player, npc) {
  const query = { player, name: npc.getDefinition?.()?.getName?.(), notify: true, locked: false };
  api.emitCustomEvent("league:boss-locked", query);
  return query.locked === true;
}

function pokeVorkath({ player, npc }) {
  if (!npc || npc.getId() !== Shared.SLEEPING_ID || !alive(npc)) return false;
  if (!alive(player)) return false;
  if (player.getPrivateArea?.() !== npc.getPrivateArea?.()) return false;
  if (bossLocked(player, npc)) return true;
  player.performAnimation(new core.Animation(POKE_ANIMATION));
  player.getPacketSender().sendSoundEffect(POKE_SOUND, 1, 15);
  // The no-op form at once, so a second poke can't start a second wake.
  npc.setNpcTransformationId(Shared.WAKING_ID);
  later(1, () => {
    if (!alive(npc) || npc.getId() !== Shared.WAKING_ID) return;
    npc.performAnimation(new core.Animation(WAKE_ANIMATION));
    for (const [sound, delay] of WAKE_SOUNDS) player.getPacketSender().sendSoundEffect(sound, 1, delay);
    const cycle = core.World.getProcessCycle();
    const awakeId = Shared.awakeIdForPlayer(player);
    npc.setAttribute(Shared.ATTR_AWAKE_ID, awakeId);
    npc.setAttribute(Shared.ATTR_ATTACKS, Shared.FIRST_SPECIAL_HEAD_START);
    npc.setAttribute(Shared.ATTR_NEXT_SPECIAL, Math.random() < 0.5 ? Shared.SPECIAL_ACID : Shared.SPECIAL_SPAWN);
    npc.setAttribute(Shared.ATTR_PHASE, Shared.PHASE_ACTIVE);
    npc.setAttribute(Shared.ATTR_WAKE_UNTIL, cycle + Shared.WAKE_TICKS);
    npc.setAttribute(Shared.ATTR_FIRST_ATTACK_AT, cycle + Shared.FIRST_ATTACK_TICKS);
    CombatAchievements.woke(player);
    later(Shared.WAKE_TICKS, () => {
      if (!alive(npc) || npc.getId() !== Shared.WAKING_ID) return;
      npc.setNpcTransformationId(awakeId);
      npc.setMaxHitpoints?.(Shared.maxHitpointsForId(awakeId));
      npc.setHitpoints?.(Shared.maxHitpointsForId(awakeId));
      npc.setHealthBar?.(Shared.HEALTH_BAR);
      npc.setAttribute(Shared.ATTR_FIRST_TURN_AT, cycle + Shared.FIRST_TURN_TICKS);
      if (alive(player)) Hud.show(npc, player);
    });
    later(Shared.FIRST_ATTACK_TICKS, () => {
      if (!alive(npc) || !Shared.isAwakeNpc(npc) || !alive(player)) return;
      npc.getCombat?.().attack?.(player);
    });
  });
  return true;
}

/**
 * A player's attack on her first turn (the tick after she turns awake): she answers on that tick
 * and the answer is the first of the 6 standard attacks before her first special. Runs once the
 * player's own swing is done, so her attack animation is the one left showing.
 */
function answerOnFirstTurn({ attacker, target }) {
  if (!attacker?.isPlayer?.() || !target?.isNpc?.() || !Shared.isAwakeNpc(target) || !alive(target)) return;
  const turn = target.getAttribute?.(Shared.ATTR_FIRST_TURN_AT);
  if (turn == null || core.World.getProcessCycle() !== turn) return;
  target.setAttribute(Shared.ATTR_FIRST_TURN_AT, null);
  target.setAttribute(Shared.ATTR_ATTACKS, 0);
  target.setAttribute(Shared.ATTR_FIRST_ATTACK_AT, turn);
  const combat = target.getCombat?.();
  if (!combat) return;
  combat.attack?.(attacker);
  // An instant attack skips the attack timer, so her next one is set here: a cycle on.
  if (combat.performNewAttack?.(true)) combat.setAttackDelay?.(Shared.ATTACK_SPEED_TICKS);
}

function denySleepingAttack(event) {
  const target = event.target;
  if (!target?.isNpc?.() || target.getId() !== Shared.SLEEPING_ID) return;
  event.allow = false;
  event.message = POKE_FIRST_MESSAGE;
}

function denyWakeAttack(event) {
  const target = event.target;
  if (!target?.isNpc?.() || !Shared.isAwakeNpc(target)) return;
  const until = target.getAttribute?.(Shared.ATTR_WAKE_UNTIL) ?? 0;
  if (core.World.getProcessCycle() < until) {
    event.allow = false;
  }
}

/**
 * Her Slayer credit comes as her death animation starts (live, three kills on a Blue Dragons task: the task's count
 * and her Slayer XP on that tick, 6 ticks before her kill count line), not with her death event. The killer is
 * read on the killing tick, before the death task clears the damage record; "slayer:credit-kill" credits them
 * then and keeps the death event from crediting again. A Slayer key still comes with her loot (`lootLater`).
 */
function vorkathFalling({ npc }) {
  if (!npc || !Shared.isAwakeNpc(npc)) return;
  const killer = npc.getCombat?.().getKiller?.(false) ?? null;
  if (!killer) return;
  later(1, () => {
    const credit = () => api.emitCustomEvent("slayer:credit-kill", { player: killer, npc, lootLater: true });
    const wait = core.NPCDeathTask.ticksUntilAnimation(npc);
    if (wait > 0) later(wait, credit);
    else credit();
  });
}

function vorkathDied({ npc, killer }) {
  if (!npc || !Shared.isAwakeNpc(npc)) return;
  if (killer) CombatAchievements.killed(killer);
  Specials.endFight(npc);
  Hud.killed(npc);
}

/** The nearest walkable loot tile to the player; equally near ones are picked at random. */
function lootTile(base, player, isWalkable, random = Math.random) {
  const at = player?.getLocation?.();
  const candidates = LOOT_OFFSETS
    .map(([dx, dy]) => [base.x + dx, base.y + dy])
    .filter(([x, y]) => isWalkable(x, y));
  if (candidates.length === 0) return null;
  if (!at) return candidates[Math.floor(random() * candidates.length)];
  const distance = ([x, y]) => (x - at.getX()) ** 2 + (y - at.getY()) ** 2;
  const best = Math.min(...candidates.map(distance));
  const nearest = candidates.filter((tile) => distance(tile) === best);
  return nearest[Math.floor(random() * nearest.length)];
}

/** On a tile beside her; outside the rocks for a player who has left alive, as her crater is gone by then (ours). */
function placeLoot(where) {
  if (!Shared.isAwakeId(where.npcId) && !Shared.isAwakeNpc(where.npc)) return;
  if (where.npc?.__vorkathCrater?.isDestroyed()) {
    where.location = new core.Location(...Area.OUTSIDE_TILE);
    where.area = null;
    return;
  }
  const base = where.npc?.getLocation?.();
  if (!base) return;
  const z = base.getZ();
  const tile = lootTile(
    { x: base.getX(), y: base.getY() },
    where.player,
    (x, y) => (core.RegionManager.getClipping(x, y, z, null) & core.RegionManager.BLOCKED_MASK) === 0,
  );
  if (tile) where.location = new core.Location(tile[0], tile[1], z);
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  pluginApi.onNpcInteraction("Vorkath", { Poke: pokeVorkath });
  pluginApi.onCanAttack(denySleepingAttack);
  pluginApi.onCanAttack(denyWakeAttack);
  pluginApi.onCustomEvent("combat:attack-finished", answerOnFirstTurn);
  pluginApi.onNpcBeforeDeath(vorkathFalling);
  pluginApi.onNpcDeath(vorkathDied);
  pluginApi.onCustomEvent("npc-drops:location", placeLoot);
}

module.exports = { attach, pokeVorkath, answerOnFirstTurn, vorkathFalling, denySleepingAttack, denyWakeAttack, vorkathDied, lootTile, placeLoot };
