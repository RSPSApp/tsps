"use strict";

// Working out what the installed addins do together, before anything of main is loaded: which addins can run, who changes which part,
// where two of them clash, and which file each path of main gets. Reads files, writes only ids.json and .build in addins/installed.
//
// A part is written "<path in main>#<name>": a function, a row, a field. Two addins that change the same part clash.

const crypto = require("node:crypto");
const fs = require("./disk.cjs");
const path = require("node:path");
const { discover, fits } = require("./addins.cjs");
const Ids = require("./ids.cjs");
const Data = require("./data.cjs");
const { readLayers } = require("../../server/plugins/world/MapEditFiles.js");
const Code = require("./code.cjs");

const hashOf = (value) => crypto.createHash("sha256").update(typeof value === "string" ? value.replace(/\r\n/g, "\n") : Buffer.isBuffer(value) ? value : JSON.stringify(value) ?? "").digest("hex").slice(0, 16);
const extensionOf = (target) => path.posix.extname(target);

function readConfig(file) {
  if (!fs.existsSync(file)) return { off: [], choices: {} };
  const config = JSON.parse(fs.readFileSync(file, "utf8"));
  return { off: [], choices: {}, ...config };
}

/** What a turned-off file reads as. */
function emptyOf(target, base) {
  if (Code.isCode(target)) return /^client\/.*\.[jt]sx?$/.test(target) ? "export {};\n" : "module.exports = {};\n";
  if (extensionOf(target) === ".json") return Array.isArray(JSON.parse(base)) ? "[]\n" : "{}\n";
  return [".txt", ".css"].includes(extensionOf(target)) ? "" : null;
}

/**
 * The plan: {
 *   addins    every installed addin with `active`, `reason` and `restart`,
 *   owners    Map target -> { addin, level: "add" | "replace" | "off", file },
 *   reads     Map target -> the file that is read for it (an addin's own file, or a combined one in .build),
 *   extended  Map target -> [{ addin, file, keys }], for code,
 *   styles    Map target -> [file], css after main's,
 *   rows, assets, maps, ids, problems: [{ level: "error" | "clash" | "warning", addin, message }]
 * }
 */
function makePlan(root, { installed = path.join(root, "addins", "installed"), only } = {}) {
  const config = readConfig(path.join(installed, "config.json"));
  const state = readConfig(path.join(installed, "state.json"));
  const all = discover(installed).filter((addin) => !only || only.includes(addin.name));
  const problems = [];
  const report = (level, addin, message) => { if (!problems.some((one) => one.level === level && one.addin === addin && one.message === message)) problems.push({ level, addin, message }); };
  const reasons = new Map();
  const switchOff = (addin, message, level = "error") => {
    if (reasons.has(addin.name)) return;
    reasons.set(addin.name, message);
    report(level, addin.name, message);
  };

  for (const addin of all) {
    if (addin.error) switchOff(addin, addin.error);
    else if (config.off.includes(addin.name)) reasons.set(addin.name, "switched off in config.json");
    else if (state[addin.name]?.hash === addin.hash) switchOff(addin, `it failed at the last start (${state[addin.name].reason}). It is tried again when its files change`);
  }

  // An addin that can't run takes the addins that need it along, and frees the parts it had, so work it out again until it is stable.
  const context = { root, installed, config, report };
  let result;
  for (;;) {
    const before = reasons.size;
    const wanted = all.filter((addin) => !reasons.has(addin.name));
    for (const addin of wanted) checkNeeds(addin, all, reasons, switchOff);
    // One that is off now can be needed by one that was checked before it.
    if (reasons.size !== before) continue;
    const active = inOrder(wanted, switchOff);
    if (reasons.size !== before) continue;
    const draft = [];
    result = combine(active, { ...context, report: (...entry) => draft.push(entry) }, switchOff);
    if (reasons.size === before) {
      draft.forEach((entry) => report(...entry));
      result.active = active;
      break;
    }
  }
  return {
    ...result, problems, installed, root, config,
    addins: all.map((addin) => ({
      name: addin.name, version: addin.manifest?.version ?? null, description: addin.manifest?.description ?? "", client: addin.manifest?.client ?? "none",
      active: !reasons.has(addin.name), reason: reasons.get(addin.name) ?? null, hash: addin.hash, restart: restartOf(addin), folder: addin.folder,
    })),
  };
}

