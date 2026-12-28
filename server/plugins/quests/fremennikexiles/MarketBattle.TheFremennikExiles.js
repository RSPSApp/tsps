/**
 * The market fight's battle (stage 77-85): live's Fremennik allies and basilisks fight each
 * other in the private copy of Rellekka, as
 * `D:/rsprox-database/leagues-v/rsprox-1768-rev227.txt` lines 54600-66200 (ticks 3464-3702)
 * show, and only the player's own kills count toward varbit 9466.
 *
 * - The allies (Fremennik Warriors, Thorvald, Koschei and Brundt) each hunt the nearest
 *   basilisk in reach, each tick of the battle (this unit's own hunt, only in the player's
 *   copy). Their shouts are the quest page's `basilisks-in-the-market-during-the-fight`
 *   variant ("w[i]ll say one of the phrases while in combat throughout the Market Fight"),
 *   rolled per swing: 84 of 425 recorded ally swings carried one, so one in five, ours.
 *   Brundt's overheads at ticks 3469-3478 are that variant's lines in the "Basilisks in the
 *   market" talk, so the fight's own shouts are these.
 * - The basilisks that are not "huntplayer" forms hunt the allies as they would a player
 *   (the recorded ones face and swing at the warriors about them); the huntplayer forms
 *   still come at the player, as the quest has them. Brundt is never a basilisk's mark:
 *   9278 was struck none of the 946 hits the basilisks dealt to the allies and the player.
 * - The player still earns a kill only when the engine names him the killer: ally kills
 *   that the player never touched go uncounted (five recorded ones, ticks 3525-3641, left
 *   varbit 9466 where it stood). Every basilisk's death is followed `reinforceTicks` (two)
 *   after its death animation by a reinforcement (basilisk_death 1548 at 3498, the next one
 *   in at 3500; 3507 -> 3509). The battle hears of its dead from that animation, which the
 *   engine plays for every NPC's death; its death hook names only a player's kill.
 * - The one recorded ally death (Fremennik Warrior 9276, the 8507 step 3532, gone 3534) is
 *   followed by another coming in at (2629, 3681) on the tick he goes, two after his death
 *   animation; the same is done on any fallen ally (the quest's spawnAlly places him there).
 *
 * Their stats are the cache's (warriors 80 hp, Thorvald and Brundt 100, Koschei 120), so
 * the fight plays out at the engine's own rates; the recording's Leagues damage is not used.
 */

const FIGHT_VARIANT = "basilisks-in-the-market-during-the-fight";
/** How close an ally comes to a basilisk it wants: the market spans 20 tiles (ours, where no recorded swap pair is further). */
const HUNT_RANGE = 12;
const SHOUT_CHANCE = 0.2;
/** From a fallen ally's death animation to his replacement (3532 -> 3534). */
const ALLY_REPLACE_TICKS = 2;

/**
 * @param {object} api
 * @param {object} battle the battle hooks
 * @param {object} battle.Scenes the quest's scene factory
 * @param {(npc: object, text: string) => void} battle.overhead a line over an NPC's head
 * @param {() => object} battle.loadVariants the quest page's variants
 * @param {number} battle.reinforceTicks ticks from a basilisk's death to its replacement
 */
