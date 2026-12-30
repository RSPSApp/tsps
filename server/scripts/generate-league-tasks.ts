// Generates plugins/modes/data/league-tasks.json, the league task catalogs, from the OSRS Wiki and
// the cache.
//
//   yarn generate:league-tasks [--from <dir>] [--save <dir>] [--check]
//
// Twisted uses scripts/twisted-tasks.tsv, adapted from OSRS Wiki contributors,
// Twisted_League/Tasks (CC BY-NC-SA 3.0). See docs/leagues.md for the offline command.
// Sources (one `{{TRLTaskRow|...}}` / `{{RELTaskRow|...}}` / `{{DPLTaskRow|...}}` template per task
// in the raw wikitext):
//   https://oldschool.runescape.wiki/w/Trailblazer_Reloaded_League/Tasks?action=raw  (league type 4)
//   https://oldschool.runescape.wiki/w/Raging_Echoes_League/Tasks?action=raw         (league type 5)
//   https://oldschool.runescape.wiki/w/Demonic_Pacts_League/Tasks?action=raw         (league type 6)
//
// Demonic Pacts is the league the rev 241 cache carries, so its catalog is the cache's own list:
// enum 5950's positions in order, each a row of DB table 118 with the name, description, tier, area
// and category the client shows, and the position its completion bit. Only rows marked "in this
// league" (column 34) are tasks. The Wiki's DPL rows give what the cache does not: requirements and
// whether the task awards a pact point (`pactTask`). A DPL row's Wiki id is the cache position, which
// joins the two; the cache's name wins where the Wiki spells a task differently.
//
// `--save <dir>` keeps the fetched wikitext as <dir>/<league key>.wikitext; `--from <dir>` reads those
// instead of fetching, so a run can be repeated offline; combining --from and --save fills
// missing snapshot pages from the Wiki while retaining already captured inputs; `--check` regenerates and fails when the
// committed file differs. --preserve-offline-from <file> --baseline-sha256 <hash> preserves
// offline leagues unchanged when their mirror input is unavailable; their baseline is an explicit
// hashed generation input, not a claim to regenerate them. The output is deterministic: the same inputs give an identical file.
//
// A past league with an era cache (`era`: Trailblazer Reloaded, Raging Echoes) takes each task's
// name, description, category and area from the cache Jagex served during that league, fetched from
// the OpenRS2 Archive by scripts/league-era-cache.ts and pinned by its OpenRS2 id: the text and
// filters the client showed then. The Wiki row and the era task join by the Wiki's id, which is the
// task struct's id (param 873); Trailblazer Reloaded's 1522 is on two tasks there too, told apart by
// name. Every Wiki row needs its era task and every era task its row; the tiers must agree, and the
// era's tier points (enum 2671 then) must be the league's. The Wiki still gives everything else: the
// tier, requirements, the trigger (derived from the Wiki's name and description, which keep details
// the in-game text drops; a rule only the in-game text words is not enforced, as the live league did
// not) and the string id (the Wiki name's slug, which saves hold, so a task the cache spells
// differently keeps its id). Categories are recorded as `categorySource: "era"`.
//
// What the Wiki gives: name, description, requirements, tier, region and the Wiki's own task id. What
// the cache (rev 241) gives: the tasks its own list shows (enum 5950's rows of DB table 118
// `action`), read here for a task's category (column 35: 1 Skill, 2 Combat, 3 Quest, 4 Achievement,
// 5 Minigame, 6 Other) and for the area ids the client's area enum (3412) uses, learned by matching
// rows to Wiki rows by name. A league without an era cache takes the category of the task the cache's
// list has by name, else one from the rules in `ruleCategory` (`categorySource: "cache"` / `"rule"`).
// Tier points: Easy 10, Medium 40 (Trailblazer Reloaded) / 30 (Raging Echoes), Hard 80, Elite 200,
// Master 400 - the Wiki rows show the first two and the pages' per-area totals reproduce the rest
// exactly; both match their era caches' enum 2671.
//
// Triggers (`trigger` on a task) are derived from the task name and checked before they are written:
// a kill only when the cache has an NPC of that exact name, a quest only when plugins/quests/quests
// registers that name, a level only for a known skill. Everything else stays without a trigger (listed
// in the report) and can be mapped later in plugins/modes/data/league-task-triggers.json.
import fs = require("fs");
import path = require("path");
import { createHash } from "crypto";
import { CachePipeline } from "../src/main/typescript/elvarg/game/cache/CachePipeline";
import { CacheDefinitions } from "../src/main/typescript/elvarg/game/cache/CacheDefinitions";
import { ObjectIdentifiers } from "../src/main/typescript/elvarg/util/ObjectIdentifiers";
import { EraCache, EraLeague, EraTask, eraLeague } from "./league-era-cache";

const OUTPUT = path.resolve(__dirname, "../plugins/modes/data/league-tasks.json");
const QUESTS_DIR = path.resolve(__dirname, "../plugins/quests/quests");
const USER_AGENT = "tsps league-tasks generator (https://github.com/RSPSApp/tsps)";

/** A Wiki raw page. A 429 waits and tries again; the generator reads a few hundred pages. */
async function wikiText(url: string): Promise<string> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const response = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(60_000) });
    if (response.status !== 429 && response.status !== 503) {
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
      return response.text();
    }
    const wait = Number(response.headers.get("retry-after")) || (attempt + 1) * 2;
    await new Promise((resolve) => setTimeout(resolve, wait * 1000));
  }
  throw new Error(`${url}: HTTP 429`);
}
const TASK_TABLE = 118;
/** The enum the task list's scripts read (position -> row of the task table), the cache's current league. */
const TASK_ENUM = 5950;
const COLUMNS = { name: 0, description: 1, difficulty: 32, inCurrentLeague: 34, category: 35, area: 36 };
const CATEGORY = { skill: 1, combat: 2, quest: 3, achievement: 4, minigame: 5, other: 6 };
const TIERS: Record<string, number> = { easy: 1, medium: 2, hard: 3, elite: 4, master: 5 };
const TIER_NAMES = ["", "Easy", "Medium", "Hard", "Elite", "Master"];
/** The Wiki's region names to the client's area enum (3412) names; General is the Global area 0. */
const REGION_AREA_NAMES: Record<string, string> = {
  General: "Global", Misthalin: "Misthalin", Karamja: "Karamja", Asgarnia: "Asgarnia", Kandarin: "Kandarin",
  Morytania: "Morytania", Desert: "Kharidian Desert", Tirannwn: "Tirannwn", Fremennik: "Fremennik Province",
  Wilderness: "Wilderness", Kourend: "Kourend & Kebos", Varlamore: "Varlamore",
};
const AREA_ENUM = 3412;
/** Wiki skill names to the server's Skill constants. */
const SKILLS: Record<string, string> = {
  attack: "ATTACK", defence: "DEFENCE", strength: "STRENGTH", hitpoints: "HITPOINTS", ranged: "RANGED", prayer: "PRAYER",
  magic: "MAGIC", cooking: "COOKING", woodcutting: "WOODCUTTING", fletching: "FLETCHING", fishing: "FISHING",
  firemaking: "FIREMAKING", crafting: "CRAFTING", smithing: "SMITHING", mining: "MINING", herblore: "HERBLORE",
  agility: "AGILITY", thieving: "THIEVING", slayer: "SLAYER", farming: "FARMING", runecraft: "RUNECRAFTING",
  runecrafting: "RUNECRAFTING", construction: "CONSTRUCTION", hunter: "HUNTER", sailing: "SAILING",
};
const MINIGAMES = /Barbarian Assault|Pest Control|Castle Wars|Fishing Trawler|Trouble Brewing|Tithe Farm|Wintertodt|Tempoross|Guardians of the Rift|Gnome Restaurant|Mage Training Arena|Volcanic Mine|Soul Wars|Blast Furnace|Giants' Foundry|Mahogany Homes|Hallowed Sepulchre|Temple Trek|Rogues' Den|Agility Arena|Nightmare Zone|Shades of Mort'ton|Last Man Standing|Burthorpe Games Room|Pyramid Plunder|Sorceress's Garden|Tears of Guthix|Rat Pits|Puro-Puro|Impetuous Impulses|Shooting Star|Gnome Ball|Ranging Guild|Stealing Artefacts|Farming Contract/i;

/**
 * What the client reads for a row without the column: table 118's default for its tier, category
 * and area columns (32, 35, 36) is -1 (its config, archive 39 file 118), "in this league" (34) 0.
 * One Demonic Pacts row has no category ("Store 10k bowstrings inside a bowstring spool").
 */
const TABLE_DEFAULT = -1;
/** The enum of a tier's points the task list reads (tier -> points), the cache's current league. */
const POINTS_ENUM = 2671;

/**
 * A league's sources. `fromCache`: the cache's own task list is this league's (the current league),
 * so the tasks, their order and their tier points are read from it; `points` is then filled in.
 * `era`: a past league's own cache (scripts/league-era-cache.ts), for its tasks' in-game text,
 * category and area. Each is the last OpenRS2 cache of the league's run whose task list is the
 * league's final one (docs/leagues.md, Tasks):
 * - Trailblazer Reloaded (15 Nov 2023 - 10 Jan 2024): 1642, 12 Dec 2023, build 218. The list last
 *   changed between 15 Nov (1605: 1482 tasks, among them "Kill a creature in Mount Quidamortem") and
 *   6 Dec (1637); 1637, 1642 and 1677 (10 Jan 2024, the last day) are identical, and no cache lies
 *   between 1642 and 1677.
 * - Raging Echoes (27 Nov 2024 - 22 Jan 2025): 2023, 15 Jan 2025, build 228. Three descriptions changed
 *   between 27 Nov (1974) and 10 Dec (1984); 1984, 2018, 2023 and 2028 (22 Jan, the last day) are
 *   identical.
 * The tier is param 1852 in Trailblazer Reloaded's task structs, 2044 in Raging Echoes' (876 before).
 */
interface League { type: number; key: string; name: string; page: string; template: string; points: Record<number, number>; fromCache?: boolean; era?: EraCache; offline?: boolean }
const LEAGUES: League[] = [
  // Trailblazer League (2020) is read from the offline Wiki mirror: `node scripts/generate-league2-tasks.mjs <wiki.db> <out.json> <dir>/trailblazer-league.wikitext`, then `--from <dir>` (docs/plans/leagues-ii.md).
  { type: 2, key: "trailblazer-league", name: "Trailblazer League", page: "Trailblazer_League_(2020)/Tasks", template: "LeagueTaskRow", points: { 1: 10, 2: 50, 3: 100, 4: 250, 5: 500 }, offline: true },
  { type: 4, key: "trailblazer-reloaded", name: "Trailblazer Reloaded", page: "Trailblazer_Reloaded_League/Tasks", template: "TRLTaskRow", points: { 1: 10, 2: 40, 3: 80, 4: 200, 5: 400 }, era: { openrs2: 1642, date: "2023-12-12", tierParam: 1852 } },
  { type: 5, key: "raging-echoes", name: "Raging Echoes", page: "Raging_Echoes_League/Tasks", template: "RELTaskRow", points: { 1: 10, 2: 30, 3: 80, 4: 200, 5: 400 }, era: { openrs2: 2023, date: "2025-01-15", tierParam: 2044 } },
  { type: 6, key: "demonic-pacts", name: "Demonic Pacts", page: "Demonic_Pacts_League/Tasks", template: "DPLTaskRow", points: {}, fromCache: true },
];

interface WikiRow { name: string; description: string; s: string; other: string; tier: string; region: string; id: number; pactTask: boolean }
interface Trigger { kind: string; [key: string]: unknown }
interface Task {
  id: string; wikiId: number; name: string; description: string; tier: number; points: number; area: number;
  category: number; categorySource: "cache" | "rule" | "era"; requirements: string; skills: Array<{ skill: string; level: number }>;
  /** The cache's list position (its completion bit), for a league whose list is the cache's. */
  position?: number;
  /** Completing it awards a Demonic Pact point (the Wiki's `pactTask=yes`). */
  pactTask?: true;
  trigger?: Trigger;
}

// ---- wikitext -------------------------------------------------------------------------------------

/** Every `{{Template|...}}` call of that name, each split into its positional and named arguments. */
function templateCalls(wikitext: string, template: string): string[][] {
  const calls: string[][] = [];
  const marker = `{{${template}`;
  let from = 0;
  for (;;) {
    const start = wikitext.indexOf(marker, from);
    if (start < 0) break;
    const after = wikitext[start + marker.length];
    if (after !== "|" && after !== "}") { from = start + marker.length; continue; }
    let depth = 0;
    let bracket = 0;
    let argStart = start + marker.length + 1;
    const args: string[] = [];
    let i = start;
    for (; i < wikitext.length; i++) {
      const two = wikitext.slice(i, i + 2);
      if (two === "{{") { depth++; i++; continue; }
      if (two === "}}") {
        depth--;
        i++;
        if (depth === 0) { args.push(wikitext.slice(argStart, i - 1)); break; }
        continue;
      }
      if (two === "[[") { bracket++; i++; continue; }
      if (two === "]]") { bracket--; i++; continue; }
      if (wikitext[i] === "|" && depth === 1 && bracket === 0) {
        args.push(wikitext.slice(argStart, i));
        argStart = i + 1;
      }
    }
    if (depth !== 0) throw new Error(`Unterminated ${marker} at offset ${start}`);
    calls.push(args.filter((arg, index) => index > 0 || arg !== ""));
    from = i;
  }
  return calls;
}

function parseRow(args: string[]): WikiRow {
  const positional: string[] = [];
  const named: Record<string, string> = {};
  for (const arg of args) {
    const match = /^\s*([A-Za-z]+)\s*=([\s\S]*)$/.exec(arg);
    if (match && !arg.trimStart().startsWith("[[") && !arg.trimStart().startsWith("{{")) named[match[1]] = match[2].trim();
    else positional.push(arg.trim());
  }
  const id = Number(named.id);
  if (positional.length < 2 || !Number.isInteger(id)) throw new Error(`Malformed task row: ${args.join("|").slice(0, 120)}`);
  return { name: positional[0], description: positional[1], s: named.s ?? "", other: named.other ?? "", tier: (named.tier ?? "").toLowerCase(), region: named.region ?? "", id,
    pactTask: /^yes$/i.test(named.pactTask ?? "") };
}

