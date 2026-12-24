// Run: node --test tests/addins-engine.test.cjs (needs no build and no cache)
//
// The addin engine (addins/engine) on a small copy of a repository: every level per file type, clashes, updates of main, and that
// nothing of main changes on disk. What changes node:fs runs in a process of its own.
"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test, after } = require("node:test");

const ENGINE = path.resolve(__dirname, "../../addins/engine");
const { makePlan } = require(path.join(ENGINE, "plan.cjs"));
const Code = require(path.join(ENGINE, "code.cjs"));
const { lock } = require(path.join(ENGINE, "lock.cjs"));

const made = [];
after(() => made.forEach((folder) => fs.rmSync(folder, { recursive: true, force: true })));

const MAIN = {
  "server/plugins/Chest.plugin.js": `"use strict";
const { double } = require("./Helper");
const PRICE = 10, NAME = "chest";
function roll(count) { return Array.from({ length: count }, () => PRICE); }
const open = (count) => roll(count).map(double);
class Lock { static kind = "iron"; static make() { return new Lock(); } turn(times) { return this.name(times); } name(times) { return NAME + times; } get open() { return false; } }
module.exports = { name: "Chest", register(api) { api.push("main"); }, open, Lock, label: () => NAME };
`,
  "server/plugins/Helper.js": "module.exports = { double: (value) => value * 2 };\n",
  "server/plugins/Old.plugin.js": "module.exports = { name: \"Old\" };\n",
  "server/plugins/words/words.txt": "one\ntwo\nthree\n",
  "server/plugins/bots/plans/mine.json": "{ \"id\": \"mine\", \"rows\": [1] }\n",
  "server/data/definitions/shops.json": JSON.stringify([{ id: 1, name: "General", stock: [{ id: 5, amount: 1 }, { id: 6, amount: 2 }] }, { id: 2, name: "Swords", stock: [] }]),
  "server/data/definitions/spawns.json": JSON.stringify([{ id: 7, at: { x: 1, y: 1 } }, { id: 7, at: { x: 2, y: 2 } }]),
  "server/data/definitions/settings.json": JSON.stringify({ speed: 1, deep: { a: 1, b: 2 }, list: [1, 2] }),
  "server/src/main/typescript/elvarg/Skill.ts": `export class Skill { static VALUES: string[] = ["attack"]; static COUNT = Skill.VALUES.length; static values() { return Skill.VALUES; } }
export const LIMIT = 99;
export function level(xp: number): number { return Math.min(LIMIT, xp); }
`,
  "server/dist/Skill.js": `"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LIMIT = exports.Skill = void 0;
exports.level = level;
class Skill { static values() { return Skill.VALUES; } }
exports.Skill = Skill;
Skill.VALUES = ["attack"];
Skill.COUNT = Skill.VALUES.length;
exports.LIMIT = 99;
function level(xp) { return Math.min(exports.LIMIT, xp); }
`,
};
const manifest = (name, extra = {}) => JSON.stringify({ name, version: "1.0.0", ...extra });

/** A repository with these addins: { name: { path: content } }. */
function repository(addins, installedFiles = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "tsps-addins-")));
  made.push(root);
  const write = (relative, content) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content));
  };
  for (const [relative, content] of Object.entries(MAIN)) write(relative, content);
  fs.mkdirSync(path.join(root, "addins/installed"), { recursive: true });
  for (const [name, files] of Object.entries(addins)) {
    for (const [relative, content] of Object.entries({ "addin.json": manifest(name), ...files })) write(`addins/installed/${name}/${relative}`, content);
  }
  for (const [relative, content] of Object.entries(installedFiles)) write(`addins/installed/${relative}`, content);
  return { root, write, plan: () => makePlan(root), read: (relative) => fs.readFileSync(path.join(root, relative), "utf8") };
}
const combined = (plan, target) => JSON.parse(fs.readFileSync(plan.reads.get(target), "utf8"));
const off = (plan, name) => plan.addins.find((addin) => addin.name === name).reason;

