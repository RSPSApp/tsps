/**
 * The SQLite backend's writer, on its own thread (worker_threads) so the game tick never waits on
 * the disk. It owns the only connection that writes: each message is the writes (save row and history
 * copies) of one player, or of several whose items changed hands, validated, then committed in one
 * transaction, so all of it is stored or none, and answered with `{ seq, ok, error?, refused? }`:
 * `refused` when a save itself failed validation, not the disk: the usernames it is about. Messages are handled in the order they were sent;
 * those sent again after a writer died come as one, `{ resent }`, and are stored in one transaction.
 * See SqlitePlayerPersistence.plugin.js and docs/player-saves.md.
 */
const { isMainThread, parentPort, workerData } = require("worker_threads");
const { DatabaseSync } = require("node:sqlite");
const { SqliteSaveHistory } = require("./SaveHistory.SqlitePlayerPersistence");
const { validateSerializedSave } = require("./ValidateSave.SqlitePlayerPersistence");

// The wait comes first: switching to WAL needs the file too, and fails at once without it.
const PRAGMAS = `
  PRAGMA busy_timeout = 5000;
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA synchronous = NORMAL;
`;

/**
 * Returns `write(message) -> answer` for a connection, with `write.all(messages) -> answers` for several in one
 * transaction (one that fails is left out of it): `message.players` are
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
  /** The players whose save can't be stored, each with the error. */
  function refusals({ players }) {
    return players.flatMap(({ username, writes }) => {
      try {
        for (const write of writes) if (write.kind === "row") validateSerializedSave(write.json, username, skillCount);
        return [];
      } catch (error) {
        return [{ username, error }];
      }
    });
  }
  function apply({ savedAt, players }) {
    for (const { username, writes } of players) {
      for (const write of writes) {
        if (write.kind === "row") writeRow.run(username, write.json, savedAt);
        else if (write.kind === "delete") {
          deleteRow.run(username);
          history.rekey(username, write.historyKey);
        } else history.record(username, write.json, write.reason, savedAt);
      }
    }
  }
  const failure = (message, error) => ({ seq: message.seq, ok: false, error: error?.message ?? String(error) });
  function one(message) {
    const refused = refusals(message);
    if (refused.length > 0) return { ...failure(message, refused[0].error), refused: refused.map(({ username }) => username) };
    database.exec("SAVEPOINT message");
    try {
      apply(message);
      database.exec("RELEASE message");
      return { seq: message.seq, ok: true };
    } catch (error) {
      try {
        database.exec("ROLLBACK TO message; RELEASE message");
      } catch {
        throw error; // A full disk ended the whole transaction: nothing of any message is stored.
      }
      return failure(message, error);
    }
  }
  function all(messages) {
    try {
      database.exec("BEGIN");
      const answers = messages.map(one);
      database.exec("COMMIT");
      return answers;
    } catch (error) {
      try {
        database.exec("ROLLBACK");
      } catch {
        // A full disk can have ended the transaction already.
      }
      return messages.map((message) => failure(message, error));
    }
  }
  return Object.assign((message) => all([message])[0], { all });
}

if (!isMainThread && parentPort) {
  const database = new DatabaseSync(workerData.databasePath);
  database.exec(PRAGMAS);
  const write = createWriter(database, workerData.skillCount);
  parentPort.on("message", (message) => {
    for (const answer of write.all(message.resent ?? [message])) parentPort.postMessage(answer);
  });
  parentPort.postMessage({ ready: true });
}

module.exports = { createWriter };
