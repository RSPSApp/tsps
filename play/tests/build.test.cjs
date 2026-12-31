const assert = require("node:assert/strict");
const { test } = require("node:test");
const { INSTALLS } = require("../scripts/lib/build.cjs");
const { yarn } = require("../scripts/tools.json");

test("Setup installs exactly what npm run setup does, with the same Yarn", () => {
  const { setup } = require("../../package.json").scripts;
  assert.equal(INSTALLS.map(args => `npm exec --yes --package @yarnpkg/cli-dist@${yarn?.version} -- yarn ${args.join(" ")}`).join(" && "), setup);
});
