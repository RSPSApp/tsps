// Run after `yarn build`: node --test tests/recruitment-drive-interrupts-rooms.test.cjs
//
// Recruitment Drive's timed scenes broken off on every tick (helpers/recruitment-drive-scenes.cjs): a search, the bridge, an exit
// door, a lost test, quitting and the finish.
const { before, after } = require("node:test");
const { h } = require("./helpers/tears-of-guthix-interrupts.cjs");
const { setup } = require("./helpers/recruitment-drive.cjs");
const { breakOff } = require("./helpers/recruitment-drive-scenes.cjs");

before(setup);
after(h.teardown);

breakOff("a search", "the bridge", "an exit door", "a lost test", "quitting", "the finish");
