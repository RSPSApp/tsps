const fs = require("fs");
const path = require("path");
const { Worker } = require("worker_threads");
const { PrayerData } = require("../../src/main/typescript/elvarg/game/content/PrayerHandler");
const { Skills } = require("../../src/main/typescript/elvarg/game/content/skill/SkillManager");
const { PlayerPersistence } = require("../../src/main/typescript/elvarg/game/entity/impl/player/persistence/PlayerPersistence");
const { MAIN_PROFILE, profileStorageKey, SaveLinks, SavesUnavailableError } = PlayerPersistence;
const { PlayerSave } = require("../../src/main/typescript/elvarg/game/entity/impl/player/persistence/PlayerSave");
const { Item } = require("../../src/main/typescript/elvarg/game/model/Item");
const { Location } = require("../../src/main/typescript/elvarg/game/model/Location");
const { MagicSpellbook } = require("../../src/main/typescript/elvarg/game/model/MagicSpellbook");
const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");
const { SkullType } = require("../../src/main/typescript/elvarg/game/model/SkullType");
const { DonatorRights } = require("../../src/main/typescript/elvarg/game/model/rights/DonatorRights");
const { PlayerRights } = require("../../src/main/typescript/elvarg/game/model/rights/PlayerRights");
const { Misc } = require("../../src/main/typescript/elvarg/util/Misc");
const { SqliteSaveHistory, PRE_ROLLBACK_REASON, ROLLBACK_REASON } = require("./SaveHistory.SqlitePlayerPersistence");
const { createWriter } = require("./SaveWorker.SqlitePlayerPersistence");
const { MOVED_ON, RecoveryHolds, describeSave, hashOf, refusedSaves, withChanges, writeRefused } = require("./RecoveryFile");
const { isBrowserHost } = require("./IndexedDbPersistenceHandoff");
const { markInUse } = require("./SavesInUse");
const { validateSerializedSave } = require("./ValidateSave.SqlitePlayerPersistence");

/** Consecutive startup failures before flushing reports an unavailable writer. */
const MAX_WRITER_FAILURES = 3;
/** How long an opening waits for another process that holds the database, and how often it tries again. */
const OPEN_WAIT_MS = 5000;
const OPEN_RETRY_MS = 50;
const SQLITE_BUSY = 5;
/** The history's reason for a save made along with a linked player's. */
const LINKED_REASON = "linked";

function legacyJsonImportEnabled() {
  const value = String(process.env.PLAYER_SAVE_IMPORT_LEGACY_JSON ?? "0")
    .trim()
    .toLowerCase();
  return value !== "0" && value !== "false" && value !== "off" && value !== "no";
}

class SqlitePlayerPersistence extends PlayerPersistence {
  static LEGACY_SAVE_DIRECTORY = process.env.LEGACY_PLAYER_SAVE_DIRECTORY
    ? path.resolve(process.env.LEGACY_PLAYER_SAVE_DIRECTORY)
    : path.join(process.cwd(), "data", "saves", "characters");
  static DATABASE_PATH = process.env.PLAYER_SAVE_DATABASE_PATH
    ? path.resolve(process.env.PLAYER_SAVE_DATABASE_PATH)
    : path.join(process.cwd(), "data", "saves", "players.sqlite");
  static IMPORT_LEGACY_JSON = legacyJsonImportEnabled();

  constructor() {
    super();
    this.prayerByConfig = new Map();
    for (const prayer of PrayerData.values()) {
      this.prayerByConfig.set(prayer.configId, prayer);
    }

    fs.mkdirSync(path.dirname(SqlitePlayerPersistence.DATABASE_PATH), { recursive: true });
    this.openDatabase();
    this.findSave = this.database.prepare(
      "SELECT save_json AS saveJson FROM player_saves WHERE username = ?"
    );
    markInUse(SqlitePlayerPersistence.DATABASE_PATH);
    this.checkpointWriter = createWriter(this.database, SkillManager.AMOUNT_OF_SKILLS);
    if (SqlitePlayerPersistence.IMPORT_LEGACY_JSON) {
      this.importLegacySaves();
    } else {
      console.debug("[persistence] legacy JSON import is disabled");
    }
    /** Saves sent to the writer and not yet committed: username -> { seq, since, json, writes, offline, joined }. `since`: the message this state was first sent in. Loads read these first. */
    this.unwritten = new Map();
    /**
     * The newest state of a character that wasn't stored, though it could be (the disk failed it, or a partner's save was
     * refused): username -> { since, json, writes, joined }. Loads read it; a shutdown sends it again. `joined`: the
     * players it was to be stored together with (see withJoined).
     */
    this.unstored = new Map();
    /** Keys whose delete the writer hasn't committed: key -> seq. load/exists treat them as absent. */
    this.deleted = new Map();
    /** Messages the writer hasn't answered, by seq, to resend if it dies. */
    this.inFlight = new Map();
    /** username -> the error of the newest failed save, with its `seq`, and for a refused one the `unsaved` state (RecoveryFile). */
    this.failedWrites = new Map();
    /** Callers waiting for one message's answer: seq -> [{ resolve, reject, username }] (see waitForWrite). */
    this.writeWaiters = new Map();
    /** username -> [{ seq, state }]: what left the player before the save in message `seq` (SaveLinks), settled once that or a later one is stored. */
    this.unsettled = new Map();
    this.links = new SaveLinks();
    this.idleWaiters = [];
    this.sequence = 0;
    this.writerFailures = 0;
    this.startWriter();
  }

