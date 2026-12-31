// Shared only by plugin:dev, the local panel and the webpack dev server.
const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");

const root = path.join(__dirname, "../.plugin-preview");
const lock = path.join(root, "watcher");
const stat = file => fs.lstatSync(file, { throwIfNoEntry: false, bigint: true });
const owned = new Map();
let watcher;
let heartbeat;
let current;

function directory(dir) {
  const info = stat(dir);
  if (!info) return;
  if (!info.isDirectory()) throw new Error("Invalid preview directory: " + dir);
  return `${info.dev}:${info.ino}:${info.birthtimeNs}`;
}

function lease() {
  if (!directory(root) || !directory(lock)) return;
  const names = fs.readdirSync(lock);
  const name = names[0];
  if (names.length !== 1 || !/^\d+-[a-f0-9-]{36}$/.test(name)) throw new Error("Invalid preview watcher directory");
  const file = path.join(lock, name);
  const info = stat(file);
  if (!info?.isFile()) throw new Error("Invalid preview watcher file");
  const { token, ...data } = JSON.parse(fs.readFileSync(file, "utf8"));
  const { pid } = data;
  if (!Number.isSafeInteger(pid) || pid < 1 || name !== pid + "-" + token) throw new Error("Invalid preview owner");
  // The PID alone can be reused after a crash. Allow time for synchronous Hub builds.
  let live = Date.now() - Number(info.mtimeMs) < 120_000;
  if (live) {
    try { process.kill(pid, 0); } catch (error) {
      if (error.code !== "ESRCH") throw error;
      live = false;
    }
  }
  return { file, data, live };
}

function active() {
  try {
    const owner = lease();
    if (!owner?.live) return;
    const data = owner.data;
    if (!/^[a-f0-9-]{36}$/.test(data.build)) return;
    const dir = path.join(root, data.build);
    if (!directory(dir) || (data.client && !directory(path.join(dir, "client")))) return;
    if (data.server && (!/^[a-f0-9]{64}$/.test(data.server) || !directory(path.join(root, data.server)))) return;
    return data;
  } catch {
    // No complete, live build.
  }
}

function acquire() {
  fs.mkdirSync(root, { recursive: true });
  const previous = lease();
  if (previous?.live) throw new Error("Stop the other plugin:dev watcher for this TSPS checkout first.");
  if (previous) {
    // Remove only the observed stale token. A competing successor has a different name.
    fs.unlinkSync(previous.file);
    fs.rmdirSync(lock);
  }
  const token = randomUUID();
  const name = process.pid + "-" + token;
  const staging = fs.mkdtempSync(path.join(root, ".claim-"));
  const staged = directory(staging);
  try {
    fs.writeFileSync(path.join(staging, name), JSON.stringify({ pid: process.pid, token }), { flag: "wx" });
    // A populated directory cannot replace another populated directory.
    fs.renameSync(staging, lock);
  } catch (error) {
    if (directory(staging) === staged) {
      fs.rmSync(path.join(staging, name), { force: true });
      fs.rmdirSync(staging);
    }
    throw error;
  }
  const file = path.join(lock, name);
  watcher = { file, token, marker: stat(file).ino, root: directory(root), lock: directory(lock) };
  heartbeat = setInterval(() => {
    try {
      if (!ownsLease()) return clearInterval(heartbeat);
      const now = new Date();
      fs.utimesSync(watcher.file, now, now);
    } catch { clearInterval(heartbeat); }
  }, 10_000).unref();
}

function ownsLease() {
  try {
    return watcher && directory(root) === watcher.root && directory(lock) === watcher.lock &&
      stat(watcher.file)?.ino === watcher.marker && lease()?.file === watcher.file;
  } catch { return false; }
}

function create(dir) {
  fs.mkdirSync(dir);
  owned.set(dir, directory(dir));
}

function discard(dir) {
  if (!owned.has(dir)) return;
  try {
    if (ownsLease() && directory(dir) === owned.get(dir)) fs.rmSync(dir, { recursive: true });
  } catch (error) {
    console.warn("[plugin:dev] Skipped preview cleanup:", error.message);
  }
  owned.delete(dir);
}

function publish(zip, client) {
  if (!watcher) acquire();
  if (!ownsLease()) throw new Error("Lost preview watcher ownership");
  const build = randomUUID();
  const dir = path.join(root, build);
  let server;
  try {
    create(dir);
    if (zip) {
      const { readPluginZip, savePluginZip } = require("../server/plugins/tools/worldadmin/PluginZip.WorldAdmin");
      const bytes = fs.readFileSync(zip);
      const release = readPluginZip(bytes);
      const installed = path.join(__dirname, "../server/plugins/imported", release.manifest.id);
      if (fs.existsSync(installed)) throw new Error("Already installed at " + installed + ". Use a separate development checkout.");

      // Stable across client-only rebuilds, distinct from abandoned builds of other watchers.
      server = createHash("sha256").update(watcher.token).update(bytes).digest("hex");
      const target = path.join(root, server);
      if (server !== current?.server) {
        create(target);
        savePluginZip(target, release, []);
      } else if (directory(target) !== owned.get(target)) {
        throw new Error("Preview server directory changed");
      }
    }
    if (client) fs.cpSync(client, path.join(dir, "client"), {
      recursive: true,
      filter(source) {
        if (fs.lstatSync(source).isSymbolicLink()) throw new Error("Unexpected link in preview client");
        return true;
      },
    });
    const next = path.join(dir, "next.json");
    const data = { pid: process.pid, build, server, client: Boolean(client) };
    fs.writeFileSync(next, JSON.stringify({ ...data, token: watcher.token }), { flag: "wx" });
    if (!ownsLease()) throw new Error("Lost preview watcher ownership");
    const marker = stat(next).ino;
    fs.renameSync(next, watcher.file);
    watcher.marker = marker;
    if (current) {
      discard(path.join(root, current.build));
      if (current.server && current.server !== server) discard(path.join(root, current.server));
    }
    current = data;
  } catch (error) {
    if (server && server !== current?.server) discard(path.join(root, server));
    discard(dir);
    if (!current) stop();
    throw error;
  }
}

function stop() {
  clearInterval(heartbeat);
  if (ownsLease()) {
    for (const dir of owned.keys()) discard(dir);
    fs.unlinkSync(watcher.file);
    fs.rmdirSync(lock);
  }
  owned.clear();
  watcher = current = undefined;
}
module.exports = { root, active, publish, stop };
