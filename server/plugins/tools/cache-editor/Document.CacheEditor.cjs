"use strict";

// The cache editor's canonical document: definitions that are laid over the cache, never written into
// it. One row is `{ kind, id, baseId, fields }` — optionally based on a cache definition, with the
// fields this project overrides — which is the shape `custom-items.json` already proved, made general.
//
// Nothing here is applied to the running world yet: saving writes the document and says a restart is
// needed, exactly as the item overlay does. The point of the file is that every write is validated
// against the real cache, so a dangling link or a colliding id never reaches a loader.

const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const { deflateSync } = require("node:zlib");
const Fields = require("./Fields.CacheEditor");
const Inspect = require("./Inspect.CacheEditor");

const DOCUMENT = "custom-definitions.json";
const SOURCE = "cache-editor";
// Overlay ids start above the cache's own count per kind, so a cache revision that grows never
// collides with something this project authored.
const OVERLAY_ID_START = 50000;
// ContentData v1: 3-byte packet header + 5-byte compression header.
const TRANSPORT_BUDGET = 65535 - 8;

const revision = (document) => createHash("sha256").update(JSON.stringify(document)).digest("hex").slice(0, 16);

function documentPath(root) {
  return path.join(root, "data", "definitions", DOCUMENT);
}

function empty() {
  return { version: 1, rows: [], assets: [] };
}

/** Writes the whole document atomically; the one path every writer uses. */
function write(root, document) {
  const file = documentPath(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, `${JSON.stringify(document, null, 2)}
`, { flag: "wx" });
    fs.renameSync(temp, file);
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
  return document;
}

function read(root) {
  const file = documentPath(root);
  if (!fs.existsSync(file)) return empty();
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.rows)) {
    throw new Error(`${DOCUMENT} is not { version, rows }`);
  }
  return { ...parsed, assets: Array.isArray(parsed.assets) ? parsed.assets : [] };
}

/** The cache definition a row's base pairs come from, per kind. */
const BASE_GETTERS = { npc: "getNpc", item: "getItem", loc: "getObject" };

function cacheCount(core, kind) {
  const counts = core.CacheDefinitions.getBaseCounts?.() ?? core.CacheDefinitions.getCounts();
  switch (kind) {
    case "loc": return counts.objects;
    case "npc": return counts.npcs;
    case "item": return counts.items;
    default: throw new Error(`A ${kind} overlay is not supported: only loc, npc and item ids are ranged by the cache today`);
  }
}

function sourceConflict(core, row) {
  const owner = core.CacheDefinitions.getCustomDefinitionOwner(row?.kind, row?.id);
  if (owner !== undefined && owner !== SOURCE) return `${row.kind} ${row.id}: id already belongs to ${owner}`;
}

