// Required by each of The Dig Site's test files: a hook or a task that throws fails the test, and the world ticks they
// play land no shooting star, which would be written to the shared save (as quest-scene-return-state.test.cjs does).
require("./clean-hook-log.cjs");
const { before } = require("node:test");
before(() => require("../../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests());
