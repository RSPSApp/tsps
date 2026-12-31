const { test } = require("node:test");
const chasmSwitch = require("./helpers/chasm-switch.cjs");

test("Darkness covers Juna and clears on exit with Tears of Guthix disabled", t => chasmSwitch(t, true));