/** Everything wrong with one row, as sentences, so a save can refuse with a reason. */
function auditRow(core, row, seen, known = new Set()) {
  const problems = [];
  const kind = row?.kind;
  if (!kind) return ["every row needs a kind"];
  let total;
  try {
    total = cacheCount(core, kind);
  } catch (error) {
    return [error.message];
  }
  const entry = Fields.KINDS[kind];
  if (!Number.isInteger(row.id) || row.id < Math.max(OVERLAY_ID_START, total) || row.id >= 65535) {
    problems.push(`${kind} ${row.id}: overlay ids start at ${Math.max(OVERLAY_ID_START, total)} (cache has ${total})`);
  }
  if (kind === "item" && core.CacheDefinitions.getCustomItems?.().some(item => item.id === row.id)) problems.push(`item ${row.id}: id already belongs to custom-items`);
  const conflict = sourceConflict(core, row);
  if (conflict) problems.push(conflict);
  if (seen.has(`${kind}:${row.id}`)) problems.push(`${kind} ${row.id}: duplicate overlay id`);
  seen.add(`${kind}:${row.id}`);
  if (row.baseId !== null) {
    if (!Number.isInteger(row.baseId) || row.baseId < 0 || row.baseId >= total) {
      problems.push(`${kind} ${row.id}: baseId must be null or a cache id below ${total}`);
    } else if (Inspect.resolveId(core, kind, row.baseId) === "missing") {
      problems.push(`${kind} ${row.id}: base ${row.baseId} does not exist`);
    }
  }
  const fields = row.fields ?? {};
  if (typeof fields !== "object" || Array.isArray(fields)) problems.push(`${kind} ${row.id}: fields must be an object`);
  for (const [name, value] of Object.entries(fields)) {
    const meta = Fields.fieldOf(kind, name);
    if (!meta) {
      problems.push(`${kind} ${row.id}: no field "${name}" on a ${kind}`);
      continue;
    }
    const matches = (type, value) => {
      if (type.endsWith("[]")) return Array.isArray(value) && value.every(entry => entry === null && /actions$/i.test(name) || matches(type.slice(0, -2), entry));
      if (type === "int") return Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;
      if (type === "number") return Number.isFinite(value);
      if (type === "map") return value && typeof value === "object" && !Array.isArray(value) && Object.entries(value).every(([key, entry]) => /^\d+$/.test(key) && Number(key) <= 0xffffff && (typeof entry === "string" || Number.isInteger(entry)));
      return typeof value === type;
    };
    if (!matches(meta.type, value)) {
      problems.push(`${kind} ${row.id}: ${name} should be ${meta.type}`);
      continue;
    }
    if (["size", "sizeX", "sizeY", "modelSizeX", "modelSizeY", "modelSizeHeight", "widthScale", "heightScale"].includes(name) && value < 1) problems.push(`${kind} ${row.id}: ${name} must be positive`);
    if (/actions$/i.test(name) && value.length > 5) problems.push(`${kind} ${row.id}: at most five ${name} are supported`);
    const targets = meta.type === "map" ? Object.keys(value).map(Number) : (Array.isArray(value) ? value.flat(Infinity) : [value]);
    if (meta.ref) for (const target of targets.filter(entry => Number.isInteger(entry) && entry !== -1)) {
      const state = known.has(`${meta.ref}:${target}`) ? "known" : Inspect.resolveId(core, meta.ref, target);
      if (state === "missing") problems.push(`${kind} ${row.id}: ${name} points at missing ${meta.ref} ${target}`);
      if (target === row.id && meta.ref === kind) problems.push(`${kind} ${row.id}: ${name} points at itself`);
    }

  }
  return problems;
}

function audit(core, row) {
  return auditRow(core, row, new Set());
}

/** Validates the whole document, including the budget the client transport would impose. */
function check(core, document, references = []) {
  const problems = [];
  const seen = new Set();
  const known = new Set([...references, ...document.rows.map(row => `${row?.kind}:${row?.id}`)]);
  for (const row of document.rows) for (const problem of auditRow(core, row, seen, known)) problems.push(problem);
  if (!problems.length) {
    const bytes = deflateSync(Buffer.from(JSON.stringify({ gamemodeId: "server", datasets: [{ key: "customDefinitions", rows: document.rows }] })));
    if (bytes.length > TRANSPORT_BUDGET) problems.push(`definitions exceed the transport budget (${bytes.length} > ${TRANSPORT_BUDGET} bytes compressed)`);
  }
  for (const row of document.rows) problems.push(...pairProblems(core, row));
  return { ok: problems.length === 0, problems };
}

/** The recolour/retexture pair and loc model-group problems of one row. */
function pairProblems(core, row) {
  const problems = [];
  for (const pair of [["recolorFrom", "recolorTo"], ["retextureFrom", "retextureTo"]]) {
    const [from, to] = pair.map(key => row.fields?.[key]);
    if ((from?.length ?? 0) !== (to?.length ?? 0)) problems.push(`${row.kind} ${row.id}: ${pair.join(" and ")} must have matching lengths`);
  }
  const from = row.fields?.recolorFrom;
  const to = row.fields?.recolorTo;
  if (Array.isArray(from) && Array.isArray(to)) {
    for (const value of [...from, ...to]) {
      if (!Number.isInteger(value) || value < 0 || value > 65535) {
        problems.push(`${row.kind} ${row.id}: recolour values must be between 0 and 65535`);
        break;
      }
    }
    // The client's NPC, item and loc model loaders all apply the pairs one after another.
    const getBase = BASE_GETTERS[row.kind];
    if (getBase && from.length === to.length) {
      const base = Number.isInteger(row.baseId) && row.baseId >= 0 && row.baseId < cacheCount(core, row.kind)
        ? core.CacheDefinitions[getBase](row.baseId) : null;
      const baseFrom = base?.recolorFrom ?? [];
      const baseTo = base?.recolorTo ?? [];
      let newlyChained = false;
      for (let i = 0; i < from.length; i++) {
        for (let earlier = 0; earlier < i; earlier++) {
          if (from[earlier] === to[earlier] || to[earlier] !== from[i]) continue;
          const inherited = baseFrom[earlier] === from[earlier] && baseTo[earlier] === to[earlier]
            && baseFrom[i] === from[i] && baseTo[i] === to[i];
          if (!inherited) {
            problems.push(`${row.kind} ${row.id}: recolour pair ${i + 1} would recolour an earlier pair's result`);
            newlyChained = true;
            break;
          }
        }
        if (newlyChained) break;
      }
    }
  }
  if (row.kind === "loc" && row.fields?.models && row.fields?.types && row.fields.models.length !== row.fields.types.length) problems.push(`loc ${row.id}: models and types must have matching groups`);
  return problems;
}

