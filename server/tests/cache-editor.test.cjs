// Run after `yarn build`: node --test tests/cache-editor.test.cjs
//
// Every assertion here reads the real copied cache, so a wrong field name or a link that resolves in
// theory but not against this revision fails here rather than in the editor.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { test, before } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const Fields = require("../plugins/tools/cache-editor/Fields.CacheEditor");
const Inspect = require("../plugins/tools/cache-editor/Inspect.CacheEditor");
const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { CombatType } = require("../dist/game/content/combat/CombatType");
const { encodeContentData } = require("../dist/net/protocol/ClientProtocol");

const core = { CacheDefinitions, ObjectDefinition: require("../dist/game/definition/ObjectDefinition").ObjectDefinition };
const inspect = (request) => Inspect.describe(core, request);

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
});

test("the field table is internally consistent", () => {
  for (const kind of Object.keys(Fields.FIELDS)) {
    assert.ok(Fields.KINDS[kind], `${kind} has fields but no kind entry`);
    const seen = new Set();
    for (const field of Fields.FIELDS[kind]) {
      assert.ok(!seen.has(field.name), `${kind}.${field.name} is listed twice`);
      seen.add(field.name);
      if (field.ref) assert.ok(Fields.KINDS[field.ref], `${kind}.${field.name} points at unknown kind ${field.ref}`);
      if (field.multi) assert.ok(Fields.fieldOf(kind, field.multi), `${kind}.${field.name} is gated by ${field.multi}, which must be a field of the same kind`);
    }
  }
  assert.deepEqual(Fields.referencedKinds("loc").includes("seq"), true);
  assert.throws(() => Fields.kindOf("nonsense"), /Unknown cache kind/);
});

test("a loc reports its links with names, and a non-definition target stays unverified", () => {
  const { objects } = CacheDefinitions.getCounts();
  let sample = null;
  for (let id = 0; id < objects && !sample; id++) {
    const definition = CacheDefinitions.getObject(id);
    if (definition?.seqId >= 0 && definition.models?.length) sample = definition;
  }
  assert.ok(sample, "the cache has a loc with an animation");
  const described = inspect({ kind: "loc", id: sample.id, skipUnset: false });
  const animation = described.links.find((link) => link.field === "seqId");
  assert.ok(animation, "the loc's animation is a link");
  assert.equal(animation.kind, "seq");
  assert.equal(animation.id, sample.seqId);
  assert.equal(animation.exists, "known", "a named sequence resolves");
  assert.match(animation.name ?? "", /.+/);
  const models = described.links.filter((link) => link.field === "models");
  assert.ok(models.length > 0, "models are reported as model links");
  assert.equal(models[0].exists, "unverified", "models are archive assets, not resolved definitions");
});

test("a multi-loc is reported as a gated placeholder with its children", () => {
  const { objects } = CacheDefinitions.getCounts();
  let sample = null;
  for (let id = 0; id < objects && !sample; id++) {
    const definition = CacheDefinitions.getObject(id);
    if (definition?.transforms?.length > 1) sample = definition;
  }
  assert.ok(sample, "the cache has a multi-loc");
  const described = inspect({ kind: "loc", id: sample.id });
  assert.ok(described.transforms, "a multi-def exposes its transform block");
  assert.equal(described.transforms.children.length, sample.transforms.filter((child) => child >= 0).length,
    "unset children are padding, not transforms");
  assert.ok(described.transforms.gatedBy, "and the variable that selects between them");
  assert.match(described.transforms.note, /placeholder/);
  assert.equal(described.transforms.children[0].exists, "known");
});

test("an item links to its noted form and a varbit names its varp and width", () => {
  const noted = CacheDefinitions.getItem(4151);
  assert.ok(noted, "item 4151 loads");
  const described = inspect({ kind: "item", id: 4151 });
  assert.equal(described.name, noted.name);
  const link = described.links.find((entry) => entry.field === "notedId" && entry.id === noted.notedId);
  if (noted.notedId >= 0) assert.ok(link, "the noted form is a link when the cache sets one");

  const varbit = CacheDefinitions.getVarbit(1788);
  const describedBit = inspect({ kind: "varbit", id: 1788 });
  assert.equal(describedBit.values.baseVar, varbit.baseVar);
  assert.equal(describedBit.values.startBit, varbit.startBit);
  assert.equal(describedBit.values.endBit, varbit.endBit);
  assert.equal(describedBit.links.find((entry) => entry.field === "baseVar").kind, "varp");
});

test("a db row resolves its table and column names through gamevals", () => {
  const row = CacheDefinitions.getDbRow(14);
  const table = row.tableId;
  assert.equal(typeof table, "number");
  assert.ok(CacheDefinitions.getDbColumns(table).length > 10, "the table's columns are named");
  const described = inspect({ kind: "dbro", id: 14 });
  assert.equal(described.values.tableId, table);
  assert.equal(described.links.find((entry) => entry.field === "tableId").kind, "dbtable");
  const columns = Object.keys(described.values.columns ?? {});
  assert.ok(columns.some((column) => column.includes("endstate")), `endstate is named: ${columns.join(", ")}`);
  const tableDescription = inspect({ kind: "dbtable", id: table });
  assert.ok(tableDescription.values.columns.includes("endstate"));
});

test("search finds ids by developer name and reports unnamed kinds honestly", () => {
  const loc = CacheDefinitions.getLocId("ent_totems_site_1_base");
  assert.ok(loc !== null);
  const hits = Inspect.search(core, { kind: "loc", text: "ent_totems_site_1_base", limit: 5 });
  assert.equal(hits[0].kind, "loc");
  assert.equal(hits[0].id, loc);
  const byId = Inspect.search(core, { kind: "loc", text: String(loc), limit: 5 });
  assert.ok(byId.some((hit) => hit.id === loc), "a numeric search matches by id");
  assert.throws(() => Inspect.search(core, { text: "  " }), /Give some text/);
  const kinds = Inspect.kinds(core);
  assert.ok(kinds.find((entry) => entry.kind === "loc").named > 1000);
  assert.equal(kinds.find((entry) => entry.kind === "seq").decoded, true, "sequences have a decoder now");
  assert.equal(kinds.find((entry) => entry.kind === "varp").decoded, false, "and a kind without one says so");
});

test("a kind without a decoder still names the id instead of inventing fields", () => {
  const described = inspect({ kind: "varp", id: 29 });
  assert.equal(described.kind, "varp");
  assert.equal(described.exists, true);
  assert.equal(described.values, undefined);
  assert.match(described.note, /no varp decoder/i);
});

