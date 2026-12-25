// Leagues III - Shattered Relics (league type 3): its task list from the offline Wiki mirror, no live fetch.
//
//   node scripts/generate-league3-tasks.mjs <wiki.db> <league-tasks.json>
//
// Reads the six `Shattered Relics League/Tasks/<tier>` pages' `{{SRLTaskRow|name|description|s=|other=|id=|difficulty=}}`
// rows (1,260 tasks) and sets league "3" and its tier points in <league-tasks.json> as text, leaving every other line as it is.
// The client's list has five tiers; the Wiki's Beginner and Easy tasks are worth the same (5 points, 1 renown), so both are tier 1.
// Points 5 / 25 / 50 / 125 / 250 and the Sage's Renown 1-5 per tier are the Wiki's /Tasks page. Triggers are not derived here
// (league-task-triggers.json); area is 0 (the Wiki's rows name none); the category is a rule (a skill requirement -> Skill,
// a quest -> Quest, else Other). Expects: Node 22+ (node:sqlite), the offline mirror wiki/wiki.db.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { plain, slug } from "./generate-league2-tasks.mjs";

const PREFIX = "Shattered Relics League/Tasks/";
const TIERS = { Beginner: 1, Easy: 1, Medium: 2, Hard: 3, Elite: 4, Master: 5 };
const POINTS = { 1: 5, 2: 25, 3: 50, 4: 125, 5: 250 };
const OPEN = "{{SRLTaskRow|";
// The tier pages' rows that the skill pages (/Tasks/Combat, /Tasks/Thieving, /Tasks/Attack) corrected in January and
// February 2022 (task amounts, the Dragon 2H sword's dropped desert requirement); the skill pages' values, by Wiki id.
const CORRECTIONS = {
  325: { description: "Help the Shayzien house by killing 1250 Lizardmen shamans." },
  326: { description: "Help the Shayzien house by killing 1500 Lizardmen shamans." },
  427: { name: "Steal 150 Artefacts", description: "Steal 150 artefacts for Captain Khaled, in Piscarilius." },
  1200: { description: "Equip a Dragon 2h sword." },
};
const CATEGORY = { skill: 1, quest: 3, other: 6 };

/** The arguments of the `{{SRLTaskRow|...}}` starting at `at`, split at top-level pipes. */
export function rowArgs(text, at) {
  const args = [];
  let depth = 0, start = at + OPEN.length, i = start;
  for (; i < text.length; i++) {
    if (text.startsWith("{{", i) || text.startsWith("[[", i)) { depth++; i++; continue; }
    if (text.startsWith("}}", i) || text.startsWith("]]", i)) { depth--; i++; if (depth < 0) break; continue; }
    if (text[i] === "|" && depth === 0) { args.push(text.slice(start, i)); start = i + 1; }
  }
  if (depth !== -1) throw new Error(`unclosed SRLTaskRow near: ${text.slice(at, at + 80)}`);
  args.push(text.slice(start, i - 1));
  return args;
}

