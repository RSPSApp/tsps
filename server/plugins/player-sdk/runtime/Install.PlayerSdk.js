"use strict";

// Joins the topic files onto the three core classes, once all three cores are loaded. A topic file may hold a class for
// each core (a topic such as `read/Skills` has raw reads on PlayerSDK and handle reads on ClientQueries), and a class may
// read the other core's shared helpers, so the topics load only after every core has defined its exports: each core calls
// register() at its bottom, and the last one to register installs everything.
const { install } = require("./MixIn.PlayerSdk");

const CORES = { Sdk: null, Queries: null, Actions: null };
let installed = false;

const TOPICS = {
  Sdk: [
    "../client/read/Chat.PlayerSdk",
    "../client/read/Combat.PlayerSdk",
    "../client/read/Exchange.PlayerSdk",
    "../client/read/Interfaces.PlayerSdk",
    "../client/read/Items.PlayerSdk",
    "../client/read/QuestHelper.PlayerSdk",
    "../client/read/Scene.PlayerSdk",
    "../client/read/Session.PlayerSdk",
    "../client/read/Skills.PlayerSdk",
    "../client/read/Varps.PlayerSdk",
    "../client/queries/Combat.PlayerSdk",
    "../client/queries/Progress.PlayerSdk",
    "../client/queries/Routes.PlayerSdk",
    "../client/queries/World.PlayerSdk",
    "../client/write/Chat.PlayerSdk",
    "../client/write/Combat.PlayerSdk",
    "../client/write/Exchange.PlayerSdk",
    "../client/write/Interact.PlayerSdk",
    "../client/write/Interfaces.PlayerSdk",
    "../client/write/Items.PlayerSdk",
    "../client/write/Movement.PlayerSdk",
    "../client/write/QuestHelper.PlayerSdk",
    "../client/write/Session.PlayerSdk",
    "../client/actions/ClickingThings.PlayerSdk",
    "../client/actions/GettingAbout.PlayerSdk",
    "../client/actions/Waits.PlayerSdk",
  ],
  Queries: [
    "../client/read/Combat.PlayerSdk",
    "../client/read/Condition.PlayerSdk",
    "../client/read/Exchange.PlayerSdk",
    "../client/read/Items.PlayerSdk",
    "../client/read/Scene.PlayerSdk",
    "../client/read/Self.PlayerSdk",
    "../client/read/Session.PlayerSdk",
    "../client/read/Skills.PlayerSdk",
    "../client/queries/Combat.PlayerSdk",
    "../client/queries/Progress.PlayerSdk",
    "../client/queries/Routes.PlayerSdk",
    "../client/queries/Server.PlayerSdk",
    "../client/queries/Skilling.PlayerSdk",
    "../client/queries/Wilderness.PlayerSdk",
    "../client/queries/World.PlayerSdk",
    "../admin/Combat.PlayerSdk",
    "../admin/Events.PlayerSdk",
    "../admin/Movement.PlayerSdk",
    "../admin/Players.PlayerSdk",
    "../data/Skilling.PlayerSdk",
    "../data/World.PlayerSdk",
  ],
  Actions: [
    "../client/actions/BanksShops.PlayerSdk",
    "../client/actions/ClickingThings.PlayerSdk",
    "../client/actions/CombatPrayer.PlayerSdk",
    "../client/actions/GettingAbout.PlayerSdk",
    "../client/actions/GrandExchange.PlayerSdk",
    "../client/actions/Items.PlayerSdk",
    "../client/actions/QuestHelper.PlayerSdk",
    "../client/actions/Skilling.PlayerSdk",
    "../client/actions/TradingWithPlayers.PlayerSdk",
    "../client/actions/Waits.PlayerSdk",
  ],
};

/** A core calls this once its exports and shared helpers are defined. */
function register(key, Class) {
  CORES[key] = Class;
  if (installed) return;
  // Loading the other cores here means a test that requires any one core still gets every method.
  require("./Sdk.PlayerSdk");
  require("./Queries.PlayerSdk");
  require("./PlayerActions.PlayerSdk");
  if (installed || Object.values(CORES).some((core) => !core)) return; // the innermost register already installed
  installed = true;
  for (const [key, files] of Object.entries(TOPICS)) install(CORES[key], files.map((file) => require(file)[key]));
}

module.exports = { register, TOPICS };
