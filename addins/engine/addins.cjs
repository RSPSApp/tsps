"use strict";

// Finding the addins in addins/installed and reading what each one is: addin.json, the lock and its files. Nothing here looks at main.

const crypto = require("node:crypto");
const fs = require("./disk.cjs");
const path = require("node:path");
const { NAME, KINDS } = require("./ids.cjs");

const FOLDERS = ["server", "client", "cache", "tests", "docs"];
const FILES = ["addin.json", "addin.lock.json", "README.md", "LICENSE"];
const CLIENT = ["none", "optional", "required"];
/** What an addin may never contain or change: other people's data, secrets, build output and the start of the engine itself. */
const FORBIDDEN = [
  /(^|\/)\.env/, /(^|\/)node_modules\//, /(^|\/)\.git/, /^server\/(?:dist|caches|logs|node_modules)\//, /^server\/data\/(?:saves|map-edits|map-editor-backups|assets)\//,
  /^server\/data\/definitions\/(?:world\.local\.json|world-admin\.)/, /^server\/src\/main\/typescript\/elvarg\/(?:Server|AddinStart|ClientVersion\.generated)\.ts$/,
  /^client\/(?:build|node_modules)\//, /^client\/(?:craco\.config\.js|package\.json|tsconfig\.json)$/, /^server\/(?:package\.json|tsconfig\.json)$/,
];
const ASSET_FOLDERS = { models: "model", animations: "animation", graphics: "graphic", sprites: "sprite" };
const ROWS = { "items.json": "item", "npcs.json": "npc", "objects.json": "loc" };

function walk(folder, prefix = "") {
  return fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1).flatMap((entry) => {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.name === ".DS_Store") return [];
    if (entry.isSymbolicLink()) throw new Error(`${relative} is a link; copy the file into the addin`);
    return entry.isDirectory() ? walk(path.join(folder, entry.name), relative) : [relative];
  });
}

/** "a/Name.plugin.extend.js" -> { target: "a/Name.plugin.js", level: "extend" }. */
function levelOf(relative) {
  const match = /^(.*)\.(extend|replace)(\.[^./]+)$/.exec(relative);
  return match ? { target: match[1] + match[3], level: match[2] } : { target: relative, level: "add" };
}

function readManifest(folder, name) {
  const file = path.join(folder, "addin.json");
  if (!fs.existsSync(file)) throw new Error("addin.json is missing");
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(file, "utf8")); }
  catch (error) { throw new Error(`addin.json: ${error.message}`); }
  if (manifest?.name !== name) throw new Error(`addin.json: "name" is ${JSON.stringify(manifest?.name)}, but the folder is "${name}"`);
  if (!/^\d+\.\d+\.\d+$/.test(manifest.version ?? "")) throw new Error(`addin.json: "version" must be like 1.0.0`);
  const known = ["name", "version", "description", "tsps", "client", "needs", "turnOff", "stacks", "ids"];
  const unknown = Object.keys(manifest).filter((key) => !known.includes(key));
  if (unknown.length) throw new Error(`addin.json: unknown ${unknown.map((key) => `"${key}"`).join(", ")}`);
  const result = { description: "", tsps: "", client: "none", needs: {}, turnOff: [], stacks: [], ids: {}, ...manifest };
  if (!CLIENT.includes(result.client)) throw new Error(`addin.json: "client" must be ${CLIENT.join(", ")}`);
  for (const key of ["turnOff", "stacks"]) {
    if (!Array.isArray(result[key]) || result[key].some((entry) => typeof entry !== "string")) throw new Error(`addin.json: "${key}" must be a list of texts`);
  }
  for (const key of ["needs", "ids"]) if (typeof result[key] !== "object" || !result[key] || Array.isArray(result[key])) throw new Error(`addin.json: "${key}" must be an object`);
  for (const [id, kind] of Object.entries(result.ids)) {
    if (NAME.exec(id)?.[1] !== name || !Object.hasOwn(KINDS, kind)) throw new Error(`addin.json: "ids" needs "${name}:<thing>": one of ${Object.keys(KINDS).join(", ")}`);
  }
  return result;
}

