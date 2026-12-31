"use strict";
// Dated copies of the player's characters, settings and add-ons, laid out like the tsps folder itself, so
// restoring one is copying it back over the folder.
const fs = require("node:fs");
const path = require("node:path");
const { copySafely, layout, writeJson, readInstall } = require("./layout.cjs");
const { gitIn } = require("./git.cjs");
const { GAME_DATA, SAVES } = require("./playerdata.cjs");

const KEEP = 20;
const ALSO = [".env", "server/.env", "client/.env", "server/data/definitions/world.local.json", "server/data/map-edits", "server/data/map-editor-backups",
  "server/data/client-artwork", "server/data/assets", "server/plugins/imported", "runelite-gateway/keys"];

/** A consistent copy, taken by SQLite itself, so it works while the game is saving. */
function copyDatabase(from, to) {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(from, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout=5000");
    db.exec(`VACUUM INTO '${to.replaceAll("'", "''")}'`);
  } finally { db.close(); }
}

function prune(backups, keep) {
  const ours = fs.readdirSync(backups).filter(name => fs.existsSync(path.join(backups, name, "backup.json"))).sort();
  for (const name of ours.slice(0, Math.max(0, ours.length - keep))) fs.rmSync(path.join(backups, name), { recursive: true, force: true });
}

/** NPCs placed and items made in the game, in their own folder: copying them over a newer version would undo what it added. */
function copyGameData(root, folder) {
  let changed = GAME_DATA.filter(name => fs.existsSync(path.join(root, name)));
  try {
    if (fs.existsSync(path.join(root, ".git"))) changed = gitIn(root).names("diff", "--name-only", "-z", "HEAD", "--", ...changed);
  } catch {} // Not a working clone: keep them all.
  for (const name of changed) copySafely(path.join(root, name), path.join(folder, "placed npcs and custom items", name));
}

function backup(root, { reason, now = new Date(), keep = KEEP }) {
  const { backups, saves } = layout(root);
  const database = path.join(saves, "players.sqlite");
  if (!fs.existsSync(database) && !fs.existsSync(path.join(saves, "characters"))) return null;
  const folder = path.join(backups, now.toISOString().replace(/[:.]/g, "-"));
  const partial = `${folder}.partial`;
  fs.rmSync(partial, { recursive: true, force: true });
  try {
    fs.mkdirSync(path.join(partial, SAVES), { recursive: true });
    if (fs.existsSync(database)) copyDatabase(database, path.join(partial, SAVES, "players.sqlite"));
    for (const name of fs.readdirSync(saves)) {
      if (name === "players.sqlite" || /\.(pid|tmp)$|-(wal|shm)$/.test(name)) continue;
      copySafely(path.join(saves, name), path.join(partial, SAVES, name));
    }
    for (const name of ALSO) if (fs.existsSync(path.join(root, name))) copySafely(path.join(root, name), path.join(partial, name));
    copyGameData(root, partial);
    writeJson(path.join(partial, "backup.json"), { created: now.toISOString(), reason, revision: readInstall(root).revision ?? null });
    fs.renameSync(partial, folder);
  } catch (error) {
    try { fs.rmSync(partial, { recursive: true, force: true }); } catch {}
    throw error;
  }
  prune(backups, keep);
  return folder;
}

module.exports = { backup };
