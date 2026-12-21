#!/usr/bin/env node
/**
 * Copies trigger-overlay entries between leagues: for each task of the target league with no trigger (neither the
 * catalog's nor the overlay's), the same task id's trigger from another league (its overlay entry, else its catalog
 * trigger). Dry run unless --write; prints the ids copied, and the donor league. Only the worktree's own files change.
 * Expects: a worktree with server/plugins/modes/data/league-tasks.json and league-task-triggers.json.
 * With --same-description only a donor task whose description reads the same (case, punctuation and spacing aside) is copied:
 * the same task id can count something else in another league ("killing 1500 ..." there, "5000" here).
 * With --skip-field <name> (repeatable) a donor trigger carrying that field is left out (Shattered Relics has no league areas, so
 * a trigger with `area` could never be met there).
 * Usage: node server/scripts/copy-league-triggers.mjs <repo root> <target league type> [--same-description] [--skip-field <name>] [--write]
 */
import { readFileSync, writeFileSync } from "node:fs";

const [dir, target] = process.argv.slice(2);
if (!dir || !target) throw new Error("usage: copy-league-triggers.mjs <repo root> <target type> [--write]");
const data = `${dir}/server/plugins/modes/data`;
const catalog = JSON.parse(readFileSync(`${data}/league-tasks.json`, "utf8")).leagues;
const raw = readFileSync(`${data}/league-task-triggers.json`, "utf8");
const overlay = JSON.parse(raw);
overlay[target] ??= {};
const sameOnly = process.argv.includes("--same-description");
const skipFields = process.argv.flatMap((arg, i, all) => (arg === "--skip-field" ? [all[i + 1]] : []));
const usable = (trigger) => !skipFields.some((field) => field in trigger);
const norm = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const donor = (id, description) => {
  for (const [type, league] of Object.entries(catalog)) {
    if (type === target) continue;
    const task = league.tasks.find((each) => each.id === id);
    if (sameOnly && task && norm(task.description) !== norm(description)) continue;
    if (overlay[type]?.[id] && usable(overlay[type][id])) return { type, trigger: overlay[type][id] };
    if (task?.trigger && usable(task.trigger) && !overlay[type]?.[id]) return { type, trigger: task.trigger };
  }
  return null;
};
const copied = [];
for (const task of catalog[target].tasks) {
  if (task.trigger || overlay[target][task.id]) continue;
  const found = donor(task.id, task.description);
  if (found) {
    overlay[target][task.id] = found.trigger;
    copied.push(`${task.id} (from ${found.type})`);
  }
}
console.log(`${copied.length} copied into league ${target}:\n${copied.join("\n")}`);
if (process.argv.includes("--write") && copied.length) {
  // Appends to the target's block as text, so the file's one-entry-a-line layout and the other leagues stay as they are.
  const lines = copied.map((entry) => {
    const id = entry.split(" ")[0];
    return `    ${JSON.stringify(id)}: ${JSON.stringify(overlay[target][id])}`;
  });
  const marker = new RegExp(`^  "${target}": \\{\\n`, "m");
  if (marker.test(raw)) {
    writeFileSync(`${data}/league-task-triggers.json`, raw.replace(marker, (head) => `${head}${lines.join(",\n")},\n`));
  } else {
    // A league with no block yet: one is made, in key order, before the next league's.
    const next = Object.keys(JSON.parse(raw)).map(Number).filter((type) => type > Number(target)).sort((a, b) => a - b)[0];
    const before = new RegExp(`^  "${next}": \\{\\n`, "m");
    if (next === undefined || !before.test(raw)) throw new Error(`no block to place "${target}" before in the overlay`);
    writeFileSync(`${data}/league-task-triggers.json`, raw.replace(before, (head) => `  "${target}": {\n${lines.join(",\n")}\n  },\n${head}`));
  }
}
