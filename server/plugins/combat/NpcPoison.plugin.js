"use strict";

/**
 * Ordinary poisonous NPCs poison at the starting damage the Wiki gives them ("Poisonous: Yes (N)"),
 * not the engine's one default of 6 a hit (severity 30): a cave slime starts at 3, a cave crawler at
 * 8, Scorpia at 20. The values are data/npc-poison.json, keyed by NPC id and name-guarded.
 *
 * "combat:npc-poison" carries severity, five points per starting damage (CombatPoisonEffect.damageFromSeverity).
 * Venom, NPCs not listed and an event another plugin already handled or set the severity of are left alone.
 */
const DATA = require("./data/npc-poison.json").npcs;
const SEVERITY_PER_DAMAGE = 5;
const DEFAULT_SEVERITY = 30;
/** Wiki: Bryophyta only poisons on members' worlds. */
const MEMBERS_ONLY_POISON = new Set([8195]);
let core = null;

const normalizeName = (value) => String(value ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/** The starting severity this NPC's poison uses, or null to keep the engine's default. */
function poisonSeverity(id, name) {
  const row = DATA[String(id)];
  if (!row || !Number.isInteger(row.damage) || row.damage <= 0) return null;
  if (normalizeName(row.name) !== normalizeName(name)) return null;
  return row.damage * SEVERITY_PER_DAMAGE;
}

/** "combat:npc-poison": a listed ordinary poisonous NPC's starting severity. */
function onNpcPoison(event) {
  if (!event || event.handled || event.venomous || event.severity !== DEFAULT_SEVERITY) return;
  const npc = event.attacker;
  const definition = npc?.getCurrentDefinition?.() ?? npc?.getAsNpc?.()?.getCurrentDefinition?.();
  const id = definition?.getId?.() ?? npc?.getId?.();
  if (MEMBERS_ONLY_POISON.has(id) && !core.WorldDefinition.isMembersWorld()) {
    event.handled = true;
    return;
  }
  const severity = poisonSeverity(id, definition?.getName?.());
  if (severity !== null) event.severity = severity;
}

module.exports = {
  name: "NpcPoison",
  description: "Ordinary poisonous NPCs start their poison at the starting damage the Wiki lists for them, instead of the same default severity for every monster.",
  members: false,
  register(api) {
    core = api.core;
    api.onCustomEvent("combat:npc-poison", onNpcPoison);
  },
  _test: { poisonSeverity, onNpcPoison },
};
