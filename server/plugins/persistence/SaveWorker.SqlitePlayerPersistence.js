/**
 * The SQLite backend's writer, on its own thread (worker_threads) so the game tick never waits on
 * the disk. It owns the only connection that writes: each message is the writes (save row and history
 * copies) of one player, or of several whose items changed hands, validated, then committed in one
 * transaction, so all of it is stored or none, and answered with `{ seq, ok, error?, refused? }`:
 * `refused` when the save itself failed validation, not the disk. Messages are handled in the order they were sent.
 * See SqlitePlayerPersistence.plugin.js and docs/player-saves.md.
 */
const { isMainThread, parentPort, workerData } = require("worker_threads");
const { DatabaseSync } = require("node:sqlite");
const { SqliteSaveHistory } = require("./SaveHistory.SqlitePlayerPersistence");
const { validateSerializedSave } = require("./ValidateSave.SqlitePlayerPersistence");

const PRAGMAS = `
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA synchronous = NORMAL;
`;

/**
 * Returns `write(message) -> answer` for a connection: `message.players` are
 * `{ username, writes }`, and `writes` are
 * `{ kind: "row", json }` (the player's save) and `{ kind: "history", json, reason }` (a copy), and `{ kind: "delete", historyKey }` (removes the row and re-keys the
 * player's history to `historyKey`), validated and committed in one transaction. The backend also uses this on the game thread if
 * the writer thread can't run.
 */
function createWriter(database, skillCount) {
  const history = new SqliteSaveHistory(database);
  const writeRow = database.prepare(`
    INSERT INTO player_saves (username, save_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(username) DO UPDATE SET
      save_json = excluded.save_json,
      updated_at = excluded.updated_at
  `);
  const deleteRow = database.prepare("DELETE FROM player_saves WHERE username = ?");
  function validate({ players }) {
    for (const { username, writes } of players) {
      for (const write of writes) {
        if (write.kind === "row") validateSerializedSave(write.json, username, skillCount);
      }
    }
  }
  function commit({ savedAt, players }) {
    database.exec("BEGIN");
    try {
      for (const { username, writes } of players) {
        for (const write of writes) {
          if (write.kind === "row") writeRow.run(username, write.json, savedAt);
          else if (write.kind === "delete") {
            deleteRow.run(username);
            history.rekey(username, write.historyKey);
          } else history.record(username, write.json, write.reason, savedAt);
        }
      }
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  }
  return (message) => {
    try {
      validate(message);
    } catch (error) {
      return { seq: message.seq, ok: false, refused: true, error: error?.message ?? String(error) };
    }
    try {
      commit(message);
      return { seq: message.seq, ok: true };
    } catch (error) {
      return { seq: message.seq, ok: false, error: error?.message ?? String(error) };
    }
  };
}

if (!isMainThread && parentPort) {
  const database = new DatabaseSync(workerData.databasePath);
  database.exec(PRAGMAS);
  const write = createWriter(database, workerData.skillCount);
  parentPort.on("message", (message) => parentPort.postMessage(write(message)));
  parentPort.postMessage({ ready: true });
}

module.exports = { createWriter };