function checkTarget(target) {
  if (FORBIDDEN.some((pattern) => pattern.test(target))) throw new Error(`${target}: an addin can't contain or change this`);
}

/** One addin: { name, folder, manifest, lock, files, hash, error }. `error` set means that it can't be used. */
function readAddin(folder) {
  const name = path.basename(folder);
  const addin = { name, folder, manifest: null, lock: null, files: [], hash: "", error: null };
  try {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error("the folder name may only have lower case letters, digits and -");
    addin.manifest = readManifest(folder, name);
    const all = walk(folder);
    const hash = crypto.createHash("sha256");
    for (const relative of all) {
      const top = relative.split("/")[0];
      if (relative.includes("/") ? !FOLDERS.includes(top) : !FILES.includes(relative)) {
        throw new Error(`${relative}: unknown place. Use ${FOLDERS.join("/, ")}/ or ${FILES.join(", ")}`);
      }
      if (top !== "tests" && top !== "docs" && top !== "README.md") hash.update(relative).update("\0").update(fs.readFileSync(path.join(folder, relative))).update("\0");
    }
    addin.hash = hash.digest("hex");
    if (all.includes("addin.lock.json")) addin.lock = JSON.parse(fs.readFileSync(path.join(folder, "addin.lock.json"), "utf8"));
    addin.files = all.filter((relative) => relative.startsWith("server/") || relative.startsWith("client/")).map((relative) => {
      const { target, level } = levelOf(relative);
      checkTarget(target);
      return { target, level, file: path.join(folder, relative), relative };
    });
    addin.manifest.turnOff.forEach(checkTarget);
    addin.cache = readCache(folder, name, all.filter((relative) => relative.startsWith("cache/")));
    const hasClient = addin.files.some((entry) => entry.target.startsWith("client/")) || addin.manifest.turnOff.some((target) => target.startsWith("client/"));
    if (hasClient && addin.manifest.client === "none") throw new Error(`addin.json: it has client files, so "client" must be "optional" or "required"`);
    if (!hasClient && addin.manifest.client === "required") throw new Error(`addin.json: "client" is "required", but it has no client files`);
  } catch (error) {
    addin.error = error.message;
  }
  return addin;
}

/** cache/: { rows: [{ kind, op, id, copyFrom, fields, stats }], assets: [{ kind, name, files }], maps: [{ region, level, file }] }. */
function readCache(folder, name, all) {
  const rows = [], maps = [];
  const assets = new Map();
  for (const relative of all) {
    const [, group, ...rest] = relative.split("/");
    const file = path.join(folder, relative);
    if (Object.hasOwn(ROWS, group) && !rest.length) {
      const list = JSON.parse(fs.readFileSync(file, "utf8"));
      if (!Array.isArray(list)) throw new Error(`${relative} must be a list`);
      list.forEach((row, index) => rows.push(readRow(row, ROWS[group], name, `${relative} row ${index + 1}`)));
    } else if (group === "maps" && rest.length === 1) {
      const match = /^(\d{1,5})(\.replace)?\.pack$/.exec(rest[0]);
      if (!match) throw new Error(`${relative}: name a map <region id>.pack`);
      maps.push({ region: Number(match[1]), level: match[2] ? "replace" : "add", file });
    } else if (Object.hasOwn(ASSET_FOLDERS, group) && rest.length) {
      const kind = ASSET_FOLDERS[group];
      const isFolder = kind === "animation" || kind === "graphic";
      // An animation can also be one file: { "seq.dat": "<base64>", "frames/1-2.dat": "<base64>" }.
      const packed = kind === "animation" && rest.length === 1 && rest[0].endsWith(".json");
      const thing = packed ? rest[0].slice(0, -5) : isFolder ? rest[0] : rest.join("/").replace(/\.(?:dat|png)$/, "");
      if (packed ? false : isFolder ? rest.length < 2 : !(kind === "model" ? /\.dat$/ : /\.png$/).test(relative)) {
        throw new Error(`${relative}: ${isFolder ? "give each one its own folder with the exported files" : `use a ${kind === "model" ? ".dat" : ".png"} file`}`);
      }
      const id = `${name}:${group}/${thing}`;
      if (!NAME.test(id)) throw new Error(`${relative}: use lower case letters, digits, - and _ in the name`);
      if (!assets.has(id)) assets.set(id, { kind, name: id, files: new Map() });
      if (kind === "graphic" && rest[1] === "graphic.json") {
        // { "model": "<name or ID>", "animation": "<name or ID>" }: what the graphic shows and how it moves.
        assets.get(id).links = JSON.parse(fs.readFileSync(file, "utf8"));
        continue;
      }
      if (packed) {
        for (const [part, data] of Object.entries(JSON.parse(fs.readFileSync(file, "utf8")))) {
          if (!/^(?:seq|keyframes|framemap-\d+|frames\/\d+-\d+)\.dat$/.test(part)) throw new Error(`${relative}: "${part}" isn't a file of an animation`);
          assets.get(id).files.set(part, Buffer.from(data, "base64"));
        }
        continue;
      }
      assets.get(id).files.set(isFolder ? rest.slice(1).join("/") : "", file);
    } else throw new Error(`${relative}: unknown place in cache/`);
  }
  return { rows, maps, assets: [...assets.values()] };
}

