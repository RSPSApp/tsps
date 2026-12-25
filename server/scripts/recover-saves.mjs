#!/usr/bin/env node
/**
 * Restores a character whose save was refused as the server stopped, from its recovery file
 * (docs/player-saves.md). Run it with the server stopped:
 *
 *   yarn saves:recover                              # the files not restored yet
 *   yarn saves:recover <file>                       # what restoring it would change
 *   yarn saves:recover <file> --apply [--repair]    # do it
 *   yarn saves:recover <file> --dismiss             # don't restore it; keeps the file. The server may run
 *                                                   # (a character that was never stored can only be restored)
 *
 * The character can't log in until one of the last two is done. It refuses a character whose stored save has changed since the file was written: they have played on, and what
 * they had then could come back beside what they have now. --apply copies what it replaces first, and marks the file
 * as used. The password and remembered logins stay the stored ones.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { isRunDirectly } from "./is-run-directly.mjs";

const require = createRequire(import.meta.url);
const { DISMISSED, NAME, USED, hashOf, mark, ownerOf, readRecoveryFile, unusedRecoveryFiles, writeWhole } = require("../plugins/persistence/RecoveryFile.js");
const { serverUsing } = require("../plugins/persistence/SavesInUse.js");
const { SqliteSaveHistory } = require("../plugins/persistence/SaveHistory.SqlitePlayerPersistence.js");
const { validateSerializedSave } = require("../plugins/persistence/ValidateSave.SqlitePlayerPersistence.js");

const CREDENTIALS = ["passwordHashWithSalt", "isDiscordLogin", "cachedDiscordAccessToken"];
const LOGIN_TOKENS = "login:tokens";
const EMPTY_SLOT = { id: -1, amount: 0, meta: null };
/** A new character's: for one that was never stored, which has no stored value to take. */
const NEW_POSITION = { x: 3222, y: 3218, z: 0 };
const HITPOINTS = 3;
const newSkill = (name, skill) => (name === "experience" ? (skill === HITPOINTS ? 1154 : 0) : skill === HITPOINTS ? 10 : 1);
const isNumber = (value) => typeof value === "number" && Number.isFinite(value);

function parseArgs(argv) {
  const args = { file: null, apply: false, repair: false, force: false, dismiss: false, database: null, characters: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (["--apply", "--repair", "--force", "--dismiss"].includes(arg)) args[arg.slice(2)] = true;
    else if (["--database", "--characters"].includes(arg)) {
      args[arg.slice(2)] = argv[++i];
      if (!argv[i]) throw new Error(`${arg} needs a path`);
    } else if (arg.startsWith("-") || args.file) throw new Error(`Unknown argument: ${arg}`);
    else args.file = arg;
  }
  if (args.dismiss && (!args.file || args.apply)) throw new Error("--dismiss needs one file, and not --apply");
  return args;
}

/** What the server would refuse, put right: an item slot is emptied, the rest comes from the stored save, or is a new character's without one. Returns what was done. */
function repair(save, stored) {
  const done = [];
  for (const name of ["inventory", "equipment"]) {
    (Array.isArray(save[name]) ? save[name] : []).forEach((item, slot) => {
      if (isNumber(item?.id) && isNumber(item?.amount)) return;
      done.push(`${name} slot ${slot + 1} (item ${item?.id ?? "?"}, amount ${item?.amount ?? "?"}) is emptied`);
      save[name][slot] = { ...EMPTY_SLOT };
    });
  }
  const from = stored ? "the stored one" : "a new character's";
  if (!["x", "y", "z"].every((axis) => isNumber(save.position?.[axis]))) {
    done.push(`the position is ${from}`);
    save.position = stored ? stored.position : { ...NEW_POSITION };
  }
  for (const name of ["level", "maxLevel", "experience"]) {
    (Array.isArray(save.skills?.[name]) ? save.skills[name] : []).forEach((value, skill) => {
      const known = stored ? stored.skills?.[name]?.[skill] : newSkill(name, skill);
      if (isNumber(value) || !isNumber(known)) return;
      done.push(`skill ${skill}'s ${name} is ${from}`);
      save.skills[name][skill] = known;
    });
  }
  return done;
}

function itemTotals(save) {
  const totals = new Map();
  const add = (where, items) => {
    for (const item of Array.isArray(items) ? items : []) {
      if (item?.id > 0) totals.set(`${where} ${item.id}`, (totals.get(`${where} ${item.id}`) ?? 0) + (item.amount ?? 0));
    }
  };
  add("inventory", save?.inventory);
  add("equipment", save?.equipment);
  for (const [, items] of save?.banks?.entries ?? []) add("bank", items);
  return totals;
}