/** What a change in this addin needs: "reload" (bot scripts and plans), "server" and "client". */
function restartOf(addin) {
  const needs = new Set();
  const targets = [...addin.files.map((entry) => entry.target), ...addin.manifest?.turnOff ?? []];
  for (const target of targets) needs.add(target.startsWith("client/") ? "client" : isReloaded(target) ? "reload" : "server");
  if (addin.cache?.rows.length || addin.cache?.assets.length || addin.cache?.maps.length) needs.add("server");
  return ["reload", "server", "client"].filter((need) => needs.has(need));
}

const isReloaded = (target) => /^server\/plugins\/bots\/(?:bot-scripts|plans)\//.test(target);

function checkNeeds(addin, all, reasons, switchOff) {
  for (const [name, range] of Object.entries(addin.manifest.needs)) {
    const other = all.find((one) => one.name === name);
    if (!other) switchOff(addin, `it needs the addin "${name}", which isn't installed`);
    else if (reasons.has(name)) switchOff(addin, `it needs the addin "${name}", which is off`);
    else {
      try { if (!fits(other.manifest.version, range)) switchOff(addin, `it needs "${name}" ${range}, but ${other.manifest.version} is installed`); }
      catch (error) { switchOff(addin, `addin.json: ${error.message}`); }
    }
  }
}

/** An addin comes after the ones it needs, otherwise in order of name. */
function inOrder(active, switchOff) {
  const done = [], busy = new Set();
  const visit = (addin) => {
    if (done.includes(addin)) return;
    if (busy.has(addin)) return switchOff(addin, "it and an addin that it needs, need each other");
    busy.add(addin);
    for (const name of Object.keys(addin.manifest.needs)) visit(active.find((one) => one.name === name));
    busy.delete(addin);
    done.push(addin);
  };
  active.forEach(visit);
  return done;
}

