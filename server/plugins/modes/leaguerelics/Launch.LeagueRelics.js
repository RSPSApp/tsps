/**
 * Each hit's launch, for relics that skip special attacks and attacks that strike several targets at
 * once (Soul Stealer, Draining Strikes, Exploding Attacks): the attacker's special state as the hit was
 * rolled (the bar is lowered at the end of the swing, before the hit lands) and every target struck in
 * that cycle, with the first as the primary target. A scythe whose three hits land on one target is
 * still one target; a burst spell's or chinchompa's splash is several. `scythe` marks a swing with the
 * Scythe of Vitur, whose hits the Wiki counts as multi-target for Exploding Attacks.
 */
const launches = new WeakMap();
const current = new WeakMap();

/** Records `hit`'s launch while it is rolled (`combat:hit-damage`). */
function record(core, attacker, target, hit) {
  const cycle = core.World.getProcessCycle();
  let launch = current.get(attacker);
  if (!launch || launch.cycle !== cycle) {
    const weapon = attacker.getEquipment?.().get?.(core.Equipment.WEAPON_SLOT);
    const scythe = /scythe of vitur/i.test(String(core.ItemDefinition.forId(Number(weapon?.getId?.() ?? -1))?.getName?.() ?? ""));
    launch = { cycle, special: attacker.isSpecialActivated(), targets: new Set(), primary: target, scythe };
    current.set(attacker, launch);
  }
  launch.targets.add(target);
  if (hit) launches.set(hit, launch);
  return launch;
}

/** The launch recorded for `hit`, or undefined. */
const of = (hit) => launches.get(hit);

/** Whether `hit` was a non-special, single-target launch. */
const plain = (hit) => {
  const launch = launches.get(hit);
  return Boolean(launch) && !launch.special && launch.targets.size === 1;
};

module.exports = { record, of, plain };