/** Runs `code` in a process with the addins on; `out(value)` is what it returns. */
function run({ root }, code) {
  const script = `const api = require(${JSON.stringify(path.join(ENGINE, "start.cjs"))}); const errors = [];
const engine = api.start({ root: ${JSON.stringify(root)}, log: { info() {}, warn(m) { errors.push(m); }, error(m) { errors.push(m); } } });
const fs = require("fs"), path = require("path"); const at = (file) => path.join(${JSON.stringify(root)}, file);
const out = (value) => require("node:process").stdout.write(JSON.stringify(value));
${code}`;
  return JSON.parse(execFileSync(process.execPath, ["-e", script], { encoding: "utf8", cwd: path.join(root, "server"), stdio: ["ignore", "pipe", "pipe"] }));
}

test("extended code: methods, values, private names, class members, exports and main.super", () => {
  const repo = repository({ better: {
    "server/plugins/Chest.plugin.extend.js": `const { bonus } = require("./BetterHelper");
module.exports = (main) => ({
  roll(count) { return [...main.super.roll(count), bonus(main.NAME.length)]; },
  get PRICE() { return main.super.PRICE + 1; },
  "Lock.name"(times) { return "better " + main.super["Lock.name"].call(this, times); },
  "Lock.open"() { return true; },
  "Lock.make"() { const made = main.super["Lock.make"](); made.mine = true; return made; },
  get "Lock.kind"() { return main.super["Lock.kind"] + "+"; },
  "exports.register"(api) { main.super["exports.register"](api); api.push("addin"); },
});`,
    "server/plugins/BetterHelper.js": "const { double } = require(\"./Helper\"); module.exports = { bonus: (value) => double(value) };\n",
  } });
  const before = repo.read("server/plugins/Chest.plugin.js");
  const result = run(repo, `const chest = require(at("server/plugins/Chest.plugin.js")); const calls = []; chest.register(calls); const lock = chest.Lock.make();
    out({ open: chest.open(2), calls, turn: lock.turn(3), isOpen: lock.open, mine: lock.mine, kind: chest.Lock.kind, label: chest.label(), errors });`);
  assert.deepEqual(result, { open: [22, 22, 20], calls: ["main", "addin"], turn: "better chest3", isOpen: true, mine: true, kind: "iron+", label: "chest", errors: [] });
  assert.equal(repo.read("server/plugins/Chest.plugin.js"), before);
});

test("engine TypeScript: extended and added files run in place of the compiled ones", () => {
  const repo = repository({ skill: {
    "server/src/main/typescript/elvarg/Skill.extend.ts": `import { NAME } from "./Extra";
export default (main: any) => ({ get "Skill.VALUES"(): string[] { return [...main.super["Skill.VALUES"], NAME]; }, get LIMIT(): number { return 120; }, level(xp: number): number { return main.super.level(xp) + 1; } });`,
    "server/src/main/typescript/elvarg/Extra.ts": "export const NAME: string = \"summoning\";\n",
  } });
  assert.deepEqual(run(repo, `const { Skill, LIMIT, level } = require(at("server/dist/Skill.js")); out([Skill.values(), Skill.COUNT, LIMIT, level(500), require(at("server/src/main/typescript/elvarg/Extra")).NAME, errors]);`),
    [["attack", "summoning"], 2, 120, 121, "summoning", []]);
});

test("main's TypeScript isn't found in place of its compiled file", () => {
  const repo = repository({ any: { "server/src/main/typescript/elvarg/Extra.ts": "export const A: number = 1;\n" } });
  assert.deepEqual(run(repo, `const found = (file) => { try { return path.basename(require.resolve(at(file))); } catch (error) { return error.code; } };
    out([found("server/src/main/typescript/elvarg/Skill"), found("server/src/main/typescript/elvarg/Extra"), require(at("server/src/main/typescript/elvarg/Extra")).A]);`), ["MODULE_NOT_FOUND", "Extra.js", 1]);
});

