"use strict";
// Run: node --test tests/account-setup-onboarded.test.cjs
//
// `onboarded` is an account setup field (a plan's deployment option): the account has been through the welcome screen and Death's
// first-death tutorial. The bots host no longer answers those two events; the plan hands the option out.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { planSetup, applySetup, describeSetup, ONBOARDED_ATTRIBUTE } = require("../plugins/accounts/setup/Setup.AccountSetup");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("onboarded is checked, applied as the player attribute and described", () => {
  assert.equal(planSetup({ onboarded: true }, {}).onboarded, true);
  assert.throws(() => planSetup({ onboarded: "yes" }, {}), /onboarded: true or false/);
  const attributes = new Map();
  const player = { setAttribute: (key, value) => attributes.set(key, value) };
  applySetup(player, { onboarded: true }, {});
  assert.equal(attributes.get(ONBOARDED_ATTRIBUTE), true);
  applySetup(player, { onboarded: false }, {});
  assert.equal(attributes.get(ONBOARDED_ATTRIBUTE), false);
  assert.match(describeSetup(planSetup({ onboarded: true }, {})), /onboarded/);
});

test("the welcome screen and Death's tutorial read it, and the bots plugin answers neither event", () => {
  assert.match(read("plugins/interface/WelcomeScreen.plugin.js"), new RegExp(`getAttribute\\("${ONBOARDED_ATTRIBUTE}"\\) === true`));
  assert.match(read("plugins/areas/deathsoffice/Tutorial.DeathsOffice.js"), new RegExp(`getAttribute\\?\\.\\("${ONBOARDED_ATTRIBUTE}"\\) === true`));
  assert.doesNotMatch(read("plugins/bots/Bots.plugin.js"), /welcome-screen|deaths-office/);
});

test("a plan deploys new bots onboarded unless its setup says otherwise", () => {
  const text = read("plugins/player-sdk/plan/Plan.PlayerSdk.js");
  assert.match(text, /\[\{ onboarded: true \}, \.\.\.setup\]/);
});
