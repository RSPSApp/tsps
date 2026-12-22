// Run: node --test tests/player-sdk-api.test.cjs
//
// The player SDK's API: its reference (plugins/player-sdk/API.md) is current, and it covers rs-sdk's.
// rs-sdk's method names are listed here as of its sdk/API.md, so a script written against rs-sdk
// finds the same `bot` and `sdk` methods; the few it has that make no sense here are named, with
// the reason.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
require("../dist/Server").Server.installProductionPathResolver();
const { PlayerActions } = require("../plugins/player-sdk/runtime/PlayerActions.PlayerSdk");
const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
const { render, renderTools, OUT, TOOLS_OUT } = require("../scripts/player-sdk-api.cjs");

const RS_SDK_BOT = [
  "openGE", "searchGE", "placeGEOffer", "cancelGEOffer", "collectGEOffer", "collectGE", "skipTutorial",
  "dismissBlockingUI", "waitForDialogClose", "navigateDialog", "openDoor", "useItemOnLoc", "useItemOnNpc",
  "dropItem", "closeInterface", "chopTree", "burnLogs", "pickupItem", "talkTo", "interactLoc", "interactNpc",
  "pickpocketNpc", "walkTo", "closeShop", "openShop", "buyFromShop", "sellToShop", "openBank", "closeBank",
  "depositItem", "withdrawItem", "tradeWith", "offerTradeItems", "acceptTrade", "declineTrade", "trade",
  "serveTrades", "equipItem", "unequipItem", "getEquipment", "findEquippedItem", "eatFood", "attack",
  "attackPlayer", "castSpell", "castSpellOnPlayer", "waitForSkillLevel", "waitForInventoryItem", "waitForIdle",
  "fletchLogs", "craftLeather", "smithAtAnvil", "craftJewelry", "enchantItem", "stringAmulet", "mineRock",
  "activatePrayer", "deactivatePrayer", "deactivateAllPrayers",
];

const RS_SDK_SDK = [
  "isConnected", "isAuthenticated", "getConnectionState", "getState", "getStateReceivedAt", "getStateAge",
  "getChat", "getNewChat", "getChatFrom", "getSkill", "getSkillXp", "getSkills", "getInventoryItem",
  "findInventoryItem", "getInventory", "getEquipmentItem", "findEquipmentItem", "getEquipment", "getBankItem",
  "findBankItem", "getBankItems", "isBankOpen", "getNearbyNpc", "findNearbyNpc", "getNearbyNpcs",
  "findNearbyPlayer", "getNearbyPlayers", "getNearbyLoc", "findNearbyLoc", "getNearbyLocs", "findGroundItem",
  "getGroundItems", "getDialog", "getTradeState", "getPrayerState", "isPrayerActive", "getActivePrayers",
  "isDoorTemporarilyBlocked", "countInventoryItems", "clickInterfaceOption", "dm", "blockDoorTemporarily",
  "waitForChat", "waitForTradeRequest", "waitForReady", "waitForCondition", "waitForStateChange", "waitForTicks",
  "waitForStateUpdate", "getGEState", "sendGESearch", "scanNearbyLocs", "scanGroundItems", "scanFindNearbyLoc",
  "scanFindGroundItem", "sendWalk", "sendInteractLoc", "sendInteractNpc", "sendInteractPlayer", "sendTalkToNpc",
  "sendPickup", "sendUseItem", "sendUseEquipmentItem", "sendDropItem", "sendUseItemOnItem", "sendUseItemOnLoc",
  "sendUseItemOnNpc", "sendClickDialog", "clickDialogByText", "sendClickComponent", "sendClickComponentWithOption",
  "sendClickInterfaceOption", "sendAcceptCharacterDesign", "sendRandomizeCharacterDesign", "sendShopBuy",
  "sendShopSell", "sendCloseShop", "sendCloseModal", "sendCountDialog", "sendTradeRequest", "sendOfferItem",
  "sendRetractItem", "sendAcceptTrade", "sendDeclineTrade", "sendSetCombatStyle", "sendSpecialAttack",
  "sendTogglePrayer", "sendSpellOnNpc", "sendSpellOnPlayer", "sendSpellOnTarget", "sendSpellOnItem",
  "sendSpellOnGroundItem", "sendSpellOnLoc", "sendSetTab", "sendSay", "say", "sendPrivateMessage", "sendWait",
  "sendBankDeposit", "sendBankWithdraw", "sendFindPath", "findPath",
];