/** The differences, without what a log shouldn't hold: attributes and other fields by name only. */
function differences(stored, save) {
  const lines = [];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const [before, after] = [itemTotals(stored), itemTotals(save)];
  for (const key of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    if (before.get(key) !== after.get(key)) lines.push(`${key.replace(" ", " item ")}: ${before.get(key) ?? 0} -> ${after.get(key) ?? 0}`);
  }
  (save.skills?.experience ?? []).forEach((value, skill) => {
    const old = stored?.skills?.experience?.[skill];
    if (old !== value) lines.push(`skill ${skill} experience: ${old ?? "-"} -> ${value}`);
  });
  const shown = new Set(["inventory", "equipment", "banks", "attributes"]);
  for (const key of new Set([...Object.keys(stored ?? {}), ...Object.keys(save)])) {
    if (!shown.has(key) && !same(stored?.[key], save[key])) lines.push(`${key} differs`);
  }
  for (const key of new Set([...Object.keys(stored?.attributes ?? {}), ...Object.keys(save.attributes ?? {})])) {
    if (!same(stored?.attributes?.[key], save.attributes?.[key])) lines.push(`attribute ${key} differs`);
  }
  return lines;
}

/** Whether there is a stored save for `key`. Only reads, so a server may be running. */
function isStored(backend, key, { databasePath, characters }) {
  if (backend === "json") return openJson(characters).read(key) !== null;
  if (!fs.existsSync(databasePath)) throw new Error(`No save database at ${databasePath}`);
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    database.exec("PRAGMA busy_timeout = 5000");
    return database.prepare("SELECT 1 FROM player_saves WHERE username = ?").get(key) !== undefined;
  } finally {
    database.close();
  }
}

