"use strict";

// Starts the addins of this server: server/src/main/typescript/elvarg/AddinStart.ts calls `start` before it loads anything else. Without
// an addin in addins/installed nothing is changed and nothing more is loaded.

const crypto = require("node:crypto");
const fs = require("./disk.cjs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "../..");
const INSTALLED = path.join(ROOT, "addins", "installed");

const hasAddins = (installed) => {
  try { return fs.readdirSync(installed, { withFileTypes: true }).some((entry) => entry.isDirectory() && !entry.name.startsWith(".")); }
  catch { return false; }
};
/** The folder of an asset, by name: the asset store only accepts hashes. */
const storeOf = (asset) => {
  const hash = crypto.createHash("sha256").update(asset.name).digest("hex");
  return `${asset.kind}/${hash}${asset.kind === "model" ? ".dat" : asset.kind === "sprite" ? ".png" : ""}`;
};

/** `options`: { root, installed, compiled, only, log }, for tests and commands. Returns the running engine, or null without addins. */
function start(options = {}) {
  if (globalThis.__tspsAddins) return globalThis.__tspsAddins;
  const root = options.root ?? ROOT;
  const installed = options.installed ?? path.join(root, "addins", "installed");
  if (!hasAddins(installed)) return null;
  const log = options.log ?? console;
  const { makePlan, mergeLayers } = require("./plan.cjs");
  const plan = () => {
    const made = makePlan(root, { installed, only: options.only });
    made.assets.forEach((asset) => { asset.file = storeOf(asset); });
    return made;
  };
  const current = plan();
  const failures = [];
  let starting = true;
  const { install } = require("./server.cjs");
  const onFailure = (name, error) => {
    const message = String(error?.message ?? error);
    if (failures.some((failure) => failure.addin === name && failure.message === message)) return;
    failures.push({ addin: name, message });
    // A bot script that fails in a reload is the reload's to report; the old version keeps running.
    if (!starting) return;
    log.error(`[addins] ${name}: ${error?.stack ?? error}`);
    log.error(`[addins] ${name} failed while it started. Main's version runs for that part; the whole addin is off from the next start, until its files change.`);
    remember(installed, current, name, message);
  };
  const hooks = install(current, { compiled: options.compiled ?? true, onFailure });
  for (const { level, addin, message } of current.problems) log[level === "warning" ? "warn" : "error"](`[addins] ${level === "error" ? "OFF " : level === "clash" ? "CLASH " : ""}${addin}: ${message}`);
  const active = current.addins.filter((addin) => addin.active);
  log.info(`[addins] ${active.length} on${active.length ? `: ${active.map((addin) => `${addin.name} ${addin.version}`).join(", ")}` : ""}`);
  return globalThis.__tspsAddins = {
    ids: current.ids, addins: current.addins, problems: current.problems, failures, rows: current.rows, mergeLayers, stats: current.stats,
    /** The addins' models, animations, graphics and sprites as rows of the asset store (Assets.CacheEditor.cjs). */
    assets: current.assets.map(({ kind, id, name, file, links }) => ({ kind, id, name: name.replace(/:[a-z]+\//, "_").replace(/[^a-z0-9_]/g, "_"), file, addin: true, ...links })),
    clientHash: clientHash(current),
    /** The plugin files that addins bring, as [addin, path in main]. */
    plugins: [...current.owners].filter(([target, owner]) => target.endsWith(".plugin.js") && owner.level !== "off").map(([target, owner]) => [owner.addin, target]),
    /** Leaves the changes of these addins out of the items, NPCs and objects of main. */
    dropChanges(names) {
      this.rows.layers = this.rows.layers.filter((layer) => !names.has(layer.addin));
      this.rows.changed = mergeLayers(this.rows.layers);
    },
    /** An addin's part didn't start: reported, and the addin is off from the next start. */
    fail: onFailure,
    /** The server is up: a failure from now on doesn't switch an addin off at the next start. */
    started() { starting = false; },
    refresh() {
      const next = plan();
      hooks.refresh(next);
      this.problems = next.problems;
      return next.problems;
    },
  };
}

/** What a client was built with: every addin that has client files, and the numbers of the names. */
function clientHash(plan) {
  const parts = plan.addins.filter((addin) => addin.active && addin.client !== "none").map((addin) => `${addin.name}:${addin.hash}`);
  return parts.length ? crypto.createHash("sha256").update(JSON.stringify([parts, [...plan.names.keys()].map((name) => [name, plan.ids.get(name)])])).digest("hex").slice(0, 16) : "";
}

function remember(installed, plan, name, reason) {
  const file = path.join(installed, "state.json");
  let state = {};
  try { state = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* No earlier failure. */ }
  const hash = plan.addins.find((addin) => addin.name === name)?.hash;
  if (!hash) return;
  state[name] = { hash, reason };
  fs.writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`);
}

module.exports = { start, clientHash, storeOf, ROOT, INSTALLED };
