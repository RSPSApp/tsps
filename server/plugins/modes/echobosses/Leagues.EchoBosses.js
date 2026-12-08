"use strict";

/**
 * Which leagues an Echo boss belongs to: data/league-echo-orbs.json's `leagues` (Raging Echoes 5
 * and Demonic Pacts 6) narrowed by an orb's own `leagues` (Amoxliatl is Demonic Pacts' Varlamore
 * Echo; Raging Echoes' is Sol Heredit's).
 */
const data = require("../data/league-echo-orbs.json");

/** The orb row of `boss` for a league type, or null when that league has no such Echo. */
function orbIn(type, boss) {
  const orb = data.orbs[boss];
  if (!orb || !data.leagues.includes(type) || !(orb.leagues ?? data.leagues).includes(type)) return null;
  return orb;
}

/** Whether a league type has Echo bosses at all. */
function hasEchoes(type) {
  return data.leagues.includes(type);
}

module.exports = { orbIn, hasEchoes };
