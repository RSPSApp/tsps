"use strict";
// Play, Stop and World Settings: starts the supervisor and gives it orders.
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { backup } = require("./backup.cjs");
const { isBuilt } = require("./build.cjs");
const { exec } = require("./exec.cjs");
const { serverInUse } = require("./inuse.cjs");
const { envFor, layout, readJson, readSettings } = require("./layout.cjs");
const { waitingCharacters } = require("./recovery.cjs");
const { PlayerError } = require("./report.cjs");
const { gitIn } = require("./git.cjs");
const source = require("./source.cjs");
const { finishInterrupted } = require("./update.cjs");

const START_MS = 120000;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Asks the supervisor. Null when none answers with our token: a crash can leave its state file behind. */
async function order(root, method, route, { body, timeoutMs = 3000 } = {}) {
  const state = readJson(layout(root).stateFile);
  if (!state) return null;
  try {
    const response = await fetch(`http://127.0.0.1:${state.port}${route}`, { method, body, headers: { Authorization: `Bearer ${state.token}` }, signal: AbortSignal.timeout(timeoutMs) });
    if (response.status === 403) return null;
    return { ok: response.ok, ...await response.json() };
  } catch { return null; }
}

async function status(root) {
  const answer = await order(root, "GET", "/status");
  return answer?.running ? { running: true, gateway: answer.gateway, pid: answer.pid } : { running: false };
}

/** Windows lets two programs share a port on different addresses, so try to connect as well as to listen. */
async function portTaken(port) {
  const answers = await new Promise(resolve => {
    const socket = net.connect({ port, host: "127.0.0.1", timeout: 1000 });
    const end = value => { socket.destroy(); resolve(value); };
    socket.once("connect", () => end(true)).once("error", () => end(false)).once("timeout", () => end(false));
  });
  if (answers) return true;
  return new Promise(resolve => {
    const server = net.createServer().once("error", () => resolve(true));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(false)));
  });
}
async function refuseTakenPort(port) {
  if (await portTaken(port)) throw new PlayerError(`Another program is using port ${port}, which the game needs.`,
    { fix: "Close it, or restart your computer, then try again. A second copy of LucidPS is the usual cause." });
}

/** The default browser. The address can hold the settings token, so it is never logged. */
async function openUrl(url) {
  if (process.platform === "win32") return exec(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "rundll32.exe"), ["url.dll,FileProtocolHandler", url], { timeoutMs: 15000 });
  // On its own: xdg-open can stay as long as the browser it started.
  const opener = spawn(process.platform === "darwin" ? "open" : "xdg-open", [url], { detached: true, stdio: "ignore" });
  opener.unref();
  const code = await Promise.race([new Promise(resolve => { opener.once("error", () => resolve(1)); opener.once("exit", resolve); }), pause(3000).then(() => 0)]);
  if (code !== 0) console.log(`\nOpen this address in your browser:\n${url}`);
}

