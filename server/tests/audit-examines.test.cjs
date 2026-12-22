// Run after `yarn build`: node --test tests/audit-examines.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");

test("the audit filters noted and placeholder variants by default", async () => {
  const { auditExamines } = await import("../scripts/audit-examines.mjs");
  const items = [
    { id: 0, name: "Ordinary", examine: "" },
    { id: 1, name: "Noted", examine: "", noteTemplate: 799, placeholderTemplate: -1 },
    { id: 2, name: "Placeholder", examine: "", noteTemplate: -1, placeholderTemplate: 1 },
    { id: 3, name: "Has text", examine: "Text.", noteTemplate: -1, placeholderTemplate: -1 },
    { id: 4, name: "null", examine: "", noteTemplate: -1, placeholderTemplate: -1 },
  ];
  const objects = [
    { id: 0, name: "Door", desc: null, actions: [null, null, null, null, null] },
    { id: 1, name: "Tree", desc: null, actions: ["Chop down"] },
  ];
  const npcs = [
    { id: 0, name: "Man", desc: null, actions: ["Attack"] },
    { id: 1, name: "Woman", desc: null, actions: ["Talk-to"] },
  ];
  const cache = {
    getItem: (id) => items[id],
    getObject: (id) => objects[id],
    getNpc: (id) => npcs[id],
  };
  const base = {
    counts: { items: items.length, objects: objects.length, npcs: npcs.length },
    cache,
    examines: { objects: { "1": "A tree." }, npcs: { "1": "A woman." }, monsters: {} },
  };

  const filtered = auditExamines(base);
  assert.deepEqual(filtered.items.missing.map((row) => row.id), [0]);
  assert.equal(filtered.items.excludedNoted, 1);
  assert.equal(filtered.items.excludedPlaceholders, 1);
  assert.deepEqual(filtered.objects.missing.map((row) => row.id), [0]);
  assert.deepEqual(filtered.npcs.missing.map((row) => row.id), [0]);
  assert.equal(filtered.npcs.missing[0].attackable, true);

  const all = auditExamines({ ...base, includeNoted: true, includePlaceholders: true });
  assert.deepEqual(all.items.missing.map((row) => row.id), [0, 1, 2]);
  assert.deepEqual(all.items.missing.map((row) => row.kind), ["normal", "noted", "placeholder"]);
});

test("--without-gaps reports the IDs needed by the osrsreboxed generator", (t) => {
  const { execFileSync } = require("node:child_process");
  const fs = require("node:fs");
  const path = require("node:path");
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "examine-audit-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, "baseline.json");
  execFileSync(process.execPath, [require.resolve("../scripts/audit-examines.mjs"), "--without-gaps", "--out", out]);
  const audit = JSON.parse(fs.readFileSync(out, "utf8"));
  assert.equal(audit.withoutGaps, true);
  for (const kind of ["object", "npc"]) {
    const gaps = require(`../data/definitions/${kind}-examine-gaps.json`);
    const missing = new Set(audit[kind + "s"].missing.map((row) => row.id));
    for (const id of Object.keys(gaps)) assert.ok(missing.has(Number(id)), `${kind} ${id}`);
  }
});
