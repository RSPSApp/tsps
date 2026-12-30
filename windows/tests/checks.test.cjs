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
  ["too little free space", { freeBytes: 9 * 2 ** 30 }, /10 GB/],
]) test(`${name} stops Setup`, () => {
  const { errors } = checkPc({ ...good, ...change });
  assert.equal(errors.length, 1);
  assert.match(errors[0], expected);
});

for (const [name, root] of [["OneDrive", "C:\\Users\\x\\OneDrive\\Documents\\GitHub\\tsps"], ["a very long path", `C:\\${"a".repeat(100)}`]])
  test(`${name} is a warning, not a refusal`, () => {
    const { errors, warnings } = checkPc({ ...good, root });
    assert.deepEqual([errors.length, warnings.length], [0, 1]);
  });
