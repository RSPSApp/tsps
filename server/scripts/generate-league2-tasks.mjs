// Trailblazer League (2020), league type 2: its task list from the offline Wiki mirror, no live fetch.
//
//   node scripts/generate-league2-tasks.mjs <wiki.db> <out.json> [<rows.wikitext>]
//
// With a third argument it also writes the rows as `{{LeagueTaskRow|name|description|s=|id=|tier=|region=}}`
// lines, the one-row-per-line file `yarn generate:league-tasks --from <dir>` reads for league type 2 as
// `<dir>/trailblazer-league.wikitext` (region names as the other leagues' rows spell them).
//
// Reads every `Trailblazer League (2020)/Tasks/<region>` page's `LeagueTaskRow` rows under the tier
// heading they sit in (Easy..Master), and writes one entry shaped like league-tasks.json's leagues:
// { key, name, source, tasks: [{ id, name, description, tier, points, region, requirements }] }.
// Tier points come from the Wiki's tier headers (Easy 10, Medium 50, Hard 100, Elite 250, Master 500).
// Triggers, areas and cache categories are NOT derived here; a later step maps them (docs/plans/leagues-ii.md).
// Separate from generate-league-tasks.ts for now: that one reads one page per league whose rows carry their
// own task id and region, while these rows have neither (tier from the heading, region from the page title).
// The type 2 step there is to take its rows from parsePages.

import fs from "node:fs";
import { pathToFileURL } from "node:url";

const PREFIX = "Trailblazer League (2020)/Tasks/";
const TIERS = { Easy: 1, Medium: 2, Hard: 3, Elite: 4, Master: 5 };
const POINTS = { 1: 10, 2: 50, 3: 100, 4: 250, 5: 500 };
const OPEN = "{{LeagueTaskRow|";

/** The arguments of one `{{LeagueTaskRow|...}}` starting at `at`, split at top-level pipes (nested templates kept whole). */
export function rowArgs(line, at) {
  const args = [];
  let depth = 0, start = at + OPEN.length, i = start;
  for (; i < line.length; i++) {
    if (line.startsWith("{{", i) || line.startsWith("[[", i)) { depth++; i++; continue; }
    if (line.startsWith("}}", i) || line.startsWith("]]", i)) { depth--; i++; if (depth < 0) break; continue; }
    if (line[i] === "|" && depth === 0) { args.push(line.slice(start, i)); start = i + 1; }
  }
  if (depth !== -1) throw new Error(`unclosed LeagueTaskRow: ${line}`);
  args.push(line.slice(start, i - 1));
  return args;
}

/** Wiki markup to plain text: {{SCP|Skill|Level}} -> "Skill Level", [[a|b]] -> b, [[a]] -> a, '' and ''' dropped. */
export function plain(text) {
  return text
    .replace(/\{\{SCP\|([^|}]*)\|([^|}]*)(?:\|[^}]*)?\}\}/g, "$1 $2")
    .replace(/\{\{sic\}\}/gi, "")
    .replace(/\{\{TBIcon\|[^}]*\}\}/g, "")
    .replace(/<ref[^>]*>[^<]*<\/ref>/g, "")
    .replace(/<br\s*\/?>/g, " ")
    .replace(/\{\{CiteTwitter\|[^}]*\}\}/g, "")
    .replace(/\{\{SCP\|(?:Quest|Diary)\}\}\s*/g, "")
    .replace(/\{\{TB\|([^|}]*)\}\}/g, "$1")
    .replace(/\{\{SCP\|([^|}]*)\|([^|}]*)[^}]*\}\}/g, "$1 $2")
    .replace(/\{\{SCP\|([^|}]*)\}\}/g, "$1")
    .replace(/\{\{Coins\|([^|}]*)[^}]*\}\}(?:\s*coins\b)?/gi, "$1 coins")
    .replace(/\s*\{\{Boostable\|[^}]*\}\}/gi, "")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/'{2,}/g, "")
    .trim();
}

