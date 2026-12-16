/**
 * Rat Pits match simulation.
 *
 * The Wiki/cache give the cat and rat combat levels, max hits and the qualitative
 * effect of each tactic, but neither the Wiki, cache nor any live capture gives the
 * exact Rat Pits combat formulas, attack cadence, tactic multipliers or flee
 * percentages. This module keeps all such tuning here:
 * - base stats are the cache/Wiki values;
 * - accuracy uses the OSRS Wiki accuracy formula against the pit rat variants;
 * - each tactic changes the documented stats in the documented direction;
 * - cautious/steady flee instead of dying, aggressive/berserk fight to the death;
 * - a match ends at the Wiki target kills, on a death/flee, or after the Knowledge
 *   Base's two-minute timer (200 ticks).
 *
 * The exact cadence and multipliers are model tuning rather than a captured parity
 * claim and can be corrected here without touching the match state machine.
 */
const Common = require("./Common.RatPits");

const CAT_ATTACK_INTERVAL = 3; // ticks between a cat's attempts
const RAT_ATTACK_INTERVAL = 8; // ticks between the current rat's attacks

let randomSource = () => Math.random();

function setRandomSource(fn) {
  randomSource = typeof fn === "function" ? fn : () => Math.random();
}

function hitChance(attack, defence) {
  if (!(attack > 0)) return 0;
  if (attack < defence) return attack / (2 * defence + 2);
  return 1 - (defence + 2) / (2 * attack + 2);
}

function defenceAfter(baseDefence, multiplier) {
  if (multiplier === 1) return baseDefence;
  // A zero base defence is still "greatly increased" by the defensive tactics.
  if (baseDefence === 0) return Math.max(0, multiplier - 1);
  return Math.max(0, baseDefence * multiplier);
}

function statsFor(stage, strategy) {
  const base = Common.CAT_STATS[stage];
  if (!base) throw new Error(`Rat Pits: no cat stats for stage ${stage}`);
  const tactic = strategy ?? Common.STRATEGIES.none;
  return {
    maxHitpoints: Math.max(1, Math.round(base.hitpoints * tactic.hitpoints)),
    attack: Math.max(0, base.attack * tactic.attack),
    strength: Math.max(0, base.strength * tactic.strength),
    defence: defenceAfter(base.defence, tactic.defence),
    maxHit: Math.max(1, Math.round(base.maxHit * tactic.strength)),
  };
}

function rollDamage(maxHit) {
  const top = Math.max(1, Math.floor(maxHit));
  return 1 + Math.min(top - 1, Math.floor(randomSource() * top));
}

function chooseRat(pit) {
  const list = pit.rats;
  return list[Math.min(list.length - 1, Math.floor(randomSource() * list.length))];
}