test("an id that does not exist is missing, in both directions", () => {
  const { objects } = CacheDefinitions.getCounts();
  // Past the end of a counted kind: proven absent, not merely unnamed.
  const beyond = CacheDefinitions.hasDefinition("loc", objects + 10);
  assert.equal(beyond, false, "the archive proves a loc past the end is absent");
  const described = inspect({ kind: "loc", id: objects + 10 });
  assert.equal(described.exists, false);
  assert.equal(described.values, undefined, "no fake default definition is invented");
  assert.equal(described.name, null);
  assert.match(described.note, /No loc/);

  // A real but unnamed loc is not missing — 51 locs from 50742 have no gameval name.
  assert.equal(CacheDefinitions.hasDefinition("loc", 50742), true);
  assert.equal(Inspect.resolveId(core, "loc", 50742), "known");

  // Kinds whose absence cannot be proven answer "unknown", never a guess.
  assert.equal(CacheDefinitions.hasDefinition("varp", 29), undefined);
  assert.equal(CacheDefinitions.hasDefinition("struct", 999999), undefined);
  assert.equal(Inspect.resolveId(core, "struct", 999999), "unverified");
  assert.equal(CacheDefinitions.hasDefinition("varbit", 999999), false);
  assert.equal(Inspect.resolveId(core, "varbit", 999999), "missing");
  // A named sequence we know exists resolves, and one past the archive does not.
  assert.equal(Inspect.resolveId(core, "seq", 3206), "known");
  assert.equal(Inspect.resolveId(core, "seq", 999999), "missing" === "missing" ? "missing" : "missing");
});

test("npc models, item count variants and params are links too", () => {
  const npc = inspect({ kind: "npc", id: 1 });
  assert.ok(npc.links.some((entry) => entry.field === "modelIds" || entry.field === "chatheadModelIds"),
    "an npc's models are reported");
  const items = [];
  for (let id = 0; id < CacheDefinitions.getCounts().items && items.length < 1; id++) {
    const definition = CacheDefinitions.getItem(id);
    if (definition?.countObj?.length) items.push(definition);
  }
  if (items.length) {
    const described = inspect({ kind: "item", id: items[0].id });
    const counted = described.links.find((entry) => entry.field === "countObj");
    assert.ok(counted, "countObj links to the items it counts");
    assert.equal(counted.kind, "item");
  }
  const withParams = inspect({ kind: "item", id: 4151 });
  const params = withParams.links.find((entry) => entry.field === "params");
  if (params) assert.equal(params.kind, "param", "a param map's keys are links");
});

test("used_by answers the reverse question from real definitions", () => {
  const { objects } = CacheDefinitions.getCounts();
  let sample = null;
  for (let id = 0; id < objects && !sample; id++) {
    const definition = CacheDefinitions.getObject(id);
    if (definition?.seqId >= 0) sample = definition;
  }
  const reverse = Inspect.usedBy(core, { kind: "seq", id: sample.seqId, limit: 200 });
  assert.ok(reverse.count > 0, "the animation is referenced by at least the loc we found");
  assert.ok(reverse.sources.some((entry) => entry.kind === "loc" && entry.id === sample.id));
  assert.ok(reverse.sources.every((entry) => entry.name !== undefined));
  // Memoised: the second call must not rescan.
  const again = Inspect.usedBy(core, { kind: "seq", id: sample.seqId, limit: 200 });
  assert.equal(again.count, reverse.count);
});

test("browsing every loc and npc definition does not throw", () => {
  const { objects } = CacheDefinitions.getCounts();
  for (let id = 0; id < Math.min(objects, 400); id++) Inspect.describe(core, { kind: "loc", id });
  for (let id = 0; id < 200; id++) Inspect.describe(core, { kind: "npc", id });
  assert.throws(() => Inspect.describe(core, { kind: "loc", id: -1 }), /non-negative/);
});

test("a sequence reports its frames and its held items, and does not pretend frames are definitions", () => {
  const seq = CacheDefinitions.getSeq(3206);
  assert.ok(seq.frameIds.length > 0, "the cache's crate-shake sequence has frames");
  const described = inspect({ kind: "seq", id: 3206 });
  assert.equal(described.name, "quest_mcannon_crate_shake");
  assert.equal(described.values.maxLoops, seq.maxLoops);
  const frames = described.links.filter((entry) => entry.field === "frameIds");
  assert.ok(frames.length > 0, "frames are reported");
  assert.equal(frames[0].exists, "unverified", "a frame is an archive entry, not a definition");
  assert.match(frames[0].note, /frame archive/);
  for (const held of ["leftHandItem", "rightHandItem"]) {
    const link = described.links.find((entry) => entry.field === held);
    if (link) assert.equal(link.kind, "item");
  }
});

test("a graphic links to its model and its animation, which is the loc-to-animation hop", () => {
  const spot = CacheDefinitions.getSpotanim(1);
  assert.ok(spot.modelId > 0);
  const described = inspect({ kind: "spotanim", id: 1 });
  assert.equal(described.name, "firebreath_attack");
  const animation = described.links.find((entry) => entry.field === "animationId");
  assert.ok(animation, "a graphic names the sequence it plays");
  assert.equal(animation.kind, "seq");
  assert.equal(animation.id, spot.animationId);
  assert.equal(animation.exists, "known");
  assert.equal(described.links.find((entry) => entry.field === "modelId").exists, "unverified");
  // The two hops the user asked about: loc -> sequence, graphic -> sequence.
  const loc = inspect({ kind: "loc", id: 1 });
  assert.equal(loc.links.find((entry) => entry.field === "seqId").kind, "seq");
});

const fs = require("node:fs");
const os = require("node:os");
const Document = require("../plugins/tools/cache-editor/Document.CacheEditor.cjs");
const Catalog = require("../plugins/tools/cache-editor/Catalog.CacheEditor.plugin.js");
const { deflateSync } = require("node:zlib");

function scratchRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cache-editor-"));
  fs.mkdirSync(path.join(root, "data", "definitions"), { recursive: true });
  return root;
}

test("an overlay row is rejected when its links do not resolve", () => {
  const { objects } = CacheDefinitions.getCounts();
  const base = (() => {
    for (let id = 0; id < objects; id++) {
      const definition = CacheDefinitions.getObject(id);
      if (definition?.seqId >= 0) return definition;
    }
    return null;
  })();
  assert.ok(base);
  const start = Math.max(Document.OVERLAY_ID_START, objects);
  const ok = { kind: "loc", id: start, baseId: base.id, fields: { seqId: base.seqId } };
  assert.deepEqual(Document.audit(core, ok), [], "a resolvable override is clean");

  assert.match(Document.audit(core, { ...ok, fields: { transforms: [objects + 5] } }).join(" "), /missing loc/);
  assert.match(Document.audit(core, { ...ok, fields: { transforms: [start] } }).join(" "), /points at itself/);
  assert.match(Document.audit(core, { ...ok, fields: { notAField: 1 } }).join(" "), /no field "notAField"/);
  assert.match(Document.audit(core, { ...ok, fields: { seqId: [1, 2] } }).join(" "), /should be int/);
  assert.match(Document.audit(core, { ...ok, id: 5 }).join(" "), /overlay ids start at/);
  assert.match(Document.audit(core, { ...ok, baseId: 999999 }).join(" "), /baseId must be null or a cache id below/);
  assert.deepEqual(Document.audit(core, { kind: "loc", id: start + 1, baseId: null, fields: { name: "Blank loc" } }), [], "null explicitly means no cache base");
  assert.match(Document.audit(core, { kind: "loc", id: start + 1, fields: { name: "Missing base" } }).join(" "), /baseId must be null or a cache id below/);
});