// rs-sdk methods with no meaning here: the SDK runs inside the server, with no connection or
// browser to manage, and tsps's exchange is read through getGEState/searchGE in the game.
const NOT_HERE = {
  connect: "no connection", disconnect: "no connection", onConnectionStateChange: "no connection",
  onStateUpdate: "state is read live; wait with waitForTicks/waitForStateUpdate", getReconnectAttempt: "no connection",
  getConnectionMode: "no connection", isBotConnected: "no connection", waitForBotConnection: "no connection",
  waitForConnection: "no connection", checkBotStatus: "no connection", launchBrowser: "no browser client",
  sendScreenshot: "no client to capture",
  getGEAvailability: "rs-sdk's public HTTP market; tsps's exchange is in the game (getGEState, actions.searchGE)",
  getMarketItems: "as getGEAvailability", getMarketItem: "as getGEAvailability", getMarketHistory: "as getGEAvailability",
};

const has = (Class, name) => typeof Class.prototype[name] === "function";

test("plugins/player-sdk/API.md is current (node scripts/player-sdk-api.cjs)", () => {
  assert.equal(fs.readFileSync(OUT, "utf8"), render(), "API.md is out of date: run node scripts/player-sdk-api.cjs");
  assert.equal(fs.readFileSync(TOOLS_OUT, "utf8"), renderTools(), "llm-tools.json is out of date: run node scripts/player-sdk-api.cjs");
});

test("every rs-sdk bot method is here", () => {
  assert.deepEqual(RS_SDK_BOT.filter((name) => !has(PlayerActions, name)), []);
});

test("every rs-sdk sdk method is here, but for the ones that have no meaning in-server", () => {
  assert.deepEqual(RS_SDK_SDK.filter((name) => !has(PlayerSDK, name)), []);
  for (const name of Object.keys(NOT_HERE)) assert.equal(RS_SDK_SDK.includes(name), false, `${name} is both listed and excused`);
});

test("every public method is described in API.md", () => {
  assert.equal(render().includes("_No description._"), false, "a method has no comment above it");
});

test("every sdk method fits the framework: a read (with its source), a rule, a click or a routine", () => {
  const { classified } = require("../scripts/player-sdk-api.cjs");
  const { CLIENT_READS } = require("../plugins/player-sdk/runtime/Reads.PlayerSdk");
  const { items, admin } = classified();
  assert.deepEqual(items.filter((item) => !["read", "rule", "click", "routine"].includes(item.kind)), [], "Unclassified methods");
  for (const item of items.filter((each) => each.kind === "read")) assert.ok(item.source, `${item.signature} is a read without a source`);
  const listedGrouped = new Set(items.map((item) => `${item.group}.${item.as}`));
  const Groups = require("../plugins/player-sdk/runtime/Groups.PlayerSdk");
  const flat = Groups.flatNames(PlayerSDK, PlayerActions);
  // A flat name is listed when its grouped name is (sendSay and say are both sdk.client.write.say).
  const listed = new Set([...flat].filter(([, grouped]) => listedGrouped.has(grouped)).map(([name]) => name));
  for (const item of items) listed.add(item.signature.replace(/\(.*/, "").replace(/^(static |async )+/, ""));
  assert.deepEqual(CLIENT_READS.filter((name) => !listed.has(name)), [], "a client read is missing from the reference");
  assert.deepEqual(admin.filter((item) => CLIENT_READS.includes(item.signature.replace(/\(.*/, ""))), [], "a client read listed as admin");
  const sdkMethods = Object.getOwnPropertyNames(PlayerSDK.prototype).filter((name) => name !== "constructor" && !name.startsWith("#") && !name.startsWith("_"));
  const publicSdk = sdkMethods.filter((name) => typeof Object.getOwnPropertyDescriptor(PlayerSDK.prototype, name)?.value === "function");
  assert.deepEqual(publicSdk.filter((name) => !listed.has(name)), [], "a PlayerSDK method is not in the reference");
});