function combine(active, { root, installed, config, report }, switchOff) {
  const build = path.join(installed, ".build");
  const main = (target) => path.join(root, ...target.split("/"));
  const isFile = (file) => { try { return fs.statSync(file).isFile(); } catch { return false; } };
  const broken = new Set();
  const attempt = (addin, where, run) => {
    try { return run(); }
    catch (error) { broken.add(addin.name); switchOff(addin, where ? `${where}: ${error.message}` : error.message); }
  };

  /** Claims of one part: who wins. Returns the addins that may change it. */
  const parts = new Map();
  const claim = (part, addin) => { if (!parts.has(part)) parts.set(part, []); if (!parts.get(part).includes(addin)) parts.get(part).push(addin); };
  /** A change of a whole row also touches its fields, so it is settled together with changes of those: the shortest claimed name. */
  const wholeOf = (part) => {
    const [file, name] = [part.slice(0, part.indexOf("#") + 1), part.slice(part.indexOf("#") + 1)];
    if (!file) return part;
    for (let end = name.indexOf("."); end !== -1; end = name.indexOf(".", end + 1)) if (parts.has(file + name.slice(0, end))) return file + name.slice(0, end);
    return part;
  };
  const settled = new Map();
  const winners = (asked) => {
    const part = wholeOf(asked);
    if (settled.has(part)) return settled.get(part);
    const claimed = part.includes("#") ? [...new Set([...parts].flatMap(([name, addins]) => name === part || name.startsWith(`${part}.`) ? addins : []))] : parts.get(part) ?? [];
    let won = claimed;
    if (claimed.length > 1 && !claimed.every((addin) => addin.manifest.stacks.includes(part))) {
      const chosen = claimed.find((addin) => addin.name === config.choices[part]);
      won = chosen ? [chosen] : [];
      const names = claimed.map((addin) => addin.name).join(" and ");
      if (!chosen) report("clash", names, `both change ${part}. Main's version is used. Choose one in addins/installed/config.json: { "choices": { ${JSON.stringify(part)}: ${JSON.stringify(claimed[0].name)} } }`);
    }
    settled.set(part, won);
    return won;
  };
  const allowed = (part, addin) => winners(part).includes(addin);

  // 1. Whole files: added, replaced and turned off.
  for (const addin of active) {
    for (const entry of addin.files) attempt(addin, entry.relative, () => {
      const exists = isFile(main(entry.target));
      if (entry.level === "add" && exists) throw new Error("main already has this file. Name it .extend or .replace");
      if (entry.level === "replace" && !exists) throw new Error("main doesn't have this file (any more), so there is nothing to replace");
      if (entry.level !== "extend") claim(entry.target, addin);
    });
    for (const target of addin.manifest.turnOff) attempt(addin, `turnOff ${target}`, () => {
      if (!isFile(main(target))) throw new Error("main doesn't have this file (any more)");
      claim(target, addin);
    });
    for (const map of addin.cache.maps) attempt(addin, `cache/maps/${map.region}`, () => {
      const target = `server/data/regions/${map.region}.pack`;
      const exists = isFile(main(target));
      if (map.level === "add" && exists) throw new Error("main already has this map. Name it .replace.pack");
      if (map.level === "replace" && !exists) throw new Error("main doesn't have a map of its own there. Leave out .replace");
      claim(target, addin);
    });
  }

  // 2. Numbers for names. Rows that an addin adds to main's data can have a name as ID too.
  const names = new Map();
  const operations = new Map();
  for (const addin of active) attempt(addin, null, () => {
    const name = (id, kind) => {
      if (names.has(id) && names.get(id) !== kind) throw new Error(`"${id}" is both a ${names.get(id)} and a ${kind}`);
      names.set(id, kind);
    };
    for (const row of addin.cache.rows) if (row.op === "add") {
      if (names.has(row.id)) throw new Error(`${row.where}: "${row.id}" is used twice`);
      name(row.id, row.kind);
    }
    for (const asset of addin.cache.assets) name(asset.name, asset.kind);
    for (const [id, kind] of Object.entries(addin.manifest.ids)) name(id, kind);
    for (const entry of addin.files) if (entry.level === "extend" && extensionOf(entry.target) === ".json") {
      const operation = JSON.parse(fs.readFileSync(entry.file, "utf8"));
      operations.set(entry, operation);
      for (const row of Array.isArray(operation?.add) ? operation.add : []) {
        const id = row?.[operation.key ?? "id"];
        if (typeof id === "string" && Ids.NAME.exec(id)?.[1] === addin.name && !names.has(id)) name(id, "row");
      }
    }
  });
  const ids = Ids.assign(path.join(installed, "ids.json"), names);
  const idOf = (name) => names.has(name) ? ids.get(name) : undefined;
  const resolve = (value) => Data.resolveNames(value, idOf);

  const owners = new Map(), reads = new Map(), extended = new Map(), styles = new Map();
  const written = (target, content) => {
    const file = path.join(build, ...target.split("/"));
    Ids.writeFile(file, content);
    return file;
  };
  for (const addin of active) {
    for (const { target, level, file, relative } of addin.files) {
      if (level === "extend" || !allowed(target, addin)) continue;
      attempt(addin, relative, () => {
        owners.set(target, { addin: addin.name, level, file });
        reads.set(target, file);
        if (extensionOf(target) === ".json") {
          const source = fs.readFileSync(file, "utf8");
          const value = JSON.parse(source);
          const resolved = resolve(value);
          if (JSON.stringify(resolved) !== JSON.stringify(value)) reads.set(target, written(target, `${JSON.stringify(resolved, null, 2)}\n`));
        } else if (Code.isCode(target)) {
          const error = Code.syntaxError(fs.readFileSync(file, "utf8"), file);
          if (error) throw new Error(error);
        }
      });
    }
    for (const target of addin.manifest.turnOff) if (allowed(target, addin)) {
      const empty = emptyOf(target, extensionOf(target) === ".json" ? fs.readFileSync(main(target), "utf8") : "");
      owners.set(target, { addin: addin.name, level: "off", file: null });
      reads.set(target, empty === null ? path.join(build, ".off", target) : written(target, empty));
    }
    for (const { region, level, file } of addin.cache.maps) {
      const target = `server/data/regions/${region}.pack`;
      if (allowed(target, addin)) { owners.set(target, { addin: addin.name, level, file }); reads.set(target, file); }
    }
  }

  // 3. Extended files: first what each addin touches, then who may.
  const extensions = new Map();
  const fingerprints = new Map();
  const mark = (addin, part, value) => { if (!fingerprints.has(addin.name)) fingerprints.set(addin.name, {}); fingerprints.get(addin.name)[part] = hashOf(value); };
  const bases = new Map();
  const baseOf = (target) => {
    if (!bases.has(target)) {
      const source = fs.readFileSync(reads.get(target) ?? main(target), "utf8");
      const type = extensionOf(target);
      bases.set(target, { source, parts: Code.isCode(target) ? Code.parts(Code.parse(source, target)) : null, data: type === ".json" ? JSON.parse(source) : null });
    }
    return bases.get(target);
  };
  for (const addin of active) for (const entry of addin.files) {
    const { target, level, file, relative } = entry;
    if (level === "replace") attempt(addin, relative, () => { if (isFile(main(target))) mark(addin, target, fs.readFileSync(main(target))); });
    if (level !== "extend") continue;
    attempt(addin, relative, () => {
      const owner = owners.get(target);
      if (!owner && !isFile(main(target))) throw new Error("main doesn't have this file (any more)");
      if (owner?.level === "off") {
        report("clash", `${addin.name} and ${owner.addin}`, `${owner.addin} turns ${target} off, so the changes of ${addin.name} aren't used`);
        return;
      }
      if (owner?.level === "add" && owner.addin !== addin.name && !Object.hasOwn(addin.manifest.needs, owner.addin)) {
        throw new Error(`this file is from the addin "${owner.addin}"; list it in "needs"`);
      }
      const base = baseOf(target);
      const type = extensionOf(target);
      const change = { addin, file, target, keys: null, operation: null };
      if (base.parts) {
        const source = fs.readFileSync(file, "utf8");
        const error = Code.syntaxError(source, file);
        if (error) throw new Error(error);
        change.keys = Code.extension(source, file);
        for (const key of change.keys) {
          const refusal = Code.refusal(base.parts, key);
          if (refusal) throw new Error(`${refusal} (any more)`);
          if (target.startsWith("client/") && key.startsWith("exports.")) throw new Error(`"${key}" only exists on the server; use the name itself`);
          claim(`${target}#${key}`, addin);
          mark(addin, `${target}#${key}`, Code.textOf(base.parts.get(key)));
        }
      } else if (type === ".json") {
        change.operation = resolve(operations.get(entry));
        for (const [part, value] of Data.claims(base.data, change.operation)) {
          claim(`${target}#${part}`, addin);
          if (value !== undefined) mark(addin, `${target}#${part}`, value);
        }
      } else if (type === ".txt") {
        change.operation = Data.lines(fs.readFileSync(file, "utf8"));
        for (const [line] of Data.lineClaims(base.source, change.operation)) claim(`${target}#${line}`, addin);
      } else if (type === ".css") {
        styles.set(target, [...styles.get(target) ?? [], file]);
        return;
      } else throw new Error(`a ${type || "file without extension"} is one whole; it can only be replaced`);
      extensions.set(target, [...extensions.get(target) ?? [], change]);
    });
  }

  // 4. Cache rows.
  const { rows, stats } = cacheRows(active, { resolve, ids, claim, allowed, attempt });

  for (const addin of active) for (const part of addin.manifest.stacks) {
    if (!broken.has(addin.name) && !parts.get(part)?.includes(addin)) report("warning", addin.name, `"stacks" names ${part}, which it doesn't change`);
  }
  // The loop in makePlan starts again without the broken ones, so nothing is written for them.
  if (!broken.size) for (const [target, changes] of extensions) {
    const base = baseOf(target);
    if (base.parts) {
      const layers = changes.map(({ addin, file, keys }) => ({ addin: addin.name, file, keys: keys.filter((key) => allowed(`${target}#${key}`, addin)) })).filter((layer) => layer.keys.length);
      if (layers.length) extended.set(target, layers);
      continue;
    }
    const list = changes.map(({ addin, operation }) => ({ operation, skip: (part) => !allowed(`${target}#${part}`, addin) }));
    const isJson = extensionOf(target) === ".json";
    try {
      reads.set(target, written(target, isJson ? `${JSON.stringify(Data.combine(base.data, list), null, 2)}\n` : Data.combineLines(base.source, list)));
    } catch (error) {
      changes.forEach(({ addin }) => switchOff(addin, `${target}: ${error.message}`));
      continue;
    }
    if (!owners.has(target)) owners.set(target, { addin: changes.map(({ addin }) => addin.name).join(", "), level: "extend", file: null });
  }

  for (const addin of active) {
    for (const [part, hash] of Object.entries(fingerprints.get(addin.name) ?? {})) {
      const locked = addin.lock?.parts?.[part];
      if (locked && locked !== hash) report("warning", addin.name, `main changed ${part} since the addin was tested. It still runs; check it and run "yarn addin lock ${addin.name}"`);
    }
  }
  // What the owner saved in the map editor is on top of main's file, and so on top of an addin's.
  const edited = readLayers(path.join(root, "server/data")).effective;
  for (const [target, owner] of owners) {
    if (edited.has(target.replace("server/data/", ""))) report("warning", owner.addin, `${target} was also changed in the map editor (server/data/map-edits); that version is used, not the addin's`);
  }
  const assets = active.flatMap((addin) => addin.cache.assets.map((asset) => ({ ...asset, links: resolve(asset.links ?? {}), addin: addin.name, id: ids.get(asset.name) })));
  return { owners, reads, extended, styles, rows, stats, assets, ids, names, fingerprints };
}

