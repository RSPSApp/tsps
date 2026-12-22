/**
 * Recovery files: the state of a character whose save was refused, written as the server stops, for an operator to
 * restore with scripts/recover-saves.mjs. They hold what a save holds, the password hash included: only the server's
 * user can read them, and nothing of them is logged but the character's key and the file. See docs/player-saves.md.
 */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const FORMAT = 1;
const UNUSED = ".json";
const USED = ".json.used";
/** A save's key: the normalised name, prefixed for any profile but the main one (`league:bob`). */
const KEY = /^(?:[a-z0-9-]+:)?[a-z0-9_]+$/;

/** A `base` no stored save has: that one has already moved on from the state in the file. */
const MOVED_ON = "moved on";

const hashOf = (text) => crypto.createHash("sha256").update(text).digest("hex");

/**
 * The save as JSON even when it can't be stored: a value JSON has no form for is left out and named in `omitted`.
 * `replacer` is the backend's own.
 */
function describeSave(save, replacer) {
  const omitted = [];
  const paths = new Map();
  const parents = [];
  const json = JSON.stringify(save, function (name, entry) {
    while (parents.length > 0 && parents[parents.length - 1] !== this) parents.pop();
    const at = [paths.get(this), name].filter(Boolean).join(".");
    const value = replacer(name, entry);
    if (typeof value === "number" && !Number.isFinite(value)) omitted.push(`${at} (${value})`);
    if (typeof value === "bigint" || (value !== null && typeof value === "object" && parents.includes(value))) {
      omitted.push(`${at} (${typeof value === "bigint" ? "bigint" : "a value inside itself"})`);
      return undefined;
    }
    if (value !== null && typeof value === "object") {
      parents.push(value);
      paths.set(value, at);
    }
    return value;
  });
  return { json, omitted };
}

function fsyncDirectory(directory) {
  let handle;
  try {
    handle = fs.openSync(directory, "r");
    fs.fsyncSync(handle);
  } catch {
    // Windows can't open a directory.
  } finally {
    if (handle !== undefined) fs.closeSync(handle);
  }
}

/** Writes `text` whole or not at all: a temporary file first, flushed, then renamed. `file` must not exist yet, unless `replace`. */
function writeWhole(file, text, { replace = false } = {}) {
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${crypto.randomBytes(8).toString("hex")}.tmp`);
  try {
    const handle = fs.openSync(temporary, "wx", 0o600);
    try {
      fs.writeFileSync(handle, text, "utf8");
      fs.fsyncSync(handle);
    } finally {
      fs.closeSync(handle);
    }
    if (!replace && fs.existsSync(file)) throw new Error(`${file} already exists`);
    fs.renameSync(temporary, file);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
  fsyncDirectory(path.dirname(file));
}

/**
 * Writes one character's state and returns the file. `record`: { backend, key, refusal, omitted, base, skillCount,
 * save }, with `base` the hash of the stored save it follows on from (null: none). The name has no part of the character's.
 */
function writeRecoveryFile(directory, record, now = new Date()) {
  if (!KEY.test(record.key)) throw new Error("Not a save key");
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const content = { format: FORMAT, writtenAt: now.toISOString(), ...record };
  const file = path.join(directory, `${content.writtenAt.replace(/[:.]/g, "-")}-${crypto.randomBytes(8).toString("hex")}${UNUSED}`);
  writeWhole(file, JSON.stringify({ ...content, checksum: hashOf(JSON.stringify(content)) }, null, 2));
  return file;
}

/** A recovery file's record; throws when it isn't one, or isn't as the server wrote it. */
function readRecoveryFile(file) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${file} can't be read as a recovery file: ${error.message}`);
  }
  const { checksum, ...content } = parsed ?? {};
  if (content.format !== FORMAT || !["sqlite", "json"].includes(content.backend) || !KEY.test(content.key ?? "")
    || !content.save || typeof content.save !== "object" || !Number.isInteger(content.skillCount)
    || (content.base !== null && typeof content.base !== "string")) {
    throw new Error(`${file} is not a recovery file`);
  }
  if (hashOf(JSON.stringify(content)) !== checksum) throw new Error(`${file} is incomplete or was changed since the server wrote it`);
  return content;
}

/** The files not restored yet, oldest first. */
function unusedRecoveryFiles(directory) {
  let names;
  try {
    names = fs.readdirSync(directory);
  } catch {
    return [];
  }
  return names.filter((name) => name.endsWith(UNUSED) && !name.startsWith(".")).sort().map((name) => path.join(directory, name));
}

/** At startup: names every file of this backend still to be restored. */
function warnUnused(directory, backend) {
  for (const file of unusedRecoveryFiles(directory)) {
    try {
      const record = readRecoveryFile(file);
      if (record.backend !== backend) continue;
      console.warn(`[persistence] ${record.key} has unsaved progress in ${file}, not restored yet. To restore it, stop the server and run "yarn saves:recover". Once they have played on, it is refused.`);
    } catch (error) {
      console.warn(`[persistence] Unreadable recovery file: ${error.message}`);
    }
  }
}

/** The refused saves in a backend's `failedWrites`. Any other failure (the disk, the writer, a state that can't be made) is thrown. */
function refusedSaves(failedWrites) {
  return [...failedWrites.values()].map((error) => {
    if (!error.unsaved) throw error;
    return { ...error.unsaved, refusal: error.message };
  });
}

/** Writes all of `refused` (refusedSaves), or none. `storedText(key)` is the stored save, null when there is none. */
function writeRefused(directory, refused, { backend, skillCount, storedText }) {
  const files = [];
  try {
    for (const { key, json, omitted, base, refusal } of refused) {
      const stored = base === undefined ? storedText(key) : null;
      files.push(writeRecoveryFile(directory, {
        backend, key, refusal, omitted: omitted ?? [], skillCount,
        base: base !== undefined ? base : typeof stored === "string" ? hashOf(stored) : null,
        save: JSON.parse(json),
      }));
    }
    return files;
  } catch (error) {
    for (const file of files) {
      try {
        fs.rmSync(file, { force: true });
      } catch (failure) {
        console.error(`[persistence] ${file} could not be removed; it is out of date: remove it by hand.`, failure);
      }
    }
    throw error;
  }
}

/** Marks a file as restored; it keeps its content. */
function markUsed(file) {
  const used = file.slice(0, -UNUSED.length) + USED;
  fs.renameSync(file, used);
  fsyncDirectory(path.dirname(file));
  return used;
}

module.exports = { MOVED_ON, USED, describeSave, hashOf, markUsed, readRecoveryFile, refusedSaves, unusedRecoveryFiles, warnUnused, writeRecoveryFile, writeRefused, writeWhole };
