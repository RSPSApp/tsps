#!/usr/bin/env node
// Writes plugins/player-sdk/API.md, the player SDK's method reference, from the source of its two
// layers (PlayerActions.PlayerSdk.js, Sdk.PlayerSdk.js) and the bot-only sdk.admin (Queries.PlayerSdk.js): every public method, its signature and
// the comment above it, grouped by the sections the source marks. rs-sdk keeps its API.md the same
// way. `--check` fails when the file is out of date (tests/player-sdk-api.test.cjs runs it).
//
//   node scripts/player-sdk-api.cjs           write it
//   node scripts/player-sdk-api.cjs --check   compare only
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const SDK = path.join(__dirname, "..", "plugins", "player-sdk");
const OUT = path.join(SDK, "API.md");
const LAYERS = [
  { file: "PlayerActions.PlayerSdk.js", title: "actions: PlayerActions (whole actions)", className: "PlayerActions" },
  { file: "Sdk.PlayerSdk.js", title: "sdk: PlayerSDK (reads, single clicks, waits)", className: "PlayerSDK" },
  {
    file: "Queries.PlayerSdk.js", title: "sdk.admin: server facts and actions (bot-only)", className: "ClientQueries",
    intro: [
      "A bot script's SDK has `sdk.admin` (the bot-script runtime grants it, on its own player only). Code the agent MCP runs",
      "(`execute_code`, `interject`, drafts) has it on any player. The MCP's player tools, sdk:create and sandboxed code get a",
      "client's SDK, where reading `sdk.admin` throws.",
      "Reads take any player or NPC; actions that change the game are a bot's own account setup",
      "(a kit, a spawn). Everything a bot does in the game still goes through `sdk.write.*` clicks.",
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
  const lines = fs.readFileSync(path.join(SDK, file), "utf8").split("\n");
  const start = lines.findIndex((line) => line.startsWith(`class ${className}`));
  const end = lines.findIndex((line, i) => i > start && line === "}");
  const sections = [];
  let section = { title: "General", methods: [] };
  for (let i = start + 1; i < end; i++) {
    if (BANNER.test(lines[i]) && BANNER.test(lines[i + 2] ?? "") && /^ {2}\/\/ \S/.test(lines[i + 1])) {
      if (section.methods.length) sections.push(section);
      section = { title: lines[i + 1].replace(/^ {2}\/\/ /, ""), methods: [] };
      i += 2;
      continue;
    }
    const match = METHOD.exec(lines[i]);
    if (!match) continue;
    const [, isStatic, isAsync, name, params] = match;
    if (name === "constructor" || ["if", "for", "while", "switch", "catch"].includes(name)) continue;
    section.methods.push({
      signature: `${isStatic ? "static " : ""}${isAsync ? "async " : ""}${name}(${params.trim()})`,
      description: commentAbove(lines, i) || "_No description._",
    });
  }
  if (section.methods.length) sections.push(section);
  return sections;
}

const cell = (text) => text.replace(/\|/g, "\\|");

const { CLIENT_READS, READ_SOURCES } = require("../plugins/player-sdk/Reads.PlayerSdk");

// The framework every `sdk` method fits into (docs/player-sdk.md): a method is a raw read of what the client was sent or knows,
// a rule (a read derived from reads and the game's rules), a click (a raw write: one client message) or a routine (a derived
// write: clicks and waits composed). A test requires "Unclassified" to be empty.
const KINDS = [
  ["read", "Reads", "Raw reads: what the server sent the client (packets), what the cache and map say (static), or the script's own. Each carries its source."],
  ["rule", "Rules", "Derived reads: what a player works out from reads and the game's rules (can I attack, what is the best tool, a route)."],
  ["click", "Clicks", "Raw writes: one message a client sends (`sdk.send*`). The return value means sent, not done."],
  ["routine", "Routines", "Derived writes: clicks and waits composed (`actions.*`, `sdk.wait*`). They return what happened, checked in the game."],
];
const Groups = require("../plugins/player-sdk/Groups.PlayerSdk");
// The kind of a method is its group: read, write (click), queries (rule) or actions (routine); the name is `sdk.<group>.<as>`.
const GROUP_OF_KIND = { read: "read", click: "write", rule: "queries", routine: "actions" };
const KIND_OF_GROUP = { read: "read", write: "click", queries: "rule", actions: "routine" };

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
  for (const section of methodsOf(LAYERS[2])) {
    for (const method of section.methods) {
      const name = nameOf(method);
      if (!CLIENT_READS.includes(name)) { admin.push({ section: section.title, ...method }); continue; }
      const source = sourceOf(name);
      add("sdk", section.title, method, source === "rule" ? "rule" : "read", source === "rule" ? null : source);
    }
  }
  // Two flat names can share one grouped name (sendSay and say are both sdk.write.say): list it once.
  const seen = new Set();
  const unique = items.filter((item) => {
    const key = `${item.group}.${item.as}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { items: unique, admin };
}

/** `async walkTo(...)` shown as `async sdk.actions.walkTo(...)`: the group and the name inside it. */
const shown = (item) => item.signature.replace(/^((?:static |async )*)\w+/, `$1sdk.${item.group}.${item.as}`);

const GROUPS = [
  ["read", "sdk.read.*: reads", "Raw reads: what the server sent the client (packets), what the cache and map say (static), or the script's own notes. Each carries its source. Calls no write."],
  ["queries", "sdk.queries.*: queries", "Derived reads: what a player works out from reads and the game's rules (can I attack, what is the best tool, a route). Calls only reads and other queries."],
  ["write", "sdk.write.*: writes", "Raw writes: one message a client sends. The return value means sent, not done."],
  ["actions", "sdk.actions.*: actions", "Derived writes: writes and waits composed, using queries and reads. They return what happened, checked in the game."],
];

function render() {
  const out = [
    "# Player SDK API reference",
    "",
    "> Generated from the source by `node scripts/player-sdk-api.cjs`. Do not edit by hand;",
    "> `--check` (run by tests/player-sdk-api.test.cjs) fails when it is out of date.",
    "> **`sdk` is only what a client can see and control; anything a player could not know or do is the plan's (`sdk.plan`).**",
    "> How the SDK works, and what each group is for: [docs/player-sdk.md](../../docs/player-sdk.md).",
    "> What each namespace may and must never do, the decision table and the open debt: [the hard rules](../../docs/player-sdk.md#the-namespaces-what-is-and-is-not-allowed).",
    "",
    "Every method lives in one of four groups on `sdk`:",
    "",
    "| | Reads (what is) | Writes (what is done) |",
    "|---|---|---|",
    "| **Raw** (what the client has or does) | **`sdk.read.*`**: the packets the server sent, the cache and map, the script's own notes | **`sdk.write.*`**: one client message each |",
    "| **Derived** (composed) | **`sdk.queries.*`**: reads plus the game's rules | **`sdk.actions.*`**: writes and waits composed |",
    "",
    "Dependencies point one way: actions use queries, reads and writes; queries use only reads; a write sends exactly one client message.",
    "A read's **source** is where its data comes from: `packets` (what the server sent this client), `static` (cache, map, wiki",
    "knowledge) or `own` (the script's own notes and client). There is no `server` source. `async` methods must be awaited.",
    "",
  ];
  const { items, admin } = classified();
  for (const [group, title, blurb] of GROUPS) {
    const of = items.filter((item) => item.group === group);
    out.push(`## ${title}`, "", blurb, "");
    if (group === "read") {
      for (const source of ["packets", "static", "own"]) {
        const rows = of.filter((item) => item.source === source);
        if (!rows.length) continue;
        out.push(`### Source: ${source}`, "", "| Signature | Description |", "|---|---|");
        for (const item of rows) out.push(`| \`${cell(shown(item))}\` | ${cell(item.description)} |`);
        out.push("");
      }
      continue;
    }
    // The actions keep their own sections (getting about, banks...); the other groups' sections are mixed, so one table.
    const sectionOf = (item) => (item.layer === "sdk" ? "Waits and composed clicks (the SDK's own)" : item.section);
    const titles = group === "actions" ? [...new Set(of.map(sectionOf))] : [null];
    for (const sectionTitle of titles) {
      out.push(`### sdk.${group}.*${sectionTitle ? ` ${sectionTitle}` : ""}`, "", "| Signature | Description |", "|---|---|");
      for (const item of of.filter((each) => sectionTitle === null || sectionOf(each) === sectionTitle)) {
        out.push(`| \`${cell(shown(item))}\` | ${cell(item.description)} |`);
      }
      out.push("");
    }
  }
  const unclassified = items.filter((item) => !item.kind || !item.group);
  out.push("## Unclassified", "", unclassified.length ? unclassified.map((item) => `- \`${item.signature}\``).join("\n") : "_Nothing: every method fits a group._", "");
  const layer = LAYERS[2];
  out.push("## sdk.admin: server facts and actions (agent MCP only; a script never has it)", "", ...(layer.intro ?? []), "");
  for (const sectionTitle of [...new Set(admin.map((item) => item.section))]) {
    out.push(`### ${sectionTitle}`, "", "| Signature | Description |", "|---|---|");
    for (const item of admin.filter((each) => each.section === sectionTitle)) out.push(`| \`${cell(item.signature)}\` | ${cell(item.description)} |`);
    out.push("");
  }
  return out.join("\n");
}

if (require.main === module) {
  const text = render();
  if (process.argv.includes("--check")) {
    const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : "";
    if (current !== text) {
      console.error(`${path.relative(process.cwd(), OUT)} is out of date: run node scripts/player-sdk-api.cjs`);
      process.exit(1);
    }
    console.log("API.md is up to date");
  } else {
    fs.writeFileSync(OUT, text);
    console.log(`Wrote ${path.relative(process.cwd(), OUT)}`);
  }
}

module.exports = { render, methodsOf, classified, LAYERS, OUT };