/** Keeps saved rows on disk when a newly installed plugin claims an id. */
function apply(core, root) {
  const document = read(root);
  const rows = document.rows.filter(row => {
    const conflict = sourceConflict(core, row);
    if (conflict) console.warn(`[cache-editor] skipped overlay: ${conflict}`);
    return !conflict;
  });
  // A row that fails its checks is skipped on its own, so one bad entry does not drop the rest. Repeat
  // until stable: a row that pointed at a skipped row no longer resolves.
  let valid = rows;
  for (;;) {
    const seen = new Set();
    const known = new Set(valid.map(row => `${row?.kind}:${row?.id}`));
    const bad = new Set();
    for (const row of valid) {
      const problems = auditRow(core, row, seen, known);
      if (!problems.length) problems.push(...pairProblems(core, row));
      if (!problems.length) continue;
      console.warn(`[cache-editor] skipped overlay row: ${problems.join("; ")}`);
      bad.add(row);
    }
    if (!bad.size) break;
    valid = valid.filter(row => !bad.has(row));
  }
  const verdict = check(core, { ...document, rows: valid });
  if (!verdict.ok) throw new Error(verdict.problems.join("; "));
  return core.CacheDefinitions.registerCustomDefinitions(valid, SOURCE);
}

function snapshot(root) {
  const document = read(root);
  return { ...document, revision: revision(document), restartRequired: true };
}

/** Replaces or appends one row. The caller's revision must match, so two editors cannot interleave. */
function upsert(root, { row, revision: expected }) {
  const document = read(root);
  if (expected && expected !== revision(document)) {
    throw Object.assign(new Error("The document changed since it was loaded; reload before saving"), { status: 409 });
  }
  if (!row || typeof row !== "object") throw Object.assign(new Error("Missing row"), { status: 400 });
  const problems = auditRowCore(null, row);
  if (problems.length) throw Object.assign(new Error(problems.join("; ")), { status: 400 });
  const rows = document.rows.filter((entry) => !(entry.kind === row.kind && entry.id === row.id));
  rows.push({ kind: row.kind, id: row.id, baseId: row.baseId, fields: row.fields ?? {} });
  rows.sort((left, right) => left.kind.localeCompare(right.kind) || left.id - right.id);
  return { ...document, rows };
}

// `upsert` validates shape only; the cache-dependent checks need the core and run in `save`.
function auditRowCore(_core, row) {
  if (!row.kind || !Fields.KINDS[row.kind]) return [`unknown kind ${String(row.kind)}`];
  if (!Number.isInteger(row.id) || row.id < 0) return ["id must be a non-negative integer"];
  if (row.baseId !== null && (!Number.isInteger(row.baseId) || row.baseId < 0)) return ["baseId must be null or a non-negative integer"];
  if (row.fields !== undefined && (typeof row.fields !== "object" || Array.isArray(row.fields) || row.fields === null)) {
    return ["fields must be an object"];
  }
  return [];
}

/** Shape first, then the cache-dependent audit, then an atomic replace. */
function save(core, root, payload) {
  const next = upsert(root, payload);
  const verdict = check(core, next);
  if (!verdict.ok) throw Object.assign(new Error(verdict.problems.join("; ")), { status: 400 });
  const file = documentPath(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, `${JSON.stringify(next, null, 2)}\n`, { flag: "wx" });
    fs.renameSync(temp, file);
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
  return snapshot(root);
}

module.exports = { DOCUMENT, OVERLAY_ID_START, documentPath, read, write, snapshot, check, audit, apply, upsert, save, revision };
