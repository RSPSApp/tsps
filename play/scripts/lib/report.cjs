"use strict";
// What the player sees: numbered steps, plain errors, and a report they can post on Discord.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { layout, envFor, readInstall } = require("./layout.cjs");

/** Something the player can understand: what happened, and what to do about it (`fix`). */
class PlayerError extends Error {
  constructor(message, { fix, step, logFile } = {}) {
    super(message);
    this.fix = fix;
    this.step = step;
    this.logFile = logFile;
  }
}

async function step(n, total, label, fn) {
  process.stdout.write(`[${n}/${total}] ${label} ${".".repeat(Math.max(3, 34 - label.length))} `);
  try {
    const result = await fn();
    console.log("ok");
    return result;
  } catch (error) {
    console.log("failed");
    error.step ??= label;
    throw error;
  }
}

const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function redact(text, { userName, envValues = [], tokens = [], players = [] } = {}) {
  let out = text.replace(/([\\/](?:Users|home)[\\/]+)[^\\/\r\n"':]+/gi, "$1<user>");
  // Longest first, so one value inside another can't leave a piece behind.
  const secrets = [...envValues, ...tokens].filter(value => value && value.length >= 5 && value !== "127.0.0.1");
  for (const secret of secrets.sort((a, b) => b.length - a.length)) out = out.replaceAll(secret, "<hidden>");
  const names = [[userName, "<user>"], ...players.map(name => [name, "<player>"])];
  for (const [name, label] of names) {
    if (name && name.length >= 3) out = out.replace(new RegExp(`(?<![a-z0-9])${escape(name).replace(/[_ ]/g, "[_ ]")}(?![a-z0-9])`, "gi"), label);
  }
  return out;
}

function playerNames(root) {
  try {
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(path.join(layout(root).saves, "players.sqlite"), { readOnly: true });
    try { return db.prepare("SELECT username FROM player_saves").all().map(row => row.username.split(":").pop()); } finally { db.close(); }
  } catch { return []; }
}

function adminToken(root) {
  try { return [fs.readFileSync(path.join(root, "server/data/definitions/world-admin.token"), "utf8").trim()]; } catch { return []; }
}

function writeHelpReport(root, { step: failedStep, error, logFile }) {
  const { logs, tools } = layout(root);
  let log = "";
  try { log = fs.readFileSync(logFile, "utf8").trimEnd().split(/\r?\n/).slice(-60).join("\n"); } catch {}
  let installed = [];
  try { installed = fs.readdirSync(tools).filter(name => /^(node|git|jdk\d+)-/.test(name)); } catch {}
  const text = [
    "LucidPS help report. Share this file with the LucidPS maintainer.",
    `System: ${os.version()} ${os.release()} ${os.arch()}, ${Math.round(os.totalmem() / 2 ** 30)} GB memory`,
    `LucidPS: ${readInstall(root).revision ?? "not finished setting up"}`,
    `Tools: ${installed.join(", ") || "none"}`,
    `Step: ${failedStep ?? "unknown"}`,
    `Problem: ${error instanceof PlayerError ? error.message : error?.stack ?? error}`,
    "", log ? `Last lines of ${path.basename(logFile)}:` : "No log.", log, "",
  ].join("\n");
  let userName = "";
  try { userName = os.userInfo().username; } catch {}
  const file = path.join(logs, "help-report.txt");
  fs.mkdirSync(logs, { recursive: true });
  fs.writeFileSync(file, redact(text, {
    userName, tokens: adminToken(root), players: playerNames(root),
    envValues: [...Object.values(envFor(root, "server")), ...Object.values(envFor(root, "client"))],
  }));
  return file;
}

module.exports = { PlayerError, step, redact, writeHelpReport };