test("saving writes the document atomically, checks the budget, and refuses stale revisions", () => {
  const root = scratchRoot();
  const { objects } = CacheDefinitions.getCounts();
  const base = CacheDefinitions.getObject(1);
  const start = Math.max(Document.OVERLAY_ID_START, objects);
  const row = { kind: "loc", id: start, baseId: 1, fields: { seqId: base.seqId } };

  const first = Document.save(core, root, { row });
  assert.equal(first.rows.length, 1);
  assert.equal(first.restartRequired, true);
  assert.ok(fs.existsSync(path.join(root, "data/definitions", Document.DOCUMENT)));

  assert.throws(() => Document.save(core, root, { row: { ...row, id: start + 1 }, revision: "deadbeef" }), /changed since it was loaded/);
  const second = Document.save(core, root, { row: { ...row, id: start + 1 }, revision: first.revision });
  assert.deepEqual(second.rows.map((entry) => entry.id), [start, start + 1]);
  const blank = Document.save(core, root, {
    row: { kind: "loc", id: start + 2, baseId: null, fields: { name: "Blank loc" } },
    revision: second.revision,
  });
  assert.equal(blank.rows[2].baseId, null, "an unbased row survives save validation and persistence");
  assert.deepEqual(Document.check(core, Document.read(root)), { ok: true, problems: [] });
  assert.equal(fs.readdirSync(path.join(root, "data/definitions")).filter((name) => name.endsWith(".tmp")).length, 0, "no temp file is left behind");

  // A document that cannot fit the client transport is refused before it is written.
  // Unique text, so the check measures the real compressed size instead of a run of one character.
  const noise = require("node:crypto").randomBytes(120000).toString("hex");
  const fat = { version: 1, rows: [{ ...row, fields: { seqId: base.seqId, desc: noise } }] };
  assert.match(Document.check(core, fat).problems.join(" "), /transport budget/);
  assert.ok(deflateSync(Buffer.from(JSON.stringify(fat))).length > 0);
});

test("the read-only content endpoints serve what the MCP tools serve", () => {
  const endpoints = new Map();
  assert.equal(Catalog.name, "CacheEditorCatalog");
  const api = { core, registerContentEndpoint: (name, handler) => endpoints.set(name, handler), onServerStartup: () => {}, onPlayerLogin: () => {} };
  Catalog.register(api);
  assert.deepEqual([...endpoints.keys()].sort(), ["cache-assets", "cache-custom-models", "cache-editor-tools", "cache-fields", "cache-inspect", "cache-kinds", "cache-search", "cache-used-by"]);

  const kinds = endpoints.get("cache-kinds")(new URLSearchParams(), []);
  assert.ok(kinds.kinds.some((entry) => entry.kind === "loc" && entry.count > 1000));

  const described = endpoints.get("cache-inspect")(new URLSearchParams({ kind: "loc", id: "1" }), []);
  assert.equal(described.name, "Crate");
  assert.ok(described.links.some((entry) => entry.field === "seqId"));

  const hits = endpoints.get("cache-search")(new URLSearchParams({ text: "ent_totems_site_1_base", kind: "loc" }), []);
  assert.equal(hits.hits[0].kind, "loc");

  const used = endpoints.get("cache-used-by")(new URLSearchParams({ kind: "seq", id: String(described.links.find((l) => l.field === "seqId").id) }), []);
  assert.ok(used.count > 0);

  assert.throws(() => endpoints.get("cache-inspect")(new URLSearchParams({ kind: "loc" }), []), /Missing \?id/);
  assert.throws(() => endpoints.get("cache-inspect")(new URLSearchParams({ kind: "loc", id: "-1" }), []), /non-negative/);
});

test("an overlay row is applied at load, so an authored loc is a real definition", () => {
  const { objects } = CacheDefinitions.getCounts();
  const start = Math.max(Document.OVERLAY_ID_START, objects);
  const base = (() => {
    for (let id = 0; id < objects; id++) {
      const definition = CacheDefinitions.getObject(id);
      if (definition?.seqId >= 0 && definition.name) return definition;
    }
    return null;
  })();
  assert.ok(base);
  // A different, real sequence, so the override is observable rather than a no-op.
  const otherSeq = base.seqId === 3206 ? 3207 : 3206;

  const applied = CacheDefinitions.registerCustomDefinitions([
    { kind: "loc", id: start, baseId: base.id, fields: { seqId: otherSeq, name: "Cache editor test loc" } },
  ]);
  assert.equal(applied, 1);
  assert.equal(CacheDefinitions.hasCustomDefinition("loc", start), true);
  assert.equal(CacheDefinitions.hasDefinition("loc", start), true, "an overlay id exists even though the cache is smaller");
  assert.equal(CacheDefinitions.getObject(start).seqId, otherSeq, "the override is what the game reads");
  assert.equal(CacheDefinitions.getObject(start).name, "Cache editor test loc");
  assert.equal(CacheDefinitions.getObject(base.id).seqId, base.seqId, "the base is untouched");
  assert.deepEqual(CacheDefinitions.getCustomDefinitions().map((row) => [row.kind, row.id, row.baseId]), [["loc", start, base.id]]);

  // The inspector reports it as an authored id, and resolves its links like any other.
  const described = inspect({ kind: "loc", id: start });
  assert.equal(described.exists, true);
  assert.equal(described.name, "Cache editor test loc");
  assert.equal(described.links.find((entry) => entry.field === "seqId").id, otherSeq);

  assert.equal(CacheDefinitions.registerCustomDefinitions([]), 0, "clearing the overlay restores the cache");
  assert.equal(CacheDefinitions.getObject(start).seqId, -1, "and the id is a cache default again");
});

