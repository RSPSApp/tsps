"use strict";
// The private Node, Git and Java in .tsps/tools. Nothing here touches what the player has installed.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { Readable, Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const { exec } = require("./exec.cjs");
const { layout, readJson } = require("./layout.cjs");
const { PlayerError } = require("./report.cjs");

const STALL_MS = 60 * 1000;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
/** Read from disk each time: after an update the file names the new version's tools. */
function readManifest() {
  const all = readJson(path.join(__dirname, "..", "tools.json"));
  const here = Object.entries(all).map(([name, tool]) => [name, tool[`${process.platform}-${process.arch}`] ?? tool.any, tool.version]);
  return Object.fromEntries(here.filter(([, entry]) => entry).map(([name, entry, version]) => [name, { ...entry, version }]));
}
/** Whether there is a download of this tool for this system. Linux and Mac have none for Git: players install that. */
const offers = name => name in readManifest();
// The system is in the name, so a folder copied to another computer gets tools that run there.
const toolPath = (root, name, entry) => path.join(layout(root).tools, `${name}-${entry.version}-${process.platform}-${process.arch}${entry.folder === undefined ? path.extname(new URL(entry.url).pathname) : ""}`);
const exePath = (root, name, entry) => entry.folder === undefined ? toolPath(root, name, entry) : path.join(toolPath(root, name, entry), entry.exe);

/** Renames, waiting a while for an antivirus that is still reading the new files. */
async function moveInto(from, to, { rename = fs.renameSync, waitMs = 10000 } = {}) {
  const until = Date.now() + waitMs;
  for (;;) {
    try { return rename(from, to); } catch (error) {
      if (!["EPERM", "EBUSY", "EACCES"].includes(error.code)) throw error;
      if (Date.now() >= until) throw new PlayerError(`This computer would not let Setup finish ${path.basename(to)}.`,
        { fix: "Your antivirus is probably still checking it. Wait a minute, then try again. If it keeps happening, allow this folder in your antivirus." });
      await pause(100);
    }
  }
}

/** Downloads to `target`, or leaves nothing there. A download that stops moving for a minute is given up. */
async function download(entry, target, { fetch = globalThis.fetch } = {}) {
  const abort = new AbortController();
  let timer;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => abort.abort(), STALL_MS); };
  const hash = crypto.createHash("sha256");
  try {
    alive();
    const response = await fetch(entry.url, { signal: abort.signal });
    if (/text\/html/i.test(response.headers.get("content-type") ?? "") && response.ok) throw new PlayerError("The internet connection sent a web page instead of the download.",
      { fix: "If you are on public or hotel Wi-Fi, open your browser and sign in to your Wi-Fi first, then try again." });
    if (!response.ok) throw new PlayerError(`The download server refused (${response.status}).`, { fix: "Try again in a few minutes." });
    const count = new Transform({ transform(chunk, _, done) { alive(); hash.update(chunk); done(null, chunk); } });
    await pipeline(Readable.fromWeb(response.body), count, fs.createWriteStream(target), { signal: abort.signal });
    if (hash.digest("hex") !== entry.sha256) throw new PlayerError("A download did not match what was expected, so it was deleted.",
      { fix: "Try again. If it keeps happening, ask in the Discord: the file may have been replaced." });
  } catch (error) {
    fs.rmSync(target, { force: true });
    if (error instanceof PlayerError) throw error;
    if (error.code === "ENOSPC") throw new PlayerError("The disk is full.", { fix: "Free some space, then try again." });
    throw new PlayerError(`A download failed (${error.cause?.code ?? error.code ?? error.name}).`, { fix: "Check your internet connection, then try again. A firewall or antivirus can also block it." });
  } finally { clearTimeout(timer); }
}

async function ensureTool(root, name, { fetch, manifest = readManifest() } = {}) {
  const entry = manifest[name];
  const exe = exePath(root, name, entry);
  if (fs.existsSync(exe)) return exe;
  const { tools, logs } = layout(root);
  const partial = path.join(tools, `${name}.partial`);
  const unpacking = path.join(tools, `${name}.unpacking`);
  fs.mkdirSync(tools, { recursive: true });
  fs.rmSync(unpacking, { recursive: true, force: true });
  await download(entry, partial, { fetch });
  if (entry.folder === undefined) { fs.chmodSync(partial, 0o755); await moveInto(partial, exe); return exe; }
  try {
    fs.mkdirSync(unpacking);
    const tar = process.platform === "win32" ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
    // From inside the folder: Windows' tar can't read a full path with letters from another alphabet.
    const { code } = await exec(tar, ["-xf", path.basename(partial), "-C", path.basename(unpacking)], { cwd: tools, log: path.join(logs, "tools.log") });
    if (code !== 0) throw new PlayerError("A download could not be unpacked.", { fix: "Check that the disk is not full, then try again.", logFile: path.join(logs, "tools.log") });
    // A folder that is there already has lost its program, to an antivirus for example.
    const replace = (from, to) => { fs.rmSync(to, { recursive: true, force: true }); fs.renameSync(from, to); };
    await moveInto(path.join(unpacking, entry.folder), toolPath(root, name, entry), { rename: replace });
  } finally {
    fs.rmSync(partial, { force: true });
    fs.rmSync(unpacking, { recursive: true, force: true });
  }
  return exe;
}

/** Where a tool of this system's is, or null when it hasn't been downloaded. */
function installedTool(root, name) {
  const entry = readManifest()[name];
  const exe = entry && exePath(root, name, entry);
  return exe && fs.existsSync(exe) ? exe : null;
}

/** The environment for a command: this process's, with the private tools and their caches first. */
function toolEnv(root, { java = null, manifest = readManifest() } = {}) {
  const env = { ...process.env };
  const folder = name => {
    const exe = manifest[name] && exePath(root, name, manifest[name]);
    return exe && fs.existsSync(exe) ? path.dirname(exe) : null;
  };
  // Windows spells it Path; a copied object would otherwise hold both and the wrong one could win.
  const pathKey = Object.keys(env).find(key => key.toUpperCase() === "PATH") ?? "PATH";
  env[pathKey] = [folder("node") ?? path.dirname(process.execPath), folder("git"), env[pathKey]].filter(Boolean).join(path.delimiter);
  const cache = path.join(layout(root).tools, "cache");
  env.npm_config_cache = path.join(cache, "npm");
  env.YARN_GLOBAL_FOLDER = path.join(cache, "yarn");
  env.YARN_CACHE_FOLDER = path.join(cache, "yarn", "cache");
  env.GRADLE_USER_HOME = path.join(cache, "gradle");
  delete env.NODE_OPTIONS;
  const jdk21 = folder("jdk21");
  if (jdk21) env.QUEST_HELPER_JAVA_HOME = path.dirname(jdk21);
  const home = java && folder(`jdk${java}`); // The folder above bin, which on a Mac is deep inside the download.
  if (home) env.JAVA_HOME = path.dirname(home);
  return env;
}

module.exports = { ensureTool, installedTool, offers, download, moveInto, toolEnv };