/** Wikitext to the plain text the client shows. */
function plain(text: string): string {
  let out = text;
  for (let pass = 0; pass < 8; pass++) {
    const before = out;
    // A skill icon with a level reads "Mining 55"; a bare icon ({{SCP|Quest}}) is dropped.
    out = out.replace(/\{\{SCP\|([^|{}]+)(?:\|(\d+))?[^{}]*\}\}/gi, (_m, skill: string, level?: string) => (level ? `${/^(overall|total)$/i.test(skill.trim()) ? "Total level" : skill.trim()} ${level}` : ""));
    out = out.replace(/\{\{Coins\|([^|{}]+)[^{}]*\}\}/gi, (_m, amount: string) => { const coins = Number(amount.replace(/,/g, "")); return `${coins.toLocaleString("en-GB")} ${coins === 1 ? "coin" : "coins"}`; });
    out = out.replace(/\{\{Currency\|([^|{}]+)[^{}]*\}\}/gi, (_m, amount: string) => amount.trim());
    out = out.replace(/\{\{(?:TBR|RE)\|([^|{}]+)[^{}]*\}\}/gi, (_m, area: string) => area.trim());
    out = out.replace(/\{\{fairycode\|([^|{}]+)[^{}]*\}\}/gi, (_m, code: string) => code.trim().toUpperCase());
    out = out.replace(/\{\{(?:Map|sic|bug)\b[^{}]*\}\}/gi, "");
    out = out.replace(/\{\{[^{}|]+\}\}/g, "");
    out = out.replace(/\[\[(?:[^\]|]*)\|([^\]]*)\]\]/g, "$1");
    out = out.replace(/\[\[([^\]|#]*)(?:#[^\]|]*)?\]\]/g, "$1");
    if (out === before) break;
  }
  out = out.replace(/'''?/g, "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ");
  return out.replace(/\s+/g, " ").trim();
}

/** Wikitext to plain text that keeps each link's target ("[[Oathplate chest|chest]]" -> "Oathplate chest"), for triggers. */
function plainTargets(text: string): string {
  return plain(text.replace(/\[\[([^\]|#]*)(?:#[^\]|]*)?\|[^\]]*\]\]/g, (_m, target: string) => `[[${target}]]`));
}

function slug(text: string): string {
  return text.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function skillsOf(requirements: string): Array<{ skill: string; level: number }> {
  const skills: Array<{ skill: string; level: number }> = [];
  for (const match of requirements.matchAll(/\{\{SCP\|([A-Za-z]+)\|(\d+)/g)) {
    const skill = SKILLS[match[1].toLowerCase()];
    if (skill && !skills.some((entry) => entry.skill === skill && entry.level === Number(match[2]))) skills.push({ skill, level: Number(match[2]) });
  }
  return skills;
}

// ---- the cache ------------------------------------------------------------------------------------

interface CacheTask { category: number; area: number }

/** A row of the cache's own list, by position: what the client shows for it. */
interface CacheListRow { position: number; rowId: number; name: string; description: string; tier: number; area: number; category: number; inLeague: boolean }

/** The cache's own task list in position order (enum 5950 -> table 118 rows). */
function cacheList(): CacheListRow[] {
  const list: CacheListRow[] = [];
  const entries = [...CacheDefinitions.getEnumValues(TASK_ENUM).entries()].sort(([a], [b]) => a - b);
  for (const [position, rowId] of entries) {
    const row = typeof rowId === "number" ? CacheDefinitions.getDbRow(rowId) : undefined;
    if (!row || row.tableId !== TASK_TABLE) throw new Error(`Enum ${TASK_ENUM} position ${position} is not a row of table ${TASK_TABLE}`);
    const column = (id: number) => row.columns.get(id)?.[0];
    list.push({
      position, rowId: rowId as number, name: String(column(COLUMNS.name) ?? ""), description: String(column(COLUMNS.description) ?? ""),
      tier: Number(column(COLUMNS.difficulty) ?? TABLE_DEFAULT), area: Number(column(COLUMNS.area) ?? TABLE_DEFAULT),
      category: Number(column(COLUMNS.category) ?? TABLE_DEFAULT), inLeague: Number(column(COLUMNS.inCurrentLeague) ?? 0) === 1,
    });
  }
  return list;
}

/** The cache's tier points (enum 2671). */
function cachePoints(): Record<number, number> {
  const points: Record<number, number> = {};
  for (const [tier, value] of [...CacheDefinitions.getEnumValues(POINTS_ENUM).entries()].sort(([a], [b]) => a - b)) points[tier] = Number(value);
  for (let tier = 1; tier < TIER_NAMES.length; tier++) if (!points[tier]) throw new Error(`Enum ${POINTS_ENUM} has no points for tier ${tier}`);
  return points;
}

/** The tasks the cache's own list shows (the rows its task enum points at), by lower-cased name. */
function cacheTasks(): Map<string, CacheTask> {
  const byName = new Map<string, CacheTask>();
  for (const rowId of CacheDefinitions.getEnumValues(TASK_ENUM).values()) {
    const row = typeof rowId === "number" ? CacheDefinitions.getDbRow(rowId) : undefined;
    const name = row?.columns.get(COLUMNS.name)?.[0];
    if (!row || typeof name !== "string" || row.tableId !== TASK_TABLE) continue;
    byName.set(name.toLowerCase(), { category: Number(row.columns.get(COLUMNS.category)?.[0] ?? CATEGORY.other), area: Number(row.columns.get(COLUMNS.area)?.[0] ?? 0) });
  }
  return byName;
}

/** The client's area ids by the Wiki's region name, from the area enum's names; Kourend's two ids are settled by the cache's own rows. */
function areaIds(cache: Map<string, CacheTask>, rows: Map<League, WikiRow[]>): Record<string, number> {
  const enumNames = CacheDefinitions.getEnumValues(AREA_ENUM);
  const idsByName = new Map<string, number[]>();
  for (const [id, name] of enumNames) (idsByName.get(String(name)) ?? idsByName.set(String(name), []).get(String(name))!).push(id);
  const areas: Record<string, number> = {};
  for (const [region, areaName] of Object.entries(REGION_AREA_NAMES)) {
    const ids = idsByName.get(areaName) ?? [];
    if (ids.length === 1) { areas[region] = ids[0]; continue; }
    if (ids.length === 0) throw new Error(`The area enum ${AREA_ENUM} has no "${areaName}"`);
    const votes = new Map<number, number>();
    for (const leagueRows of rows.values()) {
      for (const row of leagueRows) {
        if (row.region !== region) continue;
        const found = cache.get(plain(row.name).toLowerCase());
        if (found && ids.includes(found.area)) votes.set(found.area, (votes.get(found.area) ?? 0) + 1);
      }
    }
    const [winner] = [...votes.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
    if (winner === undefined) throw new Error(`No cache row settles which of ${ids.join("/")} is ${areaName}`);
    areas[region] = winner;
  }
  return areas;
}

function npcNames(): Map<string, string> {
  const names = new Map<string, string>();
  const count = CacheDefinitions.getCounts().npcs;
  for (let id = 0; id < count; id++) {
    const npc = CacheDefinitions.getNpc(id);
    const name = npc?.name;
    if (name && name !== "null" && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  }
  return names;
}

/** The cache's item names, by lower-cased name (the first item of each name). */
function itemNames(): Map<string, string> {
  const names = new Map<string, string>();
  const count = CacheDefinitions.getCounts().items;
  for (let id = 0; id < count; id++) {
    const name = CacheDefinitions.getItem(id)?.name;
    if (name && name !== "null" && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  }
  return names;
}

function questNames(): Map<string, string> {
  const names = new Map<string, string>();
  for (const file of fs.readdirSync(QUESTS_DIR)) {
    if (!file.endsWith(".js")) continue;
    const source = fs.readFileSync(path.join(QUESTS_DIR, file), "utf8");
    for (const match of source.matchAll(/^\s+name: "([^"]+)",?\s*$/gm)) names.set(plainName(match[1]), match[1]);
    // A quest may name itself through a constant of its file (`const PAGE = "..."` ... `name: PAGE`).
    for (const [, constant] of source.matchAll(/^\s+name: ([A-Z_]+),?\s*$/gm)) {
      const name = new RegExp(`const ${constant} = "([^"]+)"`).exec(source)?.[1];
      if (name) names.set(plainName(name), name);
    }
  }
  return names;
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) (groups.get(key(item)) ?? groups.set(key(item), []).get(key(item))!).push(item);
  return groups;
}

const plainName = (name: string) => name.toLowerCase().replace(/^the /, "").replace(/[^a-z0-9]+/g, " ").trim();

// ---- triggers and categories ----------------------------------------------------------------------

const singulars = (name: string) => {
  const forms = [name];
  if (/ies$/.test(name)) forms.push(name.replace(/ies$/, "y"));
  if (/(ch|sh|x|s)es$/.test(name)) forms.push(name.replace(/es$/, ""));
  if (/s$/.test(name)) forms.push(name.replace(/s$/, ""));
  // "Lizardmen shaman": a -men plural before its noun.
  if (/men\b/.test(name)) forms.push(...forms.map((form) => form.replace(/men\b/, "man")));
  return forms;
};

/** The cache NPC a task names ("Moss Giant" -> "Moss giant", "Giant Mole" -> "The Giant Mole"... as the cache spells it), or null. */
function npcNamed(text: string, npcs: Map<string, string>): string | null {
  const candidates = singulars(text.replace(/,/g, "").replace(/ Boss$/i, "").trim());
  for (const form of [...candidates, ...candidates.map((form) => `The ${form}`)]) {
    const npc = npcs.get(form.toLowerCase());
    if (npc) return npc;
  }
  return null;
}

/**
 * The alternatives a kill task's description accepts, when it lists more than one: its first
 * sentence "Defeat A or B N times (combined)" / "Defeat A, B or C". Empty for a single target.
 */
function alternativesOf(description: string): string[] {
  const sentence = description.replace(/\([^)]*\)/g, "").split(/\.(?:\s|$)/)[0].trim();
  const match = /^(?:Defeat|Kill) (?:\d+ )?(?:a |an |the |some )?(.+?)(?: \d+ times)?(?: combined)?$/i.exec(sentence);
  if (!match || !/,| or /.test(match[1])) return [];
  return match[1].split(/,\s*|\s+or\s+/).map((part) => part.replace(/^(?:a |an |the )/i, "").trim()).filter(Boolean);
}

/** The cache names a trigger may name, each checked before it is written. */
interface Names { npcs: Map<string, string>; quests: Map<string, string>; items: Map<string, string>; homes?: Map<string, string[]>; sets?: Map<string, string[][]>; npcIds?: Map<string, number[]>; subjects?: Map<string, string[]>; sections?: Map<string, string[]> }

/** A condition in a task's description (where, how, how fast): not a plain count of the deed. */
const CONDITION = /\b(without|while|using|within|in under|with only|solo|duo|trio|wearing|wielding|less than|fewer than|must be|do not count|at once|in one|at the same time|in a row|whilst|before|after)\b/i;
/** A place in it ("in the Fremennik Province", "on Ungael", "from Stonecutter Outpost"): needs the area unlocks. */
const PLACE = /\b(in|on|at|inside|near|from|outside|under|beneath|with)\b (?:the |an? |your )?[A-Z]/;

/** The cache item a task names, trying the forms a task's wording takes ("Oak Logs", "Shrimp" -> "Shrimps"). */
function itemNamed(text: string, items: Map<string, string>, prefixes: string[] = [""]): string | null {
  const base = text.replace(/,/g, "").trim();
  // The name as written first ("Raw anchovies" is an item), then its singulars and plurals.
  const forms = [...new Set([base, ...singulars(base), `${base}s`, `${base}es`])];
  for (const prefix of prefixes) {
    for (const form of forms) {
      const item = items.get(`${prefix}${form}`.toLowerCase());
      if (item) return item;
    }
  }
  return null;
}

/** The server's pickable plants (plugins/objects/data/pickables.json), by lower-cased name: Wheat (its grain), Flax... */
const PICKED_CROPS: Map<string, string> = (() => {
  const data = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../plugins/objects/data/pickables.json"), "utf8")).pickables;
  return new Map<string, string>(data.filter((plant: any) => plant.name !== "Nettles").map((plant: any) => [plant.name.toLowerCase(), plant.name]));
})();

/**
 * Something worn, by the name a task gives it: as the cache spells it, else without the possessive's
 * apostrophe ("Seer's Ring" is the Seers ring) or with vambraces in full ("Blue d'hide vambs").
 */
function wornNamed(text: string, items: Map<string, string>): string | null {
  const forms = [text, text.replace(/'s\b/gi, "s"), text.replace(/\bvambs\b/i, "vambraces")];
  for (const form of forms) {
    const item = itemNamed(form, items);
    if (item) return item;
  }
  return null;
}

/** A worn item and the cache's parenthetical forms of it ("Amulet of torture", "(or)"). Empty when the base is no item. */
function wornVariants(base: string, items: Map<string, string>): string[] {
  const lower = base.toLowerCase();
  const forms = [...items.entries()].filter(([key]) => key === lower || key.startsWith(`${lower} (`)).map(([, name]) => name);
  if (!forms.some((name) => name.toLowerCase() === lower)) return [];
  forms.sort((a, b) => (a.toLowerCase() === lower ? -1 : b.toLowerCase() === lower ? 1 : a < b ? -1 : a > b ? 1 : 0));
  return forms;
}

/** The cache item of a name when it is worn (its first entry with an equip slot), or null ("eaten"). */
function wornItemOf(name: string, items: Map<string, string>): string | null {
  const cached = items.get(name.toLowerCase());
  return cached && itemIdsNamed(cached).some((id) => Number((CacheDefinitions.getItem(id) as { wearPos?: number } | undefined)?.wearPos) >= 0) ? cached : null;
}

/**
 * The cache's item sets (enum 1034: set item -> an enum of its pieces, as the Grand Exchange's set
 * exchange reads them), keyed by a plain name: "ahrim's" (Ahrim's armour set), "rockshell",
 * "bloodmoon", "hueycoatlhide", "mystic" (several sets: Mystic set (light), (blue)...).
 */
let itemSets: Map<string, string[][]> | null = null;
const ITEM_SET_ENUM = 1034;
const setKey = (text: string) => text.toLowerCase().replace(/[^a-z']/g, "");
function itemSetsByName(): Map<string, string[][]> {
  if (itemSets) return itemSets;
  itemSets = new Map();
  for (const [setItem, piecesEnum] of CacheDefinitions.getEnumValues(ITEM_SET_ENUM)) {
    const name = CacheDefinitions.getItem(Number(setItem))?.name;
    if (!name) continue;
    const base = name.replace(/\s*\((?:lg|sk|light|blue|dark|dusk|f)\)$/i, "").replace(/ (?:armour |robes )?set$/i, "").replace(/ set$/i, "");
    const pieces = [...CacheDefinitions.getEnumValues(Number(piecesEnum))]
      .filter(([slot]) => Number(slot) >= 0).map(([, item]) => CacheDefinitions.getItem(Number(item))?.name).filter((piece): piece is string => !!piece);
    if (!pieces.length) continue;
    const key = setKey(base);
    itemSets.set(key, [...(itemSets.get(key) ?? []), pieces]);
  }
  return itemSets;
}

/** A set a task names ("Ahrim the Blighted's equipment", "Rockshell armour", "Blood moon armour"): its sets' pieces, or null. */
function itemSetNamed(text: string): string[][] | null {
  const base = text.replace(/,.*$/, "").replace(/^(?:the |any )/i, "").replace(/ (?:equipment|armou?r|robes|outfit|gear)(?: set)?$/i, "")
    .replace(/^([A-Z][a-z]+) the [A-Z][a-z]+'s$/, "$1's");
  return itemSetsByName().get(setKey(base)) ?? null;
}

/** A set by its Wiki page's title: its tables of pieces as the cache names them, or null when any piece is no cache item. */
function wikiSetNamed(title: string, names: Names): string[][] | null {
  const lists = names.sets?.get(title.toLowerCase());
  if (!lists?.length) return null;
  const named = lists.map((list) => list.map((piece) => names.items.get(piece.toLowerCase()) ?? null));
  if (!named.every((list) => list.length && list.every(Boolean))) return null;
  // Several tables are the one set's variants only when each shares pieces with the others (Void
  // Knight's helms with the same top, robe and gloves); Crystal armour's weapons, armour and tools
  // are three things.
  const shares = (a: Array<string | null>, b: Array<string | null>) => a.some((piece) => b.includes(piece));
  return named.every((list) => named.every((other) => shares(list, other))) ? (named as string[][]) : null;
}

/** Key chests as tasks name them -> the key chests plugin's names (their place only says where they are). */
const KEY_CHESTS: Array<[RegExp, string[]]> = [
  [/^Open the Crystal Chest in Taverley$/i, ["Crystal chest"]],
  [/^Open the Enhanced Crystal Chest in Prifddinas$/i, ["Elven Crystal Chest"]],
  [/^Open (?:\d+ of )?either Larran's Small Chest or Larran's Big Chest$/i, ["Larran's small chest", "Larran's big chest"]],
];

/** The farming plugin's crop keys (plugins/skills/farming/Data.Farming.js's rows: ["RANARR", "Ranarr seed", ...]). */
const FARMING_CROPS: Set<string> = new Set([...fs.readFileSync(path.resolve(__dirname, "../plugins/skills/farming/Data.Farming.js"), "utf8")
  .matchAll(/^\s*\["([A-Z_]+)", "[^"]*seed"/gm)].map((row) => row[1]));

/** Random events as tasks name them -> the random events plugin's kinds. */
const RANDOM_EVENTS: Array<[RegExp, string]> = [
  [/^Complete the Evil Bob random event$/i, "evilbob"], [/^Complete the Maze random event$/i, "maze"],
  [/^Complete the Pillory random event$/i, "pillory"], [/^Complete the Pinball random event$/i, "pinball"],
  [/^Complete the Prison Pete random event$/i, "prison"], [/^Complete the Surprise Exam random event$/i, "exam"],
  [/^Complete the Evil twin$/i, "eviltwin"],
];

/** Minigame completions and the monster their plugin credits for each (combat-achievements:kill). */
const MINIGAME_COMPLETIONS: Array<[RegExp, string[]]> = [
  [/^Complete The Gauntlet in Prifddinas(?: \d+ times)?$/i, ["Crystalline Hunllef"]],
  [/^Complete the Corrupted Gauntlet in Prifddinas(?: \d+ times)?$/i, ["Corrupted Hunllef"]],
  [/^Complete the TzHaar Fight Cave in Mor Ul Rek(?: \d+ times)?$/i, ["TzTok-Jad"]],
  [/^Complete the Inferno in Mor Ul Rek(?: \d+ times)?$/i, ["TzKal-Zuk"]],
  [/^Complete Tombs of Amascut on normal or Expert(?: \d+ times)?$/i, ["Tombs of Amascut", "XM: Tombs of Amascut"]],
  [/^Defeat the Moons of Peril(?: \d+ times)?$/i, ["Moons of Peril"]],
  [/^Defeat the Royal Titans(?: \d+ times)?$/i, ["Royal Titans"]],
  [/^Help the pyromancers (?:defeat|subdue) the Wintertodt(?: \d+ times)?$/i, ["Wintertodt"]],
  [/^Defeat the Doom of Mokhaiotl at any delve level$/i, ["Doom of Mokhaiotl"]],
  [/^Loot a Chest \(Barrows\) once$/i, ["Barrows"]],
];
/**
 * Deeds a content plugin emits an event of its own for, the task's name and description both
 * matching (`deed { event, items?, where?, count }`): the event, the item the event's `itemId` must be
 * (its cache name, from the match) and the values its other fields must have (`where`).
 */
const DEEDS: Array<{ name: RegExp; description: RegExp; event: string; items?: (match: RegExpExecArray) => string[]; where?: Record<string, string | number | boolean | Array<string | number | boolean>> }> = [
  // Worship.Ectofuntus: a worship made (the slime and bonemeal put in).
  { name: /^Worship the Ectofuntus$/i, description: /^Worship the Ectofuntus\.?$/i, event: "ectofuntus:worshipped" },
  // Pouches.Runecrafting: essence put into that pouch.
  { name: /^Fill an? (Large|Giant) Pouch$/i, description: /^Fill an? (Large|Giant) Pouch with Essence\.?$/i, event: "runecrafting:pouch-filled", items: (match) => [`${match[1]} pouch`] },
  // ImbuedHeart: the heart's Invigorate taking (not refused while it recovers).
  { name: /^Activate an Imbued Heart$/i, description: /^Obtain and activate an Imbued heart\.?$/i, event: "imbued-heart:invigorated" },
  // ToxicBlowpipe: those darts loaded into it ("a Blowpipe" is the toxic one, the only one darts load into).
  { name: /^Load a blowpipe with (Rune|Dragon) Darts$/i, description: /^Load an? (?:Toxic )?Blowpipe with (Rune|Dragon) Darts?s?\.?$/i, event: "toxic-blowpipe:darts-loaded", items: (match) => [`${match[1]} dart`] },
  // LootingBag: the bag's Open.
  // MagicSpellbook.changeSpellbook (an altar, a spell, a relic): the book switched to.
  { name: /^Switch to the Lunar Spellbook$/i, description: /^Switch to the Lunar Spellbook\.?$/i, event: "magic:spellbook-changed", where: { spellbook: "lunar" } },
  // The run toggle ("Turn off your [[Energy|run]]").
  { name: /^Turn off your run$/i, description: /^Turn off your (?:run|Energy)\.?$/i, event: "player:run-toggled", where: { running: false } },
  // CombatSpecial.drain: a special attack performed, with the weapon it was of.
  { name: /^Perform a Special Attack$/i, description: /^Perform any special attack\.?$/i, event: "combat-special:performed" },
  { name: /^Use the Special Attack of a Dragon Axe$/i, description: /^Use the special attack of a Dragon Axe\.?$/i, event: "combat-special:performed", items: () => ["Dragon axe"] },
  { name: /^Blow the Soulflame Horn$/i, description: /^Use the special attack of the soulflame horn\.?$/i, event: "combat-special:performed", items: () => ["Soulflame horn"] },
  // DwarfCannon's set-up: the fourth part on.
  { name: /^Set Up a Dwarf Cannon$/i, description: /^Set Up a Dwarf Multicannon\.?$/i, event: "dwarf-cannon:set-up" },
  // Farming's rake: a weed raked from a patch of that kind.
  { name: /^Rake a Flower Patch$/i, description: /^Rake a flower patch\.?$/i, event: "farming:raked", where: { patchType: "FLOWER" } },
  // Farming's compost bin: a bucket filled with its product.
  { name: /^Fill a Bucket With Supercompost$/i, description: /^Fill a Bucket with Supercompost from a Compost Bin\.?$/i, event: "farming:bin-taken", items: () => ["Supercompost"] },
  { name: /^Open a Looting Bag$/i, description: /^Open a Looting Bag\.?$/i, event: "looting-bag:opened" },
  // PrayerUnlocks: either scroll read, its prayer learnt.
  { name: /^Activate an Arcane or Dexterous Prayer Scroll$/i, description: /^Activate an Arcane prayer scroll or Dexterous prayer scroll(?: Prayer scroll)?\.?$/i, event: "prayer:scroll-read", items: () => ["Arcane prayer scroll", "Dexterous prayer scroll"] },
  // BarbarianAssault: the Queen defeated (the match's own barbarian-assault:queen-kill, one per player).
  { name: /^Defeat the Penance Queen$/i, description: /^Defeat the Penance Queen in Barbarian Assault\.?$/i, event: "barbarian-assault:queen-kill" },
  // Stash.TreasureTrails: a STASH unit of that tier built and filled (its tier's own name).
  { name: /^Fill a Medium STASH Unit$/i, description: /^Build a STASH unit and fill it with the relevant items\.?$/i, event: "stash:filled", where: { tier: "medium" } },
  { name: /^Fill a Hard STASH Unit$/i, description: /^Build a STASH unit and fill it with the relevant items\.?$/i, event: "stash:filled", where: { tier: "hard" } },
  // WaterSources: water filled from a water pump (both cache spellings of the loc).
  { name: /^Fill something up from a water pump$/i, description: /^Fill Water up from a Water pump(?: \(Varlamore\))?\.?$/i, event: "water-source:filled", where: { name: ["water pump", "waterpump"] } },
  // Nexus.Construction: the portal nexus's own teleport to Weiss.
  { name: /^Use Your Portal Nexus to Teleport to Weiss$/i, description: /^Use a Portal Nexus in your Player Owned House to teleport to Weiss\.?$/i, event: "construction:portal", where: { destination: "weiss teleport" } },
  // TaiBwoWannaiCleanup: the gout tuber dug out of the rare plant (its own event).
  { name: /^Find a Gout Tuber$/i, description: /^Find a Gout Tuber in Tai Bwo Wannai\.?$/i, event: "tai-bwo-wannai-cleanup:gout-tuber" },
  // MerlinsCrystal: the beehive's bees stinging a player who took wax unprotected (its own event).
  { name: /^Get Stung By Bees$/i, description: /^Get stung by bees at the Beehives?\.?$/i, event: "bees:stung" },
  // EternalTeleportCrystal: a teleport with an elven teleport crystal, on arrival (Demonic Pacts
  // names both: "Use a teleport crystal or eternal teleport crystal").
  { name: /^Use an Elven Teleport Crystal$/i, description: /^Use (?:an Elven Teleport Crystal|a teleport crystal or eternal teleport crystal)\.?$/i, event: "elven-teleport-crystal:teleported" },
  // Pennant: a crystal seed traded for a crystal acorn (his own event; the acorn is also a crystal
  // impling's and the Elven Crystal Chest's, so the source must be his exchange).
  { name: /^Receive a Crystal Acorn from Pennant$/i, description: /^Trade in a Crystal weapon seed, Crystal armour seed, or Crystal tool seed to Pennant for a Crystal acorn\.?$/i, event: "pennant:crystal-acorn", items: () => ["Crystal acorn"] },
];
const CONDITION_IN = (text: string) => /\b(?:in less than|in under|or less|without|solo)\b/i.test(text);

/** The emotes plugin's locked emotes by slot (plugins/interface/data/emotes.json): their names. */
/** The agility shortcuts by their names (plugins/skills/data/agility-shortcuts.json: "Stepping stone (Shilo Village)"). */
const SHORTCUT_NAMES: string[] = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../plugins/skills/data/agility-shortcuts.json"), "utf8")).shortcuts.map((entry: { name?: string }) => entry.name).filter(Boolean);
const EMOTE_LOCKS: Record<string, { name?: string }> = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../plugins/interface/data/emotes.json"), "utf8")).locks;

/** The server's shops (data/definitions/shops.json): name and the names of what they stock. */
let shopList: Array<{ name: string; stock: string[] }> | null = null;
/** An item a shop of that name sells ("TzHaar-Hur-Lek's Ore and Gem Store" is each of its variants): the item and the shops' names. */
function shopItemOf(itemText: string, shopText: string, items: Map<string, string>): { item: string; shops: string[] } | null {
  shopList ??= JSON.parse(fs.readFileSync(path.resolve(__dirname, "../data/definitions/shops.json"), "utf8")).map((shop: any) => ({
    name: String(shop.name), stock: (shop.originalStock ?? []).map((entry: any) => CacheDefinitions.getItem(Number(entry.id))?.name).filter(Boolean),
  }));
  const base = (name: string) => name.replace(/\s*\([^)]*\)$/, "").replace(/\.$/, "").toLowerCase();
  const shops = shopList!.filter((shop) => base(shop.name) === shopText.toLowerCase());
  const wanted = itemNamed(itemText, items);
  if (!shops.length || !wanted) return null;
  const sold = [wanted, `${wanted} (uncharged)`].find((each) => shops.every((shop) => shop.stock.some((stocked) => stocked.toLowerCase() === each.toLowerCase())));
  return sold ? { item: shops[0].stock.find((stocked) => stocked.toLowerCase() === sold.toLowerCase())!, shops: shops.map((shop) => shop.name) } : null;
}

/** The server's prayers by plain name ("protect from melee"), from PrayerHandler's PrayerData keys. */
const PRAYER_NAMES: Map<string, string> = (() => {
  const source = fs.readFileSync(path.resolve(__dirname, "../src/main/typescript/elvarg/game/content/PrayerHandler.ts"), "utf8");
  const names = new Map<string, string>();
  for (const [, key] of source.matchAll(/public static readonly ([A-Z_]+) = new PrayerData/g)) {
    const name = key.toLowerCase().replace(/_/g, " ");
    names.set(name, name.replace(/\b[a-z]/g, (letter) => letter.toUpperCase()).replace(/ Of /g, " of ").replace(/ From /g, " from "));
  }
  return names;
})();

/** A stall by a cache loc's name ("Bakery stall"), or null. */
let stallNames: Map<string, string> | null = null;
function stallNamed(text: string): string | null {
  if (!stallNames) {
    stallNames = new Map();
    const count = CacheDefinitions.getCounts().objects;
    for (let id = 0; id < count; id++) {
      const name = CacheDefinitions.getObject(id)?.name;
      if (typeof name === "string" && /stall$/i.test(name) && !stallNames.has(name.toLowerCase())) stallNames.set(name.toLowerCase(), name);
    }
  }
  return stallNames.get(text.toLowerCase()) ?? null;
}

/** "Mine 5 Tin Ore", "Chop Some Logs", "Cook a Trout", "Fletch 150 Iron Arrows": the count and what is named. */
function countAndSubject(rest: string): { count: number; subject: string } {
  const match = /^(?:(\d[\d,]*)\s+|a |an |the |some |any )?(.+?)(?: (\d+) times)?$/i.exec(rest.trim());
  const count = Number((match?.[1] ?? match?.[3] ?? "1").replace(/,/g, ""));
  return { count, subject: match?.[2] ?? rest };
}

/**
 * The making and gathering verbs, each with the item name forms its subject takes: a fish is caught
 * raw ("Catch a Trout" -> "Raw trout"), the rest are named as made. Whatever skill makes the item,
 * the `produce` kind counts it (docs/leagues.md, Tasks).
 */
const PRODUCE_VERBS: Record<string, string[]> = {
  catch: ["Raw ", ""], snare: [""], chop: [""], mine: [""], cook: ["", "Cooked "], craft: [""], fletch: [""], smelt: [""], smith: [""],
  make: [""], create: [""], brew: [""], clean: [""], cut: [""], spin: [""], ferment: [""],
};

/** The Combat Achievements' monsters by plain name (enum 3970: "Hueycoatl, The" is "hueycoatl"). */
let caMonsterNames: Map<string, string> | null = null;
function caMonsters(): Map<string, string> {
  if (caMonsterNames) return caMonsterNames;
  caMonsterNames = new Map();
  for (const [key, name] of CacheDefinitions.getEnumValues(CA_MONSTER_ENUM)) {
    if (Number(key) <= 0 || typeof name !== "string") continue;
    caMonsterNames.set(name.replace(/, The$/i, "").toLowerCase(), name);
  }
  return caMonsterNames;
}
const CA_MONSTER_ENUM = 3970;
/** The Combat Achievements plugin's NPCs for a monster no NPC is named after (its data/monsters.json `npcs`). */
const CA_MONSTER_NPCS: Record<string, string[]> = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../plugins/achievements/combatachievements/data/monsters.json"), "utf8")).npcs;

/** A diary's name in a task to the diaries plugin's key (plugins/achievements/diaries). */
/** Agility course names as tasks give them (without "Rooftop") -> the agility plugin's course keys. */
const AGILITY_COURSES: Array<[RegExp, string[]]> = [
  [/^al kharid$/, ["alkharid"]],
  [/^ardougne$/, ["ardougne"]],
  [/^barbarian outpost$/, ["barbarian"]],
  [/^canifis$/, ["canifis"]],
  [/^draynor(?: village)?$/, ["draynor"]],
  [/^falador$/, ["falador"]],
  [/^gnome stronghold$/, ["gnome"]],
  [/^pollnivneach$/, ["pollnivneach"]],
  [/^prifddinas$/, ["prifddinas"]],
  [/^rellekka$/, ["rellekka"]],
  [/^seers'? village$/, ["seers"]],
  [/^shayzien basic$/, ["shayzien-basic"]],
  [/^shayzien advanced$/, ["shayzien-advanced"]],
  [/^varrock$/, ["varrock"]],
  [/^werewolf$/, ["werewolf"]],
  [/^wilderness$/, ["wilderness"]],
  [/^ape atoll$/, ["ape-atoll"]],
  [/^colossal wyrm$/, ["wyrm-basic", "wyrm-advanced"]],
];

const DIARIES: Array<[RegExp, string]> = [
  [/^ardougne$/, "ardougne"], [/^desert$/, "desert"], [/^falador$/, "falador"], [/^fremennik$/, "fremennik"],
  [/^kandarin$/, "kandarin"], [/^karamja$/, "karamja"], [/^morytania$/, "morytania"], [/^wilderness$/, "wilderness"],
  [/^varrock$/, "varrock"], [/^lumbridge( (&|and) draynor)?$/, "lumbridge"], [/^western( provinces)?$/, "western"],
  [/^(kourend (&|and) kebos|kebos (&|and) kourend|kourend)$/, "kourend"],
];

/**
 * The league areas a task may name as its place, to the area ids the areas plugin's map uses
 * (plugins/modes/data/league-areas.json; the task list's own area enum numbers Kourend 10, the map 20).
 */
const AREA_PLACES: Array<[RegExp, string]> = [
  [/Varlamore/i, "varlamore"], [/Karamja/i, "karamja"], [/Asgarnia/i, "asgarnia"], [/Kandarin/i, "kandarin"],
  [/Morytania/i, "morytania"], [/Tirannwn/i, "tirannwn"], [/(?:the )?Wilderness/i, "wilderness"],
  [/(?:the )?Fremennik Provinces?/i, "fremennik"], [/(?:the )?(?:Kharidian )?Desert/i, "kharidian_desert"],
  [/(?:Kebos and )?Kourend(?: and Kebos)?/i, "kourend"],
];
const AREA_IDS: Map<string, number> = (() => {
  const areas = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../plugins/modes/data/league-areas.json"), "utf8")).areas;
  return new Map(Object.entries(areas).map(([id, area]: [string, any]) => [area.key, Number(id)]));
})();

/** A trailing league area ("... in the Fremennik Province", "... on Karamja underground"): its map id and the text without it. */
function leagueAreaOf(text: string): { area: number | null; text: string } {
  for (const [pattern, key] of AREA_PLACES) {
    const match = new RegExp(`\\s+(?:anywhere )?(?:in|on|within) (?:the )?(?:${pattern.source})(?: underground)?\\.?$`, "i").exec(text);
    if (match) return { area: AREA_IDS.get(key) ?? null, text: text.slice(0, match.index) };
  }
  return { area: null, text };
}

// ---- named places ---------------------------------------------------------------------------------

/** Tiles [minX, minY, maxX, maxY], inclusive, on every plane. */
type Rect = [number, number, number, number];
/**
 * A place a task names that is no league area: a city, dungeon, guild or island. Its bounds come
 * from one source, each checked against another:
 * - `wikiPolygon`: the Wiki page's own `{{Map|mtype=polygon|...}}` outline, or its square or rectangle;
 * - `slayerArea`: the server's Slayer areas (plugins/skills/data/slayer-areas.json, by name: the
 *   Wiki's location pages, checked against the task monsters' spawns);
 * - `server`: a boundary the server's own content already keeps for it (a plugin's area), restated;
 * - `flood`: the tiles the cache's walls, fences and shores enclose around the Wiki page's map point
 *   (`centre`: the middle of its pins, where they mark the corners; `from` when the point is itself a
 *   wall), its doors and gates shut: a guild's rooms; for an island in open sea (`bbox`) the box
 *   around it, the sea between being no ground;
 *   a fill that reaches `cap` tiles has leaked out and fails the run.
 * - `locLines`: the tiles round the location lines (`{{LocLine}}` / `{{ObjectLocLine}}` pins) of
 *   subject pages whose `location` links the place: the Coal and Mithril rocks pages' "Stonecutter
 *   Outpost" lines are where that outpost's rocks stand, `pad` tiles each way (the player beside one),
 *   or with `square` the whole map squares they are in (Puro-Puro, an area of its own). A place of
 *   this kind is named for its subject ("Stonecutter Outpost rocks"), so the phrase rules never take it
 *   for the whole town: the trigger overlay names it by key, and its bounds are written like any other.
 * Every place must hold one of its page's map points ({{Map}} pins and centres), or, for a page
 * whose points are its entrance only (a dungeon), every spawn of `spawns` (npc-spawns.json,
 * "Name#id").
 */
interface PlaceDef {
  key: string; names: string[]; page: string;
  wikiPolygon?: true; slayerArea?: string; server?: { rects?: Rect[]; polygon?: Array<[number, number]>; except?: Rect[]; from: string }; flood?: { from?: [number, number, number]; centre?: true; cap: number; bbox?: true };
  spawns?: string[];
  /** The page pins only the surface way in to an underground place, so its points can't check the bounds. */
  unpinned?: true;
  locLines?: { pages: string[]; location: string; pad?: number; square?: true };
}
interface Place { name: string; page: string; source: string; rects: Rect[] }
/** A place is at most this many boxes: each is a zone the runtime watches every tick (docs/leagues.md, Tasks). */
const MAX_PLACE_RECTS = 192;

const PLACE_DEFS: PlaceDef[] = [
  // Both Pottery Ovens in the east Civitas workshop share a cache ID with other stations.
  { key: "civitas-pottery-ovens", names: ["Civitas pottery ovens"], page: "Civitas_illa_Fortis", unpinned: true,
    server: { rects: [[1764, 3094, 1764, 3094], [1767, 3094, 1767, 3094]], from: "rev 242 cache placement of the east Civitas workshop ovens" } },
  // Demonic Pacts places only the overlay names. Auburn Valley is the Wiki's outline; the dungeons and
  // Ungael are their map squares; Hosidius and the castle (its south-west tower anvil too) are boxes of ours.
  { key: "auburn-valley", names: ["Auburn Valley"], page: "Auburn_Valley", server: { polygon: [[1384, 3169], [1379, 3174], [1379, 3175], [1378, 3175], [1378, 3177], [1375, 3180], [1353, 3180], [1348, 3185], [1348, 3196], [1344, 3200], [1344, 3297], [1333, 3312], [1333, 3322], [1325, 3330], [1325, 3333], [1330, 3338], [1330, 3348], [1340, 3348], [1348, 3356], [1348, 3380], [1380, 3412], [1400, 3412], [1418, 3394], [1480, 3364], [1513, 3364], [1529, 3348], [1529, 3326], [1525, 3326], [1511, 3319], [1504, 3312], [1484, 3312], [1468, 3304], [1460, 3296], [1460, 3292], [1448, 3286], [1421, 3286], [1421, 3286], [1421, 3275], [1411, 3270], [1402, 3270], [1402, 3268], [1401, 3267], [1401, 3266], [1400, 3266], [1400, 3263], [1399, 3262], [1399, 3259], [1411, 3253], [1411, 3250], [1402, 3241], [1402, 3226], [1413, 3215], [1413, 3198]], except: [[1336, 3330, 1452, 3400]], from: "the Wiki's highlighted area, less Auburnvale (a box round its location pins)" } },
  { key: "deep-wilderness-dungeon", unpinned: true, names: ["Deep Wilderness Dungeon"], page: "Deep_Wilderness_Dungeon", server: { rects: [[3008, 10304, 3071, 10367]], from: "the dungeon's map square" } },
  { key: "wilderness-god-wars-dungeon", unpinned: true, names: ["Wilderness God Wars Dungeon"], page: "Wilderness_God_Wars_Dungeon", server: { rects: [[3008, 10112, 3071, 10175]], from: "the dungeon's map square" } },
  { key: "ungael", names: ["Ungael"], page: "Ungael", server: { rects: [[2240, 4032, 2303, 4095]], from: "the island's map square" } },
  { key: "hosidius", names: ["Hosidius"], page: "Hosidius", server: { rects: [[1664, 3456, 1855, 3647]], from: "a box round the town and its altars" } },
  { key: "kourend-castle", names: ["Kourend Castle"], page: "Kourend_Castle", server: { rects: [[1590, 3645, 1660, 3700]], from: "a box round the castle and its south-west anvil" } },
  // The Wiki's own outlines.
  // The Resource Area's pins are its fence's corners.
  { key: "resource-area", names: ["Wilderness Resource Area", "Resource Area"], page: "Resource_Area", flood: { centre: true, cap: 600 } },
  { key: "ranging-guild", names: ["Ranging Guild"], page: "Ranging_Guild", wikiPolygon: true },
  { key: "wizards-guild", names: ["Wizards' Guild"], page: "Wizards'_Guild", wikiPolygon: true },
  { key: "woodcutting-guild", names: ["Woodcutting Guild"], page: "Woodcutting_Guild", wikiPolygon: true },
  { key: "warriors-guild", names: ["Warriors' Guild", "Warriors Guild"], page: "Warriors'_Guild", wikiPolygon: true },
  { key: "hardwood-grove", names: ["Tai Bwo Wannai Hardwood Grove", "Hardwood Grove in Tai Bwo Wannai", "Hardwood Grove"], page: "Hardwood_Grove", wikiPolygon: true },
  { key: "falador", names: ["Falador"], page: "Falador", wikiPolygon: true },
  // A town's bank, its own page's outline, square or rectangle (Nardah bank's booths and the tiles before them).
  { key: "mount-quidamortem-bank", names: ["Mount Quidamortem bank"], page: "Mount_Quidamortem_bank", wikiPolygon: true },
  { key: "jatizso-bank", names: ["Jatizso bank"], page: "Jatizso_bank", wikiPolygon: true },
  { key: "nardah-bank", names: ["Nardah bank"], page: "Nardah_bank", wikiPolygon: true },
  { key: "lletya-bank", names: ["Lletya bank"], page: "Lletya_bank", wikiPolygon: true },
  { key: "neitiznot-bank", names: ["Neitiznot bank"], page: "Neitiznot_bank", wikiPolygon: true },
  // The Fortis Colosseum's lobby, under the Colosseum, round its bank chest (the Bank chest page's
  // pin for it, 1805,9501, in its wall: the box round the lobby holds it).
  { key: "fortis-colosseum-lobby", names: ["Fortis Colosseum lobby", "Fortis Colosseum bank"], page: "Bank_chest", flood: { from: [1805, 9502, 0], cap: 1500, bbox: true } },
  // The server's Slayer areas.
  { key: "taverley-dungeon", names: ["Taverley Dungeon"], page: "Taverley_Dungeon", slayerArea: "Taverley Dungeon" },
  { key: "brimhaven-dungeon", names: ["Brimhaven Dungeon"], page: "Brimhaven_Dungeon", slayerArea: "Brimhaven Dungeon", spawns: ["Wild dog#112", "Steel dragon#275"] },
  // The cache's walls around the Wiki's point.
  { key: "crafting-guild", names: ["Crafting Guild"], page: "Crafting_Guild", flood: { cap: 400 } },
  { key: "farming-guild", names: ["Farming Guild"], page: "Farming_Guild", flood: { cap: 1500 } },
  { key: "cooks-guild", names: ["Cooks' Guild"], page: "Cooks'_Guild", wikiPolygon: true },
  { key: "lumbridge-castle", names: ["Lumbridge Castle"], page: "Lumbridge_Castle", wikiPolygon: true },
  // "Use the Northern Staircase in Lumbridge Castle": the ground floor round the staircase at 3204,3229 (the other is at 3204,3207).
  { key: "lumbridge-castle-north-stairs", names: ["Lumbridge Castle north staircase"], page: "Lumbridge_Castle", server: { rects: [[3201, 3224, 3210, 3234]], from: "the ground round the north staircase in the cache's map" } },
  { key: "myths-guild", names: ["Myths' Guild"], page: "Myths'_Guild", flood: { from: [2457, 2848, 0], cap: 800 } },
  { key: "tree-gnome-stronghold", names: ["Tree Gnome Stronghold"], page: "Tree_Gnome_Stronghold", flood: { cap: 12000 } },
  { key: "tree-gnome-village", names: ["Tree Gnome Village"], page: "Tree_Gnome_Village_(location)", flood: { cap: 3000 } },
  { key: "darkmeyer-city", names: ["Darkmeyer"], page: "Darkmeyer", flood: { cap: 3000 } },
  { key: "necropolis", names: ["Necropolis"], page: "Necropolis", flood: { cap: 3000 } },
  { key: "sophanem", names: ["Sophanem"], page: "Sophanem", flood: { cap: 3000 } },
  { key: "piscatoris-fishing-colony", names: ["Piscatoris Fishing Colony"], page: "Piscatoris_Fishing_Colony", flood: { cap: 3000 } },
  { key: "fire-altar", names: ["Fire Altar"], page: "Fire_Altar", flood: { cap: 1000 } },
  { key: "cosmic-altar", names: ["Cosmic Altar in Zanaris", "Cosmic Altar"], page: "Cosmic_Altar", flood: { cap: 1000 } },
  { key: "keldagrim", names: ["Keldagrim"], page: "Keldagrim", server: { rects: [[2790, 10100, 2940, 10215]], from: "the Keldagrim plugin's city zone" } },
  { key: "port-phasmatys", names: ["Port Phasmatys"], page: "Port_Phasmatys", flood: { cap: 3000 } },
  { key: "lunar-isle", names: ["Lunar Isle"], page: "Lunar_Isle", flood: { cap: 8000, bbox: true } },
  // Waterbirth Island: the page's pin is a wall, so the island round a floor tile beside it (its box
  // holds the snape grass a capture picked up at 2553,3754).
  { key: "waterbirth-island", names: ["Waterbirth Island"], page: "Waterbirth_Island", flood: { from: [2523, 3740, 0], cap: 3000, bbox: true } },
  { key: "slepe", names: ["Slepe"], page: "Slepe", slayerArea: "Slepe" },
  { key: "harmony-island", names: ["Harmony Island"], page: "Harmony_Island", flood: { cap: 3000, bbox: true } },
  { key: "mos-le-harmless", names: ["Mos Le'Harmless"], page: "Mos_Le'Harmless", flood: { cap: 15000, bbox: true } },
  { key: "ferox-enclave", names: ["Ferox Enclave"], page: "Ferox_Enclave", server: { polygon: require(path.resolve(__dirname, "../plugins/areas/ferox/Bounds.FeroxEnclave")).BOUNDARY, from: "the FeroxEnclave plugin's outline" } },
  // The Kualti Headquarters Barracks underground (Varlamore): the guards inside, round the page's pin.
  { key: "kualti-headquarters-barracks", names: ["Kualti Headquarters Barracks"], page: "Kualti_Headquarters_Barracks", flood: { from: [1641, 9570, 0], cap: 600 } },
  // The Kastori basement (Varlamore): the imp room, round the Imp page's own basement pins.
  { key: "kastori-basement", names: ["Kastori basement"], page: "Imp", flood: { from: [1381, 9451, 0], cap: 300 } },
  // The Dagannoth Kings' two lairs in the Waterbirth Island Dungeon (the plugin's own boxes).
  { key: "waterbirth-island-dungeon", names: ["Waterbirth Island Dungeon"], page: "Waterbirth_Island_Dungeon", server: { rects: [[2894, 4430, 2932, 4470], [2894, 4366, 2932, 4406]], from: "the DagannothKings plugin's lairs" }, spawns: ["Dagannoth Rex#2267", "Dagannoth Prime#2266", "Dagannoth Supreme#2265"] },
  // The Karuulm Slayer Dungeon (Kourend): the server's Slayer area; its page has no map point, so the
  // regular Hydra's spawns stand for its bounds.
  { key: "karuulm-slayer-dungeon", names: ["Karuulm Slayer Dungeon"], page: "Karuulm_Slayer_Dungeon", slayerArea: "Karuulm Slayer Dungeon", spawns: ["Hydra#8609"] },
  // The cache's walls around the Wiki's point: Tirannwn's Lletya (its fruit tree patch inside), the
  // city Prifddinas (the crystal tree patch, the house portal and the altar inside), and Kandarin's
  // Catherby (its farming patches and bank).
  { key: "lletya", names: ["Lletya"], page: "Lletya", flood: { cap: 20000 } },
  { key: "prifddinas", names: ["Prifddinas"], page: "Prifddinas", server: { rects: [[3207, 6024, 3320, 6138]], from: "the city's own walls (the crystal patch, the house portal and the altar inside)" } },
  { key: "catherby", names: ["Catherby"], page: "Catherby", server: { rects: [[2800, 3400, 2880, 3470]], from: "the Catherby farming area" } },
  // Marcellus's hardwood patch: the Wiki's own square (mtype=square|r=5), its mahogany tree inside.
  { key: "marcellus", names: ["Marcellus's Patch", "Marcellus's patch", "Marcellus"], page: "Marcellus", wikiPolygon: true },
  // The Mage Arena bank cave (deep Wilderness, reached by the lever): the page's pin is the surface
  // building; the room itself is the cave, where Gundai the banker stands among the crates.
  { key: "mage-arena-bank", names: ["Mage Arena bank", "Mage Arena"], page: "Mage_Arena_bank", server: { rects: [[2526, 4705, 2546, 4730]], from: "the Mage Arena bank cave's room" }, spawns: ["Gundai#1600"] },
  // The Port Sarim jail's cells (its prisoners), and the ground round the Colossal Wyrm's remains in the
  // Avium Savannah (the Wiki's pin at 1640,2921; the box's size is ours).
  { key: "port-sarim-jail", names: ["Port Sarim Jail"], page: "Wormbrain", server: { rects: [[3009, 3178, 3020, 3197]], from: "the jail's cells, round their spawns" } },
  { key: "colossal-wyrm-remains", names: ["Colossal Wyrm Remains"], page: "Colossal_Wyrm_Remains", server: { rects: [[1625, 2906, 1655, 2936]], from: "fifteen tiles round the page's pin" } },
  // "Pray at the Southern / Western Chaos Temple": the Wiki's Chaos Temple (Wilderness) (level 12; its page pins 3240,3608, so a
  // box of ours round it) and Chaos Temple (church) (level 38, west of the Lava Maze; its outline).
  { key: "southern-chaos-temple", names: ["Southern Chaos Temple"], page: "Chaos_Temple_(Wilderness)", server: { rects: [[3232, 3600, 3248, 3616]], from: "eight tiles round the page's pin" } },
  { key: "western-chaos-temple", names: ["Western Chaos Temple"], page: "Chaos_Temple_(church)", wikiPolygon: true },
  // "Get your revenge against a Dark Wizard, south of Varrock": the dark wizards at the Varrock stone circle (the Wiki's
  // spawn table, 3223-3232 x 3363-3374), a few tiles round them; the other dark wizards are elsewhere.
  { key: "varrock-stone-circle", names: ["Varrock stone circle"], page: "Dark_wizard", server: { rects: [[3217, 3357, 3238, 3380]], from: "a few tiles round the dark wizards' spawns at the stone circle" }, spawns: ["Dark wizard#5086"] },
  // Leagues IV's "Enter Zanaris", "Enter the Kalphite Lair" and the Wizards' Tower's lesser demon: Zanaris is
  // the map square block round the page's pin, the lair the server's Slayer area, the tower a box round it
  // (its cage demon is on the top floor; no other lesser demon stands in the box).
  { key: "zanaris", names: ["Zanaris"], page: "Zanaris", server: { rects: [[2368, 4352, 2495, 4479]], from: "the map squares round the page's pin" } },
  { key: "kalphite-lair", unpinned: true, names: ["Kalphite Lair"], page: "Kalphite_Lair", slayerArea: "Kalphite Lair" },
  { key: "wizards-tower", names: ["Wizards' Tower"], page: "Wizards'_Tower", server: { rects: [[3100, 3150, 3120, 3170]], from: "a box round the tower" } },
  // Lumbridge's tree patch (Leagues IV's "Check a grown Magic Tree in Lumbridge"): the Wiki's Tree patch table pins it
  // at 3193,3231 (a square of radius 2.5); the box is eight tiles round it.
  { key: "lumbridge-tree-patch", names: ["Lumbridge tree patch"], page: "Tree_patch/Patches", server: { rects: [[3185, 3223, 3201, 3239]], from: "eight tiles round the Wiki's pin for the patch" } },
  // "Chop a log from a potato tree": the two trees the Wiki's Raging Echoes guide pins in potato fields, the Lonely tree
  // (3147,3273) and the Oak tree (3259,3300); three tiles round each, for the woodcutter beside it (ours).
  { key: "potato-trees", names: ["Potato field trees"], page: "Guide:Raging_Echoes_League/Varlamore_First_Region", server: { rects: [[3144, 3270, 3150, 3276], [3256, 3297, 3262, 3303]], from: "three tiles round the two trees the Wiki's guide pins (3147,3273 and 3259,3300)" } },
  // The Citharede Abbey (the Giants' Plateau, east of Al Kharid): the abbey and its cabbage field
  // round the page's own pin (it has no polygon).
  { key: "citharede-abbey", names: ["Citharede Abbey"], page: "Citharede_Abbey", server: { rects: [[3402, 3171, 3423, 3188]], from: "the abbey and its cabbage field" } },
  // Subjects' location lines (issue 6108's follow-ups): where the task's rocks, trees, sand pits and
  // bank chest stand, three tiles round each pin, and Puro-Puro's map square. Three, not two: a pin is
  // its object's south-west tile, and a 3x3 one (Shayzien's yews) has its north and east sides three off;
  // the Sunset Coast pit's pin is a tile south of the pit (the cache's 1519,3001).
  // "Mine 5 gem rocks in a row without failing in Shilo Village": the Gem rocks page's Shilo Village mine pins (surface and underground); the Wiki also lists gem rocks in Lunar Isle's mine and on The Onyx Crest.
  { key: "shilo-village-gem-rocks", names: ["Shilo Village gem rocks"], page: "Gem_rocks", locLines: { pages: ["Gem_rocks"], location: "Shilo Village mine", pad: 3 } },
  { key: "stonecutter-outpost-rocks", names: ["Stonecutter Outpost rocks"], page: "Coal_rocks", locLines: { pages: ["Coal_rocks", "Mithril_rocks"], location: "Stonecutter Outpost", pad: 3 } },
  // Approximate the peninsula around the Wiki's rainforest, Tal Teklan and Kastori pins.
  // Keep the cut across the channel north of Aldarin, east of the mainland's lowest trees.
  { key: "tlati-rainforest-trees", names: ["Tlati Rainforest trees"], page: "Tlati_Rainforest",
    server: { rects: [[1216, 3000, 1399, 3167], [1248, 2960, 1383, 2999], [1248, 3168, 1383, 3199]],
      except: [[1308, 2960, 1399, 3007], [1344, 3180, 1383, 3199], [1375, 3168, 1383, 3179]],
      from: "approximate surface peninsula around the Wiki map pins for Tlati Rainforest, Tal Teklan and Kastori, trimmed at the Aldarin channel and Auburn Valley" } },
  { key: "shayzien-yew-trees", names: ["Shayzien yew trees"], page: "Yew_tree", locLines: { pages: ["Yew_tree"], location: "Shayzien", pad: 3 } },
  { key: "forsaken-tower-magic-trees", names: ["Forsaken Tower magic trees"], page: "Magic_tree", locLines: { pages: ["Magic_tree"], location: "The Forsaken Tower (location)", pad: 3 } },
  { key: "rellekka-sand-pit", names: ["Rellekka sand pit"], page: "Sand_pit", locLines: { pages: ["Sand_pit"], location: "Rellekka", pad: 3 } },
  { key: "sunset-coast-sand-pit", names: ["Sunset Coast sand pit"], page: "Sand_pit", locLines: { pages: ["Sand_pit"], location: "Sunset Coast", pad: 3 } },
  { key: "lands-end-bank-chest", names: ["Land's End bank chest"], page: "Bank_chest", locLines: { pages: ["Bank_chest"], location: "Land's End", pad: 3 } },
  { key: "puro-puro", names: ["Puro-Puro"], page: "Baby_impling", locLines: { pages: ["Baby_impling"], location: "Puro Puro", square: true } },
];

/** The places' saved Wiki pages (`--from <dir>/places`, `--save`), read before the triggers are derived. */
const placePages = new Map<string, string>();
/** The places' bounds by key, filled by `resolvePlaces`; only the places a trigger names are written. */
const places = new Map<string, Place>();

/** Every {{Map}} point on a page: its pins ("x,y" and "x:y" arguments) and its centre (x=, y=; "x:3008,y:3150"), then its location lines' pins. */
function mapPoints(wikitext: string): Array<[number, number]> {
  const points: Array<[number, number]> = [];
  for (const [call] of wikitext.matchAll(/\{\{Map\|[^{}]*\}\}/g)) {
    const args = call.slice(6, -2).split("|").map((arg) => arg.trim());
    const x = args.find((arg) => /^x\s*=/.test(arg)), y = args.find((arg) => /^y\s*=/.test(arg));
    if (x && y) points.push([Math.floor(Number(x.split("=")[1])), Math.floor(Number(y.split("=")[1]))]);
    for (const arg of args) {
      const pair = /^(?:x:)?(\d{3,5})(?:\.\d+)?\s*[,:]\s*(?:y:)?(\d{3,5})(?:\.\d+)?$/.exec(arg);
      if (pair) points.push([Number(pair[1]), Number(pair[2])]);
    }
  }
  // Then the pins of its location lines ({{ObjectLocLine|...|x:1805,y:9501}}: where each copy of an
  // object stands, the Bank chest page's chests).
  const lines = wikitext.replace(/\{\{((?:Object)?LocLine)[ \t]*\r?\n/g, "{{$1");
  for (const args of ["ObjectLocLine", "LocLine"].flatMap((template) => templateCalls(lines, template))) {
    for (const arg of args) {
      const pair = /^\s*x:(\d{3,5}),y:(\d{3,5})\s*$/.exec(arg);
      if (pair) points.push([Number(pair[1]), Number(pair[2])]);
    }
  }
  return points;
}

/**
 * The pins of a page's location lines whose `location` links `location` (`[[Stonecutter Outpost]]`,
 * `North [[Tlati Rainforest]]`, `[[The Forsaken Tower (location)]]`).
 */
function locationPins(wikitext: string, location: string): Array<[number, number]> {
  const lines = wikitext.replace(/\{\{((?:Object)?LocLine)[ \t]*\r?\n/g, "{{$1");
  const pins: Array<[number, number]> = [];
  for (const args of ["ObjectLocLine", "LocLine"].flatMap((template) => templateCalls(lines, template))) {
    const where = args.find((arg) => /^\s*location\s*=/.test(arg)) ?? "";
    const links = [...where.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)].map((link) => link[1].trim().toLowerCase());
    if (!links.includes(location.toLowerCase())) continue;
    // Pins as "x:1805,y:9501" or a bare "1486,3598".
    for (const arg of args) {
      const pair = /^\s*(?:x:)?(\d{3,5}),(?:y:)?(\d{3,5})\s*$/.exec(arg);
      if (pair) pins.push([Number(pair[1]), Number(pair[2])]);
    }
  }
  return pins;
}

/** The page's polygon outline (`{{Map|...|mtype=polygon|x,y|...}}`), its vertices in order. */
function mapPolygon(wikitext: string): Array<[number, number]> | null {
  for (const [call] of wikitext.matchAll(/\{\{Map\|[^{}]*\}\}/g)) {
    const args = call.slice(6, -2).split("|").map((arg) => arg.trim());
    if (/mtype\s*=\s*polygon/.test(call)) {
      const vertices = args.map((arg) => /^(\d{3,5}),(\d{3,5})$/.exec(arg)).filter(Boolean).map((m) => [Number(m![1]), Number(m![2])] as [number, number]);
      if (vertices.length >= 3) return vertices;
    }
    // A square ("mtype=square|r=5", around x=, y=) or rectangle ("mtype=rectangle|rectX=6|rectY=4|2337,3807"):
    // its corners as Module:Map draws them, half the side each way of the point (an odd side one more
    // to the east or north).
    const shape = /mtype\s*=\s*(square|rectangle)\b/.exec(call)?.[1];
    if (shape) {
      const value = (name: string) => args.find((arg) => new RegExp(`^${name}\\s*=`).test(arg))?.split("=")[1].trim();
      const point = args.map((arg) => /^(\d{3,5}),(\d{3,5})$/.exec(arg)).find(Boolean);
      const [x, y] = point ? [Number(point[1]), Number(point[2])] : [Number(value("x")), Number(value("y"))];
      const r = value("r") === undefined ? undefined : Number(value("r"));
      const [rectX, rectY] = [Number(value("rectX") ?? 20), Number(value("rectY") ?? 20)];
      if (!Number.isInteger(x) || !Number.isInteger(y) || (r !== undefined && !Number.isInteger(r))) continue;
      const [halfX, halfY] = r !== undefined ? [r, r] : [Math.floor(rectX / 2), Math.floor(rectY / 2)];
      const [east, north] = [x + halfX + (r === undefined && rectX % 2 > 0 ? 1 : 0), y + halfY + (r === undefined && rectY % 2 > 0 ? 1 : 0)];
      return [[x - halfX, y - halfY], [x - halfX, north], [east, north], [east, y - halfY]];
    }
  }
  return null;
}

/** A tile in a place: in one of its boxes. */
function placeHolds(place: Place, x: number, y: number): boolean {
  return place.rects.some(([minX, minY, maxX, maxY]) => x >= minX && x <= maxX && y >= minY && y <= maxY);
}

/** A box less another: up to four boxes. */
function withoutRect(rect: Rect, other: Rect): Rect[] {
  const [minX, minY, maxX, maxY] = rect, [oMinX, oMinY, oMaxX, oMaxY] = other;
  if (oMinX > maxX || oMaxX < minX || oMinY > maxY || oMaxY < minY) return [rect];
  const parts: Rect[] = [];
  if (oMinY > minY) parts.push([minX, minY, maxX, oMinY - 1]);
  if (oMaxY < maxY) parts.push([minX, oMaxY + 1, maxX, maxY]);
  const [midMinY, midMaxY] = [Math.max(minY, oMinY), Math.min(maxY, oMaxY)];
  if (oMinX > minX) parts.push([minX, midMinY, oMinX - 1, midMaxY]);
  if (oMaxX < maxX) parts.push([oMaxX + 1, midMinY, maxX, midMaxY]);
  return parts;
}

/** The tiles whose centre an outline holds, as row runs merged into boxes. */
function polygonRects(polygon: Array<[number, number]>): Rect[] {
  const inside = (x: number, y: number) => {
    let odd = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [xi, yi] = polygon[i], [xj, yj] = polygon[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
    }
    return odd;
  };
  const xs = polygon.map(([x]) => x), ys = polygon.map(([, y]) => y);
  const tiles: number[] = [];
  for (let y = Math.min(...ys); y <= Math.max(...ys); y++) for (let x = Math.min(...xs); x <= Math.max(...xs); x++) if (inside(x + 0.5, y + 0.5)) tiles.push(x * 65536 + y);
  return tileRects(tiles);
}

/** Tiles (x * 65536 + y) as row runs, each merged with the run of the same span below it. */
function tileRects(tiles: Iterable<number>): Rect[] {
  const rows = new Map<number, number[]>();
  for (const tile of tiles) { const x = Math.floor(tile / 65536), y = tile % 65536; (rows.get(y) ?? rows.set(y, []).get(y)!).push(x); }
  const rects: Rect[] = [];
  for (const [y, xs] of [...rows.entries()].sort((a, b) => a[0] - b[0])) {
    xs.sort((a, b) => a - b);
    for (let i = 0; i < xs.length;) {
      let j = i;
      while (j + 1 < xs.length && xs[j + 1] === xs[j] + 1) j++;
      const above = rects.find((rect) => rect[0] === xs[i] && rect[2] === xs[j] && rect[3] === y - 1);
      if (above) above[3] = y; else rects.push([xs[i], y, xs[j], y]);
      i = j + 1;
    }
  }
  return rects;
}

let collisionReady = false;
/** The tiles the cache's collision encloses around a start tile, as row runs merged into boxes. */
function floodRects(start: [number, number, number], cap: number, key: string, bbox = false): Rect[] {
  // Loaded here: the collision map is only needed for a flood-filled place.
  const { RegionManager } = require("../src/main/typescript/elvarg/game/collision/RegionManager");
  if (!collisionReady) { RegionManager.init(); collisionReady = true; }
  const loaded = new Set<number>();
  const load = (x: number, y: number) => { const square = (x >> 6) * 256 + (y >> 6); if (!loaded.has(square)) { loaded.add(square); RegionManager.loadMapFiles(x, y); } };
  const [x0, y0, z] = start;
  const seen = new Set<number>([x0 * 65536 + y0]);
  const queue: Array<[number, number]> = [[x0, y0]];
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head];
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      const nx = x + dx, ny = y + dy;
      if (seen.has(nx * 65536 + ny)) continue;
      load(x, y); load(nx, ny);
      if (!RegionManager.canMove(x, y, nx, ny, z, 1, 1, null)) continue;
      seen.add(nx * 65536 + ny);
      queue.push([nx, ny]);
      if (seen.size > cap) throw new Error(`place ${key}: the flood from ${start.join(",")} passed ${cap} tiles; it is not enclosed`);
    }
  }
  if (seen.size < 2) throw new Error(`place ${key}: the flood start ${start.join(",")} is a wall`);
  const xs = [...seen].map((tile) => Math.floor(tile / 65536)), ys = [...seen].map((tile) => tile % 65536);
  const [minX, minY, maxX, maxY] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  if (bbox) return [[minX, minY, maxX, maxY]];
  // With what the fill surrounds (a table, a tree, a rock: tiles no one stands on, inside all the
  // same): every tile of the box no path from outside it reaches without crossing the fill.
  const outside = new Set<number>();
  const edge: Array<[number, number]> = [];
  for (let x = minX - 1; x <= maxX + 1; x++) edge.push([x, minY - 1], [x, maxY + 1]);
  for (let y = minY; y <= maxY; y++) edge.push([minX - 1, y], [maxX + 1, y]);
  for (const [x, y] of edge) outside.add(x * 65536 + y);
  for (let head = 0; head < edge.length; head++) {
    const [x, y] = edge[head];
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      const nx = x + dx, ny = y + dy, tile = nx * 65536 + ny;
      if (nx < minX || nx > maxX || ny < minY || ny > maxY || outside.has(tile) || seen.has(tile)) continue;
      outside.add(tile);
      edge.push([nx, ny]);
    }
  }
  const enclosed: number[] = [];
  for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++) if (!outside.has(x * 65536 + y)) enclosed.push(x * 65536 + y);
  return tileRects(enclosed);
}

/** The spawns (npc-spawns.json) of "Name#id": [x, y]. */
let spawnList: Array<{ name: string; id: number; x: number; y: number }> | null = null;
function spawnsOf(spec: string): Array<[number, number]> {
  spawnList ??= JSON.parse(fs.readFileSync(path.resolve(__dirname, "../data/definitions/npc-spawns.json"), "utf8"));
  const [name, id] = spec.split("#");
  return spawnList!.filter((spawn) => spawn.name === name && spawn.id === Number(id)).map((spawn) => [spawn.x, spawn.y]);
}

/** Every place's bounds from its source, each checked against its page's map points or its spawns. */
function resolvePlaces() {
  const slayerAreas = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../plugins/skills/data/slayer-areas.json"), "utf8")).areas;
  for (const def of PLACE_DEFS) {
    const wikitext = placePages.get(def.page);
    if (wikitext === undefined) throw new Error(`place ${def.key}: no page ${def.page}`);
    const points = mapPoints(wikitext);
    const place: Place = { name: def.names[0], page: def.page, source: "", rects: [] };
    if (def.wikiPolygon) {
      const polygon = mapPolygon(wikitext);
      if (!polygon) throw new Error(`place ${def.key}: ${def.page} has no polygon`);
      Object.assign(place, { rects: polygonRects(polygon), source: "the Wiki's outline" });
    } else if (def.slayerArea) {
      const area = Object.values(slayerAreas).find((each: any) => each.name === def.slayerArea) as { boxes: number[][] } | undefined;
      if (!area?.boxes?.length) throw new Error(`place ${def.key}: no Slayer area ${def.slayerArea}`);
      // Less any other area's box that overlaps it (the Ogre Enclave's east edge in the Brimhaven
      // Dungeon's box): no tile is two places.
      const others = Object.values(slayerAreas).filter((each: any) => each !== area).flatMap((each: any) => each.boxes ?? []) as Rect[];
      const rects = others.reduce((kept: Rect[], other) => kept.flatMap((rect) => withoutRect(rect, other)), area.boxes.map(([minX, minY, maxX, maxY]) => [minX, minY, maxX, maxY] as Rect));
      Object.assign(place, { rects, source: `Slayer area ${def.slayerArea}` });
    } else if (def.server) {
      const rects = (def.server.except ?? []).reduce((kept: Rect[], other) => kept.flatMap((rect) => withoutRect(rect, other)), def.server.rects ?? polygonRects(def.server.polygon!));
      Object.assign(place, { rects, source: def.server.from });
    } else if (def.locLines) {
      const pins = def.locLines.pages.flatMap((page) => locationPins(placePages.get(page) ?? "", def.locLines!.location));
      if (!pins.length) throw new Error(`place ${def.key}: no location line of ${def.locLines.location} on ${def.locLines.pages.join(", ")}`);
      const pad = def.locLines.pad ?? 0;
      const boxes = pins.map(([x, y]): Rect => (def.locLines!.square ? [x & ~63, y & ~63, (x & ~63) + 63, (y & ~63) + 63] : [x - pad, y - pad, x + pad, y + pad]));
      const rects = [...new Map(boxes.map((box) => [box.join(","), box])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      Object.assign(place, { rects, source: `${def.locLines.pages.join(" and ")}'s ${def.locLines.location} location lines${def.locLines.square ? ", their map squares" : `, ${pad} tiles round each`}` });
    } else if (def.flood) {
      const middle = (axis: 0 | 1) => Math.floor(points.reduce((sum, point) => sum + point[axis], 0) / points.length);
      const from = def.flood.from ?? (!points.length ? null : def.flood.centre ? [middle(0), middle(1), 0] as [number, number, number] : [points[0][0], points[0][1], 0] as [number, number, number]);
      if (!from) throw new Error(`place ${def.key}: no map point to flood from`);
      // A start of our own only beside the page's point, where that is a wall.
      if (def.flood.from && !points.some(([x, y]) => Math.abs(x - from[0]) <= 3 && Math.abs(y - from[1]) <= 3)) throw new Error(`place ${def.key}: ${from.join(",")} is not by the page's point`);
      Object.assign(place, { rects: floodRects(from, def.flood.cap, def.key, def.flood.bbox), source: def.flood.bbox ? `the box round the walls and shores around ${from.join(",")}` : `the cache's walls around ${from.join(",")}` });
    }
    if (def.spawns) {
      for (const spec of def.spawns) {
        const tiles = spawnsOf(spec);
        if (!tiles.length) throw new Error(`place ${def.key}: no spawns of ${spec}`);
        const out = tiles.find(([x, y]) => !placeHolds(place, x, y));
        if (out) throw new Error(`place ${def.key}: ${spec} spawns at ${out.join(",")}, outside it`);
      }
    } else if (!def.locLines && !def.unpinned && !points.some(([x, y]) => placeHolds(place, x, y))) {
      // (A location-line place is built round its own pins, so it holds them by construction.)
      throw new Error(`place ${def.key}: none of ${def.page}'s map points (${points.map((p) => p.join(",")).join(" ") || "none"}) is inside it`);
    }
    if (!place.rects.length || place.rects.length > MAX_PLACE_RECTS) throw new Error(`place ${def.key}: ${place.rects.length} boxes (1 to ${MAX_PLACE_RECTS})`);
    places.set(def.key, place);
  }
}

/** A trailing place ("... in the Karuulm Slayer Dungeon", "at the Slayer Tower"): its key and the text without it. */
function placeOf(text: string): { place: string | null; text: string } {
  for (const def of PLACE_DEFS) {
    for (const name of def.names) {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const match = new RegExp(`\\s+(?:in|at|inside|within|on|from|around) (?:the )?${escaped}(?: \\(location\\))?(?=(?: \\d+ times)?\\.?$)`, "i").exec(text);
      if (match) return { place: def.key, text: text.slice(0, match.index) + text.slice(match.index + match[0].length) };
    }
  }
  return { place: null, text };
}

/** The place a whole name is ("the Crafting Guild", "Ferox Enclave"), or null. */
function placeNamed(text: string): string | null {
  const plainText = text.trim().replace(/^the /i, "").replace(/ \(location\)$/i, "").toLowerCase();
  return PLACE_DEFS.find((each) => each.names.some((name) => name.toLowerCase() === plainText))?.key ?? null;
}

/**
 * What a description says that is only the deed itself, not a condition: "whilst fishing" after a
 * catch, "from Essence at the Fire Altar" after a rune crafted (a rune is only crafted at its altar,
 * a Lava rune at the Fire Altar).
 */
function withoutRestatement(name: string, description: string): string {
  let text = description.replace(/\s+(?:whilst|while) fishing(?=\.?$)/i, "");
  if (/^Craft .*\bRunes?\b/i.test(name)) text = text.replace(/\s+(?:from Essence\s+)?at the [A-Za-z]+ Altar(?: \((?:Kourend|Zanaris)\))?(?=\.?$)/i, "");
  // Where something worn comes from ("Equip Amy's Saw from Mahogany Homes", "a Pearl fishing rod,
  // purchased from Alry on Molch Island", "a Golden tench, caught by aerial fishing"): no condition
  // on wearing it.
  // "Make an anti-venom potion 100 times at any dosage": a potion counts by its name, whatever its doses.
  text = text.replace(/ at any dosage(?=\.?$)/i, "");
  // "Successfully cut a red topaz": the deed is the success.
  text = text.replace(/^Successfully ([a-z])/, (_all, letter: string) => letter.toUpperCase());
  // "Help the Shayzien house by dealing with 150 Lizardmen shaman": the kills, the house's only the reason.
  text = text.replace(/^Help the [A-Z][a-z]+ [Hh]ouse by dealing with /, "Defeat ");
  // "Chop 75 Magic Logs from Magic Trees": the tree its logs come from.
  if (/^Chop /i.test(name)) text = text.replace(/ from (?:an? )?([A-Za-z]+) [Tt]rees?(?=\.?$)/, (all, kind: string) => (new RegExp(`\\b${kind}\\b`, "i").test(name) ? "" : all));
  if (/^Equip /i.test(name)) text = text.replace(/(?:,\s*(?:purchased|bought|rewarded|caught|obtained|won)\b[^.]*| (?:purchased |bought |rewarded |obtained )?from (?:the )?[A-Z][^.,]*)(?=\.?$)/, "");
  return text;
}

/** A potion by its name without doses ("Attack potion" for "Attack potion(3)"), or null. */
function potionNamed(text: string, items: Map<string, string>): string | null {
  // "Extended Antifire Potion", "Anti-venom+ Potions": the potion's own name has no "potion" in it.
  const base = text.replace(/,/g, "").trim();
  const named = potionNamedAs(base, items);
  return named ?? (/ potions?$/i.test(base) ? potionNamedAs(base.replace(/ potions?$/i, ""), items) : null);
}

function potionNamedAs(base: string, items: Map<string, string>): string | null {
  for (const form of [...new Set([...singulars(base), base])]) {
    for (const dose of ["(4)", "(3)", "(2)", "(1)"]) {
      const item = items.get(`${form}${dose}`.toLowerCase());
      if (item) return item.replace(/\(\d\)$/, "");
    }
  }
  return null;
}

/** The combat levels of the cache NPCs of a name that have an Attack option. */
let attackable: Map<string, Set<number>> | null = null;
function attackLevels(name: string): Set<number> {
  if (!attackable) {
    attackable = new Map();
    for (let id = 0; id < CacheDefinitions.getCounts().npcs; id++) {
      const npc: any = CacheDefinitions.getNpc(id);
      if (!npc?.name || !(npc.actions ?? []).includes("Attack")) continue;
      const key = npc.name.toLowerCase();
      (attackable.get(key) ?? attackable.set(key, new Set()).get(key)!).add(Number(npc.combatLevel));
    }
  }
  return attackable.get(name.toLowerCase()) ?? new Set();
}

/** A place name as two spellings of it compare: lower-cased, without "the", a parenthesis or a plural. */
const placeKey = (text: string) => text.toLowerCase().replace(/\s*\(.*$/, "").replace(/^the /, "").replace(/s$/, "").trim();

/**
 * "Defeat a X in the P" without "in the P" when every location the Wiki gives X (its page's
 * location lines) is P; otherwise unchanged.
 */
function withoutOnlyHome(description: string, homes?: Map<string, string[]>): string {
  const match = /^((?:Defeat|Kill|Slay) (?:an? |the |some |\d+ )?(.+?))\s+(?:in|on|at|inside|within|beneath|underneath|under) (?:the )?(.+?)((?: \d+ times)?\.?)$/.exec(description);
  const known = match ? homes?.get(match[2].toLowerCase()) : undefined;
  if (!match || !known?.length || !known.every((home) => placeKey(home) === placeKey(match[3]))) return description;
  // And the name is that one monster's: every cache NPC of the name one can attack is of one level
  // (the duck called "Drake" cannot be attacked).
  if (attackLevels(match[2]).size !== 1) return description;
  return `${match[1]}${match[4]}`;
}

/** SpellTeleports' teleport spells (the Normal and Ancient books): name, spellbook and runes. */
let teleportSpells: Array<{ name: string; book: string; runes: number[] }> | null = null;
function teleportSpellList() {
  if (teleportSpells) return teleportSpells;
  const { SpellTeleports } = require(path.resolve(__dirname, "../src/main/typescript/elvarg/game/content/combat/magic/SpellTeleports"));
  const { MagicSpellbook } = require(path.resolve(__dirname, "../src/main/typescript/elvarg/game/model/MagicSpellbook"));
  teleportSpells = SpellTeleports.getTeleportDestinations().map((spell: any) => ({
    name: spell.name, book: spell.spellbook === MagicSpellbook.ANCIENT ? "ancient" : spell.spellbook === MagicSpellbook.NORMAL ? "standard" : "other",
    runes: spell.runes.map((rune: any) => rune.getId()),
  }));
  return teleportSpells!;
}

/** The teleport spells a task names: "Cast X Teleport", "Teleport to X using the standard spellbook", "... that uses Law Runes". */
function teleportOf(name: string, description: string, items: Map<string, string>): string[] | null {
  const spells = teleportSpellList();
  let match: RegExpExecArray | null;
  if ((match = /^Cast (?:the )?(.+? Teleport)$/i.exec(name))) {
    const said = /^Cast the (?:spell )?(.+? Teleport)(?: spell)?$/i.exec(description)?.[1];
    const spell = spells.find((each) => each.name === match![1].toLowerCase());
    return spell && (!said || said.toLowerCase() === spell.name) ? [spell.name] : null;
  }
  if ((match = /^Teleport to (.+)$/i.exec(name)) && (match = /^Teleport to (.+?) using the (standard|ancient) spellbook$/i.exec(description))) {
    const spell = spells.find((each) => each.name === `${match![1].toLowerCase()} teleport` && each.book === match![2].toLowerCase());
    return spell ? [spell.name] : null;
  }
  if ((match = /^Cast any teleport spell that uses ([A-Za-z]+ Runes?)$/i.exec(description))) {
    const rune = items.get(match[1].replace(/s$/i, "").toLowerCase());
    if (!rune) return null;
    const id = [...Array(CacheDefinitions.getCounts().items).keys()].find((each) => CacheDefinitions.getItem(each)?.name === rune);
    const using = spells.filter((spell) => spell.runes.includes(id!)).map((spell) => spell.name);
    return using.length ? using : null;
  }
  return null;
}

/** The cache ids of the mace weapons a "with a mace as the final hit" task counts (wear slot 3). */
function maceIds(): number[] {
  return [...Array(CacheDefinitions.getCounts().items).keys()]
    .filter((id) => /\bmace\b/i.test(CacheDefinitions.getItem(id)?.name ?? "") && Number((CacheDefinitions.getItem(id) as { wearPos?: number } | undefined)?.wearPos) === 3)
    .map(Number);
}

/** The cache ids of the weapons a task names by name ("a mithril spear", "the Keris Partisan"), wearing ones only. */
function weaponIdsNamed(text: string, items: Map<string, string>): number[] {
  const item = itemNamed(text, items);
  return item ? itemIdsNamed(item).filter((id) => Number((CacheDefinitions.getItem(id) as { wearPos?: number } | undefined)?.wearPos) >= 0) : [];
}

/** The spells of an element a task names ("an earth spell": the five earth Strike..Surge spells). */
const ELEMENT_SPELLS: Record<string, string[]> = {
  earth: ["earth strike", "earth bolt", "earth blast", "earth wave", "earth surge"],
  water: ["water strike", "water bolt", "water blast", "water wave", "water surge"],
  fire: ["fire strike", "fire bolt", "fire blast", "fire wave", "fire surge"],
  wind: ["wind strike", "wind bolt", "wind blast", "wind wave", "wind surge"],
};

/** The cache ids of the berets a "while wearing a beret" task counts (the four colours and the mask). */
function beretIds(): number[] {
  return [...Array(CacheDefinitions.getCounts().items).keys()]
    .filter((id) => /beret/i.test(CacheDefinitions.getItem(id)?.name ?? "") && Number((CacheDefinitions.getItem(id) as { wearPos?: number } | undefined)?.wearPos) === 0)
    .map(Number);
}

/**
 * The NPCs a task names by a race or a group the cache has no one entry for (the Wiki's "Snail" and
 * "Elf" pages) or by a qualifier the cache folds in ("a Tortoise with riders" is the Tortoise, its
 * rider variant a drop version of the same name): the cache names each. The keys are lower-cased.
 */
const RACE_NPCS: Record<string, string[]> = {
  snail: ["Myre Blamish Snail", "Blood Blamish Snail", "Ochre Blamish Snail", "Bruise Blamish Snail", "Bark Blamish Snail"],
  elf: ["Elf Warrior", "Elf Archer", "Iorwerth Warrior", "Iorwerth Archer"],
  elves: ["Elf Warrior", "Elf Archer", "Iorwerth Warrior", "Iorwerth Archer"],
  kalphite: ["Kalphite Worker", "Kalphite Soldier", "Kalphite Guardian"],
  "tortoise with riders": ["Tortoise"],
};

function raceOf(subject: string): string[] | null {
  const key = plainName(subject);
  return RACE_NPCS[key] ?? singulars(key).map((form) => RACE_NPCS[form]).find(Boolean) ?? null;
}

/**
 * Combat Achievement tasks a combat task is exactly, completed from the CA system's own task name
 * (combat-achievements:completed): "Defeat Awakened Vardorvis" is its "Vardorvis Sleeper".
 */
const CA_COMPLETIONS: Array<[RegExp, string]> = [
  [/^Defeat Awakened Vardorvis$/i, "Vardorvis Sleeper"],
  [/^Defeat Vorkath 5 Times Without Special Damage$/i, "Dodging the Dragon"],
];

/**
 * A kill whose condition is written out ("with an earth spell", "with a mithril spear as the final
 * hit", "in one hit (50 damage)"): the monster and the condition as the runtime reads them, or null.
 * The task's own wording decides; a name no cache NPC has is tried against the races above.
 */
function combatTrigger(name: string, description: string, names: Names): Trigger | null {
  const { npcs } = names;
  const text = description.replace(/\.$/, "");
  const area = leagueAreaOf(description.replace(/\.$/, "")).area;
  const oneNamed = (word: string): string | null => npcNamed(word, names.npcs) ?? raceOf(word)?.[0] ?? null;
  const allNamed = (word: string): string[] | null => {
    const one = npcNamed(word, names.npcs);
    return one ? [one] : raceOf(word);
  };
  const withArea = (trigger: Trigger): Trigger => (area !== null && trigger.area === undefined ? { ...trigger, area } : trigger);
  let match: RegExpExecArray | null;

  // "Defeat 5 creatures with a mace as the final hit": any NPC, one of the maces' blows.
  if ((match = /^Defeat (\d+) creatures? with a mace as the final hit$/i.exec(text))) {
    const ids = maceIds();
    return { kind: "kill-any-with", items: ids, count: Number(match[1]) };
  }
  // "Defeat an imp with an earth spell": that element's spells, from the description's element.
  if ((match = /^Defeat an? (.+?) with an? (earth|water|fire|wind) spell$/i.exec(text))) {
    const list = allNamed(match[1]);
    const spells = ELEMENT_SPELLS[match[2].toLowerCase()];
    if (list && spells) return withArea({ kind: "kill", npcs: list, spells, count: 1 });
  }
  // "Defeat 3 chickens in 6 seconds" / "Defeat 8 penguins within 5 seconds": so many kills in a window
  // (a game tick is 0.6 s).
  if ((match = /^Defeat (\d+) (.+?) (?:in|within) (\d+) seconds$/i.exec(text))) {
    const list = allNamed(match[2]);
    if (list?.length === 1) return withArea({ kind: "kill", npcs: list, window: { count: Number(match[1]), ticks: Math.round(Number(match[3]) / 0.6) } });
  }
  // "Defeat a Scorpion with a mithril spear as the final hit" / "Defeat a Kalphite with the Keris
  // Partisan": the named weapon's blows.
  if ((match = /^Defeat an? (.+?) with (?:a |the )?([A-Za-z' -]+?)(?: as the final hit)?$/i.exec(text))) {
    const list = allNamed(match[1]);
    const weapons = weaponIdsNamed(match[2], names.items);
    if (list && weapons.length) return withArea({ kind: "kill", npcs: list, weapons, count: 1 });
  }
  // "Defeat an Oryx in the Avium Savannah with melee": that combat style's blows.
  if ((match = /^Defeat an? (.+?) (?:in (?:the )?[A-Z][A-Za-z' ]+ )?with (melee|magic|ranged)$/i.exec(text))) {
    const list = allNamed(match[1]);
    if (list) return withArea({ kind: "kill", npcs: list, style: match[2].toLowerCase(), count: 1 });
  }
  // "Defeat a Rock Crab in one hit (50 damage)": one blow of at least its hitpoints.
  if ((match = /^Defeat an? (.+?) in one hit \(\d+ damage\)$/i.exec(text))) {
    const list = allNamed(match[1]);
    if (list) return withArea({ kind: "kill", npcs: list, oneHit: true, count: 1 });
  }
  // "Defeat a fully grown jaguar without taking any damage from it": the target never hurt a player.
  if ((match = /^Defeat an? fully grown (.+?) without taking any damage from it$/i.exec(text))) {
    const list = allNamed(match[1]);
    if (list) return withArea({ kind: "kill", npcs: list, noDamage: true, count: 1 });
  }
  // "Defeat a Jubster ... while wearing a beret": that equipment worn at the death.
  if ((match = /^Defeat an? (.+?) (?:(?:underneath|beneath|under) (?:the )?[A-Z][A-Za-z' ]+ )?while (?:dressed like it|wearing an? ([A-Za-z' -]+))$/i.exec(text))) {
    const list = allNamed(match[1]);
    const worn = match[2] ? (wornNamed(match[2], names.items) ? itemIdsNamed(wornNamed(match[2], names.items)!) : []) : beretIds();
    const ids = worn.length ? worn : beretIds();
    if (list && ids.length) return withArea({ kind: "kill", npcs: list, worn: ids, count: 1 });
  }
  // "Defeat 5 Spinners in Pest Control": Spinners are the minigame's own, and only ever live in its
  // arena (Asgarnia's map square), so the kills are counted there.
  if ((match = /^Defeat (\d+) ([A-Za-z' ]+) in Pest Control$/i.exec(text))) {
    const list = allNamed(match[2]);
    if (list) return { kind: "kill", npcs: list, count: Number(match[1]), area: AREA_IDS.get("asgarnia") ?? undefined };
  }
  return null;
}

function deriveTrigger(fullName: string, rawDescription: string, names: Names, wikiDescription = "", leagueType?: number): { trigger?: Trigger; unmapped?: string } {
  const { npcs, quests, items, homes } = names;
  // "Successfully Cut a Red Topaz" is cutting one.
  // "10 Skotizo Kills", "1 Tempoross Kill" are the kill tasks "Kill 10 Skotizo" (the description names the place or the minigame verb).
  const name = fullName.replace(/^Successfully ([a-z])/i, (_all, letter: string) => letter.toUpperCase()).replace(/^(\d+) (.+?) Kills?$/i, "Kill $1 $2");
  let description = withoutRestatement(name, rawDescription);
  let match: RegExpExecArray | null;
  if ((match = /^Reach Level (\d+) ([A-Za-z]+)$/.exec(name)) && SKILLS[match[2].toLowerCase()]) {
    return { trigger: { kind: "level", skill: SKILLS[match[2].toLowerCase()], level: Number(match[1]) } };
  }
  if (/^Achieve Your First Level Up$/i.test(name)) return { trigger: { kind: "level-up" } };
  if ((match = /^Achieve Your First Level (\d+)$/.exec(name))) {
    const excluding: string[] = [];
    const clause = /not including ([^)]*)\)/.exec(description);
    for (const word of clause?.[1].split(/,|\band\b/) ?? []) {
      const skill = SKILLS[word.trim().toLowerCase()];
      if (skill) excluding.push(skill);
    }
    return { trigger: { kind: "any-level", level: Number(match[1]), excluding } };
  }
  if ((match = /^Reach Total Level (\d+)$/.exec(name))) return { trigger: { kind: "total-level", level: Number(match[1]) } };
  if ((match = /^Reach Base Level (\d+)$/.exec(name))) return { trigger: { kind: "base-level", level: Number(match[1]) } };
  if ((match = /^Reach Combat Level (\d+)$/.exec(name))) return { trigger: { kind: "combat-level", level: Number(match[1]) } };
  // A minigame or group encounter completed, as its plugin credits it (combat-achievements:kill): the
  // Moons of Peril's chest, the Royal Titans, the Wintertodt, the Gauntlet's and the
  // Corrupted Gauntlet's Hunllef, the TzHaar Fight Cave's TzTok-Jad, the Inferno's TzKal-Zuk, Tombs of
  // Amascut's normal and expert raids. Their place only says where they are; a time or other
  // condition is left out.
  if (!CONDITION_IN(description)) {
    const completion = MINIGAME_COMPLETIONS.find(([pattern]) => pattern.test(description.replace(/\.$/, "")));
    if (completion) {
      const times = / (\d+) times$/i.exec(description.replace(/\.$/, ""));
      return { trigger: { kind: "kill", npcs: completion[1], count: times ? Number(times[1]) : 1, credited: true } };
    }
  }
  // A deed its plugin emits an event of its own for ("Worship the Ectofuntus", "Fill a Large Pouch").
  for (const deed of DEEDS) {
    const named = deed.name.exec(name);
    if (!named || !(match = deed.description.exec(description))) continue;
    const trigger: Trigger = { kind: "deed", event: deed.event, count: 1 };
    if (deed.items) {
      const listed = deed.items(match).map((each) => itemNamed(each, items));
      if (listed.some((each) => !each)) return {};
      trigger.items = listed;
    }
    if (deed.where) trigger.where = deed.where;
    return { trigger };
  }
  // "Help the Spirit Anglers defeat Tempoross": Tempoross subdued (the minigame's tempoross:subdued;
  // no NPC dies).
  if ((match = /^Help the Spirit Anglers (?:defeat|subdue) (?:the )?Tempoross(?: (\d+) times)?\.?$/i.exec(description))) {
    return { trigger: { kind: "tempoross", count: match[1] ? Number(match[1]) : 1 } };
  }
  // A key chest opened ("Open 15 of either Larran's Small Chest or Larran's Big Chest").
  // ---- Obtain: the items a source obtains, told apart by source so a deed is credited only from
  // the right one (see Actions.LeagueTasks' `obtain`, `obtain-all` and the per-source kinds).
  // A haircut ("Go and get a haircut"): the makeover applied to the hair.
  if (/^Get a haircut$/i.test(name)) return { trigger: { kind: "haircut", count: 1 } };
  // A single item from one source; `itemNamed` resolves its cache name.
  {
    const single: Array<[RegExp, string, string | undefined]> = [
      [/^Obtain an? casket from fishing\.?$/i, "Casket", "fishing"],
      [/^Obtain an old boot from a fishing spot\.?$/i, "Old boot", "fishing"],
      [/^Obtain a Kebab from any random event\.?$/i, "Kebab", "random-event"],
      [/^Obtain the Big Harpoonfish from Tempoross\.?$/i, "Big harpoonfish", undefined],
      [/^Obtain the Plank Sack from Mahogany Homes\.?$/i, "Plank sack", undefined],
      [/^Obtain the Fish Barrel from Tempoross\.?$/i, "Fish barrel", undefined],
      [/^Obtain the Huntsman's Kit\.?$/i, "Huntsman's kit", undefined],
      [/^Receive a Dragonstone Amulet from a Crystal Impling\.?$/i, "Dragonstone amulet", "crystal-impling"],
      [/^Loot a dragonstone from the chest in Rogue's Castle\.?$/i, "Dragonstone", "rogues-chest"],
      [/^Obtain a crystal tool seed as a drop from Zalcano\.?$/i, "Crystal tool seed", "drop"],
      [/^Obtain a Zalcano shard as a drop from Zalcano in Prifddinas\.?$/i, "Zalcano shard", "drop"],
      [/^Obtain a Frozen Cache from another Frozen Cache\.?$/i, "Frozen cache", "cache-open"],
      // "Defeat someone and obtain their Lyre" (the Fremennik lyre the Rellekkan raiders drop): the
      // item granted by the kill's own drop roll (the Fremennik NPCs' "Other" section), never a
      // potential one; a fixed Lyre from elsewhere is another source and no deed.
      [/^(?:Defeat|Kill) someone and obtain their Lyre\.?$/i, "Lyre", "drop"],
    ];
    const found = single.find(([pattern]) => pattern.test(description));
    if (found) {
      const item = itemNamed(found[1], items);
      if (!item) return {};
      const trigger: Trigger = { kind: "obtain", items: [item], count: 1 };
      if (found[2]) trigger.source = found[2];
      return { trigger };
    }
  }
  // A gem or a clue geode from mining a rock: every kind, from the gem pre-roll or a gem rock, or
  // the geode the mining rolls (named as the cache has them).
  if (/^Obtain any kind of gem whilst Mining a rock\.?$/i.test(description)) {
    const gems = ["Uncut sapphire", "Uncut emerald", "Uncut ruby", "Uncut diamond", "Uncut opal", "Uncut jade", "Uncut red topaz"].map((each) => itemNamed(each, items)).filter((each): each is string => !!each);
    return gems.length ? { trigger: { kind: "obtain", items: gems, source: "mining", count: 1 } } : {};
  }
  if (/^Obtain any kind of clue geode whilst Mining a rock\.?$/i.test(description)) {
    const geodes = ["Clue geode (beginner)", "Clue geode (easy)", "Clue geode (medium)", "Clue geode (hard)", "Clue geode (elite)"].map((each) => itemNamed(each, items)).filter((each): each is string => !!each);
    return geodes.length ? { trigger: { kind: "obtain", items: geodes, source: "geode", count: 1 } } : {};
  }
  // A high-level tree seed from a bird's nest: any of the four (the nest-search event).
  if (/^Obtain either a Magic seed, Dragonfruit tree seed, Redwood tree seed or Spirit seed from a Bird nest \(seeds\)\.?$/i.test(description)) {
    const seeds = ["Magic seed", "Dragonfruit tree seed", "Redwood tree seed", "Spirit seed"].map((each) => itemNamed(each, items)).filter((each): each is string => !!each);
    return seeds.length === 4 ? { trigger: { kind: "nest-seed", items: seeds, count: 1 } } : {};
  }
  // Every one of a set of items over time ("Obtain every Revenant weapon").
  if (/^Obtain Craws Bow, Viggora's Chainmace and Thammaron's Sceptre as drops from Revenants\.?$/i.test(description)) {
    const weapons = ["Craw's bow (u)", "Viggora's chainmace (u)", "Thammaron's sceptre (u)"].map((each) => itemNamed(each, items)).filter((each): each is string => !!each);
    return weapons.length === 3 ? { trigger: { kind: "obtain-all", items: weapons, count: 1 } } : {};
  }
  // A single source event reaching an amount: a coin pouch's coins, a Target round's score, a
  // Miscellania collection's approval, a Colosseum run's Glory, golden nuggets from the sack, and
  // the Agility Arena's tickets (a clean run counts the streak, plain tickets the total).
  if ((match = /^Open a stack of Coin Pouches and obtain at least (\d+) Coins\.?$/i.exec(description))) return { trigger: { kind: "coin-pouch", coins: Number(match[1]), count: 1 } };
  if ((match = /^Achieve (\d+) points in the Target \(Ranging Guild\) in the Ranging Guild\.?$/i.exec(description))) return { trigger: { kind: "archery-target", points: Number(match[1]), count: 1 } };
  if ((match = /^Collect some resources on Miscellania with an approval rating of (\d+)%\.?$/i.exec(description))) return { trigger: { kind: "miscellania", approval: Number(match[1]), count: 1 } };
  if ((match = /^Obtain ([\d,]+) Glory in the Fortis Colosseum\.?$/i.exec(description))) return { trigger: { kind: "colosseum-glory", glory: Number(match[1].replace(/,/g, "")), count: 1 } };
  if ((match = /^Obtain (\d+) Golden Nuggets from the Motherlode Mine beneath Falador\.?$/i.exec(description))) return { trigger: { kind: "motherlode-nuggets", count: Number(match[1]) } };
  if (/^Receive 30 Agility Arena Tickets without missing any pillars\.?$/i.test(description)) return { trigger: { kind: "agility-ticket-streak", tickets: 30, count: 1 } };
  if (/^Receive an Agility Arena Ticket from the Brimhaven Agility Arena\.?$/i.test(description)) return { trigger: { kind: "agility-tickets", count: 1 } };
  // A boss pet ("Obtain any Boss Pet"): a pet with no skill (never a skilling one).
  if (/^Obtain any Boss Pet\.?$/i.test(description)) return { trigger: { kind: "pet", skilling: false, count: 1 } };
  const keyChest = KEY_CHESTS.find(([pattern]) => pattern.test(description.replace(/\.$/, "")));
  if (keyChest) {
    const times = /^Open (\d+) of /i.exec(description);
    return { trigger: { kind: "open-chest", chests: keyChest[1], count: times ? Number(times[1]) : 1 } };
  }
  // Farming: "Plant some seeds in an allotment patch" (any crop in that kind of patch), "Plant an Anima
  // Seed in the Farming Guild" (its only patch: Attas, Iasor or Kronos), "Harvest a Ranarr weed from
  // any Herb patch" (a patch of it harvested; a count of the crop is no harvest count).
  if ((match = /^Plant some seeds in an? (allotment|herb|flower|hops|bush) patch\.?$/i.exec(description))) {
    return { trigger: { kind: "plant", patches: [match[1].toUpperCase()], count: 1 } };
  }
  if (/^Plant an Anima Seed in the Farming Guild\.?$/i.test(description)) return { trigger: { kind: "plant", crops: ["ATTAS", "IASOR", "KRONOS"], count: 1 } };
  if ((match = /^Harvest an? (.+?) from any [A-Za-z]+ patch\.?$/i.exec(description))) {
    const crop = match[1].toUpperCase().replace(/ WEED$/, "").replace(/[^A-Z]+/g, "_");
    return FARMING_CROPS.has(crop) ? { trigger: { kind: "harvest", crops: [crop], count: 1 } } : {};
  }
  // Giants' Foundry: "Hand in 10 successful swords to Kovac", "Hand in a sword with at least 50 quality".
  if ((match = /^Hand in (\d+) successful swords to Kovac\.?$/i.exec(description))) return { trigger: { kind: "foundry", count: Number(match[1]) } };
  if ((match = /^Hand in a sword with at least (\d+) quality in Giants' Foundry\.?$/i.exec(description))) {
    return { trigger: { kind: "foundry", quality: Number(match[1]), count: 1 } };
  }
  // "Fully decorate a Maple totem in the Vale Totems" (the Redwood one's place is the Auburn Valley, where they stand).
  if ((match = /^Fully decorate an? ([A-Za-z]+) totem in (?:the Vale Totems|the Auburn Valley)\.?$/i.exec(description))) {
    return { trigger: { kind: "totem", woods: [match[1].toLowerCase()], count: 1 } };
  }
  // "Cast the High Level Alchemy or Low Level Alchemy spell to convert an item into 500 coins or
  // more": an alchemy paying that much (magic:alchemy-completed's coins).
  if ((match = /^Cast the (?:High|Low) Level Alchemy or (?:High|Low) Level Alchemy spell to convert an item into ([\d,]+) coins or more\.?$/i.exec(description))) {
    return { trigger: { kind: "alch", coins: Number(match[1].replace(/,/g, "")), count: 1 } };
  }
  // "Purchase a Celestial ring from Dusuri's Star Shop", "Purchase an Uncut onyx from TzHaar-Hur-Lek's
  // Ore and Gem Store": that item bought from that shop (ShopManager's shop:purchase), the shop and
  // its stock as data/definitions/shops.json has them (an item's uncharged form is the one sold).
  if (/^(?:Purchase|Buy) /i.test(name) && (match = /^(?:Purchase|Buy) (?:an? |the |some )?(.+?) from (?:an? |the )?(.+?)(?: in (?:the )?[A-Z][^.]*)?\.?$/i.exec(description))) {
    const bought = shopItemOf(match[1], match[2], items);
    if (bought) return { trigger: { kind: "buy", items: [bought.item], shops: bought.shops, count: 1 } };
  }
  // "Use the Stepping stone (Shilo Village) in Shilo Village", "Cross a Pillar (Revenant Caves) in the
  // Revenant Caves": the agility shortcut of that name crossed (the Agility plugin's agility:obstacle);
  // a name its entries tell apart ("Pillar (Revenant Caves, easy)", "medium", "hard") is any of them.
  // A place after it only restates where the shortcut is (its name's own).
  if (/\bshortcut\b|^Cross /i.test(name) && (match = /^(?:Use|Cross) (?:the |an? )?(.+? \(([^)]+)\))(?: in (?:the )?(.+?))?\.?$/i.exec(description))) {
    const [, linked, where, place] = match;
    if (place && place.replace(/ \(location\)$/i, "").toLowerCase() !== where.toLowerCase()) return {};
    const family = linked.slice(0, -1);
    const shortcuts = SHORTCUT_NAMES.filter((each) => each === linked || each.startsWith(`${family}, `));
    return shortcuts.length ? { trigger: { kind: "shortcut", shortcuts: [...new Set(shortcuts)], count: 1 } } : {};
  }
  // An object's or item's own menu option something answered (object:operated / item:operated): the
  // deed itself. Only interactions a plugin (or the engine's own Bank option) handled reach the
  // runtime, so a mere click on a locked chest is no deed.
  {
    // "Open a Bronze/Black/Gold Chest from Shades of Mort'ton (minigame)": the catacombs' chests.
    const shades = /^Open an? (Bronze|Black|Gold) Chest from Shades of Mort['?]ton(?: \(minigame\))?\.?$/i.exec(description);
    if (shades && new RegExp("^Open a " + shades[1] + " Chest$", "i").test(name)) {
      // Credited by the catacombs chest's own success event, not the click ("chest:opened"), so a wrong
      // key or no room for the loot is no deed.
      return { trigger: { kind: "object-op", objects: [shades[1] + " Chest"], option: "open", event: "chest:opened", count: 1 } };
    }
    // "Open 1 Muddy Chest", "Open 10 Muddy Chests": the Lava Maze's muddy chest (object 170).
    if ((match = /^Open (\d+) Muddy Chests?\.?$/i.exec(description)) && /^Open \d+ Muddy Chests?$/i.test(name)) {
      // Credited by the muddy chest's own success event ("chest:opened"), not the click, so a locked
      // click or a full pack is no deed.
      return { trigger: { kind: "object-op", objectIds: [170], option: "open", event: "chest:opened", count: Number(match[1]) } };
    }
    // "Fill a crate with Bananas for Luthas at Musa Point": the plantation crate (object 2072).
    if (/^Fill a crate with Bananas for Luthas at Musa Point\.?$/i.test(description)) {
      return { trigger: { kind: "object-op", objectIds: [2072], option: "fill", count: 1 } };
    }
    // "Use the Lovakengj Minecart Network": the Lovakengj carts' Travel and the Keldagrim carts' Ride.
    if (/^Use the Lovakengj Minecart Network\.?$/i.test(description)) {
      return { trigger: { kind: "object-op", objects: ["Minecart", "Train cart"], count: 1 } };
    }
    // "Use the Abyss to access a Runic altar": the twelve rifts' Exit-through.
    if (/^Use the Abyss to access a Runic altar\.?$/i.test(description)) {
      return { trigger: { kind: "object-op", objects: ["Air rift", "Mind rift", "Water rift", "Earth rift", "Fire rift", "Body rift", "Cosmic rift", "Chaos rift", "Nature rift", "Law rift", "Death rift", "Blood rift"], count: 1 } };
    }
    // "Use the pottery oven in Civitas illa Fortis to make something out of soft clay": its own oven.
    if (/^Use the pottery oven in Civitas illa Fortis to make something out of soft clay\.?$/i.test(description)) {
      // Credited by the oven's own success event ("pottery:fired"), not the click, so an empty oven or
      // a cracked piece is no deed.
      return { trigger: { kind: "object-op", objectIds: [ObjectIdentifiers.POTTERY_OVEN_2], place: "civitas-pottery-ovens", option: "fire", event: "pottery:fired", count: 1 } };
    }
    // "Open 28 Coin Pouches at once": one Open-all covering that many ("Open-all" is the option).
    if ((match = /^Open (\d+) Coin Pouches at once\.?$/i.exec(description)) && /^Open \d+ Coin Pouches At Once$/i.test(name)) {
      // The successful open's own event ("coin-pouch:opened", with `pouches`), so a refused Open-all
      // cannot complete it.
      return { trigger: { kind: "coin-pouch", pouches: Number(match[1]), count: 1 } };
    }
    // "Open the Mystery Box": the box's own Open.
    if (/^A boat is a boat, but the mystery box could be anything, even a boat!?\.?$/i.test(description)) {
      return { trigger: { kind: "item-op", items: ["Mystery box"], option: "open", count: 1 } };
    }
    // "Open a Frozen Cache": the Phantom Muspah's cache item's Open.
    if (/^Open a Frozen [Cc]ache\.?$/i.test(description)) {
      return { trigger: { kind: "item-op", items: ["Frozen cache"], option: "open", count: 1 } };
    }
  }
  // "Talk to any Port master", "Talk to a Gladiator (Fortis Colosseum)", "Talk to Ilfeen in Tirannwn",
  // "Pet Renu": that option done on an NPC of the name (npc:operated, once something answered it), in
  // the league area or place that follows. Every cache NPC of the name with that option must be one
  // of the linked NPC page's ids, so the name means that NPC ("(Fortis Colosseum)" its page only).
  if ((match = /^(Talk to|Pet) (.+)$/i.exec(name))) {
    const option = match[1].toLowerCase() === "pet" ? "pet" : "talk-to";
    const subjectOf = (text: string) => {
      const { area, text: unplaced } = leagueAreaOf(text.replace(/\.$/, ""));
      const spot = placeOf(unplaced);
      const said = /^(?:Talk to|Pet) (?:any |an? |the )?(.+)$/i.exec(spot.text)?.[1] ?? "";
      return { area, place: spot.place, page: said, npc: said.replace(/\s*\([^)]*\)$/, "") };
    };
    const named = subjectOf(name), said = subjectOf(description);
    if (named.area !== said.area || named.place !== said.place || PLACE.test(said.npc) || CONDITION.test(said.npc)) return {};
    const npc = npcNamed(said.npc, npcs);
    if (!npc || npc !== npcNamed(named.npc, npcs)) return {};
    const pageIds = names.npcIds?.get(said.page.toLowerCase()) ?? [];
    const ids = npcIdsWithOption(npc, option);
    if (!ids.length || ids.some((id) => !pageIds.includes(id))) return {};
    const trigger: Trigger = { kind: "npc-op", npcs: [npc], option, count: 1 };
    if (said.area !== null) trigger.area = said.area;
    if (said.place) trigger.place = said.place;
    return { trigger };
  }
  // "Use the Bank at the Mage Arena" ("Use the Mage Arena bank at the Mage Arena"): the Mage Arena
  // bank cave's own bank chest, opened (bank:opened) inside the cave.
  if ((match = /^Use the Bank at (?:the )?(.+)$/i.exec(name))) {
    const place = placeNamed(match[1]);
    const said = /^Use the (.+?) bank at (?:the )?(.+?)\.?$/i.exec(description);
    if (place && said && placeNamed(said[2]) === place) return { trigger: { kind: "bank", place, count: 1 } };
  }
  // "Use the Bank in Nardah", "Bank at Mount Quidamortem" ("Open your Bank using the Bank at Mount
  // Quidamortem"): the bank opened (bank:opened) inside that town's bank (its own page's bounds), or
  // inside the place itself where that holds one bank only ("on Lunar Isle"). Name and description must
  // name the same place.
  if ((match = /^(?:Use the )?Bank(?: Chest)? (?:at|in|on|inside) (?:the )?(.+)$/i.exec(name))) {
    const said = /^(?:Open your Bank using the Bank|Use the Bank(?: Chest)?) (?:at|in|on|inside) (?:the )?(.+?)\.?$/i.exec(description);
    if (!said || said[1].toLowerCase() !== match[1].toLowerCase()) return {};
    const place = placeNamed(`${match[1]} bank`) ?? placeNamed(match[1]);
    return place ? { trigger: { kind: "bank", place, count: 1 } } : {};
  }
  // "Obtain a bird nest whilst cutting down trees": a nest from a tree (Woodcutting's
  // woodcutting:nest-drop).
  if (/^Obtain a Bird Nest$/i.test(name) && /^Obtain an? birds? nest (?:whilst|while) cutting down trees\.?$/i.test(description)) {
    return { trigger: { kind: "bird-nest", count: 1 } };
  }
  // "Use the Fortis Salute emote": that emote performed (the emotes plugin's player:emote, by its
  // slot; the names are its locked emotes', plugins/interface/data/emotes.json).
  if ((match = /^Use the (.+) emote$/i.exec(name)) && new RegExp(`^Use the ${match[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} emote\\.?$`, "i").test(description)) {
    const slot = Object.entries(EMOTE_LOCKS).find(([, lock]) => lock.name?.toLowerCase() === match![1].toLowerCase())?.[0];
    return slot === undefined ? {} : { trigger: { kind: "emote", slots: [Number(slot)], count: 1 } };
  }
  // "Complete the Theatre of Blood on normal or hard mode 25 times": raids finished in those modes
  // (the raid's tob:completed); a condition ("without any party member dying") is no count.
  if ((match = /^Complete the Theatre of Blood on (Entry|Normal|Hard)(?: [Mm]ode)?(?: or (Entry|Normal|Hard))? [Mm]ode(?: (\d+) times)?\.?$/i.exec(description))) {
    const modes = [match[1], match[2]].filter(Boolean).map((mode) => mode.toLowerCase());
    return { trigger: { kind: "tob", modes, count: match[3] ? Number(match[3]) : 1 } };
  }
  // "Guardians of the Rift 10 Rifts closed" ("Close the Rift in the Temple of the Eye 10 times"):
  // the minigame's own count of rifts closed.
  if ((match = /^Guardians of the Rift (\d+) Rifts? closed$/i.exec(name)) && /^Close the Rift in the Temple of the Eye(?: \(location\))?(?: \d+ times)?\.?$/i.test(description)) {
    const times = / (\d+) times\.?$/i.exec(description);
    if (Number(times?.[1] ?? 1) === Number(match[1])) return { trigger: { kind: "rifts", count: Number(match[1]) } };
  }
  // "Attack a dummy": any dummy hit (the attack dummies plugin's).
  if (/^Attack a dummy\.?$/i.test(description)) return { trigger: { kind: "dummy", count: 1 } };
  // A random event completed (the random events plugin's `random-events:completed`).
  // The task's own name must be that event's too: the Wiki's row for "Complete the Postie Pete random
  // event" describes the Evil twin.
  const randomEvent = RANDOM_EVENTS.find(([pattern]) => pattern.test(description.replace(/\.$/, "")));
  if (randomEvent) {
    const words = randomEvent[0].source.replace(/^\^Complete the /, "").replace(/(?: random event)?\$$/, "");
    return new RegExp(words, "i").test(name) ? { trigger: { kind: "random-event", events: [randomEvent[1]], count: 1 } } : {};
  }
  // "Complete a Hunter Rumour", "Complete 25 Hunter Rumours" ("Hunters' Rumours"): rumours handed in.
  if ((match = /^Complete (an?|\d+) Hunter(?:'?s'?)? Rumours?\.?$/i.exec(description))) {
    return { trigger: { kind: "rumours", count: /^an?$/i.test(match[1]) ? 1 : Number(match[1]) } };
  }
  // "Complete floor 3 of the Hallowed Sepulchre in Darkmeyer": that floor done.
  if ((match = /^Complete floor (\d) of the Hallowed Sepulchre in Darkmeyer\.?$/i.exec(description))) {
    return { trigger: { kind: "sepulchre-floor", floor: Number(match[1]), count: 1 } };
  }
  // "Search the Golden Chest in Room 8 of Pyramid Plunder in Sophanem [25 times]": that room's chest.
  if ((match = /^Search the Golden Chest in Room (\d) of Pyramid Plunder in Sophanem(?: (\d+) times)?\.?$/i.exec(description))) {
    return { trigger: { kind: "plunder-chest", room: Number(match[1]), count: match[2] ? Number(match[2]) : 1 } };
  }
  // "Defeat 25 Superior slayer monsters", "Defeat a Superior slayer monster": superiors killed.
  if ((match = /^Defeat (an?|\d+) Superior slayer monsters?\.?$/i.exec(description))) {
    return { trigger: { kind: "superior-kills", count: /^an?$/i.test(match[1]) ? 1 : Number(match[1]) } };
  }
  // "Defeat a Moss giant, Fire giant & Hill Giant in Kourend": one of each, in the league area that follows.
  if (/^(?:Defeat|Kill) /i.test(name) && (match = /^(?:Defeat|Kill) an? (.+?), (.+?) (?:&|and) (.+?)$/i.exec(leagueAreaOf(description.replace(/\.$/, "")).text))) {
    const each = [match[1], match[2], match[3]].map((part) => npcNamed(part.replace(/^an? /i, ""), npcs));
    if (each.every(Boolean) && new Set(each).size === 3) {
      const { area } = leagueAreaOf(description.replace(/\.$/, ""));
      const trigger: Trigger = { kind: "kill-each", npcs: Object.fromEntries(each.map((npc) => [npc!, 1])) };
      if (area !== null) trigger.area = area;
      return { trigger };
    }
  }
  // "Enter the Crafting Guild", "Visit Ferox Enclave": the player inside a place the server knows
  // the bounds of (where its guild, dungeon or island lies, "in the Kebos Lowlands", says nothing more).
  if ((match = /^(?:Enter|Visit) (.+)$/.exec(name))) {
    // A trailing " in <Place>" or a compass pointer ("west of Varrock") says where, not which place.
    const said = /^(?:Enter|Visit) (.+?)(?: (?:in|(?:north|south|east|west) of) (?:the )?[A-Z][A-Za-z' ]+)?\.?$/.exec(description);
    const place = placeNamed(match[1]);
    return place && said && placeNamed(said[1]) === place ? { trigger: { kind: "enter", place } } : {};
  }
  // A task that is exactly a Combat Achievement, awarded from the achievement's own completion
  // (combat-achievements:completed): "Defeat Awakened Vardorvis" is "Vardorvis Sleeper".
  {
    const achievement = CA_COMPLETIONS.find(([pattern]) => pattern.test(name));
    if (achievement) return { trigger: { kind: "ca-complete", task: achievement[1] } };
  }
  if ((match = /^(?:Defeat|Kill) (\d+) (.+)$/.exec(name)) || (match = /^(?:Defeat|Kill) (?:[Aa] |[Aa]n |[Tt]he |[Ss]ome )?(.+?)(?: (\d+) [Tt]imes?)?$/.exec(name))) {
    const [, first, second] = match;
    const [named, count] = /^\d+$/.test(first) ? [second, Number(first)] : [first, second ? Number(second) : 1];
    // A league area as the place ("in Varlamore", "on Karamja", "within Morytania", "in the
    // Fremennik Province", "in Varlamore underground"): a kill there, the areas' own map deciding.
    const fromName = leagueAreaOf(named);
    let subject = fromName.text;
    // The description may give the area the name leaves out ("Defeat Hueycoatl 1 Time": "Defeat the Hueycoatl in Varlamore").
    const fromDescription = leagueAreaOf(description.replace(/ \d+ times$/i, ""));
    const area = fromName.area ?? fromDescription.area;
    if (area !== null) description = fromDescription.text;
    // A boss in its own lair ("Defeat Vorkath on Ungael 50 times", "Sarachnis in the Forthos
    // Dungeon", "the Giant Mole beneath Falador"): the place only says where it lives. A boss is a
    // Combat Achievements monster (enum 3970), and lives in one place.
    // "the Kraken Boss" is the Kraken.
    const bossName = subject.replace(/^the /i, "").replace(/ boss$/i, "").toLowerCase();
    if (caMonsters().has(bossName)) {
      description = description.replace(/\s+(?:in|on|at|inside|beneath|under|underneath) (?:the )?[A-Z][^.]*?(?=(?: \d+ times?)?\.?$)/, "");
    }
    // A monster the Wiki has in that one place only ("Defeat a Drake in the Karuulm Slayer Dungeon":
    // every location line of its page is the dungeon) is killed there whatever the task adds.
    description = withoutOnlyHome(description, homes);
    // A named place the server knows the bounds of ("in the Warriors' Guild"): a kill there.
    const spot = placeOf(description);
    if (spot.place) description = spot.text;
    // "Defeat any TzHaar in Mor Ul Rek": the four attackable city castes. TzTok-Jad and
    // TzHaar-Ket-Rak are named otherwise, and are other tasks. The place is where those four live.
    if (/^Defeat any TzHaar in Mor Ul Rek\.?$/i.test(description)) {
      const castes = ["TzHaar-Ket", "TzHaar-Xil", "TzHaar-Mej", "TzHaar-Hur"].map((npc) => npcs.get(npc.toLowerCase())).filter((npc): npc is string => !!npc && attackLevels(npc).size > 0);
      if (castes.length === 4) return { trigger: { kind: "kill", npcs: castes, count } };
    }
    // "Reach a combined kill count of 500 across all God Wars Dungeon bosses": the five generals,
    // one total. "Defeat any one of the God Wars Dungeon bosses 100/250 times" is one boss that many
    // times, not the group's total (kill-any-one); "kill" would count a mix.
    if (/^Any God Wars Dungeon Boss$/i.test(subject)) {
      const bosses = ["Kree'arra", "General Graardor", "Commander Zilyana", "K'ril Tsutsaroth", "Nex"].map((npc) => npcs.get(npc.toLowerCase())).filter((npc): npc is string => !!npc && attackLevels(npc).size > 0);
      if (bosses.length === 5) {
        if (count === 500) return { trigger: { kind: "kill", npcs: bosses, count } };
        if (count === 100 || count === 250) return { trigger: { kind: "kill-any-one", npcs: bosses, count } };
      }
    }
    // The Dagannoth Kings: "Defeat Each Dagannoth King 50/150/300 times" is each of the three that many
    // times (kill-each); "without leaving their area" is one of each without leaving (`noLeave`).
    if (/^Each Dagannoth King$/i.test(subject)) {
      const kings = ["Dagannoth Rex", "Dagannoth Prime", "Dagannoth Supreme"].map((npc) => npcs.get(npc.toLowerCase())).filter((npc): npc is string => !!npc && attackLevels(npc).size > 0);
      if (kings.length === 3) return { trigger: { kind: "kill-each", npcs: Object.fromEntries(kings.map((npc) => [npc, count])) } };
    }
    if (/^Dagannoth Kings Without Leaving$/i.test(subject)) {
      const kings = ["Dagannoth Rex", "Dagannoth Prime", "Dagannoth Supreme"].map((npc) => npcs.get(npc.toLowerCase())).filter((npc): npc is string => !!npc && attackLevels(npc).size > 0);
      if (kings.length === 3) return { trigger: { kind: "kill-each", npcs: Object.fromEntries(kings.map((npc) => [npc, 1])), noLeave: true, place: "waterbirth-island-dungeon" } };
    }
    // A kill whose condition is written out ("with an earth spell", "in one hit", "with melee"):
    // read off the killing blow (docs/leagues.md, Tasks).
    const combat = combatTrigger(name, description, names);
    if (combat) return { trigger: combat };
    // A condition in the description (where, how, how fast) is not a plain kill count: a place
    // ("in the Fremennik Province", "on Ungael") needs the area unlocks, which do not exist yet.
    // "(must be of one difficulty, normal and awakened together do not count)" is one too.
    const condition = /\b(without|while|using|within|in under|with only|solo|duo|trio|wearing|wielding|less than|fewer than|must be|do not count)\b/i;
    const place = /\b(in|on|at|inside|near|from|outside|under|beneath)\b (?:the |an? )?[A-Z]/;
    if (condition.test(description) || place.test(description.replace(subject, "")) || place.test(subject)) return { unmapped: name };
    // The place stripped, the description may name the monster the name words differently ("Defeat an
    // Imp in a basement" is "Defeat an Imp in the Kastori basement").
    if (spot.place && !npcNamed(subject, npcs)) subject = description.replace(/^(?:Defeat|Kill|Slay) (?:an? |the |some |\d+ )?/i, "").trim();
    // A Combat Achievements monster that is no NPC of its name is the NPCs its plugin counts for it
    // ("Grotesque Guardians": Dusk, whose death ends the fight).
    const counted = caMonsters().has(bossName) ? CA_MONSTER_NPCS[caMonsters().get(bossName)!] : undefined;
    const primary = npcNamed(subject, npcs) ?? (caMonsters().has(bossName) ? npcNamed(subject.replace(/ boss$/i, ""), npcs) : null);
    if (!primary && counted?.length && counted.every((npc) => npcs.has(npc.toLowerCase())) && !alternativesOf(description).length) {
      const trigger: Trigger = area === null ? { kind: "kill", npcs: counted, count } : { kind: "kill", npcs: counted, count, area };
      if (spot.place) trigger.place = spot.place;
      return { trigger };
    }
    // The description may accept others for the same count: "Defeat Callisto or Artio 50 times",
    // "Defeat The Nightmare or Phosani's Nightmare 50 times combined". Every one must be a cache NPC.
    const accepted = alternativesOf(description).map((part) => npcNamed(part, npcs));
    if (accepted.some((npc) => npc === null)) return { unmapped: name };
    // A race the cache has no single NPC for ("Defeat a Snail", "Defeat an Elf in Tirannwn").
    const targets = [...new Set([primary, ...accepted].filter((npc): npc is string => npc !== null))];
    const npcList = targets.length ? targets : raceOf(subject) ?? [];
    if (!npcList.length) return { unmapped: name };
    const trigger: Trigger = area === null ? { kind: "kill", npcs: npcList, count } : { kind: "kill", npcs: npcList, count, area };
    if (spot.place) trigger.place = spot.place;
    return { trigger };
  }
  if ((match = /^Complete (?:the )?(.+)$/.exec(name))) {
    // "Complete the Observatory Quest" is the quest "Observatory Quest"; "Complete Gertrude's Cat quest" is "Gertrude's Cat";
    // "Complete the Vale Totems miniquest" is the miniquest "Vale Totems".
    const quest = quests.get(plainName(match[1])) ?? quests.get(plainName(match[1].replace(/ (?:[Mm]ini)?[Qq]uest$/, "")))
      // The description may give the quest's full name the task shortens ("Complete a Ribbiting Tale").
      ?? quests.get(plainName(description.replace(/^Complete /i, "").replace(/\.$/, "")));
    if (quest) return { trigger: { kind: "quest", name: quest } };
  }
  // "Obtain 25 Million Agility XP", "... XP in a combat skill" (the description's list), "... in any
  // non-combat skill", "... in 5 non-combat skills" (excluding the description's list): experience
  // of at least that much in that many of the skills. Sailing is left out (it came after the leagues).
  if ((match = /^Obtain (\d+) Million (?:([A-Za-z]+) XP|XP in (?:an?y? |a )?(combat|non-combat) skills?|XP in (\d+) non-combat skills)$/i.exec(name))) {
    const amount = Number(match[1]) * 1_000_000;
    const every = [...new Set(Object.values(SKILLS))].filter((skill) => skill !== "SAILING");
    const listed = (text: string) => (text.split(/,\s*|\s+or\s+|\s*&\s*|\s+and\s+/).map((word) => SKILLS[word.trim().toLowerCase()]).filter(Boolean));
    if (match[2]) {
      const skill = SKILLS[match[2].toLowerCase()];
      return skill ? { trigger: { kind: "experience", skills: [skill], amount, count: 1 } } : {};
    }
    const either = /either (.+?)\.?$/i.exec(description)?.[1];
    const excluding = /excluding (.+?)\.?$/i.exec(description)?.[1];
    if (match[3]?.toLowerCase() === "combat" && either) return { trigger: { kind: "experience", skills: listed(either), amount, count: 1 } };
    const combat = excluding ? listed(excluding) : ["ATTACK", "STRENGTH", "DEFENCE", "MAGIC", "RANGED", "HITPOINTS"];
    const nonCombat = every.filter((skill) => !combat.includes(skill));
    return { trigger: { kind: "experience", skills: nonCombat, amount, count: match[4] ? Number(match[4]) : 1 } };
  }
  // Combat Achievements: "Combat Achievements Easy Tier" (its points reached), "100 Combat Achievements",
  // "Complete 5 Speed Tasks", "Complete all tasks for 3 bosses", "Kraken Combat Achievements"
  // (every task of that monster; the description names it as the plugin may: "for the Giant Mole").
  if ((match = /^Combat Achievements (Easy|Medium|Hard|Elite|Master|Grandmaster) Tier$/i.exec(name))) return { trigger: { kind: "ca-tier", tier: match[1] } };
  if ((match = /^(\d+) Combat Achievements?$/i.exec(name))) return { trigger: { kind: "ca-count", count: Number(match[1]) } };
  if ((match = /^(\d+) Combat Achievement Points$/i.exec(name))) return { trigger: { kind: "ca-points", points: Number(match[1]) } };
  if ((match = /^Complete (\d+) Speed Tasks?$/i.exec(name))) return { trigger: { kind: "ca-count", count: Number(match[1]), type: "speed" } };
  if ((match = /^Complete all tasks for (\d+) bosse?s?$/i.exec(name))) return { trigger: { kind: "ca-bosses", count: Number(match[1]) } };
  if (/ Combat Achievements$/i.test(name) && ((match = /^Complete all of the Combat Achievements for (?:the )?(.+?)\.?$/i.exec(description))
    || (match = /^Complete all (?:of )?the (.+?)(?: Combat Achievements)?\.?$/i.exec(description)))) {
    // Only a monster the Combat Achievements list has (enum 3970); a group ("all three Dagannoth Kings") is none.
    const monster = caMonsters().get(match[1].replace(/^the /i, "").toLowerCase());
    return monster ? { trigger: { kind: "ca-boss", monster } } : {};
  }
  // "Complete the Easy Ardougne Diary", "Kourend and Kebos Hard Diary Tasks": every task of that tier
  // (the diaries plugin's keys).
  if ((match = /^(?:Complete the (Easy|Medium|Hard|Elite) (.+?) Diary|(.+?) (Easy|Medium|Hard|Elite) Diary Tasks)$/i.exec(name))) {
    const tier = (match[1] ?? match[4]).toLowerCase();
    const region = (match[2] ?? match[3]).toLowerCase();
    const diary = DIARIES.find(([pattern]) => pattern.test(region))?.[1];
    return diary ? { trigger: { kind: "diary", diary, tier } } : {};
  }
  // "Complete a lap of the Canifis Rooftop Agility Course", "Complete 10 laps of the Colossal Wyrm
  // Agility Course": laps of the agility plugin's course (either Colossal Wyrm course). A timed lap
  // ("in 1:10 or less") is not a lap count. Yama's stepping stones count each stone as a lap.
  // The description's course is its link's target ("Shayzien Agility Course" for either Shayzien
  // course), so the name's ("Complete the Shayzien Basic Agility Course") is tried after it.
  if ((match = /^Complete (a|\d+) laps? of the (.+?) Agility Course$/i.exec(description.replace(/\.$/, "")))) {
    const course = (place: string | undefined) => place && AGILITY_COURSES.find(([pattern]) => pattern.test(place.replace(/ Rooftop$/i, "").toLowerCase()))?.[1];
    const courses = course(match[2]) || course(/^Complete (?:the |\d+ laps of the )?(.+?) Agility Course$/i.exec(name)?.[1]);
    return courses ? { trigger: { kind: "agility-laps", courses, count: match[1] === "a" ? 1 : Number(match[1]) } } : {};
  }
  if ((match = /^Jump on Yama's stepping stones (\d+) times$/i.exec(name))) {
    return { trigger: { kind: "agility-laps", courses: ["yama-stepping-stones"], count: Number(match[1]) } };
  }
  // "Eat a piece of food that restores at least 6 hitpoints": any food healing that much.
  if ((match = /^Eat a piece of food that restores at least (\d+) hitpoints?$/i.exec(name))) {
    return { trigger: { kind: "eat-heal", heal: Number(match[1]) } };
  }
  // "Eat an Onion" ("Eat an Onion, raw"), "Eat a Rabbit" ("Eat a cooked rabbit"), "Drink a Strength
  // Potion": the item eaten or the potion drunk, by the description or else the name; a place
  // ("in Auburn Valley", "from a bird bath") is no item. A potion is named without its doses.
  if ((match = /^(Eat|Drink) (.+)$/i.exec(name))) {
    const kind = match[1].toLowerCase() === "eat" ? "eat" : "drink";
    const rest = description.replace(/\s*\([^)]*\s[^)]*\)/g, "").replace(/\.$/, "").trim().replace(/,.*$/, "");
    if (PLACE.test(rest) || /\bfrom\b/i.test(rest)) return {};
    const subjectOf = (text: string) => countAndSubject(text.replace(/^(?:Eat|Drink) /i, "").replace(/^(?:a cup of |a piece of |some of )/i, ""));
    const named = subjectOf(match[2]);
    const said = subjectOf(rest);
    const item = [said.subject, named.subject].map((subject) => itemNamed(subject, items) ?? itemNamed(subject, items, ["", "Cooked "]) ?? (kind === "drink" ? itemNamed(`${subject}(4)`, items) : null)).find(Boolean);
    return item ? { trigger: { kind, items: [item.replace(/\(\d\)$/, "")], count: Math.max(named.count, said.count) } } : {};
  }
  // "Obtain 15 unique Collection Log slots": that many slots filled, any category.
  if ((match = /^Obtain (\d+) unique Collection Log slots\.?$/i.exec(description))) {
    return { trigger: { kind: "collection-log", count: Number(match[1]) } };
  }
  // "Fill 15 slots in the Hard Clue section of the Collection Log", "Gain 10 unique items from
  // Reward casket (easy)": that many of the tier's Treasure Trails collection log slots filled.
  if ((match = /^Fill (\d+) slots in the (Beginner|Easy|Medium|Hard|Elite|Master) Clue section of the Collection Log\.?$/i.exec(description))
    || (match = /^Gain (an?|\d+) unique items? from (?:an? )?Reward casket \((beginner|easy|medium|hard|elite|master)\)\.?$/i.exec(description))) {
    const tier = match[2][0].toUpperCase() + match[2].slice(1).toLowerCase();
    return { trigger: { kind: "collection-log", category: `${tier} Treasure Trails`, count: /^an?$/i.test(match[1]) ? 1 : Number(match[1]) } };
  }
  // "Check the health of any fruit tree you've grown", "... of 5 Crystal Trees", "Check the health of
  // a Papaya Tree you've grown in Lletya": a health check of a grown crop of that kind (the farming
  // plugin's crop types) or of that crop, in the place that follows. A cactus is only grown in the
  // special patches and a redwood in the Farming Guild, so those places say nothing more.
  if (/^Check the health of /i.test(description)) {
    // The three places with no bounds of their own are each the one league area holding that crop's
    // patch there: Karamja for calquats (not Kastori or the Summer Shore), the Desert for Al Kharid's
    // cactus patch (not the Farming Guild's), Misthalin for Fossil Island's hardwood patches (not the
    // Locus Oasis or Anglers' Retreat). Any other unknown place leaves the row untriggered.
    const areas: Record<string, string> = { "on karamja": "karamja", "in al kharid": "kharidian_desert", "on fossil island": "misthalin" };
    const spot = placeOf(description.replace(/\.$/, ""));
    const where = / (on Karamja|in Al Kharid|on Fossil Island)$/i.exec(spot.text);
    const said = (where ? spot.text.slice(0, where.index) : spot.text).replace(/^Check the health of /i, "");
    const count = Number(/^(\d+) /.exec(said)?.[1] ?? 1);
    const kind = said
      .replace(/^(?:any |an? |\d+ )/i, "").replace(/\.$/, "")
      .replace(/\s+in (?:Special patches|the Farming Guild)$/i, "")
      .replace(/\s+you've grown$/i, "").replace(/\s+after growing one$/i, "")
      .replace(/\s*\(Farming\)/i, "").toLowerCase().trim();
    const types: Record<string, string> = {
      "fruit tree": "FRUIT_TREE", "tree patch": "TREE", "calquat tree": "CALQUAT", "crystal trees": "CRYSTAL_TREE",
      "crystal tree": "CRYSTAL_TREE", "redwood tree": "REDWOOD",
    };
    // A cactus is the crop itself: a potato cactus, of the same kind of patch, is not one.
    const crops: Record<string, string> = { "cactus": "CACTUS", "potato cactus": "POTATO_CACTUS", "papaya tree": "PAPAYA", "dragonfruit tree": "DRAGONFRUIT", "mahogany tree": "MAHOGANY", "palm tree": "PALM", "magic tree": "MAGIC" };
    const trigger: Trigger | null = crops[kind] ? { kind: "check-health", crops: [crops[kind]], count } : types[kind] ? { kind: "check-health", types: [types[kind]], count } : null;
    if (trigger) {
      // A redwood is only grown in the Farming Guild, so that place says nothing more.
      if (spot.place && spot.place !== "farming-guild") trigger.place = spot.place;
      // A plain cactus needs no area: the Wiki's note on it lets any patch count.
      if (where && kind !== "cactus") trigger.area = AREA_IDS.get(areas[where[1].toLowerCase()])!;
      return { trigger };
    }
    return {};
  }
  // "Complete 1 Slayer task", "Complete 200 Slayer Tasks": Slayer tasks done (from any master).
  if ((match = /^Complete (\d+) Slayer tasks?\.?$/i.exec(description))) return { trigger: { kind: "slayer-tasks", count: Number(match[1]) } };
  // "Complete an Easy Temple Trek": a trek of that difficulty finished.
  if ((match = /^Complete an? (Easy|Medium|Hard) Temple Trek\.?$/i.exec(description))) return { trigger: { kind: "temple-trek", difficulty: match[1].toLowerCase(), count: 1 } };
  // "Complete a game of Novice Pest Control or higher", "... of Veteran Pest Control": a game won on that boat (or a harder one).
  if ((match = /^Complete a game of (Novice|Intermediate|Veteran) Pest Control( or higher)?\.?$/i.exec(description))) {
    const boats = ["novice", "intermediate", "veteran"];
    const from = boats.indexOf(match[1].toLowerCase());
    return { trigger: { kind: "pest-control", boats: match[2] ? boats.slice(from) : [boats[from]], count: 1 } };
  }
  // "Use the Protect from Melee prayer", "Activate Smite in your prayer book": that prayer switched on.
  // A prayer this server lacks (Deadeye, Mystic Vigour) or one with a place is left out.
  if ((match = /^(?:Use|Activate) (?:the )?(.+?)(?: [Pp]rayer| in your prayer book)\.?$/.exec(description))) {
    const prayer = PRAYER_NAMES.get(match[1].toLowerCase());
    return prayer ? { trigger: { kind: "prayer", prayers: [prayer], count: 1 } } : {};
  }
  // "Obtain any Skilling Pet": a new pet of a skill's. "Obtain any Boss Pet" is the other rule
  // below: a pet with no skill of its own (the boss pets, and the boss pets that are main drops).
  if (/^Obtain any Skilling Pet\.?$/i.test(description)) return { trigger: { kind: "pet", skilling: true, count: 1 } };
  // "1 Easy Clue Scroll", "25 Elite Clue Scrolls": a reward casket of that tier opened.
  if ((match = /^(\d+) (Beginner|Easy|Medium|Hard|Elite|Master) Clue Scrolls?$/i.exec(name))) {
    return { trigger: { kind: "clue", tier: match[2].toLowerCase(), count: Number(match[1]) } };
  }
  // A parenthesis with a space is a remark ("(not including Agility)"); one without is part of a name ("(c)", "(kp)").
  const clean = (text: string) => text.replace(/\s*\([^)]*\s[^)]*\)/g, "").replace(/\.$/, "").trim();
  // "Chop any kind of logs using a steel axe", "Mine any ore using a Rune Pickaxe", "Mine some runite
  // ore with a dragon pickaxe within the Wilderness": gathered with that tool (the success event's own
  // axe or pickaxe), the item if one is named, in the league area if one follows.
  if ((match = /^(Chop|Mine) (any kind of Woodcutting|any ore|some (.+?)) (?:using|with) an? ([A-Za-z]+ (?:axe|pickaxe))$/i.exec(leagueAreaOf(clean(description)).text))) {
    const { area } = leagueAreaOf(clean(description));
    const tool = itemNamed(match[4], items);
    const what = match[3] ? itemNamed(match[3], items) : null;
    if (!tool || (match[3] && !what)) return {};
    const trigger: Trigger = { kind: "gather-with", skill: match[1].toLowerCase() === "chop" ? "woodcutting" : "mining", tools: [tool], count: 1 };
    if (what) trigger.items = [what];
    if (area !== null) trigger.area = area;
    return { trigger };
  }
  // A cache item set: "Equip a full set of Ahrim the Blighted's equipment" / "Equip full Blood moon
  // armour" (every piece at once), "Equip any piece of the Justiciar Armour set" / "a piece of
  // Sunfire Fanatic armour" (any one), "a full set of any Barrows equipment" (one whole set of them).
  if (/^Equip /i.test(name) && !/ in | while /i.test(clean(description))) {
    const said = clean(description).replace(/^Equip /i, "").replace(/,.*$/, "");
    let set: RegExpExecArray | null;
    if ((set = /^(?:a )?full (?:set of )?(?:the )?(.+)$/i.exec(said))) {
      if (/^any barrows/i.test(set[1])) {
        const barrows = ["ahrim's", "dharok's", "guthan's", "karil's", "torag's", "verac's"].map((key) => itemSetsByName().get(key)?.[0]);
        if (barrows.every(Boolean)) return { trigger: { kind: "equip-any-set", sets: barrows as string[][] } };
      }
      const sets = itemSetNamed(set[1]);
      if (sets && sets.length === 1) return { trigger: { kind: "equip-all", items: sets[0] } };
      // A set the cache has no item set for: its Wiki page's pieces, every one a cache item; one
      // table is that set, several are one set each (any of them whole).
      // "tier 5 Shayzien armour" is the Shayzien armour (tier 5) page, the "(tier 5)" dropped as a remark.
      const titled = set[1].replace(/^tier \d+ /i, "");
      const listed = wikiSetNamed(set[1], names) ?? wikiSetNamed(titled, names);
      if (listed?.length === 1) {
        // A piece that degrades (Crystal helm, and its body and legs) is still that piece.
        const slots = listed[0].map((piece) => {
          const forms = wornVariants(piece, items);
          return forms.some((name) => /\(inactive\)$/i.test(name)) ? forms : piece;
        });
        return { trigger: { kind: "equip-all", items: slots } };
      }
      if (listed && listed.length > 1) return { trigger: { kind: "equip-any-set", sets: listed } };
      // The outfits whose Wiki page tabulates the pieces with {{plinkt}} and gives no one set table:
      // the pieces named here (Graceful and the prospector kit among them), each resolved to its cache
      // item, a slot taking either of two (the farmer's jacket or shirt). A graceful recolour shares
      // the cache's name, so it is this set too (the cache cannot tell a recoloured one apart).
      const outfits: Record<string, Array<string | string[]>> = {
        graceful: ["Graceful hood", "Graceful cape", "Graceful top", "Graceful legs", "Graceful gloves", "Graceful boots"],
        prospector: ["Prospector helmet", "Prospector jacket", "Prospector legs", "Prospector boots"],
        "guild hunter": ["Guild hunter headwear", "Guild hunter top", "Guild hunter legs", "Guild hunter boots"],
        smiths: ["Smiths tunic", "Smiths trousers", "Smiths gloves", "Smiths boots"],
        farmers: ["Farmer's strawhat", ["Farmer's jacket", "Farmer's shirt"], "Farmer's boro trousers", "Farmer's boots"],
        carpenters: ["Carpenter's helmet", "Carpenter's shirt", "Carpenter's trousers", "Carpenter's boots"],
        "raiment of the eye": ["Hat of the Eye", "Robe top of the Eye", "Robe bottoms of the Eye", "Boots of the Eye"],
        villager: ["Villager hat", "Tribal top", "Villager armband", "Villager robe", "Villager sandals"],
        "vyre noble": ["Vyre noble top", "Vyre noble legs", "Vyre noble shoes"],
      };
      const outfitKey = (text: string) => text.toLowerCase().replace(/'/g, "").replace(/ (?:outfit|clothing|gear|set)$/, "");
      const outfit = outfits[outfitKey(set[1])] ?? outfits[outfitKey(titled)];
      const pieces = outfit?.map((unit) => (Array.isArray(unit) ? unit.map((piece) => items.get(piece.toLowerCase())).filter((piece): piece is string => !!piece) : items.get(unit.toLowerCase()) ?? null));
      if (pieces?.every((unit) => (Array.isArray(unit) ? unit.length : unit))) return { trigger: { kind: "equip-all", items: pieces as Array<string | string[]> } };
    } else if ((set = /^(?:every |all |any |a )?piece of (?:the )?(?:any )?(.+?)(?: set)?$/i.exec(said))) {
      const everyPiece = /^(?:every |all )piece of /i.test(said);
      if (/^barrows armour$/i.test(set[1])) {
        // A piece of armour: the sets' weapons (the staff, the greataxe...) are no armour.
        const barrows = ["ahrim's", "dharok's", "guthan's", "karil's", "torag's", "verac's"].flatMap((key) => itemSetsByName().get(key)?.[0] ?? [])
          .filter((piece) => !/(?:staff|greataxe|warspear|crossbow|hammers|flail)$/i.test(piece));
        if (barrows.length) return { trigger: { kind: "equip", items: [...new Set(barrows)] } };
      }
      const sets = itemSetNamed(set[1]) ?? wikiSetNamed(set[1], names);
      if (sets) return { trigger: { kind: "equip", items: [...new Set(sets.flat())] } };
      // "Equip any piece of Zenyte Jewelry": the four enchanted pieces (the Zenyte page's Magic
      // table; the task's link redirects there) and each piece's cache forms. "Equip every piece"
      // cannot be worn at once (the amulet and the necklace share the neck slot), so it is the four
      // pieces gathered over time.
      if (/^zenyte jewelry$/i.test(set[1])) {
        const slots = ["Amulet of torture", "Necklace of anguish", "Tormented bracelet", "Ring of suffering"].map((piece) => wornVariants(piece, items)).filter((slot) => slot.length);
        if (slots.length === 4) {
          if (everyPiece) return { trigger: { kind: "equip-each", items: slots.map((slot) => (slot.length === 1 ? slot[0] : slot)) } };
          return { trigger: { kind: "equip", items: [...new Set(slots.flat())] } };
        }
      }
      // "any piece of Moon equipment from the Blood, Frost, or Eclipse moon set": the linked set
      // page has one table per moon, and a piece of any of them counts (the same pieces as
      // "Equip a piece of Blood Moon armour" and its two siblings, weapons included).
      const titled = [...(names.sets?.keys() ?? [])].filter((key) => set[1].toLowerCase().startsWith(`${key} `)).sort((a, b) => b.length - a.length)[0];
      if (titled) {
        const named = names.sets!.get(titled)!.flat().map((piece) => names.items.get(piece.toLowerCase()) ?? null);
        if (named.length && named.every((piece): piece is string => !!piece)) return { trigger: { kind: "equip", items: [...new Set(named)] } };
      }
    }
  }
  // "Steal some bread" ("from a bakery stall"), "Steal From a Gem Stall", "Steal from a Fur Stall in
  // Kandarin": a theft from that stall (a cache loc of the name), of that item if one is named, in
  // that league area if one follows. Any other place, or a stall the cache doesn't name, is left out.
  if (/^(?:Steal|Thieve) /i.test(name)) {
    const { area, text: unplaced } = leagueAreaOf(clean(description));
    const spot = placeOf(unplaced);
    const text = spot.text;
    const theft = /^(?:Steal|Thieve) (?:(?:some |an? |the )?(.+?) )?from (?:an? |the )?(.+? [Ss]tall)$/i.exec(text);
    if (!theft || PLACE.test(theft[2])) return {};
    const stall = stallNamed(theft[2]);
    const what = theft[1] ? (itemNamed(countAndSubject(theft[1]).subject, items) ?? itemNamed(`${countAndSubject(theft[1]).subject}s`, items)) : null;
    if (!stall || (theft[1] && !what)) return {};
    const count = countAndSubject(name.replace(/^(?:Steal|Thieve) /i, "")).count;
    const trigger: Trigger = { kind: "steal", stalls: [stall], count };
    if (what) trigger.items = [what];
    if (area !== null) trigger.area = area;
    if (spot.place) trigger.place = spot.place;
    return { trigger };
  }
  // "Pick up 10 White berries in Tirannwn", "Pick up Snape grass from Lunar Isle", "Telegrab a Bloody
  // bracer in Slepe": that ground item taken (ItemOnGroundManager's ground-items:taken, by hand or by
  // Telekinetic Grab), in the league area or place that follows.
  // "Pick up a Cabbage in the Citharede Abbey": the abbey's own cabbage field is scenery, not a
  // ground item, so it is the crop picked (Pickable's `world:picked`) inside the place, not a
  // `ground-items:taken`.
  if (/^Pick up a Cabbage in the Citharede Abbey\.?$/i.test(description)) {
    return { trigger: { kind: "pick", plants: ["Cabbage"], place: "citharede-abbey", count: 1 } };
  }
  if ((match = /^(Pick up|Telegrab) (.+)$/i.exec(name))) {
    const { area, text: unplaced } = leagueAreaOf(clean(description));
    const spot = placeOf(unplaced);
    const taken = new RegExp(`^${match[1]} (.+)$`, "i").exec(spot.text);
    if (!taken || PLACE.test(taken[1]) || /\bfrom\b/i.test(taken[1]) || CONDITION.test(taken[1])) return {};
    const { count, subject } = countAndSubject(taken[1]);
    const item = itemNamed(subject, items);
    if (!item) return {};
    // The Wiki's "(actually on Waterbirth Island)" is where the task really is: Raging Echoes'
    // "Pick up Snapegrass from Lunar Isle" completed on Waterbirth Island's snape grass (rsprox.net
    // capture 1710: picked up at 2553,3754).
    const actually = /\(actually (?:on|in|at) ([^)]+)\)/i.exec(description);
    const place = actually ? placeNamed(actually[1].trim()) : spot.place;
    if (actually && !place) return {};
    const trigger: Trigger = { kind: "take", items: [item], source: match[1].toLowerCase() === "telegrab" ? "telegrab" : "pickup", count };
    if (area !== null) trigger.area = area;
    if (place) trigger.place = place;
    return { trigger };
  }
  // "Pick 6 flax", "Pick some Sweetcorn from a Field": that crop picked from a field (the server's
  // pickable plants); "Pick 6 wheat, 6 cabbage, and 6 potatoes": each of them that many. A place, or
  // a plant picked elsewhere (a minigame's sq'irks, a ground item "picked up"), is left out.
  if ((match = /^Pick (?!up )(.+)$/i.exec(name))) {
    const said = clean(description).replace(/^Pick /i, "").replace(/ from an? (?:Field|[A-Za-z]+ \(scenery\))$/i, "").replace(/ from an? field$/i, "");
    if (PLACE.test(said) || CONDITION.test(said)) return {};
    const crop = (text: string) => {
      const { count, subject } = countAndSubject(text.trim());
      const lower = subject.toLowerCase();
      const item = [lower, lower.replace(/es$/, ""), lower.replace(/s$/, "")].map((form) => PICKED_CROPS.get(form)).find(Boolean);
      return item ? { item, count } : null;
    };
    const parts = said.split(/,\s*(?:and\s+)?|\s+and\s+/).filter(Boolean).map(crop);
    if (!parts.length || parts.some((part) => part === null)) return {};
    if (parts.length === 1) return { trigger: { kind: "pick", plants: [parts[0]!.item], count: parts[0]!.count } };
    return { trigger: { kind: "pick-each", plants: Object.fromEntries(parts.map((part) => [part!.item, part!.count])) } };
  }
  // "Cast Kourend Castle Teleport", "Teleport to Civitas illa Fortis" ("using the standard
  // spellbook"), "Teleport Using Law Runes" ("any teleport spell that uses Law Runes"): a teleport
  // spell that lands (spell:teleport-arrival), as SpellTeleports names its Normal and Ancient ones.
  const teleport = teleportOf(name, clean(description), items);
  if (teleport) return { trigger: { kind: "teleport", spells: teleport, count: 1 } };
  // "Cast Ice Burst" ("Cast the Ice Burst spell"), "Cast Low Level Alchemy", "Cast a Wave Spell" ("any
  // wave spell": the four): a spell whose cost is paid (magic:cast-committed). Combat spells and the
  // alchemies only, the spells the server names when they are cast; a teleport, a place ("outside
  // of the Mage Arena", "at a black dragon in Kandarin") or a condition is left out.
  if ((match = /^Cast (?:an? |the )?(.+?)(?: [Ss]pell)?$/.exec(name))) {
    const said = clean(description);
    if (PLACE.test(said.replace(/^Cast /i, "")) || /\b(?:outside|at an?)\b/i.test(said) || CONDITION.test(said)) return {};
    const tiers = ["Strike", "Bolt", "Blast", "Wave", "Surge"];
    const any = /^Cast any (strike|bolt|blast|wave|surge) spell$/i.exec(said);
    if (any) {
      const tier = tiers.find((each) => each.toLowerCase() === any[1].toLowerCase())!;
      return { trigger: { kind: "cast", spells: ["Wind", "Water", "Earth", "Fire"].map((element) => `${element} ${tier}`), count: 1 } };
    }
    const spell = match[1].replace(/^the /i, "");
    const combat = /^(?:(?:Wind|Water|Earth|Fire) (?:Strike|Bolt|Blast|Wave|Surge)|(?:Smoke|Shadow|Blood|Ice) (?:Rush|Burst|Blitz|Barrage)|Saradomin Strike|Claws of Guthix|Flames of Zamorak|Iban Blast|Magic Dart|Crumble Undead)$/i;
    const alchemy = /^(?:Low|High) Level Alchemy$/i;
    if (!combat.test(spell) && !alchemy.test(spell)) return {};
    if (!CacheDefinitions.getSpellByName(spell)) return {};
    return { trigger: { kind: "cast", spells: [spell], count: 1 } };
  }
  // "Burn 100 Willow Logs", "Burn Some Normal Logs" ("Burn some Logs"): those logs lit for a fire.
  // "Burn Some Food": anything burnt while cooking it.
  if (/^Burn Some Food$/i.test(name)) return { trigger: { kind: "burn-food", count: 1 } };
  if ((match = /^Burn (.+)$/i.exec(name))) {
    const named = countAndSubject(match[1]);
    const said = countAndSubject(clean(description).replace(/^Burn /i, ""));
    // Pyre logs go on a funeral pyre (the Shades of Mort'ton minigame), not a plain fire.
    if (CONDITION.test(clean(description)) || PLACE.test(said.subject) || /coloured|firelighter|pyre/i.test(description)) return {};
    const logs = [said.subject, named.subject].map((subject) => itemNamed(subject, items)).find((item) => item && /logs$/i.test(item));
    return logs ? { trigger: { kind: "burn", items: [logs], count: named.count } } : {};
  }
  // "Bury 6 bones" ("Bury 6 Remains of any kind"): any bones; "Bury Some Wyvern or Dragon Bones"
  // ("either some wyvern bones or some dragon bones"): any of those; a place is no plain count.
  if ((match = /^Bury (.+)$/i.exec(name))) {
    const named = countAndSubject(match[1]);
    const said = clean(description).replace(/^Bury /i, "");
    if (PLACE.test(said) || /\bnear\b/i.test(said) || CONDITION.test(said)) return {};
    if (/^(?:\d+ )?Remains of any kind$/i.test(said)) return { trigger: { kind: "bury", any: true, count: named.count } };
    const parts = said.replace(/^either /i, "").split(/\s+or\s+|,\s*/).map((part) => countAndSubject(part).subject);
    const bones = parts.map((part) => itemNamed(part, items) ?? itemNamed(`${part}s`, items));
    return bones.length && bones.every(Boolean) ? { trigger: { kind: "bury", items: [...new Set(bones as string[])], count: named.count } } : {};
  }
  // Something worn in a league area ("Equip a dark bow in Tirannwn", "a pair of dragon boots while
  // inside the Wilderness", "a leaf-bladed sword, leaf-bladed battleaxe, or leaf-bladed spear in
  // Tirannwn"): worn while there (`area`, checked as it goes on and as the player crosses into a
  // map square).
  if (/^Equip /i.test(name)) {
    const placed = leagueAreaOf(clean(description).replace(/ while (?:inside|in) /i, " in "));
    if (placed.area !== null && !/\bany\b/i.test(placed.text)) {
      const list = placed.text.replace(/^Equip (?:either )?/i, "");
      const parts = list.split(/,\s*(?:or )?|\s+or\s+/).map((part) => part.replace(/^(?:a pair of |an? |the |some )/i, "").trim()).filter(Boolean);
      const named = parts.map((part) => wornNamed(part, items));
      if (!/ and /.test(list) && named.length && named.every(Boolean)) return { trigger: { kind: "equip", items: [...new Set(named as string[])], area: placed.area } };
    }
  }
  // "Equip any Godsword": the versions its page's {{plinkt}} names, each ending with the page's
  // title, and an ornament kit of one when the cache has it. "Equip any Team cape in the Wilderness":
  // the cache's team capes, worn there. "Equip any Mithril weapon": the equipment page's Weapons
  // tables, stored as that page's subject.
  if ((match = /^Equip any (.+?)\.?$/i.exec(leagueAreaOf(clean(description).replace(/ while (?:inside|in) /i, " in ")).text))) {
    const placed = leagueAreaOf(clean(description).replace(/ while (?:inside|in) /i, " in "));
    let versions = names.subjects?.get(match[1].toLowerCase());
    if (!versions?.length && /^team cape$/i.test(match[1])) {
      versions = [...new Set([...items.values()].filter((item) => /^Team-\d+ cape$/i.test(item) || /^Team cape (?:zero|i|x)$/i.test(item)))].sort();
    }
    if (versions?.length) {
      const worn = versions.flatMap((item) => {
        const kit = items.get(`${item} (or)`.toLowerCase());
        return kit ? [item, kit] : [item];
      });
      const trigger: Trigger = { kind: "equip", items: worn };
      if (placed.area !== null) trigger.area = placed.area;
      return { trigger };
    }
  }
  // "Equip a basic elemental staff", "either an elemental battlestaff or an elemental mystic staff":
  // the linked page's section (Elemental staves#Standard staves, Battlestaves#Standard battlestaves).
  // A plain battlestaff supplies no elemental runes, so it is not an elemental one.
  if (/^Equip /i.test(name) && wikiDescription && !/\bfull set\b/i.test(wikiDescription)) {
    const links = [...wikiDescription.matchAll(/\[\[([^\]|#]+)(?:#([^\]|]+))?\|([^\]]+)\]\]/g)];
    if (links.length && links.every((link) => link[2])) {
      const groups = links.map((link) => names.sections?.get(`${link[1].trim()}#${link[2].trim()}`.toLowerCase()) ?? []);
      if (groups.every((group) => group.length) && (links.length === 1 || (/\bor\b/i.test(wikiDescription) && !/\band\b/i.test(wikiDescription)))) {
        let listed = [...new Set(groups.flat())];
        if (links.some((link) => /elemental battlestaff/i.test(link[3]))) listed = listed.filter((item) => item.toLowerCase() !== "battlestaff");
        const worn = listed.flatMap((item) => {
          const kit = items.get(`${item} (or)`.toLowerCase());
          return kit ? [item, kit] : [item];
        });
        if (worn.length) return { trigger: { kind: "equip", items: [...new Set(worn)] } };
      }
    }
  }
  // "Equip a completed God Book": the six completed books (and a cache ornament of one).
  // "Equip a Damaged God book": the cache names every damaged god book "Damaged book".
  if (/^Equip a completed God book\.?$/i.test(clean(description))) {
    const slots = ["Holy book", "Unholy book", "Book of balance", "Book of war", "Book of law", "Book of darkness"].map((book) => wornVariants(book, items));
    if (slots.every((slot) => slot.length)) return { trigger: { kind: "equip", items: [...new Set(slots.flat())] } };
  }
  if (/^Equip a damaged god book\.?$/i.test(clean(description))) {
    const forms = wornVariants("Damaged book", items);
    if (forms.length) return { trigger: { kind: "equip", items: forms } };
  }
  // "Equip a Full God Dragonhide/Rune/Vestment Set": the pieces the Wiki aligns to one god, one whole
  // set of one god worn at once (each god's coif, body, chaps and bracers; full helm, platebody,
  // legs or skirt and kiteshield; or robe top, legs, mitre, cloak, stole and crozier, as the cache
  // names them). The gods are the six the cache gives those sets for. A piece the Wiki says the task
  // does not need is left out: Raging Echoes' "(does not require a kiteshield)", which a live
  // recording bears out (rsprox.net 1862, 9 Dec 2024: completed in a Saradomin full helm, platebody
  // and plateskirt with no shield), and "(does not require a Crozier)".
  if (/^Equip /i.test(name) && /all pieces aligned to the same god/i.test(description)) {
    const gods = ["Saradomin", "Zamorak", "Guthix", "Armadyl", "Bandos", "Ancient"];
    const notNeeded = /\((?:does not|doesn't) requires? (?:an? )?([a-z' ]+)\)/i.exec(description)?.[1].trim().toLowerCase();
    const needed = (piece: string) => !notNeeded || !piece.toLowerCase().endsWith(notNeeded);
    const wornPieces = (pieces: string[]) => pieces.filter(needed).map((piece) => wornItemOf(piece, items)).filter((piece): piece is string => !!piece);
    const eitherOf = (pieces: string[]): string | string[] | null => {
      const worn = wornPieces(pieces);
      return worn.length === 1 ? worn[0] : worn.length > 1 ? worn : null;
    };
    const sets = gods.map((god) => {
      if (/dragonhide/i.test(name)) return wornPieces([`${god} coif`, `${god} d'hide body`, `${god} chaps`, `${god} bracers`]);
      if (/\brune\b/i.test(name)) return [...wornPieces([`${god} full helm`, `${god} platebody`]), eitherOf([`${god} platelegs`, `${god} plateskirt`]), ...wornPieces([`${god} kiteshield`])].filter((piece): piece is string | string[] => !!piece);
      if (/vestment/i.test(name)) return wornPieces(["robe top", "robe legs", "mitre", "cloak", "stole", "crozier"].map((part) => `${god} ${part}`));
      return [];
    });
    const size = sets[0]?.length ?? 0;
    if (size > 1 && sets.every((set) => set.length === size)) return { trigger: { kind: "equip-any-set", sets } };
  }
  // "Equip an Ornament Kit Item": any item the cache gives an ornamented "(or)" form of (the kits
  // themselves name no worn "(or)" item).
  if (/^Equip an Ornament Kit Item$/i.test(name)) {
    const worn = [...new Set([...items.values()].filter((item) => /\(or\)$/i.test(item) && wornItemOf(item, items)))];
    if (worn.length) return { trigger: { kind: "equip", items: worn } };
  }
  // "Equip any spear (kp)": the cache's karambwan-poisoned spears ("Bronze spear(kp)", ...).
  if (/^Equip any spear \(kp\)$/i.test(name)) {
    const worn = [...new Set([...items.values()].filter((item) => /spear\(kp\)$/.test(item)))];
    if (worn.length) return { trigger: { kind: "equip", items: worn } };
  }
  // "Equip an Eternal Slayer Ring": the cache's "Slayer ring (eternal)" (the description's "Craft and
  // equip an Eternal slayer ring" is the deed the name restates).
  if (/^Equip an Eternal Slayer Ring$/i.test(name)) {
    const ring = wornItemOf("Slayer ring (eternal)", items);
    if (ring) return { trigger: { kind: "equip", items: [ring] } };
  }
  // "Equip a Marksman / Ogre Forester / Ogre Expert / Dragon Archer Chompy Hat": the cache names every
  // rank's hat "Chompy bird hat" and its examine carries the rank ("...: Marksman (125 kills)"), so
  // the task's rank picks its id (Marksman 2983, Ogre Forester 2986, Ogre Expert 2990, Dragon Archer 2993).
  if ((match = /^Equip an? (.+?) Chompy Hat$/i.exec(name))) {
    const rank = match[1].replace(/[.*+?^${}()|[\]\\]/g, function (char) { return "\\" + char; });
    const hat = [...Array(CacheDefinitions.getCounts().items).keys()].find((id) => {
      const item = CacheDefinitions.getItem(id) as { name?: string; examine?: string } | undefined;
      return item?.name === "Chompy bird hat" && new RegExp(`: ${rank} \\(`).test(item.examine ?? "");
    });
    if (hat !== undefined) return { trigger: { kind: "equip", items: [hat] } };
  }
  // "Equip N unique Echo Item(s)": that many different ones of the echo items over time (they share
  // slots, so they are collected). The items are the ones the league's echo bosses drop, as the Wiki
  // lists them (Demonic Pacts League/Echo bosses and echo equipment). An item merely named "Echo ..."
  // is not one: Echo boots are the Fortis Colosseum's, and the Echo axe, pickaxe and harpoon, Echo
  // venator bow and Echo Virtus and Ahrim's robes are Raging Echoes items, never echo drops in
  // Demonic Pacts.
  if ((match = /^Equip (one|two|three|four|\d+) unique Echo Items?$/i.exec(name))) {
    const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4 };
    const count = words[match[1].toLowerCase()] ?? Number(match[1]);
    const uniques = leagueType === 5 ? ["Drygore blowpipe", "Amulet of the monarchs", "Emperor ring", "Devil's element", "Crystal blessing", "Gloves of the Damned", "The dogsword", "Thunder khopesh", "Thousand-dragon ward", "Nature's reprisal", "Sunlight spear", "Sunlit bracers"] : ["Infernal tecpatl", "Fang of the hound", "Shadowflame quadrant", "Devil's element", "Nature's recurve", "V's helm", "King's barrage", "Lithic sceptre", "Drygore blowpipe", "Crystal blessing"];
    const worn: string[] = [];
    for (const unique of uniques) { const item = wornItemOf(unique, items); if (item) worn.push(item); }
    if (worn.length >= count) return { trigger: { kind: "equip-count", items: worn, count } };
  }
  // "Equip a stack of at least N Black Chinchompas": the one worn stack that large (the chinchompa is
  // worn whole, so `count` is the stack the worn one needs).
  if ((match = /^Equip (\d+) Black Chinchompas$/i.exec(name))) {
    const chinchompa = wornItemOf("Black chinchompa", items);
    if (chinchompa) return { trigger: { kind: "equip", items: [chinchompa], count: Number(match[1]) } };
  }
  // "Equip a Monkey Backpack": the base monkey (Monkey Madness II, the cache's one worn "Monkey",
  // id 19556); the transformed backpacks are tasks of their own.
  if (/^Equip a Monkey Backpack$/i.test(name)) {
    const worn = itemIdsNamed("Monkey").filter((id) => Number((CacheDefinitions.getItem(id) as { wearPos?: number } | undefined)?.wearPos) >= 0);
    if (worn.length) return { trigger: { kind: "equip", items: worn } };
  }
  // "Equip a Gilded or Trimmed Wizard Item": the gilded armour page's Armour section (its gilded
  // pieces) or a trimmed/gold-trimmed wizard piece (the wizard robes page's (t) and (g) lists).
  if (/^Equip a Gilded or Trimmed Wizard Item$/i.test(name)) {
    const gilded = (names.sections?.get("gilded equipment#armour") ?? []).filter((piece) => /^Gilded /i.test(piece));
    const wizard = ["Black wizard hat (t)", "Black wizard robe (t)", "Black skirt (t)", "Blue wizard hat (t)", "Blue wizard robe (t)", "Blue skirt (t)", "Black wizard hat (g)", "Black wizard robe (g)", "Black skirt (g)", "Blue wizard hat (g)", "Blue wizard robe (g)", "Blue skirt (g)"].map((piece) => wornItemOf(piece, items)).filter((piece): piece is string => !!piece);
    const worn = [...new Set([...gilded, ...wizard])];
    if (worn.length) return { trigger: { kind: "equip", items: worn } };
  }
  // "Equip Every Godsword": the five godswords worn at some point (they share the weapon slot, so
  // they are collected over time); each one's cache forms count (an ornament of one is that godsword).
  if (/^Equip Every Godsword$/i.test(name)) {
    const swords = ["Armadyl godsword", "Bandos godsword", "Saradomin godsword", "Zamorak godsword", "Ancient godsword"].map((base) => wornVariants(base, items));
    if (swords.every((forms) => forms.length)) return { trigger: { kind: "equip-each", items: swords.map((forms) => (forms.length === 1 ? forms[0] : forms)) } };
  }
  // "Equip every completed God Book": the six books worn at some point (they share the shield slot).
  if (/^Equip Every Completed God Book$/i.test(name)) {
    const books = ["Holy book", "Unholy book", "Book of Balance", "Book of War", "Book of Law", "Book of Darkness"].map((base) => wornVariants(base, items));
    if (books.every((forms) => forms.length)) return { trigger: { kind: "equip-each", items: books.map((forms) => (forms.length === 1 ? forms[0] : forms)) } };
  }
  // "Equip all of the Cerberus Boots": the three boots worn at some point (they share the boot slot),
  // or the Avernic treads (max) alone.
  if (/^Equip all of the Cerberus Boots$/i.test(name)) {
    const boots = ["Primordial boots", "Pegasian boots", "Eternal boots"].map((base) => wornVariants(base, items));
    if (boots.every((forms) => forms.length)) {
      const trigger: Trigger = { kind: "equip-each", items: boots.map((forms) => (forms.length === 1 ? forms[0] : forms)) };
      const max = wornVariants("Avernic treads (max)", items);
      if (max.length) trigger.any = max.length === 1 ? max[0] : max;
      return { trigger };
    }
  }
  // "Equip a full set of Yakhide Armour": the cache names both pieces "Yak-hide armour" (the worn ids
  // 10822 body and 10824 legs), so it is that name's worn ids, both worn at once.
  if (/^Equip a full set of Yakhide Armour$/i.test(name)) {
    const worn = itemIdsNamed("Yak-hide armour").filter((id) => Number((CacheDefinitions.getItem(id) as { wearPos?: number } | undefined)?.wearPos) >= 0);
    if (worn.length > 1) return { trigger: { kind: "equip-all", items: worn } };
  }
  // "Restore 75 or more Prayer Points at any altar": one prayer there restoring at least that
  // (altars:prayed's restored). A place, or an exact amount, is not this.
  if ((match = /^Restore (\d+) or more Prayer Points at any altar\.?$/i.exec(clean(description)))) {
    return { trigger: { kind: "prayer-restore", amount: Number(match[1]), count: 1 } };
  }
  // "Use a prayer altar to restore 90 prayer points in Prifddinas": that much restored at an altar
  // inside the place (the altar's own tile is inside it).
  if ((match = /^Use a prayer altar to restore (\d+) prayer points? in (.+?)\.?$/i.exec(clean(description)))) {
    const place = placeNamed(match[2]);
    return place ? { trigger: { kind: "prayer-restore", amount: Number(match[1]), place, count: 1 } } : {};
  }
  // A condition, or a group the description names ("Chop any kind of logs", "Catch any butterfly"):
  // no single item or NPC stands for it.
  if (CONDITION.test(clean(description)) || /\bany\b/i.test(clean(description))) return {};
  // "Equip either the Crystal Helmet, Body or Legs": the Crystal armour section's three pieces.
  // "Crystal Helmet" is the Crystal helm page, whose ids the cache duplicates, so it is no subject alias.
  if (/^Equip either the Crystal Helmet, Crystal body or Crystal legs$/i.test(clean(description))) {
    const bases = (names.sets?.get("crystal armour") ?? []).flat();
    const forms = bases.flatMap((piece) => {
      const named = items.get(piece.toLowerCase());
      if (!named) return [];
      const variants = wornVariants(named, items);
      return variants.some((form) => /\(inactive\)$/i.test(form)) ? variants : [named];
    });
    if (forms.length) return { trigger: { kind: "equip", items: [...new Set(forms)] } };
  }
  // The description's list: "Equip either a Saradomin Cape, a Zamorak Cape or a Guthix Cape" (any
  // one), "Equip an Archer's Ring, a Berserker Ring, a Seer's Ring and a Warrior Ring" (all at
  // once), "Equip an Adamant Platebody, a Adamant Full Helm and either some Adamant Platelegs or an
  // Adamant Plateskirt" (all, the last either of two).
  if (/^Equip /i.test(name) && (match = /^Equip (?:either )?(.+)$/i.exec(clean(description)))) {
    const list = match[1];
    const article = (part: string) => part.replace(/^(?:a pair of |an? |the |some )/i, "").trim();
    const anyOf = / or /.test(list) && !/ and /.test(list);
    if (anyOf && /,| or /.test(list)) {
      // A linked page that is not itself an item ("Crystal Helmet") is what that page names.
      // A piece with an inactive form still counts when it has degraded.
      const resolveWorn = (part: string): string[] | null => {
        const one = wornNamed(part, items);
        if (one) return [one];
        const versions = names.subjects?.get(part.toLowerCase());
        return versions?.length ? versions : null;
      };
      const named = list.split(/,\s*(?:or )?|\s+or\s+/).map(article).filter(Boolean).map(resolveWorn);
      if (named.length > 1 && named.every((part) => part?.length)) return { trigger: { kind: "equip", items: [...new Set((named as string[][]).flat())] } };
    } else if (/ and /.test(list)) {
      const slots = list.split(/,\s*(?:and )?|\s+and\s+/).map((part) => part.trim()).filter(Boolean).map((part) => {
        const either = /^either (.+?) or (.+)$/i.exec(part);
        if (!either) return wornNamed(article(part), items);
        const options = [either[1], either[2]].map((each) => wornNamed(article(each), items));
        return options.every(Boolean) ? (options as string[]) : null;
      });
      if (slots.length > 1 && slots.every(Boolean)) return { trigger: { kind: "equip-all", items: slots as Array<string | string[]> } };
    }
  }
  // "Equip a Tyras helm": the cache item worn. A group ("an Elemental Staff", "a Dragon weapon") is no item.
  // A name the cache spells otherwise is the description's, as it stands ("Equip an Enchanted Slayer
  // Staff": "an Slayer's staff (e)"; "a pair of Dragon Claws"), or the versions its page names, any
  // one worn ("Equip the Webweaver": Webweaver bow, charged or not).
  if ((match = /^Equip (?:a |an |the |some |your )?(.+)$/i.exec(name))) {
    if (PLACE.test(clean(description).replace(/^Equip (?:a |an |the |some |your )?/i, "").replace(match[1], ""))) return {};
    const said = /^Equip (?:a pair of |an? |the |some |your )?(.+?)\.?$/i.exec(description)?.[1] ?? "";
    const item = wornNamed(match[1], items) ?? wornNamed(said, items);
    if (item) return { trigger: { kind: "equip", items: [item] } };
    const versions = names.subjects?.get(said.toLowerCase());
    return versions ? { trigger: { kind: "equip", items: versions } } : {};
  }
  // "Pickpocket an uncut diamond from a TzHaar-Hur", "Pickpocket a gnome for a King Worm",
  // "Pickpocket an elite clue scroll from a hero": that item in the pocket's loot
  // (thieving:loot); a clue scroll is its tier's scroll or scroll box, as the pocket hands either.
  if (/^Pickpocket /i.test(name) && ((match = /^Pickpocket (?:an? |some )?(.+?) from (?:an? |the )?(.+)$/i.exec(clean(description)))
    || ((match = /^Pickpocket (?:an? |the )?(.+?) for (?:an? |some )?(.+)$/i.exec(clean(description))) && (match = [match[0], match[2], match[1]] as unknown as RegExpExecArray)))) {
    const clue = /^(beginner|easy|medium|hard|elite|master) clue scroll$/i.exec(match[1]);
    const loot = clue ? [`Clue scroll (${clue[1].toLowerCase()})`, `Scroll box (${clue[1].toLowerCase()})`].map((each) => items.get(each.toLowerCase()) ?? null) : [itemNamed(match[1], items)];
    const npc = npcNamed(match[2], npcs);
    if (npc && loot.length && loot.every(Boolean)) return { trigger: { kind: "pickpocket-loot", npcs: [npc], items: loot as string[], count: 1 } };
  }
  // "Pickpocket a knight of varlamore 20 times": the NPC's pocket picked; the description's
  // alternatives stand for the name ("Pickpocket a Citizen": "Pickpocket a Man or a Woman").
  if ((match = /^Pickpocket (.+)$/i.exec(name))) {
    const { count, subject } = countAndSubject(match[1]);
    const said = /^(?:.*?\bpickpocket) (?:from )?(?:an? |the )?(.+?)(?: \d+ times)?$/i.exec(clean(description))?.[1] ?? subject;
    const parts = said.split(/,\s*|\s+or\s+/).map((part) => part.replace(/^(?:an? |the )/i, "").trim()).filter(Boolean);
    if (parts.some((part) => PLACE.test(part.replace(/^[A-Z]/, "x")))) return {};
    const accepted = (parts.length > 1 ? parts : [subject]).map((part) => npcNamed(part, npcs));
    if (accepted.some((npc) => npc === null)) return {};
    return { trigger: { kind: "pickpocket", npcs: [...new Set(accepted as string[])], count } };
  }
  const verb = /^([A-Za-z]+) (.+)$/.exec(name);
  const forms = verb ? PRODUCE_VERBS[verb[1].toLowerCase()] : undefined;
  if (verb && forms) {
    // A trailing league region ("Chop 100 Maples in Tirannwn", "Catch 50 Karambwan on Karamja") is
    // counted only there (`area`, as kill tasks); any other place is no plain count.
    // So is a named place the server has the bounds of ("Cook 20 Sharks in Darkmeyer", "Craft a
    // Lava Rune at the Fire Altar"); the name's and the description's must be the same one.
    const namedSpot = placeOf(leagueAreaOf(verb[2]).text), saidSpot = placeOf(leagueAreaOf(clean(description)).text);
    if (namedSpot.place && saidSpot.place && namedSpot.place !== saidSpot.place) return {};
    const spot = namedSpot.place ?? saidSpot.place;
    const named = { ...leagueAreaOf(verb[2]), text: namedSpot.text };
    const said = { ...leagueAreaOf(clean(description)), text: saidSpot.text };
    const area = named.area ?? said.area;
    const { count, subject } = countAndSubject(named.text);
    const lowerVerb = verb[1].toLowerCase();
    const describedSubject = countAndSubject(said.text.replace(/^[A-Za-z]+ /, "")).subject;
    const restDescription = said.text.split(" ").slice(1).join(" ");
    if (PLACE.test(subject) || PLACE.test(restDescription.replace(new RegExp(subject.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), "").replace(new RegExp(describedSubject.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), ""))) return {};
    if (CONDITION.test(said.text)) return {};
    // A skill's page for the subject ("Craft some [[Crafting#Pottery|Pottery]]") is that skill's
    // products, no one item.
    if (SKILLS[describedSubject.toLowerCase()]) return {};
    const withArea = (trigger: Trigger) => ({ trigger: { ...trigger, ...(area === null ? {} : { area }), ...(spot ? { place: spot } : {}) } });
    // The name's subject, else the description's ("Clean a Grimy Guam": "a grimy guam leaf";
    // "Mine 10 Silver": "10 silver ore").
    for (const candidate of [subject, describedSubject]) {
      // A herb is cleaned into its clean self: "Clean 15 Grimy Tarromin" counts the Tarromin.
      const made = lowerVerb === "clean" ? candidate.replace(/^Grimy /i, "") : candidate;
      // "Snare a Bird" is any bird snared: no one creature.
      if (lowerVerb === "snare" && /^birds?$/i.test(made)) return {};
      if (lowerVerb === "catch" || lowerVerb === "snare") {
        // A fish is caught raw; anything else caught is a creature hunted ("Catch 500 Chinchompas").
        const fish = itemNamed(made, items, ["Raw "]) ?? (/^Raw /i.test(made) ? itemNamed(made, items) : null);
        if (fish) return withArea({ kind: "produce", items: [fish], count });
        // "Red chinchompa (Hunter)s": the link's target, plural after it.
        // ... or the NPC its page names ("Red chinchompa (Hunter)": the Carnivorous chinchompa).
        const creature = npcNamed(made.replace(/ \(Hunter\)s?$/i, ""), npcs) ?? npcNamed(made.replace(/ \(Hunter\)s$/i, " (Hunter)"), npcs);
        if (creature) return withArea({ kind: "hunt", npcs: [creature], count });
        continue;
      }
      if (lowerVerb === "chop") {
        // A tree chopped is its logs ("Chop 100 Maples", "100 Maple tree"): never a "tree" item.
        const tree = made.replace(/^down (?:an? )?/i, "").replace(/\s+trees?$/i, "").replace(/s$/i, "");
        const logs = itemNamed(/logs?$/i.test(made) ? made : `${tree} logs`, items);
        if (logs) return withArea({ kind: "produce", items: [logs], count });
        continue;
      }
      // Something cooked is cooked: the description's "raw" is what goes on the fire.
      const what = lowerVerb === "cook" ? made.replace(/^raw /i, "") : made;
      const item = itemNamed(what, items, forms) ?? (/^(make|create|brew)$/.test(lowerVerb) ? potionNamed(what, items) : null);
      // A page of several items, any of them made ("Mine 15 Granite": its three weights; "30 chunks of").
      const versions = item ? null : names.subjects?.get(what.replace(/^chunks? of /i, "").toLowerCase());
      if (versions) return withArea({ kind: "produce", items: versions, count });
      if (item && !(lowerVerb === "cook" && /^Raw /.test(item))) return withArea({ kind: "produce", items: [item], count });
    }
    return {};
  }
  return {};
}

/**
 * A task the cache does not carry: its category from its name (ours; the Wiki has no type). The rules
 * follow how the cache files the current league's tasks: quests Quest; kills and almost every Equip
 * Combat; clue scrolls and the minigames Minigame; levels, agility courses, gathering and making Skill;
 * the rest (visits, oddities) Other.
 */
function ruleCategory(name: string, trigger?: Trigger): number {
  if (trigger?.kind === "quest") return CATEGORY.quest;
  if (trigger?.kind === "kill" || /^(Defeat|Kill|Equip) /.test(name)) return CATEGORY.combat;
  if (trigger) return CATEGORY.skill;
  if (/Clue Scrolls?|Treasure Trail/i.test(name)) return CATEGORY.minigame;
  if (/Agility Course|Rooftop|Laps? of|Slayer Task/i.test(name)) return CATEGORY.skill;
  if (MINIGAMES.test(name)) return CATEGORY.minigame;
  if (/^(Reach|Achieve|Gain|Obtain) .*(Level|XP|Experience|Points)/i.test(name)) return CATEGORY.skill;
  if (/^(Catch|Chop|Mine|Fish|Cook|Smith|Smelt|Craft|Fletch|Burn|Light|Make|Create|Brew|Clean|Pickpocket|Steal|Plant|Harvest|Cast|Enchant|Pray|Bury|Runecraft|Build|Tan|Spin|Weave|Grind|Mix|String|Obtain|Fill|Check|Gain)\b/i.test(name)) return CATEGORY.skill;
  return CATEGORY.other;
}

// ---- a past league's era cache --------------------------------------------------------------------

/** The catalog's categories (enum 3411's names, the same since Trailblazer). */
const CATEGORY_NAMES: Record<number, string> = { 1: "Skill", 2: "Combat", 3: "Quest", 4: "Achievement", 5: "Minigame", 6: "Other" };

/**
 * The era cache's category and area ids as the catalog and the client use them now.
 * - Category: the era's enum 3411 must name the id as the catalog does (1 Skill, 2 Combat, 3 Quest,
 *   4 Achievement, 5 Minigame, 6 Other), so it is kept.
 * - Area: an era id keeps its number when the current area enum (3412) names it the same, else it
 *   takes the one current id of that name; either way it must be one of the catalog's areas (the
 *   Wiki regions' ids the list filters by). Trailblazer Reloaded's and Raging Echoes' ids all keep
 *   their numbers: Kourend & Kebos is 10 in both (the current enum names 20 so too, which their tasks
 *   do not use).
 */
function eraIds(league: League, era: EraLeague, areas: Record<string, number>) {
  const current = CacheDefinitions.getEnumValues(AREA_ENUM);
  const catalogAreas = new Set(Object.values(areas));
  const category = (id: number) => {
    if (!CATEGORY_NAMES[id] || era.categories.get(id) !== CATEGORY_NAMES[id]) {
      throw new Error(`${league.key}: era category ${id} is "${era.categories.get(id)}", the catalog's "${CATEGORY_NAMES[id]}"`);
    }
    return id;
  };
  const area = (id: number) => {
    const name = era.areas.get(id);
    if (name === undefined) throw new Error(`${league.key}: the era's area enum has no ${id}`);
    const named = [...current.entries()].filter(([, value]) => value === name).map(([key]) => key);
    const mapped = current.get(id) === name ? id : named.length === 1 ? named[0] : undefined;
    if (mapped === undefined || !catalogAreas.has(mapped)) {
      throw new Error(`${league.key}: era area ${id} "${name}" is no catalog area (enum ${AREA_ENUM} now: ${named.join("/") || "no such name"})`);
    }
    return mapped;
  };
  return { category, area };
}

const sameName = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]/g, "") === b.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Each Wiki row's era task, in the rows' order: by the Wiki's id, the task struct's id (param 873),
 * and by name where two tasks share an id. Every row has one and every era task is on one row, with
 * the same tier.
 */
function eraTasksOf(league: League, era: EraLeague, wikiRows: WikiRow[]): EraTask[] {
  const byId = groupBy(era.tasks, (task) => String(task.id));
  const used = new Set<EraTask>();
  const joined = wikiRows.map((row) => {
    const candidates = byId.get(String(row.id)) ?? [];
    const task = candidates.length === 1 ? candidates[0] : candidates.find((each) => sameName(each.name, plain(row.name)));
    if (!task) throw new Error(`${league.key}: the era cache (OpenRS2 ${league.era!.openrs2}) has no task ${row.id} for "${plain(row.name)}"`);
    if (used.has(task)) throw new Error(`${league.key}: era task ${task.id} "${task.name}" is on two Wiki rows`);
    used.add(task);
    if (TIERS[row.tier] !== task.tier) throw new Error(`${league.key}: "${plain(row.name)}" is ${row.tier} on the Wiki, tier ${task.tier} in the era cache`);
    return task;
  });
  const missing = era.tasks.filter((task) => !used.has(task));
  if (missing.length) throw new Error(`${league.key}: era tasks without a Wiki row: ${missing.map((task) => `${task.id} "${task.name}"`).join("; ")}`);
  return joined;
}

// ---- the cache's own league -----------------------------------------------------------------------

/**
 * The tasks of the league the cache carries, in its list's order: the cache row gives the name,
 * description, tier, area and category; the Wiki row of the same id (= position) the requirements,
 * the pact flag and the fuller description the trigger is derived from. A row the cache marks as not in this league is left out, and so is a
 * row the Wiki has no row for (reported); every Wiki row must have its task.
 */
/** The cache league's tasks no rule maps, with the description the rules read (`--unmapped <file>`). */
const unmappedRows: string[] = [];

/** A cache task row the league never had (no Wiki row): the client is sent it as not in this league. */
interface HiddenRow { position: number; rowId: number; name: string }

function cacheLeagueTasks(league: League, wikiRows: WikiRow[], names: Names, report: string[]): { tasks: Task[]; hidden: HiddenRow[] } {
  const wikiById = new Map<number, WikiRow>();
  for (const row of wikiRows) {
    if (wikiById.has(row.id)) throw new Error(`${league.key}: Wiki id ${row.id} is on two rows`);
    wikiById.set(row.id, row);
  }
  const tasks: Task[] = [];
  const renamed: string[] = [];
  const skipped: string[] = [];
  const hidden: HiddenRow[] = [];
  for (const row of cacheList()) {
    if (!row.inLeague) { skipped.push(`${row.position} "${row.name}"`); continue; }
    const wiki = wikiById.get(row.position);
    // A row the Wiki's list doesn't have is not one of the league's tasks as players had them: rev 243
    // adds position 1593 "Reach Level 99 Sailing" to the list though the league had no Sailing (no
    // Demonic Pacts task mentions it, and the league is over), the next league's. It is left out,
    // reported, and listed as `hiddenRows` so the client's list hides it too (Catalog.LeagueTasks).
    if (!wiki) { hidden.push({ position: row.position, rowId: row.rowId, name: row.name }); continue; }
    wikiById.delete(row.position);
    if (!TIER_NAMES[row.tier]) throw new Error(`${league.key}: position ${row.position} has tier ${row.tier}`);
    if (plain(wiki.name).toLowerCase() !== row.name.toLowerCase()) renamed.push(`${row.position}: Wiki "${plain(wiki.name)}", cache "${row.name}"`);
    // The trigger reads the Wiki's description, which keeps what the cache's short one drops
    // ("Reach level 10 in any skill (not including Agility and Hitpoints)"); the task shows the cache's.
    const derived = deriveTrigger(row.name, plainTargets(wiki.description), names, wiki.description, league.type);
    const task: Task = {
      id: slug(row.name), wikiId: wiki.id, name: row.name, description: row.description, tier: row.tier, points: league.points[row.tier],
      area: row.area, category: row.category, categorySource: "cache",
      requirements: [plain(wiki.s), plain(wiki.other)].filter(Boolean).join("; "), skills: skillsOf(wiki.s), position: row.position,
    };
    if (wiki.pactTask) task.pactTask = true;
    if (derived.trigger) task.trigger = derived.trigger;
    else unmappedRows.push([task.id, row.name, plainTargets(wiki.description)].join("\t"));
    tasks.push(task);
  }
  if (wikiById.size) throw new Error(`${league.key}: Wiki rows with no task in the cache's list: ${[...wikiById.keys()].join(", ")}`);
  for (const [id, group] of groupBy(tasks, (task) => task.id)) {
    if (group.length > 1) throw new Error(`${league.key}: the cache names two tasks "${group[0].name}" (${id})`);
  }
  if (renamed.length) report.push(`${league.key}: named as the cache has them: ${renamed.join("; ")}`);
  if (skipped.length) report.push(`${league.key}: cache rows not in this league: ${skipped.join("; ")}`);
  if (hidden.length) report.push(`${league.key}: cache rows with no Wiki row, left out and hidden from the client's list: ${hidden.map((row) => `${row.position} "${row.name}"`).join("; ")}`);
  return { tasks, hidden };
}

function summarise(league: League, tasks: Task[], duplicateWikiIds: string[], unmapped: string[], report: string[]) {
  const perTier = TIER_NAMES.slice(1).map((label, index) => `${label} ${tasks.filter((task) => task.tier === index + 1).length}`).join(", ");
  const triggers = new Map<string, number>();
  for (const task of tasks) if (task.trigger) triggers.set(task.trigger.kind, (triggers.get(task.trigger.kind) ?? 0) + 1);
  const pacts = tasks.filter((task) => task.pactTask).length;
  report.push(`${league.name}: ${tasks.length} tasks (${perTier}); ${tasks.reduce((sum, task) => sum + task.points, 0)} points; category from cache ${tasks.filter((task) => task.categorySource === "cache").length}, by rule ${tasks.filter((task) => task.categorySource === "rule").length}, from the era cache ${tasks.filter((task) => task.categorySource === "era").length}${pacts ? `; pact tasks ${pacts}` : ""}`);
  report.push(`  triggers: ${[...triggers.entries()].map(([kind, count]) => `${kind} ${count}`).join(", ") || "none"}; without one ${tasks.filter((task) => !task.trigger).length}`);
  if (duplicateWikiIds.length) report.push(`  Wiki ids used twice (the Wiki's error, kept as is): ${duplicateWikiIds.join("; ")}`);
  if (unmapped.length) report.push(`  kill tasks without a matching cache NPC (${unmapped.length}): ${unmapped.join(" | ")}`);
}

// ---- main -----------------------------------------------------------------------------------------

async function wikitextOf(league: League, options: { from?: string; save?: string }): Promise<string> {
  if (options.from && (!options.save || fs.existsSync(path.join(options.from, `${league.key}.wikitext`)))) return fs.readFileSync(path.join(options.from, `${league.key}.wikitext`), "utf8");
  if (league.offline) throw new Error(`${league.key}: no live source; pass --from <dir> holding ${league.key}.wikitext (see the LEAGUES entry)`);
  const url = `https://oldschool.runescape.wiki/w/${league.page}?action=raw`;
  const text = await wikiText(url);
  if (options.save) {
    fs.mkdirSync(options.save, { recursive: true });
    fs.writeFileSync(path.join(options.save, `${league.key}.wikitext`), text);
  }
  return text;
}

/**
 * The monsters a kill task names before a place ("Defeat a [[Drake]] in the [[Karuulm Slayer
 * Dungeon]]"): their Wiki pages, read for where they live.
 */
function homePagesOf(wikitext: string): string[] {
  const pages: string[] = [];
  for (const [, description] of wikitext.matchAll(/\{\{(?:DPL|REL|TRL|League)TaskRow\|[^|]*\|([^\n]*?)\|s=/g)) {
    const subject = /^(?:Defeat|Kill|Slay) (?:an? |the |some |\d+ )?\[\[([^\]|#]+)/.exec(description);
    if (subject && /\b(?:in|on|at|inside|within|beneath|underneath|under)\b (?:the )?(?:\[\[|[A-Z])/.test(description.slice(subject.index + subject[0].length))) pages.push(subject[1].trim());
  }
  return pages;
}

/** The sets an equip task names by link ("a full set of [[Armadyl armour|...]]", "any piece of the [[Infinity robes]]"). */
function setPagesOf(wikitext: string): string[] {
  const pages: string[] = [];
  for (const [, name, description] of wikitext.matchAll(/\{\{(?:DPL|REL|TRL|League)TaskRow\|([^|]*)\|([^\n]*?)\|s=/g)) {
    if (!/^Equip /i.test(name)) continue;
    const link = /\b(?:full set of|full|piece of)\s+(?:the |any )?(?:[a-z0-9]+ ){0,3}\[\[([^\]|#]+)/i.exec(description);
    if (link) pages.push(link[1].trim());
  }
  return pages;
}

/**
 * A set's pieces as its Wiki page tabulates them: each {{Infotable Bonuses}} or {{Skill outfit}}
 * a table (Void Knight equipment has three, one per helm), else the pieces its {{Infobox Set}}
 * pictures link to.
 */
function setListsOf(wikitext: string): string[][] {
  const lists = [...wikitext.matchAll(/\{\{(?:Infotable Bonuses|Skill outfit)\|([^{}]*)\}\}/g)]
    .map((match) => match[1].split("|").map((arg) => arg.trim()).filter((arg) => arg && !arg.includes("=")).map((arg) => arg.replace(/#.*$/, "")));
  if (lists.length) return lists;
  const infobox = /\{\{Infobox Set[\s\S]*?\|image\s*=([^\n]*)/.exec(wikitext);
  // Beekeeper's outfit pictures its pieces with {{plinkp}}, Void Knight equipment with link=.
  const pictured = infobox ? [...infobox[1].matchAll(/(?:link=|\{\{plinkp\|)([^\]|}]+)/g)].map((match) => match[1].trim()) : [];
  return pictured.length ? [pictured] : [];
}

/**
 * The pieces a stretch of wikitext tabulates: its {{Infotable Bonuses}} args (a "#Unpoisoned" suffix
 * dropped), else its {{plinkt}}/{{plinkp}} links ("Ornamental armour"'s Other section of amulets).
 */
function tablePieces(wikitext: string): string[] {
  const tables = [...wikitext.matchAll(/\{\{Infotable Bonuses\|([^{}]*)\}\}/g)].flatMap((match) => match[1].split("|").map((arg) => arg.trim()).filter((arg) => arg && !arg.includes("=")).map((arg) => arg.replace(/#.*$/, "")));
  if (tables.length) return [...new Set(tables)];
  return [...new Set([...wikitext.matchAll(/\{\{plink[pt]\|([^|}]+)/gi)].map((match) => match[1].trim().replace(/#.*$/, "")))];
}

/** A heading's body, through the next heading of the same level or higher. */
function wikiSection(wikitext: string, title: string): string | null {
  const heading = new RegExp(`^(=+)\\s*${title.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&")}\\s*\\1\\s*$`, "im");
  const start = heading.exec(wikitext);
  if (!start) return null;
  const rest = wikitext.slice(start.index + start[0].length);
  const next = new RegExp(`^={2,${start[1].length}}[^=]`, "m").exec(rest);
  return rest.slice(0, next ? next.index : undefined);
}

/**
 * Equip tasks that point at a page section ("Dragon equipment#Weapons", "Mithril equipment" whose
 * label is "Mithril weapon"): the page and the section the items are tabulated in.
 */
function sectionRefsOf(wikitext: string): Array<{ page: string; section: string }> {
  const refs: Array<{ page: string; section: string }> = [];
  for (const [, description] of wikitext.matchAll(/\{\{(?:DPL|REL|TRL|League)TaskRow\|[^|]*\|([^\n]*?)\|s=/g)) {
    if (!/^Equip /i.test(description)) continue;
    for (const link of description.matchAll(/\[\[([^\]|#]+)(?:#([^\]|]+))?\|([^\]]+)\]\]/g)) {
      const section = (link[2] ?? (/weapon$/i.test(link[3].trim()) ? "Weapons" : "")).trim();
      if (section) refs.push({ page: link[1].trim(), section });
    }
  }
  return refs;
}

/**
 * Where the Wiki says a monster lives: each {{LocLine}}'s location (its first link), else its
 * infobox's. A monster that lives in one place only is killed there whatever a task adds.
 */
/**
 * The pages a task's deed links its subject to where the link's title is no cache item or NPC
 * ("Create a [[Mithril Grapple]]", "Catch 150 [[Red chinchompa (Hunter)]]s"), saved as
 * `<dir>/subjects/<page>.wikitext` (the redirect followed: Mithril Grapple is Mith grapple's page).
 */
const SUBJECT_LINK = /^(?:Equip|Make|Create|Craft|Mine|Catch|Chop|Fletch|Blow|Smith|Cook|Brew|Successfully \w+|Trap|Snare|Smelt|Cut)(?: (?:either|any|a|an|the|some|\d+|pair of|chunks of))* \[\[([^\]|#]+)/i;
function subjectPagesOf(wikitext: string, names: Names): string[] {
  const pages: string[] = [];
  for (const [, description] of wikitext.matchAll(/\{\{(?:DPL|REL|TRL|League)TaskRow\|[^|]*\|([^\n]*?)\|s=/g)) {
    const title = SUBJECT_LINK.exec(description)?.[1].trim();
    if (title && !names.items.has(title.toLowerCase()) && !names.npcs.has(title.toLowerCase())) pages.push(title.replace(/^./, (first) => first.toUpperCase()));
  }
  return pages;
}

/** The in-game names an item, monster or NPC page's infoboxes give (`|name = Mith grapple`, `|name1 = Granite (500g)`). */
function infoboxNames(wikitext: string, templates: string[]): string[] {
  // "{{Infobox Item\n|name = ..." opens on its own line.
  const text = wikitext.replace(/\{\{(Infobox [A-Za-z]+)[ \t]*\r?\n/g, "{{$1");
  return [...new Set(templates.flatMap((template) => templateCalls(text, template)).flatMap((args) => args
    .map((arg) => /^\s*name\d*\s*=\s*(.+?)\s*$/s.exec(arg)?.[1]).filter((name): name is string => !!name)))];
}

/** The NPC pages the talk and pet tasks link to ("Talk to a [[Gladiator (Fortis Colosseum)]]"), saved as `<dir>/npcs/<page>.wikitext`. */
function operatedPagesOf(wikitext: string): string[] {
  const pages: string[] = [];
  for (const [, description] of wikitext.matchAll(/\{\{(?:DPL|REL|TRL|League)TaskRow\|(?:Talk to|Pet) [^|]*\|([^\n]*?)\|s=/g)) {
    const subject = /^(?:Talk to|Pet) (?:any |an? |the )?(?:\[\[[^\]]+\]\]'s )?\[\[([^\]|#]+)/i.exec(description);
    // A title's first letter is the Wiki's capital ("[[port master]]" is Port master).
    if (subject) pages.push(subject[1].trim().replace(/^./, (first) => first.toUpperCase()));
  }
  return pages;
}

/** Every NPC id an NPC page's infoboxes give (`|id = 7668, 14183`, `|id1 = 12834`). */
function npcIdsOf(wikitext: string): number[] {
  return [...wikitext.matchAll(/^\|\s*id\d*\s*=([^\n]*)$/gm)].flatMap((match) => match[1].split(",").map((id) => Number(id.trim()))).filter(Number.isInteger);
}

/** The cache items of a name, less banknotes and bank placeholders. */
function itemIdsNamed(name: string): number[] {
  const ids: number[] = [];
  for (let id = 0; id < CacheDefinitions.getCounts().items; id++) {
    const item = CacheDefinitions.getItem(id);
    if (item?.name?.toLowerCase() === name.toLowerCase() && !(item.noteTemplate >= 0) && !(item.placeholderTemplate >= 0)) ids.push(id);
  }
  return ids;
}

/** The cache NPCs of a name. */
function npcIdsNamed(name: string): number[] {
  const ids: number[] = [];
  for (let id = 0; id < CacheDefinitions.getCounts().npcs; id++) if (CacheDefinitions.getNpc(id)?.name?.toLowerCase() === name.toLowerCase()) ids.push(id);
  return ids;
}

/** The cache NPCs of a name whose menu has the option ("Talk-to", "Pet"). */
function npcIdsWithOption(name: string, option: string): number[] {
  const ids: number[] = [];
  for (let id = 0; id < CacheDefinitions.getCounts().npcs; id++) {
    const npc = CacheDefinitions.getNpc(id);
    if (npc?.name?.toLowerCase() === name.toLowerCase() && (npc.actions ?? []).some((action: string | null) => action?.toLowerCase() === option)) ids.push(id);
  }
  return ids;
}

function homesOf(wikitext: string): string[] {
  const firstLink = (text: string) => /\[\[([^\]|#]+)/.exec(text)?.[1].trim() ?? text.replace(/\(.*$/, "").trim();
  const lines = [...wikitext.matchAll(/\{\{LocLine\b[\s\S]*?\|\s*location\s*=([^|\n]*)/g)].map((match) => firstLink(match[1]));
  if (lines.length) return lines;
  const infobox = /^\|\s*location\s*=(.*)$/m.exec(wikitext);
  return infobox ? [firstLink(infobox[1])] : [];
}

/** A Wiki page by its title, following a redirect; saved as <dir>/<kind>/<title>.wikitext like the task pages. */
async function wikiPageOf(kind: string, page: string, options: { from?: string; save?: string }): Promise<string> {
  const file = `${fileSafe(page.replace(/ /g, "_").replace(/\//g, "_"))}.wikitext`;
  if (options.from && (!options.save || fs.existsSync(path.join(options.from, kind, file)))) return fs.readFileSync(path.join(options.from, kind, file), "utf8");
  let title = page;
  let text = "";
  for (let hop = 0; hop < 3; hop++) {
    const url = `https://oldschool.runescape.wiki/w/${encodeURIComponent(title.replace(/ /g, "_")).replace(/%2F/g, "/")}?action=raw`;
    text = await wikiText(url);
    const redirect = /^#REDIRECT\s*\[\[([^\]#|]+)/i.exec(text);
    if (!redirect) break;
    title = redirect[1].trim();
  }
  if (options.save) {
    fs.mkdirSync(path.join(options.save, kind), { recursive: true });
    fs.writeFileSync(path.join(options.save, kind, file), text);
  }
  return text;
}

/**
 * A set page, following a redirect. A redirect at a section ("Crystal armour" is Crystal
 * equipment's Crystal armour heading) is that section, so the page's other tables are not the set.
 */
async function setPageOf(page: string, options: { from?: string; save?: string }): Promise<string> {
  const file = `${fileSafe(page.replace(/ /g, "_").replace(/\//g, "_"))}.wikitext`;
  if (options.from && (!options.save || fs.existsSync(path.join(options.from, "sets", file)))) return fs.readFileSync(path.join(options.from, "sets", file), "utf8");
  let title = page;
  let section: string | null = null;
  let text = "";
  for (let hop = 0; hop < 3; hop++) {
    const url = `https://oldschool.runescape.wiki/w/${encodeURIComponent(title.replace(/ /g, "_")).replace(/%2F/g, "/")}?action=raw`;
    text = await wikiText(url);
    const redirect = /^#REDIRECT\s*\[\[([^\]#|]+)(?:#([^\]|]+))?\]\]/i.exec(text);
    if (!redirect) break;
    title = redirect[1].trim();
    if (redirect[2]) section = redirect[2].trim();
  }
  if (section) text = wikiSection(text, section) ?? text;
  if (options.save) {
    fs.mkdirSync(path.join(options.save, "sets"), { recursive: true });
    fs.writeFileSync(path.join(options.save, "sets", file), text);
  }
  return text;
}

/** A page title as a saved file's name: the characters Windows refuses in one ("Guide:Raging_Echoes_League/..."). */
function fileSafe(name: string): string {
  return name.replace(/[:*?"<>|]/g, "_");
}

/** A place's Wiki page, saved as <dir>/places/<page>.wikitext like the task pages. */
async function placePageOf(page: string, options: { from?: string; save?: string }): Promise<string> {
  if (options.from && (!options.save || fs.existsSync(path.join(options.from, "places", `${fileSafe(page)}.wikitext`)))) return fs.readFileSync(path.join(options.from, "places", `${fileSafe(page)}.wikitext`), "utf8");
  const url = `https://oldschool.runescape.wiki/w/${encodeURIComponent(page).replace(/%2F/g, "/")}?action=raw`;
  const text = await wikiText(url);
  if (options.save) {
    fs.mkdirSync(path.dirname(path.join(options.save, "places", `${fileSafe(page)}.wikitext`)), { recursive: true });
    fs.writeFileSync(path.join(options.save, "places", `${fileSafe(page)}.wikitext`), text);
  }
  return text;
}

function serialise(output: Record<string, unknown>): string {
  // Each task on its own line, so the file diffs by task.
  const leagues = output.leagues as Record<string, { tasks: Task[]; [key: string]: unknown }>;
  const placesOut = (output.places ?? {}) as Record<string, unknown>;
  const header = JSON.stringify({ ...output, places: undefined, leagues: undefined }, null, 2).replace(/\n}$/, "");
  // Each place on its own line too.
  const placeLines = Object.entries(placesOut).map(([key, place]) => `    ${JSON.stringify(key)}: ${JSON.stringify(place)}`);
  const placesPart = placeLines.length ? `,\n  "places": {\n${placeLines.join(",\n")}\n  }` : "";
  const parts: string[] = [];
  for (const [type, league] of Object.entries(leagues)) {
    const { tasks, ...rest } = league;
    const fields = JSON.stringify(rest, null, 4).replace(/^\{\n|\n\}$/g, "").split("\n").map((line) => `  ${line}`).join("\n");
    parts.push(`    "${type}": {\n${fields},\n      "tasks": [\n${tasks.map((task) => `        ${JSON.stringify(task)}`).join(",\n")}\n      ]\n    }`);
  }
  return `${header}${placesPart},\n  "leagues": {\n${parts.join(",\n")}\n  }\n}\n`;
}

// The 2019 Wiki table predates the newer LeagueTaskRow templates. Preserve its
// original order for completion bits and keep hand-authored triggers in the overlay.
function addTwisted(output: Record<string, unknown>) {
  const points: Record<number, number> = { 1: 10, 2: 50, 3: 100, 4: 250, 5: 500 };
  const rows = fs.readFileSync(path.join(__dirname, "twisted-tasks.tsv"), "utf8").trimEnd().split(/\r?\n/);
  const ids = new Set<string>();
  const tasks = rows.slice(1).map(line => {
    const [tierText, categoryText, name, retired] = line.split("\t");
    const tier = Number(tierText), category = Number(categoryText);
    const id = slug(name);
    if (!id || ids.has(id) || !points[tier] || !Number.isInteger(category)) throw new Error("Invalid Twisted task: " + line);
    ids.add(id);
    return { id, name, tier, category, categorySource: "rule", points: points[tier], area: 0, description: retired ? "Unavailable: " + name : name };
  });
  if (tasks.length !== 495) throw new Error("Expected 495 Twisted tasks");
  (output.points as Record<string, unknown>)[1] = points;
  (output.leagues as Record<string, unknown>)[1] = {
    key: "twisted-league", name: "Twisted League", source: "https://oldschool.runescape.wiki/w/Twisted_League/Tasks", tasks,
  };
}


async function main() {
  const argv = process.argv.slice(2);
  const option = (flag: string) => { const index = argv.indexOf(flag); return index >= 0 ? argv[index + 1] : undefined; };
  const options = { from: option("--from"), save: option("--save"), check: argv.includes("--check"), unmapped: option("--unmapped") };

  // Offline leagues have a separate Wiki-mirror producer. Preserve their complete section
  // only when the caller explicitly identifies an immutable baseline by content hash.
  const baselinePath = option("--preserve-offline-from");
  const baselineHash = option("--baseline-sha256");
  if (!!baselinePath !== !!baselineHash) throw new Error("pass both --preserve-offline-from and --baseline-sha256");
  const baselineText = baselinePath ? fs.readFileSync(baselinePath, "utf8") : null;
  if (baselineText && createHash("sha256").update(baselineText).digest("hex") !== baselineHash) throw new Error("offline baseline hash mismatch");
  const baseline = baselineText ? JSON.parse(baselineText) : null;
  // Rebuild the bundled Twisted source without fetching unrelated league pages.
  if (argv.includes("--twisted-only")) {
    if (!baseline) throw new Error("--twisted-only requires a hash-checked baseline");
    addTwisted(baseline);
    const text = serialise(baseline);
    if (options.check) {
      if (fs.readFileSync(OUTPUT, "utf8").replace(/\r\n/g, "\n") !== text) throw new Error("Twisted catalog differs");
    } else fs.writeFileSync(OUTPUT, text);
    return;
  }
  const preserved = baseline ? LEAGUES.filter(league => league.offline) : [];
  for (const league of preserved) {
    if (baseline.leagues?.[league.type]?.key !== league.key || !Array.isArray(baseline.leagues[league.type].tasks)) throw new Error(`baseline lacks ${league.key}`);
    LEAGUES.splice(LEAGUES.indexOf(league), 1);
  }
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const cache = cacheTasks();
  for (const league of LEAGUES) if (league.fromCache) league.points = cachePoints();
  const npcs = npcNames();
  const quests = questNames();
  const names: Names = { npcs, quests, items: itemNames(), homes: new Map() };

  const rows = new Map<League, WikiRow[]>();
  const rawPages = new Map<League, string>();
  for (const league of LEAGUES) {
    const wikitext = await wikitextOf(league, options);
    rawPages.set(league, wikitext);
    rows.set(league, templateCalls(wikitext, league.template).map(parseRow));
  }
  const areas = areaIds(cache, rows);
  // The past leagues' own caches (OpenRS2, pinned), whose tier points must be the league's.
  const eras = new Map<League, EraLeague>();
  for (const league of LEAGUES) {
    if (!league.era) continue;
    const era = await eraLeague(league.type, league.era);
    for (const [tier, points] of Object.entries(league.points)) {
      if (era.points[Number(tier)] !== points) throw new Error(`${league.key}: tier ${tier} is ${points} points, ${era.points[Number(tier)]} in the era cache`);
    }
    eras.set(league, era);
  }
  for (const page of new Set(PLACE_DEFS.flatMap((def) => [def.page, ...(def.locLines?.pages ?? [])]))) placePages.set(page, await placePageOf(page, options));
  // The homes of the monsters the kill tasks name before a place, by lower-cased page title.
  const homePages = [...new Set(LEAGUES.flatMap((league) => homePagesOf(rawPages.get(league)!)))].sort();
  for (const page of homePages) names.homes!.set(page.toLowerCase(), homesOf(await wikiPageOf("npcs", page, options)));
  // A deed's subject linked by a title that is no cache name: the item or NPC its page's infobox names,
  // when that is one cache name ("Mithril Grapple" is the Mith grapple, "Red chinchompa (Hunter)" the
  // Carnivorous chinchompa); a page of several (Granite's three weights) names them all.
  names.subjects = new Map();
  for (const page of [...new Set(LEAGUES.flatMap((league) => subjectPagesOf(rawPages.get(league)!, names)))].sort()) {
    const text = await wikiPageOf("subjects", page, options);
    // Every cache entry of the name (unnoted, no placeholder) must be one of the page's ids: a name
    // the cache gives other things too ("Chompy bird hat", every rank's; "Mith grapple", the
    // unfinished one's) is no one subject.
    const ids = npcIdsOf(text);
    const items = infoboxNames(text, ["Infobox Item", "Infobox Bonuses"]).map((each) => names.items.get(each.toLowerCase())).filter((each): each is string => !!each)
      .filter((each) => itemIdsNamed(each).every((id) => ids.includes(id)));
    const npcs = infoboxNames(text, ["Infobox Monster", "Infobox NPC"]).map((each) => names.npcs.get(each.toLowerCase())).filter((each): each is string => !!each)
      .filter((each) => npcIdsNamed(each).every((id) => ids.includes(id)));
    const key = page.toLowerCase();
    // A page that is the thing ("Godsword"): the {{plinkt}} items whose names end with its title.
    // Materials beside them ("godsword shard") do not.
    let listed = items;
    if (!listed.length && !npcs.length) {
      const linked = [...text.matchAll(/\{\{plinkt\|([^|}]+)/gi)].map((match) => names.items.get(match[1].trim().toLowerCase())).filter((each): each is string => !!each);
      listed = [...new Set(linked.filter((each) => each.toLowerCase().endsWith(key)))];
    }
    if (new Set(items).size === 1 && !npcs.length) names.items.set(key, items[0]);
    else if (new Set(npcs).size === 1 && !items.length) names.npcs.set(key, npcs[0]);
    else if (listed.length > 1 && !npcs.length) names.subjects.set(key, [...new Set(listed)]);
  }
  // A section an equip task links ("#Weapons", "#Standard staves"): its table's cache items.
  // The Weapons section is also the subject of "Equip any Mithril weapon" (the link's page).
  names.sections = new Map();
  const sectionRefs = new Map<string, { page: string; section: string }>();
  for (const ref of LEAGUES.flatMap((league) => sectionRefsOf(rawPages.get(league)!))) sectionRefs.set(`${ref.page}#${ref.section}`.toLowerCase(), ref);
  for (const [key, ref] of [...sectionRefs.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
    const wanted = tablePieces(wikiSection(await wikiPageOf("subjects", ref.page, options), ref.section) ?? "");
    // The cache calls a shortsword a sword ("Mithril sword"). An ornament the cache does not name
    // separately ("Lava battlestaff (or)") is the base item.
    const resolvePiece = (piece: string) => names.items.get(piece.toLowerCase()) ?? names.items.get(piece.replace(/ shortsword$/i, " sword").toLowerCase()) ?? null;
    const missing = wanted.filter((piece) => !resolvePiece(piece));
    const pieces = wanted.map(resolvePiece).filter((piece): piece is string => !!piece);
    if (!pieces.length || (missing.length && !missing.every((piece) => /\([^)]*\)$/.test(piece)))) continue;
    names.sections.set(key, [...new Set(pieces)]);
    if (/^weapons$/i.test(ref.section)) names.subjects.set(ref.page.toLowerCase(), [...new Set(pieces)]);
  }
  // The ids of the NPCs the talk and pet tasks link to, by lower-cased page title.
  names.npcIds = new Map();
  for (const page of [...new Set(LEAGUES.flatMap((league) => operatedPagesOf(rawPages.get(league)!)))].sort()) names.npcIds.set(page.toLowerCase(), npcIdsOf(await wikiPageOf("npcs", page, options)));
  // The pieces of the sets equip tasks link to that the cache has no item set for.
  names.sets = new Map();
  for (const page of [...new Set(LEAGUES.flatMap((league) => setPagesOf(rawPages.get(league)!)))].sort()) {
    const lists = setListsOf(await setPageOf(page, options));
    names.sets.set(page.toLowerCase(), lists);
    // "Shayzien armour (tier 5)" is also the "tier 5 Shayzien armour" task, "(tier 5)" a remark.
    const bare = page.replace(/ \(tier \d+\)$/i, "");
    if (bare !== page) names.sets.set(bare.toLowerCase(), lists);
  }
  resolvePlaces();

  const output: Record<string, unknown> = {
    $comment: "Generated by server/scripts/generate-league-tasks.ts (yarn generate:league-tasks) from the OSRS Wiki's Trailblazer_Reloaded_League/Tasks, Raging_Echoes_League/Tasks and Demonic_Pacts_League/Tasks pages, the rev 241 cache and each past league's own cache from the OpenRS2 Archive (`eraCache`); never edit by hand (docs/leagues.md, Tasks). A task's position in its league's list is its completion bit for the client (script 9470): its `position` where the league is `fromCache` (Demonic Pacts, whose list is the cache's own, in the cache's order; `pactTask` marks the tasks that award a pact point; `hiddenRows` are its cache rows with no Wiki row, left out and sent to the client as not in this league), else its index; saves hold the string ids (the Wiki name's slug). A league with an `eraCache` shows its tasks' name, description, category and area as that cache has them (`categorySource: \"era\"`); otherwise `category` is the cache's where the current league's task table (118) has the task by name, else a rule in the generator (`categorySource`). `points` are the league's tier points; `areas` the client's area enum (3412) ids by the Wiki's region names. `trigger` is a derived, verified award trigger (docs/leagues.md lists the kinds); tasks without one await a mapping in league-task-triggers.json.",
    points: Object.fromEntries(LEAGUES.map((league) => [league.type, league.points])),
    tiers: TIER_NAMES.slice(1),
    categories: CATEGORY_NAMES,
    areas,
    leagues: {} as Record<string, unknown>,
  };

  const report: string[] = [];
  if (preserved.length) {
    output.preservedOffline = { baselineSha256: baselineHash, leagues: preserved.map(league => league.type) };
    for (const league of preserved) {
      (output.leagues as Record<string, unknown>)[league.type] = baseline.leagues[league.type];
      (output.points as Record<string, unknown>)[league.type] = baseline.points[league.type];
      report.push(`${league.key}: preserved unchanged from baseline ${baselineHash}; not regenerated`);
    }
    for (const [key, place] of Object.entries(baseline.places ?? {})) if (!places.has(key)) places.set(key, place as Place);
  }
  for (const league of LEAGUES) {
    const wikiRows = rows.get(league)!;
    if (league.fromCache) {
      const { tasks, hidden } = cacheLeagueTasks(league, wikiRows, names, report);
      (output.leagues as Record<string, unknown>)[league.type] = {
        key: league.key, name: league.name, source: `https://oldschool.runescape.wiki/w/${league.page}`, fromCache: true,
        ...(hidden.length ? { hiddenRows: hidden } : {}), tasks,
      };
      summarise(league, tasks, [], [], report);
      continue;
    }
    const tasks: Task[] = [];
    const unmapped: string[] = [];
    const seenIds = new Map<number, string>();
    const duplicateWikiIds: string[] = [];
    const era = eras.get(league);
    const eraTasks = era ? eraTasksOf(league, era, wikiRows) : [];
    const eraId = era ? eraIds(league, era, areas) : undefined;
    const fromEra = { name: 0, description: 0, area: 0, category: 0 };
    for (const [index, row] of wikiRows.entries()) {
      const tier = TIERS[row.tier];
      if (!tier) throw new Error(`${league.key}: unknown tier "${row.tier}" on ${row.name}`);
      if (!(row.region in areas)) throw new Error(`${league.key}: unknown region "${row.region}" on ${row.name}`);
      if (seenIds.has(row.id)) duplicateWikiIds.push(`${row.id}: "${seenIds.get(row.id)}" and "${plain(row.name)}"`);
      seenIds.set(row.id, plain(row.name));
      const name = plain(row.name);
      const description = plain(row.description);
      const derived = deriveTrigger(name, plainTargets(row.description), names, row.description, league.type);
      if (derived.unmapped) unmapped.push(derived.unmapped);
      const fromCache = cache.get(name.toLowerCase());
      const requirements = [plain(row.s), plain(row.other)].filter(Boolean).join("; ");
      const task: Task = {
        id: slug(name), wikiId: row.id, name, description, tier, points: league.points[tier], area: areas[row.region],
        category: fromCache?.category ?? ruleCategory(name, derived.trigger), categorySource: fromCache ? "cache" : "rule",
        requirements, skills: skillsOf(row.s),
      };
      const shown = eraTasks[index];
      if (shown && eraId) {
        // The client shows the era's text, category and area; the id stays the Wiki name's slug. The
        // trigger stays the Wiki's even where the in-game text words a rule of its own: where a live
        // capture tests one, the league did not enforce it. Raging Echoes' "Use the special attack of
        // a Dragon Axe in the Fremennik Province" completed in Varrock (capture 227/00086, 29 Nov 2024),
        // and "Reach level 10 in any skill (not including Agility and Hitpoints)" on Agility 10
        // (rsprox.net capture 20241209T063558, 9 Dec 2024).
        const eraTask = { name: shown.name, description: shown.description, area: eraId.area(shown.area), category: eraId.category(shown.category) };
        for (const field of ["name", "description", "area", "category"] as const) if (eraTask[field] !== task[field]) fromEra[field]++;
        Object.assign(task, eraTask);
        task.categorySource = "era";
      }
      if (derived.trigger) task.trigger = derived.trigger;
      tasks.push(task);
    }
    if (era) {
      report.push(`${league.key}: era cache OpenRS2 ${league.era!.openrs2} (${league.era!.date}), ${era.tasks.length} tasks; its text differs from the Wiki's in ${fromEra.name} names and ${fromEra.description} descriptions, its area from the Wiki region's in ${fromEra.area}, its category from the rev 241 list's or the rule's in ${fromEra.category}`);
    }
    // Ids are unique within a league: a repeated name takes its area, then its Wiki id.
    const regionOf = new Map(tasks.map((task, index) => [task, wikiRows[index].region]));
    for (const [id, group] of groupBy(tasks, (task) => task.id)) {
      if (group.length < 2) continue;
      for (const task of group) task.id = `${id}-${slug(regionOf.get(task)!)}`;
      for (const [areaId, sameArea] of groupBy(group, (task) => task.id)) {
        if (sameArea.length > 1) for (const task of sameArea) task.id = `${areaId}-${task.wikiId}`;
      }
      report.push(`${league.key}: repeated name "${group[0].name}" -> ${group.map((task) => task.id).join(", ")}`);
    }
    tasks.sort((a, b) => a.tier - b.tier || a.area - b.area || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || a.wikiId - b.wikiId);
    if (tasks.length > 1984) throw new Error(`${league.key}: ${tasks.length} tasks exceed the client's 1984 completion bits`);
    (output.leagues as Record<string, unknown>)[league.type] = {
      key: league.key, name: league.name, source: `https://oldschool.runescape.wiki/w/${league.page}`,
      ...(league.era ? { eraCache: { openrs2: league.era.openrs2, date: league.era.date } } : {}), tasks,
    };
    summarise(league, tasks, duplicateWikiIds, unmapped, report);
  }

  // The places the triggers name, by key: their bounds and where those come from (docs/leagues.md, Tasks).
  // The hand-maintained overlay's triggers name places too (a subject's location-line place, by key).
  const overlay = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../plugins/modes/data/league-task-triggers.json"), "utf8"));
  const overlayPlaces = Object.entries(overlay).filter(([type]) => type !== "$comment").flatMap(([, entries]) => Object.values(entries as Record<string, Trigger>).map((trigger) => trigger.place));
  const named = new Set([...Object.values(output.leagues as Record<string, { tasks: Task[] }>).flatMap((league) => league.tasks.map((task) => task.trigger?.place)), ...overlayPlaces].filter((key): key is string => typeof key === "string"));
  for (const key of named) if (!places.has(key)) throw new Error(`a trigger names place ${key}, which no PLACE_DEFS row defines`);
  output.places = Object.fromEntries([...named].sort().map((key) => [key, places.get(key)]));
  if (options.unmapped) fs.writeFileSync(options.unmapped, unmappedRows.join("\n") + "\n");
  addTwisted(output);
  const text = serialise(output);
  if (options.check) {
    // The file is LF (.gitattributes); a checkout that still turned it into CRLF compares the same.
    const current = fs.existsSync(OUTPUT) ? fs.readFileSync(OUTPUT, "utf8").replace(/\r\n/g, "\n") : "";
    console.log(report.join("\n"));
    if (current !== text) { console.error(`${OUTPUT} differs from a fresh generation`); process.exit(1); }
    console.log(`${OUTPUT} is up to date`);
    return;
  }
  fs.writeFileSync(OUTPUT, text);
  console.log(report.join("\n"));
  console.log(`Wrote ${OUTPUT}`);
}

main().catch((error) => { console.error(error); process.exit(1); });
