"use strict";

/**
 * Transcripts guard Deadman-only lines with the world type ("If the player is on a Deadman Mode world:",
 * Brugsen Bursen's respawn talk): answered on every world, from this world's setting.
 * "In Deadman: Annihilation:" (Brugsen Bursen's starter pack; Wiki: Transcript:Brugsen Bursen) is the 2026 seasonal
 * Deadman world, which we do not run, so it is never true here.
 */
let deadmanWorld = false;
let annihilation = false;

function worldTypeCondition({ text }) {
  const value = String(text ?? "").trim().replace(/:$/, "").toLowerCase();
  if (value === "if the player is on a deadman mode world") return deadmanWorld;
  if (value === "if the player is not on a deadman mode world") return !deadmanWorld;
  if (value === "in deadman: annihilation") return annihilation;
  return null;
}

module.exports = function attach(api) {
  deadmanWorld = api.getPluginConfig("DeadmanMode:enabled", false) === true;
  annihilation = deadmanWorld && api.getPluginConfig("DeadmanMode:iteration", "permanent") === "annihilation";
  api.onNpcDialogueCondition(worldTypeCondition);
};
