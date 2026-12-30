"use strict";
// Installs what the game needs and builds it, with the same commands a developer types.
const fs = require("node:fs");
const path = require("node:path");
const { exec } = require("./exec.cjs");
const { layout } = require("./layout.cjs");
const { PlayerError } = require("./report.cjs");
const { toolEnv } = require("./tools.cjs");

const MINUTE = 60 * 1000;
const YARN = ["exec", "--yes", "--package", "@yarnpkg/cli-dist@4.12.0", "--", "yarn"];

/** npm is run as a script: Node refuses to start npm.cmd without a shell, and a shell breaks on odd folder names. */
async function npm(root, args, { log, failure, fix, env: extra, timeoutMs = 30 * MINUTE }) {
  const logFile = path.join(layout(root).logs, log);
  const env = toolEnv(root);
  delete env.CI; // With CI set, the client build fails on warnings.
  Object.assign(env, extra);
  const { code, output } = await exec(process.execPath, [path.join(path.dirname(process.execPath), "node_modules/npm/bin/npm-cli.js"), ...args], { cwd: root, env, log: logFile, timeoutMs });
  if (code === 0) return;
  const offline = /ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENETUNREACH/.test(output);
  const full = /ENOSPC/.test(output);
  throw new PlayerError(full ? "The disk is full." : failure, {
    fix: full ? "Free some space, then try again." : offline ? "The internet connection dropped. Check it, then try again." : fix, logFile,
  });
}

const again = "Run Setup.cmd again. If it fails at the same place, ask in the Discord.";
// package.json's "setup", one command at a time: npm runs a script in a shell, which breaks in a folder like "tsps-main (1)".
const INSTALLS = [[], ["--cwd", "server"], ["--cwd", "client"]].map(where => [...YARN, ...where, "install", "--immutable"]);
async function installDependencies(root) {
  for (const args of INSTALLS) await npm(root, args, { log: "dependencies.log", failure: "The game's parts could not be downloaded.", fix: again });
}
const buildServer = root => npm(root, [...YARN, "--cwd", "server", "build"], { log: "build-server.log", failure: "The server didn't build.", fix: again });
const ensureCache = root => npm(root, [...YARN, "--cwd", "server", "ensure-cache"], { log: "cache.log", failure: "The game's map and models could not be downloaded.", fix: "They come from archive.openrs2.org, which may be down. Try again later." });
// The website serves the game from the root; without this the page looks for its files under /play.
const buildClient = root => npm(root, [...YARN, "--cwd", "client", "build"], { log: "build-client.log", failure: "The browser game didn't build.", fix: again, env: { PUBLIC_URL: "/" } });

const isBuilt = root => ["server/dist/Server.js", "client/build/index.html"].every(file => fs.existsSync(path.join(root, file)));

/** Only this PC can connect, so nobody opens a server to their network by accident. False if there already is a .env. */
function writeDefaultEnv(root) {
  try {
    fs.writeFileSync(path.join(root, ".env"), "HOST=127.0.0.1\nWEBSOCKET_BIND_HOST=127.0.0.1\n", { flag: "wx" });
    return true;
  } catch (error) {
    if (error.code === "EEXIST") return false;
    throw error;
  }
}

/** The process using the saves, or null: this folder's server however it was started, `yarn start` included. */
function serverInUse(root) {
  const { serverUsing } = require(path.join(root, "server/plugins/persistence/SavesInUse.js"));
  return serverUsing(path.join(layout(root).saves, "players.sqlite")) ?? serverUsing(path.join(layout(root).saves, "characters"));
}

function refuseIfRunning(root, what) {
  if (serverInUse(root)) throw new PlayerError(`The game is running, so ${what} can't start.`, { fix: "Use Stop.cmd first. If you started it with yarn start, press Ctrl+C in that window." });
}

module.exports = { INSTALLS, installDependencies, buildServer, ensureCache, buildClient, isBuilt, writeDefaultEnv, serverInUse, refuseIfRunning };
