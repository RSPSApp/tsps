const fs = require("fs");

/**
 * Writes `<saves>.pid` while this server uses the saves, so the scripts that change them (rollback-saves.mjs,
 * recover-saves.mjs) can refuse to run under it. `saves` is the database, or the JSON backend's folder.
 */
function markInUse(saves) {
  const pidFile = `${saves}.pid`;
  fs.writeFileSync(pidFile, String(process.pid));
  process.once("exit", () => {
    try {
      if (fs.readFileSync(pidFile, "utf8") === String(process.pid)) fs.unlinkSync(pidFile);
    } catch {
      // Already gone.
    }
  });
}

/** The process id of the server using `saves`, or null. A file left by a crash doesn't count. */
function serverUsing(saves) {
  let pid;
  try {
    pid = Number(fs.readFileSync(`${saves}.pid`, "utf8"));
  } catch {
    return null;
  }
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    process.kill(pid, 0);
    return pid;
  } catch (error) {
    return error?.code === "EPERM" ? pid : null; // Running, as another user.
  }
}

module.exports = { markInUse, serverUsing };
