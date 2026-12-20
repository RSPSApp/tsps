"use strict";
// API.md says exactly who may call what: an access table with a row per namespace, a "Who" label on every method derived from its
// group, and a banner on each section (admin and plan say "never in a saved script"). Run: node --test tests/player-sdk-api-access.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
require("../dist/Server").Server.installProductionPathResolver();
const { render, OUT, WHO, BANNERS, planMethods, classified } = require("../scripts/player-sdk-api.cjs");

const text = fs.readFileSync(OUT, "utf8");
const section = (title) => {
  const start = text.indexOf(`\n## ${title}`);
  assert.ok(start >= 0, `API.md has no section "${title}"`);
  const end = text.indexOf("\n## ", start + 1);
  return text.slice(start, end < 0 ? undefined : end);
};
const SECTIONS = { read: "sdk.client.read.*", queries: "sdk.client.queries.*", write: "sdk.client.write.*", actions: "sdk.client.actions.*", admin: "sdk.admin", plan: "sdk.plan" };

test("API.md has the access table with a row for every namespace", () => {
  const table = section("Who may call what");
  for (const name of ["sdk.client.read", "sdk.client.queries", "sdk.client.write", "sdk.client.actions", "sdk.admin", "sdk.plan"]) {
    assert.ok(new RegExp(`^\\|[^\\n]*\`${name.replace(".", "\\.")}\``, "m").test(table), `no access-table row for ${name}`);
  }
  for (const column of ["Saved bot script", "Saved plan", "define_script", "execute_code"]) assert.ok(table.includes(column), `no column ${column}`);
});

test("every namespace has its own section with its who banner", () => {
  for (const group of ["read", "queries", "write", "actions"]) assert.ok(section(SECTIONS[group]).includes(BANNERS.client), `${group}: banner missing`);
  assert.ok(section("sdk.admin").includes(BANNERS.admin), "admin banner missing");
  assert.ok(BANNERS.admin.includes("Never in a saved script or plan") && BANNERS.admin.includes("execute_code"));
  assert.ok(section("sdk.plan").includes(BANNERS.plan), "plan banner missing");
  assert.ok(BANNERS.plan.includes("Never in a script"));
});

test("each method's label agrees with its group", () => {
  const { items } = classified();
  const expected = { read: "script + draft + MCP", queries: "script + draft + MCP", write: "script + draft + MCP", actions: "script + draft + MCP", admin: "MCP only", plan: "MCP only", data: "script + draft + plan + MCP", llm: "saved scripts on a bot the plan granted" };
  assert.deepEqual(WHO, expected);
  for (const group of ["read", "queries", "write", "actions"]) {
    const rows = section(SECTIONS[group]).split("\n").filter((line) => /^\| `/.test(line));
    assert.equal(rows.length, items.filter((item) => item.group === group).length, `${group}: a method has no row`);
    for (const row of rows) assert.equal(row.split(" | ")[1], WHO[group], `${group}: wrong label in ${row.slice(0, 60)}`);
  }
  for (const group of ["admin", "plan"]) {
    const rows = section(SECTIONS[group]).split("\n").filter((line) => /^\| `/.test(line));
    assert.ok(rows.length > 0, `${group} lists nothing`);
    for (const row of rows) assert.equal(row.split(" | ")[1], WHO[group], `${group}: wrong label in ${row.slice(0, 60)}`);
  }
  assert.equal(section("sdk.plan").split("\n").filter((line) => /^\| `/.test(line)).length, planMethods().length);
  const llmRows = section("sdk.llm").split("\n").filter((line) => /^\| `/.test(line));
  assert.deepEqual(llmRows.map((row) => row.split(" | ")[1]), ["saved scripts on a bot the plan granted", "saved scripts on a bot the plan granted", "saved scripts on a bot the plan granted"]);
});

test("an admin or plan method is never listed without its banner, and admin entries say what a script does instead", () => {
  for (const group of ["admin", "plan"]) {
    const body = section(SECTIONS[group]);
    assert.ok(body.indexOf("**Who:") > 0 && body.indexOf("**Who:") < body.indexOf("\n| `"), `${group}: the who banner must come before the first method`);
  }
  const admin = section("sdk.admin").split("\n").filter((line) => /^\| `/.test(line));
  for (const row of admin) assert.ok(row.split(" | ").length >= 4 && row.split(" | ")[3].trim().length > 3, `no "use instead" in ${row.slice(0, 50)}`);
});

test("API.md is the generator's output", () => {
  assert.equal(text, render());
});