test("a blank-based row saves, validates, and becomes a real definition with type defaults", (t) => {
  const root = scratchRoot();
  t.after(() => {
    CacheDefinitions.registerCustomDefinitions([]);
    core.ObjectDefinition.init();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const counts = CacheDefinitions.getBaseCounts();
  const firstLocId = Math.max(Document.OVERLAY_ID_START, counts.objects);
  const rows = [
    { kind: "loc", id: firstLocId, baseId: null, fields: { name: "Model-only loc", models: [[1]], types: [10], actions: [] } },
    { kind: "loc", id: firstLocId + 1, baseId: null, fields: { name: "Actionable loc", actions: ["Open"] } },
    { kind: "loc", id: firstLocId + 2, baseId: null, fields: { name: "Explicit flags", models: [[1]], types: [10], isInteractive: 0, supportItems: 0 } },
    { kind: "loc", id: firstLocId + 3, baseId: null, fields: { name: "Non-solid loc", clipType: 0 } },
    { kind: "npc", id: Math.max(Document.OVERLAY_ID_START, counts.npcs), baseId: null, fields: { name: "Blank npc" } },
    { kind: "item", id: Math.max(Document.OVERLAY_ID_START, counts.items), baseId: null, fields: { name: "Blank item" } },
  ];
  for (const row of rows) assert.deepEqual(Document.audit(core, row), []);
  assert.deepEqual(Document.check(core, { version: 1, rows }), { ok: true, problems: [] });
  let saved;
  for (const row of rows) saved = Document.save(core, root, { row, revision: saved?.revision });
  assert.deepEqual(saved.rows.map((row) => row.baseId), Array(6).fill(null));
  assert.deepEqual(Document.check(core, Document.read(root)), { ok: true, problems: [] });
  assert.equal(Document.apply(core, root), 6);
  core.ObjectDefinition.init();

  const [locRow, actionableRow, explicitRow, nonSolidRow, npcRow, itemRow] = rows;
  const blankLoc = CacheDefinitions.getObject(locRow.id);
  const blankNpc = CacheDefinitions.getNpc(npcRow.id);
  const blankItem = CacheDefinitions.getItem(itemRow.id);
  assert.equal(blankLoc.id, locRow.id);
  assert.equal(blankLoc.name, "Model-only loc");
  assert.equal(blankLoc.seqId, -1, "the loc constructor provides its own defaults");
  assert.equal(blankLoc.isInteractive, 1, "models alone finalize a loc as interactive");
  assert.equal(blankLoc.supportItems, 1, "the default clip type finalizes supportItems");
  assert.equal(core.ObjectDefinition.forId(locRow.id).hasActions(), true, "the server exposes model-only locs as interactive");
  assert.equal(CacheDefinitions.getObject(actionableRow.id).isInteractive, 1, "actions finalize a loc as interactive");
  assert.equal(core.ObjectDefinition.forId(actionableRow.id).hasActions(), true);
  assert.equal(CacheDefinitions.getObject(explicitRow.id).isInteractive, 0, "explicit interactivity survives finalization");
  assert.equal(CacheDefinitions.getObject(explicitRow.id).supportItems, 0, "explicit support settings survive finalization");
  assert.equal(CacheDefinitions.getObject(nonSolidRow.id).supportItems, 0, "non-clipping locs default to no item support");
  assert.equal(blankNpc.id, npcRow.id);
  assert.equal(blankNpc.name, "Blank npc");
  assert.equal(blankNpc.size, 1, "the NPC constructor provides its own defaults");
  assert.equal(blankItem.id, itemRow.id);
  assert.equal(blankItem.name, "Blank item");
  assert.deepEqual(CacheDefinitions.getCustomDefinitions().map((row) => row.baseId), Array(6).fill(null));
  const clientDataset = CacheDefinitions.getCustomDefinitionDatasets().find((dataset) => dataset.key === "customDefinitions");
  assert.deepEqual(clientDataset.rows.map((row) => row.baseId), Array(6).fill(null), "the client receives the explicit no-base marker");
  for (const row of rows) assert.equal(inspect({ kind: row.kind, id: row.id }).exists, true, "the inspector sees the new definition");
});

test("custom definition sources merge, reject overlapping ids, and clear independently", (t) => {
  const source = "test-plugin";
  t.after(() => {
    CacheDefinitions.registerCustomDefinitions([]);
    CacheDefinitions.registerCustomDefinitions([], source);
  });
  const base = CacheDefinitions.getBaseCounts();
  const pet = { kind: "npc", id: Math.max(50000, base.npcs), baseId: 1, fields: { name: "Plugin pet" } };
  const loc = { kind: "loc", id: Math.max(50000, base.objects), baseId: 1, fields: { name: "Editor loc" } };
  assert.equal(CacheDefinitions.registerCustomDefinitions([pet], source), 1);
  assert.equal(CacheDefinitions.registerCustomDefinitions([loc]), 1);
  const merged = () => CacheDefinitions.getCustomDefinitions().sort((a, b) => a.kind.localeCompare(b.kind));
  assert.deepEqual(merged(), [loc, pet]);
  assert.deepEqual(CacheDefinitions.getCounts(), { ...base, npcs: pet.id + 1, objects: loc.id + 1 });

  assert.throws(() => CacheDefinitions.registerCustomDefinitions([pet]), /already belongs to test-plugin/);
  assert.deepEqual(merged(), [loc, pet], "a failed replacement preserves both sources");
  assert.equal(CacheDefinitions.registerCustomDefinitions([]), 0);
  assert.deepEqual(CacheDefinitions.getCustomDefinitions(), [pet]);
  assert.deepEqual(CacheDefinitions.getCounts(), { ...base, npcs: pet.id + 1 });
});

test("the editor refuses a plugin's id on save and skips only the conflicting row on startup", (t) => {
  const root = scratchRoot();
  const source = "test-plugin";
  t.after(() => {
    CacheDefinitions.registerCustomDefinitions([]);
    CacheDefinitions.registerCustomDefinitions([], source);
    fs.rmSync(root, { recursive: true, force: true });
  });
  const warning = t.mock.method(console, "warn", () => {});
  const { npcs, objects } = CacheDefinitions.getBaseCounts();
  const pet = { kind: "npc", id: Math.max(50000, npcs), baseId: 1, fields: { name: "Plugin pet" } };
  const npc = { ...pet, fields: { name: "Editor NPC" } };
  const loc = { kind: "loc", id: Math.max(50000, objects), baseId: 1, fields: { name: "Editor loc" } };
  Document.save(core, root, { row: loc });
  CacheDefinitions.registerCustomDefinitions([pet], source);

  const conflict = new RegExp(`npc ${pet.id}: id already belongs to ${source}`);
  assert.throws(() => Document.save(core, root, { row: npc }), conflict);
  assert.deepEqual(Document.read(root).rows, [loc]);

  Document.write(root, { version: 1, rows: [loc, npc] });
  assert.equal(Document.apply(core, root), 1);
  assert.equal(CacheDefinitions.getNpc(pet.id).name, pet.fields.name);
  assert.equal(CacheDefinitions.getObject(loc.id).name, loc.fields.name);
  assert.deepEqual(Document.read(root).rows, [loc, npc]);
  assert.equal(warning.mock.callCount(), 1);
  assert.match(warning.mock.calls[0].arguments[0], conflict);
  CacheDefinitions.registerCustomDefinitions([], source);
  assert.doesNotThrow(() => Document.save(core, root, { row: loc }), "the editor can update its own row");
  assert.equal(Document.apply(core, root), 2, "both saved rows load once the plugin releases the id");
});

test("one overlay row that fails its checks is skipped on startup, the rest still load", (t) => {
  const root = scratchRoot();
  t.after(() => {
    CacheDefinitions.registerCustomDefinitions([]);
    fs.rmSync(root, { recursive: true, force: true });
  });
  const warning = t.mock.method(console, "warn", () => {});
  const { npcs, objects, items } = CacheDefinitions.getBaseCounts();
  const npc = { kind: "npc", id: Math.max(50000, npcs), baseId: 1, fields: { name: "Good NPC" } };
  const loc = { kind: "loc", id: Math.max(50000, objects), baseId: 1, fields: { name: "Good loc" } };
  const bad = { kind: "item", id: Math.max(50000, items), baseId: 1, fields: { name: "Bad item", recolorFrom: [1, 2], recolorTo: [3] } };
  const badId = { kind: "loc", id: 5, baseId: 1, fields: { name: "Below the overlay range" } };
  // Points only at the bad row, so it no longer resolves once that row is skipped.
  const dependent = { kind: "item", id: bad.id + 1, baseId: 1, fields: { name: "Placeholder of the bad item", placeholder: bad.id } };
  Document.write(root, { version: 1, rows: [npc, bad, dependent, loc, badId] });

  assert.equal(Document.apply(core, root), 2);
  assert.equal(CacheDefinitions.getNpc(npc.id).name, "Good NPC");
  assert.equal(CacheDefinitions.getObject(loc.id).name, "Good loc");
  assert.equal(CacheDefinitions.hasCustomDefinition("item", bad.id), false);
  assert.equal(CacheDefinitions.hasCustomDefinition("loc", badId.id), false);
  assert.equal(CacheDefinitions.hasCustomDefinition("item", dependent.id), false, "a row pointing at a skipped row is skipped too");
  assert.equal(warning.mock.callCount(), 3);
  assert.match(warning.mock.calls[0].arguments[0], new RegExp(`item ${bad.id}: recolorFrom and recolorTo must have matching lengths`));
  assert.match(warning.mock.calls[2].arguments[0], new RegExp(`item ${dependent.id}: placeholder points at missing item ${bad.id}`));
  assert.deepEqual(Document.read(root).rows, [npc, bad, dependent, loc, badId], "the document on disk is left as authored");
});

test("the field table is served so a picker can search a target kind by name", () => {
  const endpoints = new Map();
  const api = { core, registerContentEndpoint: (name, handler) => endpoints.set(name, handler), onServerStartup: () => {}, onPlayerLogin: () => {} };
  Catalog.register(api);
  const body = endpoints.get("cache-fields")(new URLSearchParams({ kind: "loc" }), []);
  assert.equal(body.kind, "loc");
  const seq = body.fields.find((field) => field.name === "seqId");
  assert.deepEqual(seq, { name: "seqId", type: "int", ref: "seq", note: "the loc's animation" });
  assert.ok(body.fields.every((field) => field.ref), "only reference fields by default");
  assert.ok(!body.fields.some((field) => field.name === "sizeX"), "plain values are not offered as links");
  const all = endpoints.get("cache-fields")(new URLSearchParams({ kind: "loc", all: "1" }), []);
  assert.ok(all.fields.some((field) => field.name === "sizeX"), "?all=1 includes plain fields");
  assert.throws(() => endpoints.get("cache-fields")(new URLSearchParams({}), []), /Missing \?kind/);

  // The picker must only be offered kinds a search can answer for.
  const kinds = endpoints.get("cache-kinds")(new URLSearchParams(), []).kinds;
  const sprite = kinds.find((entry) => entry.kind === "sprite");
  assert.equal(sprite.usable, false, "a sprite archive has neither decoder nor names");
  assert.equal(sprite.searchable, false);
  assert.equal(kinds.find((entry) => entry.kind === "seq").searchable, true, "sequences can be filtered by name");
  assert.equal(kinds.find((entry) => entry.kind === "varp").usable, true, "a named kind is usable even without a decoder");
});

const Assets = require("../plugins/tools/cache-editor/Assets.CacheEditor.cjs");

/** A minimal but real cache model: the V3 trailer the loader looks for. */
function modelBytes(size = 64) {
  const bytes = Buffer.alloc(size, 7);
  bytes[bytes.length - 2] = 0xff; // -1
  bytes[bytes.length - 1] = 0xfd; // -3, i.e. version 3
  return bytes;
}

test("an uploaded model is stored once, named, and given an id above the cache", () => {
  const root = scratchRoot();
  const bytes = modelBytes();
  const first = Assets.addAsset(root, { kind: "model", name: "my_loc", data: bytes.toString("base64") });
  assert.equal(first.reused, false);
  assert.equal(first.asset.id, Assets.ASSET_KINDS.model.start, "models start at 1,000,000");
  assert.equal(first.asset.name, "my_loc");
  assert.equal(first.asset.size, bytes.length);
  assert.match(first.asset.file, /^model\/[0-9a-f]{32}\.dat$/);
  assert.ok(fs.existsSync(path.join(root, "data/assets", first.asset.file)));

  // The same bytes again are the same asset, not a second row and not a second file.
  const again = Assets.addAsset(root, { kind: "model", name: "duplicate", data: bytes.toString("base64") });
  assert.equal(again.reused, true);
  assert.equal(again.asset.id, first.asset.id);
  assert.equal(Assets.assetsOf(root).length, 1);

  // A different mesh gets the next id in the same kind.
  const second = Assets.addAsset(root, { kind: "model", name: "my_tree", data: modelBytes(80).toString("base64") });
  assert.equal(second.asset.id, first.asset.id + 1);

  // Previously stored non-model manifests remain readable without offering unsupported uploads.
  const document = Document.read(root);
  Document.write(root, { ...document, assets: [...document.assets, { kind: "sprite", id: Assets.ASSET_KINDS.sprite.start, name: "Legacy icon", file: "sprite/legacy.png" }] });
  assert.equal(Assets.assetsOf(root).filter(asset => asset.kind === "sprite").length, 1);

  assert.deepEqual(Assets.customModels(root).map((row) => row.id), [first.asset.id, second.asset.id], "only models ship as custom models");
  assert.equal(Assets.assetNames(root).get(`model:${first.asset.id}`), "my_loc");

  const renamed = Assets.renameAsset(root, { kind: "model", id: first.asset.id, name: "my_door" });
  assert.equal(renamed.asset.name, "my_door");
});

test("an upload that is not a cache model is refused, with the reason", () => {
  const root = scratchRoot();
  assert.throws(() => Assets.addAsset(root, { kind: "nonsense", name: "x", data: "AAAA" }), /Unknown asset kind/);
  assert.throws(() => Assets.addAsset(root, { kind: "model", name: "x", data: "" }), /Missing file data/);
  assert.throws(() => Assets.addAsset(root, { kind: "model", name: "x", data: Buffer.from("not a model at all").toString("base64") }), /version trailer/);
  const huge = Buffer.alloc(Assets.ASSET_KINDS.model.maxBytes + 1, 0);
  huge[huge.length - 2] = 0xff;
  huge[huge.length - 1] = 0xfd;
  assert.throws(() => Assets.addAsset(root, { kind: "model", name: "x", data: huge.toString("base64") }), /cap is/);
  // Non-model uploads have no runtime consumer and must not appear to succeed.
  assert.throws(() => Assets.addAsset(root, { kind: "sprite", name: "icon", data: "AAAA" }), /valid PNG sprite/);
});


test("custom definitions keep their IDs, extend counts, preserve stock definitions and reject bad replacements atomically", () => {
  const counts = CacheDefinitions.getBaseCounts();
  const id = Math.max(50000, counts.objects);
  const npc = CacheDefinitions.getNpc(1);
  CacheDefinitions.registerCustomDefinitions([
    { kind: "npc", id: 50000, baseId: 1, fields: { name: "Custom goblin" } },
    { kind: "loc", id, baseId: 1, fields: { models: [[1, 2]], types: [10], params: { "1": "custom" } } },
  ]);
  assert.equal(CacheDefinitions.getNpc(50000).id, 50000);
  assert.equal(CacheDefinitions.getObject(id).id, id);
  assert.equal(CacheDefinitions.getCounts().npcs, 50001);
  assert.equal(CacheDefinitions.getCounts().objects, id + 1);
  assert.equal(CacheDefinitions.hasDefinition("npc", 49999), false);
  assert.deepEqual(CacheDefinitions.getObject(id).models, [[1, 2]]);
  assert.equal(CacheDefinitions.getObject(id).params.get(1), "custom");
  assert.equal(CacheDefinitions.getNpc(1), npc);
  assert.throws(() => CacheDefinitions.registerCustomDefinitions([{ kind: "npc", id: 1, baseId: 1, fields: {} }]));
  assert.equal(CacheDefinitions.getNpc(50000).name, "Custom goblin");
  CacheDefinitions.registerCustomDefinitions([]);
  assert.deepEqual(CacheDefinitions.getCounts(), counts);
});

test("manager NPC recolours and damage stay on the new ID, leaving its cache base unchanged", () => {
  let base;
  for (let id = 0; id < CacheDefinitions.getBaseCounts().npcs; id++) {
    const candidate = CacheDefinitions.getNpc(id);
    if (candidate?.recolorFrom?.length && candidate.recolorTo?.length === candidate.recolorFrom.length) {
      base = candidate;
      break;
    }
  }
  assert.ok(base, "the real cache has an NPC with built-in recolours");
  const originalFrom = [...base.recolorFrom], originalTo = [...base.recolorTo];
  const color = base.recolorTo[0];
  const newColor = (color + 1) & 65535;
  const composedTo = originalTo.map((value) => value === color ? newColor : value);
  const document = {
    version: 1,
    rows: [{ kind: "npc", id: 50000, baseId: base.id, fields: {
      name: "Custom colour test", recolorFrom: originalFrom, recolorTo: composedTo,
    } }],
  };
  assert.deepEqual(Document.check(core, document), { ok: true, problems: [] });
  try {
    CacheDefinitions.registerCustomDefinitions(document.rows);
    const custom = CacheDefinitions.getNpc(50000);
    assert.equal(custom.recolorTo[0], newColor);
    assert.equal(CacheDefinitions.getNpc(base.id), base);
    assert.deepEqual(base.recolorFrom, originalFrom);
    assert.deepEqual(base.recolorTo, originalTo);
    const baseCombat = NpcDefinition.forId(base.id);
    const originalMaxHit = baseCombat.getMaxHit(), originalStyle = baseCombat.getAttackType();
    const customCombat = NpcDefinition.forId(50000);
    const warnings = [];
    const warn = console.warn;
    console.warn = (line) => warnings.push(String(line));
    try {
      NpcDefinitionLoader.applyCustomCombat(50000, customCombat, { maxHit: 37, attackType: "fire" });
    } finally {
      console.warn = warn;
    }
    assert.equal(customCombat.getMaxHit(), 37);
    assert.equal(customCombat.getAttackType(), CombatType.MELEE);
    // An element is no combat style: accepted, but the load says it attacks in melee.
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /custom npc 50000: attackType "fire" .*attacks in melee/);
    for (const style of ["crush", "magic", "ranged"]) {
      console.warn = (line) => warnings.push(String(line));
      try {
        NpcDefinitionLoader.applyCustomCombat(50000, customCombat, { attackType: style });
      } finally {
        console.warn = warn;
      }
      // The melee defence its hits roll against follows the custom style too.
      assert.equal(customCombat.getMeleeAttackStyle(), style === "crush" ? "crush" : "");
    }
    assert.equal(warnings.length, 1, "a real combat style loads quietly");
    assert.equal(baseCombat.getMaxHit(), originalMaxHit);
    assert.equal(baseCombat.getAttackType(), originalStyle);
  } finally {
    CacheDefinitions.registerCustomDefinitions([]);
    NpcDefinition.invalidateCache(50000);
  }
});

test("NPC recolour swaps and chains are rejected before the client applies them sequentially", () => {
  const row = { kind: "npc", id: 50000, baseId: 1, fields: { recolorFrom: [1234, 4321], recolorTo: [4321, 1234] } };
  assert.match(Document.check(core, { rows: [row] }).problems.join("; "), /earlier pair's result/);
  row.fields.recolorFrom = [918, 1234];
  row.fields.recolorTo = [1234, 7777];
  assert.match(Document.check(core, { rows: [row] }).problems.join("; "), /earlier pair's result/);
  row.fields.recolorFrom = [918, 1234];
  row.fields.recolorTo = [7777, 4321];
  assert.equal(Document.check(core, { rows: [row] }).ok, true);
});

test("item and loc recolour swaps and chains are rejected too: their model loaders apply pairs in order", () => {
  for (const kind of ["item", "loc"]) {
    const row = { kind, id: 50000, baseId: 1, fields: { recolorFrom: [1234, 4321], recolorTo: [4321, 1234] } };
    assert.match(Document.check(core, { rows: [row] }).problems.join("; "), new RegExp(`${kind} 50000: recolour pair 2 would recolour an earlier pair's result`));
    row.fields.recolorFrom = [918, 1234];
    row.fields.recolorTo = [1234, 7777];
    assert.match(Document.check(core, { rows: [row] }).problems.join("; "), /earlier pair's result/);
    row.fields.recolorFrom = [918, 1234];
    row.fields.recolorTo = [7777, 4321];
    assert.doesNotMatch(Document.check(core, { rows: [row] }).problems.join("; "), /earlier pair's result/);
  }
});

test("a cache item or loc whose own recolours chain still passes as a copy of its base", () => {
  for (const [kind, count, get] of [["item", "items", "getItem"], ["loc", "objects", "getObject"]]) {
    const total = CacheDefinitions.getBaseCounts()[count];
    let base;
    for (let id = 0; id < total && !base; id++) {
      const type = CacheDefinitions[get](id);
      const from = type?.recolorFrom, to = type?.recolorTo;
      if (!from || !to || from.length !== to.length) continue;
      for (let i = 0; i < from.length && !base; i++) for (let j = 0; j < i; j++) if (from[j] !== to[j] && to[j] === from[i]) { base = type; break; }
    }
    assert.ok(base, `the cache has a ${kind} with chained recolours`);
    const row = { kind, id: 50000, baseId: base.id, fields: { recolorFrom: [...base.recolorFrom], recolorTo: [...base.recolorTo] } };
    assert.doesNotMatch(Document.check(core, { rows: [row] }).problems.join("; "), /earlier pair's result/, `${kind} ${base.id}`);
  }
});

test("recolour values outside the client's 16-bit colour range are rejected", () => {
  for (const kind of ["npc", "item", "loc"]) {
    const row = { kind, id: 50000, baseId: 1, fields: { recolorFrom: [70000], recolorTo: [-5] } };
    assert.match(Document.check(core, { rows: [row] }).problems.join("; "), /between 0 and 65535/);
  }
});

test("malformed fields are refused before reaching the runtime", () => {
  const row = { kind: "npc", id: 50000, baseId: 1, fields: {} };
  for (const fields of [{ modelIds: "bad" }, { combatLevel: 1.5 }, { actions: [{}] }, { size: 0 }]) assert.ok(Document.audit(core, { ...row, fields }).length);
  const loc = { kind: "loc", id: Math.max(50000, CacheDefinitions.getBaseCounts().objects), baseId: 1, fields: { models: [[1, 2]], types: [10] } };
  assert.deepEqual(Document.audit(core, loc), []);
  assert.ok(Document.audit(core, { ...loc, fields: { models: [1, 2] } }).length);
});

test("login sends definitions and resets the client for an empty world", () => {
  let login;
  Catalog.register({ core, registerContentEndpoint() {}, onServerStartup() {}, onPlayerLogin(handler) { login = handler; } });
  const sent = [];
  const player = { getSession: () => ({}), getPacketSender: () => ({ sendContentData: (...args) => sent.push(args) }) };
  CacheDefinitions.registerCustomDefinitions([{ kind: "npc", id: 50000, baseId: 1, fields: { name: "Custom goblin" } }]);
  login({ player });
  assert.equal(sent[0][1][0].key, "customDefinitions");
  assert.equal(sent[0][1][0].rows[0].id, 50000);
  CacheDefinitions.registerCustomDefinitions([]);
  login({ player });
  assert.deepEqual(sent[1][1][0].rows, []);
});

test("login sends editor and plugin definitions even when their combined packet exceeds the limit", (t) => {
  const root = scratchRoot();
  t.after(() => {
    CacheDefinitions.registerCustomDefinitions([]);
    CacheDefinitions.registerCustomDefinitions([], "test-plugin");
    fs.rmSync(root, { recursive: true, force: true });
  });
  const noise = (prefix, count) => Array.from({ length: count }, (_, index) =>
    createHash("sha256").update(`${prefix}${index}`).digest("hex")).join("");
  const { npcs, objects } = CacheDefinitions.getBaseCounts();
  const editor = { kind: "loc", id: Math.max(50000, objects), baseId: 1, fields: { desc: noise("editor", 1800) } };
  const plugin = { kind: "npc", id: Math.max(50000, npcs), baseId: 1, fields: { desc: noise("plugin", 400) } };
  let login;
  Catalog.register({ core, registerContentEndpoint() {}, onServerStartup() {}, onPlayerLogin(handler) { login = handler; } });
  CacheDefinitions.registerCustomDefinitions([plugin], "test-plugin");
  Document.save(core, root, { row: editor });
  assert.equal(Document.apply(core, root), 1);
  assert.throws(() => encodeContentData("server", [{ key: "customDefinitions", rows: [editor, plugin] }]), /exceeds short length/);

  const sent = [];
  const player = { getSession: () => ({}), getPacketSender: () => ({
    sendContentData(source, datasets) {
      const packet = encodeContentData(source, datasets);
      assert.equal(packet.readUInt16BE(1), packet.length - 3);
      sent.push(...datasets);
    },
  }) };
  login({ player });
  assert.deepEqual(sent, [
    { key: "customDefinitions", rows: [editor] },
    { key: "customDefinitionsAppend", rows: [plugin] },
  ]);
  assert.throws(() => CacheDefinitions.registerCustomDefinitions([
    { ...plugin, fields: { desc: noise("oversized", 2000) } },
  ], "test-plugin"), /test-plugin.*exceeds short length/);
  assert.deepEqual(CacheDefinitions.getCustomDefinitionDatasets(), sent, "oversized replacements preserve registered definitions");
});

test("model uploads avoid custom item IDs and refuse oversized packets before saving", () => {
  const root = scratchRoot();
  fs.writeFileSync(path.join(root, "data/definitions/custom-items.json"), JSON.stringify([{ models: { "1000000": "custom/1.dat" } }]));
  assert.equal(Assets.addAsset(root, { kind: "model", name: "new", data: modelBytes().toString("base64") }).asset.id, 1000001);
  const noise = require("node:crypto").randomBytes(100000); noise[noise.length - 2] = 255; noise[noise.length - 1] = 253;
  assert.throws(() => Assets.addAsset(root, { kind: "model", name: "large", data: noise.toString("base64") }), /budget/);
  assert.equal(Assets.assetsOf(root).length, 1);
});


test("original 317 DAT models are accepted without a version marker, truncated sections are rejected", () => {
  const bytes = Buffer.from([0,0,0,1,64,65,65,0,1, 0,3,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,3]);
  assert.equal(Assets.isCacheModel(bytes), true);
  const root = scratchRoot();
  assert.equal(Assets.addAsset(root, { kind: "model", name: "Legacy model", data: bytes.toString("base64") }).asset.size, bytes.length);
  assert.equal(Assets.isCacheModel(bytes.subarray(1)), false);
  const bad = Buffer.from(bytes); bad[bad.length - 13] = 2;
  assert.equal(Assets.isCacheModel(bad), false);
});

test("NPC morphs resolve custom targets through the overlay and detect cycles", () => {
  CacheDefinitions.registerCustomDefinitions([
    { kind: "npc", id: 50000, baseId: 1, fields: { transforms: [50001], transformVarbit: -1, transformVarp: -1 } },
    { kind: "npc", id: 50001, baseId: 1, fields: { name: "Morphed goblin", transforms: undefined } },
  ]);
  const vars = { getVarp: () => 0, getVarbit: () => 0 };
  assert.equal(CacheDefinitions.resolveNpc(50000, vars).id, 50001);
  assert.equal(CacheDefinitions.resolveNpc(50000, vars).name, "Morphed goblin");
  CacheDefinitions.registerCustomDefinitions([
    { kind: "npc", id: 50000, baseId: 1, fields: { transforms: [50001] } },
    { kind: "npc", id: 50001, baseId: 1, fields: { transforms: [50000] } },
  ]);
  assert.equal(CacheDefinitions.resolveNpc(50000, vars), undefined);
  CacheDefinitions.registerCustomDefinitions([]);
});

test("custom item pipelines refuse collisions in either registration order atomically", () => {
  const item = { id: 50000, baseItemId: 1, objType: { name: "Existing custom item" } };
  CacheDefinitions.registerCustomItems([item]);
  assert.ok(Document.audit(core, { kind: "item", id: 50000, baseId: 1, fields: { name: "collision" } }).some(problem => /custom-items/.test(problem)));
  assert.throws(() => CacheDefinitions.registerCustomDefinitions([{ kind: "item", id: 50000, baseId: 1, fields: { name: "collision" } }]), /custom-items/);
  assert.equal(CacheDefinitions.getItem(50000).name, "Existing custom item");
  CacheDefinitions.registerCustomItems([]);
  CacheDefinitions.registerCustomDefinitions([{ kind: "item", id: 50000, baseId: 1, fields: { name: "Overlay item" } }]);
  assert.throws(() => CacheDefinitions.registerCustomItems([item]), /custom definition/);
  assert.equal(CacheDefinitions.getCustomItems().length, 0);
  assert.equal(CacheDefinitions.getItem(50000).name, "Overlay item");
  CacheDefinitions.registerCustomDefinitions([]);
});

test("sequence inspection uses the current native decoder for every cache sequence", () => {
  for (let id = 0; id < CacheDefinitions.getSeqCount(); id++) {
    if (!CacheDefinitions.hasDefinition("seq", id)) continue;
    const seq = CacheDefinitions.getSeq(id);
    assert.deepEqual(Fields.readField("seq", seq, "frameDelays"), seq.frameLengths);
    assert.deepEqual(Fields.readField("seq", seq, "interleaveLeave"), seq.masks);
  }
});

test("optional tool endpoint combines plugins and returns an empty list without providers", () => {
  const Catalog = require("../plugins/tools/cache-editor/Catalog.CacheEditor.plugin");
  const endpoints = new Map(), providers = [];
  Catalog.register({ core, registerContentEndpoint: (name, handler) => endpoints.set(name, handler),
    onServerStartup() {}, onPlayerLogin() {}, emitCustomEvent(name, event) {
      assert.equal(name, "cache-editor:tools");
      for (const provider of providers) provider(event);
    } });
  const endpoint = endpoints.get("cache-editor-tools");
  assert.deepEqual(endpoint({}), { tools: [] });
  providers.push(event => event.tools.push({ id: "alpha", label: "Alpha", url: "http://localhost:3890" }));
  providers.push(event => event.tools.push({ id: "beta", label: "Beta", url: "http://localhost:3891" }));
  assert.deepEqual(endpoint({}).tools.map(tool => tool.id), ["alpha", "beta"]);
});

test("PNG sprites round-trip, deduplicate, replace and map to bounded crown slots", () => {
  const { PNG } = require("pngjs");
  const root = scratchRoot(), png = new PNG({ width: 2, height: 1 });
  png.data.set([255, 0, 0, 255, 0, 255, 0, 128]);
  const bytes = PNG.sync.write(png);
  const first = Assets.addAsset(root, { kind: "sprite", name: "Supporter crown", data: bytes.toString("base64") });
  assert.equal(first.asset.id, 2000000);
  assert.equal(first.asset.width, 2);
  assert.ok(first.asset.file.endsWith(".png"));
  assert.equal(Assets.addAsset(root, { kind: "sprite", data: bytes.toString("base64") }).reused, true);
  const image = Assets.sprite(root, first.asset.id);
  assert.equal(image.png, bytes.toString("base64"));
  assert.deepEqual(Buffer.from(image.rgba, "base64"), png.data);
  const ranks = [{ crown: { kind: "sprite", id: first.asset.id } }];
  assert.equal(Assets.crownFrame(ranks, first.asset.id), 128);
  assert.deepEqual(Assets.customModIcons(root, ranks), [{ frame: 128, width: 2, height: 1, rgba: png.data.toString("base64") }]);
  png.data[0] = 50;
  const replacement = Assets.addAsset(root, { kind: "sprite", replace: first.asset.id, data: PNG.sync.write(png).toString("base64") });
  assert.equal(replacement.asset.id, first.asset.id);
  assert.equal(replacement.asset.name, first.asset.name);
  assert.notEqual(replacement.asset.hash, first.asset.hash);
  assert.equal(Assets.assetsOf(root).length, 1);
  assert.throws(() => Assets.customModIcons(root, [{ crown: { kind: "sprite", id: 2000001 } }]), /does not exist/);
  const large = PNG.sync.write(new PNG({ width: 33, height: 1 }));
  const big = Assets.addAsset(root, { kind: "sprite", data: large.toString("base64") });
  assert.throws(() => Assets.customModIcons(root, [{ crown: { kind: "sprite", id: big.asset.id } }]), /32 by 32/);
  const corrupt = Buffer.from(bytes); corrupt[corrupt.length - 1] ^= 1;
  assert.throws(() => Assets.decodeSprite(corrupt), /could not be decoded/);
  const oversized = Buffer.from(bytes); oversized.writeUInt32BE(513, 16);
  assert.throws(() => Assets.decodeSprite(oversized), /512 pixels/);
});

test("PNG sprites reject repeated headers, bad chunk boundaries and oversized inflation", () => {
  const { PNG } = require("pngjs");
  const { deflateSync } = require("node:zlib");
  const { crc32 } = require("pngjs/lib/crc");
  const small = PNG.sync.write(new PNG({ width: 1, height: 1 }));
  const large = PNG.sync.write(new PNG({ width: 513, height: 1 }));
  const repeated = Buffer.concat([small.subarray(0, 33), large.subarray(8)]);
  assert.throws(() => Assets.decodeSprite(repeated), /could not be decoded/);
  const truncated = Buffer.from(small); truncated.writeUInt32BE(0xffffffff, 33);
  assert.throws(() => Assets.decodeSprite(truncated), /could not be decoded/);
  assert.throws(() => Assets.decodeSprite(Buffer.concat([small, Buffer.from([0])])), /could not be decoded/);
  const badHeaderLength = Buffer.from(small); badHeaderLength.writeUInt32BE(14, 8);
  assert.throws(() => Assets.decodeSprite(badHeaderLength), /could not be decoded/);
  const chunk = (type, data) => {
    const output = Buffer.alloc(data.length + 12);
    output.writeUInt32BE(data.length); output.write(type, 4);
    data.copy(output, 8); output.writeInt32BE(crc32(output.subarray(4, output.length - 4)), output.length - 4);
    return output;
  };
  const header = Buffer.from(small.subarray(16, 29)); header[12] = 1; // Adam7 path formerly inflated without a cap.
  const interlaced = Buffer.from(small); interlaced[28] = 1;
  interlaced.writeInt32BE(crc32(interlaced.subarray(12, 29)), 29);
  assert.equal(Assets.decodeSprite(interlaced).width, 1, "bounded decoding still accepts Adam7 PNGs");
  const bomb = Buffer.concat([small.subarray(0, 8), chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.alloc(1024 * 1024))), chunk("IEND", Buffer.alloc(0))]);
  assert.throws(() => Assets.decodeSprite(bomb), /could not be decoded/);
});
