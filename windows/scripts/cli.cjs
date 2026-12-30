"use strict";
// Runs one double-click file's command. Every module is loaded here, before anything runs: Update replaces
// these files while it is running, and must not end up with half old and half new code.
const path = require("node:path");
const { PlayerError, writeHelpReport } = require("./lib/report.cjs");

const root = path.resolve(__dirname, "..", "..");
const COMMANDS = {
  setup: { help: "Setup: gets everything the game needs, builds it and starts it. Run it again to repair, or to add Quest Helper or RuneLite." },
  play: { help: "Play: starts the game and opens it in your browser." },
  "play-runelite": { help: "Play-RuneLite: starts the game for the RuneLite client." },
  stop: { help: "Stop: saves every character, stops the game and makes a backup." },
  update: { help: "Update: gets the newest working version. Your characters and settings stay." },
  backup: { help: "Backup: copies your characters and settings to .windows\\backups." },
  "world-settings": { help: "World-Settings: opens the page where you change your world." },
};

async function main([name, ...args]) {
  const command = COMMANDS[name];
  if (!command) throw new PlayerError(`There is no "${name ?? ""}" command.`);
  if (args.includes("--help")) return console.log(command.help);
  await command.run(root, args);
}

main(process.argv.slice(2)).catch(error => {
  console.error(`\n${error instanceof PlayerError ? error.message : "Something unexpected went wrong."}`);
  if (error.fix) console.error(error.fix);
  try {
    console.error(`\nStill stuck? Post this file in the TSPS Discord:\n${writeHelpReport(root, { step: error.step ?? process.argv[2], error, logFile: error.logFile })}`);
  } catch {}
  process.exitCode = 1;
});
