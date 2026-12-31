const assert = require("node:assert/strict");
const { test } = require("node:test");
const { checkPc } = require("../scripts/lib/checks.cjs");

const good = { platform: "win32", arch: "x64", build: 26100, freeBytes: 50 * 2 ** 30, root: "C:\\Games\\tsps" };

test("a normal Windows 11 PC passes", () => {
  assert.deepEqual(checkPc(good), { errors: [], warnings: [] });
});

for (const [name, change, expected] of [
  ["Windows older than 10 22H2", { build: 19044 }, /Windows 10/],
  ["an ARM processor", { arch: "arm64" }, /Intel or AMD/],
  ["too little free space", { freeBytes: 4 * 2 ** 30 }, /5 GB/],
]) test(`${name} stops Setup`, () => {
  const { errors } = checkPc({ ...good, ...change });
  assert.equal(errors.length, 1);
  assert.match(errors[0], expected);
});

test("Linux and Mac need Git, and the message says how to get it", () => {
  const linux = { ...good, platform: "linux", arch: "arm64", root: "/home/x/tsps" };
  assert.deepEqual(checkPc({ ...linux, git: true }), { errors: [], warnings: [] });
  assert.match(checkPc({ ...linux, git: false }).errors.join(), /apt install git/);
  assert.match(checkPc({ ...linux, platform: "darwin", git: false }).errors.join(), /xcode-select --install/);
});

for (const [name, root] of [["OneDrive", "C:\\Users\\x\\OneDrive\\Documents\\GitHub\\tsps"], ["a very long path", `C:\\${"a".repeat(100)}`]])
  test(`${name} is a warning, not a refusal`, () => {
    const { errors, warnings } = checkPc({ ...good, root });
    assert.deepEqual([errors.length, warnings.length], [0, 1]);
  });

test("a world that is already installed can be repaired with much less free space", () => {
  assert.deepEqual(checkPc({ ...good, installed: true, freeBytes: 2 * 2 ** 30 }).errors, []);
  assert.match(checkPc({ ...good, installed: true, freeBytes: 2 ** 29 }).errors.join(), /1 GB/);
});

test("a folder named in another alphabet is a warning on Windows", () => {
  assert.equal(checkPc({ ...good, root: "C:\\игры\\tsps" }).warnings.length, 1);
  assert.deepEqual(checkPc({ ...good, root: "C:\\Jeux d'été\\tsps" }).warnings, []);
});
