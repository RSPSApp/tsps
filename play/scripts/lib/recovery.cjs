"use strict";
// A character the server could not save as it stopped waits in a recovery file and can't log in until it is
// restored (docs/player-saves.md). This offers that with the server's own script.
const path = require("node:path");
const { exec } = require("./exec.cjs");
const { layout } = require("./layout.cjs");

function waitingCharacters(root) {
  const { unusedRecoveryFiles, ownerOf } = require(path.join(root, "server/plugins/persistence/RecoveryFile.js"));
  return unusedRecoveryFiles(path.join(layout(root).saves, "recovery")).map(file => ({ file, key: ownerOf(file).key ?? "a character" }));
}

const runScript = root => args => exec(process.execPath, ["scripts/recover-saves.mjs", ...args], { cwd: path.join(root, "server"), timeoutMs: 60000 });

/** Shows what restoring each would change, then asks. Never --force or --dismiss: those can lose or copy items. */
async function offerRestore(characters, { ask, run, say = console.log }) {
  const restored = [];
  const left = [];
  for (const { file, key } of characters) {
    say(`\n${key} could not be saved normally. What they had is kept in a separate file, and they can't log in until it is restored.`);
    const preview = await run([file]);
    say(preview.output.replace(/^.*Add --apply.*$/m, "").trimEnd());
    if (preview.code !== 0) {
      say(`${key} can't be restored automatically. Please contact the LucidPS maintainer before doing anything else with this world.`);
      left.push(key);
      continue;
    }
    if (!await ask(`Restore ${key} with these changes?`, true)) { left.push(key); continue; }
    const result = await run([file, "--apply", ...(/^\s*needs --repair:/m.test(preview.output) ? ["--repair"] : [])]);
    if (result.code === 0) { say(`${key} is restored.`); restored.push(key); } else { say(result.output.trimEnd()); left.push(key); }
  }
  return { restored, left };
}

module.exports = { waitingCharacters, offerRestore, runScript };