/** The pages' rows as tasks (tier order, the Wiki's order within a page; Beginner before Easy). Throws on an unnamed row, an id twice or an unknown difficulty. */
export function parsePages(pages) {
  const tasks = [];
  const ordered = [...pages].sort((a, b) => (TIERS[a.title.slice(PREFIX.length)] ?? 9) - (TIERS[b.title.slice(PREFIX.length)] ?? 9));
  for (const { title, text } of ordered) {
    const tierName = title.slice(PREFIX.length);
    if (!(tierName in TIERS)) continue;
    for (let at = text.indexOf(OPEN); at >= 0; at = text.indexOf(OPEN, at + OPEN.length)) {
      const [nameText, descText, ...options] = rowArgs(text, at);
      const extra = new Map(options.map((part) => part.split("=")).map(([k, ...v]) => [k.trim(), v.join("=").trim()]));
      const wikiId = Number(extra.get("id"));
      const corrected = CORRECTIONS[wikiId] ?? {};
      const name = corrected.name ?? plain(nameText);
      if (!name) throw new Error(`${title}: row with no name`);
      if (extra.get("difficulty") !== tierName) throw new Error(`${title}: "${name}" is ${extra.get("difficulty")}`);
      if (!Number.isInteger(wikiId)) throw new Error(`${title}: "${name}" has no id`);
      const skills = plain(extra.get("s") ?? ""), other = plain(extra.get("other") ?? "");
      const tier = TIERS[tierName];
      tasks.push({
        wikiId, name, description: corrected.description ?? plain(descText), tier, points: POINTS[tier],
        category: skills ? CATEGORY.skill : /\{\{SCP\|Quest/i.test(extra.get("other") ?? "") ? CATEGORY.quest : CATEGORY.other,
        requirements: [skills, other].filter(Boolean).join("; "),
      });
    }
  }
  const ids = new Set();
  for (const task of tasks) { if (ids.has(task.wikiId)) throw new Error(`id ${task.wikiId} twice`); ids.add(task.wikiId); }
  return tasks;
}

/** Slug ids, unique: a repeated name takes its tier, then its Wiki id. */
export function withIds(tasks) {
  const counts = new Map();
  for (const task of tasks) counts.set(slug(task.name), (counts.get(slug(task.name)) ?? 0) + 1);
  const seen = new Set();
  return tasks.map((task) => {
    let id = slug(task.name);
    if (counts.get(id) > 1) id = `${id}-${task.tier}`;
    if (seen.has(id)) id = `${id}-${task.wikiId}`;
    seen.add(id);
    return { id, wikiId: task.wikiId, name: task.name, description: task.description, tier: task.tier, points: task.points,
      area: 0, category: task.category, categorySource: "rule", requirements: task.requirements, skills: [] };
  });
}

/** The league's catalog lines, as league-tasks.json writes them. */
export function leagueText(tasks) {
  return [
    `    "3": {`,
    `      "key": "shattered-relics",`,
    `      "name": "Shattered Relics League",`,
    `      "source": "https://oldschool.runescape.wiki/w/Shattered_Relics_League/Tasks",`,
    `      "tasks": [`,
    tasks.map((task) => `        ${JSON.stringify(task)}`).join(",\n"),
    `      ]`,
    `    }`,
  ].join("\n");
}

/** The lines from `from` (inclusive) to the first following line equal to `end` (inclusive), cut out. Starts at line index `after`. */
function cut(lines, after, from, end) {
  const start = lines.findIndex((line, i) => i >= after && line === from);
  if (start < 0) return false;
  const stop = lines.findIndex((line, i) => i > start && (line === end || line === end.replace(/,$/, "")));
  lines.splice(start, stop - start + 1);
  return true;
}

/** league-tasks.json with league "3" and its points set (replacing both when present), the rest untouched. */
export function spliceCatalog(text, tasks) {
  const lines = text.split("\n");
  const leaguesAt = lines.indexOf('  "leagues": {');
  const pointsAt = lines.indexOf('  "points": {');
  if (leaguesAt < 0 || pointsAt < 0) throw new Error("league-tasks.json has no points or leagues block");
  cut(lines, leaguesAt, '    "3": {', "    },");
  cut(lines, pointsAt, '    "3": {', "    },");
  const four = lines.indexOf('    "4": {', pointsAt);
  const pointLines = [`    "3": {`, ...Object.entries(POINTS).map(([t, p], i, all) => `      "${t}": ${p}${i < all.length - 1 ? "," : ""}`), "    },"];
  lines.splice(four, 0, ...pointLines);
  const leagueFour = lines.indexOf('    "4": {', lines.indexOf('  "leagues": {'));
  if (leagueFour < 0) throw new Error("no league 4 to place league 3 before");
  lines.splice(leagueFour, 0, ...leagueText(tasks).split("\n").slice(0, -1), "    },");
  return lines.join("\n");
}

async function main() {
  const { DatabaseSync } = await import("node:sqlite");
  const [dbPath, catalogPath] = process.argv.slice(2);
  if (!dbPath || !catalogPath) throw new Error("usage: generate-league3-tasks.mjs <wiki.db> <league-tasks.json>");
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const pages = db.prepare("select title, text from pages where title like ? order by title").all(`${PREFIX}%`);
  const tasks = withIds(parsePages(pages));
  fs.writeFileSync(catalogPath, spliceCatalog(fs.readFileSync(catalogPath, "utf8"), tasks));
  const by = {};
  for (const task of tasks) by[task.tier] = (by[task.tier] ?? 0) + 1;
  console.log(`${tasks.length} tasks by tier ${JSON.stringify(by)} -> ${catalogPath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
