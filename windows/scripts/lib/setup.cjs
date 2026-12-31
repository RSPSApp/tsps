"use strict";
// Setup.cmd: from a fresh copy of tsps to a running world. Run again, it repairs, or adds an extra.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { backup } = require("./backup.cjs");
const build = require("./build.cjs");
const { checkPc } = require("./checks.cjs");
const { exec } = require("./exec.cjs");
const { gitIn } = require("./git.cjs");
const { readInstall, writeInstall } = require("./layout.cjs");
const { PlayerError, step } = require("./report.cjs");
const { newestDeployed, relation, halfConverted, zipToClone, isClone, developmentReasons } = require("./source.cjs");
const { ensureTool } = require("./tools.cjs");
const { finishInterrupted, moveTo } = require("./update.cjs");

const EXTRAS = {
  questHelper: { name: "Quest Helper", question: "Add Quest Helper? Step-by-step quest guides in the browser game.", preset: true, java: ["jdk21"] },
  runelite: { name: "RuneLite", question: "Add RuneLite? Play in the RuneLite client as well as the browser.", preset: false, java: ["jdk17"] },
};

function thisPc(root) {
  const { bavail, bsize } = fs.statfsSync(root);
  return { platform: process.platform, arch: process.arch, build: Number(os.release().split(".")[2]), freeBytes: bavail * bsize, root };
}

/** Values go through the environment, so no folder name needs quoting. */
function desktopShortcut(root) {
  const script = "$l=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Play TSPS.lnk'));"
    + "$l.TargetPath=$env:TSPS_PLAY;$l.WorkingDirectory=Split-Path $env:TSPS_PLAY;$l.Save()";
  return exec(path.join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"), ["-NoProfile", "-Command", script],
    { env: { ...process.env, TSPS_PLAY: path.join(root, "windows", "Play.cmd") }, timeoutMs: 30000 });
}

const defaultParts = {
  tools: async (root, names) => { for (const name of names) await ensureTool(root, name); },
  dependencies: build.installDependencies,
  server: build.buildServer,
  cache: build.ensureCache,
  client: build.buildClient,
  shortcut: desktopShortcut,
};

async function setup(root, { ask, parts = {}, pc = thisPc(root), source: given }) {
  const source = { newestDeployed, relation, zipToClone, moveTo, ...given };
  const run = { ...defaultParts, ...parts };
  build.refuseIfRunning(root, "Setup");
  const { errors, warnings } = checkPc(pc);
  if (errors.length) throw new PlayerError(errors.join("\n"), { step: "Checking your PC" });
  for (const warning of warnings) if (!await ask(`${warning}\nContinue here anyway?`, true)) throw new PlayerError("Setup stopped. Nothing was changed.");

  await finishInterrupted(root);

  const installed = readInstall(root);
  const wanted = [];
  for (const [key, extra] of Object.entries(EXTRAS)) if (!installed[key] && await ask(extra.question, extra.preset)) wanted.push(key);

  const git = gitIn(root);
  // Adding an extra to a working game leaves the game alone; with nothing to add, the player wants a repair.
  let rebuild = !(wanted.length && installed.revision && build.isBuilt(root));
  let n = 0;
  const next = (label, fn) => step(++n, 2 + wanted.length + (rebuild ? 4 : 0), label, fn);

  await next("Getting tools", () => run.tools(root, ["node", "git", "yarn", ...wanted.flatMap(key => EXTRAS[key].java)]));
  const notes = [];
  if (!isClone(root)) {
    const newest = await source.newestDeployed();
    try {
      if (!newest) throw new PlayerError("GitHub could not be reached.");
      console.log("Connecting this folder to its updates...");
      notes.push(...await source.zipToClone(root, newest.sha, { git }));
    } catch (error) {
      if (halfConverted(root)) throw new PlayerError(`This folder could not be brought to the newest version: ${error.message}`, { fix: "Close other programs that use this folder, then run Setup.cmd again. Your characters are safe." });
      notes.push(`Update.cmd won't work yet: ${error.message} Run Setup.cmd again later to fix that.`);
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
    writeInstall(root, { revision: head });
  }
  for (const key of wanted) {
    try {
      await next(`Adding ${EXTRAS[key].name}`, () => run[key](root));
      writeInstall(root, { [key]: true });
    } catch (error) {
      notes.push(`${EXTRAS[key].name} was not added: ${error.message} The rest of the game works. Run Setup.cmd again to retry it.`);
    }
  }
  try { await run.shortcut(root); } catch { notes.push("The Desktop shortcut could not be made. Use Play.cmd in the windows folder."); }
  await next("Starting the game", () => run.play(root));
  for (const note of notes) console.log(`\n${note}`);
  return { notes };
}

module.exports = { setup, EXTRAS };
