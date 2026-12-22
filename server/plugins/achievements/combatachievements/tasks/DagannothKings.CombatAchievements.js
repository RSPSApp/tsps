/**
 * The Dagannoth Kings (cache task descriptions, their Wiki pages and rsprox recordings):
 *   - Rapid Succession, all three dead within 9 seconds of the first, and Toppling the Diarchy, Rex dying
 *     on the same tick as another King. The kills a player took part in are kept for the 9 seconds.
 *   - Death to the Archer, Warrior and Seer King, "whilst under attack by" the other two: both alive, after
 *     this player, and with an attack that landed on them lately. In recording 1863 (ticks 39 and 136) the
 *     other two had each attacked in the 4 ticks before the death; how old an attack may be isn't known,
 *     so UNDER_ATTACK_TICKS allows two of their turns.
 *   - A Frozen King, Rex killed "whilst he is immobilised".
 *   - From One King to Another, Prime killed by a rune thrownaxe's special attack bouncing to him off Rex.
 *     Wiki: "the special attack must be the last attack made when Prime's death animation finishes".
 *     Recording 1863 has both ways: another axe thrown at tick 285, as Prime died, gave nothing at 287; the
 *     same kill with no attack after it gave the task at 439. Poison may take what the bounce leaves: in
 *     recording 910597 the axe hurt him at tick 22802, a poison splat emptied his bar at 22803 and the task
 *     came at 22806.
 */
const KillingHit = require("../KillingHit.CombatAchievements");

const REX = "Dagannoth Rex";
const PRIME = "Dagannoth Prime";
const SUPREME = "Dagannoth Supreme";
const KINGS = [REX, PRIME, SUPREME];
const RAPID_SUCCESSION_TICKS = 15; // 9 seconds
const UNDER_ATTACK_TASK = { [REX]: "Death to the Warrior King", [PRIME]: "Death to the Seer King", [SUPREME]: "Death to the Archer King" };
/** Two attack turns: every King attacks each 4 ticks (Wiki). */
const UNDER_ATTACK_TICKS = 8;

/** player -> Map(king name -> tick it died). */
const deaths = new WeakMap();
/** player -> Map(king name -> { king, tick }): each King's latest attack to land on them. */
const attacks = new WeakMap();
/** player -> { tick, chainhit, struck, hurt, killed }: their latest attack; the King its axe struck last, the Prime it hurt off Rex, and whether that killed him. */
const latestAttack = new WeakMap();

let core;

const tick = () => core.World.getProcessCycle();
const nameOf = (npc) => npc?.getCurrentDefinition?.()?.getName?.();

function record(fight) {
  const now = tick();
  const mine = deaths.get(fight.player) ?? new Map();
  for (const [name, at] of mine) if (now - at > RAPID_SUCCESSION_TICKS) mine.delete(name);
  mine.set(fight.npcName, now);
  deaths.set(fight.player, mine);
  return mine;
}

/** A King's attack landed on a player, whether or not it hurt. */
function kingAttacked({ attacker, target }) {
  if (!attacker?.isNpc?.() || !target?.isPlayer?.()) return;
  const name = nameOf(attacker);
  if (!KINGS.includes(name)) return;
  if (!attacks.has(target)) attacks.set(target, new Map());
  attacks.get(target).set(name, { king: attacker, tick: tick() });
}

function underAttackBy(player, name) {
  const last = attacks.get(player)?.get(name);
  return last !== undefined && tick() - last.tick <= UNDER_ATTACK_TICKS
    && last.king.getHitpoints() > 0 && last.king.getCombat().getTarget() === player;
}

/** A player's attack. A chain's hits are queued in the order the axe strikes, all on the tick it is thrown. */
function playerAttacked({ player, target, hit }) {
  const now = tick();
  const chainhit = KillingHit.isSpecial(hit, "rune_thrownaxe");
  let attack = latestAttack.get(player);
  if (!chainhit || !attack?.chainhit || attack.tick !== now) {
    attack = { tick: now, chainhit, struck: null, hurt: null, killed: false };
    latestAttack.set(player, attack);
  }
  if (!chainhit) return;
  const name = target.isNpc() ? nameOf(target) : null;
  if (name === PRIME && attack.struck === REX) {
    for (const damage of hit.getHits()) damage.onApplied((taken) => {
      if (taken > 0) Object.assign(attack, { hurt: target, killed: target.getHitpoints() <= 0 });
    });
  }
  attack.struck = name;
}

/** Their latest attack bounced to this Prime off Rex, and it or poison (venom too, the same green) took his last hitpoints. */
function bouncedToDeath({ player, npc }) {
  const attack = latestAttack.get(player);
  if (attack?.hurt !== npc) return false;
  return attack.killed || npc.getCombat().getHitQueue().getLastAppliedHit()?.getHitmask() === core.HitMask.GREEN;
}

module.exports = function attachDagannothKingsTasks(api, Fights) {
  core = api.core;
  api.onCombatHitResolved(kingAttacked);
  api.onPlayerDealtDamage(playerAttacked);
  for (const king of KINGS) {
    Fights.onKill(king, {
      "Rapid Succession": (fight) => KINGS.every((name) => record(fight).has(name)),
      "Toppling the Diarchy": (fight) => {
        // Recorded by either rule: the other may be done already and not asked.
        const mine = record(fight);
        const now = tick();
        const sameTick = KINGS.filter((name) => mine.get(name) === now);
        return sameTick.includes(REX) && sameTick.length >= 2;
      },
      [UNDER_ATTACK_TASK[king]]: (fight) => KINGS.every((name) => name === king || underAttackBy(fight.player, name)),
    });
  }
  Fights.onKill(REX, { "A Frozen King": (fight) => KillingHit.whileHeld(fight.npc) });
  Fights.onKill(PRIME, { "From One King to Another": bouncedToDeath });
};
