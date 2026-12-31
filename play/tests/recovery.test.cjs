const assert = require("node:assert/strict");
const { test } = require("node:test");
const { offerRestore } = require("../scripts/lib/recovery.cjs");

const character = { file: "C:\\tsps\\server\\data\\saves\\recovery\\a.json", key: "zezima" };
function recover({ preview = { code: 0, output: "  Attack 1 -> 2" }, answer = true } = {}) {
  const events = [];
  const run = async args => { events.push(args); return args.includes("--apply") ? { code: 0, output: "" } : preview; };
  const ask = async question => { events.push("ask"); return answer; };
  return offerRestore([character], { ask, run, say: () => {} }).then(result => ({ events, result }));
}

test("the player sees what would change before being asked", async () => {
  const { events, result } = await recover();
  assert.deepEqual(events, [[character.file], "ask", [character.file, "--apply"]]);
  assert.deepEqual(result, { restored: ["zezima"], left: [] });
});

test("a state that needs repairs is restored with them only when the preview says so", async () => {
  const { events } = await recover({ preview: { code: 0, output: "  needs --repair: bank slot 3 is emptied" } });
  assert.deepEqual(events.at(-1), [character.file, "--apply", "--repair"]);
});

test("no means nothing is changed", async () => {
  const { events, result } = await recover({ answer: false });
  assert.equal(events.at(-1), "ask");
  assert.deepEqual(result.left, ["zezima"]);
});

test("when the restore is refused it is never forced", async () => {
  const { events, result } = await recover({ preview: { code: 1, output: "The stored save has changed. --force overrides this." } });
  assert.deepEqual(events, [[character.file]]);
  assert.deepEqual(result.left, ["zezima"]);
});
