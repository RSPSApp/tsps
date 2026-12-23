"use strict";
// Run: node --test tests/bot-scripts-sdk-calls.test.cjs
//
// A static check of every `sdk` call in every bot script file (plugins/bots/bot-scripts/): a chain must be
//   sdk.client.<read|queries|write|actions>.<method>   with <method> listed in API.md under that group,
//   sdk.data.<cache|db|server>.<name>                  with <name> listed in API.md under that bucket (or a flat sdk.data entry),
//   sdk.llm.<anything>                                 the plan's grant (feature-detected by the script).
// Nothing else: no sdk.admin, sdk.plan, sdk.server, no old top-level paths, no made-up method. Aliases count too: `S` (the
// house name for a script's sdk), any `const X = sdk` / `ctx.sdk`, `const read = sdk.client.read`, `const { read } = sdk.client`
// and `const { client } = sdk` are followed. A last test feeds the checker a deliberately wrong call and expects it caught.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const SERVER = path.join(__dirname, "..");
const SCRIPTS = path.join(SERVER, "plugins", "bots", "bot-scripts");
const API = fs.readFileSync(path.join(SERVER, "plugins", "player-sdk", "API.md"), "utf8");

const GROUPS = ["read", "queries", "write", "actions"];
const BUCKETS = ["cache", "db", "server"];

/** The methods API.md lists, per client group and per data bucket. */
function documented() {
  const client = Object.fromEntries(GROUPS.map((group) => [group, new Set()]));
  for (const [, group, name] of API.matchAll(/^\| `(?:async )?sdk\.client\.(read|queries|write|actions)\.(\w+)/gm)) client[group].add(name);
  const data = Object.fromEntries(BUCKETS.map((bucket) => [bucket, new Set()]));
  for (const [, bucket, name] of API.matchAll(/^\| `sdk\.data\.(cache|db|server)\.(\w+)/gm)) data[bucket].add(name);
  // The flat sdk.data entries the data section lists as "The entry `sdk.data.<name>`".
  const flat = new Set([...API.matchAll(/The entry `sdk\.data\.(\w+)`/g)].map((match) => match[1]));
  return { client, data, flat };
}

