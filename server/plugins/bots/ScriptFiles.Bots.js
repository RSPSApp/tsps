"use strict";

// The bot script files: every `*.script.js` directly in bot-scripts/ exports `{ script }`, a plain
// script object. They are loaded when the SDK collects its scripts, and loaded again without a server restart by `reload`
// (Control.Bots.js "scripts-reload": ::bot reload, ::bots, the agent MCP's reload_scripts).
//
// A reload loads the whole folder afresh, helper files and their JSON tables too, so a script never runs on an old copy of a
// shared helper. A script counts as changed when any file it loads from the folder has changed; the others keep running
// as they are. It is all or nothing: one file that does not load leaves every script as it was.

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

/** The loader of one folder of script files (tests give their own folder). */
function createScriptFiles(folder) {
  const ROOT = fs.realpathSync(folder);
  const inFolder = (file) => file.startsWith(ROOT + path.sep);

  /** Script id -> { script, print }: what is loaded now, null before the first load. */
  let loaded = null;

  const scriptFiles = () => fs.readdirSync(ROOT).filter((name) => name.endsWith(".script.js")).sort().map((name) => path.join(ROOT, name));

  /** A fingerprint of the file and everything in the folder it requires. */
  function fingerprint(file) {
    const files = new Set();
    const walk = (entry) => {
      if (!entry || files.has(entry.filename) || !inFolder(entry.filename)) return;
      files.add(entry.filename);
      entry.children.forEach(walk);
    };
    walk(require.cache[file]);
    const hash = crypto.createHash("sha1");
    for (const name of [...files].sort()) hash.update(name).update("\0").update(fs.readFileSync(name)).update("\0");
    return hash.digest("hex");
  }

  /** One file's script with the file's fingerprint; an error names the file. */
  function loadFile(file) {
    const name = path.basename(file);
    let exported;
    try {
      exported = require(file);
    } catch (error) {
      // A syntax error's message has no place in it; the first line of its stack does.
      const at = error instanceof SyntaxError ? `${String(error.stack).split("\n")[0].replace(ROOT + path.sep, "")}: ` : "";
      throw new Error(`${at.startsWith(`${name}:`) ? "" : `${name}: `}${at}${error?.message ?? error}`);
    }
    if (!exported?.script?.id) throw new Error(`${name}: export { script }, a script object with an id`);
    return { script: exported.script, print: fingerprint(file) };
  }

  /** Every file's script by id; `onError(error)` skips a file that fails, without it the error is thrown. */
  function loadAll(onError = null) {
    const found = new Map();
    for (const file of scriptFiles()) {
      try {
        const entry = loadFile(file);
        if (found.has(entry.script.id)) throw new Error(`${path.basename(file)}: script id '${entry.script.id}' is used twice`);
        found.set(entry.script.id, entry);
      } catch (error) {
        if (!onError) throw error;
        onError(error);
      }
    }
    return found;
  }

  /** `sdk:collect-scripts`: registers every script file. A file that does not load is logged and skipped. */
  function register(event) {
    loaded = loadAll((error) => console.warn(`[Bots] bot script skipped: ${error.message}`));
    for (const { script } of loaded.values()) event.register(script);
  }

  /** The folder's modules out of Node's cache (and off this module's children, which would keep every old version). */
  function unload() {
    const old = new Map();
    for (const file of Object.keys(require.cache).filter(inFolder)) {
      old.set(file, require.cache[file]);
      delete require.cache[file];
    }
    module.children = module.children.filter((child) => !inFolder(child.filename));
    return old;
  }

  /**
   * Loads the folder afresh and hands the difference to `apply({ changed, added, removed, scripts })` (ids, and the new and changed script
   * objects). The new version stands when `apply` returns; when a file fails to load or `apply` throws, the old one is back.
   */
  function reload(apply) {
    const before = loaded ?? new Map();
    const old = unload();
    try {
      const next = loadAll();
      const ids = [...next.keys()];
      const added = ids.filter((id) => !before.has(id));
      const changed = ids.filter((id) => before.has(id) && before.get(id).print !== next.get(id).print);
      const removed = [...before.keys()].filter((id) => !next.has(id));
      const result = apply({ changed, added, removed, scripts: [...added, ...changed].map((id) => next.get(id).script) });
      loaded = next;
      return result;
    } catch (error) {
      unload();
      for (const [file, entry] of old) require.cache[file] = entry;
      throw error;
    }
  }

  return { register, reload, loadAll };
}

module.exports = { ...createScriptFiles(path.join(__dirname, "bot-scripts")), createScriptFiles };
