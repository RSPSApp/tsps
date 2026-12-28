// Run after `yarn build`: node --test tests/deadman-units.test.cjs
// A Deadman rule file nobody loads, or a unit name misspelt in an iteration's list, does nothing and says nothing.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { ITERATIONS } = require("../plugins/modes/deadman/Common.DeadmanMode");
const plugin = require("../plugins/modes/DeadmanMode.plugin");

const DIR = path.resolve(__dirname, "../plugins/modes/deadman");
const SUFFIX = ".DeadmanMode.js";
/** Common is shared helpers; Preparation loads Experience itself, when the iteration has it. */
const NOT_LOADED_BY_THE_PLUGIN = { Common: "helpers", Experience: "Preparation.DeadmanMode.js" };
const files = fs.readdirSync(DIR).filter((name) => name.endsWith(SUFFIX)).map((name) => name.slice(0, -SUFFIX.length));
const loaded = [...plugin.register.toString().matchAll(/\bload\("(\w+)"\)/g)].map(([, unit]) => unit);

test("every Deadman unit has its file loaded once, and every load has its file", () => {
  assert.ok(loaded.length > 0);
  assert.deepEqual([...loaded].sort(), files.filter((unit) => !Object.hasOwn(NOT_LOADED_BY_THE_PLUGIN, unit)).sort());
  assert.match(fs.readFileSync(path.join(DIR, NOT_LOADED_BY_THE_PLUGIN.Experience), "utf8"), /require\("\.\/Experience\.DeadmanMode"\)\(api\)/);
});

test("the iterations list only units there are", () => {
  const units = new Set([...loaded, "Experience"]);
  for (const [id, { units: only = [], without = [] }] of Object.entries(ITERATIONS.iterations)) {
    for (const list of [only, without]) {
      assert.deepEqual(list.filter((unit) => !units.has(unit)), [], id);
      assert.equal(new Set(list).size, list.length, `${id} lists none twice`);
    }
  }
});