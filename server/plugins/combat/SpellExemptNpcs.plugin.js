/**
 * Monsters a spell's effect skips: killing one doesn't set off Death Charge
 * (https://oldschool.runescape.wiki/w/Death_Charge), or a Blood spell doesn't heal from it
 * (https://oldschool.runescape.wiki/w/Blood_spells: "A few enemies are immune to the life leech from blood spells";
 * https://oldschool.runescape.wiki/w/Life_leech adds the Nightmare's totems and Lowerniel Drakan).
 * The lists are data/spell-exempt-npcs.json, by cache name; the spells still hit for their normal damage.
 */
const EXEMPT = require("./data/spell-exempt-npcs.json");

const BLOOD_SPELLS = ["BLOOD_RUSH", "BLOOD_BURST", "BLOOD_BLITZ", "BLOOD_BARRAGE"];

/** Npc ids of each list, filled at server startup. */
const ids = { deathCharge: new Set(), lifeLeech: new Set() };
let core = null;

/** The ids behind a list's cache names; a name ending in `*` stands for every name it starts. */
function resolve(list, cache) {
  const all = cache.getNpcNames();
  const found = new Set();
  for (const [monster, names] of Object.entries(list)) {
    for (const name of names) {
      const matches = name.endsWith("*")
        ? [...all].filter(([, other]) => other.startsWith(name.slice(0, -1))).map(([id]) => id)
        : [cache.getNpcId(name)];
      if (matches.length === 0 || matches.some((id) => !(id >= 0))) throw new Error(`No npc in the cache is named ${name} (${monster})`);
      for (const id of matches) found.add(id);
    }
  }
  return found;
}

/** "death-charge:kill": the charge stays for the next kill. */
function sparkKill(event) {
  if (ids.deathCharge.has(event.npc?.getId?.())) event.allowed = false;
}

/** "magic:hit-effects": no heal from the monster, so none of bloodbark's or an Ancient sceptre's extra either. */
function leech(event) {
  if (!event.target?.isNpc?.() || !ids.lifeLeech.has(event.target.getAsNpc().getId())) return;
  if (BLOOD_SPELLS.some((name) => core.CombatSpells[name] === event.spell)) event.allowed = false;
}

function initialize(api) {
  core = api.core;
  ids.deathCharge = resolve(EXEMPT.deathCharge, core.CacheDefinitions);
  ids.lifeLeech = resolve(EXEMPT.lifeLeech, core.CacheDefinitions);
}

module.exports = {
  name: "SpellExemptNpcs",
  description: "Exempts the Wiki's lists of monsters from Death Charge's special attack energy and from the healing of Blood spells.",
  members: true,
  register(api) {
    api.onServerStartup(initialize.bind(null, api));
    api.onCustomEvent("death-charge:kill", sparkKill);
    api.onCustomEvent("magic:hit-effects", leech);
  },
};
module.exports._test = { ids };