module.exports = function createMarketBattle(api, { Scenes, overhead, loadVariants, reinforceTicks }) {
  const { CanAttackResponse, CombatFactory } = api.core;
  /** Player -> the fight's battle state (held by the quest, marked here). */
  const battles = new Map();

  /** A combatant joins the fight; `spawned` remembers the tile a fallen ally is replaced on. */
  function enlist(player, battle, npc, isFoe, tile) {
    if (!npc) return;
    if (isFoe) battle.foes.add(npc);
    else battle.allies.add(npc);
    if (tile) battle.spawned.set(npc, { x: tile[0], y: tile[1] });
  }

  /** The nearer of `candidates` within reach, or null. */
  function nearestOf(npc, candidates) {
    let best = null;
    let bestDistance = Infinity;
    for (const candidate of candidates) {
      if (!candidate || candidate === npc || !candidate.isRegistered?.() || candidate.getHitpoints?.() <= 0) continue;
      const distance = npc.getLocation().getDistance(candidate.getLocation());
      if (distance > HUNT_RANGE || distance >= bestDistance) continue;
      best = candidate;
      bestDistance = distance;
    }
    return best;
  }

  const fighting = (npc) => Boolean(npc?.isRegistered?.() && npc.getHitpoints?.() > 0);
  const mayAttack = (attacker, target) =>
    CombatFactory.canAttack(attacker, CombatFactory.getMethod(attacker), target) === CanAttackResponse.CAN_ATTACK;

  /** One tick of the battle: an idle combatant hunts the other side. */
  function hunt(player, battle) {
    if (battles.get(player) !== battle || battle.ended) return;
    // Only what has left the world goes here: a dying combatant stays until its death animation tells `died`.
    battle.foes = new Set([...battle.foes].filter((npc) => npc.isRegistered()));
    battle.allies = new Set([...battle.allies].filter((npc) => npc.isRegistered()));
    const huntAs = (npc, targets) => {
      if (!fighting(npc) || npc.getCombat().getTarget() != null) return;
      const prey = nearestOf(npc, targets);
      if (prey && mayAttack(npc, prey)) npc.getCombat().attack(prey);
    };
    for (const ally of battle.allies) huntAs(ally, battle.foes);
    huntAs(battle.brundt, battle.foes);
    for (const foe of battle.foes) {
      if (battle.hunters.has(foe.getId())) continue; // a huntplayer form is the player's, always
      huntAs(foe, battle.allies);
    }
  }

  /** A swing by one of the fight's allies, and its shout chance (one in five, as recorded). */
  function swung({ attacker }) {
    if (!attacker?.isNpc?.()) return;
    const battle = battles.get(attacker.getOwner?.());
    if (!battle || battle.ended) return;
    if (attacker !== battle.brundt && !battle.allies.has(attacker)) return;
    if (!fighting(attacker) || Math.random() >= SHOUT_CHANCE) return;
    const options = loadVariants()?.[FIGHT_VARIANT]?.find((step) => step?.type === "random")?.options ?? [];
    const line = options[Math.floor(Math.random() * options.length)]?.steps?.[0]?.text;
    if (typeof line === "string" && line) overhead(attacker, line);
  }

  /** The scene's combat rule: a basilisk never makes Brundt its mark, and the player never an ally's. */
  function canFight(player, battle, attacker, target) {
    if (!battle || battle.ended) return null;
    if (battle.foes.has(attacker) && target === battle.brundt) return false;
    if (attacker?.isPlayer?.() && battle.allies.has(target)) return false;
    return null;
  }

  /** A basilisk died: out of the battle; a replacement comes `reinforceTicks` on, as recorded. */
  function foeDied(battle, npc) {
    battle.foes.delete(npc);
    battle.spawned.delete(npc);
    if (!battle.finished()) Scenes.later(battle.scene, reinforceTicks, () => !battle.ended && battle.reinforce?.());
  }

  /** An ally fell: a new one comes in where the recording's did, as he goes. */
  function allyDied(battle, npc) {
    const spawned = battle.spawned.get(npc);
    battle.allies.delete(npc);
    battle.spawned.delete(npc);
    if (!spawned || battle.finished()) return;
    Scenes.later(battle.scene, ALLY_REPLACE_TICKS, () => {
      if (battle.ended || battle.finished()) return;
      const next = battle.spawnAlly(npc, [spawned.x, spawned.y]);
      if (next) enlist(null, battle, next, false, [spawned.x, spawned.y]);
    });
  }

  /** An NPC's death animation (every death, whoever killed it): true when it was one of this battle's. */
  function died(player, npc) {
    const battle = battles.get(player);
    if (!battle || battle.ended) return false;
    if (battle.foes.has(npc)) foeDied(battle, npc);
    else if (battle.allies.has(npc)) allyDied(battle, npc);
    else return false;
    return true;
  }

  /** The fight is up: the battle's hunt starts. */
  function opened(player, battle) {
    battles.set(player, battle);
    const tick = () => {
      if (battles.get(player) !== battle || battle.ended) return;
      hunt(player, battle);
      Scenes.later(battle.scene, 1, tick);
    };
    Scenes.later(battle.scene, 1, tick);
  }

  /** The copy is going: the battle stops with it. */
  function ended(player) {
    const battle = battles.get(player);
    if (battle) battle.ended = true;
    battles.delete(player);
  }

  return { opened, ended, enlist, died, canFight, swung, _test: { HUNT_RANGE, SHOUT_CHANCE, nearestOf } };
};