test("whole files: added ones are listed, read and required in main's place; replaced and turned-off ones too", () => {
  const repo = repository({ whole: {
    "addin.json": manifest("whole", { turnOff: ["server/plugins/Old.plugin.js"] }),
    "server/plugins/New.plugin.js": "module.exports = { name: \"New\", here: require(\"path\").basename(__dirname), data: JSON.parse(require(\"fs\").readFileSync(require(\"path\").join(__dirname, \"mine/data.json\"))) };\n",
    "server/plugins/mine/data.json": "{ \"a\": 1 }",
    "server/plugins/Chest.plugin.replace.js": "const main = require(\"./Chest.plugin.original\"); module.exports = { name: \"Replaced\", label: () => \"new \" + main.label() };\n",
    "server/plugins/bots/plans/extra.json": "{ \"id\": \"extra\" }",
  } });
  const result = run(repo, `const list = (folder) => fs.readdirSync(at(folder), { withFileTypes: true }).map((entry) => entry.name + (entry.isDirectory() ? "/" : ""));
    out({ plugins: list("server/plugins"), plans: list("server/plugins/bots/plans"), inside: fs.readdirSync(at("server/plugins/mine")), deep: fs.readdirSync(at("server/plugins"), { recursive: true }).length,
      made: require(at("server/plugins/New.plugin")), chest: require(at("server/plugins/Chest.plugin")).label(), old: require(at("server/plugins/Old.plugin.js")),
      exists: fs.existsSync(at("server/plugins/mine/data.json")), isFolder: fs.statSync(at("server/plugins/mine")).isDirectory(), errors });`);
  assert.deepEqual(result.plugins, ["Chest.plugin.js", "Helper.js", "New.plugin.js", "bots/", "mine/", "words/"]);
  assert.deepEqual(result.plans, ["extra.json", "mine.json"]);
  assert.deepEqual([result.inside, result.deep], [["data.json"], 11]);
  assert.deepEqual(result.made, { name: "New", here: "plugins", data: { a: 1 } });
  assert.deepEqual([result.chest, result.old, result.exists, result.isFolder, result.errors], ["new chest", {}, true, true, []]);
});

test("a file that an addin changes can't be written, so nothing of an addin ends up in main", () => {
  const repo = repository({ shop: { "server/data/definitions/shops.extend.json": { change: { 1: { name: "Mine" } } } } });
  const before = repo.read("server/data/definitions/shops.json");
  const result = run(repo, `const file = at("server/data/definitions/shops.json"); const refused = (write) => { try { write(); return "written"; } catch (error) { return error.code; } };
    fs.writeFileSync(at("server/data/definitions/other.json"), "{}");
    out([JSON.parse(fs.readFileSync(file))[0].name, refused(() => fs.writeFileSync(file, "x")), refused(() => fs.renameSync(at("server/data/definitions/other.json"), file)), refused(() => fs.openSync(file, "w")), require(file)[0].name]);`);
  assert.deepEqual(result, ["Mine", "EADDIN", "EADDIN", "EADDIN", "Mine"]);
  assert.equal(repo.read("server/data/definitions/shops.json"), before);
});

test("json: rows, nested lists, rows without an ID, objects; names become numbers that stay", () => {
  const repo = repository({ data: {
    "cache/items.json": [{ add: "data:sword", copyFrom: 1, fields: {} }],
    "server/data/definitions/shops.extend.json": { add: [{ id: "data:shop", stock: [{ id: "data:sword" }] }], change: { 1: { name: "New", stock: { add: [{ id: 9 }], change: { 5: { amount: 50 } }, remove: [6] } } }, remove: [2] },
    "server/data/definitions/spawns.extend.json": { add: [{ id: 8 }], change: [{ where: { id: 7, at: { x: 2 } }, set: { face: 1 } }], remove: [{ where: { id: 7, at: { x: 1 } } }] },
    "server/data/definitions/settings.extend.json": { add: { more: true }, change: { speed: 3, deep: { b: 5 } }, remove: ["list"] },
    "server/plugins/words/words.extend.txt": "- two\n+ four\n",
  } });
  const plan = repo.plan();
  assert.deepEqual(plan.problems, []);
  const shop = plan.ids.get("data:shop"), sword = plan.ids.get("data:sword");
  assert.deepEqual(combined(plan, "server/data/definitions/shops.json"), [{ id: 1, name: "New", stock: [{ id: 5, amount: 50 }, { id: 9 }] }, { id: shop, stock: [{ id: sword }] }]);
  assert.deepEqual(combined(plan, "server/data/definitions/spawns.json"), [{ id: 7, at: { x: 2, y: 2 }, face: 1 }, { id: 8 }]);
  assert.deepEqual(combined(plan, "server/data/definitions/settings.json"), { speed: 3, deep: { a: 1, b: 5 }, more: true });
  assert.equal(fs.readFileSync(plan.reads.get("server/plugins/words/words.txt"), "utf8"), "one\nthree\nfour\n");
  repo.write("addins/installed/another/addin.json", manifest("another"));
  repo.write("addins/installed/another/cache/items.json", [{ add: "another:axe", copyFrom: 1 }]);
  assert.equal(repo.plan().ids.get("data:sword"), sword);
});

