"use strict";
// Setup: from a fresh copy of tsps to a running world. Run again, it repairs, or adds an extra.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { backup } = require("./backup.cjs");
const build = require("./build.cjs");
const { checkPc } = require("./checks.cjs");
const { gitIn } = require("./git.cjs");
const { layout, readInstall, writeInstall } = require("./layout.cjs");
const { PlayerError, step } = require("./report.cjs");
const { newestDeployed, relation, halfConverted, zipToClone, isClone, developmentReasons } = require("./source.cjs");
const { shortcut } = require("./shortcut.cjs");
const { ensureTool, offers } = require("./tools.cjs");
const { finishInterrupted, moveTo } = require("./update.cjs");

const EXTRAS = {
  questHelper: { name: "Quest Helper", question: "Add Quest Helper? Step-by-step quest guides in the browser game.", preset: true, java: ["jdk21"] },
  runelite: { name: "RuneLite", question: "Add RuneLite? Play in the RuneLite client as well as the browser.", preset: false, java: ["jdk17"] },
};

/** A Mac without Apple's tools has a git that only opens an installer, so ask for the tools instead. */
function hasGit() {
  if (process.platform === "darwin") return spawnSync("xcode-select", ["-p"]).status === 0 || spawnSync("which", ["-a", "git"], { encoding: "utf8" }).stdout.trim().split("\n").some(file => file && file !== "/usr/bin/git");
  return process.platform === "win32" || spawnSync("git", ["--version"]).status === 0;
}

function thisPc(root) {
  const { bavail, bsize } = fs.statfsSync(root);
  return { platform: process.platform, arch: process.arch, build: Number(os.release().split(".")[2]), freeBytes: bavail * bsize, root, git: hasGit() };
}

const defaultParts = {
  tools: async (root, names) => { for (const name of names) await ensureTool(root, name); },
  dependencies: build.installDependencies,
  server: build.buildServer,
  cache: build.ensureCache,
  client: build.buildClient,
  repairExtras: async () => [],
  shortcut,
};

async function setup(root, { ask, parts = {}, pc = thisPc(root), source: given, offerRunelite = offers("rsprox") }) {
  const source = { newestDeployed, relation, zipToClone, moveTo, ...given };
  const run = { ...defaultParts, ...parts };
  build.refuseIfRunning(root, "Setup");
  await finishInterrupted(root);
  const installed = readInstall(root);
  const { errors, warnings } = checkPc({ ...pc, installed: fs.existsSync(layout(root).installFile) });
  if (errors.length) throw new PlayerError(errors.join("\n"), { step: "Checking your computer" });
  for (const warning of warnings) if (!await ask(`${warning}\nContinue here anyway?`, true)) throw new PlayerError("Setup stopped. Nothing was changed.");

  writeInstall(root, {}); // From here on part of the space is used by us, so a next try asks for less.
  const wanted = [];
  for (const [key, extra] of Object.entries(EXTRAS)) if (!installed[key] && (key !== "runelite" || offerRunelite) && await ask(extra.question, extra.preset)) wanted.push(key);

  const system = `${process.platform}-${process.arch}`;
  const have = Object.keys(EXTRAS).filter(key => installed[key]);
  const git = gitIn(root);
  // Adding an extra to a working game leaves the game alone; with nothing to add, the player wants a repair.
  let rebuild = !(wanted.length && installed.revision && installed.system === system && build.isBuilt(root));
  let n = 0;
  const next = (label, fn) => step(++n, 2 + wanted.length + (rebuild ? 4 : 0), label, fn);

  await next("Getting tools", () => run.tools(root, ["node", ...(offers("git") ? ["git"] : []), "yarn", ...[...have, ...wanted].flatMap(key => EXTRAS[key].java)]));
  const notes = [];
  if (!isClone(root)) {
    const newest = await source.newestDeployed();
    try {
      if (!newest) throw new PlayerError("GitHub could not be reached.");
      console.log("Connecting this folder to its updates...");
      notes.push(...await source.zipToClone(root, newest.sha, { git }));
    } catch (error) {
      if (halfConverted(root)) throw new PlayerError(`This folder could not be brought to the newest version: ${error.message}`, { fix: "Close other programs that use this folder, then run Setup again. Your characters are safe." });
      notes.push(`Update won't work yet: ${error.message} Run Setup again later to fix that.`);
    }
  }
  if (isClone(root)) git.text("config", "core.longpaths", "true");
  let head = isClone(root) ? git.text("rev-parse", "HEAD") : "zip";
  if (installed.revision !== head) rebuild = true; // The player pulled a new version by hand.
  build.writeDefaultEnv(root);
  const buildGame = async () => {
    await next("Downloading the game's parts", () => run.dependencies(root));
    await next("Building the server", () => run.server(root));
    await next("Downloading the map and models", () => run.cache(root));
    await next("Building the browser game", () => run.client(root));
  };
  if (rebuild) {
    try { await buildGame(); } catch (error) {
      // A first install from a main that is broken right now. World 1 runs a version that isn't.
      if (installed.revision || !isClone(root) || developmentReasons(root, { git }).length) throw error;
      const newest = await source.newestDeployed();
      if (!newest || newest.sha === head) throw error;
      // Never away from commits that only exist here.
      if (!["ahead", "behind"].includes(await source.relation(head, newest.sha)) || !await ask(`\n${error.message} The newest code may be broken right now. Use the last version known to work instead?`, true)) throw error;
      try { backup(root, { reason: "before changing version" }); await source.moveTo(root, newest.sha); } catch (other) { console.log(`That version could not be used: ${other.message}`); throw error; }
      head = git.text("rev-parse", "HEAD");
      n = 1;
      await buildGame();
    }
    writeInstall(root, { revision: head, system });
    if (have.length) notes.push(...await run.repairExtras(root, have));
  }
  for (const key of wanted) {
    try {
      await next(`Adding ${EXTRAS[key].name}`, () => run[key](root));
      writeInstall(root, { [key]: true });
    } catch (error) {
      notes.push(`${EXTRAS[key].name} was not added: ${error.message} The rest of the game works. Run Setup again to retry it.`);
    }
  }
  try { await run.shortcut(root); } catch { notes.push("The shortcut could not be made. Use Play in the folder you ran Setup from."); }
  await next("Starting the game", () => run.play(root));
  for (const note of notes) console.log(`\n${note}`);
  return { notes };
}

module.exports = { setup, EXTRAS };
