// Run after `yarn build`: node --test tests/recruitment-drive-interrupts-show.test.cjs
//
// Recruitment Drive's timed scenes broken off on every tick (helpers/recruitment-drive-scenes.cjs): the statues' show.
const { before, after } = require("node:test");
const { h } = require("./helpers/tears-of-guthix-interrupts.cjs");
const { setup } = require("./helpers/recruitment-drive.cjs");
const { breakOff } = require("./helpers/recruitment-drive-scenes.cjs");

before(setup);
after(h.teardown);

breakOff("the statues' show");