function readRow(row, kind, name, where) {
  const operations = ["add", "extend", "turnOff"].filter((key) => row?.[key] !== undefined);
  if (operations.length !== 1) throw new Error(`${where}: use one of "add", "extend" and "turnOff"`);
  const [op] = operations;
  const unknown = Object.keys(row).filter((key) => ![op, ...op === "turnOff" ? [] : ["copyFrom", "fields", ...kind === "item" ? ["stats"] : []]].includes(key));
  if (unknown.length) throw new Error(`${where}: unknown ${unknown.map((key) => `"${key}"`).join(", ")}`);
  const id = row[op];
  if (op === "add" ? NAME.exec(id)?.[1] !== name : !Number.isInteger(id) || id < 0) {
    throw new Error(`${where}: ${op === "add" ? `"add" needs a name like "${name}:thing"` : `"${op}" needs an ID of main`}`);
  }
  const { copyFrom, fields = {}, stats } = row;
  if (copyFrom !== undefined && copyFrom !== null && !Number.isInteger(copyFrom) && !NAME.test(copyFrom)) throw new Error(`${where}: "copyFrom" must be an ID, an addin name or null`);
  if (typeof fields !== "object" || !fields || Array.isArray(fields)) throw new Error(`${where}: "fields" must be an object`);
  for (const key of ["actions", "inventoryActions", "groundActions"]) {
    if (fields[key] !== undefined && (!Array.isArray(fields[key]) || fields[key].length !== 5)) throw new Error(`${where}: "${key}" needs five places; use null for an empty one`);
  }
  return { kind, op, id, copyFrom, fields, stats, where };
}

/** Every addin in the folder, in order of name. */
function discover(installed) {
  if (!fs.existsSync(installed)) return [];
  return fs.readdirSync(installed, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => readAddin(path.join(installed, entry.name)))
    .sort((a, b) => a.name < b.name ? -1 : 1);
}

/** Whether `version` fits `range`: "*", "1.x", "1.2.x", "^1.2.0", ">=1.2.0" or "1.2.0". */
function fits(version, range) {
  const have = version.split(".").map(Number);
  const match = /^(\^|>=)?(\d+)(?:\.(\d+|x))?(?:\.(\d+|x))?$/.exec(range);
  if (range === "*") return true;
  if (!match) throw new Error(`unknown version range "${range}"; use 1.x, ^1.2.0, >=1.2.0, 1.2.0 or *`);
  const want = match.slice(2).map((part) => part === undefined || part === "x" ? null : Number(part));
  const order = want.reduce((result, part, index) => result || have[index] - (part ?? 0), 0);
  if (match[1] === ">=") return order >= 0;
  if (match[1] === "^") return have[0] === want[0] && order >= 0;
  return want.every((part, index) => part === null || part === have[index]);
}

module.exports = { discover, readAddin, levelOf, fits, ASSET_FOLDERS };
