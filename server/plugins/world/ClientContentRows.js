"use strict";

// Shared by the sender and receiver. Reject one bad row without losing the rest of the world.
const id = value => Number.isInteger(value) && value >= 0 && value <= 0x7fffffff;
const text = value => typeof value === "string" && value.trim().length > 0;
const groups = value => Array.isArray(value) && value.length > 0 && value.every(n => id(n) && n > 0 && n <= 65535);
const skill = value => id(value) && value < 64;
const command = value => text(value) && /^::[^\r\n]+$/.test(value);

function check(row) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return "expected a content row";
  switch (row.kind) {
    case "skill":
      if (skill(row.clientId) && row.clientId >= 24 && text(row.name) && id(row.icon) &&
          (row.guide === undefined || command(row.guide))) return null;
      break;
    case "combatSkill":
      if (skill(row.clientId) && row.clientId >= 24) return null;
      break;
    case "quest":
      if (text(row.name) && typeof row.members === "boolean" && row.rowId >= 70000 &&
          [row.rowId, row.id, row.endState, row.varp, row.points, row.difficulty, row.length].every(id)) return null;
      break;
    case "orb":
      if (text(row.name) && /^[a-z][a-z0-9-]*:[a-z0-9][a-z0-9_-]*$/.test(row.name) &&
          skill(row.skill) && [row.ball, row.empty, row.icon].every(id) && text(row.target) && command(row.press) &&
          (row.awake === undefined || groups(row.awake)) && Array.isArray(row.options) &&
          row.options.every(pair => Array.isArray(pair) && pair.length === 2 && text(pair[0]) && command(pair[1]))) return null;
      break;
    case "sideTab":
      if (id(row.slot) && row.slot < 14 && groups(row.groups) && id(row.icon)) return null;
      break;
    default: return "unknown content kind";
  }
  return "invalid " + row.kind + " row";
}

module.exports = { check };
