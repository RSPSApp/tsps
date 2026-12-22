"use strict";

// The Wiki's humans carry their main table as {{Human drop table}}; the import keeps it
// (osrsreboxed-db #204). Men and women drop Bones and roll a 128-slot main table.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const drops = require(path.join(__dirname, "../data/definitions/npc-drops.json"));

test("humans keep the shared human drop table", () => {
  for (const id of ["man", "woman", "al_kharid_warrior", "thief", "afflicted"]) {
    const table = drops.tables[id];
    assert.ok(table.entries.some((entry) => entry.name === "Bones" && entry.always), `${id} always drops Bones`);
    assert.ok(table.entries.some((entry) => entry.shared_table === "herb"), `${id} reaches the herb table`);
    assert.equal(table.main_max_roll, 128, id);
  }
  // The men in Lumbridge Castle.
  for (const npc of [3106, 3107, 3108]) assert.deepEqual(drops.npcs[npc].tables, ["man"]);
});
