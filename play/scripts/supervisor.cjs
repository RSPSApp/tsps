"use strict";
// Runs in the background while the game is on. Owns the game, the website and the RuneLite gateway, and
// takes orders from the double-click files over a local port that needs the token in state.json.
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { backup } = require("./lib/backup.cjs");
const { killTree } = require("./lib/exec.cjs");
const { envFor, layout, writeJson } = require("./lib/layout.cjs");
const { toolEnv } = require("./lib/tools.cjs");

const root = process.argv[2];
const paths = layout(root);
const RESTART = 75; // WorldAdmin's "Save and restart" exits with this under TSPS_SUPERVISED.
const RESTARTS = 5;
const RESTART_WINDOW_MS = 10 * 60 * 1000;
// What `yarn start:prod` runs the server with (server/package.json).
const QUIET = Object.fromEntries(["BOT_RUNTIME_EVENT_LOGGING", "BOT_RUNTIME_TELEMETRY_ENABLED", "BOT_TASK_PROFILER_ENABLED", "TASK_SLOW_WARN_ENABLED", "PROJECTILE_DEBUG", "MAGIC_CAST_DEBUG"].map(name => [name, "0"]));
const MEMORY = ["--max-old-space-size=8192", "--max-semi-space-size=16"];

const say = message => console.log(`${new Date().toISOString()} ${message}`);
const alive = child => child !== undefined && child.exitCode === null && child.signalCode === null;
const log = name => fs.openSync(path.join(paths.logs, name), "a");
const restarts = [];
let game, website, gateway, gatewayTarget, stopping;

function startGame() {
  const output = log("game.log");
  game = spawn(process.execPath, [...MEMORY, path.join(__dirname, "game-process.cjs")], {
    cwd: path.join(root, "server"), env: { ...toolEnv(root), ...QUIET, ...envFor(root, "server"), TSPS_SUPERVISED: "1" },
    windowsHide: true, stdio: ["ignore", output, output, "ipc"],
  });
  fs.closeSync(output);
  game.once("exit", onGameExit);
  game.once("error", error => { say(`The game could not start: ${error.message}`); finish(1); });
}

function startWebsite() {
  const output = log("website.log");
  website = spawn(process.execPath, [path.join(__dirname, "web-process.cjs")], {
    cwd: path.join(root, "client"), env: { ...toolEnv(root), HOST: "127.0.0.1", ...envFor(root, "client") },
    windowsHide: true, stdio: ["ignore", output, output, "ipc"],
  });
  fs.closeSync(output);
  website.once("exit", code => {
    if (stopping) return;
    say(`The website stopped (${code}). Saving and stopping the game.`);
    stop(45000).then(() => finish(1), error => say(error.message));
  });
}

function onGameExit(code) {
  if (stopping) return;
  const now = Date.now();
  while (restarts.length && now - restarts[0] > RESTART_WINDOW_MS) restarts.shift();
  if (code === RESTART && restarts.length < RESTARTS) {
    restarts.push(now);
    say("World settings were saved. Restarting the game.");
    try { backup(root, { reason: "settings changed" }); } catch (error) { say(`No backup before the restart: ${error.message}`); }
    return startGame();
  }
  say(code === RESTART ? "The game asked to restart too many times in ten minutes, so it was left off." : `The game stopped by itself (${code}). See game.log.`);
  finish(1);
}

/** Ends once the server has saved and gone. If it doesn't, everything is left running. */
function stop(saveMs) {
  stopping ??= new Promise((resolve, reject) => {
    const done = () => { clearTimeout(timer); resolve(game.exitCode); };
    const timer = setTimeout(() => {
      game.off("exit", done);
      stopping = undefined;
      reject(new Error("The server did not confirm that it saved."));
    }, saveMs);
    if (!alive(game)) return done();
    game.once("exit", done);
    game.send("shutdown");
  });
  return stopping;
}

function finish(code) {
  stopping ??= Promise.resolve();
  if (alive(website)) website.kill();
  if (alive(gateway)) killTree(gateway.pid);
  fs.rmSync(paths.stateFile, { force: true });
  setTimeout(() => process.exit(code), 200);
}

/** Starts the gateway unless it runs; resolves with the line that says how RSProx reaches it. */
function startGateway(command) {
  if (alive(gateway)) return gatewayTarget;
  gatewayTarget = new Promise((resolve, reject) => {
    const output = fs.createWriteStream(path.join(paths.logs, "gateway.log"), { flags: "a" });
    let text = "";
    gateway = spawn(command.file, command.args, { cwd: root, env: toolEnv(root, { java: 17 }), windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const read = chunk => {
      output.write(chunk);
      if (text === null) return;
      text += chunk;
      const line = text.split(/\r?\n/).slice(0, -1).find(entry => entry.startsWith("RSProx target:"));
      if (line) { text = null; resolve(line); }
    };
    gateway.stdout.on("data", read);
    gateway.stderr.on("data", read);
    const failed = reason => { say(`The RuneLite gateway stopped (${reason}).`); reject(new Error("The RuneLite gateway stopped.")); };
    gateway.once("error", error => failed(error.message));
    gateway.once("exit", failed);
  });
  gatewayTarget.catch(() => {});
  return gatewayTarget;
}

const token = crypto.randomBytes(32).toString("hex");
async function answer(request, response) {
  const reply = (status, body) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  if (request.headers.authorization !== `Bearer ${token}`) return reply(403, {});
  const url = new URL(request.url, "http://local");
  if (request.method === "GET" && url.pathname === "/status") return reply(200, { running: !stopping, gateway: alive(gateway), pid: process.pid });
  if (request.method === "POST" && url.pathname === "/stop") {
    try {
      const code = await stop(Number(url.searchParams.get("saveMs")) || 45000);
      reply(200, { exitCode: code });
      return finish(0);
    } catch (error) { return reply(500, { error: error.message }); }
  }
  if (request.method === "POST" && url.pathname === "/gateway") {
    let body = "";
    for await (const chunk of request) body += chunk;
    try { return reply(200, { target: await startGateway(JSON.parse(body)) }); } catch (error) { return reply(500, { error: error.message }); }
  }
  return reply(404, {});
}

const server = http.createServer(answer);
server.listen(0, "127.0.0.1", () => {
  writeJson(paths.stateFile, { port: server.address().port, token, pid: process.pid });
  startWebsite();
  startGame();
});