test("two addins: different parts both work, the same part needs a choice, stacks run one after the other", () => {
  const price = (name, value, extra) => ({ "addin.json": manifest(name, extra), "server/plugins/Chest.plugin.extend.js": `module.exports = (main) => ({ get PRICE() { return main.super.PRICE + ${value}; } });` });
  const target = "server/plugins/Chest.plugin.js";
  const look = `out([require(at("${target}")).open(1), errors.filter((error) => error.includes("CLASH")).length]);`;
  assert.deepEqual(run(repository({ a: price("a", 1), b: price("b", 10) }), look), [[20], 1]);
  assert.deepEqual(run(repository({ a: price("a", 1), b: price("b", 10) }, { "config.json": { choices: { [`${target}#PRICE`]: "b" } } }), look), [[40], 0]);
  const stacks = { stacks: [`${target}#PRICE`] };
  assert.deepEqual(run(repository({ a: price("a", 1, stacks), b: price("b", 10, stacks) }), look), [[42], 0]);
  assert.deepEqual(run(repository({ a: price("a", 1), b: { "server/plugins/Chest.plugin.extend.js": "module.exports = (main) => ({ roll() { return [main.PRICE, 1]; } });" } }), look), [[22, 2], 0]);

  const shops = (change) => ({ "server/data/definitions/shops.extend.json": change });
  const both = repository({ a: shops({ change: { 1: { name: "A" } } }), b: shops({ change: { 1: { open: true }, 2: { name: "B" } } }) }).plan();
  assert.deepEqual(both.problems, []);
  assert.deepEqual(combined(both, "server/data/definitions/shops.json").map(({ name, open }) => [name, open]), [["A", true], ["B", undefined]]);
  // Removing a row clashes with a change of one of its fields.
  const gone = repository({ a: shops({ change: { 1: { name: "A" } } }), b: shops({ remove: [1] }) }).plan();
  assert.deepEqual(gone.problems.map((problem) => problem.level), ["clash"]);
  assert.equal(combined(gone, "server/data/definitions/shops.json")[0].name, "General");
  // The same new file twice.
  const twice = repository({ a: { "server/plugins/X.js": "" }, b: { "server/plugins/X.js": "" } }).plan();
  assert.deepEqual([twice.problems[0].level, twice.reads.size], ["clash", 0]);
});

test("cache rows: new IDs, changes per field, copies and turned-off rows", () => {
  const rows = (name, list) => ({ "cache/objects.json": list });
  const repo = repository({
    a: rows("a", [{ add: "a:door", copyFrom: 3, fields: { name: "Door" } }, { add: "a:open-door", copyFrom: "a:door", fields: { sizeX: 2 } }, { extend: 10, fields: { name: "A" } }]),
    b: rows("b", [{ extend: 10, fields: { sizeX: 3 } }, { turnOff: 11 }, { extend: 12, copyFrom: 3 }]),
  });
  const { rows: found, problems, ids } = repo.plan();
  assert.deepEqual(problems, []);
  assert.deepEqual(found.added.get("a"), [{ kind: "loc", id: ids.get("a:door"), baseId: 3, fields: { name: "Door" } }, { kind: "loc", id: ids.get("a:open-door"), baseId: 3, fields: { name: "Door", sizeX: 2 } }]);
  const changed = Object.fromEntries(found.changed.map((row) => [row.id, row]));
  assert.deepEqual(changed[10], { kind: "loc", id: 10, baseId: 10, fields: { name: "A", sizeX: 3 }, override: true });
  assert.deepEqual([changed[11].off, changed[11].fields.clipType, changed[12].baseId], [true, 0, 3]);
  const clash = repository({ a: rows("a", [{ extend: 10, fields: { name: "A" } }]), b: rows("b", [{ turnOff: 10 }]) }).plan();
  assert.deepEqual([clash.problems.map((problem) => problem.level), clash.rows.changed.filter((row) => row.off || Object.keys(row.fields).length)], [["clash"], []]);
});

