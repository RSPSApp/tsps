const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");

/** Asks three questions in a process of its own, with `input` as the keyboard. */
const answers = input => {
  const script = `const {ask}=require(process.argv[1]);(async()=>{const got=[];for(const preset of [true,false,true])got.push(await ask("?",preset));console.log("got "+got)})()`;
  return spawnSync(process.execPath, ["-e", script, path.join(__dirname, "../scripts/lib/ask.cjs")], { encoding: "utf8", input, timeout: 20000 }).stdout;
};

test("with no keyboard, every question gets its preset", () => assert.match(answers(""), /got true,false,true/));
test("an answer counts, and Enter takes the preset", () => assert.match(answers("no\n"), /got false,false,true/));
