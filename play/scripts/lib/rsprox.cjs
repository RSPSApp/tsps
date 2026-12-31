"use strict";
// RSProx starts the RuneLite client and connects it to this world's gateway. It is another project's
// program with its own settings file, so only our own entry in that file is ever changed.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const { installedTool } = require("./tools.cjs");

const NAME = "tsps-local";

/** The line the gateway prints when it is ready (runelite-gateway/src/main/kotlin/gateway/Main.kt). */
function parseTarget(line) {
  const match = /^RSProx target: jav_config_url (\S+), game_server_port (\d+), revision (\d+), modulus ([0-9a-f]+)/.exec(line);
  return match && { javConfigUrl: match[1], port: Number(match[2]), revision: Number(match[3]), modulus: match[4] };
}

/** `yaml` with this world's target added or replaced, or null when it isn't laid out in a way this understands. */
function withTarget(yaml, target) {
  const eol = yaml.includes("\r\n") ? "\r\n" : "\n";
  const lines = yaml.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  if (lines.some(line => line.includes("\t"))) return null;
  const empty = line => /^\s*(#.*)?$/.test(line);
  const entry = indent => [`- name: "${NAME}"`, `  jav_config_url: "${target.javConfigUrl}"`, `  revision: "${target.revision}.1"`,
    `  game_server_port: ${target.port}`, `  modulus: "${target.modulus}"`].map(line => indent + line);
  const done = () => lines.join(eol) + eol;

  const top = lines.findIndex(line => !empty(line) && line.trim() !== "---");
  if (top < 0) { lines.push("config:", ...entry("  ")); return done(); }
  if (/^config:\s*\[\s*\]\s*$/.test(lines[top])) lines[top] = "config:";
  if (!/^config:\s*(#.*)?$/.test(lines[top])) return null;
  const first = lines.findIndex((line, i) => i > top && !empty(line));
  if (first < 0) { lines.splice(top + 1, 0, ...entry("  ")); return done(); }
  const indent = /^( *)- /.exec(lines[first])?.[1];
  if (indent === undefined) return null;
  const starts = [];
  for (let i = first; i < lines.length; i++) {
    if (empty(lines[i])) continue;
    if (lines[i].startsWith(`${indent}- `)) starts.push(i);
    else if (!lines[i].startsWith(`${indent}  `)) return null;
  }
  const blocks = starts.map((start, i) => {
    let end = starts[i + 1] ?? lines.length;
    while (empty(lines[end - 1])) end--; // Comments after an entry belong to the next one.
    return { start, end };
  });
  const named = new RegExp(`^${indent}(- |  )name:\\s*(["']?)${NAME}\\2\\s*(#.*)?$`);
  const ours = blocks.find(({ start, end }) => lines.slice(start, end).some(line => named.test(line)));
  if (ours) lines.splice(ours.start, ours.end - ours.start, ...entry(indent));
  else lines.splice(blocks.at(-1).end, 0, ...entry(indent));
  return done();
}

/** Writes the target into RSProx's file. False when the player has to add it by hand. */
function saveTarget(target, { home = os.homedir() } = {}) {
  const folder = path.join(home, ".rsprox");
  const [main, other] = ["proxy-targets.yaml", "proxy-targets.yml"].map(name => path.join(folder, name));
  const file = !fs.existsSync(main) && fs.existsSync(other) ? other : main; // As RSProx picks it.
  const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  const after = withTarget(before ?? "", target);
  if (after === null) return false;
  if (after === before) return true;
  fs.mkdirSync(folder, { recursive: true });
  if (before !== null && !fs.existsSync(`${file}.before-tsps`)) fs.writeFileSync(`${file}.before-tsps`, before);
  fs.writeFileSync(`${file}.tsps.tmp`, after);
  fs.renameSync(`${file}.tsps.tmp`, file);
  return true;
}

/** RSProx: on Linux the copy Setup downloaded, on Windows where its installer puts it or where the player told it to. */
function findRsprox(root, { env = process.env } = {}) {
  if (process.platform !== "win32") return installedTool(root, "rsprox");
  const usual = path.join(env.LOCALAPPDATA ?? "", "RSProx", "RSProx.exe");
  if (fs.existsSync(usual)) return usual;
  const { stdout } = spawnSync(path.join(env.SystemRoot ?? "C:\\Windows", "System32", "reg.exe"),
    ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\RSProx Launcher_is1", "/v", "InstallLocation"], { encoding: "utf8", windowsHide: true, timeout: 10000 });
  const folder = /InstallLocation\s+REG_SZ\s+(.+?)\s*$/m.exec(stdout ?? "")?.[1];
  const file = folder && path.join(folder, "RSProx.exe");
  return file && fs.existsSync(file) ? file : null;
}

module.exports = { NAME, parseTarget, withTarget, saveTarget, findRsprox };