  /**
   * Opens the database, waiting for one another process holds. SQLite's own wait (busy_timeout) covers most of it, but not
   * two processes that make a new file at once: one of them is refused straight away, so that is tried again here.
   */
  openDatabase() {
    // Not at the top of the file: a Node without SQLite must fail as saves that can't be opened (see register).
    const { DatabaseSync } = require("node:sqlite");
    const deadline = Date.now() + OPEN_WAIT_MS;
    for (;;) {
      const database = new DatabaseSync(SqlitePlayerPersistence.DATABASE_PATH);
      try {
        // The wait comes first: switching to WAL needs the file too, and fails at once without it.
        database.exec(`
          PRAGMA busy_timeout = ${Math.max(1, deadline - Date.now())};
          PRAGMA journal_mode = WAL;
          PRAGMA foreign_keys = ON;
          PRAGMA synchronous = FULL;

          CREATE TABLE IF NOT EXISTS player_saves (
            username TEXT PRIMARY KEY,
            save_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
        `);
        const history = new SqliteSaveHistory(database);
        database.exec(`PRAGMA busy_timeout = ${OPEN_WAIT_MS}`);
        // Only explicit checkpoints write here. Ordinary saves use the worker at NORMAL.
        this.database = database;
        this.history = history;
        return;
      } catch (error) {
        database.close();
        if ((error?.errcode & 0xff) !== SQLITE_BUSY || Date.now() + OPEN_RETRY_MS >= deadline) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, OPEN_RETRY_MS);
      }
    }
  }

  /**
   * Starts the writer thread. It is only kept referenced while it has work, so an idle writer
   * doesn't hold the process open. If it dies, a new one gets every unanswered message again;
   * repeated startup failures are reported instead of blocking the game thread with disk writes.
   */
  startWriter() {
    const writer = new Worker(path.join(__dirname, "SaveWorker.SqlitePlayerPersistence.js"), {
      workerData: { databasePath: SqlitePlayerPersistence.DATABASE_PATH, skillCount: SkillManager.AMOUNT_OF_SKILLS },
    });
    this.writer = writer;
    writer.on("message", (answer) => {
      if (answer.ready) this.writerFailures = 0;
      else this.onWritten(answer);
    });
    writer.on("error", (error) => console.error("[persistence] SQLite save writer failed", error));
    writer.on("exit", (code) => {
      if (this.writer !== writer) return;
      this.writerFailures++;
      if (this.writerFailures >= MAX_WRITER_FAILURES) {
        this.writer = null;
        const error = new Error(`SQLite save writer unavailable after ${this.writerFailures} startup failures (exit ${code})`);
        console.error("[persistence]", error);
        this.writerError = error;
        for (const resolve of this.idleWaiters.splice(0)) resolve();
        for (const waiter of [...this.writeWaiters.values()].flat()) waiter.reject(error);
        this.writeWaiters.clear();
        return;
      }
      console.error(`[persistence] SQLite save writer exited (${code}); restarting it with ${this.inFlight.size} unwritten save(s)`);
      this.startWriter();
      this.resend();
    });
    if (this.inFlight.size === 0) writer.unref();
  }

  /** After one that gave up: a new writer, with everything unanswered sent again. */
  restartWriter() {
    this.writerFailures = 0;
    this.writerError = null;
    this.startWriter();
    this.resend();
  }

  /** Everything unanswered, some of it stored already perhaps: in one go, or an older save could stand until the newer one follows. */
  resend() {
    if (this.inFlight.size > 0) this.writer.postMessage({ resent: [...this.inFlight.values()] });
  }

  /** Sends one player's writes to the writer; a row write is what load() returns until it's committed. */
  enqueue(username, writes) {
    return this.enqueueTogether([{ username, writes }]);
  }

  /**
   * Players whose joined write (a trade) isn't known to be stored stay joined until one is, whether the disk failed it or
   * it is still on its way: a save of one takes the others' newest state along, or only one side of the trade could be stored.
   */
  withJoined(players) {
    const all = new Map(players.map((player) => [player.username, player]));
    for (const username of all.keys()) {
      for (const other of [this.unwritten, this.unstored].flatMap((saves) => [...(saves.get(username)?.joined ?? [])])) {
        const newest = this.unwritten.get(other) ?? this.unstored.get(other);
        if (all.has(other) || !newest || this.deleted.has(other)) continue;
        all.set(other, { username: other, writes: newest.writes, since: newest.since, offline: newest.offline });
      }
    }
    return [...all.values()];
  }

  /** Several players' writes as one message: the writer commits all of them or none. */
  enqueueTogether(players) {
    return this.send(this.withJoined(players));
  }

  send(players) {
    const joined = players.length > 1 ? players.map((player) => player.username) : [];
    const seq = ++this.sequence;
    const message = { seq, savedAt: new Date().toISOString(), players };
    for (const { username, writes, offline, since = seq } of players) {
      const row = writes.find((write) => write.kind === "row");
      if (row) {
        this.unwritten.set(username, { seq, since, json: row.json, writes, offline, joined });
        this.deleted.delete(username);
      }
    }
    this.inFlight.set(seq, message);
    if (!this.writer) this.restartWriter();
    else {
      if (this.inFlight.size === 1) this.writer.ref();
      this.writer.postMessage(message);
    }
    return seq;
  }

  /**
   * Resolves once the writer commits message `seq`; rejects if that message (only) failed. With `username`, one refused
   * for another player's save isn't the end: it waits for the message that has theirs again.
   */
  waitForWrite(seq, username) {
    if (!this.inFlight.has(seq)) return Promise.resolve();
    if (this.writerError) return Promise.reject(this.writerError);
    return new Promise((resolve, reject) => {
      const waiters = this.writeWaiters.get(seq) ?? [];
      this.writeWaiters.set(seq, [...waiters, { resolve, reject, username }]);
    });
  }

  async writeDone(username, profile = MAIN_PROFILE) {
    const key = this.saveKey(username, profile);
    const waiting = this.unwritten.get(key);
    if (waiting) return this.waitForWrite(waiting.seq, key);
    if (this.failedWrites.has(key)) throw this.failedWrites.get(key);
  }

  onWritten({ seq, ok, error, refused }) {
    const players = this.inFlight.get(seq)?.players ?? [];
    this.inFlight.delete(seq);
    const waiters = this.writeWaiters.get(seq) ?? [];
    this.writeWaiters.delete(seq);
    // Nothing of a failed message was written: each player's previous save stays.
    if (!ok) console.error(`[persistence] Failed to save ${(refused ?? players.map((player) => player.username)).join(" and ")}: ${error}`);
    const spared = this.sparedOf(players, refused);
    const again = players.filter(({ username }) => spared.has(username) && this.unwritten.get(username)?.seq === seq);
    for (const { username, writes, offline, since = seq } of players) {
      if (this.unwritten.get(username)?.seq === seq) this.unwritten.delete(username);
      if (this.deleted.get(username) === seq) this.deleted.delete(username);
      if (ok) this.settle(username, since);
      const row = writes.find((write) => write.kind === "row");
      if (!(this.unstored.get(username)?.since > since)) {
        if (ok) this.unstored.delete(username);
        else if (row && (!refused || spared.has(username)) && !offline) {
          const joined = new Set([...(this.unstored.get(username)?.joined ?? []), ...players.map((player) => player.username)]);
          this.unstored.set(username, { since, json: row.json, writes, joined });
        }
      }
      const failed = this.failedWrites.get(username);
      // Neither an older answer nor an offline update settles what the player has unsaved. A failed update is its caller's.
      // One sent along with another's save wasn't refused itself.
      if (spared.has(username) || failed?.seq > since || (offline && (!ok || failed?.unsaved)) || (refused && since !== seq)) continue;
      if (ok) this.failedWrites.delete(username);
      else {
        // An offline update sent meanwhile was made to the stored save, not to this state: the file doesn't follow on from it.
        const base = this.unwritten.get(username)?.offline ? MOVED_ON : undefined;
        this.failedWrites.set(username, Object.assign(new Error(error), { seq: since, unsaved: row && refused ? { key: username, json: row.json, base } : undefined }));
      }
    }
    if (again.length > 0) this.enqueueTogether(again.map((player) => ({ since: seq, ...player })));
    for (const waiter of waiters) {
      const next = spared.has(waiter.username) ? this.unwritten.get(waiter.username)?.seq : undefined;
      if (ok) waiter.resolve();
      else if (next !== undefined) this.waitForWrite(next, waiter.username).then(waiter.resolve, waiter.reject);
      else waiter.reject(new Error(error));
    }
    if (this.inFlight.size === 0) {
      this.writer?.unref();
      for (const resolve of this.idleWaiters.splice(0)) resolve();
    }
  }

  /** The player's state first sent in message `since` is stored: nothing that left them before it needs their save any more. */
  settle(username, since) {
    const left = this.unsettled.get(username)?.filter((entry) => {
      if (entry.seq <= since) entry.state.player = null;
      return entry.seq > since;
    });
    if (left?.length > 0) this.unsettled.set(username, left);
    else this.unsettled.delete(username);
  }

  /**
   * The players of a refused message whose own save could be stored: theirs is sent again, with the others' last state
   * that could be (`unstored`), so a trade between them stays whole. Not when their save was made in one go with a
   * refused one: that trade can't be stored on both sides, and on one side alone its items would be there twice or not at all.
   * One only linked with them (SaveLinks) holds nobody back, nor is held back.
   */
  sparedOf(players, refused = []) {
    const together = players.filter((player) => player.since === undefined && !player.linked);
    const split = together.some((player) => refused.includes(player.username));
    return new Set(players.filter((player) => refused.length > 0 && !refused.includes(player.username) && !(split && together.includes(player)))
      .map((player) => player.username));
  }

  /** Waits until the writer has committed everything sent so far (shutdown awaits this), or with `player` their newest save. */
  async flush(player) {
    await super.flush(player);
    if (player) return this.writeDone(player.getUsername(), player.getProfile?.() ?? MAIN_PROFILE);
    if (this.writerError) throw this.writerError;
    if (this.inFlight.size > 0) await new Promise((resolve) => this.idleWaiters.push(resolve));
    if (this.writerError) throw this.writerError;
    if (this.failedWrites.size > 0) throw this.failedWrites.values().next().value;
  }

  /** Sends the saves that weren't stored again, joined ones together. */
  retryUnstored() {
    for (const [username, { since, writes }] of [...this.unstored]) {
      if (!this.unwritten.has(username)) this.enqueueTogether([{ username, writes, since }]);
    }
  }

  /** The player's newest save JSON: one waiting for the writer, else one that wasn't stored, else the stored one. */
  currentJson(username) {
    if (this.deleted.has(username)) return undefined;
    return (this.unwritten.get(username) ?? this.unstored.get(username))?.json ?? this.findSave.get(username)?.saveJson;
  }

  /** The row key: the normalised name, prefixed for any profile but the main one (`league:bob`). */
  saveKey(username, profile = MAIN_PROFILE) {
    return profileStorageKey(this.normalizeUsername(username), profile);
  }

  load(username, profile = MAIN_PROFILE) {
    const json = this.currentJson(this.saveKey(username, profile));
    if (typeof json !== "string") {
      return null;
    }
    const parsed = JSON.parse(json, this.reviver.bind(this));
    return this.hydratePlayerSave(parsed);
  }

  /**
   * Writes the player's save and, for a real player, a copy in the save history. Only the JSON is made
   * here, on the tick: the writer thread validates and stores it.
   */
  save(player, reason = "save") {
    this.saveTogether([player], reason);
  }

  /**
   * Every save is made before any is sent, and they go as one message: all of them are stored or none. Players linked with
   * them (SaveLinks) go along; one of those whose save is refused is left out.
   */
  saveTogether(players, reason = "save") {
    this.saveJoinedFirst(players);
    const asked = this.savable(players, reason);
    if (asked.length === 0) return;
    const saves = asked.map((player) => {
      try {
        return this.writesOf(player, reason);
      } catch (error) {
        this.noteRefused(player, error);
        this.links.drop(player);
        throw error;
      }
    });
    // One who left and logged in again can be linked as both: those in the world first, whose state follows on from the last save.
    const linked = this.linkedWith(asked).sort((a, b) => Number(!!a.hasLeftWorld?.()) - Number(!!b.hasLeftWorld?.()));
    for (const player of linked) {
      if (player.hasLeftWorld?.()) {
        const username = this.keyOf(player);
        const last = this.unwritten.get(username) ?? this.unstored.get(username);
        if (last && !this.deleted.has(username) && !saves.some((save) => save.username === username)) saves.push({ username, writes: last.writes, since: last.since, offline: last.offline });
        continue;
      }
      try {
        saves.push({ ...this.writesOf(player, LINKED_REASON), linked: true });
      } catch (error) {
        this.noteRefused(player, error);
        console.error(`[persistence] Could not snapshot ${player.getUsername()}, linked with a player being saved`, error);
      }
    }
    const states = this.saveSent([...asked, ...linked]);
    const seq = this.enqueueTogether(saves);
    for (const [player, state] of states) {
      const username = this.keyOf(player);
      this.unsettled.set(username, [...(this.unsettled.get(username) ?? []), { seq, state }]);
    }
  }

  keyOf(player) {
    return this.saveKey(player.getUsername(), player.getProfile?.() ?? MAIN_PROFILE);
  }

  /** A save that couldn't even be made: what the player has unsaved is kept for a shutdown, as for one the writer refuses. */
  noteRefused(player, error) {
    const key = this.saveKey(player.getUsername(), player.getProfile?.() ?? MAIN_PROFILE);
    let unsaved;
    try {
      unsaved = { key, ...describeSave(PlayerSave.fromPlayer(player), this.replacer.bind(this)) };
    } catch {
      // Nothing to write to a file: a shutdown is cancelled instead.
    }
    this.failedWrites.set(key, Object.assign(new Error(error?.message ?? String(error)), { seq: ++this.sequence, unsaved }));
  }

  async refusedAtShutdown() {
    this.settleRequests();
    if (this.writerError) this.restartWriter();
    // A character's own failed save is settled below; anything else ends it here.
    const flush = () => this.flush().catch((error) => { if (![...this.failedWrites.values()].includes(error)) throw error; });
    await flush();
    if (this.unstored.size > 0) {
      this.retryUnstored();
      await flush();
    }
    return refusedSaves(this.failedWrites);
  }

  writeRecoveryFiles(refused) {
    return writeRefused(SqlitePlayerPersistence.recoveryDirectory(), refused, {
      backend: "sqlite", skillCount: SkillManager.AMOUNT_OF_SKILLS, storedText: (key) => this.findSave.get(key)?.saveJson,
    });
  }

  opened() {
    this.recoveryHolds = new RecoveryHolds(SqlitePlayerPersistence.recoveryDirectory(), "sqlite");
  }

  heldFromLogin(username, profile = MAIN_PROFILE, { log = false } = {}) {
    const key = this.saveKey(username, profile);
    const held = (this.recoveryHolds?.of(key).length ?? 0) > 0;
    if (held && log) this.recoveryHolds.logRefused(key);
    return held;
  }

  heldPassword(username, profile) {
    return this.recoveryHolds?.passwordOf(this.saveKey(username, profile)) ?? null;
  }

  savedText(username, profile) {
    return this.currentJson(this.saveKey(username, profile)) ?? null;
  }

  followHeld(username, profile, update, { before, after, stored }) {
    const plain = (save) => JSON.parse(JSON.stringify(save, this.replacer.bind(this)));
    const change = (raw) => {
      const save = this.hydratePlayerSave(JSON.parse(JSON.stringify(raw), this.reviver.bind(this)));
      const was = plain(save);
      update(save);
      return withChanges(raw, was, plain(save));
    };
    return this.recoveryHolds.follow(this.saveKey(username, profile), { stored, before, after, change });
  }

  static recoveryDirectory() {
    return path.join(path.dirname(SqlitePlayerPersistence.DATABASE_PATH), "recovery");
  }

  writesOf(player, reason) {
    const username = this.saveKey(player.getUsername(), player.getProfile?.() ?? MAIN_PROFILE);
    const serialized = this.serialize(player);
    const keepHistory = player.isPlayerBot?.() !== true;
    return { username, writes: [{ kind: "row", json: serialized }, ...(keepHistory ? [{ kind: "history", json: serialized, reason }] : [])] };
  }

  serialize(player) {
    return JSON.stringify(PlayerSave.fromPlayer(player), this.replacer.bind(this));
  }

  /** The writer thread's check, made here on the tick. */
  checkSave(player) {
    validateSerializedSave(this.serialize(player), player.getUsername(), SkillManager.AMOUNT_OF_SKILLS);
  }

  saveOffline(username, save, reason, profile = MAIN_PROFILE) {
    const serialized = JSON.stringify(save, this.replacer.bind(this));
    const key = this.saveKey(username, profile);
    // The unsaved state follows on from the save as it is before this update.
    const unsaved = this.failedWrites.get(key)?.unsaved;
    if (unsaved && unsaved.base === undefined) unsaved.base = hashOf(this.currentJson(key) ?? "");
    this.enqueueTogether([{
      username: key, offline: true, writes: [{ kind: "row", json: serialized }, { kind: "history", json: serialized, reason }],
    }]);
  }

  writeCheckpoint(username, save, reason, profile) {
    const key = this.saveKey(username, profile);
    if (this.unwritten.has(key) || this.deleted.has(key) || this.unstored.has(key) || this.failedWrites.has(key)) {
      throw new Error("An earlier save for this character is still in progress or failed.");
    }
    const json = JSON.stringify(save, this.replacer.bind(this));
    this.database.exec("PRAGMA busy_timeout = 0;");
    try {
      const result = this.checkpointWriter({ savedAt: new Date().toISOString(), players: [{
        username: key, writes: [{ kind: "row", json }, { kind: "history", json, reason }],
      }] });
      if (!result.ok) throw new Error(result.error);
    } finally {
      this.database.exec(`PRAGMA busy_timeout = ${OPEN_WAIT_MS}`);
    }
  }

  supportsHistory() {
    return true;
  }

  listSnapshots(username, limit = 15, profile = MAIN_PROFILE) {
    const key = this.saveKey(username, profile);
    return this.deleted.has(key) ? [] : this.history.list(key, limit);
  }

  /** See PlayerPersistence.restoreSnapshot. The current save goes in the history first. */
  restoreSnapshot(username, id, profile = MAIN_PROFILE) {
    const name = this.saveKey(username, profile);
    if (this.deleted.has(name)) return null;
    const copy = this.history.get(name, id);
    if (!copy) return null;
    const current = this.currentJson(name);
    this.enqueue(name, [
      ...(typeof current === "string" ? [{ kind: "history", json: current, reason: PRE_ROLLBACK_REASON }] : []),
      { kind: "row", json: copy.json },
      { kind: "history", json: copy.json, reason: ROLLBACK_REASON },
    ]);
    // A login pending for the name reads the rolled-back save as it enters (PlayerPersistence.writtenOfflineSince).
    this.noteOfflineWrite(username);
    return copy.snapshot;
  }

  /**
   * The names of saved characters whose attribute `key` equals `value` (a string): how a plan finds the
   * saved bot accounts of a pool. Saves not yet committed count too.
   */
  findByAttribute(key, value) {
    const attribute = `$.attributes."${String(key).replace(/"/g, "")}"`;
    const found = new Map();
    const rows = this.database.prepare("SELECT username AS key, json_extract(save_json, '$.displayName') AS name FROM player_saves WHERE json_extract(save_json, ?) = ?").all(attribute, value);
    for (const row of rows) found.set(row.key, row.name || row.key);
    for (const [key2, { json }] of [...this.unstored, ...this.unwritten]) {
      try {
        const save = JSON.parse(json);
        if (save?.attributes?.[key] === value) found.set(key2, save.displayName || key2);
        else found.delete(key2);
      } catch {
        // an unreadable save is not a match
      }
    }
    for (const key2 of this.deleted.keys()) found.delete(key2);
    return [...found].filter(([key2]) => !key2.includes(":")).map(([, name]) => name);
  }

  exists(username, profile = MAIN_PROFILE) {
    const name = this.saveKey(username, profile);
    if (this.deleted.has(name)) return false;
    return this.currentJson(name) !== undefined;
  }

  /**
   * Removes the save. Its history, the final copy included, is kept under `deleted:<time>:<key>`
   * so the name starts clean; load/exists stop seeing it at once.
   */
  async delete(username, profile = MAIN_PROFILE) {
    const key = this.saveKey(username, profile);
    const current = this.currentJson(key);
    if (typeof current !== "string") {
      this.recoveryHolds?.dismissAll(key);
      return;
    }
    this.unwritten.delete(key);
    const historyKey = `deleted:${Date.now()}:${key}`;
    // On its own (`send`): a partner's save can't hold it up.
    const seq = this.send([{ username: key, writes: [{ kind: "history", json: current, reason: "character-delete" }, { kind: "delete", historyKey }] }]);
    this.deleted.set(key, seq);
    // Only this delete's own write decides the result: another player's failed save doesn't.
    await this.waitForWrite(seq);
    this.recoveryHolds?.dismissAll(key);
  }

  normalizeUsername(username) {
    const formatted = Misc.formatPlayerName((username ?? "").trim().toLowerCase());
    const safe = formatted
      .replace(/[^a-z0-9]/gi, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "");
    return safe.length > 0 ? safe.toLowerCase() : "player";
  }

  /**
   * Copies every legacy character file into SQLite without ever overwriting an
   * existing row. The original JSON files remain in place as a rollback backup.
   */
  importLegacySaves() {
    const directory = SqlitePlayerPersistence.LEGACY_SAVE_DIRECTORY;
    if (!fs.existsSync(directory)) {
      return;
    }

    const insertLegacySave = this.database.prepare(`
      INSERT INTO player_saves (username, save_json, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(username) DO NOTHING
    `);
    const files = fs
      .readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && path.extname(entry.name).toLowerCase() === ".json")
      .map((entry) => entry.name)
      .sort();
    let imported = 0;
    let skipped = 0;
    let invalid = 0;

    this.database.exec("BEGIN IMMEDIATE");
    try {
      const updatedAt = new Date().toISOString();
      for (const fileName of files) {
        const username = this.normalizeUsername(path.basename(fileName, ".json"));
        const filePath = path.join(directory, fileName);
        let serialized;
        try {
          serialized = fs.readFileSync(filePath, "utf8");
          const parsed = JSON.parse(serialized, this.reviver.bind(this));
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new Error("root must be an object");
          }
        } catch (error) {
          invalid++;
          console.warn(
            `[persistence] skipped invalid legacy save ${fileName}: ${error?.message ?? error}`
          );
          continue;
        }

        const result = insertLegacySave.run(username, serialized, updatedAt);
        if (result.changes === 1) {
          imported++;
        } else {
          skipped++;
        }
      }
      this.database.exec("COMMIT");
    } catch (error) {
      try {
        this.database.exec("ROLLBACK");
      } catch (_rollbackError) {
        // The import error is more useful than a rollback error.
      }
      throw error;
    }

    if (files.length > 0) {
      console.info(
        `[persistence] SQLite imported ${imported} legacy save(s); existing=${skipped}, invalid=${invalid}`
      );
    }
  }

  replacer(_key, value) {
    if (value instanceof Map) {
      return {
        __type: "Map",
        entries: Array.from(value.entries()),
      };
    }
    return value;
  }

  reviver(_key, value) {
    if (
      value &&
      typeof value === "object" &&
      value.__type === "Map" &&
      Array.isArray(value.entries)
    ) {
      return new Map(value.entries);
    }
    return value;
  }

  hydratePlayerSave(raw) {
    const parsed = raw && typeof raw === "object" ? raw : {};

    const save = Object.assign(
      new PlayerSave(),
      {
        passwordHashWithSalt: "",
        isDiscordLogin: false,
        cachedDiscordAccessToken: "",
        autoRetaliate: true,
        hasVengeance: false,
        lastVengeanceTimer: 0,
        specPercentage: 100,
        poisonDamage: 0,
        barrowsCrypt: 0,
        barrowsChests: 0,
        killedBrothers: [],
        gwdKills: [],
        poisonImmunityTimer: 0,
        fireImmunityTimer: 0,
        teleblockTimer: 0,
        skullTimer: 0,
        running: false,
        runEnergy: 100,
        inventory: [],
        equipment: [],
        appearance: [],
        friends: [],
        ignores: [],
        flags: [],
      },
      parsed
    );

    save.position = this.hydrateLocation(parsed.position);
    save.rights = this.hydrateRights(parsed.rights);
    save.donatorRights = this.hydrateDonatorRights(parsed.donatorRights);
    save.spellBook = this.hydrateSpellbook(parsed.spellBook);
    save.skullType = this.hydrateSkullType(parsed.skullType);
    save.inventory = this.hydrateItems(parsed.inventory, 28);
    save.equipment = this.hydrateItems(parsed.equipment, 14);
    save.fightType = PlayerSave.resolveSavedFightType(parsed.fightType, save.equipment);
    save.skills = this.hydrateSkills(parsed.skills);
    save.quickPrayers = this.hydrateQuickPrayers(parsed.quickPrayers);
    save.friends = this.hydrateRelationArray(parsed.friends, { max: 200 });
    save.ignores = this.hydrateRelationArray(parsed.ignores, { max: 100 });
    save.flags = this.hydrateFlags(parsed.flags);
    save.banks = this.hydrateBanks(parsed.banks);
    return save;
  }

  hydrateLocation(raw) {
    const value = raw && typeof raw === "object" ? raw : {};
    const x = this.toNumber(value.x, 3089);
    const y = this.toNumber(value.y, 3524);
    const z = this.toNumber(value.z ?? value.plane, 0);
    return new Location(x, y, z);
  }

  hydrateRights(raw) {
    const numericId = this.toNumber(raw, Number.NaN);
    if (!Number.isNaN(numericId)) {
      return PlayerRights.fromId(numericId);
    }
    const id = this.toNumber(raw?.id, Number.NaN);
    if (!Number.isNaN(id)) {
      return PlayerRights.fromId(id);
    }
    const spriteId = this.toNumber(raw?.spriteId, -1);
    return PlayerRights.fromSpriteId(spriteId);
  }

  hydrateDonatorRights(raw) {
    const numericId = this.toNumber(raw, Number.NaN);
    if (!Number.isNaN(numericId)) {
      return DonatorRights.fromId(numericId);
    }
    const id = this.toNumber(raw?.id, Number.NaN);
    if (!Number.isNaN(id)) {
      return DonatorRights.fromId(id);
    }
    const spriteId = this.toNumber(raw?.spriteId, -1);
    return DonatorRights.fromSpriteId(spriteId);
  }

  hydrateSpellbook(raw) {
    const interfaceId = this.toNumber(raw?.interfaceId, 1151);
    if (interfaceId === MagicSpellbook.ANCIENT.getInterfaceId()) {
      return MagicSpellbook.ANCIENT;
    }
    if (interfaceId === MagicSpellbook.LUNAR.getInterfaceId()) {
      return MagicSpellbook.LUNAR;
    }
    if (interfaceId === MagicSpellbook.ARCEUUS.getInterfaceId()) {
      return MagicSpellbook.ARCEUUS;
    }
    return MagicSpellbook.NORMAL;
  }

  hydrateSkullType(raw) {
    const iconId = this.toNumber(raw?.iconId, 0);
    return iconId === SkullType.RED_SKULL.getIconId()
      ? SkullType.RED_SKULL
      : SkullType.WHITE_SKULL;
  }

  hydrateSkills(raw) {
    const skills = this.defaultSkills();
    if (!raw || typeof raw !== "object") {
      return skills;
    }

    skills.level = this.mergeSkillArray(raw.level, skills.level);
    skills.maxLevel = this.mergeSkillArray(raw.maxLevel, skills.maxLevel);
    skills.experience = this.mergeSkillArray(raw.experience, skills.experience);
    return skills;
  }

  defaultSkills() {
    const skills = new Skills();
    const total = SkillManager.AMOUNT_OF_SKILLS;
    skills.level = new Array(total).fill(1);
    skills.maxLevel = new Array(total).fill(1);
    skills.experience = new Array(total).fill(0);
    const hp = Skill.HITPOINTS.getIndex();
    skills.level[hp] = 10;
    skills.maxLevel[hp] = 10;
    skills.experience[hp] = SkillManager.getExperienceForLevel(10);
    return skills;
  }

  hydrateQuickPrayers(raw) {
    const allPrayers = Array.from(PrayerData.values());
    if (!Array.isArray(raw)) {
      return Array.from({ length: allPrayers.length }, () => null);
    }
    const prayers = raw.map((entry) => this.resolvePrayer(entry));
    while (prayers.length < allPrayers.length) {
      prayers.push(null);
    }
    return prayers.slice(0, allPrayers.length);
  }

  resolvePrayer(raw) {
    if (raw == null) {
      return null;
    }

    const configId = this.toNumber(raw?.configId, Number.NaN);
    if (!Number.isNaN(configId)) {
      const prayer = this.prayerByConfig.get(configId);
      if (prayer) {
        return prayer;
      }
    }
    return null;
  }

  hydrateItems(raw, expectedLength) {
    const items = Array.isArray(raw)
      ? raw.map((entry) => this.hydrateItem(entry))
      : [];

    if (expectedLength == null) {
      return items;
    }

    if (items.length > expectedLength) {
      return items.slice(0, expectedLength);
    }
    while (items.length < expectedLength) {
      items.push(new Item(-1, 0));
    }
    return items;
  }

  hydrateItem(raw) {
    if (raw instanceof Item) {
      return raw;
    }
    const value = raw && typeof raw === "object" ? raw : {};
    const id = this.toNumber(value.id, -1);
    const amount = this.toNumber(value.amount, id > 0 ? 1 : 0);
    const meta =
      value.meta && typeof value.meta === "object" && !Array.isArray(value.meta)
        ? Item.migrateSavedMeta(Item.cloneMeta(value.meta))
        : null;
    return new Item(id, amount, meta);
  }

  hydrateBanks(raw) {
    const banks = new Map();
    for (const [key, value] of this.entriesFrom(raw)) {
      const index = this.toNumber(key, -1);
      if (index < 0) {
        continue;
      }
      banks.set(index, this.hydrateItems(value));
    }
    return banks;
  }

  entriesFrom(raw) {
    if (raw instanceof Map) {
      return Array.from(raw.entries());
    }
    if (Array.isArray(raw)) {
      return raw.filter((entry) => Array.isArray(entry) && entry.length === 2);
    }
    if (raw && typeof raw === "object") {
      return Object.entries(raw);
    }
    return [];
  }

  hydrateNumberArray(raw, options = {}) {
    if (!Array.isArray(raw)) {
      return [];
    }
    const max = Number.isInteger(options.max) ? options.max : Number.MAX_SAFE_INTEGER;
    const out = [];
    const seen = new Set();
    for (const value of raw) {
      const numeric = Number(value);
      if (!Number.isSafeInteger(numeric) || numeric <= 0 || seen.has(numeric)) {
        continue;
      }
      seen.add(numeric);
      out.push(numeric);
      if (out.length >= max) {
        break;
      }
    }
    return out;
  }

  hydrateRelationArray(raw, options = {}) {
    if (!Array.isArray(raw)) {
      return [];
    }
    const max = Number.isInteger(options.max) ? options.max : Number.MAX_SAFE_INTEGER;
    const out = [];
    const seen = new Set();
    for (const value of raw) {
      let normalized;
      try {
        const asBigInt =
          typeof value === "bigint"
            ? value
            : BigInt(String(value ?? "").trim());
        if (asBigInt <= 0n) {
          continue;
        }
        normalized = asBigInt.toString();
      } catch {
        continue;
      }
      if (seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      out.push(normalized);
      if (out.length >= max) {
        break;
      }
    }
    return out;
  }

  hydrateStringArray(raw) {
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw.map((value) => String(value ?? ""));
  }

  hydrateFlags(raw) {
    const out = [];
    const seen = new Set();
    for (const value of this.hydrateStringArray(raw)) {
      const normalized = value.trim();
      if (!normalized || seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      out.push(normalized);
    }
    return out;
  }

  mergeNumberArray(raw, fallback) {
    const output = fallback.slice();
    if (!Array.isArray(raw)) {
      return output;
    }
    const length = Math.min(raw.length, output.length);
    for (let index = 0; index < length; index++) {
      output[index] = this.toNumber(raw[index], output[index]);
    }
    return output;
  }

  mergeSkillArray(raw, fallback) {
    if (!Array.isArray(raw)) {
      return fallback.slice();
    }

    // Backward compatibility: older saves used skill button ids (e.g. 8655)
    // as array indices, producing very large sparse arrays.
    if (this.isLegacyButtonIndexedSkillArray(raw)) {
      const output = fallback.slice();
      for (const skill of Skill.values()) {
        output[skill.getIndex()] = this.toNumber(
          raw[skill.getButton()],
          output[skill.getIndex()]
        );
      }
      return output;
    }

    return this.mergeNumberArray(raw, fallback);
  }

  isLegacyButtonIndexedSkillArray(raw) {
    if (!Array.isArray(raw) || raw.length <= SkillManager.AMOUNT_OF_SKILLS) {
      return false;
    }
    return Skill.values().some((skill) => raw[skill.getButton()] != null);
  }

  toNumber(value, fallback) {
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
    if (typeof value === "string" && value.trim().length > 0) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
    return fallback;
  }

}

let SkillManager;

module.exports = {
  name: "SqlitePlayerPersistence",
  description: "Saves players to a SQLite database (data/saves/players.sqlite) and can import older JSON character saves.",
  register(api) {
    SkillManager = api.getSkillManager();
    // The browser's own saves are used there (IndexedDbPlayerPersistence).
    if (isBrowserHost()) return;
    let persistence;
    try {
      persistence = new SqlitePlayerPersistence();
    } catch (error) {
      throw new SavesUnavailableError(SqlitePlayerPersistence.DATABASE_PATH, error);
    }
    api.setPlayerPersistence(persistence);
    api.log("registered", {
      databasePath: path.relative(process.cwd(), SqlitePlayerPersistence.DATABASE_PATH),
      legacySaveDirectory: path.relative(
        process.cwd(),
        SqlitePlayerPersistence.LEGACY_SAVE_DIRECTORY
      ),
      legacyJsonImportEnabled: SqlitePlayerPersistence.IMPORT_LEGACY_JSON,
    });
  },
  SqlitePlayerPersistence,
};