test("an animation in one file is read as the files of an export", () => {
  const packed = (parts) => ({ "cache/animations/wave.json": JSON.stringify(Object.fromEntries(parts.map((part) => [part, Buffer.from(part).toString("base64")]))) });
  const repo = repository({ a: packed(["seq.dat", "framemap-5.dat", "frames/1-2.dat"]) });
  const [asset] = repo.plan().assets;
  const folder = `server/data/assets/${require(path.join(ENGINE, "start.cjs")).storeOf(asset)}`;
  const result = run(repo, `out([fs.readdirSync(at(${JSON.stringify(folder)})), fs.readFileSync(at(${JSON.stringify(`${folder}/frames/1-2.dat`)}), "utf8")]);`);
  assert.deepEqual(result, [["framemap-5.dat", "frames", "seq.dat"], "frames/1-2.dat"]);
  assert.match(repository({ a: packed(["../seq.dat"]) }).plan().problems[0].message, /isn't a file of an animation/);
});

test("an addin that doesn't fit is off as a whole, and says why", () => {
  const good = { "server/plugins/Fine.js": "module.exports = 1;\n" };
  const cases = {
    "missing-name": [{ ...good, "server/plugins/Chest.plugin.extend.js": "module.exports = (main) => ({ gone() {} });" }, /"gone" doesn't exist there/],
    "missing-row": [{ ...good, "server/data/definitions/shops.extend.json": { change: { 99: { name: "x" } } } }, /row "99" doesn't exist in main/],
    "missing-file": [{ ...good, "server/plugins/Nothing.extend.js": "module.exports = (main) => ({});" }, /main doesn't have this file/],
    "same-path": [{ ...good, "server/plugins/Helper.js": "" }, /main already has this file/],
    syntax: [{ ...good, "server/plugins/Bad.js": "const = 1;" }, /line 1/],
    saves: [{ ...good, "server/data/saves/x.json": "{}" }, /can't contain or change this/],
    version: [{ ...good, "addin.json": "{ \"name\": \"version\" }" }, /"version" must be/],
    needs: [{ ...good, "addin.json": manifest("needs", { needs: { other: "1.x" } }) }, /needs the addin "other", which isn't installed/],
    whole: [{ ...good, "server/plugins/Old.plugin.extend.png": "" }, /main doesn't have this file/],
    computed: [{ ...good, "server/plugins/Chest.plugin.extend.js": "module.exports = (main) => ({ ...main.super });" }, /write every changed name out/],
  };
  for (const [name, [files, reason]] of Object.entries(cases)) {
    const plan = repository({ [name]: files }).plan();
    assert.match(off(plan, name) ?? "on", reason, name);
    assert.equal(plan.reads.size, 0, `${name} leaves nothing on`);
  }
  // It takes the addins that need it along, and the others stay.
  const plan = repository({ base: { "server/plugins/Helper.js": "" }, top: { "addin.json": manifest("top", { needs: { base: "^1.0.0" } }), ...good }, other: { "server/plugins/Other.js": "" } }).plan();
  assert.match(off(plan, "top"), /"base", which is off/);
  assert.equal(off(plan, "other"), null);
});

test("an addin that can't run takes the ones that need it along, whatever their names; the rest runs", () => {
  // a needs b, b needs c, and c isn't there: a is checked before b is off.
  const plan = repository({
    a: { "addin.json": manifest("a", { needs: { b: "*" } }) }, b: { "addin.json": manifest("b", { needs: { c: "*" } }) },
    other: { "server/plugins/Own.js": "module.exports = 1;\n" },
  }).plan();
  assert.match(off(plan, "b"), /needs the addin "c", which isn't installed/);
  assert.match(off(plan, "a"), /needs the addin "b", which is off/);
  assert.equal(off(plan, "other"), null);
});

test("a replaced file that main doesn't have (any more) switches only that addin off", () => {
  const plan = repository({ gone: { "server/gone.replace.txt": "mine\n" }, other: { "server/plugins/Own.js": "module.exports = 1;\n" } }).plan();
  assert.match(off(plan, "gone"), /gone/);
  assert.equal(off(plan, "other"), null);
});

test("an addin that fails while it starts is off at the next start, until its files change", () => {
  const repo = repository({ bad: { "server/plugins/Bad.plugin.js": "throw new Error(\"no luck\");\n" }, good: { "server/plugins/Good.js": "module.exports = 1;\n" } });
  const load = `try { require(at("server/plugins/Bad.plugin.js")); out("loaded"); } catch (error) { out([error.message.split("\\n")[0], require(at("server/plugins/Good.js")), engine.failures.length]); }`;
  assert.deepEqual(run(repo, load), ["no luck", 1, 1]);
  assert.match(off(repo.plan(), "bad"), /failed at the last start \(no luck\)/);
  repo.write("addins/installed/bad/server/plugins/Bad.plugin.js", "module.exports = 2;\n");
  assert.equal(off(repo.plan(), "bad"), null);
});

test("a change in main is a warning until the addin is locked again; a removed part switches it off", () => {
  const repo = repository({ mine: { "server/plugins/Chest.plugin.extend.js": "module.exports = (main) => ({ roll() { return []; } });", "server/data/definitions/shops.extend.json": { change: { 1: { name: "x" } } } } });
  lock(repo.root, "mine");
  assert.deepEqual(repo.plan().problems, []);
  const chest = MAIN["server/plugins/Chest.plugin.js"];
  repo.write("server/plugins/Chest.plugin.js", chest.replace("PRICE = 10", "PRICE = 11"));
  assert.deepEqual(repo.plan().problems, [], "a part it doesn't touch");
  repo.write("server/plugins/Chest.plugin.js", chest.replace("() => PRICE", "() => PRICE + 1"));
  assert.deepEqual(repo.plan().problems.map(({ level, message }) => [level, /Chest\.plugin\.js#roll/.test(message)]), [["warning", true]]);
  lock(repo.root, "mine");
  assert.deepEqual(repo.plan().problems, []);
  repo.write("server/plugins/Chest.plugin.js", chest.replaceAll("roll", "rollAll"));
  assert.match(off(repo.plan(), "mine"), /"roll" doesn't exist there/);
});

test("a file that the owner changed in the map editor is reported: that version is used", () => {
  const repo = repository({ any: { "server/data/definitions/object-spawns.extend.json": "{ \"add\": [] }" } });
  repo.write("server/data/definitions/object-spawns.json", "[]");
  assert.deepEqual(repo.plan().problems, []);
  const layer = "server/data/map-edits/2026-01-01T00-00-00-000Z-aa";
  repo.write(`${layer}/manifest.json`, JSON.stringify([{ path: "definitions/object-spawns.json", exists: true }]));
  assert.match(repo.plan().problems[0].message, /object-spawns\.json was also changed in the map editor/);
});

test("bot scripts and plans are read again without a restart; the rest waits for one", () => {
  const repo = repository({ bots: { "server/plugins/bots/plans/one.json": "{ \"id\": \"one\" }" } });
  assert.deepEqual(run(repo, `const plans = () => fs.readdirSync(at("server/plugins/bots/plans")); const before = plans();
    fs.writeFileSync(at("addins/installed/bots/server/plugins/bots/plans/two.json"), "{}"); fs.writeFileSync(at("addins/installed/bots/server/plugins/Late.plugin.js"), "");
    fs.unlinkSync(at("addins/installed/bots/server/plugins/bots/plans/one.json")); engine.refresh(); out([before, plans(), fs.existsSync(at("server/plugins/Late.plugin.js"))]);`),
  [["mine.json", "one.json"], ["mine.json", "two.json"], false]);
});

test("without an addin nothing is loaded or changed", () => {
  const repo = repository({});
  assert.deepEqual(run(repo, `out([engine, Object.keys(require.cache).filter((file) => file.includes("engine")).length, fs.readFileSync === require("node:fs").readFileSync]);`), [null, 2, true]);
});

test("every top-level name of a client file can be extended in the source: TypeScript, JSX, default exports", () => {
  const source = `import React from "react";
export const COUNT: number = 2;
export default function Panel(props: { a: number }) { return <b>{props.a}</b>; }
export class Box<T> { static size = COUNT; read(): T | null { return null; } }
export enum Kind { A }
export type Shape = { a: number };
`;
  assert.deepEqual([...Code.parts(Code.parse(source, "Panel.tsx")).keys()], ["COUNT", "Panel", "Box", "Box.size", "Box.read", "Kind"]);
  const output = Code.rewrite(source, "Panel.tsx", ["COUNT", "Panel", "Box.size", "Box.read"], { ref: "__a", open: (live) => `const __a=make(${live});` });
  assert.equal(Code.syntaxError(output, "Panel.tsx"), null);
  assert.match(output, /COUNT: number = __a\.value\("COUNT", \(2\)\)/);
  assert.match(output, /Panel=__a\.fn\("Panel",Panel\);/);
  assert.equal(output.split("\n").length, source.split("\n").length, "lines keep their number");
});
