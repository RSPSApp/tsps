"use strict";
// Whether this folder's server is running, however it was started. The server writes its process number beside
// the saves; after a power cut the file stays, and Windows may have given that number to another program since.
// Kept here, not taken from the server's code: a cut-off update may have been replacing that.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { layout } = require("./layout.cjs");

/** What a process is and when it started, or null when the system won't say. */
function describe(pid) {
  if (process.platform === "win32") {
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (/^psmodulepath$/i.test(key)) delete env[key]; // PowerShell 7's breaks 5.1.
    const { stdout } = spawnSync(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      ["-NoProfile", "-Command", `$p=Get-Process -Id ${pid}; $p.ProcessName; $p.StartTime.ToUniversalTime().ToString('o')`], { env, encoding: "utf8", windowsHide: true, timeout: 15000 });
    const [name, started] = (stdout ?? "").trim().split(/\r?\n/);
    return name ? { name, started: Date.parse(started) } : null;
  }
  const { stdout } = spawnSync("ps", ["-p", String(pid), "-o", "lstart=", "-o", "args="], { env: { ...process.env, LC_ALL: "C" }, encoding: "utf8", timeout: 15000 });
  const line = (stdout ?? "").trim();
  return line ? { name: line.slice(24), started: Date.parse(line.slice(0, 24)) } : null;
}

function serverUsing(root, saves) {
  const file = `${saves}.pid`;
  let pid, written;
  try {
    pid = Number(fs.readFileSync(file, "utf8"));
    written = fs.statSync(file).mtimeMs;
  } catch { return null; }
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try { process.kill(pid, 0); } catch (error) { if (error.code !== "EPERM") return null; }
  if (process.platform === "linux") {
    // Start times here follow the clock, which can be corrected later. The folder it runs in says whose it is.
    let folder;
    try { folder = fs.readlinkSync(`/proc/${pid}/cwd`); } catch { return pid; }
    return /node/i.test(describe(pid)?.name ?? "node") && !path.relative(fs.realpathSync(root), folder).startsWith("..") ? pid : null;
  }
  const found = describe(pid);
  if (!found) return pid; // Can't tell, so don't touch the saves.
  return /node/i.test(found.name) && !(found.started > written + 5000) ? pid : null;
}

const serverInUse = root => serverUsing(root, path.join(layout(root).saves, "players.sqlite")) ?? serverUsing(root, path.join(layout(root).saves, "characters"));

module.exports = { serverInUse };
