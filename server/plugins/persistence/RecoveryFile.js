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
const DISMISSED = ".json.dismissed";
/** The name the server gives a file: when, and random characters. */
const NAME = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-[0-9a-f]{16}\.json$/;
const LOG_INTERVAL_MS = 10 * 60 * 1000;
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
  writeWhole(file, textOf(content));
  return file;
}

const textOf = (content) => JSON.stringify({ ...content, checksum: hashOf(JSON.stringify(content)) }, null, 2);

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

/**
 * The files neither restored nor dismissed, oldest first. Only names the server gives count. One whose used or dismissed
 * copy exists is settled: an update of it (RecoveryHolds) can have put the name back meanwhile.
 */
function unusedRecoveryFiles(directory) {
  let names;
  try {
    names = fs.readdirSync(directory);
  } catch (error) {
    if (error.code !== "ENOENT") console.error(`[persistence] ${directory} can't be read: characters with unsaved progress there are not kept from logging in`, error);
    return [];
  }
  return names.filter((name) => NAME.test(name)).sort().map((name) => path.join(directory, name)).filter((file) => !settled(file));
}

const settled = (file) => [USED, DISMISSED].some((mark) => fs.existsSync(file.slice(0, -UNUSED.length) + mark));

/** Whose file it is, also of one that is damaged: { key, backend }, each null when it can't be told. */
function ownerOf(file) {
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    // Nothing to tell it from.
  }
  // The server writes both before anything of the save.
  const field = (name) => new RegExp(`^  "${name}": "([^"]*)",?$`, "m").exec(text)?.[1] ?? null;
  const key = field("key");
  return { key: key !== null && KEY.test(key) ? key : null, backend: field("backend") };
}

/**
 * The characters with an unused recovery file: they can't log in until it is restored or dismissed, or they would play on
 * from the older stored save and it could no longer be restored. Read once, at startup; a login only looks at the
 * character's own files.
 */
class RecoveryHolds {
  /** Names every file of this backend and holds its character. */
  constructor(directory, backend) {
    /** Save key -> its files. */
    this.files = new Map();
    /** Save key -> when a refused login was last logged. */
    this.logged = new Map();
    /** Save key -> the updates of its files, one after another. */
    this.updates = new Map();
    for (const file of unusedRecoveryFiles(directory)) {
      let { key, backend: owner } = ownerOf(file);
      let damage = null;
      try {
        ({ key, backend: owner } = readRecoveryFile(file));
      } catch (error) {
        damage = error.message;
      }
      if (owner !== null && owner !== backend) continue;
      if (key === null) {
        console.error(`[persistence] Unreadable recovery file: ${damage}. It doesn't say whose it is, so nobody is kept from logging in for it.`);
        continue;
      }
      this.files.set(key, [...(this.files.get(key) ?? []), file]);
      console.warn(damage
        ? `[persistence] ${key} can't log in: their recovery file is damaged. ${damage}. Once it is dealt with, dismiss it with "yarn saves:recover ${file} --dismiss".`
        : `[persistence] ${key} can't log in: they have unsaved progress in ${file}. Stop the server and restore it, or dismiss it, with "yarn saves:recover".`);
    }
  }

  /** The character's files still to be restored or dismissed. Dismissing one takes effect at once. */
  of(key) {
    const files = this.files.get(key);
    if (!files) return [];
    const left = files.filter((file) => !settled(file));
    if (left.length > 0) this.files.set(key, left);
    else {
      this.files.delete(key);
      console.info(`[persistence] ${key} can log in again: no recovery file is left`);
    }
    return left;
  }

  /** The password hash in the character's newest file, "" when it can't be read there; null without a file. */
  passwordOf(key) {
    const file = this.of(key).at(-1);
    if (file === undefined) return null;
    try {
      return String(readRecoveryFile(file).save.passwordHashWithSalt ?? "");
    } catch {
      return "";
    }
  }

  /** Logs a login that was refused, at most once in ten minutes for each character. */
  logRefused(key, now = Date.now()) {
    if (now - (this.logged.get(key) ?? -Infinity) < LOG_INTERVAL_MS) return;
    this.logged.set(key, now);
    console.warn(`[login] ${key} was refused: unsaved progress in ${(this.files.get(key) ?? []).join(", ")}`);
  }

  /**
   * The stored save is about to go from `before` to `after` (texts; null: none) through an offline update: once `stored`,
   * the same is done to the character's files, so restoring one keeps the update. `change(save)` returns the changed
   * save. A file it can't be done to stays as it is, and is then refused without --force.
   */
  follow(key, { stored, before, after, change }) {
    const done = (this.updates.get(key) ?? Promise.resolve()).then(async () => {
      try {
        await stored;
      } catch {
        return; // Nothing was stored; the caller hears of it.
      }
      for (const file of this.of(key)) {
        try {
          const content = readRecoveryFile(file);
          const followed = content.base === (before === null ? null : hashOf(before));
          const next = { ...content, save: change(content.save), base: followed ? hashOf(after) : content.base };
          writeWhole(file, textOf(next), { replace: true });
        } catch (error) {
          console.error(`[persistence] An update to ${key} is stored, but not in ${file}: restoring that would undo it, so it is refused without --force`, error);
        }
      }
    });
    this.updates.set(key, done);
    void done.then(() => { if (this.updates.get(key) === done) this.updates.delete(key); });
    return done;
  }

  /** The character is deleted: their files are kept, but no longer hold a new one of the name. */
  dismissAll(key) {
    for (const file of this.of(key)) {
      try {
        console.info(`[persistence] ${key} was deleted; their recovery file is now ${mark(file, DISMISSED)}`);
      } catch (error) {
        console.error(`[persistence] ${key} was deleted, but ${file} could not be dismissed: a new character of that name can't log in until it is`, error);
      }
    }
    this.of(key);
  }
}

/** `raw` with what differs between `before` and `after`, both plain JSON: the rest of it, what can't be stored included, stays. */
function withChanges(raw, before, after) {
  const plain = (value) => value !== null && typeof value === "object";
  if (JSON.stringify(before) === JSON.stringify(after)) return raw;
  if (![raw, before, after].every(plain) || new Set([raw, before, after].map(Array.isArray)).size > 1) return after;
  if (before.id !== after.id) return after; // Another item.
  if (Array.isArray(raw)) {
    return after.map((value, i) => (i < before.length && i < raw.length ? withChanges(raw[i], before[i], value) : value));
  }
  const result = { ...raw };
  for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!(name in after)) delete result[name];
    else if (name in raw && name in before) result[name] = withChanges(raw[name], before[name], after[name]);
    else if (JSON.stringify(before[name]) !== JSON.stringify(after[name])) result[name] = after[name];
  }
  return result;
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

/** Marks a file as restored (USED) or not to be restored (DISMISSED); it keeps its content. */
function mark(file, as) {
  const marked = file.slice(0, -UNUSED.length) + as;
  fs.renameSync(file, marked);
  fsyncDirectory(path.dirname(file));
  return marked;
}

module.exports = {
  DISMISSED, MOVED_ON, NAME, RecoveryHolds, USED, describeSave, hashOf, mark, ownerOf, readRecoveryFile, refusedSaves, unusedRecoveryFiles,
  withChanges, writeRecoveryFile, writeRefused, writeWhole,
};
