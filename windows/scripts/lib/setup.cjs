"use strict";
// Setup.cmd: from a fresh copy of tsps to a running world. Run again, it repairs, or adds an extra.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const build = require("./build.cjs");
const { checkPc } = require("./checks.cjs");
const { exec } = require("./exec.cjs");
const { gitIn } = require("./git.cjs");
const { readInstall, writeInstall } = require("./layout.cjs");
const { PlayerError, step } = require("./report.cjs");
const { ensureTool } = require("./tools.cjs");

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

async function setup(root, { ask, parts = {}, pc = thisPc(root) }) {
  const run = { ...defaultParts, ...parts };
  build.refuseIfRunning(root, "Setup");
  const { errors, warnings } = checkPc(pc);
  if (errors.length) throw new PlayerError(errors.join("\n"), { step: "Checking your PC" });
  for (const warning of warnings) if (!await ask(`${warning}\nContinue here anyway?`, true)) throw new PlayerError("Setup stopped. Nothing was changed.");

  const installed = readInstall(root);
  const wanted = [];
  for (const [key, extra] of Object.entries(EXTRAS)) if (!installed[key] && await ask(extra.question, extra.preset)) wanted.push(key);

  const git = gitIn(root);
  // Adding an extra to a working game leaves the game alone; with nothing to add, the player wants a repair.
  let rebuild = !(wanted.length && installed.revision && build.isBuilt(root));
  let n = 0;
  const next = (label, fn) => step(++n, 2 + wanted.length + (rebuild ? 4 : 0), label, fn);

  await next("Getting tools", () => run.tools(root, ["node", "git", ...wanted.flatMap(key => EXTRAS[key].java)]));
  git.text("config", "core.longpaths", "true");
  const head = git.text("rev-parse", "HEAD");
  if (installed.revision !== head) rebuild = true; // The player pulled a new version by hand.
  build.writeDefaultEnv(root);
  if (rebuild) {
    await next("Downloading the game's parts", () => run.dependencies(root));
    await next("Building the server", () => run.server(root));
    await next("Downloading the map and models", () => run.cache(root));
    await next("Building the browser game", () => run.client(root));
    writeInstall(root, { revision: head });
  }
  const notes = [];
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