function createFight(pit, participants) {
  const cats = participants.map(({ stage, strategy }) => {
    const tactic = strategy ?? Common.STRATEGIES.none;
    const stats = statsFor(stage, tactic);
    const firstRat = chooseRat(pit);
    return {
      stage,
      strategy: tactic,
      maxHp: stats.maxHitpoints,
      hp: stats.maxHitpoints,
      maxHitpoints: stats.maxHitpoints,
      attack: stats.attack,
      strength: stats.strength,
      defence: stats.defence,
      maxHit: stats.maxHit,
      kills: 0,
      outcome: null,
      target: { ...firstRat, hp: firstRat.hitpoints },
    };
  });
  let ticks = 0;
  let finished = false;
  let result = null;

  function nextRat(index) {
    const rat = chooseRat(pit);
    cats[index].target = { ...rat, hp: rat.hitpoints };
  }

  function buildResult(reasonOverride = null) {
    const reached = cats.map((cat) => cat.kills >= pit.targetKills);
    const out = cats.map((cat) => cat.outcome);
    let winner = null;
    let draw = false;
    let reason = reasonOverride ?? "";
    if (reasonOverride) {
      if (out.every(Boolean)) draw = true;
      else if (out[0]) winner = 1;
      else if (out[1]) winner = 0;
      else if (cats[0].kills > cats[1].kills) winner = 0;
      else if (cats[1].kills > cats[0].kills) winner = 1;
      else draw = true;
    } else if (out.every(Boolean)) {
      draw = true;
      reason = "both cats lost";
    } else if (out[0]) {
      winner = 1;
      reason = `cat ${out[0]}`;
    } else if (out[1]) {
      winner = 0;
      reason = `cat ${out[1]}`;
    } else if (reached[0] && reached[1]) {
      draw = true;
      reason = "both reached target";
    } else if (reached[0]) {
      winner = 0;
      reason = "target";
    } else if (reached[1]) {
      winner = 1;
      reason = "target";
    } else if (cats[0].kills > cats[1].kills) {
      winner = 0;
      reason = "time";
    } else if (cats[1].kills > cats[0].kills) {
      winner = 1;
      reason = "time";
    } else {
      draw = true;
      reason = "time";
    }
    return {
      winner,
      draw,
      reason,
      ticks,
      scores: cats.map((cat) => cat.kills),
      outcomes: out,
      cats: cats.map((cat) => ({
        stage: cat.stage,
        strategy: cat.strategy.key,
        kills: cat.kills,
        outcome: cat.outcome,
        hp: cat.hp,
        maxHp: cat.maxHp,
      })),
    };
  }

  function step() {
    const events = [];
    if (finished) return { done: true, result, events, cats, ticks };
    ticks++;
    for (let index = 0; index < cats.length; index++) {
      const cat = cats[index];
      if (cat.outcome) continue;
      const rat = cat.target;
      if (ticks % CAT_ATTACK_INTERVAL === 0) {
        if (randomSource() < hitChance(cat.attack, rat.defence)) {
          rat.hp -= rollDamage(cat.maxHit);
          if (rat.hp <= 0) {
            cat.kills++;
            events.push({ type: "kill", index, score: cat.kills });
            nextRat(index);
          }
        }
      }
      if (ticks % RAT_ATTACK_INTERVAL === 0 && !cat.outcome) {
        const currentRat = cat.target;
        if (randomSource() < hitChance(currentRat.attack, cat.defence)) {
          cat.hp -= 1;
          const fleeAt = cat.strategy.fleeAt;
          if (!cat.strategy.deathmatch && fleeAt > 0 && cat.hp <= cat.maxHp * fleeAt) {
            cat.hp = Math.max(1, cat.hp);
            cat.outcome = "fled";
            events.push({ type: "fled", index });
          } else if (cat.hp <= 0) {
            if (cat.strategy.deathmatch) {
              cat.hp = 0;
              cat.outcome = "died";
              events.push({ type: "died", index });
            } else {
              // Cautious tactics guarantee the cat is not lost (Knowledge Base).
              cat.hp = 1;
              cat.outcome = "fled";
              events.push({ type: "fled", index });
            }
          }
        }
      }
    }

    const reached = cats.map((cat) => cat.kills >= pit.targetKills);
    const out = cats.map((cat) => cat.outcome);
    if (reached.some(Boolean) || out.some(Boolean) || ticks >= Common.MATCH_TICKS) {
      finished = true;
      result = buildResult();
    }
    return { done: finished, result, events, cats, ticks };
  }

  /** A follower vanishing or player leaving mid-fight abandons (as a flee): the other side wins. */
  function abandon(indices, reason = "cat left") {
    const events = [];
    if (finished) return { done: true, result, events, cats, ticks };
    for (const index of new Set(indices)) {
      const cat = cats[index];
      if (!cat || cat.outcome) continue;
      cat.outcome = "fled";
      events.push({ type: "fled", index });
    }
    if (events.length === 0) return { done: finished, result, events, cats, ticks };
    finished = true;
    result = buildResult(reason);
    return { done: finished, result, events, cats, ticks };
  }

  return {
    cats,
    step,
    abandon,
    get ticks() { return ticks; },
    get finished() { return finished; },
    get result() { return result; },
  };
}

module.exports = {
  CAT_ATTACK_INTERVAL,
  RAT_ATTACK_INTERVAL,
  hitChance,
  statsFor,
  createFight,
  setRandomSource,
  _test: { defenceAfter, rollDamage, chooseRat },
};