const EMPTY_ACTIONS = [null, null, null, null, null];
/** A row that is turned off: nothing to see, click or bump into. */
const HIDDEN = {
  loc: { name: "null", models: [], types: null, actions: EMPTY_ACTIONS, clipType: 0, blocksProjectile: false, isInteractive: 0, supportItems: 0, seqId: -1, mapSceneId: -1, mapFunctionId: -1, ambientSoundId: -1, transforms: null },
  npc: { name: "null", modelIds: [], actions: EMPTY_ACTIONS, isInteractable: false, drawMapDot: false, transforms: null },
  item: { name: "null", inventoryActions: EMPTY_ACTIONS, groundActions: EMPTY_ACTIONS },
};
const ROW_FILES = { item: "cache/items.json", npc: "cache/npcs.json", loc: "cache/objects.json" };

function cacheRows(active, { resolve, ids, claim, allowed, attempt }) {
  const added = new Map(), layers = [], stats = [];
  const adds = active.flatMap((addin) => addin.cache.rows.filter((row) => row.op === "add").map((row) => ({ addin, row })));
  /** A copy of an addin's row is a copy of that row's cache row, with the fields of both. */
  const baseOf = (row, seen = []) => {
    if (typeof row.copyFrom !== "string") return { baseId: row.copyFrom ?? null, fields: resolve(row.fields), statsFrom: row.copyFrom ?? null, stats: resolve(row.stats ?? {}) };
    const other = adds.find((entry) => entry.row.id === row.copyFrom && entry.row.kind === row.kind)?.row;
    if (!other || seen.includes(other)) throw new Error(`${row.where}: "copyFrom" ${JSON.stringify(row.copyFrom)} isn't a row of an addin`);
    const below = baseOf(other, [...seen, other]);
    return { ...below, fields: { ...below.fields, ...resolve(row.fields) }, stats: { ...below.stats, ...resolve(row.stats ?? {}) } };
  };
  for (const { addin, row } of adds) attempt(addin, null, () => {
    const { baseId, fields, statsFrom, stats: own } = baseOf(row, [row]);
    if (!added.has(addin.name)) added.set(addin.name, []);
    added.get(addin.name).push({ kind: row.kind, id: ids.get(row.id), baseId, fields });
    if (row.kind === "item") stats.push({ addin: addin.name, added: true, id: ids.get(row.id), baseId: statsFrom ?? -1, stats: own });
  });
  const changes = active.flatMap((addin) => addin.cache.rows.filter((row) => row.op !== "add").map((row) => ({ addin, row, at: `${ROW_FILES[row.kind]}#${row.id}` })));
  // Turning off or copying over changes the whole row.
  const whole = (row) => row.op === "turnOff" || row.copyFrom !== undefined;
  for (const { row, addin, at } of changes) {
    if (whole(row)) claim(at, addin);
    for (const field of Object.keys(row.fields)) claim(`${at}.${field}`, addin);
    for (const field of Object.keys(row.stats ?? {})) claim(`${at}.stats.${field}`, addin);
  }
  for (const { row, addin, at } of changes) {
    if (whole(row) && !allowed(at, addin)) continue;
    const layer = { addin: addin.name, kind: row.kind, id: row.id, fields: {} };
    layers.push(layer);
    if (row.op === "turnOff") { Object.assign(layer, { off: true, fields: HIDDEN[row.kind] }); continue; }
    if (row.copyFrom !== undefined) {
      const base = attempt(addin, null, () => baseOf(row));
      if (!base) continue;
      Object.assign(layer, { baseId: base.baseId, fields: base.fields });
      if (row.kind === "item") stats.push({ addin: addin.name, id: row.id, baseId: base.statsFrom ?? -1, stats: base.stats });
      continue;
    }
    for (const [field, value] of Object.entries(resolve(row.fields))) if (allowed(`${at}.${field}`, addin)) layer.fields[field] = value;
    const own = Object.entries(resolve(row.stats ?? {})).filter(([field]) => allowed(`${at}.stats.${field}`, addin));
    if (own.length) stats.push({ addin: addin.name, id: row.id, baseId: row.id, stats: Object.fromEntries(own) });
  }
  return { rows: { added, layers, changed: mergeLayers(layers) }, stats };
}

