"use strict";

/**
 * Lobby-chosen bot tiers (Novice / Intermediate / Veteran) shared by the minigames that
 * populate themselves with PvP bots (Castle Wars, Bounty Hunter, Soul Wars, Pest Control). Each
 * tier maps to a PvP behaviour profile and a combat-level band; a bot draws a kit inside the
 * band, so a Novice game fights at low levels and a Veteran game with the full presets.
 */

const { eligibleKits, kitCombatLevel, pickKit } = require("./PvpKits.BotScripts");
const { getPvpProfile } = require("./PvpProfileRegistry.BotScripts");

const TIER_PROFILE_IDS = Object.freeze({
  novice: "novice",
  intermediate: "standard",
  veteran: "veteran",
});
// Bands describe actual combat levels, including any profile HP adjustment.
const TIER_BANDS = Object.freeze({
  novice: Object.freeze({ min: 3, max: 80 }),
  intermediate: Object.freeze({ min: 81, max: 100 }),
  veteran: Object.freeze({ min: 101, max: 126 }),
});

/**
 * A deterministic kit for `tier`: the `index`th of the kits that fit, by id (-1 draws by weight). `style` (melee,
 * range, hybrid) keeps one style; `band` overrides the tier's level band (Bounty Hunter narrows
 * it to the levels a player can be matched with); `excludeF2p` leaves out the free-to-play kits
 * (members-only minigames). With no kit of the style in the band, the style's nearest levels.
 * Returns the kit, or null for an unknown tier.
 */
function pickTierKit(tier, { index = 0, style = null, band = TIER_BANDS[tier], excludeF2p = false,
  profileId = TIER_PROFILE_IDS[tier] } = {}) {
  if (!TIER_PROFILE_IDS[tier] || !band) return null;
  const profile = getPvpProfile(profileId);
  const options = { f2p: excludeF2p ? false : null, style, profile };
  if (index === -1) return pickKit({ ...options, band });
  const styled = eligibleKits(options);
  const level = (kit) => kitCombatLevel(kit, profile);
  let pool = styled.filter((kit) => level(kit) >= band.min && level(kit) <= band.max);
  if (pool.length === 0 && styled.length > 0) {
    const centre = (band.min + band.max) / 2;
    const distance = (kit) => Math.abs(level(kit) - centre);
    const nearest = Math.min(...styled.map(distance));
    pool = styled.filter((kit) => distance(kit) <= nearest + 10);
  }
  pool.sort((a, b) => a.id.localeCompare(b.id));
  return pool.length === 0 ? null : pool[index % pool.length];
}

module.exports = {
  TIER_PROFILE_IDS,
  TIER_BANDS,
  pickTierKit,
};
