const { test } = require("node:test");
const chasmSwitch = require("./helpers/chasm-switch.cjs");

test("Tears of Guthix sends no darkness updates with Darkness disabled", t => chasmSwitch(t, false));
