"use strict";
// Quest Helper and RuneLite: building them, keeping them in step with updates, and playing with RuneLite.
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const control = require("./control.cjs");
const { exec } = require("./exec.cjs");
const { gitIn } = require("./git.cjs");
const { layout, readInstall, readSettings, writeInstall } = require("./layout.cjs");
const { PlayerError } = require("./report.cjs");
const { NAME, parseTarget, saveTarget, findRsprox } = require("./rsprox.cjs");
const { ensureTool, toolEnv } = require("./tools.cjs");
const { isClone } = require("./source.cjs");

const HALF_HOUR = 30 * 60 * 1000;
const GATEWAY = "runelite-gateway/build/install/tsps-gateway/lib";
const java = env => path.join(env.JAVA_HOME, "bin", process.platform === "win32" ? "java.exe" : "java");

async function run(root, file, args, { env, log, failure }) {
  const logFile = path.join(layout(root).logs, log);
  const { code } = await exec(file, args, { cwd: root, env, log: logFile, timeoutMs: HALF_HOUR });
  if (code !== 0) throw new PlayerError(failure, { fix: "Check your internet connection, then run Setup again.", logFile });
}

const buildQuestHelper = root => run(root, process.execPath, ["scripts/quest-helper-bridge-setup.mjs"],
  { env: toolEnv(root, { java: 21 }), log: "quest-helper.log", failure: "Quest Helper didn't build." });

/** Gradle's own launcher program, not gradlew.bat: a .bat needs a shell, which breaks on odd folder names. */
function buildGateway(root) {
  const env = toolEnv(root, { java: 17 });
  return run(root, java(env), ["-classpath", path.join(root, "runelite-gateway/gradle/wrapper/gradle-wrapper.jar"), "org.gradle.wrapper.GradleWrapperMain",
    "-p", "runelite-gateway", "installDist", "--no-daemon", "--console=plain"], { env, log: "gateway-build.log", failure: "The RuneLite gateway didn't build." });
}

const EXTRAS = {
  questHelper: { name: "Quest Helper", tree: "bridgeTree", folder: "tools/quest-helper-bridge" },
  runelite: { name: "RuneLite", tree: "gatewayTree", folder: "runelite-gateway" },
};
/** Which version of an extra's source this checkout has. Null for a ZIP that isn't connected yet. */
const treeOf = (root, key) => isClone(root) ? gitIn(root).text("rev-parse", `HEAD:${EXTRAS[key].folder}`) : null;
const record = (root, key) => writeInstall(root, { [EXTRAS[key].tree]: treeOf(root, key) });

async function addQuestHelper(root) {
  await buildQuestHelper(root);
  record(root, "questHelper");
}

async function addRunelite(root) {
  await buildGateway(root);
  record(root, "runelite");
  if (findRsprox(root)) return;
  const installer = await ensureTool(root, "rsprox");
  if (process.platform === "linux") return; // The download is RSProx itself.
  console.log("\n\nRuneLite connects to your world through RSProx, a separate free program (github.com/blurite/rsprox).");
  console.log("Its installer opens now. Windows may say it doesn't know the publisher, because RSProx isn't signed.");
  await exec(installer, [], { cwd: root, timeoutMs: HALF_HOUR });
  if (!findRsprox(root)) throw new PlayerError("RSProx was not installed.");
}

/** After an update: rebuilds the added extras whose source changed. A repair names the ones to build `again`. One that fails keeps its old build. */
async function refreshExtras(root, { again = [], build = { questHelper: buildQuestHelper, runelite: buildGateway } } = {}) {
  const notes = [];
  for (const [key, { name, tree }] of Object.entries(EXTRAS)) {
    const installed = readInstall(root);
    if (!installed[key] || (installed[tree] === treeOf(root, key) && !again.includes(key))) continue;
    console.log(`Updating ${name}...`);
    try {
      await build[key](root);
      record(root, key);
    } catch (error) {
      notes.push(`${name} could not be updated, so it may not work: ${error.message} Run Setup to try again.`);
    }
  }
  return notes;
}

async function playRunelite(root) {
  if (!readInstall(root).runelite || !fs.existsSync(path.join(root, GATEWAY))) throw new PlayerError("RuneLite isn't added yet.", { fix: "Run Setup and answer yes to RuneLite." });
  await control.play(root, { browser: false });
  if (!(await control.status(root)).gateway) await control.refuseTakenPort(readSettings(root).gatewayPort);
  const answer = await control.startGateway(root, { file: java(toolEnv(root, { java: 17 })), args: ["-cp", path.join(root, GATEWAY, "*"), "gateway.MainKt"] });
  const target = parseTarget(answer?.target ?? "");
  if (!target) throw new PlayerError("The RuneLite gateway didn't start.", { fix: "The browser game still works: use Play. Run Setup to repair RuneLite.", logFile: path.join(layout(root).logs, "gateway.log") });

  let saved = false;
  try { saved = saveTarget(target); } catch {}
  if (!saved) {
    console.log(`\nRSProx's settings file could not be changed automatically. In RSProx, add a proxy target named ${NAME} with:`);
    console.log(`  jav_config_url: ${target.javConfigUrl}\n  revision: ${target.revision}.1\n  game_server_port: ${target.port}\n  modulus: ${target.modulus}`);
  }
  // An AppImage normally needs FUSE, which many Linux systems no longer have. This makes it unpack itself instead.
  const rsprox = process.platform === "linux" ? await ensureTool(root, "rsprox") : findRsprox(root);
  if (rsprox) spawn(rsprox, [], { cwd: path.dirname(rsprox), env: { ...process.env, APPIMAGE_EXTRACT_AND_RUN: "1" }, detached: true, stdio: "ignore" }).on("error", () => {}).unref();
  console.log(`\nYour world is ready for RuneLite. ${rsprox ? "RSProx is opening." : "Open RSProx from the Start menu."} In RSProx:`);
  console.log(`  1. Proxy Target: ${NAME}   (if it isn't listed, close RSProx and open it again)`);
  console.log("  2. Client Type: RuneLite");
  console.log("  3. Launch Session");
  console.log("  4. In RuneLite, choose Existing User, then press Login on the notice about Jagex Accounts.");
  console.log("Use your TSPS name and password, never your real RuneScape login. A new name makes a new character.");
  console.log("(Tested with RSProx 1.0.6. If yours is older and doesn't connect, open it once so it updates itself.)");
}

module.exports = { addQuestHelper, addRunelite, refreshExtras, playRunelite };
