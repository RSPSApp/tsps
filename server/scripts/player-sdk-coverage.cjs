#!/usr/bin/env node
// SDK coverage drift report: packets mirrored, clicks, cache readers. Prints plain counts taken from the tests' own lists and exits
// non-zero on any gap (a failing guard test, or a method with neither a case nor a named reason).
//
//   node scripts/player-sdk-coverage.cjs
//
// It reuses (runs, four files at a time) these tests, and breaking any of them fails the report:
//   tests/player-sdk-mirror-coverage.test.cjs   every `state` PacketSender method is recorded or wire-tapped; widget decoder vs encoders
//   tests/player-sdk-packet-roundtrip.test.cjs  every `state` method runs on the real PacketSender and changes the mirror, or has a named reason
//   tests/player-sdk-click-coverage.test.cjs    every ClientMessage type has a click, or a named reason
//   tests/player-sdk-cache-smoke.test.cjs       the cache readers answer on the real cache
//   tests/player-sdk-groups.test.cjs, player-sdk-read-sources, player-sdk-no-server-reads: what each group may call and read
"use strict";
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const root = path.join(__dirname, "..");
const TESTS = ["mirror-coverage", "packet-roundtrip", "click-coverage", "cache-smoke", "groups", "read-sources", "no-server-reads", "debt", "namespace-docs", "api"].map((name) => `tests/player-sdk-${name}.test.cjs`);

require("../dist/Server").Server.installProductionPathResolver();
const View = require("../plugins/player-sdk/client/mirror/ClientView.PlayerSdk.js");
const write = process.stdout.write.bind(process.stdout);
process.stdout.write = () => true; // requiring a test file registers its tests: keep their output out of the report
const Click = require("../tests/player-sdk-click-coverage.test.cjs");
const Cache = require("../tests/player-sdk-cache-smoke.test.cjs");
process.stdout.write = write;
const Round = require("../tests/helpers/packet-roundtrip-cases.cjs"); // the round-trip's sample table, without running its tests

const states = Object.entries(View.SENDER_METHODS).filter(([, kind]) => kind === "state").map(([name]) => name);
const all = Object.keys(View.SENDER_METHODS).length;
const run = Object.keys(Round.CASES).length;
const fieldAsserted = Round.FIELD_ASSERTED.length;
const unaccounted = states.filter((name) => !(name in Round.CASES) && !(name in Round.NOT_RUN));
const excludedPackets = Object.keys(Round.NOT_RUN).length;
const clickExcluded = Object.keys(Click.EXCLUDED).length;
const readers = Object.keys(Cache.READERS).length;

const lines = [
  `packet methods: ${all} (state ${states.length}, others are events, queries or presentation)`,
  `state packets: ${states.length}: ${run} sampled on the real PacketSender and the mirror, ${excludedPackets} excluded (each with a reason), ${unaccounted.length} unaccounted`,
  `  of the sampled: ${fieldAsserted} field-asserted (decoded back from the bytes and compared), ${run - fieldAsserted} checked only for a frame and a mirror change; ${Object.keys(Round.NO_FRAME).length} write no frame and ${Object.keys(Round.NO_MIRROR_CHANGE).length} leave the mirror unchanged for the sample call (each with a reason)`,
  `clicks: ${Click.types.length - clickExcluded} of ${Click.types.length} client message types have a builder (${clickExcluded} excluded, each with a reason)`,
  `cache readers smoke-tested: ${readers}`,
];
console.log(lines.join("\n"));
if (unaccounted.length) {
  console.error(`coverage gap: state methods with neither a sample nor a reason: ${unaccounted.join(", ")}`);
  process.exit(1);
}

const result = spawnSync(process.execPath, ["--test", "--test-concurrency=4", ...TESTS], { cwd: root, encoding: "utf8" });
const pass = /^# pass (\d+)/m.exec(result.stdout)?.[1];
const fail = /^# fail (\d+)/m.exec(result.stdout)?.[1];
console.log(`guard tests (${TESTS.length} files): ${pass} pass, ${fail} fail`);
if (result.status !== 0) {
  console.log([...result.stdout.matchAll(/^not ok .*$/gm)].map((match) => match[0]).join("\n"));
  console.error("coverage gap: a guard test failed");
  process.exit(1);
}
// The test files required above for their lists run their own tests as the process ends; the run above already reported them.
process.stdout.write = () => true;