/** The stored saves of a backend: `saves` is the database or folder the server marks as in use. */
function openSqlite(databasePath) {
  if (!fs.existsSync(databasePath)) throw new Error(`No save database at ${databasePath}`);
  const database = new DatabaseSync(databasePath);
  database.exec("PRAGMA busy_timeout = 5000");
  const find = database.prepare("SELECT save_json AS json FROM player_saves WHERE username = ?");
  return {
    read: (key) => find.get(key)?.json ?? null,
    replace(key, text, { stamp, savedAt, check, refuseRunning }) {
      const backup = path.join(path.dirname(databasePath), `players-before-recovery-${stamp}.sqlite`);
      database.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
      const history = new SqliteSaveHistory(database);
      database.exec("BEGIN IMMEDIATE");
      try {
        refuseRunning(); // the backup can take a while
        const current = find.get(key)?.json ?? null;
        check(current);
        if (current !== null) history.record(key, current, "pre-recovery", savedAt);
        database.prepare(`INSERT INTO player_saves (username, save_json, updated_at) VALUES (?, ?, ?)
          ON CONFLICT(username) DO UPDATE SET save_json = excluded.save_json, updated_at = excluded.updated_at`).run(key, text, savedAt);
        history.record(key, text, "recovery", savedAt);
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
      return backup;
    },
    close: () => database.close(),
  };
}

function openJson(characters, directory) {
  const fileOf = (key) => path.join(characters, `${key.replace(":", path.sep)}.json`);
  const read = (key) => (fs.existsSync(fileOf(key)) ? fs.readFileSync(fileOf(key), "utf8") : null);
  return {
    read,
    replace(key, text, { stamp, check, refuseRunning }) {
      const current = read(key);
      check(current);
      let backup = null;
      if (current !== null) {
        backup = path.join(directory, `before-recovery-${stamp}.json.bak`);
        writeWhole(backup, current);
      }
      fs.mkdirSync(path.dirname(fileOf(key)), { recursive: true });
      refuseRunning();
      writeWhole(fileOf(key), JSON.stringify(JSON.parse(text), null, 2), { replace: true });
      return backup;
    },
    close() {},
  };
}

export function run(argv, { log = console.log, now = new Date() } = {}) {
  const args = parseArgs(argv);
  const databasePath = path.resolve(args.database ?? process.env.PLAYER_SAVE_DATABASE_PATH ?? path.join(process.cwd(), "data", "saves", "players.sqlite"));
  const characters = path.resolve(args.characters ?? path.join(process.cwd(), "data", "saves", "characters"));
  if (!args.file) {
    const files = [...new Set([databasePath, characters].map((saves) => path.join(path.dirname(saves), "recovery")))].flatMap(unusedRecoveryFiles);
    for (const file of files) {
      try {
        const record = readRecoveryFile(file);
        log(`  ${record.key}  ${record.writtenAt}  ${file}`);
      } catch (error) {
        log(`  ${error.message}`);
      }
    }
    log(`${files.length} recovery file(s) neither restored nor dismissed.`);
    return { files };
  }

  const file = path.resolve(args.file);
  if (file.endsWith(USED)) throw new Error(`${file} was restored already`);
  if (file.endsWith(DISMISSED)) throw new Error(`${file} was dismissed`);
  if (!file.endsWith(".json")) throw new Error(`${file} is not a recovery file`);
  if (args.dismiss) {
    // Also for one that is damaged. A running server looks for the new name at the character's next login.
    if (!NAME.test(path.basename(file))) throw new Error(`${file} is not a recovery file`);
    const { key, backend } = ownerOf(file);
    if (key !== null && !isStored(backend, key, { databasePath, characters })) {
      throw new Error(`${key} has no stored save${backend === "json" ? ` in ${characters}` : ` in ${databasePath}`}. A character that was never stored can only be restored: stop the server and use --apply.`);
    }
    const dismissed = mark(file, DISMISSED);
    log(`Dismissed. The character can log in again, with their stored save. The file is kept as ${dismissed}.`);
    return { restored: false, dismissed };
  }
  const record = readRecoveryFile(file);
  const saves = record.backend === "sqlite" ? databasePath : characters;
  const refuseRunning = () => {
    const pid = serverUsing(saves);
    if (pid) throw new Error(`The server (pid ${pid}) is using ${saves}. Stop it first.`);
  };
  refuseRunning();

  const store = record.backend === "sqlite" ? openSqlite(databasePath) : openJson(characters, path.dirname(file));
  try {
    const storedText = store.read(record.key);
    const stored = storedText === null ? null : JSON.parse(storedText);
    const followsOn = (text) => (text === null ? null : hashOf(text)) === record.base;
    const newer = !followsOn(storedText);
    const save = record.save;
    log(`${record.key}, not saved at ${record.writtenAt}: ${record.refusal}`);
    for (const omitted of record.omitted ?? []) log(`  left out of the file: ${omitted}`);
    const repairs = repair(save, stored);
    for (const line of repairs) log(`  needs --repair: ${line}`);
    if (stored) {
      for (const field of CREDENTIALS) save[field] = stored[field];
      save.attributes = { ...(save.attributes ?? {}) };
      delete save.attributes[LOGIN_TOKENS];
      if (stored.attributes?.[LOGIN_TOKENS] !== undefined) save.attributes[LOGIN_TOKENS] = stored.attributes[LOGIN_TOKENS];
    }
    const text = JSON.stringify(save);
    validateSerializedSave(text, record.key, record.skillCount);
    log(stored ? "Stored save -> restored save:" : "There is no stored save; this one is added.");
    for (const line of differences(stored, save)) log(`  ${line}`);
    if (newer) {
      const message = `${record.key}'s stored save has changed since this file was written. Restoring it would bring back items they may have used or passed on since, and undo what they did.`;
      if (!args.force) throw new Error(`${message} Refused; --force restores it all the same.`);
      log(`WARNING: ${message}`);
    }
    if (!args.apply) {
      log("Nothing changed. Add --apply to restore it.");
      return { restored: false, newer, repairs: repairs.length };
    }
    if (repairs.length > 0 && !args.repair) throw new Error("This state can't be stored as it is. Add --repair to restore it with the changes above.");

    refuseRunning();
    const backup = store.replace(record.key, text, {
      stamp: now.toISOString().replace(/[:.]/g, "-"), savedAt: now.toISOString(), refuseRunning,
      check: (current) => { if (current !== storedText) throw new Error(`${record.key}'s stored save changed just now. Nothing was restored.`); },
    });
    if (backup) log(`Copied what it replaces to ${backup}.`);
    const used = mark(file, USED);
    log(`Restored ${record.key}. The file is now ${used}.`);
    return { restored: true, newer, repairs: repairs.length, backup, used };
  } finally {
    store.close();
  }
}

if (isRunDirectly(import.meta.url)) {
  try {
    run(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