const answers = async url => { try { return (await fetch(url, { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; } };

/** Each start gets fresh logs; the last ones are kept beside them. */
function turnLogs(logs) {
  fs.mkdirSync(logs, { recursive: true });
  for (const name of ["game", "website", "gateway", "supervisor"]) {
    const file = path.join(logs, `${name}.log`);
    if (fs.existsSync(file)) fs.renameSync(file, path.join(logs, `${name}.previous.log`));
  }
}

async function startSupervisor(root) {
  const { logs } = layout(root);
  const { webPort, gamePort } = readSettings(root);
  if (serverInUse(root)) throw new PlayerError("This world is already running, but not from Play.", { fix: "If you started it with yarn start, press Ctrl+C in that window first." });
  await refuseTakenPort(webPort);
  await refuseTakenPort(gamePort);
  turnLogs(logs);
  const output = fs.openSync(path.join(logs, "supervisor.log"), "a");
  const supervisor = spawn(process.execPath, [path.join(__dirname, "..", "supervisor.cjs"), root], { cwd: root, detached: true, windowsHide: true, stdio: ["ignore", output, output] });
  fs.closeSync(output);
  let ended = false;
  supervisor.once("exit", () => { ended = true; });
  supervisor.once("error", () => { ended = true; });
  supervisor.unref();
  for (const end = Date.now() + START_MS; Date.now() < end && !ended;) {
    if (await answers(`http://127.0.0.1:${webPort}/`) && await answers(`http://127.0.0.1:${gamePort}/regions`) && (await status(root)).running) return;
    await pause(500);
  }
  throw new PlayerError(ended ? "The game didn't start." : "The game is taking too long to start.",
    { fix: ended ? "Run Setup to repair it." : "Wait a minute, then use Play again. If that doesn't help, use Stop and then Setup.", logFile: path.join(logs, "game.log") });
}

async function play(root, { open = openUrl, browser = true, say = console.log } = {}) {
  await finishInterrupted(root);
  if (!isBuilt(root) || source.halfConverted(root)) throw new PlayerError("The game isn't ready yet.", { fix: "Run Setup first." });
  if (!(await status(root)).running) {
    say("Starting the game. This can take a minute...");
    await startSupervisor(root);
  }
  for (const { key } of waitingCharacters(root)) say(`\n${key} can't log in yet: their last session wasn't saved normally. Use Stop, which offers to restore it.`);
  const url = `http://127.0.0.1:${readSettings(root).webPort}/`;
  if (browser) await open(url);
  return url;
}

/** Whether Update has something to do. Never keeps the player waiting, and never fails. */
async function updateAvailable(root) {
  try {
    if (!source.isClone(root)) return false;
    const git = gitIn(root);
    if (source.developmentReasons(root, { git }).length) return false;
    const newest = await source.newestDeployed({ timeoutMs: 3000 });
    return newest !== null && await source.relation(git.text("rev-parse", "HEAD"), newest.sha, { timeoutMs: 3000 }) === "ahead";
  } catch { return false; }
}

/** The characters are saved by now, so a backup that fails must not look like a failed stop. */
function tryBackup(root) {
  try { return { backup: backup(root, { reason: "stop" }) }; } catch (error) { return { backup: null, backupError: error.message }; }
}

/** Saves and stops. `saved` is only true when the server said so and no character was left out. */
async function stop(root, { saveMs = 45000 } = {}) {
  if (!(await status(root)).running) {
    throw new PlayerError("The game isn't running.", serverInUse(root) ? { fix: "It was started with yarn start. Press Ctrl+C in that window to stop it." } : {});
  }
  const answer = await order(root, "POST", `/stop?saveMs=${saveMs}`, { timeoutMs: saveMs + 10000 });
  if (!answer?.ok) throw new PlayerError("The server didn't confirm that it saved your characters, so it is still running.",
    { fix: "Try Stop again in a minute. Don't switch the computer off yet if you can avoid it.", logFile: path.join(layout(root).logs, "game.log") });
  for (let i = 0; i < 50 && fs.existsSync(layout(root).stateFile); i++) await pause(100);
  const waiting = waitingCharacters(root);
  return { saved: answer.exitCode === 0 && waiting.length === 0, waiting, ...tryBackup(root) };
}

const startGateway = (root, command) => order(root, "POST", "/gateway", { body: JSON.stringify(command), timeoutMs: 90000 });

/** Whether the settings page is there. It refuses a visitor without the token, which another program on its port wouldn't. */
const settingsAnswer = async port => { try { return (await fetch(`http://127.0.0.1:${port}/`, { redirect: "manual", signal: AbortSignal.timeout(1500) })).status === 401; } catch { return false; } };

async function openWorldSettings(root, { open = openUrl, tries = 20 } = {}) {
  await play(root, { browser: false });
  const file = path.join(root, "server/data/definitions/world-admin.token");
  const { adminPort } = readSettings(root);
  let token;
  for (let i = 0; !token && i < tries; i++) {
    if (i) await pause(1000);
    if (!await settingsAnswer(adminPort)) continue;
    try { token = envFor(root, "server").WORLD_ADMIN_TOKEN || fs.readFileSync(file, "utf8").trim(); } catch {}
  }
  if (!token) throw new PlayerError("The settings page isn't available.", { fix: `The WorldAdmin plugin may be switched off in world.local.json, or another program may be using port ${adminPort}.`, logFile: path.join(layout(root).logs, "game.log") });
  await open(`http://127.0.0.1:${adminPort}/?token=${encodeURIComponent(token)}`);
}

module.exports = { play, updateAvailable, stop, status, startGateway, openWorldSettings, refuseTakenPort };
