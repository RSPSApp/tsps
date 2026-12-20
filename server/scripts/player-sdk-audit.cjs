"use strict";
// The audit of every SDK method against the rules (docs/player-sdk.md, AGENTS.md). `audit()` returns one row per method:
//   { key, namespace, verdict: "fits" | "open", blocker?, problems: [] }
// A row with problems is a misfit; the test (tests/player-sdk-audit.test.cjs) fails on any, so none is left unrecorded.
// `node scripts/player-sdk-audit.cjs [<file>]` prints the counts (and writes the table, markdown, to <file>); it exits 1 on any misfit.
const fs = require("node:fs");
const path = require("node:path");
require("../dist/Server").Server.installProductionPathResolver();
const { REASONS, classified, planMethods, llmMethods } = require("./player-sdk-api.cjs");
const { READ_SOURCES } = require("../plugins/player-sdk/Reads.PlayerSdk");

const SDK = path.join(__dirname, "..", "plugins", "player-sdk");
const FILES = ["Sdk.PlayerSdk.js", "Queries.PlayerSdk.js", "PlayerActions.PlayerSdk.js"];
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, '""'); // comments and string literals: a message that names sdk.admin is not a call
// A core and the topic files installed on its class (their header names the core: "Installed on X.prototype by <Core>.PlayerSdk.js").
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const topicFiles = walk(SDK).filter((file) => path.dirname(file) !== SDK && file.endsWith(".js")
  && FILES.includes(/\bby (\w+\.PlayerSdk\.js)/.exec(fs.readFileSync(file, "utf8").slice(0, 600))?.[1]));
