"use strict";

// The Living World's account maker, a setup generator of the plans (`{ generate: { id: "living",
// persona } }` in a setup, rolled per new bot like `pvpKit`): a new account's name, levels, bank,
// quests, persona and build. A plan row with `persistent: true` logs saved accounts back in and
// makes new ones only for the rest; the account then lives as a saved player (see Host.Bots).

const Roster = require("../bot-scripts/living/Roster.LivingWorld");

/** { name, setup } of a new account, `persona` ("any": a random one), its name not in `taken` (a predicate). */
function living({ persona = "any" } = {}, { taken = () => false } = {}) {
  const seen = new Set();
  for (let attempt = 0; attempt < 50; attempt++) {
    const profile = Roster.newProfile(seen, persona);
    if (!taken(profile.name)) return { name: profile.name, setup: Roster.accountSetup({ ...profile, lastAt: Date.now() }) };
  }
  throw new Error("No free Living World name");
}

module.exports = { living };
