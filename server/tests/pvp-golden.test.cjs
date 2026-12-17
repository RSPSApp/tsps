// Run after `yarn build`: node --test tests/pvp-golden.test.cjs
// Record after a deliberate change to how the PvP bots fight:
//   PVP_GOLDEN_RECORD=1 node --test tests/pvp-golden.test.cjs
//
// The PvP bots' golden traces (tests/helpers/pvp-golden.cjs): real fights, played the same way
// every time, held to what the bots did when the fixture was recorded. The PvP engine's port onto
// the player SDK must leave every trace as it is: the same moves, on the same ticks.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { SCENARIOS } = require("./helpers/pvp-golden.cjs");

const FIXTURE = path.join(__dirname, "fixtures", "pvp-golden.json");
const RECORD = process.env.PVP_GOLDEN_RECORD === "1";
const HELPER = path.join(__dirname, "helpers", "pvp-golden.cjs");
const PARALLEL = Math.max(1, Math.min(3, os.cpus().length - 1));

/** Plays a scenario in its own process (a whole server each). */
function play(name) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [HELPER, name], { cwd: path.join(__dirname, ".."), maxBuffer: 64 * 1024 * 1024, timeout: 300_000 },
      (error, stdout, stderr) => {
        const marker = stdout.lastIndexOf("@@GOLDEN@@");
        if (error || marker < 0) return reject(new Error(`${name} failed: ${error?.message ?? "no trace"}\n${stderr.slice(-2000)}`));
        resolve(JSON.parse(stdout.slice(marker + "@@GOLDEN@@".length)));
      });
  });
}

// Every scenario starts at once (a few at a time); each test waits for its own.
const names = Object.keys(SCENARIOS);
const results = new Map();
{
  let next = 0;
  const pending = new Map(names.map((name) => {
    let settle;
    const promise = new Promise((resolve, reject) => { settle = { resolve, reject }; });
    promise.catch(() => {});
    return [name, { promise, settle }];
  }));
  const worker = async () => {
    while (next < names.length) {
      const name = names[next++];
      try { pending.get(name).settle.resolve(await play(name)); } catch (error) { pending.get(name).settle.reject(error); }
    }
  };
  for (let i = 0; i < PARALLEL; i++) worker();
  for (const [name, { promise }] of pending) results.set(name, promise);
}

const fixture = fs.existsSync(FIXTURE) ? JSON.parse(fs.readFileSync(FIXTURE, "utf8")) : {};
const recorded = {};

/** The first line where two lists part, for a message that says what changed. */
function firstDifference(expected = [], actual = []) {
  for (let i = 0; i < Math.max(expected.length, actual.length); i++) {
    if (expected[i] !== actual[i]) return `line ${i}:\n  was: ${expected[i] ?? "(none)"}\n  now: ${actual[i] ?? "(none)"}`;
  }
  return null;
}

for (const name of names) {
  test(`golden: ${name}`, { timeout: 600_000 }, async () => {
    const trace = await results.get(name);
    // Check outcomes even when recording so a broken fight cannot become the new baseline.
    if (name === "ornate_maul") {
      const swings = trace.lines.DevBot1.filter(line => /target Human1 .*eq (?:[^,]*,){3}24225,/.test(line));
      assert.ok(swings.some((line, i) => line.includes("spec 50 ") && swings[i + 1]?.includes("spec 0 ") &&
        parseInt(swings[i + 1]) === parseInt(line) + 1), "two consecutive Quick Smashes spent the bar");
    }
    if (name === "ancient_staff") {
      assert.ok(trace.effects.some(e => e.includes('"effect":"autocast","spellId":12891')), "selected Ice Barrage");
      assert.ok(trace.lines.DevBot1.some(line => line.includes("555x90,565x30,560x60")), "spent Barrage runes");
    }
    if (name === "step_away" || name === "frozen_click") {
      const human = trace.lines.Human1;
      const frozen = name === "frozen_click";
      assert.ok(human.some(line => line.startsWith("2 ") && line.includes("target DevBot1")), "player initiated combat");
      assert.ok(human.some(line => line.startsWith(frozen ? "4 3100,3799," : "4 3100,3798,") &&
        line.includes("target -") && line.includes(frozen ? "frozen y" : "frozen n")), "walk click broke player attack");
      const hp = line => Number(/hp (\d+)/.exec(line)[1]);
      assert.ok(human.some((line, i) => parseInt(line) >= 10 && line.includes("target -") &&
        hp(line) < hp(human[i - 1])), "bot landed a later hit without another player attack");
    }
    if (name === "halberd_to_ags") {
      const lines = trace.lines.DevBot1;
      const wield = lines.findIndex(line => /spec 100 .*eq (?:[^,]*,){3}11802,/.test(line));
      assert.ok(wield >= 0, "equipped the AGS with full energy");
      assert.match(lines[wield + 1], /target Human1 .*spec 50 .*eq (?:[^,]*,){3}11802,/, "spent 50% on the AGS attack");
    }
    if (name === "outmatched_eats_and_runs") {
      const lines = trace.lines.DevBot1;
      const hp = line => Number(/hp (\d+)/.exec(line)[1]);
      assert.ok(lines.some((line, i) => i > 0 && line.includes("target Human1") &&
        hp(lines[i - 1]) > 0 && hp(line) - hp(lines[i - 1]) >= 10 &&
        line.split(",385").length < lines[i - 1].split(",385").length), "ate a shark and healed in combat");
    }
    if (RECORD) {
      recorded[name] = trace;
      return;
    }
    const expected = fixture[name];
    assert.ok(expected, `No golden trace for ${name}: record with PVP_GOLDEN_RECORD=1`);
    for (const who of new Set([...Object.keys(expected.lines), ...Object.keys(trace.lines)])) {
      const difference = firstDifference(expected.lines[who], trace.lines[who]);
      assert.equal(difference, null, `${name}, ${who} plays differently at ${difference}`);
    }
    const difference = firstDifference(expected.effects, trace.effects);
    assert.equal(difference, null, `${name}: the bots' clicks differ at ${difference}`);
  });
}

test("golden: write the fixture", { skip: !RECORD }, async () => {
  await Promise.allSettled(names.map((name) => results.get(name)));
  assert.equal(Object.keys(recorded).length, names.length, "every scenario recorded");
  fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
  const ordered = Object.fromEntries(names.map((name) => [name, recorded[name]]));
  fs.writeFileSync(FIXTURE, `${JSON.stringify(ordered, null, 1)}\n`);
});
