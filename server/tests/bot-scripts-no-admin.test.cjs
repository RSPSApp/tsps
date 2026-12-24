"use strict";
// A saved script file and a saved plan never use sdk.admin or sdk.plan: admin is for prototyping over the agent MCP
// (execute_code, bot_plan op run, define_script drafts). Moving a draft into a script file is where admin use must go: a fact only
// the server knows reaches a shipped script as a plan parameter or through a game channel.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOTS = ["bot-scripts", "plans"].map((dir) => path.join(__dirname, "..", "plugins", "bots", dir));
const FORBIDDEN = /\bsdk\s*(?:\.\s*|\?\.\s*|\[\s*["'])(admin|plan)\b/;

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return files(full);
    return /\.(js|cjs|mjs|json)$/.test(entry.name) ? [full] : [];
  });
}

test("no saved script or plan references sdk.admin or sdk.plan", () => {
  const found = [];
  for (const root of ROOTS) {
    for (const file of files(root)) {
      fs.readFileSync(file, "utf8").split("\n").forEach((line, index) => {
        if (FORBIDDEN.test(line)) found.push(`${path.relative(path.join(__dirname, ".."), file)}:${index + 1}: ${line.trim()}`);
      });
    }
  }
  assert.deepEqual(found, [], "move the admin use to execute_code, or hand the fact in as a plan parameter / game channel");
});

test("the guard matches what it should", () => {
  for (const text of ["sdk.admin.setup()", "await sdk . plan.x", "sdk?.admin.read", 'sdk["admin"]']) assert.ok(FORBIDDEN.test(text), text);
  for (const text of ["sdk.client.read.admin", "sdk.client.queries.plan", "const planner = 1"]) assert.ok(!FORBIDDEN.test(text), text);
});
