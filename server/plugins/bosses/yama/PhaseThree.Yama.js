/**
 * Phase 3 (Wiki: Yama/Strategies; captured: rsprox 3285, 3340, 799 and five more, docs/yama.md):
 * Yama stays in the centre (unless freed: Fight.Yama's release) and takes a turn every 7 ticks, 10 turns a cycle, alternating ranged
 * and magic from the element of the glyphs that were more abundant in phase 2, or swinging at an
 * adjacent player (and summoning a flare with each swing).
 * - Turns 0, 3 and 7 are a Shadow Crash, unless he swings: on 0 and 7 it takes the cast's place
 *   (his cast animation with no spell), on 3 too in the first cycle, beside the cast after it.
 *   The element changes with each real cast only.
 * - Two flares on turn 8.
 * - A wave from both corners on turns 1, 3 and 4, the first cycle only on 3, crossing at the same column in the plain
 *   fight (captured: 28 sets in 4 kills); in a contract the 2nd and 3rd of a set cross a column east, west or not
 *   at all (Wiki: Yama/Strategies; no contract recording shows it).
 * A contract moves these (the fight's rules). Protection prayers let 48% of a swing and 8% of a
 * cast through.
 */
const Common = require("./Common.Yama");
const Attacks = require("./Attacks.Yama");
const Hazards = require("./Hazards.Yama");
const Flares = require("./Flares.Yama");


const TURN_TICKS = 7;

function start(fight, opening) {
  fight.phaseThree = { element: opening, beat: 0 };
}

/** Yama's turn in phase 3: a standard attack or a Shadow Crash, and the turn's flares and waves. */
function beat(fight) {
  const { phase3, attacks } = Common.data;
  const rules = Common.rules(fight);
  const state = fight.phaseThree;
  const position = state.beat % phase3.beatsPerCycle;
  const firstCycle = state.beat < phase3.beatsPerCycle;
  state.beat++;
  const cast = () => {
    const element = rules.randomElement ? (Math.random() < 0.5 ? "fire" : "shadow") : state.element;
    Attacks.cast(fight, Attacks.STYLE_OF[element], element);
    state.element = Attacks.OTHER[state.element];
  };
  if (Attacks.adjacent(fight)) {
    Attacks.swing(fight);
    Flares.spawn(fight, 1, { kind: "swing" });
  } else if (rules.crash.beats.includes(position)) {
    if ((firstCycle ? rules.crash.firstCycleWithCast : rules.crash.withCast).includes(position)) cast();
    else Attacks.animate(fight.yama, attacks.magic.anim);
    Hazards.shadowCrash(fight);
  } else {
    cast();
  }
  if (rules.flares.beats.includes(position)) Flares.spawn(fight, rules.flares.phase3Count);
  const due = firstCycle ? rules.waves.firstCycle : rules.waves.ticks;
  due.forEach((ticks, i) => {
    if (Math.floor(ticks / TURN_TICKS) !== position) return;
    const shift = rules.contract && i > 0 ? randomShift() : 0;
    const wait = ticks - position * TURN_TICKS;
    if (wait > 0) fight.at(wait, () => waves(fight, shift));
    else waves(fight, shift);
  });
}

const randomShift = () => Math.floor(Math.random() * 3) - 1;

/** A pair of waves, one from each corner, crossing `shift` columns east of the usual one. */
function waves(fight, shift) {
  if (fight.state !== "fighting" || fight.phase !== 3) return;
  Hazards.wave(fight, "southEast", shift);
  Hazards.wave(fight, "southWest", shift);
}

module.exports = { start, beat };
