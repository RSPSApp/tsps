"use strict";
const readline = require("node:readline/promises");

/** A yes/no question; Enter, or no keyboard at all, gives the preset. */
async function ask(question, preset) {
  if (process.stdin.readableEnded || process.stdin.destroyed) { console.log(`${question} ${preset ? "yes" : "no"}`); return preset; }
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

module.exports = { ask };