/** The changes of existing rows, one per row: `layers` are the addins' own parts of it, so one addin's can be left out. */
function mergeLayers(layers) {
  const changed = new Map();
  for (const { kind, id, baseId, fields, off } of layers) {
    const key = `${kind}:${id}`;
    if (!changed.has(key)) changed.set(key, { kind, id, baseId: id, fields: {}, override: true });
    const row = changed.get(key);
    if (baseId !== undefined) row.baseId = baseId;
    if (off) Object.assign(row, { off, fields: { ...fields } });
    else Object.assign(row.fields, fields);
  }
  return [...changed.values()];
}

/** What the running engine does when main refuses rows of an addin: neither the rows nor the stats of their items are used. */
const refusal = {
  /** Leaves the changes of these addins out of the items, NPCs and objects of main. */
  dropChanges(names) {
    this.rows.layers = this.rows.layers.filter((layer) => !names.has(layer.addin));
    this.rows.changed = mergeLayers(this.rows.layers);
    this.stats = this.stats.filter((row) => row.added || !names.has(row.addin));
  },
  /** Leaves the new items of this addin without stats: an item that main refused doesn't exist. */
  dropAdded(name) {
    this.stats = this.stats.filter((row) => !row.added || row.addin !== name);
  },
};

module.exports = { makePlan, isReloaded, hashOf, mergeLayers, refusal };