const lines = [...FILES.map((file) => path.join(SDK, file)), ...topicFiles].map((full) => ({ file: path.relative(SDK, full), lines: fs.readFileSync(full, "utf8").split("\n") }));
const flatOf = (signature) => signature.replace(/\(.*/, "").replace(/^(static |async )+/, "");

/** The source of method `name` (from its declaration to the closing brace at the class's indent). */
function bodyOf(name) {
  for (const { file, lines: all } of lines) {
    const start = all.findIndex((line) => new RegExp(`^  (static )?(async )?${name}\\(.*\\) \\{$`).test(line));
    if (start < 0) continue;
    let end = start + 1;
    while (end < all.length && all[end] !== "  }") end++;
    return { file, text: strip(all.slice(start, end + 1).join("\n")) };
  }
  return null;
}

// Server objects a client could not touch, by kind (the same patterns as tests/player-sdk-debt.test.cjs, which holds the counts per file).
const SERVER_KINDS = [
  ["entities", /World\.(?:getPlayers|getNpcs)\(\)(?!\.(?:get|forEach)\()|World\.getItems\(\)|World\.getObjects|ObjectManager|GroundItemManager|getNearbyPlayersForUpdate|getNpcsNear|getLocalPlayers|getLocalNpcs/, "players, NPCs, objects or ground items read from the server's lists instead of the decoded scene"],
  ["instance", /getPrivateArea\s*\??\.?\s*\(|getTemplateObjects|\.getChunk\(/, "an instance read from the player's private area instead of the region rebuild's palette"],
  ["boats", /getBoatAboard|BoatManager\.(?:all|getBoat|getSpec|getDeck|rootLocation)\b/, "boats read from the server's world entities instead of the world-entity frames"],
  ["ownTile", /(?<!\bobject\??)\.getLocation\??\.?\(\)/, "a live tile read from the server instead of player or NPC sync"],
];
// The own player answered from the client's mirror before any server branch.
const SELF_GUARD = /[#_]ownScene\(|[#_]shown\(|[#_]clientState\(|this\.actor === "self"/;
// Reached only for another player through the admin engine, or identity plumbing: declared design, not debt.
const DESIGN = /getMovementQueue|getCombat\(\)|TaskManager|getSkillManager|getHitpoints\(\)|World\.getPlayerByName|isPlayerBot|getAttribute|emitCustomEvent|\.ask\(/;

// What each namespace's body must never do.
const NEVER = {
  read: [[/\bthis\.(queries|actions|write)\./, "a read is derived from a query, an action or a write"], [/\bthis\.send\(|#dispatch\(/, "a read sends a message"], [/\badminEngine\b|\badminOf\b|\bsdk\.admin\b|\bsdk\.plan\b|\bthis\.(admin|plan)\b/, "a read reaches admin or plan"]],
  queries: [[/\bthis\.(actions|write)\./, "a query calls an action or a write"], [/\bthis\.send\(|#dispatch\(/, "a query sends a message"], [/\badminEngine\b|\badminOf\b|\bsdk\.admin\b|\bsdk\.plan\b|\bthis\.(admin|plan)\b/, "a query reaches admin or plan"], [/\bawait\b/, "a query waits"]],
  write: [[/\bthis\.(queries|actions)\./, "a write calls a query or an action"], [/\badminEngine\b|\badminOf\b|\bsdk\.admin\b|\bsdk\.plan\b|\bthis\.(admin|plan)\b/, "a write reaches admin or plan"], [/\bawait\b/, "a write waits"]],
  actions: [[/\badminEngine\b|\badminOf\b|\bsdk\.admin\b|\bsdk\.plan\b|\bthis\.(admin|plan)\b/, "an action reaches admin or plan"]],
};
const BRAIN_NEVER = [[/\b(read|queries|write|actions)\.\w+\(|\bcall\(/, "sdk.plan.brain calls the model or a client group"], [/\badmin\b|World\./, "sdk.plan.brain reaches admin or the server"]];
const LLM_NEVER = [[/\.admin\b|\bsdk\.plan\b|adminEngine|World\.|getPlayerByName|process\.env|require\("(?:node:)?(?:fs|child_process|net|http|https)"\)/, "sdk.llm reaches beyond the bot's four client groups"]];
const SENDS = /\bthis\.send\(|[#_]dispatch\(|\bsend\(|Messages\.|\.#?send[A-Z]/;

function audit({ reasons = REASONS, sources = READ_SOURCES } = {}) {
  const { items, admin } = classified();
  const sourceOf = (name) => Object.entries(sources).find(([, names]) => names.includes(name))?.[0] ?? null;
  const rows = [];
  const adminNames = new Set(admin.map((item) => flatOf(item.signature)));
  for (const item of items) {
    const key = `${item.group}.${item.as}`;
    const problems = [];
    // A client method that shares its name with an admin one is implemented by a wrapper (Reads.PlayerSdk.js): the admin body is not its body.
    const body = adminNames.has(flatOf(item.signature)) ? null : bodyOf(flatOf(item.signature));
    let blocker = null;
    if (!reasons[key]) problems.push("no recorded reason");
    if (body) {
      for (const [pattern, message] of NEVER[item.group] ?? []) if (pattern.test(body.text)) problems.push(message);
      if (item.group === "write" && !SENDS.test(body.text) && !/sends nothing/.test(reasons[key] ?? "")) problems.push("a write that sends no message");
      if (item.group === "read" && item.source === "server") problems.push("a read from the server category");
      if (item.group === "read") {
        const named = reasons[key]?.split(":")[0];
        if (named !== (sourceOf(item.as) ?? item.source)) problems.push(`reason says ${named}, classification says ${sourceOf(item.as) ?? item.source}`);
      }
      if (item.group === "read" || item.group === "queries") {
        // A body that answers its own player from the decoded scene first keeps its server read for the admin and plan branch (ELSEWHERE in the debt test).
        if (!SELF_GUARD.test(body.text)) for (const [kind, pattern, why] of SERVER_KINDS) if (pattern.test(body.text)) blocker = `${kind}: ${why}`;
      }
    }
    rows.push({ key, namespace: item.group, verdict: blocker ? "open" : "fits", blocker, problems, file: body?.file ?? null });
  }
  for (const item of admin) {
    const key = `admin.${flatOf(item.signature)}`;
    const problems = [];
    if (!/^server-only: /.test(reasons[key] ?? "")) problems.push("an admin reason says why only the server knows it");
    rows.push({ key, namespace: "admin", verdict: "fits", blocker: null, problems });
  }
  // sdk.plan.brain only grants and meters: it never calls the model and never acts as a bot.
  const brain = strip(fs.readFileSync(path.join(SDK, "plan", "Brain.PlayerSdk.js"), "utf8"));
  const brainProblem = BRAIN_NEVER.find(([pattern]) => pattern.test(brain))?.[1];
  for (const item of planMethods()) {
    const key = `plan.${item.signature.replace(/\(.*/, "").replace(/^async /, "")}`;
    const problems = reasons[key] ? [] : ["no recorded reason"];
    if (key.startsWith("plan.brain.") && brainProblem) problems.push(brainProblem);
    rows.push({ key, namespace: "plan", verdict: "fits", blocker: null, problems });
  }
  // sdk.llm reaches the bot's own client groups through the tools boundary, and nothing else.
  const llm = strip(["ScriptLlm.PlayerSdk.js", "LlmTools.PlayerSdk.js"].map((file) => fs.readFileSync(path.join(SDK, file), "utf8")).join("\n"));
  const llmProblem = LLM_NEVER.find(([pattern]) => pattern.test(llm))?.[1];
  for (const item of llmMethods()) {
    const key = `llm.${item.name}`;
    const problems = reasons[key] ? [] : ["no recorded reason"];
    if (llmProblem) problems.push(llmProblem);
    rows.push({ key, namespace: "llm", verdict: "fits", blocker: null, problems });
  }
  return rows;
}

function table(rows) {
  const out = ["| method | namespace | verdict | fix / blocker |", "|---|---|---|---|"];
  for (const row of rows) {
    const fix = row.problems.length ? `MISFIT: ${row.problems.join("; ")}` : row.blocker ?? "";
    out.push(`| ${row.key} | ${row.namespace} | ${row.problems.length ? "misfit" : row.verdict} | ${fix} |`);
  }
  return out.join("\n") + "\n";
}

module.exports = { audit, table, bodyOf, SERVER_KINDS };
if (require.main === module) {
  const rows = audit();
  const file = process.argv[2];
  if (file) fs.writeFileSync(file, table(rows));
  const count = (pred) => rows.filter(pred).length;
  console.log(`${rows.length} methods: ${count((r) => !r.problems.length && r.verdict === "fits")} fit, ${count((r) => r.verdict === "open")} open, ${count((r) => r.problems.length)} misfits`);
  for (const row of rows.filter((r) => r.problems.length)) console.log("MISFIT", row.key, row.problems.join("; "));
  if (count((r) => r.problems.length)) process.exitCode = 1;
}
