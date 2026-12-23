#!/usr/bin/env node
// Writes plugins/player-sdk/API.md (and llm-tools.json, the same methods as a model's tool list), the player SDK's method reference, from the source of its two
// layers (PlayerActions.PlayerSdk.js, Sdk.PlayerSdk.js) and the bot-only sdk.admin (Queries.PlayerSdk.js): every public method, its signature and
// the comment above it, grouped by the sections the source marks. rs-sdk keeps its API.md the same
// way. `--check` fails when the file is out of date (tests/player-sdk-api.test.cjs runs it).
//
//   node scripts/player-sdk-api.cjs           write it
//   node scripts/player-sdk-api.cjs --check   compare only
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const Sources = require("./player-sdk-sources.cjs");
const SDK = Sources.SDK;
const OUT = path.join(SDK, "API.md");
const TOOLS_OUT = path.join(SDK, "llm-tools.json");
const LAYERS = [
  { file: "PlayerActions.PlayerSdk.js", title: "actions: PlayerActions (whole actions)", className: "PlayerActions" },
  { file: "Sdk.PlayerSdk.js", title: "sdk: PlayerSDK (reads, single clicks, waits)", className: "PlayerSDK" },
  {
    file: "Queries.PlayerSdk.js", title: "sdk.admin: server facts and actions (bot-only)", className: "ClientQueries",
    intro: [
      "Only the code the agent MCP runs (`execute_code`, `bot_plan op run`) has `sdk.admin`, on any player. A bot script, a `define_script` draft, a",
      "player's client and the MCP's player tools get a throw. Reads take any player or NPC and answer from the server; actions that change",
      "the game are an account setup (a kit, a spawn) or a hack a player could not do. Everything a bot does in the game goes through `sdk.client.write.*` clicks.",
    ],
  },
];
const METHOD = /^ {2}(static )?(async )?([a-zA-Z]\w*)\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\) \{$/;
const BANNER = /^ {2}\/\/ -{10,}$/;

/** The comment right above line `index`: a JSDoc block or // lines, as one paragraph. */
function commentAbove(lines, index) {
  const out = [];
  let i = index - 1;
  if (/^\s*\*\/\s*$/.test(lines[i] ?? "") || /^\s*\/\*\*.*\*\/\s*$/.test(lines[i] ?? "")) {
    while (i >= 0 && !/^\s*\/\*\*/.test(lines[i])) out.unshift(lines[i--]);
    out.unshift(lines[i] ?? "");
  } else {
    while (i >= 0 && /^\s*\/\/(?!\s*-{3})/.test(lines[i])) out.unshift(lines[i--]);
  }
  const text = out
    .map((line) => line.replace(/^\s*(\/\*\*|\*\/|\*|\/\/)\s?/, "").replace(/\*\/\s*$/, "").trim())
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  // The first paragraph's worth: up to an @tag.
  return text.split(/\s@\w+/)[0].trim();
}

function methodsOf({ file, className }) {
  const sections = [];
  for (const block of Sources.blocks(file)) {
    const { lines, start, end } = block;
    // A core keeps its banners as section titles; a topic file is one section, titled by its `// Topic:` line.
    let section = { title: block.title ?? "General", methods: [] };
    for (let i = start + 1; i < end; i++) {
      if (block.title === null && BANNER.test(lines[i]) && BANNER.test(lines[i + 2] ?? "") && /^ {2}\/\/ \S/.test(lines[i + 1])) {
        if (section.methods.length) sections.push(section);
        section = { title: lines[i + 1].replace(/^ {2}\/\/ /, ""), methods: [] };
        i += 2;
        continue;
      }
      const match = METHOD.exec(lines[i]);
      if (!match) continue;
      const [, isStatic, isAsync, name, params] = match;
      if (name === "constructor" || name.startsWith("_") || ["if", "for", "while", "switch", "catch"].includes(name)) continue;
      section.methods.push({
        signature: `${isStatic ? "static " : ""}${isAsync ? "async " : ""}${name}(${params.trim()})`,
        description: commentAbove(lines, i) || "_No description._",
      });
    }
    if (section.methods.length) sections.push(section);
  }
  // One section per title (a topic with a class on two cores reads as one).
  const merged = [];
  for (const section of sections) {
    const held = merged.find((entry) => entry.title === section.title);
    if (held) held.methods.push(...section.methods); else merged.push(section);
  }
  return merged;
}

const { REASONS } = require("../plugins/player-sdk/runtime/Reasons.PlayerSdk");
/** The recorded reason a method is allowed in its namespace (a test fails on a missing one). */
const why = (key) => cell(REASONS[key] ?? "**MISSING REASON**");
const cell = (text) => text.replace(/\|/g, "\\|");

const { CLIENT_READS, READ_SOURCES, DATA_METHODS, DATA_NAMES } = require("../plugins/player-sdk/runtime/Reads.PlayerSdk");
const { FLAT_ENTRIES } = require("../plugins/player-sdk/data/DataBuckets.PlayerSdk");
const BUCKET_OF = Object.fromEntries(Object.entries(DATA_METHODS).flatMap(([bucket, names]) => names.map((name) => [name, bucket])));

// The framework every `sdk` method fits into (docs/player-sdk.md): a method is a raw read of what the client was sent or knows,
// a rule (a read derived from reads and the game's rules), a click (a raw write: one client message) or a routine (a derived
// write: clicks and waits composed). A test requires "Unclassified" to be empty.
const KINDS = [
  ["read", "Reads", "Raw reads: what the server sent the client (packets), what the cache and map say (static), or the script's own. Each carries its source."],
  ["rule", "Rules", "Derived reads: what a player works out from reads and the game's rules (can I attack, what is the best tool, a route)."],
  ["click", "Clicks", "Raw writes: one message a client sends (`sdk.send*`). The return value means sent, not done."],
  ["routine", "Routines", "Derived writes: clicks and waits composed (`actions.*`, `sdk.wait*`). They return what happened, checked in the game."],
];
const Groups = require("../plugins/player-sdk/runtime/Groups.PlayerSdk");
// The kind of a method is its group: read, write (click), queries (rule) or actions (routine); the name is `sdk.<group>.<as>`.
const GROUP_OF_KIND = { read: "read", click: "write", rule: "queries", routine: "actions" };
const KIND_OF_GROUP = { read: "read", write: "click", queries: "rule", actions: "routine" };

// Who may call each namespace (docs/player-sdk.md "the namespaces"): derived from the group, never written per method.
// A saved bot script, a saved plan (JSON: it calls no sdk), a define_script draft (runs through the script runtime, which
// hides admin and plan: drafts follow the saved-file rules) and the agent MCP (execute_code, bot_plan op run).
const CLIENT_WHO = "script + draft + MCP";
const WHO = {
  read: CLIENT_WHO, queries: CLIENT_WHO, write: CLIENT_WHO, actions: CLIENT_WHO, data: "script + draft + plan + MCP",
  admin: "MCP only", plan: "MCP only", llm: "saved scripts on a bot the plan granted",
};
const BANNERS = {
  client: "**Who: scripts, drafts and the agent MCP.**",
  data: "**Who: scripts, drafts, plans and the agent MCP.** Static knowledge only; never live state.",
  admin: "**Who: agent MCP only. Never in a saved script or plan.** A prototype that needs admin goes in `execute_code`. When it becomes a script, the admin part moves to a plan setup or parameter, or a game channel.",
  llm: "**Who: a saved script, on a bot its plan granted a model (`sdk.plan.brain`).** Absent in a `define_script` draft and in `execute_code`; on a bot with no grant every call answers `refused`. The one group of `sdk` that is not a client's: the model acts only through the bot's own four client groups.",
  plan: "**Who: plan machinery. Never in a script.** `execute_code` (agent MCP) may call it to prototype; a saved plan, a `define_script` draft and a sandboxed run never do.",
};
const ACCESS = [
  ["read, queries, write, actions", "yes", "no (plans are JSON and call no sdk)", "yes", "yes"],
  ["data", "yes", "yes (the plan machinery reads it directly)", "yes", "yes"],
  ["admin", "no (it throws; `tests/bot-scripts-no-admin.test.cjs` guards the files)", "no", "no (drafts follow the saved-file rules)", "yes, prototyping only"],
  ["plan", "no (it throws)", "the engine runs plans; plans do not call it", "no (it throws)", "yes"],
];
// What a script does instead of each admin-only method: the client click or read, else the plan's or a game channel.
const INSTEAD = {
  queueRoute: "`sdk.client.actions.walkTo(...)` (a walk click)", requestMove: "`sdk.client.actions.walkTo(...)`", dispatchMove: "`sdk.client.actions.walkTo(...)`",
  clearMove: "`sdk.client.actions.walkTo(...)` again, or stand still with a click", pendingMove: "`sdk.client.read.moving(h)`", stopWalking: "a click on the ground where it stands",
  resetMovement: "a click on the ground where it stands", holdMovement: "do not move: send no walk click",
  setFollowing: "`sdk.client.write.interactPlayer(...)` (the Follow option)", setCombatFollowing: "`sdk.client.write.attackPlayer(...)` or `sdk.client.write.attackNpc(...)`",
  setInteraction: "`sdk.client.write.interactNpc(...)` or `sdk.client.write.interactPlayer(...)`", faceNobody: "walk away", clearInteraction: "walk away",
  resetCombat: "walk away or `sdk.client.actions.stopFighting()` where it exists", clearUnderAttack: "walk away", clearDamageMap: "script-side memory of what it saw",
  clearSpells: "`sdk.client.write.autocastOff()` or a click on the spell", cancelSpecial: "`sdk.client.write.specialAttack()` toggles the bar",
  approachObject: "`sdk.client.actions.walkTo(...)` then `sdk.client.write.interactLoc(...)`", approachBlockedObject: "`sdk.client.actions.walkTo(...)` then `sdk.client.write.interactLoc(...)`",
  setNpcHitpoints: "nothing: a player cannot set an NPC's health (a plan's setup can)", setup: "the plan: a row's `setup` or `plans/default/default-<script>.json`",
  isBot: "a plan parameter (the roster), or chat", owner: "a plan parameter", realPlayers: "`sdk.client.read.nearbyPlayers()` (who is in view)",
  realPlayersInWilderness: "`sdk.client.read.nearbyPlayers()` (who is in view)", allPlayers: "`sdk.client.read.nearbyPlayers()` (who is in view)",
  resolve: "`sdk.client.read.playerNamed(name)` (in view only)", mayAct: "nothing: a script acts only on its own player",
  hitpointsAfterPendingDamage: "`sdk.client.read.hitpoints(h)` and script-side hitsplat memory", recentDamagers: "script-side memory of hitsplats it saw",
  damagedBy: "script-side memory of hitsplats it saw", ask: "chat, or a plan parameter", every: "the script's own tick loop",
  client: "`sdk` itself (a script already has it)",
};
const INSTEAD_DEFAULT = "a plan parameter or a game channel (chat, a trade): a fact only the server knows is handed in, never read through `sdk`";

function sourceOf(name) {
  for (const [source, names] of Object.entries(READ_SOURCES)) if (names.includes(name)) return source;
  return null;
}

/** The kind (and a read's source) of a method of the client layer (PlayerSDK), from where Groups puts it. */
function sdkKind(name) {
  const where = Groups.classify(name);
  if (!where) return { kind: "read", source: "own" };
  const kind = KIND_OF_GROUP[where.group];
  if (kind !== "read") return { kind };
  return { kind, source: sourceOf(name) === "rule" ? null : sourceOf(name) ?? (/^take/.test(name) ? "own" : "packets") };
}

function classified() {
  const items = [];
  const nameOf = (method) => method.signature.replace(/\(.*/, "").replace(/^(static |async )+/, "");
  const add = (layer, section, method, kind, source) => {
    const flat = nameOf(method);
    const where = layer === "actions" ? { group: "actions", as: flat } : Groups.classify(flat) ?? { group: "read", as: flat };
    items.push({ layer, section, ...method, kind, source, group: where.group, as: where.as });
  };
  for (const section of methodsOf(LAYERS[0])) for (const method of section.methods) add("actions", section.title, method, "routine");
  for (const section of methodsOf(LAYERS[1])) {
    for (const method of section.methods) {
      const { kind, source } = sdkKind(nameOf(method));
      add("sdk", section.title, method, kind, source);
    }
  }
  const admin = [];
  const data = [];
  for (const section of methodsOf(LAYERS[2])) {
    for (const method of section.methods) {
      const name = nameOf(method);
      if (BUCKET_OF[name]) { data.push({ bucket: BUCKET_OF[name], name, ...method }); continue; }
      if (!CLIENT_READS.includes(name)) { admin.push({ section: section.title, ...method }); continue; }
      const source = sourceOf(name);
      add("sdk", section.title, method, source === "rule" ? "rule" : "read", source === "rule" ? null : source);
    }
  }
  // Two flat names can share one grouped name (sendSay and say are both sdk.client.write.say): list it once.
  const seen = new Set();
  const unique = items.filter((item) => {
    const key = `${item.group}.${item.as}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { items: unique, admin, data: dataItems(data) };
}


/** What the client cache gives sdk.data.cache, by name: ids of its own names. */
const CACHE_NAMES = ["varbit", "varp", "component", "interface", "loc", "npc", "obj", "inv"];

/**
 * Every `sdk.data` entry: the methods that moved here from `sdk.client.read` (their comment is the description) and the entries `sdk.data`
 * always had (Data.PlayerSdk), each in its bucket. `bucket`, `name`, `signature`, `description`; the key of its reason is `data.<bucket>.<name>`.
 */
function dataItems(moved) {
  const out = moved.map((item) => ({ ...item, flat: false }));
  for (const name of CACHE_NAMES) out.push({ bucket: "cache", name, signature: `${name}(name)`, description: `The cache's id for a ${name} name, or null (Data.PlayerSdk.js).`, flat: true });
  out.push({ bucket: "cache", name: "locType", signature: "locType(id)", description: "A loc's cache type, or null: `{ id, name, actions, sizeX, sizeY, mapSceneId, mapFunctionId, transforms, transformVarbit, transformVarp }` (Data.PlayerSdk.js).", flat: true });
  out.push({ bucket: "cache", name: "emotes", signature: "emotes()", description: "The emote tab in its order, `{ index, name, sprite, loopFirst }` each; `index` is what write.emote takes, `loopFirst` says its first option is Loop (Data.PlayerSdk.js).", flat: true });
  out.push({ bucket: "cache", name: "varbitType", signature: "varbitType(id)", description: "A varbit's bits in its varp, `{ varp, lsb, msb }`, or null (Data.PlayerSdk.js).", flat: true });
  for (const [bucket, names] of Object.entries(FLAT_ENTRIES)) {
    for (const name of names) out.push({ bucket, name, signature: name, description: `The entry \`sdk.data.${name}\` (Data.PlayerSdk.js): also \`sdk.data.${bucket}.${name}\`.`, flat: true });
  }
  return out.sort((a, b) => a.bucket.localeCompare(b.bucket) || a.name.localeCompare(b.name));
}

/** `async walkTo(...)` shown as `async sdk.client.actions.walkTo(...)`: the group and the name inside it. */
const shown = (item) => item.signature.replace(/^((?:static |async )*)\w+/, `$1sdk.client.${item.group}.${item.as}`);

const GROUPS = [
  ["read", "sdk.client.read.*: reads", "Raw reads: what the server sent the client (packets), what the cache and map say (static), or the script's own notes. Each carries its source. Calls no write."],
  ["queries", "sdk.client.queries.*: queries", "Derived reads: what a player works out from reads and the game's rules (can I attack, what is the best tool, a route). Calls only reads and other queries."],
  ["write", "sdk.client.write.*: writes", "Raw writes: one message a client sends. The return value means sent, not done."],
  ["actions", "sdk.client.actions.*: actions", "Derived writes: writes and waits composed, using queries and reads. They return what happened, checked in the game."],
];

/** The plan machinery's public functions (plugins/player-sdk/plan/Plan.PlayerSdk.js exports), with the comment above each. */
function planMethods() {
  const file = path.join(SDK, "plan", "Plan.PlayerSdk.js");
  const lines = fs.readFileSync(file, "utf8").split("\n");
  const exported = new Set();
  const block = lines.slice(lines.findIndex((line) => line.startsWith("module.exports")));
  for (const line of block) for (const name of line.replace(/[A-Z_]+:[^,]*,?/g, "").match(/\b[a-z]\w*\b(?=[,:\s}]|$)/g) ?? []) exported.add(name);
  const out = [];
  lines.forEach((line, index) => {
    const match = /^(async )?function (\w+)\(([^)]*)\) \{$/.exec(line);
    if (!match) return;
    // sdk.plan.brain.<name>: the functions named brain<Name> are the `brain` facade's methods.
    const facade = exported.has("brain") && /^brain[A-Z]/.exec(match[2]);
    if (!facade && !exported.has(match[2])) return;
    const name = facade ? `brain.${match[2][5].toLowerCase()}${match[2].slice(6)}` : match[2];
    out.push({ signature: `${match[1] ?? ""}${name}(${match[3].trim()})`, description: commentAbove(lines, index) || "Plan machinery: see docs/agents/bot-deployment.md." });
  });
  return out;
}

/** sdk.llm's methods, from the signature lines at the top of ScriptLlm.PlayerSdk.js. */
function llmMethods() {
  const text = fs.readFileSync(path.join(SDK, "llm", "ScriptLlm.PlayerSdk.js"), "utf8");
  return [...text.matchAll(/^\/\/ {3}sdk\.llm\.(\w+)\(([^)]*)\)\s+-> (.+)$/gm)].map((match) => ({
    name: match[1], signature: `${match[1]}(${match[2].trim()})`, description: `Answers \`${match[3].trim()}\`.`,
  }));
}

function render() {
  const out = [
    "# Player SDK API reference",
    "",
    "> Generated from the source by `node scripts/player-sdk-api.cjs`. Do not edit by hand;",
    "> `--check` (run by tests/player-sdk-api.test.cjs) fails when it is out of date.",
    "> **`sdk` is only what a client can see and control; anything a player could not know or do is the plan's (`sdk.plan`).**",
    "> How the SDK works, and what each group is for: [docs/player-sdk.md](../../docs/player-sdk.md).",
    "> How to extend each namespace, and why every method records a reason (the **Why here** column; a method without one fails the build): [How to extend each namespace](../../docs/player-sdk.md#how-to-extend-each-namespace).",
    "> What each namespace may and must never do, the decision table and what is still read from the server: [the hard rules](../../docs/player-sdk.md#the-namespaces-what-is-and-is-not-allowed).",
    "",
    "## Who may call what",
    "",
    "<a id=\"access\"></a>",
    "",
    "| Namespace | Saved bot script | Saved plan | `define_script` draft | `execute_code` / `bot_plan` run (agent MCP) |",
    "|---|---|---|---|---|",
    ...ACCESS.map((row) => `| \`${row[0].split(", ").map((n) => `sdk.${["read", "queries", "write", "actions"].includes(n) ? "client." : ""}${n}`).join("`, `")}\` | ${row.slice(1).join(" | ")} |`),
    "",
    "A `define_script` draft runs through the script runtime, which hides `sdk.admin` and `sdk.plan`: drafts follow the saved-file rules, and `execute_code` is the route for prototyping with admin. Each method below carries a **Who** label derived from its group: `script + draft + MCP` (the four client groups) or `MCP only` (admin, plan).",
    "",
    "Every method lives in one of four groups on `sdk`:",
    "",
    "| | Reads (what is) | Writes (what is done) |",
    "|---|---|---|",
    "| **Raw** (what the client has or does) | **`sdk.client.read.*`**: the packets the server sent, the cache and map, the script's own notes | **`sdk.client.write.*`**: one client message each |",
    "| **Derived** (composed) | **`sdk.client.queries.*`**: reads plus the game's rules | **`sdk.client.actions.*`**: writes and waits composed |",
    "",
    "Dependencies point one way: actions use queries, reads and writes; queries use only reads; a write sends exactly one client message.",
    "A read's **source** is where its data comes from: `packets` (what the server sent this client), `static` (cache, map, wiki",
    "knowledge) or `own` (the script's own notes and client). There is no `server` source. `async` methods must be awaited.",
    "",
  ];
  const { items, admin } = classified();
  for (const [group, title, blurb] of GROUPS) {
    const of = items.filter((item) => item.group === group);
    out.push(`## ${title}`, "", BANNERS.client, "", blurb, "");
    if (group === "read") {
      for (const source of ["packets", "static", "own"]) {
        const rows = of.filter((item) => item.source === source);
        if (!rows.length) continue;
        out.push(`### Source: ${source}`, "", "| Signature | Who | Why here | Description |", "|---|---|---|---|");
        for (const item of rows) out.push(`| \`${cell(shown(item))}\` | ${WHO[group]} | ${why(`${item.group}.${item.as}`)} | ${cell(item.description)} |`);
        out.push("");
      }
      continue;
    }
    // The actions keep their own sections (getting about, banks...); the other groups' sections are mixed, so one table.
    const sectionOf = (item) => (item.layer === "sdk" ? "Waits and composed clicks (the SDK's own)" : item.section);
    const titles = group === "actions" ? [...new Set(of.map(sectionOf))] : [null];
    for (const sectionTitle of titles) {
      out.push(`### sdk.${["read", "queries", "write", "actions"].includes(group) ? "client." : ""}${group}.*${sectionTitle ? ` ${sectionTitle}` : ""}`, "", "| Signature | Who | Why here | Description |", "|---|---|---|---|");
      for (const item of of.filter((each) => sectionTitle === null || sectionOf(each) === sectionTitle)) {
        out.push(`| \`${cell(shown(item))}\` | ${WHO[group]} | ${why(`${item.group}.${item.as}`)} | ${cell(item.description)} |`);
      }
      out.push("");
    }
  }
  out.push("## sdk.data.*: static knowledge, by where it comes from", "", BANNERS.data, "",
    "`cache`: what the client's cache defines. `db`: generated wiki knowledge (osrsreboxed-db). `server`: the last resort, facts only server content knows, exported to committed JSON; a ceiling that only goes down (`tests/player-sdk-data.test.cjs`). Nothing here is live state. The old `sdk.client.read.<name>` paths answer for one release with a deprecation warning.", "");
  for (const bucket of ["cache", "db", "server"]) {
    out.push(`### sdk.data.${bucket}.*`, "", "| Signature | Who | Why here | Description |", "|---|---|---|---|");
    for (const item of classified().data.filter((each) => each.bucket === bucket)) {
      out.push(`| \`${cell(`sdk.data.${bucket}.${item.signature}`)}\` | ${WHO.data} | ${why(`data.${bucket}.${item.name}`)} | ${cell(item.description)} |`);
    }
    out.push("");
  }
  const unclassified = items.filter((item) => !item.kind || !item.group);
  out.push("## Unclassified", "", unclassified.length ? unclassified.map((item) => `- \`${item.signature}\``).join("\n") : "_Nothing: every method fits a group._", "");
  const layer = LAYERS[2];
  out.push("## sdk.admin: server facts and actions (agent MCP only; a script never has it)", "", BANNERS.admin, "", ...(layer.intro ?? []), "");
  out.push("Each entry says what a script does instead. The client reads below also exist on `sdk.admin` with the **server's** answer for any player (`sdk.admin.hitpoints(other)` is exact; `sdk.client.read.hitpoints(other)` is what the client shows): " +
    `${CLIENT_READS.map((name) => `\`${name}\``).join(", ")}.`, "");
  for (const sectionTitle of [...new Set(admin.map((item) => item.section))]) {
    out.push(`### ${sectionTitle}`, "", "| Signature | Who | Why here | Description | In a script, use instead |", "|---|---|---|---|---|");
    for (const item of admin.filter((each) => each.section === sectionTitle)) {
      const name = item.signature.replace(/\(.*/, "").replace(/^(static |async )+/, "");
      out.push(`| \`${cell(item.signature)}\` | ${WHO.admin} | ${why(`admin.${name}`)} | ${cell(item.description)} | ${cell(INSTEAD[name] ?? INSTEAD_DEFAULT)} |`);
    }
    out.push("");
  }
  out.push("## sdk.plan: plan machinery (never in a script)", "", BANNERS.plan, "",
    "Who runs what, where and when: deploying, arming, triggers, the waiting-player prompt, setting players up. Plans are JSON in `plugins/bots/plans`; this machinery (`plugins/player-sdk/plan/`) carries them out, and the agent MCP drives it through the `bot_plan` tool, and its `execute_code` calls it as `sdk.plan.<function>` to prototype orchestration (a new trigger, say). Extending it: [docs/agents/bot-deployment.md](../../docs/agents/bot-deployment.md#extending-sdkplan-adding-a-trigger-or-an-orchestration-function). Full guide: [docs/agents/bot-deployment.md](../../docs/agents/bot-deployment.md).", "",
    "| Function | Who | Why here | Description |", "|---|---|---|---|");
  for (const item of planMethods()) out.push(`| \`${cell(item.signature)}\` | ${WHO.plan} | ${why(`plan.${item.signature.replace(/\(.*/, "").replace(/^async /, "")}`)} | ${cell(item.description)} |`);
  out.push("");
  out.push("## sdk.llm: a model for a saved script (the plan grants it)", "", BANNERS.llm, "",
    "Statuses: `ok`, `refused`, `rejected`, `max_steps`, `rate_limited`, `over_budget`, `timeout`, `error`. The model's tools are `<group>_<method>` of `read`, `queries`, `write` and `actions` (described in `llm-tools.json`); the plan's policy picks them, a script can only narrow them. Guide: [docs/agents/bot-deployment.md](../../docs/agents/bot-deployment.md#giving-a-bot-an-llm-brain-sdkllm-and-sdkplanbrain).", "",
    "| Signature | Who | Why here | Description |", "|---|---|---|---|");
  for (const item of llmMethods()) out.push(`| \`sdk.llm.${cell(item.signature)}\` | ${WHO.llm} | ${why(`llm.${item.name}`)} | ${cell(item.description)} |`);
  out.push("");
  return out.join("\n");
}

/**
 * llm-tools.json: what a model is told about each tool sdk.llm may give it (LlmTools.PlayerSdk.js): `<group>_<method>` ->
 * { signature, description, section }. The section (the actions' own: "Getting about", "Banks and shops"...) picks the default set.
 */
function renderTools() {
  const tools = {};
  const sectionOf = (item) => (item.group !== "actions" ? item.group : item.layer === "sdk" ? "Waits and composed clicks (the SDK's own)" : item.section);
  for (const item of classified().items) {
    if (!["read", "queries", "write", "actions"].includes(item.group)) continue;
    tools[`${item.group}_${item.as}`] = { signature: shown(item).replace(/^(static |async )+/, ""), description: item.description, section: sectionOf(item) };
  }
  // sdk.data tools are not in the model's list yet: LlmTools gives a model its four client groups only (opt-in data tools come with the plan's tool list).
  const sorted = Object.fromEntries(Object.keys(tools).sort().map((name) => [name, tools[name]]));
  return `${JSON.stringify(sorted, null, 2)}\n`;
}

if (require.main === module) {
  const files = [[OUT, render()], [TOOLS_OUT, renderTools()]];
  if (process.argv.includes("--check")) {
    for (const [file, text] of files) {
      const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
      if (current !== text) {
        console.error(`${path.relative(process.cwd(), file)} is out of date: run node scripts/player-sdk-api.cjs`);
        process.exit(1);
      }
    }
    console.log("API.md and llm-tools.json are up to date");
  } else {
    for (const [file, text] of files) {
      fs.writeFileSync(file, text);
      console.log(`Wrote ${path.relative(process.cwd(), file)}`);
    }
  }
}

module.exports = { dataItems, REASONS, WHO, BANNERS, ACCESS, planMethods, llmMethods, render, renderTools, methodsOf, classified, LAYERS, OUT, TOOLS_OUT };
