const assert = require("node:assert/strict");
const { test } = require("node:test");
const { INSTALLS } = require("../scripts/lib/build.cjs");

test("Setup installs exactly what npm run setup does", () => {
  const { setup } = require("../../package.json").scripts;
  assert.equal(INSTALLS.map(args => ["npm", ...args].join(" ")).join(" && "), setup);
});
