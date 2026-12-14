const fs = require("node:fs");
const path = require("node:path");

/** Persist renamed entries where Node can open and sync a directory. */
function syncDirectory(directory) {
  if (process.platform === "win32") return;
  let fd;
  try {
    fd = fs.openSync(directory, "r");
    fs.fsyncSync(fd);
  } catch (error) {
    if (!["EINVAL", "ENOSYS", "ENOTSUP", "ERR_NOT_IMPLEMENTED"].includes(error.code) &&
        !String(error.message).includes("Method not implemented")) throw error;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function ensureDirectory(directory) {
  const firstCreated = fs.mkdirSync(directory, { recursive: true });
  if (firstCreated === undefined || process.platform === "win32") return;
  // A newly created save directory also needs to survive the restart.
  const existingParent = path.dirname(path.resolve(firstCreated));
  let parent = path.dirname(path.resolve(directory));
  while (parent !== existingParent) {
    syncDirectory(parent);
    parent = path.dirname(parent);
  }
  syncDirectory(existingParent);
}

module.exports = { syncDirectory, ensureDirectory };
