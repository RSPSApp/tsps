// Run after `yarn build`: node --test tests/deadman-blood-money-area.test.cjs
// The blood money of a Deadman kill lies where the victim died, for a killer who has gone into an instance since.
const { start, kill, lies } = require("./helpers/pvp-death-instance.cjs");
const { before, test } = require("node:test");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");

before(() => start({ "DeadmanMode:enabled": true }));

test("a Deadman kill's blood money: where the victim died, for a killer who went into an instance", (t) => {
  const unprotected = (player) => player.setAttribute("deadman:protection-end-online", 0);
  const { floor, killer } = kill(t, { profile: "deadman", load: unprotected, prepare: unprotected });
  lies(floor, killer, [[I.BLOOD_MONEY, 1]]);
});