/** Source without comments and string literals (a "sdk.x" in a message is not a call). */
function code(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:\\])\/\/.*$/gm, "$1")
    .replace(/`(?:\\[\s\S]|[^`\\])*`/g, "``")
    .replace(/"(?:\\.|[^"\\\n])*"/g, '""')
    .replace(/'(?:\\.|[^'\\\n])*'/g, "''");
}

const ID = "[A-Za-z_$][\\w$]*";

/** Every bad sdk chain in one file's source: [{ line, chain, why }]. */
function check(source, docs = documented()) {
  const src = code(source);
  // Aliases: names that stand for sdk, sdk.client or one client group.
  const sdkNames = new Set(["sdk", "S"]);
  const clientNames = new Set();
  const groupNames = new Map();
  const sdkRef = () => `(?:ctx\\.)?(?:${[...sdkNames].join("|")})`;
  for (let pass = 0; pass < 3; pass++) {
    for (const [, name] of src.matchAll(new RegExp(`\\b(?:const|let|var)\\s+(${ID})\\s*=\\s*${sdkRef()}\\s*[;,\\n)]`, "g"))) sdkNames.add(name);
    for (const [, name] of src.matchAll(new RegExp(`\\b(?:const|let|var)\\s+(${ID})\\s*=\\s*${sdkRef()}\\.client\\s*[;,\\n)]`, "g"))) clientNames.add(name);
    for (const [, name, group] of src.matchAll(new RegExp(`\\b(?:const|let|var)\\s+(${ID})\\s*=\\s*${sdkRef()}\\.client\\.(${ID})\\s*[;,\\n)]`, "g"))) groupNames.set(name, group);
    for (const [, body] of src.matchAll(new RegExp(`\\b(?:const|let|var)\\s*\\{([^}]*)\\}\\s*=\\s*${sdkRef()}\\s*[;,\\n)]`, "g"))) {
      for (const part of body.split(",")) {
        const [key, as = key] = part.split(":").map((s) => s.trim());
        if (key === "client" && as) clientNames.add(as);
      }
    }
    for (const [, body] of src.matchAll(new RegExp(`\\b(?:const|let|var)\\s*\\{([^}]*)\\}\\s*=\\s*(?:${sdkRef()}\\.client${clientNames.size ? `|${[...clientNames].join("|")}` : ""})\\s*[;,\\n)]`, "g"))) {
      for (const part of body.split(",")) {
        const [key, as = key] = part.split(":").map((s) => s.trim());
        if (key) groupNames.set(as, key);
      }
    }
  }
  const bad = [];
  const lineOf = (index) => src.slice(0, index).split("\n").length;
  const report = (index, chain, why) => bad.push({ line: lineOf(index), chain, why });
  const notMember = "(?<![\\w$.])";
  // Chains on an sdk name.
  for (const match of src.matchAll(new RegExp(`${notMember}(?:ctx\\.)?(${[...sdkNames].join("|")})((?:\\??\\.${ID})+)`, "g"))) {
    const parts = match[2].replace(/\?/g, "").split(".").slice(1);
    const chain = `${match[1]}.${parts.join(".")}`;
    const [top, second, third] = parts;
    if (top === "llm") continue;
    if (top === "data") {
      if (second === undefined) continue; // sdk.data handed on whole
      if (BUCKETS.includes(second)) {
        if (third !== undefined && !docs.data[second].has(third)) report(match.index, chain, `sdk.data.${second}.${third} is not in API.md`);
      } else if (!docs.flat.has(second)) report(match.index, chain, `sdk.data.${second} is not a data bucket or entry`);
      continue;
    }
    if (top === "client") {
      if (second === undefined) continue; // sdk.client handed on whole
      if (!GROUPS.includes(second)) { report(match.index, chain, `sdk.client.${second} is not a client group`); continue; }
      if (third !== undefined && !docs.client[second].has(third)) report(match.index, chain, `sdk.client.${second}.${third} is not in API.md`);
      continue;
    }
    report(match.index, chain, `sdk.${top} is not sdk.client, sdk.data or sdk.llm`);
  }
  // Chains on a sdk.client alias.
  if (clientNames.size) {
    for (const match of src.matchAll(new RegExp(`${notMember}(${[...clientNames].join("|")})\\.(${ID})(?:\\.(${ID}))?`, "g"))) {
      const [, name, group, method] = match;
      if (!GROUPS.includes(group)) report(match.index, `${name}.${group}`, `${group} is not a client group`);
      else if (method !== undefined && !docs.client[group].has(method)) report(match.index, `${name}.${group}.${method}`, `sdk.client.${group}.${method} is not in API.md`);
    }
  }
  // Chains on a group alias.
  for (const [name, group] of groupNames) {
    if (!GROUPS.includes(group)) { bad.push({ line: 0, chain: name, why: `${group} is not a client group` }); continue; }
    for (const match of src.matchAll(new RegExp(`${notMember}${name.replace(/\$/g, "\\$")}\\.(${ID})`, "g"))) {
      if (!docs.client[group].has(match[1])) report(match.index, `${name}.${match[1]}`, `sdk.client.${group}.${match[1]} is not in API.md`);
    }
  }
  return bad;
}

function filesUnder(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return filesUnder(full);
    return /\.c?js$/.test(entry.name) ? [full] : [];
  });
}

test("API.md lists methods in every client group and data bucket (the checker reads them from there)", () => {
  const docs = documented();
  for (const group of GROUPS) assert.ok(docs.client[group].size > 5, `sdk.client.${group}`);
  for (const bucket of BUCKETS) assert.ok(docs.data[bucket].size > 0, `sdk.data.${bucket}`);
});

test("every sdk call in a bot script is sdk.client.<group>.<method> from API.md, sdk.data or sdk.llm", () => {
  const docs = documented();
  const offenders = [];
  for (const file of filesUnder(SCRIPTS)) {
    for (const { line, chain, why } of check(fs.readFileSync(file, "utf8"), docs)) offenders.push(`${path.relative(SCRIPTS, file)}:${line}: ${chain}: ${why}`);
  }
  assert.deepEqual(offenders, []);
});

test("the checker catches a deliberately wrong call, through every kind of alias", () => {
  const wrong = [
    "sdk.client.read.notAMethod(h);",
    "S.client.queries.location(h);", // location is a read, not a query
    "sdk.admin.setup(p, {});",
    "sdk.read.location(h);",
    "ctx.sdk.plan.deploy({});",
    "sdk.data.nowhere.thing();",
    "const read = sdk.client.read; read.madeUp();",
    "const { queries } = sdk.client; queries.inventory(h);",
    "const { client } = sdk; client.write.teleportAnywhere();",
    "const brain = ctx.sdk; brain.server.anything();",
  ];
  for (const source of wrong) assert.ok(check(source).length > 0, `not caught: ${source}`);
  const right = [
    "sdk.client.read.location(h);",
    "S.client.write.say('hi');",
    "const read = sdk.client.read; read.inventory(h);",
    "const { queries } = sdk.client; queries.canAttack(h);",
    "sdk.data.server.isFood(1); sdk.data.isFood(1);",
    "sdk.llm?.ask('x');",
    "log('sdk.admin in a string is not a call');",
    "// sdk.admin in a comment is not a call",
  ];
  for (const source of right) assert.deepEqual(check(source), [], source);
});

module.exports = { check };
