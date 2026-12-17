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
const METHOD = /^ {2}(static )?(async )?([a-zA-Z]\w*)\(([^)]*)\) \{$/;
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

function render() {
  const out = [
    "# Player SDK API reference",
    "",
    "> Generated from the source by `node scripts/player-sdk-api.cjs`. Do not edit by hand;",
    "> `--check` (run by tests/player-sdk-api.test.cjs) fails when it is out of date.",
    "> **`sdk` is only what a client can see and control; anything a player could not know or do is the plan's (`sdk.plan`).**",
    "> How the SDK works, and what each layer is for: [docs/player-sdk.md](../../docs/player-sdk.md).",
    "",
    "- `actions.*` are whole actions. They return `{ success, message, reason? }` with what happened,",
    "  checked in the game (the item is in the inventory, the door is open).",
    "- `sdk.send*` are single client clicks. They go through the same handlers as a player's",
    "  input, at the start of the player's next turn (or at once, for an immediate SDK); their",
    "  return value means sent, not done. Read the state, or wait, to see the effect.",
    "- `async` methods must be awaited.",
    "",
  ];
  for (const layer of LAYERS) {
    out.push(`## ${layer.title}`, "");
    if (layer.intro) out.push(...layer.intro, "");
    for (const section of methodsOf(layer)) {
      out.push(`### ${section.title}`, "", "| Signature | Description |", "|---|---|");
      for (const method of section.methods) out.push(`| \`${cell(method.signature)}\` | ${cell(method.description)} |`);
      out.push("");
    }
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

module.exports = { render, methodsOf, LAYERS, OUT };
