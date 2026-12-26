"use strict";

// `yarn addin <command>` (addins/README.md).

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { ROOT, INSTALLED } = require("./start.cjs");

const HELP = `yarn addin <command>
  new <name>     a new addin in addins/installed/<name>
  list           every installed addin, whether it is on, and what a change in it needs
  check [name]   reads everything and says what is wrong, without starting the server; exit code 1 on a problem
  test [name]    check, then the addin's own tests (tests/*.test.cjs) with the addins on
  lock <name>    remembers which parts of main the addin was tested with, so a change there is reported`;

const fail = (message) => { console.error(message); process.exit(1); };
const planOf = () => require("./plan.cjs").makePlan(ROOT, { installed: INSTALLED });
const RESTARTS = { reload: "reload the bot scripts", server: "restart the server", client: "build the client again" };
const restartOf = (addin) => addin.restart.map((need) => RESTARTS[need]).join(", ") || "nothing";

function find(plan, name) {
  return plan.addins.find((addin) => addin.name === name) ?? fail(`No addin "${name}" in addins/installed. Installed: ${plan.addins.map((addin) => addin.name).join(", ") || "none"}`);
}

function create(name) {
  if (!/^[a-z][a-z0-9-]*$/.test(name ?? "")) fail("Give the addin a name of small letters, digits and dashes: yarn addin new my-addin");
  const folder = path.join(INSTALLED, name);
  if (fs.existsSync(folder)) fail(`${folder} already exists`);
  fs.mkdirSync(path.join(folder, "tests"), { recursive: true });
  const { commitOf } = require("./lock.cjs");
  fs.writeFileSync(path.join(folder, "addin.json"), `${JSON.stringify({ name, version: "0.1.0", description: "", tsps: commitOf(ROOT), client: "none" }, null, 2)}\n`);
  fs.writeFileSync(path.join(folder, "README.md"), `# ${name}\n\nWhat it adds, how to try it in the game, and what it changes of main.\n`);
  fs.writeFileSync(path.join(folder, "tests", `${name}.test.cjs`), `"use strict";

// yarn addin test ${name}. The addins are on, and paths are those of main: require("../plugins/…") from the server folder.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");

const server = (file) => path.resolve(process.cwd(), file);

test("${name} is on", () => {
  assert.ok(globalThis.__tspsAddins.addins.find((addin) => addin.name === ${JSON.stringify(name)})?.active);
  assert.ok(server("plugins"));
});
`);
  console.log(`${path.relative(ROOT, folder)}\nPut files at the path they would have in main. Read addins/README.md, then: yarn addin check ${name}`);
}

function check(name) {
  const plan = planOf();
  const checked = name ? [find(plan, name)] : plan.addins;
  const problems = plan.problems.filter((problem) => !name || problem.addin.split(/ and |, /).includes(name));
  for (const { level, addin, message } of problems) console.log(`${level.toUpperCase().padEnd(8)}${addin}: ${message}`);
  for (const addin of checked) {
    if (!addin.active) { if (addin.reason.startsWith("switched off")) console.log(`off     ${addin.name}: ${addin.reason}`); continue; }
    const changed = [...plan.extended].filter(([, layers]) => layers.some((layer) => layer.addin === addin.name)).length;
    const own = [...plan.owners.values()].filter((owner) => owner.addin.split(", ").includes(addin.name)).length;
    console.log(`on      ${addin.name} ${addin.version}: ${own} files, ${changed} extended code files, client ${addin.client}. After a change: ${restartOf(addin)}`);
  }
  if (!checked.length) console.log("No addins in addins/installed");
  return !problems.some((problem) => problem.level !== "warning");
}

function list() {
  const { addins } = planOf();
  if (!addins.length) return console.log("No addins in addins/installed");
  for (const addin of addins) console.log(`${addin.active ? "on " : "OFF"}  ${addin.name} ${addin.version ?? ""}  ${addin.active ? addin.description : addin.reason}`);
}

function test(name) {
  if (!check(name)) return process.exit(1);
  const files = planOf().addins.filter((addin) => !name || addin.name === name).flatMap((addin) => {
    const folder = path.join(addin.folder, "tests");
    return fs.existsSync(folder) ? fs.readdirSync(folder).filter((file) => /\.test\.c?js$/.test(file)).map((file) => path.join(folder, file)) : [];
  });
  if (!files.length) return console.log("No tests");
  if (!fs.existsSync(path.join(ROOT, "server", "dist", "Server.js"))) fail("Build the server first: cd server && yarn build");
  const result = spawnSync(process.execPath, ["--require", path.join(__dirname, "testStart.cjs"), "--test", ...files], { cwd: path.join(ROOT, "server"), stdio: "inherit" });
  process.exit(result.status ?? 1);
}

const [command, name] = process.argv.slice(2);
if (command === "new") create(name);
else if (command === "list") list();
else if (command === "check") process.exitCode = check(name) ? 0 : 1;
else if (command === "test") test(name);
else if (command === "lock") {
  if (!name) fail("Which addin? yarn addin lock <name>");
  try {
    const { parts, commit } = require("./lock.cjs").lock(ROOT, name, { installed: INSTALLED });
    console.log(`${name}: ${parts} parts of main at ${commit.slice(0, 10) || "an unknown commit"}`);
  } catch (error) { fail(error.message); }
} else { console.log(HELP); process.exitCode = command && command !== "help" ? 1 : 0; }
