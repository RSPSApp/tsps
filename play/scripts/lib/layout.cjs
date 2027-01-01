"use strict";
// Where everything is, and the ports this checkout uses.
const fs = require("node:fs");
const path = require("node:path");
const { parseEnv } = require("node:util");

function layout(root) {
  const data = path.join(root, ".tsps");
  return {
    root, data,
    tools: path.join(data, "tools"),
    backups: path.join(data, "backups"),
    logs: path.join(data, "logs"),
    saves: path.join(root, "server", "data", "saves"),
    stateFile: path.join(data, "state.json"),
    installFile: path.join(data, "install.json"),
    updateFile: path.join(data, "update.json"),
  };
}

function readEnvFile(file) {
  try { return parseEnv(fs.readFileSync(file, "utf8")); } catch { return {}; }
}

/** The .env values a package runs with, in scripts/run-with-env.mjs's order: root, then the package's own. */
function envFor(root, name) {
  return { ...readEnvFile(path.join(root, ".env")), ...readEnvFile(path.join(root, name, ".env")) };
}

function readSettings(root) {
  const server = envFor(root, "server");
  const client = envFor(root, "client");
  const gateway = readEnvFile(path.join(root, ".env")); // The gateway reads only the root file.
  return {
    host: client.HOST || "127.0.0.1",
    webPort: Number(client.PORT) || 3000,
    gamePort: Number(server.WEBSOCKET_PORT) || 43594,
    gatewayPort: Number(gateway.GATEWAY_PORT) || 43595,
    adminPort: Number(server.WORLD_ADMIN_PORT) || 49600,
  };
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

/** Written whole or not at all, so a power cut can't leave half a file. */
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const handle = fs.openSync(`${file}.tmp`, "w", 0o600); // Only for this player: state.json holds the key to the running game.
  try {
    fs.writeSync(handle, `${JSON.stringify(value, null, 2)}\n`);
    fs.fsyncSync(handle);
  } finally { fs.closeSync(handle); }
  fs.renameSync(`${file}.tmp`, file);
}

const readInstall = root => readJson(layout(root).installFile) ?? {};
const writeInstall = (root, patch) => writeJson(layout(root).installFile, { ...readInstall(root), ...patch });

/** Copies a file or folder and has the disk hold it before going on: what is copied may be replaced next. */
function copySafely(from, to) {
  fs.cpSync(from, to, { recursive: true });
  const files = fs.statSync(to).isDirectory() ? fs.readdirSync(to, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => path.join(entry.parentPath, entry.name)) : [to];
  const folders = process.platform === "win32" ? [] : [...new Set(files.map(file => path.dirname(file)))]; // Windows can't sync a folder.
  for (const place of [...files, ...folders]) {
    let handle;
    try { handle = fs.openSync(place, folders.includes(place) ? "r" : "r+"); fs.fsyncSync(handle); } catch {} // A read-only file.
    finally { if (handle !== undefined) fs.closeSync(handle); }
  }
}

module.exports = { copySafely, layout, envFor, readSettings, readJson, writeJson, readInstall, writeInstall };
