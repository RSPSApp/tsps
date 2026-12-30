"use strict";
// Runs one command with its output in a log, and a time limit so nothing can hang for ever.
const fs = require("node:fs");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { PlayerError } = require("./report.cjs");

const KEEP = 256 * 1024;

/** Ends a process we started, and what it started. */
function killTree(pid) {
  if (process.platform === "win32") {
    spawnSync(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"), ["/pid", String(pid), "/t", "/f"], { stdio: "ignore", windowsHide: true });
  } else try { process.kill(pid, "SIGKILL"); } catch {}
}

function exec(file, args, { cwd, env = process.env, log, timeoutMs = 10 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    let output = "";
    let timedOut = false;
    let handle;
    if (log) {
      fs.mkdirSync(path.dirname(log), { recursive: true });
      handle = fs.openSync(log, "a");
      fs.writeSync(handle, `\n> ${path.basename(file)} ${args.join(" ")}\n`);
    }
    const child = spawn(file, args, { cwd, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const take = chunk => {
      if (handle !== undefined) fs.writeSync(handle, chunk);
      output = (output + chunk).slice(-KEEP);
    };
    child.stdout.setEncoding("utf8").on("data", take);
    child.stderr.setEncoding("utf8").on("data", take);
    const timer = setTimeout(() => { timedOut = true; killTree(child.pid); }, timeoutMs);
    const finish = action => {
      clearTimeout(timer);
      if (handle !== undefined) { fs.closeSync(handle); handle = undefined; }
      action();
    };
    child.once("error", error => finish(() => reject(new PlayerError(`${path.basename(file)} could not start (${error.code ?? error.message}).`,
      { fix: "Run Setup.cmd again. If it keeps happening, your antivirus may be blocking it.", logFile: log }))));
    child.once("close", code => finish(() => timedOut
      ? reject(new PlayerError(`${path.basename(file)} took too long and was stopped.`, { fix: "Check your internet connection, then try again.", logFile: log }))
      : resolve({ code, output })));
  });
}

module.exports = { exec, killTree };
