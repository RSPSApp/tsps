#!/usr/bin/env node
// Writes plugins/player-sdk/API.md, the player SDK's method reference, from the source of its two
// layers (PlayerActions.PlayerSdk.js, Sdk.PlayerSdk.js) and the bot-only sdk.admin (Server.PlayerSdk.js): every public method, its signature and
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
    file: "Server.PlayerSdk.js", title: "sdk.admin: server facts and actions (bot-only)", className: "BotServer",
    intro: [
      "A bot script's SDK has `sdk.admin` (the bot-script runtime grants it, on its own player only). Code the agent MCP runs",
      "(`execute_code`, `interject`, drafts) has it on any player. The MCP's player tools, sdk:create and sandboxed code get a",
      "client's SDK, where reading `sdk.admin` throws.",
      "Reads take any player or NPC; actions that change the game are a bot's own account setup",
      "(a kit, a spawn). Everything a bot does in the game still goes through `sdk.send*` clicks.",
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
const PATH_RULES = new Set(["findPath", "sendFindPath", "planTravel", "planSail", "isDoorTemporarilyBlocked"]);
const ROUTINES_IN_SDK = new Set(["clickTransport", "blockDoorTemporarily", "checkpoint", "sendWait"]);

function sourceOf(name) {
  for (const [source, names] of Object.entries(READ_SOURCES)) if (names.includes(name)) return source;
  return null;
}

/** The kind (and a read's source) of a method of the client layer (PlayerSDK). */
function sdkKind(name) {
  if (PATH_RULES.has(name)) return { kind: "rule" };
  if (ROUTINES_IN_SDK.has(name) || /^wait/.test(name)) return { kind: "routine" };
  if (name === "send" || /^send/.test(name) || /^click(Dialog|Interface)/.test(name)) return { kind: "click" };
  if (/^(take)/.test(name)) return { kind: "read", source: "own" };
  return { kind: "read", source: "packets" };
}

function classified() {
  const items = [];
  const add = (layer, section, method, kind, source) => items.push({ layer, section, ...method, kind, source });
  const nameOf = (method) => method.signature.replace(/\(.*/, "").replace(/^(static |async )+/, "");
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
  return { items, admin };
}

const PREFIX = { actions: "actions.", sdk: "sdk." };
/** `async walkTo(...)` shown as `async actions.walkTo(...)`. */
const shown = (layer, signature) => signature.replace(/^((?:static |async )*)/, `$1${PREFIX[layer]}`);

function render() {
  const out = [
    "# Player SDK API reference",
    "",
    "> Generated from the source by `node scripts/player-sdk-api.cjs`. Do not edit by hand;",
    "> `--check` (run by tests/player-sdk-api.test.cjs) fails when it is out of date.",
    "> **`sdk` is only what a client can see and control; anything a player could not know or do is the plan's (`sdk.plan`).**",
    "> How the SDK works, and what each layer is for: [docs/player-sdk.md](../../docs/player-sdk.md).",
    "",
    "Every method fits one of four kinds:",
    "",
    "| | Reads (what is) | Writes (what is done) |",
    "|---|---|---|",
    "| **Raw** (what the client has or does) | **Reads**: the packets the server sent, the cache and map, the script's own notes | **Clicks**: one client message |",
    "| **Derived** (composed) | **Rules**: reads plus the game's rules | **Routines**: clicks and waits composed |",
    "",
    "A read's **source** is where its data comes from: `packets` (what the server sent this client), `static` (cache, map, wiki",
    "knowledge), `own` (the script's own notes and client), or `server` (**migration debt**: a live read of a server object, guarded",
    "but not yet built on packets; this list only shrinks). `async` methods must be awaited.",
    "",
  ];
  const { items, admin } = classified();
  for (const [kind, title, blurb] of KINDS) {
    const of = items.filter((item) => item.kind === kind);
    out.push(`## ${title}`, "", blurb, "");
    if (kind === "read") {
      for (const source of ["packets", "static", "own", "server"]) {
        const group = of.filter((item) => item.source === source);
        if (!group.length) continue;
        out.push(`### Source: ${source}${source === "server" ? " (debt, only shrinks)" : ""}`, "", "| Signature | Description |", "|---|---|");
        for (const item of group) out.push(`| \`${cell(shown(item.layer, item.signature))}\` | ${cell(item.description)} |`);
        out.push("");
      }
      continue;
    }
    for (const layer of ["sdk", "actions"]) {
      const group = of.filter((item) => item.layer === layer);
      if (!group.length) continue;
      // The actions layer keeps its own sections (getting about, banks...); the sdk layer's sections are mixed, so one table.
      const titles = layer === "actions" ? [...new Set(group.map((item) => item.section))] : [null];
      for (const sectionTitle of titles) {
        out.push(`### ${PREFIX[layer]}*${sectionTitle ? ` ${sectionTitle}` : ""}`, "", "| Signature | Description |", "|---|---|");
        for (const item of group.filter((each) => sectionTitle === null || each.section === sectionTitle)) {
          out.push(`| \`${cell(shown(layer, item.signature))}\` | ${cell(item.description)} |`);
        }
        out.push("");
      }
    }
  }
  const unclassified = items.filter((item) => !item.kind);
  out.push("## Unclassified", "", unclassified.length ? unclassified.map((item) => `- \`${item.signature}\``).join("\n") : "_Nothing: every method fits the framework._", "");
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
