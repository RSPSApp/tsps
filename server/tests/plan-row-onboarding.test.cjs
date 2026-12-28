// `onboarded: false` in a plan's setup (the account setup field) logs a bot in as a new player: a new account keeps the world's
// first-login screens (the character designer, Tutorial Island, the Ironman choice) as well as the welcome screen and Death's
// tutorial, which its script answers with client clicks, as a player does; a saved one comes back where it left off. Without it
// (`onboarded` true, the plan's default) a bot logs in as an operator's set-up account past all of them, as before.
// Run after `yarn build`: node --test tests/plan-row-onboarding.test.cjs
const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
require("./helpers/sdk-core.cjs");

// The host's own login (Spawn.Bots) and map, stubbed before the host takes them: these tests are about what the host asks for.
const Spawn = require("../plugins/bots/Spawn.Bots");
const Queries = require("../plugins/player-sdk/runtime/Queries.PlayerSdk");
const spawns = [];
let saves = new Set();
Spawn.spawnBot = (core, username, at, options) => {
  spawns.push({ username, at, ...options });
  const attributes = new Map([[Spawn.LOADED_ATTRIBUTE, saves.has(username)]]);
  return {
    getUsername: () => username, isRegistered: () => true,
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => ({ getCopiedItems: () => [], getItems: () => [] }), getEquipment: () => ({ getCopiedItems: () => [], getItems: () => [] }), getBanks: () => [],
  };
};
Queries.worldServer = () => ({ tileBlocked: () => false, water: () => false });

const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
const Host = require("../plugins/bots/Host.Bots");
const Scripts = require("../plugins/player-sdk/runtime/Script.PlayerSdk");

const AT = { x: 3200, y: 3200, z: 0 };
Scripts.resetScripts([Scripts.defineBotScript({ id: "onboarding_walker", name: "Walker", description: "test", next: () => null })]);

let deployed;
beforeEach(() => {
  Plans.reset();
  Plans._state.file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "onboarding-")), "bot-plans.json");
  deployed = [];
  let n = 0;
  Plan.useHost({
    deployBots: (args) => { deployed.push(args); return { spawned: Array.from({ length: args.count }, () => `Bot${++n}`) }; },
    removeBot: () => {}, setParams: () => {}, entries: () => [], play: () => {}, unplay: () => {},
    setup: () => {}, scripts: () => new Map([["walker", {}]]), runs: () => true, api: null,
  });
});
const start = (row) => { Plan.save({ id: "crew", name: "Crew", rows: [{ script: "walker", count: 1, ...row }] }); return Plan.deploy("crew", { location: AT, trigger: "now" }); };

test("a row's setup onboarded: false reaches the bots host; without it the plan deploys onboarded", () => {
  start({ setup: { onboarded: false } });
  assert.deepEqual(deployed[0].setup.filter((part) => part.onboarded !== undefined), [{ onboarded: false }]);
  Plans.reset(); deployed = [];
  start({});
  assert.deepEqual(deployed[0].setup.filter((part) => part.onboarded !== undefined), [{ onboarded: true }]);
});

/** Logs one bot in through the host; returns what the host asked of the login and told the other plugins on its first turn. */
function login({ onboarded, names = null, persistent = false }) {
  const events = [];
  const logins = [];
  Host.host.entries.clear();
  Host.host.api = {
    core: { World: { getPlayerByName: () => null }, Player: {} }, getPluginConfig: () => undefined,
    emitPlayerLogin: (event) => logins.push(event),
    emitCustomEvent: (name) => events.push(name),
  };
  spawns.length = 0;
  const [username] = Host.deploy({ script: "onboarding_walker", at: AT, names, persistent, setup: onboarded === undefined ? null : { onboarded } });
  const entry = Host.entryOf(username);
  Host.turn(entry, Date.now());
  return { resume: spawns[0].resume, isNewAccount: logins[0]?.isNewAccount, skipped: events.includes("account:skip-onboarding"), onboarded: entry.player.getAttribute("account:onboarded") };
}

test("a new account with onboarded: false logs in as a new player and keeps every first-login screen", () => {
  saves = new Set();
  assert.deepEqual(login({ onboarded: false }), { resume: true, isNewAccount: true, skipped: false, onboarded: false });
});

test("a saved account its row names, with onboarded: false, comes back where it left off, halfway through Tutorial Island", () => {
  // Review #9196: a named bot was put at the row's tile, in Lumbridge with the tutorial still running, and could not finish it.
  saves = new Set(["Tutee"]);
  assert.deepEqual(login({ onboarded: false, names: ["Tutee"], persistent: true }), { resume: true, isNewAccount: false, skipped: false, onboarded: false });
});

test("an onboarded bot logs in as a set-up account, at the row's tile, with its onboarding skipped", () => {
  saves = new Set(["Tutee"]);
  assert.deepEqual(login({ onboarded: true, names: ["Tutee"], persistent: true }), { resume: false, isNewAccount: false, skipped: true, onboarded: true });
  assert.deepEqual(login({}), { resume: false, isNewAccount: false, skipped: true, onboarded: undefined });
});