/** Wiki rows to tasks, read across the whole page (a row may run over lines). Throws on an unknown tier or an unnamed row. */
export function parsePages(pages) {
  const tasks = [];
  for (const { title, text } of pages) {
    const region = title.slice(PREFIX.length);
    // A second view of General's clue tasks ("listed in-game under the 'Global' area"), not more tasks.
    if (region === "Clues") continue;
    const headings = [...text.matchAll(/^===(\w+)===\s*$/gm)].map((m) => ({ at: m.index, tier: m[1] }));
    for (const heading of headings) if (!(heading.tier in TIERS)) throw new Error(`${title}: unknown tier "${heading.tier}"`);
    for (let at = text.indexOf(OPEN); at >= 0; at = text.indexOf(OPEN, at + OPEN.length)) {
      const heading = headings.filter((h) => h.at < at).pop();
      if (!heading) throw new Error(`${title}: row before any tier heading`);
      const tier = TIERS[heading.tier];
      const [nameText, descText, ...options] = rowArgs(text, at);
      const name = plain(nameText);
      if (!name) throw new Error(`${title}: row with no name`);
      const extra = new Map(options.map((part) => part.split("=")).map(([k, ...v]) => [k.trim(), v.join("=").trim()]));
      tasks.push({
        name,
        description: plain(descText),
        tier,
        points: POINTS[tier],
        region,
        requirements: [extra.get("s"), extra.get("other")].map((value) => plain(value ?? "")).filter(Boolean).join("; "),
      });
    }
  }
  return tasks;
}

const REGION_NAMES = { "Kharidian Desert": "Desert", "Fremennik Provinces": "Fremennik" };
const TIER_NAMES = Object.fromEntries(Object.entries(TIERS).map(([name, tier]) => [tier, name]));

/** One line, and no pipe or brace that would end the template early. */
const flat = (text) => text.replace(/\s+/g, " ").replace(/\|/g, "/").replace(/[{}]/g, "");

/** The rows as one `{{LeagueTaskRow|...}}` per line, ids by position, for generate-league-tasks.ts. */
export function rowsWikitext(tasks) {
  return tasks.map((task, index) => `{{LeagueTaskRow|${flat(task.name)}|${flat(task.description)}|s=${flat(task.requirements)}|id=${index + 1}|tier=${TIER_NAMES[task.tier]}|region=${REGION_NAMES[task.region] ?? task.region}}}`).join("\n") + "\n";
}

/** The slug the catalog keys a task by (the Wiki name's slug, as league-tasks.json does). */
export function slug(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** Ids are unique: a repeated name takes its region's slug, then its position. */
export function withIds(tasks) {
  const counts = new Map();
  for (const task of tasks) counts.set(slug(task.name), (counts.get(slug(task.name)) ?? 0) + 1);
  const seen = new Set();
  return tasks.map((task, index) => {
    let id = slug(task.name);
    if (counts.get(id) > 1) id = `${id}-${slug(task.region)}`;
    if (seen.has(id)) id = `${id}-${index}`;
    seen.add(id);
    return { id, ...task };
  });
}

async function main() {
  // Loaded here so the parser can be imported without SQLite.
  const { DatabaseSync } = await import("node:sqlite");
  const [dbPath, outPath, rowsPath] = process.argv.slice(2);
  if (!dbPath || !outPath) throw new Error("usage: generate-league2-tasks.mjs <wiki.db> <out.json>");
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const pages = db.prepare("select title, text from pages where title like ? order by title").all(`${PREFIX}%`);
  const tasks = withIds(parsePages(pages));
  const out = { key: "trailblazer-league", name: "Trailblazer League", source: "offline Wiki: Trailblazer_League_(2020)/Tasks", tasks };
  fs.writeFileSync(outPath, JSON.stringify(out, null, 1) + "\n");
  if (rowsPath) fs.writeFileSync(rowsPath, rowsWikitext(tasks));
  console.log(`${tasks.length} tasks -> ${outPath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
