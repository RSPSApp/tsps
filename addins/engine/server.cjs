"use strict";

// Putting the plan into a running server. An addin's file gets the path it would have in main, so everything of main that lists a folder,
// reads a file or requires one finds it there, and `require("../X")` in an addin finds the addin's X or main's. Main's files on disk
// don't change: writing to one that an addin changes is refused, or the combined text would end up in it.

const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const real = require("./disk.cjs");
const Code = require("./code.cjs");
const { create } = require("./runtime.js");
const { isReloaded } = require("./plan.cjs");

const SOURCE = "server/src/main/typescript/elvarg/";
const API = path.join(__dirname, "api.cjs");

/**
 * `plan`: from makePlan. `compiled`: the server runs from server/dist, so an addin's TypeScript takes the place of its compiled file.
 * `onFailure(addin, error)`: an addin's own code failed while main's file loaded.
 */
function install(plan, { compiled, onFailure }) {
  const { root, installed } = plan;
  const underRoot = root + path.sep, underInstalled = installed + path.sep;
  const absolute = (target) => path.join(root, ...target.split("/"));
  /** The path that Node loads for a file of main: server/src/…/X.ts runs from server/dist/X.js. */
  const runtimePath = (target) => compiled && target.startsWith(SOURCE) && /\.ts$/.test(target)
    ? absolute(`server/dist/${target.slice(SOURCE.length).replace(/\.ts$/, ".js")}`) : absolute(target);
  const targetOf = (file) => {
    const relative = path.relative(root, file).split(path.sep).join("/");
    return compiled && relative.startsWith("server/dist/") ? SOURCE + relative.slice("server/dist/".length).replace(/\.js$/, ".ts") : relative;
  };

  // `reads`: path in main -> the file that is read for it. `folders`: folder in main -> what addins add to it and hide in it.
  // `stems`: a path without its extension -> an addin's file that main doesn't have, for require("./X").
  let reads, folders, extended, owned, stems;
  const originals = new Map();
  function use(next) {
    reads = new Map();
    folders = new Map();
    extended = new Map();
    owned = new Map();
    stems = new Map();
    const requirable = (at, target) => {
      for (const file of [at, absolute(target)]) for (const stem of [file, file.replace(/\.[^./\\]+$/, ""), file.replace(/[/\\]index\.[^./\\]+$/, "")]) if (!stems.has(stem)) stems.set(stem, at);
    };
    const list = (file, change) => {
      const folder = path.dirname(file);
      if (!folders.has(folder)) folders.set(folder, { files: new Map(), folders: new Set(), hidden: new Set() });
      change(folders.get(folder), path.basename(file));
      // The folder may be the addin's own too.
      if (folder !== root && !real.existsSync(folder)) list(folder, (parent, name) => parent.folders.add(name));
    };
    for (const [target, file] of next.reads) {
      const owner = next.owners.get(target);
      const at = runtimePath(target);
      reads.set(at, file);
      owned.set(at, owner.addin);
      owned.set(absolute(target), owner.addin);
      if (owner.level === "add") {
        list(at, (folder, name) => folder.files.set(name, file));
        requirable(at, target);
      }
      if (owner.level === "off") list(at, (folder, name) => folder.hidden.add(name));
      if (owner.level === "replace") {
        // require("./X.original") in a replacing file is main's own X.
        const original = at.replace(/(\.[^./\\]+)$/, ".original$1");
        reads.set(original, at);
        requirable(original, original.slice(root.length + 1));
        originals.set(original, at);
      }
    }
    for (const asset of next.assets) for (const [name, source] of asset.files) {
      const file = Buffer.isBuffer(source) ? unpacked(source) : source;
      const at = absolute(`server/data/assets/${asset.file}${name ? `/${name}` : ""}`);
      reads.set(at, file);
      list(at, (folder, base) => folder.files.set(base, file));
    }
    for (const [target, layers] of next.extended) if (target.startsWith("server/")) {
      const at = runtimePath(target);
      extended.set(at, layers.map((layer) => {
        // The extend file runs as if it were next to the file it extends, one per addin.
        const file = at.replace(/(\.[^./\\]+)$/, `.extend.${layer.addin}$1`);
        reads.set(file, layer.file);
        requirable(file, file.slice(root.length + 1));
        return { ...layer, module: file };
      }));
    }
  }
  use(plan);

  /** A part of an animation that is packed in one file, as a file of its own in .build. */
  function unpacked(data) {
    const file = path.join(installed, ".build", "parts", require("node:crypto").createHash("sha256").update(data).digest("hex"));
    if (!real.existsSync(file)) {
      real.mkdirSync(path.dirname(file), { recursive: true });
      real.writeFileSync(file, data);
    }
    return file;
  }

  /** The file to read for `file`: an addin's, a combined one, or itself. A path inside an addin that it doesn't have is main's. */
  function redirect(file, seen = false) {
    const at = path.isAbsolute(file) ? path.normalize(file) : path.resolve(file);
    if (!at.startsWith(underRoot)) return file;
    const found = reads.get(at);
    if (found !== undefined) return found;
    if (!seen && at.startsWith(underInstalled) && !real.existsSync(at)) {
      const [, side, ...rest] = path.relative(installed, at).split(path.sep);
      if (side === "server" || side === "client") return redirect(path.join(root, side, ...rest), true);
    }
    return seen ? at : file;
  }
  const text = (file) => file instanceof URL && file.protocol === "file:" ? require("node:url").fileURLToPath(file) : typeof file === "string" ? file : null;

  // --- Reading, listing and writing files ---

  const readsWith = (method) => (file, ...rest) => {
    const at = text(file);
    return method(at === null ? file : redirect(at), ...rest);
  };
  const guard = (file) => {
    const at = text(file);
    const addin = at === null ? undefined : owned.get(path.resolve(at));
    if (addin) throw Object.assign(new Error(`${at} is changed by the addin "${addin}", so it can't be written while that is on. Change the addin's own file, or switch the addin off first.`), { code: "EADDIN" });
  };
  const writes = (method, at = 0) => (...args) => { guard(args[at]); return method(...args); };
  const folderOf = (file) => {
    const at = text(file);
    if (at === null) return undefined;
    const absoluteAt = path.resolve(at);
    return folders.get(absoluteAt);
  };
  class Added {
    constructor(name, parent, folder) { this.name = name; this.parentPath = this.path = parent; this.folder = folder; }
    isFile() { return !this.folder; }
    isDirectory() { return this.folder; }
    isSymbolicLink() { return false; }
    isBlockDevice() { return false; }
    isCharacterDevice() { return false; }
    isFIFO() { return false; }
    isSocket() { return false; }
  }
  /** Main's list of a folder with the addins' files in it. */
  function merged(file, entries, options) {
    const extra = folderOf(file);
    const typed = typeof options === "object" && options?.withFileTypes;
    if (typeof options === "object" && options?.recursive) return mergedDeep(file, typed);
    if (!extra) return entries;
    const nameOf = (entry) => typed ? entry.name : String(entry);
    const kept = entries.filter((entry) => !extra.hidden.has(nameOf(entry)));
    const names = new Set(kept.map(nameOf));
    const add = (name, folder) => { if (!names.has(name)) kept.push(typed ? new Added(name, String(file), folder) : name); };
    for (const name of extra.files.keys()) add(name, false);
    for (const name of extra.folders) add(name, true);
    return kept.sort((a, b) => nameOf(a) < nameOf(b) ? -1 : 1);
  }
  function mergedDeep(top, typed) {
    const found = [];
    const visit = (folder, prefix) => {
      for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        const relative = prefix ? path.join(prefix, entry.name) : entry.name;
        found.push(typed ? entry : relative);
        if (entry.isDirectory()) visit(path.join(folder, entry.name), relative);
      }
    };
    visit(String(top), "");
    return found;
  }
  const isAddedFolder = (file) => folderOf(file) !== undefined && !real.existsSync(file);
  const optionsOf = (args) => typeof args[0] === "function" ? undefined : args[0];

  fs.readdirSync = (file, ...rest) => rest[0]?.recursive && !path.resolve(String(file)).startsWith(underRoot) ? real.readdirSync(file, ...rest) : merged(file, isAddedFolder(file) ? [] : real.readdirSync(file, ...withoutRecursive(rest)), rest[0]);
  const withoutRecursive = (rest) => rest[0]?.recursive ? [{ ...rest[0], recursive: false }] : rest;
  fs.readdir = (file, ...rest) => {
    const done = rest.at(-1);
    try { const list = fs.readdirSync(file, optionsOf(rest)); process.nextTick(done, null, list); } catch (error) { process.nextTick(done, error); }
  };
  /** A folder that only addins have: any real folder describes it well enough. */
  const orFolder = (method) => (file, ...rest) => text(file) !== null && isAddedFolder(text(file)) ? method(installed, ...rest) : method(file, ...rest);
  for (const name of ["readFileSync", "readFile", "createReadStream"]) fs[name] = readsWith(real[name]);
  for (const name of ["existsSync", "statSync", "lstatSync", "accessSync", "stat", "lstat", "access"]) fs[name] = orFolder(readsWith(real[name]));
  // The real path of an addin's file is its place in main, so checks that a file stays inside a folder hold.
  const realpath = (method) => Object.assign((file, ...rest) => {
    const at = text(file);
    const moved = at !== null && (redirect(at) !== at || isAddedFolder(at));
    return moved ? path.resolve(at) : method(file, ...rest);
  }, { native: method.native });
  fs.realpathSync = realpath(real.realpathSync);
  const isWrite = (flags) => typeof flags === "number" ? (flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR)) !== 0 : /[wa+]/.test(flags ?? "r");
  const opens = (method) => (file, flags, ...rest) => typeof flags !== "function" && isWrite(flags) ? (guard(file), method(file, flags, ...rest)) : readsWith(method)(file, flags, ...rest);
  fs.openSync = opens(real.openSync);
  fs.open = opens(real.open);
  for (const name of ["writeFileSync", "appendFileSync", "writeFile", "appendFile", "createWriteStream", "unlinkSync", "unlink", "rmSync", "rm", "truncateSync"]) fs[name] = writes(real[name]);
  for (const name of ["renameSync", "rename", "copyFileSync", "copyFile"]) fs[name] = writes(real[name], 1);
  fs.copyFileSync = ((copy) => (from, ...rest) => copy(text(from) === null ? from : redirect(text(from)), ...rest))(fs.copyFileSync);

  const promises = { ...real.promises };
  for (const name of ["readFile"]) fs.promises[name] = async (...args) => readsWith(promises[name])(...args);
  for (const name of ["stat", "lstat", "access"]) fs.promises[name] = async (...args) => orFolder(readsWith(promises[name]))(...args);
  fs.promises.open = async (...args) => opens(promises.open)(...args);
  fs.promises.readdir = async (file, options) => fs.readdirSync(file, options);
  for (const name of ["writeFile", "appendFile", "unlink", "rm", "truncate"]) fs.promises[name] = async (...args) => writes(promises[name])(...args);
  for (const name of ["rename", "copyFile"]) fs.promises[name] = async (...args) => writes(promises[name], 1)(...args);

  // --- Loading code ---

  const resolveFilename = Module._resolveFilename;
  Module._resolveFilename = function resolve(request, parent, ...rest) {
    if (request === "tsps-addins") return API;
    if (typeof request !== "string" || !request.startsWith(".") && !path.isAbsolute(request)) return resolveFilename.call(this, request, parent, ...rest);
    const from = path.isAbsolute(request) ? path.normalize(request) : path.resolve(parent?.filename ? path.dirname(parent.filename) : process.cwd(), request);
    // A path inside an addin is its place in main.
    const inside = from.startsWith(underInstalled) && !path.relative(installed, from).startsWith(".");
    const place = inside ? path.join(root, ...path.relative(installed, from).split(path.sep).slice(1)) : from;
    const at = stems.get(place);
    if (at === undefined && !inside) return resolveFilename.call(this, request, parent, ...rest);
    if (at === place) return at;
    try {
      return resolveFilename.call(this, inside ? place : request, parent, ...rest);
    } catch (error) {
      if (at !== undefined) return at;
      // tests/ and docs/ of an addin aren't in main.
      if (inside && real.existsSync(from)) return resolveFilename.call(this, request, parent, ...rest);
      throw error;
    }
  };

  // An addin's TypeScript is compiled here; ts-node (yarn dev) would check it against files it can't see.
  const compile = Module.prototype._compile;
  Module.prototype._compile = function compileWithAddins(content, filename, ...rest) {
    const file = reads.get(filename);
    let source = content, shown = filename;
    const layers = extended.get(filename);
    if (file !== undefined && !originals.has(filename)) {
      if (/\.tsx?$/.test(file)) source = Code.compile(content, file);
      shown = file.startsWith(underInstalled) && !file.includes(`${path.sep}.build${path.sep}`) ? file : filename;
    }
    if (layers) {
      const target = targetOf(filename);
      const make = layers.map((layer) => ({ addin: layer.addin, keys: layer.keys, make: (main) => {
        const loaded = this.require(layer.module);
        return (loaded.default ?? loaded)(main);
      } }));
      this.__addins = (live) => create(target, make, live, require("./api.cjs"), onFailure);
      const keys = [...new Set(layers.flatMap((layer) => layer.keys))];
      source = Code.rewrite(source, filename.replace(/\.ts$/, ".js"), keys, { ref: "module.__addins", open: (live) => `module.__addins=module.__addins(${live});` });
    }
    try {
      return compile.call(this, source, shown, ...rest);
    } catch (error) {
      if (file !== undefined && owned.has(filename)) onFailure(owned.get(filename), error);
      throw error;
    }
  };
  const loadTypeScript = Module._extensions[".ts"];
  const loadOwn = (module, filename) => module._compile(fs.readFileSync(filename, "utf8"), filename);
  // Not enumerable where main runs compiled: a require without extension tries every extension that is listed, and would find main's
  // TypeScript instead of its compiled file.
  Object.defineProperty(Module._extensions, ".ts", {
    configurable: true, writable: true, enumerable: loadTypeScript !== undefined,
    value: (module, filename) => {
      const file = reads.get(filename);
      if (loadTypeScript && (file === undefined || originals.has(filename))) return loadTypeScript(module, filename);
      // ts-node puts its own _compile on a module; without its loader this one is used.
      return loadOwn(module, filename);
    },
  });

  return {
    /** Bot scripts and plans can change while the server runs: the rest of the new plan waits for a restart. */
    refresh(next) {
      const reloaded = (target) => isReloaded(target);
      const pick = (current, fresh) => new Map([...[...current].filter(([target]) => !reloaded(target)), ...[...fresh].filter(([target]) => reloaded(target))]);
      Object.assign(plan, { reads: pick(plan.reads, next.reads), owners: pick(plan.owners, next.owners), extended: pick(plan.extended, next.extended) });
      use(plan);
    },
    redirect,
  };
}

module.exports = { install };
