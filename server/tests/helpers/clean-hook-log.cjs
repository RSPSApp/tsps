// Requiring this makes a test fail when a plugin hook or a task threw during it: the engine catches those, logs them and
// goes on, so the test itself would pass. Each file that requires it has its own process, so the console stays wrapped.
const assert = require("node:assert/strict");
const { after, afterEach } = require("node:test");

const thrown = [];
for (const level of ["error", "warn", "log"]) {
  const write = console[level].bind(console);
  console[level] = (...args) => {
    if (args.some((arg) => arg instanceof Error) || /^\[(plugins|tasks)\].* (failed|threw)\b/.test(String(args[0]))) {
      thrown.push(args.map((arg) => (arg instanceof Error ? arg.stack : String(arg))).join(" "));
    }
    write(...args);
  };
}

const check = () => assert.deepEqual(thrown.splice(0), [], "a hook or a task threw");
afterEach(check);
after(check); // what the last test's own clean-up threw
