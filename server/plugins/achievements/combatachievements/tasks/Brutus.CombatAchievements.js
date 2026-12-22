/**
 * Brutus (docs/ides-of-milk.md), after The Ides of Milk. IdesOfMilk.Quest.js runs his fight and tells when he
 * enters, when he hits the player and how long he lived; the Demonic Brutus is another monster.
 * - Beef vs Beef: no equipment, food or potions. Smarter than a Cow: never hit by him.
 * - Brutus Speed-Trialist: "less than 2 seconds" from his entry to the killing hit, so three ticks at most.
 *   Wiki talk: a halberd's special "can clear in 1.2s", one big hitsplat "in 1.8s".
 */
const SPEED_TRIAL_SECONDS = 2;
const SECONDS_PER_TICK = 0.6;

const encounters = new WeakMap();

function hasGear(player) {
  return (player.getEquipment?.().getItems?.() ?? []).some((item) => (item?.getId?.() ?? item?.id ?? -1) >= 0);
}

function spawn({ player }) {
  encounters.set(player, { geared: hasGear(player), consumed: false, attacked: false, ticks: null });
}

function slain({ player, ticks }) {
  const encounter = encounters.get(player);
  if (encounter) encounter.ticks = ticks;
}

function hit({ player }) {
  const encounter = encounters.get(player);
  if (encounter) encounter.attacked = true;
}

function consume({ player }) {
  const encounter = encounters.get(player);
  if (encounter) encounter.consumed = true;
}

function equipmentChanged({ player }) {
  const encounter = encounters.get(player);
  if (encounter && hasGear(player)) encounter.geared = true;
}

module.exports = function attachBrutusTasks(api, Fights) {
  api.onCustomEvent("ides-of-milk:brutus-spawn", spawn);
  api.onCustomEvent("ides-of-milk:brutus-hit", hit);
  api.onCustomEvent("ides-of-milk:brutus-slain", slain);
  api.onCustomEvent("food:eaten", consume);
  api.onCustomEvent("potions:drunk", consume);
  api.onCustomEvent("equipment:changed", equipmentChanged);
  Fights.onKill("Brutus", {
    "Beef vs Beef": (fight) => {
      const encounter = encounters.get(fight.player);
      return encounter !== undefined && !encounter.geared && !encounter.consumed && !hasGear(fight.player);
    },
    "Smarter than a Cow": (fight) => encounters.get(fight.player)?.attacked === false,
    "Brutus Speed-Trialist": (fight) => {
      const ticks = encounters.get(fight.player)?.ticks;
      return Number.isInteger(ticks) && ticks * SECONDS_PER_TICK < SPEED_TRIAL_SECONDS;
    },
  });
};
