// Shared only by plugin:dev, the local panel and the webpack dev server.
const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");

const root = path.join(__dirname, "../.plugin-preview");
const marker = path.join(root, "active.json");

function active() {
  try {
    const data = JSON.parse(fs.readFileSync(marker, "utf8"));
    if (!Number.isSafeInteger(data.pid) || data.pid <= 0 || !/^[a-f0-9-]{36}$/.test(data.build)) return;
    if (data.server && !/^[a-f0-9]{64}$/.test(data.server)) return;
    process.kill(data.pid, 0);
    return data;
  } catch {
    // No watcher, including after an unclean exit.
  }
}

function publish(zip, client) {
  const current = active();
  if (current && current.pid !== process.pid) throw new Error("Stop the other plugin:dev watcher for this TSPS checkout first.");
  const build = randomUUID();
  const dir = path.join(root, build);
  fs.mkdirSync(dir, { recursive: true });
  let server;
  try {
    if (zip) {
      const { readPluginZip, savePluginZip } = require("../server/plugins/tools/worldadmin/PluginZip.WorldAdmin");
      const bytes = fs.readFileSync(zip);
      const release = readPluginZip(bytes);
      const installed = path.join(__dirname, "../server/plugins/imported", release.manifest.id);
      if (fs.existsSync(installed)) throw new Error("Already installed at " + installed + ". Use a separate development checkout.");

      server = createHash("sha256").update(bytes).digest("hex");
      if (server !== current?.server) {
        const target = path.join(root, server);
        fs.rmSync(target, { recursive: true, force: true });
        savePluginZip(target, release, []);
      }
    }
    if (client) fs.cpSync(client, path.join(dir, "client"), { recursive: true });
    const next = path.join(dir, "next.json");
    fs.writeFileSync(next, JSON.stringify({ pid: process.pid, build, server, client: Boolean(client) }));
    fs.renameSync(next, marker);
  } catch (error) {
    if (server && server !== current?.server) fs.rmSync(path.join(root, server), { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  if (current) cleanup(current, server);
}

function cleanup(current, keepServer) {
  fs.rmSync(path.join(root, current.build), { recursive: true, force: true });
  if (current.server && current.server !== keepServer) fs.rmSync(path.join(root, current.server), { recursive: true, force: true });
}

function stop() {
  const current = active();
  if (current?.pid !== process.pid) return;
  fs.unlinkSync(marker);
  cleanup(current);
}
module.exports = { root, active, publish, stop };
