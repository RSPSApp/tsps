"use strict";
// Runs one double-click file's command. Every module is loaded here, before anything runs: Update replaces
// these files while it is running, and must not end up with half old and half new code.
const path = require("node:path");
const readline = require("node:readline/promises");
const { backup } = require("./lib/backup.cjs");
const control = require("./lib/control.cjs");
const { offerRestore, runScript, waitingCharacters } = require("./lib/recovery.cjs");
const { PlayerError, writeHelpReport } = require("./lib/report.cjs");
const { addQuestHelper, addRunelite, playRunelite, refreshExtras } = require("./lib/extras.cjs");
const { takeLock } = require("./lib/lock.cjs");
const { setup } = require("./lib/setup.cjs");
const { update } = require("./lib/update.cjs");

/** A yes/no question; Enter, or no keyboard at all, gives the preset. */
async function ask(question, preset) {
  const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    for (;;) {
      const closed = new Promise(resolve => prompt.once("close", () => resolve("")));
      const answer = (await Promise.race([prompt.question(`${question} [${preset ? "Y/n" : "y/N"}] `), closed])).trim().toLowerCase();
      if (!answer) return preset;
      if (["y", "yes"].includes(answer)) return true;
      if (["n", "no"].includes(answer)) return false;
    }
  } finally { prompt.close(); }
}

const root = path.resolve(__dirname, "..", "..");

async function restoreWaiting() {
  const waiting = waitingCharacters(root);
  if (waiting.length) await offerRestore(waiting, { ask, run: runScript(root) });
}

async function stopGame() {
  if (!(await control.status(root)).running && waitingCharacters(root).length) return restoreWaiting();
  console.log("Saving every character and stopping the game...");
  const { saved, waiting, backup: folder } = await control.stop(root);
  if (saved) console.log("Everything is saved. The game is stopped.");
  else if (!waiting.length) console.log("The game stopped with an error, so the last few minutes may not be saved. The log is .tsps/logs/game.log.");
  if (folder) console.log(`Backup: ${folder}`);
  await restoreWaiting();
}

/** Setup and Update need the game off. Only stops the one Play started, and only on a yes. */
async function stopFirst() {
  if ((await control.status(root)).running && await ask("The game is running. Save and stop it first?", true)) await stopGame();
}

const COMMANDS = {
  setup: { help: "Setup: gets everything the game needs, builds it and starts it. Run it again to repair, or to add Quest Helper or RuneLite.",
    exclusive: true, run: async () => { await stopFirst(); await setup(root, { ask, parts: { questHelper: addQuestHelper, runelite: addRunelite, repairExtras: (_, again) => refreshExtras(root, { again }), play: () => control.play(root) } }); } },
  play: { help: "Play: starts the game and opens it in your browser.",
    exclusive: true, run: async () => {
      await control.play(root);
      if (await control.updateAvailable(root)) {
        console.log("\nThere is a new version. Use Stop and then Update when it suits you.");
        await new Promise(resolve => setTimeout(resolve, 6000));
      }
    } },
  "play-runelite": { help: "Play-RuneLite: starts the game for the RuneLite client.",
    exclusive: true, run: () => playRunelite(root) },
  stop: { help: "Stop: saves every character, stops the game and makes a backup.",
    run: stopGame },
  update: { help: "Update: gets the newest working version. Your characters and settings stay.",
    exclusive: true, run: async () => { await stopFirst(); await update(root, { parts: { extras: refreshExtras } }); } },
  backup: { help: "Backup: copies your characters and settings to .tsps/backups.",
    run: () => console.log(backup(root, { reason: "Backup" }) ?? "There are no characters to back up yet.") },
  "world-settings": { help: "World-Settings: opens the page where you change your world.",
    exclusive: true, run: () => control.openWorldSettings(root) },
};

async function main([name, ...args]) {
  const command = COMMANDS[name];
  if (!command) throw new PlayerError(`There is no "${name ?? ""}" command.`);
  if (args.includes("--help")) return console.log(command.help);
  const release = command.exclusive ? await takeLock(root) : () => {};
  try { await command.run(); } finally { await release(); }
}

main(process.argv.slice(2)).catch(error => {
  console.error(`\n${error instanceof PlayerError ? error.message : "Something unexpected went wrong."}`);
  if (error.fix) console.error(error.fix);
  try {
    console.error(`\nStill stuck? Post this file in the TSPS Discord:\n${writeHelpReport(root, { step: error.step ?? process.argv[2], error, logFile: error.logFile })}`);
  } catch {}
  process.exitCode = 1;
});
