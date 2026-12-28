// Run after `yarn build`: node --test tests/group-ironman.test.cjs
// GroupIronman.plugin.js with Grouping and GroupStorage: a group's mode and forming it, who may join,
// Hardcore lives, what a leaver becomes, Unranked by way of the Lumbridge tutor, and new members'
// wealth limits on trades and storage; what a newcomer on The Node waits for until their group is formed.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test, before, beforeEach, afterEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Item } = require("../dist/game/model/Item");
const { Misc } = require("../dist/util/Misc");
const { DisplayNames } = require("../dist/game/entity/impl/player/DisplayNames");
const Grouping = require("../plugins/interface/Grouping.plugin");
const GroupStorage = require("../plugins/interface/GroupStorage.plugin");
const GroupIronman = require("../plugins/modes/GroupIronman.plugin");

const { Common, Hardcore, Leaving, Store, Unranked, Variants, Wealth } = GroupIronman._test;
const Groups = Grouping._test.Store;
const GroupLeaving = Grouping._test.Leaving;
const Storage = GroupStorage._test;

const COINS = 995;
const WHIP = 4151;
const BANDOS_CHESTPLATE = 11832; // 290,010 coins' worth
const FIRE_CAPE = 6570; // untradeable
const DAY_MS = 24 * 60 * 60 * 1000;

let core;
let dir;
let online;
let handlers;
let hooks;

const encoded = (name) => Misc.stringToLongBigInt(name);
const said = (player) => player.log.messages.at(-1);
const message = (key, values) => Common.message(key, values);

function emit(name, payload) {
  for (const handler of handlers.get(name) ?? []) handler(payload);
  return payload;
}

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const real = PluginManager.getCoreApi();
  const World = {
    getPlayers: () => ({ search: (filter) => online.find(filter) ?? null, forEach: (action) => online.forEach(action) }),
  };
  // Teleports land at once here: the travel itself is the core's.
  const TeleportHandler = { checkReqs: () => true, confirm: (player, to, proceed) => proceed(), teleport: (player, to) => player.moveTo(to) };
  core = { ...real, World, TeleportHandler, WorldDefinition: { isMembersWorld: () => true } };
});

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "group-ironman-"));
  process.env[Groups.FILE_ENV] = path.join(dir, "groups.json");
  process.env[Store.FILE_ENV] = path.join(dir, "group-ironman.json");
  process.env[Storage.Store.FILE_ENV] = path.join(dir, "group-storage.json");
  process.env[DisplayNames.FILE_ENV] = path.join(dir, "display-names.json");
  DisplayNames.reset();
  Groups.reset();
  Store.reset();
  Storage.Store.reset();
  GroupIronman._test.Pvm.reset();
  online = [];
  handlers = new Map();
  hooks = new Map();
  const add = (key, handler) => hooks.set(key, [...(hooks.get(key) ?? []), handler]);
  const api = new Proxy({
    core,
    persistAttribute() {},
    registerCustomInterface() {},
    registerCommand: (name, handler) => add(`command:${name}`, handler),
    onObjectInteraction: (name, actions) => add(`object:${name}`, actions),
    onCustomEvent: (name, handler) => handlers.set(name, [...(handlers.get(name) ?? []), handler]),
    emitCustomEvent: (name, payload) => emit(name, payload),
  }, { get: (target, key) => (key in target ? target[key] : (...args) => add(String(key), args.at(-1))) });
  Grouping.register(api);
  GroupStorage.register(api);
  GroupIronman.register(api);
  // The Ironman plugin's answers, kept in the attribute it keeps.
  handlers.set("ironman:mode", [(query) => {
    query.mode = query.player?.getAttribute?.("ironman:mode") ?? "none";
  }]);
  handlers.set("ironman:set-mode", [(request) => {
    request.player.setAttribute("ironman:mode", request.mode === "none" ? null : request.mode);
    request.handled = true;
  }]);
});

afterEach(() => {
  DisplayNames.reset();
  fs.rmSync(dir, { recursive: true, force: true });
});

/** A real player, logged in, whose messages and opened interfaces are recorded. */
function account(name, mode = "group") {
  const player = new Player(null);
  player.setUsername(name);
  if (mode) player.setAttribute("ironman:mode", mode);
  const log = { messages: [], interfaces: [] };
  const known = {
    sendMessage(text) { log.messages.push(text); return sender; },
    sendInterface(id) { log.interfaces.push(id); player.setInterfaceId(id); return sender; },
    sendInterfaceRemoval() { player.setInterfaceId(-1); return sender; },
  };
  const sender = new Proxy(known, { get: (target, key) => (key in target ? target[key] : () => sender) });
  player.getPacketSender = () => sender;
  player.sendMessage = (text) => log.messages.push(text);
  player.getRelations = () => ({ hasIgnore: () => false, isVisibleTo: () => true });
  online.push(player);
  Object.assign(player, { log });
  for (const handler of hooks.get("onPlayerLogin") ?? []) handler({ player, username: name });
  return player;
}

const command = (name, player, ...words) => {
  for (const handler of hooks.get(`command:${name}`)) handler({ player, parts: [name, ...words.join(" ").split(" ").filter(Boolean)] });
  return said(player);
};
const group = (player, ...words) => command("group", player, ...words);
const gim = (player, ...words) => command("gim", player, ...words);
const groupOf = (player) => Groups.groupOf("main", encoded(player.getUsername()));
const recordOf = (player) => Store.get(groupOf(player).id);
const modeOf = (player) => player.getAttribute("ironman:mode") ?? "none";
let clock = 0;
const realNow = performance.now;
/** Lets Grouping's two-second wait between invitations pass. */
function wait() {
  clock += 3000;
  performance.now = () => clock;
}

function formed(leader, ...members) {
  for (const member of members) {
    wait();
    group(leader, "invite", member.getUsername());
    group(member, "accept");
  }
  gim(leader, "form");
}

function leaveAndSettle(player) {
  group(player, "leave");
  GroupLeaving.settle(Date.now() + GroupLeaving.LEAVING_MS + 1000);
}

function choose(player, button) {
  const buttonId = core.CacheDefinitions.getComponentId(`gim_leaving:${button}`);
  for (let i = 0; i < 2; i++) Leaving.click({ player, buttonId, action: 1, handled: false });
}

test.after?.(() => {
  performance.now = realNow;
});

// --- A group's mode, forming it, joining -----------------------------------------------------

test("a group plays its leader's mode; forming makes originals and prestige; Hardcore gets a life per member and no newcomers", () => {
  const alice = account("alice", "group-hardcore");
  const bob = account("bob", "group-hardcore");
  const carl = account("carl", "group");
  wait();
  assert.equal(group(alice, "invite", "carl"), message("variantMismatch"));
  formed(alice, bob);
  const record = recordOf(alice);
  assert.deepEqual([record.variant, record.prestige, record.lives], ["hardcore", true, 2]);
  assert.deepEqual(record.originals.sort(), ["alice", "bob"]);
  assert.ok(bob.log.messages.includes(message("formed")));
  assert.equal(gim(bob, "form"), "Only the group leader can do that.");
  assert.equal(gim(alice, "form"), message("alreadyFormed"));

  const dana = account("dana", "group-hardcore");
  wait();
  assert.equal(group(alice, "invite", "dana"), message("hardcoreNoNewMembers"));
  assert.ok(carl && dana);
});

test("a formed group is warned before an invitation costs its prestige, and loses it when the player joins", () => {
  const alice = account("alice");
  const bob = account("bob");
  formed(alice, bob);
  assert.equal(recordOf(alice).prestige, true);
  const carl = account("carl");
  wait();
  assert.equal(group(alice, "invite", "carl"), message("warnPrestige"));
  wait();
  assert.equal(group(alice, "invite", "carl"), "You invite carl to join your group.");
  group(carl, "accept");
  assert.equal(recordOf(alice).prestige, false);
  assert.ok(bob.log.messages.includes(message("prestigeLost")));
  assert.equal(recordOf(alice).originals.includes("carl"), false, "a newcomer has no individual prestige");
});

test("a ranked group that takes a player who has played before becomes Unranked; an Unranked group makes its joiners Unranked", () => {
  const alice = account("alice");
  const bob = account("bob");
  formed(alice, bob);
  const eve = account("eve");
  eve.setAttribute(Variants.EXPERIENCED_ATTRIBUTE, true);
  wait();
  assert.equal(group(alice, "invite", "eve"), message("warnUnranked", { name: "eve" }));
  wait();
  group(alice, "invite", "eve");
  group(eve, "accept");
  assert.equal(recordOf(alice).variant, "unranked");
  assert.deepEqual([alice, bob].map(modeOf), ["group-unranked", "group-unranked"]);
  assert.ok(bob.log.messages.includes(message("nowUnranked")));

  const frank = account("frank");
  wait();
  group(alice, "invite", "frank");
  group(frank, "accept");
  assert.equal(modeOf(frank), "group-unranked");
  assert.equal(said(frank), message("youAreUnranked"));

  const gina = account("gina", "group-unranked");
  const hank = account("hank");
  wait();
  assert.equal(group(hank, "invite", "gina"), message("warnUnranked", { name: "gina" }), "an Unranked player would turn a ranked group too");
});

// --- Hardcore lives ----------------------------------------------------------------------------

test("a Hardcore group loses a life at a dangerous or unsafe death and when someone leaves; at none it is a Group Ironman group", () => {
  const alice = account("alice", "group-hardcore");
  const bob = account("bob", "group-hardcore");
  const carl = account("carl", "group-hardcore");
  formed(alice, bob, carl);
  const die = (player, itemsLost, area = null) => emit("player:died", { player, itemsLost, area });
  die(alice, true);
  assert.equal(recordOf(alice).lives, 2);
  assert.ok(bob.log.messages.includes(message("lifeLost", { name: "alice", lives: 2, livesWord: "lives" })));
  die(alice, false);
  assert.equal(recordOf(alice).lives, 2, "a safe death costs nothing");
  die(bob, false, { pluginName: "PestControl", getName: () => "Pest Control" });
  assert.equal(recordOf(alice).lives, 1, "Pest Control is unsafe for a Hardcore group");

  leaveAndSettle(carl);
  const record = recordOf(alice);
  assert.deepEqual([record.lives, record.variant], [0, "ranked"]);
  assert.deepEqual([alice, bob].map(modeOf), ["group", "group"]);
  assert.ok(alice.log.messages.includes(message("hardcoreLost")));
});

test("a Hardcore group is told of a life lost to a member who left while away by their display name", () => {
  const alice = account("alice", "group-hardcore");
  const bob = account("bob", "group-hardcore");
  const carl = account("carl", "group-hardcore");
  formed(alice, bob, carl);
  DisplayNames.set("bob", "New Name", Date.now(), 0);
  bob.setDisplayName("New Name");
  for (const leaver of [bob, carl]) {
    group(leaver, "leave");
    online = online.filter((player) => player !== leaver);
    for (const handler of hooks.get("onPlayerLogout")) handler({ player: leaver });
  }
  GroupLeaving.settle(Date.now() + GroupLeaving.LEAVING_MS + 1000);
  const told = (name, lives, livesWord) => assert.ok(alice.log.messages.includes(message("lifeLostLeaving", { name, lives, livesWord })), name);
  told("New Name", 2, "lives");
  told("carl", 1, "life");
});

test("a Hardcore group is told of a life lost to a leaver without a display name as the group names them", () => {
  const alice = account("alice", "group-hardcore");
  const bob = account("Bob_Smith", "group-hardcore");
  const mixed = account("MIXED_case", "group-hardcore");
  formed(alice, bob, mixed);
  for (const leaver of [bob, mixed]) {
    group(leaver, "leave");
    online = online.filter((player) => player !== leaver);
    for (const handler of hooks.get("onPlayerLogout")) handler({ player: leaver });
  }
  GroupLeaving.settle(Date.now() + GroupLeaving.LEAVING_MS + 1000);
  const told = (name, lives, livesWord) => assert.ok(alice.log.messages.includes(message("lifeLostLeaving", { name, lives, livesWord })), name);
  told("Bob Smith", 2, "lives");
  told("MIXED case", 1, "life");
  assert.ok(alice.log.messages.includes("MIXED case has left the group."), "the group's own line names them the same");
});
// --- Leaving -----------------------------------------------------------------------------------

test("a leaver chooses: Ranked deletes their tradeables and leads a new group, Unranked keeps items, Regular stops being an Ironman", () => {
  const alice = account("alice");
  const bob = account("bob");
  const carl = account("carl");
  const dana = account("dana");
  formed(alice, bob, carl, dana);
  bob.getInventory().adds(COINS, 500).adds(WHIP, 1).adds(FIRE_CAPE, 1);
  bob.getBank(0).adds(COINS, 1000);

  leaveAndSettle(bob);
  assert.equal(groupOf(bob), undefined);
  assert.equal(bob.getInterfaceId(), core.CacheDefinitions.getInterfaceId("gim_leaving"));
  assert.equal(Store.hasPendingChoice("bob"), true);
  // Other stores (Death's Office, coffers, ...) are asked, with what is lost, for { id, amount } records.
  const wipes = [];
  handlers.set("group-ironman:wipe-tradeables", [(request) => wipes.push(request)]);
  choose(bob, "gim_competitive_button");
  assert.equal(wipes.length, 1);
  assert.deepEqual([wipes[0].lost(WHIP, 1), wipes[0].lost(COINS, 50), wipes[0].lost(FIRE_CAPE, 1)], [true, true, false]);
  assert.equal(bob.getInventory().getAmount(COINS), 0);
  assert.equal(bob.getInventory().getAmount(WHIP), 0);
  assert.equal(bob.getInventory().getAmount(FIRE_CAPE), 1, "untradeables stay");
  assert.equal(bob.getBank(0).getAmount(COINS), 0);
  assert.deepEqual([modeOf(bob), bob.getAttribute(Variants.EXPERIENCED_ATTRIBUTE)], ["group", true]);
  assert.equal(groupOf(bob).leader, encoded("bob"), "they lead a new group");
  assert.equal(recordOf(bob).variant, "ranked");
  assert.equal(Store.hasPendingChoice("bob"), false);

  carl.getInventory().adds(WHIP, 1);
  leaveAndSettle(carl);
  choose(carl, "gim_button");
  assert.deepEqual([modeOf(carl), carl.getInventory().getAmount(WHIP), recordOf(carl).variant], ["group-unranked", 1, "unranked"]);

  leaveAndSettle(dana);
  const one = core.CacheDefinitions.getComponentId("gim_leaving:main_button");
  Leaving.click({ player: dana, buttonId: one, action: 1, handled: false });
  assert.equal(modeOf(dana), "group", "one click only selects");
  Leaving.click({ player: dana, buttonId: one, action: 1, handled: false });
  assert.deepEqual([modeOf(dana), groupOf(dana)], ["none", undefined]);
});

test("a choice waits for the leaver's next login, saved across a restart", () => {
  const alice = account("alice");
  const bob = account("bob");
  formed(alice, bob);
  group(bob, "leave");
  online = online.filter((player) => player !== bob);
  for (const handler of hooks.get("onPlayerLogout")) handler({ player: bob });
  GroupLeaving.settle(Date.now() + GroupLeaving.LEAVING_MS + 1000);
  Store.reset();
  const back = account("bob");
  assert.equal(back.getInterfaceId(), core.CacheDefinitions.getInterfaceId("gim_leaving"));
  assert.ok(alice);
});

// --- Unranked by way of the Lumbridge tutor ---------------------------------------------------

test("becoming Unranked off the island takes seven days; choosing it again calls it off", () => {
  const iron = account("iron", "ironman");
  const change = (player, from, upgrades = false) =>
    emit("ironman:change-mode", { player, from, to: "group-unranked", upgrades, allowed: true, reason: null });
  const first = change(iron, "ironman");
  assert.deepEqual([first.allowed, first.reason], [false, message("unrankedSwitchPending", { days: 7 })]);
  assert.equal(change(iron, "ironman").reason, message("unrankedSwitchCancelled"));
  change(iron, "ironman");
  Unranked.settle(iron, Date.now() + 6 * DAY_MS);
  assert.equal(modeOf(iron), "ironman");
  Unranked.settle(iron, Date.now() + 8 * DAY_MS);
  assert.equal(modeOf(iron), "group-unranked");

  const main = account("main", null);
  assert.equal(change(main, "none").reason, message("unrankedOnlyIron"));
  assert.equal(change(account("islander", "ironman"), "ironman", true).allowed, true, "on the island it is immediate");
});

// --- Wealth limits -----------------------------------------------------------------------------

test("a new member's receipts from the group are limited week by week, on trades and at storage Save", () => {
  const alice = account("alice");
  const bob = account("bob");
  formed(alice, bob);
  const carl = account("carl");
  wait();
  group(alice, "invite", "carl");
  wait();
  group(alice, "invite", "carl");
  group(carl, "accept");
  assert.equal(Wealth.remaining(carl), 1_000_000);
  assert.equal(Wealth.remaining(alice), null, "originals have no limit");

  const offering = (player, items) => {
    player.getTrading = () => ({ getContainer: () => ({ getValidItems: () => items }) });
  };
  const canTrade = (player, target) => {
    const event = { player, target, allow: null };
    for (const handler of hooks.get("onCanTrade")) handler(event);
    return event.allow;
  };
  offering(alice, [new Item(COINS, 1_000_001)]);
  offering(carl, []);
  assert.equal(canTrade(alice, carl), false);
  assert.equal(said(carl), message("capReached", { left: "1,000,000" }));
  offering(alice, [new Item(COINS, 600_000)]);
  assert.equal(canTrade(alice, carl), null);
  for (const handler of hooks.get("onTradeCompleted")) handler({ player: carl, partner: alice, received: [new Item(COINS, 600_000)], given: [] });
  assert.equal(Wealth.remaining(carl), 400_000);

  Storage.Store.commit(groupOf(alice).id, [{ id: BANDOS_CHESTPLATE, amount: 2 }]);
  const takeOut = (amount) => {
    const request = { player: carl, groupId: groupOf(alice).id, items: [{ id: BANDOS_CHESTPLATE, amount }], allowed: true, reason: null };
    emit("group-storage:can-withdraw", request);
    if (request.allowed !== false) emit("group-storage:withdrawn", request);
    return request.allowed;
  };
  assert.equal(takeOut(2), false, "580,020 coins' worth is over what is left");
  assert.equal(takeOut(1), true);
  assert.equal(Wealth.remaining(carl), 400_000 - 290_010);
  assert.equal(emit("group-storage:limit", { player: carl, groupId: groupOf(alice).id, remaining: null }).remaining, 109_990);

  // Each week's limit is its own: what came in during the first week doesn't count against the next.
  assert.equal(Wealth.remaining(carl, Date.now() + Wealth.WEEK_MS), 20_000_000, "the second week starts afresh");
  Wealth.count(carl, 5_000_000, Date.now() + Wealth.WEEK_MS);
  assert.equal(Wealth.remaining(carl, Date.now() + Wealth.WEEK_MS), 15_000_000);
  assert.equal(Wealth.remaining(carl, Date.now() + 2 * Wealth.WEEK_MS), 50_000_000, "the third week's limit, afresh");
  assert.equal(Wealth.remaining(carl, Date.now() + 4 * Wealth.WEEK_MS), null, "none from the fifth week");
});

// --- Item restrictions and prestige lost to outside help ---------------------------------------

const npcNamed = (name) => ({ getDefinition: () => ({ getName: () => name }) });

test("a newcomer can't equip a listed unique until they have killed its source; originals and the Gauntlet's own gear are free", () => {
  const { Restrictions } = GroupIronman._test;
  const alice = account("alice");
  const bob = account("bob");
  formed(alice, bob);
  const carl = account("carl");
  wait();
  group(alice, "invite", "carl");
  wait();
  group(alice, "invite", "carl");
  group(carl, "accept");
  const equip = (player, id) => {
    const event = { player, slot: 4, item: new Item(id, 1), allow: null };
    for (const handler of hooks.get("onCanEquip")) handler(event);
    return event.allow;
  };
  assert.equal(equip(carl, BANDOS_CHESTPLATE), false);
  assert.equal(said(carl), message("restrictedItem", { source: "General Graardor" }));
  assert.equal(equip(alice, BANDOS_CHESTPLATE), null, "an original member wears it");
  handlers.set("collection-log:kill-count", [(query) => {
    if (query.category === "General Graardor") query.count = 1;
  }]);
  assert.equal(equip(carl, BANDOS_CHESTPLATE), null, "after one Graardor kill");

  assert.equal(equip(carl, WHIP), false);
  emit("npc-drops:roll", { player: carl, npc: npcNamed("Abyssal demon"), drops: [], damagers: [carl] });
  assert.equal(equip(carl, WHIP), null, "after an abyssal demon kill");
  const echoBoots = core.CacheDefinitions.getObjId("echo_boots") ?? 28945;
  assert.equal(equip(carl, echoBoots), false, "Echo boots: the Fortis Colosseum");
  assert.equal(said(carl), message("restrictedItem", { source: "Fortis Colosseum" }));
  const basicHelm = 23886; // Crystal helm (basic), the Gauntlet's own
  assert.equal(equip(carl, basicHelm), null);
  assert.equal(Restrictions.restricted(carl, Date.now() + 5 * Wealth.WEEK_MS), false, "over after five weeks");
});

test("a prestige boss kill someone outside the group helped with costs Group Prestige", () => {
  const alice = account("alice");
  const bob = account("bob");
  formed(alice, bob);
  const stranger = account("stranger", null);
  emit("npc-drops:roll", { player: alice, npc: npcNamed("Nex"), drops: [], damagers: [alice, bob] });
  assert.equal(recordOf(alice).prestige, true, "group mates are no outsiders");
  emit("npc-drops:roll", { player: alice, npc: npcNamed("Zulrah"), drops: [], damagers: [alice, stranger] });
  assert.equal(recordOf(alice).prestige, true, "Zulrah isn't on the list");
  emit("npc-drops:roll", { player: alice, npc: npcNamed("Nex"), drops: [], damagers: [alice, stranger] });
  assert.equal(recordOf(alice).prestige, false);
  assert.ok(bob.log.messages.includes(message("prestigeLost")));
});

// --- The Node and group names --------------------------------------------------------------------

test("Group Ironmen reach The Node from Tutorial Island, the Lumbridge portal and the helm; its portal leads back and marks them as having played", () => {
  const { Node } = GroupIronman._test;
  const alice = account("alice");
  const main = account("main", null);
  assert.deepEqual(emit("tutorial-island:destination", { player: alice, location: null }).location, Node.NODE_ARRIVAL);
  assert.equal(emit("tutorial-island:destination", { player: main, location: null }).location, null);

  const portal = (player, name) => {
    let handled = false;
    for (const actions of hooks.get("object:Portal")) handled = actions.Enter({ player, objectId: core.CacheDefinitions.getLocId(name) }) || handled;
    return handled;
  };
  const at = (player) => [player.getLocation().getX(), player.getLocation().getY()];
  assert.equal(portal(alice, "gim_portal_lumbridge_portal"), true);
  assert.deepEqual(at(alice), [Node.NODE_ARRIVAL.x, Node.NODE_ARRIVAL.y]);
  assert.equal(alice.getAttribute(Variants.EXPERIENCED_ATTRIBUTE) ?? false, false);
  portal(main, "gim_portal_lumbridge_portal");
  assert.equal(said(main), Node.MESSAGE.NOT_GROUP_IRONMAN);
  assert.equal(portal(main, "poh_portal_rimmington") || false, false, "other portals aren't The Node's");

  // A formed group's member goes straight to the mainland, in front of the Lumbridge portal.
  const bob = account("bob");
  const carl = account("carl");
  formed(bob, carl);
  portal(bob, "gim_portal");
  assert.deepEqual(at(bob), [Node.LUMBRIDGE_ARRIVAL.x, Node.LUMBRIDGE_ARRIVAL.y]);
  assert.deepEqual(at(bob), [3217, 3236], "north of the portal's wall, the side towards the general store");
  assert.equal(bob.getAttribute(Variants.EXPERIENCED_ATTRIBUTE), true, "the mainland makes them experienced");
  Node.helmTeleport({ player: bob });
  assert.deepEqual(at(bob), [Node.NODE_ARRIVAL.x, Node.NODE_ARRIVAL.y]);

  // No formed group: another game mode first (Update:Group Ironman).
  const prompts = [];
  Common.api.sendMultiChatboxPrompt = (player, title, ...pairs) => { prompts.push({ player, title, pairs }); return true; };
  const answer = (option) => { const prompt = prompts.at(-1); prompt.pairs[prompt.pairs.indexOf(option) + 1](); };
  const hana = newcomer("hana");
  hana.moveTo(new core.Location(Node.NODE_ARRIVAL.x, Node.NODE_ARRIVAL.y, 0));
  portal(hana, "gim_portal");
  assert.equal(prompts.at(-1).title, Node.MESSAGE.CHOOSE_MODE);
  answer("Stay on The Node.");
  assert.deepEqual([at(hana), modeOf(hana)], [[Node.NODE_ARRIVAL.x, Node.NODE_ARRIVAL.y], "group"]);
  portal(hana, "gim_portal");
  answer("Become an Ironman.");
  assert.deepEqual([at(hana), modeOf(hana)], [[Node.LUMBRIDGE_ARRIVAL.x, Node.LUMBRIDGE_ARRIVAL.y], "ironman"]);

  // Alice came from the mainland: she goes back as she came, with no choice.
  const before = prompts.length;
  portal(alice, "gim_portal");
  assert.deepEqual([at(alice), modeOf(alice), prompts.length], [[Node.LUMBRIDGE_ARRIVAL.x, Node.LUMBRIDGE_ARRIVAL.y], "group", before]);

  // A group still forming is a group: no choice, for its leader or a member, until it's formed or left.
  const dana = newcomer("dana");
  const erin = newcomer("erin");
  emit("grouping:create", { player: dana });
  wait();
  group(dana, "invite", "erin");
  group(erin, "accept");
  assert.ok(groupOf(erin), "erin joined the forming group");
  const asked = prompts.length;
  for (const player of [dana, erin]) {
    player.moveTo(new core.Location(Node.NODE_ARRIVAL.x, Node.NODE_ARRIVAL.y, 0));
    portal(player, "gim_portal");
    assert.equal(said(player), Node.MESSAGE.NOT_FORMED, player.getUsername());
    assert.deepEqual([at(player), modeOf(player)], [[Node.NODE_ARRIVAL.x, Node.NODE_ARRIVAL.y], "group"]);
  }
  assert.equal(prompts.length, asked, "no game mode question");
  group(erin, "leave");
  assert.equal(groupOf(erin), undefined, "left at once: the group isn't formed");
  portal(erin, "gim_portal");
  answer("Become a Hardcore Ironman.");
  assert.equal(modeOf(erin), "hardcore");

  // Asked in no group, then in one by the answer: it stays theirs, forming or formed meanwhile.
  const gus = newcomer("gus");
  portal(gus, "gim_portal");
  wait();
  group(dana, "invite", "gus");
  group(gus, "accept");
  answer("Become an Ironman.");
  assert.deepEqual([modeOf(gus), said(gus)], ["group", Node.MESSAGE.NOT_FORMED]);
  const fay = newcomer("fay");
  portal(fay, "gim_portal");
  wait();
  group(dana, "invite", "fay");
  group(fay, "accept");
  gim(dana, "form");
  answer("Become an Ironman.");
  assert.deepEqual([modeOf(fay), said(fay)], ["group", Node.MESSAGE.FORMED_SINCE]);
  assert.equal(groupOf(fay)?.id, groupOf(dana).id, "still in the group");
  assert.equal(groupOf(dana).leaving.has(encoded("fay")), false, "no leave started");
});

/** Sent to The Node by Tutorial Island (which moves them itself). */
function newcomer(name, mode) {
  const player = account(name, mode);
  emit("tutorial-island:destination", { player, location: null });
  return player;
}

/** Stands on The Node, never having been anywhere else. */
function onNode(name, mode) {
  const { Node } = GroupIronman._test;
  const player = newcomer(name, mode);
  player.moveTo(new core.Location(Node.NODE_ARRIVAL.x, Node.NODE_ARRIVAL.y, 0));
  return player;
}

test("a Group Ironman leaves The Node for the mainland once their group is formed, by a teleport as by its portal; those who have been there come and go", () => {
  const { Newcomers, Node } = GroupIronman._test;
  const LUMBRIDGE = new core.Location(3222, 3218, 0);
  const allowed = (player, destination = LUMBRIDGE) => emit("teleport:can-start", { player, destination, allow: null }).allow !== false;
  const respawn = (player) => emit("player:respawn", { player, killer: null, handled: false }).handled;

  const alice = onNode("alice");
  assert.equal(allowed(alice), false);
  assert.equal(said(alice), Newcomers.MESSAGE.NO_GROUP);
  assert.equal(allowed(alice, new core.Location(3100, 3030, 0)), true, "about The Node itself");
  alice.moveTo(new core.Location(3100, 3030, 0));
  assert.equal(respawn(alice), true);
  assert.deepEqual([alice.getLocation().getX(), alice.getLocation().getY()], [Node.NODE_ARRIVAL.x, Node.NODE_ARRIVAL.y]);

  const bob = onNode("bob");
  wait();
  group(alice, "invite", "bob");
  group(bob, "accept");
  for (const player of [alice, bob]) {
    assert.equal(allowed(player), false);
    assert.equal(said(player), Newcomers.MESSAGE.NOT_FORMED);
  }
  gim(alice, "form");
  for (const player of [alice, bob]) assert.deepEqual([allowed(player), respawn(player)], [true, false], player.getUsername());

  // A first death leads through Death's Office: its way out goes back to The Node.
  const carl = onNode("carl");
  const exit = (player) => { const { destination } = emit("deaths-office:exit", { player, destination: LUMBRIDGE }); return [destination.getX(), destination.getY()]; };
  emit("player:death-announce", { player: carl });
  carl.moveTo(new core.Location(3174, 5726, 0));
  assert.deepEqual([allowed(carl), exit(carl)], [false, [Node.NODE_ARRIVAL.x, Node.NODE_ARRIVAL.y]]);
  emit("deaths-office:left", { player: carl });
  assert.equal(carl.getAttribute(Newcomers.DIED_ATTRIBUTE), false, "back");
  assert.deepEqual(exit(bob), [LUMBRIDGE.getX(), LUMBRIDGE.getY()]);

  // Other modes, and Group Ironmen already on the mainland or who have been there.
  assert.equal(allowed(onNode("solo", "ironman")), true);
  assert.equal(allowed(onNode("regular", null)), true);
  const away = account("away");
  away.moveTo(LUMBRIDGE.clone());
  assert.deepEqual([allowed(away), respawn(away)], [true, false]);
  Node.helmTeleport({ player: away });
  assert.deepEqual([allowed(away), respawn(away)], [true, false], "came from the mainland");
  const veteran = onNode("veteran");
  veteran.setAttribute(Variants.EXPERIENCED_ATTRIBUTE, true);
  assert.equal(allowed(veteran), true);
  // An account from before Tutorial Island left its mark, logged out on The Node: free, and by the portal as it is.
  const earlier = account("earlier");
  earlier.moveTo(new core.Location(Node.NODE_ARRIVAL.x, Node.NODE_ARRIVAL.y, 0));
  assert.deepEqual([allowed(earlier), respawn(earlier)], [true, false]);
  Node.portal({ player: earlier, objectId: core.CacheDefinitions.getLocId("gim_portal") });
  assert.deepEqual([earlier.getLocation().getX(), modeOf(earlier)], [Node.LUMBRIDGE_ARRIVAL.x, "group"]);

  // Upstairs in The Node's house is The Node too.
  const upstairs = onNode("upstairs");
  upstairs.moveTo(new core.Location(3110, 3026, 1));
  assert.equal(allowed(upstairs), false);
  emit("player:death-announce", { player: upstairs });
  assert.equal(respawn(upstairs), true);
  assert.deepEqual([upstairs.getLocation().getX(), upstairs.getLocation().getY(), upstairs.getLocation().getZ()], [Node.NODE_ARRIVAL.x, Node.NODE_ARRIVAL.y, 0]);
});

test("a forming group's only member takes out what is stored; with another member in it, nobody new does", () => {
  const { SHARE } = GroupIronman._test.Newcomers.MESSAGE;
  const alice = onNode("alice");
  const bob = onNode("bob");
  const withdraw = (player) => { const { allowed, reason } = emit("group-storage:can-withdraw", { player, groupId: groupOf(player).id, items: [{ id: COINS, amount: 5 }], allowed: true, reason: null }); return [allowed, reason]; };
  emit("grouping:create", { player: alice });
  assert.equal(groupOf(alice).members.size, 1);
  assert.deepEqual(withdraw(alice), [true, null]);
  wait();
  group(alice, "invite", "bob");
  group(bob, "accept");
  assert.deepEqual(withdraw(alice), [false, SHARE]);
  group(bob, "leave");
  assert.deepEqual(withdraw(alice), [true, null]);
});

test("on The Node nothing passes between members until the group is formed; a group on the mainland shares as it did", () => {
  const { Newcomers } = GroupIronman._test;
  const { SHARE } = Newcomers.MESSAGE;
  const trade = (player, target) => {
    const event = { player, target, allow: null };
    for (const handler of hooks.get("onCanTrade")) handler(event);
    return event.allow !== false;
  };
  const ask = (player, target) => {
    const event = { player, target, handled: false };
    for (const handler of hooks.get("onTradeRequest")) handler(event);
    return !event.handled;
  };
  const dropOf = (owner) => ({ getOwner: () => owner.getUsername() });
  const take = (player, owner) => {
    const event = { player, groundItem: dropOf(owner), handled: false };
    for (const handler of hooks.get("onGroundItemPickup")) handler(event);
    const others = ["magic:can-telekinetic-grab", "ground-item:can-store"].map((name) => emit(name, { player, groundItem: dropOf(owner), allow: null }).allow !== false);
    assert.deepEqual(others, [!event.handled, !event.handled]);
    return !event.handled;
  };
  const storage = (player, way) => emit(`group-storage:can-${way}`, { player, groupId: groupOf(player).id, items: [{ id: COINS, amount: 5 }], allowed: true, reason: null });
  const all = (player, other) => [trade(player, other), ask(player, other), take(player, other), storage(player, "deposit").allowed, storage(player, "withdraw").allowed];

  const alice = onNode("alice");
  const bob = onNode("bob");
  assert.equal(trade(alice, bob), true, "in no group, the Ironman plugin answers");
  wait();
  group(alice, "invite", "bob");
  group(bob, "accept");
  for (const [player, other] of [[alice, bob], [bob, alice]]) {
    assert.deepEqual(all(player, other), [false, false, false, false, false]);
    assert.equal(said(player), SHARE);
    assert.equal(storage(player, "withdraw").reason, SHARE);
    assert.equal(take(player, player), true, "their own drop");
  }
  gim(alice, "form");
  for (const [player, other] of [[alice, bob], [bob, alice]]) assert.deepEqual(all(player, other), [true, true, true, true, true]);

  // Both on the mainland already, in a group still forming.
  const carl = account("carl");
  const dana = account("dana");
  for (const player of [carl, dana]) player.moveTo(new core.Location(3222, 3218, 0));
  wait();
  group(carl, "invite", "dana");
  group(dana, "accept");
  assert.ok(groupOf(dana));
  assert.deepEqual(all(carl, dana), [true, true, true, true, true]);
});

test("Tony's armour shows the group's size on the platebody, the Hardcore set for Hardcore; Maggie's bank is for new adventurers", () => {
  const { Armour, Node } = GroupIronman._test;
  const ids = core.ItemIdentifiers;
  const alice = account("alice");
  const bob = account("bob");
  const carl = account("carl");
  formed(alice, bob, carl);
  assert.equal(Armour.giveArmour(alice), "There you go. Wear it with pride.");
  assert.deepEqual([ids.GROUP_IRONMAN_HELM, ids.GROUP_IRONMAN_PLATEBODY_3, ids.GROUP_IRONMAN_PLATELEGS, ids.GROUP_IRONMAN_BRACERS]
    .map((id) => alice.getInventory().getAmount(id)), [1, 1, 1, 1], "platebody03 for a group of three");
  assert.equal(Armour.giveArmour(alice), "I think you've already got the whole set.");
  const hc = account("hc", "group-hardcore");
  Armour.giveArmour(hc);
  assert.equal(hc.getInventory().getAmount(ids.HARDCORE_GROUP_IRONMAN_PLATEBODY), 1, "platebody02 when not in a group");
  const unranked = account("unranked", "group-unranked");
  Armour.giveArmour(unranked);
  assert.deepEqual(["group_ironman_helm_unranked", "group_ironman_platebody02_unranked", "group_ironman_platelegs_unranked", "group_ironman_gloves_unranked"]
    .map((name) => unranked.getInventory().getAmount(core.CacheDefinitions.getObjId(name))), [1, 1, 1, 1], "the cache's (unranked) set");
  assert.equal(unranked.getInventory().getAmount(ids.GROUP_IRONMAN_HELM), 0, "not the ranked helm");

  let opened = 0;
  bob.getBank = () => ({ open: () => opened++ });
  Node.bank({ player: bob });
  assert.equal(opened, 1);
  bob.setAttribute(Variants.EXPERIENCED_ATTRIBUTE, true);
  Node.bank({ player: bob });
  assert.deepEqual([opened, said(bob)], [1, Node.BANK_REFUSED]);
});

test("a numbered platebody crumbles when equipped by a group of another size; Adam hands out the group's number", () => {
  const { Armour } = GroupIronman._test;
  const plate = (size) => core.CacheDefinitions.getObjId(`group_ironman_platebody0${size}`);
  const equip = (player, id) => {
    const event = { player, slot: core.Equipment.BODY_SLOT, item: new Item(id, 1), allow: null };
    for (const handler of hooks.get("onCanEquip")) handler(event);
    return event.allow;
  };
  const alone = account("alone");
  alone.getInventory().adds(plate(2), 1);
  assert.equal(equip(alone, plate(2)), null, "II fits a player alone");
  const alice = account("alice");
  const bob = account("bob");
  const carl = account("carl");
  formed(alice, bob, carl);
  alice.getInventory().adds(plate(2), 1);
  assert.equal(equip(alice, plate(2)), false);
  assert.equal(alice.getInventory().getAmount(plate(2)), 0, "gone");
  assert.equal(said(alice), Armour.MESSAGE.CRUMBLED);
  alice.getInventory().adds(plate(3), 1);
  assert.equal(equip(alice, plate(3)), null, "III fits a group of three");
  const hardcore = account("hardcore", "group-hardcore");
  hardcore.getInventory().adds(core.CacheDefinitions.getObjId("hardcore_group_ironman_platebody04"), 1);
  assert.equal(equip(hardcore, core.CacheDefinitions.getObjId("hardcore_group_ironman_platebody04")), false, "the Hardcore ones too");

  assert.deepEqual(emit("ironman:armour", { player: alice, items: null }).items, Armour.setOf("ranked", 3), "Adam's set, numbered III");
  assert.equal(emit("ironman:armour", { player: account("main", null), items: null }).items, null, "others keep Adam's own list");
});

test("the armour crates: a player's own crate hands out the set; the other changes the Group Iron mode before the mainland", () => {
  const { Armour } = GroupIronman._test;
  const crate = (player, name) => {
    for (const actions of hooks.get(`object:${name}`)) actions.Take({ player, objectId: core.CacheDefinitions.getLocId(name === "Armour crate" ? "gim_armour_crate_standard" : "gim_armour_crate_hardcore") });
  };
  const prompts = [];
  Common.api.sendMultiChatboxPrompt = (player, title, ...pairs) => { prompts.push({ player, title, pairs }); return true; };
  const answer = (option) => { const prompt = prompts.at(-1); prompt.pairs[prompt.pairs.indexOf(option) + 1](); };

  const alice = account("alice");
  crate(alice, "Armour crate");
  assert.equal(said(alice), Armour.LINE.GIVEN);
  crate(alice, "Hardcore armour crate");
  assert.equal(prompts.at(-1).title, "Become a Hardcore Group Ironman? Your old armour will crumble.", "she holds the ranked set");
  answer("No.");
  assert.equal(modeOf(alice), "group");
  const ranked = (name) => core.CacheDefinitions.getObjId(`group_ironman_${name}`);
  // One ranked piece worn: the old set goes from the inventory and the equipment alike.
  alice.getInventory().delete(ranked("helm"), 1);
  alice.getEquipment().getItems()[core.Equipment.HEAD_SLOT] = new Item(ranked("helm"), 1);
  crate(alice, "Hardcore armour crate");
  answer("Yes.");
  assert.equal(modeOf(alice), "group-hardcore");
  assert.equal(alice.getInventory().getAmount(core.CacheDefinitions.getObjId("hardcore_group_ironman_helm")), 1, "the Hardcore set");
  assert.deepEqual(["platebody02", "platelegs", "gloves"].map((name) => alice.getInventory().getAmount(ranked(name))), [0, 0, 0], "the ranked set carried is gone");
  assert.equal(alice.getEquipment().getItems()[core.Equipment.HEAD_SLOT]?.getId() ?? -1, -1, "and the ranked helm worn");
  assert.ok(alice.log.messages.includes(Armour.MESSAGE.OLD_ARMOUR));

  let tony = 0;
  const travelled = account("travelled");
  travelled.setAttribute(Variants.EXPERIENCED_ATTRIBUTE, true);
  travelled.getDialogueManager = () => ({ startDialogues: () => tony++ });
  const before = prompts.length;
  crate(travelled, "Hardcore armour crate");
  assert.deepEqual([tony, prompts.length, modeOf(travelled)], [1, before, "group"], "Tony: only before the mainland");

  const bob = account("bob");
  const carl = account("carl");
  formed(bob, carl);
  crate(bob, "Hardcore armour crate");
  assert.deepEqual([said(bob), modeOf(bob)], ["Leave your group first.", "group"]);

  const unranked = account("unranked", "group-unranked");
  crate(unranked, "Hardcore armour crate");
  assert.equal(said(unranked), Armour.MESSAGE.UNRANKED);
  crate(unranked, "Armour crate");
  assert.equal(unranked.getInventory().getAmount(core.CacheDefinitions.getObjId("group_ironman_helm_unranked")), 1, "the Armour crate serves Unranked");
  crate(account("main", null), "Armour crate");
});

test("Tony's group management: a player in no group creates one; a leader steps down and removes members; a member hears the transcript", () => {
  const { Node, Settings } = GroupIronman._test;
  const tony = { getName: () => "Group Ironman tutor" };
  const pick = (player, option) => emit("npc-dialogue:choice", { player, definition: tony, option, end: false });
  const prompts = [];
  Common.api.sendMultiChatboxPrompt = (player, title, ...pairs) => { prompts.push({ player, title, pairs }); return true; };
  const labels = () => prompts.at(-1).pairs.filter((each) => typeof each === "string");
  const answer = (option) => { const prompt = prompts.at(-1); prompt.pairs[prompt.pairs.indexOf(option) + 1](); };

  const dave = account("dave");
  assert.equal(pick(dave, Node.MESSAGE.MANAGE).end, true);
  assert.deepEqual(labels(), [Node.MESSAGE.CREATE, Node.MESSAGE.FINE]);
  answer(Node.MESSAGE.CREATE);
  assert.equal(groupOf(dave)?.leader, encoded("dave"), "Tony makes them a group's leader");

  const alice = account("alice");
  const bob = account("bob");
  formed(alice, bob);
  assert.equal(pick(bob, Node.MESSAGE.MANAGE).end, false, "a member hears the transcript");
  pick(alice, Node.MESSAGE.MANAGE);
  assert.deepEqual(labels(), [Node.MESSAGE.STATUS, Node.MESSAGE.RENAME, Node.MESSAGE.STEP_DOWN, Node.MESSAGE.REMOVE, Node.MESSAGE.FINE]);
  answer(Node.MESSAGE.STEP_DOWN);
  assert.equal(prompts.at(-1).title, Settings.MESSAGE.WHO_LEADS);
  answer("bob");
  assert.ok(groupOf(alice).stepDown, "the hand-over runs");
  pick(alice, Node.MESSAGE.MANAGE);
  assert.ok(labels().includes(Node.MESSAGE.CANCEL_STEP_DOWN));
  answer(Node.MESSAGE.REMOVE);
  assert.equal(prompts.at(-1).title, Settings.MESSAGE.WHICH_MEMBER);
  answer("bob");
  answer("Yes, remove them.");
  assert.ok(groupOf(alice).leaving.has(encoded("bob")), "bob is being removed");
});

test("a leader renames the group through Tony; names are at most 12 letters, numbers or spaces, and unique among groups and clans", () => {
  const { Node } = GroupIronman._test;
  const { Names } = Grouping._test;
  const alice = account("alice");
  const bob = account("bob");
  formed(alice, bob);
  const tony = { getName: () => "Group Ironman tutor" };
  const pick = (player, option) => emit("npc-dialogue:choice", { player, definition: tony, option, end: false });
  assert.equal(pick(bob, "Rename group.").end, false, "a member hears Tony's own answer");
  const choice = pick(alice, "Rename group.");
  assert.equal(choice.end, true);
  alice.getEnteredSyntaxAction().execute("Iron Pals");
  assert.equal(groupOf(alice).name, "Iron Pals");
  assert.equal(said(bob), "Your group is now called Iron Pals.");
  assert.equal(group(alice, "name", "Far too long a name"), Names.MESSAGE.TOO_LONG);
  assert.equal(group(alice, "name", "No!"), Names.MESSAGE.BAD_CHARACTERS);
  const carl = account("carl");
  group(carl, "create");
  assert.equal(group(carl, "name", "iron pals"), Names.MESSAGE.TAKEN);
  handlers.set("clans:name-taken", [(query) => { query.taken = query.name.toLowerCase() === "clanners"; }]);
  assert.equal(group(carl, "name", "Clanners"), Names.MESSAGE.TAKEN);

  pick(bob, "Yes, leave my group.");
  assert.ok(groupOf(alice).leaving.has(encoded("bob")), "Tony starts the leave");
});

// --- The Group Ironman tab ---------------------------------------------------------------------------

/** Records what the server sends the player: packet-sender calls and raw packets. */
function recording(player) {
  const calls = [];
  const packets = [];
  const base = player.getPacketSender();
  const sender = new Proxy({}, {
    get: (target, key) => (...args) => {
      calls.push([String(key), ...args]);
      base[key](...args);
      return sender;
    },
  });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: (packet) => packets.push(packet) });
  return { calls, packets, scripts: (id) => calls.filter(([name, script]) => name === "sendClientScript" && script === id) };
}

function tabOf(player) {
  const request = emit("side-channels:gim-tab", { player, tab: null, group: null, onMount: null });
  request.onMount?.();
  return request;
}

function clickTab(player, component, slot) {
  const { Tab } = GroupIronman._test;
  const event = { player, buttonId: core.CacheDefinitions.getComponentId(component), action: 1, slot, handled: false };
  Tab.click(event);
  return event;
}

test("the Group Ironman tab: Create Group on The Node, the creation panel while forming, the group as clan type 1 once formed", () => {
  const { Tab, Node } = GroupIronman._test;
  const ids = (name) => core.CacheDefinitions.getInterfaceId(name);
  const alice = account("alice");
  const bob = account("bob");
  const main = account("main", null);
  const sent = recording(alice);
  assert.equal(tabOf(main).tab, null, "not a Group Ironman: no tab");

  let tab = tabOf(alice);
  assert.deepEqual([tab.tab, tab.group], [4, ids("gim_limited_sidepanel")]);
  assert.deepEqual(sent.scripts(5261).at(-1).slice(3), [0, core.CacheDefinitions.getComponentId("gim_limited_sidepanel:text"), Tab.MESSAGE.NO_GROUP]);
  clickTab(alice, "gim_limited_sidepanel:button");
  assert.equal(groupOf(alice), undefined, "Create Group only on The Node");

  alice.moveTo(new core.Location(Node.NODE_ARRIVAL.x, Node.NODE_ARRIVAL.y, 0));
  tabOf(alice);
  assert.equal(sent.scripts(5261).at(-1)[3], 1, "the button shows on The Node");
  clickTab(alice, "gim_limited_sidepanel:button");
  assert.ok(groupOf(alice), "Create Group makes a group");
  wait();
  group(alice, "invite", "bob");
  group(bob, "accept");

  tab = tabOf(alice);
  assert.equal(tab.group, ids("gim_creation_sidepanel"));
  assert.deepEqual(sent.scripts(4448).at(-1).slice(3), ["alice", "bob", "", "", "", "alice"]);
  assert.ok(sent.calls.some(([name, uid]) => name === "sendInterfaceFlagsRange" && uid === core.CacheDefinitions.getComponentId("gim_creation_sidepanel:contents")),
    "the leader's Kick on the member list");
  const inviteFlags = sent.calls.filter(([name, uid]) => name === "sendInterfaceFlagsRange" && uid === core.CacheDefinitions.getComponentId("gim_creation_sidepanel:invite"));
  assert.equal(inviteFlags.at(-1)?.at(-1), 1 << 14, "Invite: use on a player only, so a left-click starts choosing one (no op1)");

  clickTab(bob, "gim_creation_sidepanel:confirm");
  assert.equal(recordOf(alice).formed, 0, "only the leader confirms");
  clickTab(alice, "gim_creation_sidepanel:confirm");
  assert.ok(recordOf(alice).formed > 0);

  const before = sent.packets.length;
  tab = tabOf(alice);
  assert.equal(tab.group, ids("gim_sidepanel"));
  assert.ok(sent.packets.length >= before + 2, "clan settings and channel, type 1");
  const settings = Tab.settingsSnapshot(groupOf(alice) && emit("grouping:get", { player: alice }).group, recordOf(alice));
  assert.deepEqual(settings.members.map(({ name, rank, extraInfo }) => [name, rank, extraInfo]),
    [["alice", 126, 1 << 28], ["bob", 0, 1 << 28]], "the leader owns it; originals have the prestige star");
  assert.deepEqual(Tab.channelSnapshot(emit("grouping:get", { player: alice }).group).users.map(({ name, world }) => [name, world]),
    [["alice", 301], ["bob", 301]], "both on the client's own world (script 5257)");
  assert.equal(settings.ownerSlot, 0);
  assert.deepEqual(settings.settings.map(({ id, value }) => [id, value]), [[37, 2], [39, 1], [40, 0], [41, 0]]);

  const hc = account("hc", "group-hardcore");
  assert.equal(tabOf(hc).tab, 5);
  assert.equal(tabOf(account("loner", "group-unranked")).tab, 6);
});

test("the creation panel's name button: only the leader's is live, with the name or the init's own label; Cancel closes the name box", () => {
  const { Tab } = GroupIronman._test;
  const alice = account("alice");
  const bob = account("bob");
  group(alice, "create");
  wait();
  group(alice, "invite", "bob");
  group(bob, "accept");
  const lead = recording(alice);
  const member = recording(bob);
  const nameButton = (sent) => sent.scripts(4447).at(-1)?.slice(3);
  const button = core.CacheDefinitions.getComponentId("gim_creation_sidepanel:name");
  tabOf(alice);
  tabOf(bob);
  // clan_create_update_button_text keeps its text in %clan_create_name, which the init draws for a
  // leader and which outlives the group: an unnamed group sends the init's own label over it.
  assert.deepEqual(nameButton(lead), [button, 4053, Tab.NAME_BUTTON_LABEL]);
  assert.equal(Tab.NAME_BUTTON_LABEL, "<col=ff981f>Group name</col>");
  emit("grouping:rename", { player: alice, name: "Test" });
  tabOf(alice);
  tabOf(bob);
  assert.deepEqual(nameButton(lead), [button, 4053, "Test"]);
  assert.equal(member.scripts(4447).length, 0, "a member's button stays the init's greyed one");

  clickTab(bob, "gim_creation_sidepanel:name");
  assert.equal(member.calls.some(([name]) => name === "sendEnterInputPrompt"), false, "nothing for a member");
  assert.equal(bob.getEnteredSyntaxAction() ?? null, null);
  clickTab(alice, "gim_creation_sidepanel:name");
  assert.ok(lead.calls.some(([name, title]) => name === "sendEnterInputPrompt" && title === Tab.MESSAGE.NAME_PROMPT));
  assert.ok(alice.getEnteredSyntaxAction());
  clickTab(alice, "gim_creation_sidepanel:cancel");
  assert.equal(groupOf(alice), undefined, "Cancel ended the group");
  assert.ok(lead.calls.some(([name]) => name === "abortInputPrompt"), "and closed the name box");
});

test("a Group Ironman in a group can't be invited, even alone in one still forming", () => {
  const alice = account("alice");
  const bob = account("bob");
  group(alice, "create");
  group(bob, "create");
  wait();
  assert.equal(group(alice, "invite", "bob"), message("alreadyInGroup", { name: "bob" }));
  assert.equal(groupOf(alice).invites.has(encoded("bob")), false, "no invitation");
  clickTab(bob, "gim_creation_sidepanel:cancel");
  assert.equal(groupOf(bob), undefined);
  wait();
  assert.equal(group(alice, "invite", "bob"), "You invite bob to join your group.");
});

test("the creation panel's Kick and Cancel act at once while the group forms; once formed, leaving takes seven days", () => {
  const alice = account("alice");
  const bob = account("bob");
  const carl = account("carl");
  group(alice, "create");
  for (const member of [bob, carl]) {
    wait();
    group(alice, "invite", member.getUsername());
    group(member, "accept");
  }
  clickTab(alice, "gim_creation_sidepanel:contents", 2);
  assert.equal(groupOf(carl), undefined, "carl removed at once");
  clickTab(bob, "gim_creation_sidepanel:cancel");
  assert.equal(groupOf(bob), undefined, "bob left at once");
  const gimLeaving = core.CacheDefinitions.getInterfaceId("gim_leaving");
  assert.equal(bob.log.interfaces.includes(gimLeaving), false, "no choice for leaving a group that never formed");
  const id = groupOf(alice).id;
  clickTab(alice, "gim_creation_sidepanel:cancel");
  assert.equal(groupOf(alice), undefined, "the leader's Cancel ends the group");
  assert.equal(Store.get(id), null);

  const dana = account("dana");
  formed(dana, bob);
  group(bob, "leave");
  assert.ok(groupOf(dana).leaving.has(encoded("bob")), "a formed group keeps its leaver for seven days");
  assert.equal(group(dana, "disband"), Grouping._test.Leadership.MESSAGE.NO_DISBAND);
});

test("the tab follows changes: Grouping's for the players they touch, the group's record for its members", () => {
  const refreshed = [];
  handlers.set("side-channels:refresh", [({ player }) => refreshed.push(player.getUsername())]);
  const alice = account("alice");
  const bob = account("bob");
  group(alice, "create");
  assert.ok(refreshed.includes("alice"));
  wait();
  group(alice, "invite", "bob");
  refreshed.length = 0;
  group(bob, "accept");
  assert.deepEqual([...new Set(refreshed)].sort(), ["alice", "bob"]);
  refreshed.length = 0;
  gim(alice, "form");
  assert.deepEqual([...new Set(refreshed)].sort(), ["alice", "bob"], "forming redraws both");
});

// --- Storage unlocks, group settings, group chat, house teleports, inviting ---------------------

const RUNE_PLATEBODY = 1127;
const WEEK = 7 * DAY_MS;

/** Ages the group's record as if it had been formed `weeks` ago. */
function formedAgo(player, weeks) {
  const record = recordOf(player);
  record.formed = Date.now() - weeks * WEEK;
  Store.update(record);
}

test("storage unlocks: the cache's 49 tasks add 120 spaces; one counts once a member opens the storage after doing it, from the group's fifth week", () => {
  const { Unlocks } = GroupIronman._test;
  const tasks = Unlocks.taskList();
  assert.equal(tasks.length, 49);
  assert.equal(tasks.reduce((sum, task) => sum + task.slots, 0), 120, "80 + 120 = the Wiki's 200");
  assert.ok(tasks.every((task) => task.condition), "every cache task has its condition");
  assert.match(tasks[0].text, /Rune Platebody/);

  const alice = account("alice");
  const bob = account("bob");
  formed(alice, bob);
  const capacity = (player) => emit("group-storage:capacity", { player, groupId: groupOf(alice).id, capacity: 80 }).capacity;
  alice.getEquipment().setItem(core.Equipment.BODY_SLOT, new Item(RUNE_PLATEBODY, 1));
  assert.equal(capacity(alice), 80, "not before five weeks");
  assert.deepEqual(recordOf(alice).unlocks, []);

  formedAgo(alice, 5);
  assert.equal(capacity(alice), 83);
  assert.ok(bob.log.messages.includes(message("storageUnlocked", { slots: 3, total: 83 })));
  alice.getEquipment().setItem(core.Equipment.BODY_SLOT, new Item(-1, 0));
  assert.equal(capacity(bob), 83, "an unlock is the group's for good");

  bob.getSkillManager().setMaxLevels(core.Skill.MINING, 99, false);
  assert.equal(capacity(bob), 83 + 3 + 2, "99 Mining: the gathering-skill task and the Mining one");
  assert.deepEqual(Unlocks.bitWords(recordOf(alice)), [(1 << 0) | (1 << 2) | (1 << 22), 0]);

  const snapshot = emit("grouping:get", { player: alice });
  Storage.Access.open({ player: alice, group: snapshot.group, member: snapshot.member, handled: false });
  assert.equal(Storage.Session.current(alice).storage.length, 88, "the storage draws the group's spaces");
});

test("group settings: Group Storage shows the unlocks in its popup; Leave Group and Cancel Leave", () => {
  const { Settings } = GroupIronman._test;
  const alice = account("alice");
  const bob = account("bob");
  formed(alice, bob);
  const click = (player, name) => Settings.click({ player, buttonId: core.CacheDefinitions.getComponentId(`gim_settings:${name}`), action: 1, handled: false });
  const mounts = [];
  const sender = bob.getPacketSender();
  const recording = new Proxy(sender, {
    get: (target, key) => (key === "sendSubInterface" ? (uid, id) => { mounts.push([uid, id]); return recording; } : target[key]),
  });
  bob.getPacketSender = () => recording;
  click(bob, "storage_unlocks");
  assert.deepEqual(mounts.at(-1), [core.CacheDefinitions.getComponentId("gim_settings:popup"), core.CacheDefinitions.getInterfaceId("gim_shared_bank_unlocks")]);
  click(bob, "quit");
  assert.ok(groupOf(alice).leaving.has(encoded("bob")), "Leave Group starts the leave");
  click(bob, "quit");
  assert.equal(groupOf(alice).leaving.has(encoded("bob")), false, "Cancel Leave takes it back");
  click(bob, "hiscores");
  assert.equal(said(bob), Settings.MESSAGE.NOT_AVAILABLE);
});

test("group chat: a line on clan type 1 reaches the group's members online, as clan chat on a channel named with a bar", () => {
  const { Chat } = GroupIronman._test;
  const alice = account("alice");
  const bob = account("bob");
  const stranger = account("stranger");
  formed(alice, bob);
  emit("grouping:rename", { player: alice, name: "Iron Pals" });
  const heard = new Map();
  for (const player of [alice, bob, stranger]) {
    const name = player.getUsername();
    player.getSession = () => ({ sendClientPacket: (packet) => heard.set(name, [...(heard.get(name) ?? []), packet]) });
    player.getHostAddress = () => "127.0.0.1";
  }
  const say = (clanType, text) => {
    const event = { player: alice, packet: { type: "clan_chat", clanType, text }, handled: false };
    for (const handler of hooks.get("onSocialPacket")) handler(event);
    return event;
  };
  assert.equal(say(1, "hello group").handled, true);
  assert.equal(heard.get("bob")?.length, 1);
  assert.equal(heard.get("alice")?.length, 1);
  assert.equal(heard.get("stranger"), undefined);
  const line = heard.get("bob")[0].toString("latin1");
  assert.deepEqual(heard.get("bob")[0], core.encodeChatMessage("clan", "|hello group", "alice", "Iron Pals", alice.getIndex(), 41),
    "the text starts with the bar script 5501 looks for; the channel is the group's name");
  assert.ok(!line.includes("|Iron Pals"));
  say(1, "a <3 b> <img=1>");
  assert.deepEqual(heard.get("bob")[1], core.encodeChatMessage("clan", "|a <lt>3 b<gt> <lt>img=1<gt>", "alice", "Iron Pals", alice.getIndex(), 41),
    "brackets are escaped, not stripped");
  say(1, "@red@ @ 5");
  assert.deepEqual(heard.get("bob")[2], core.encodeChatMessage("clan", "|<at>red<at> <at> 5", "alice", "Iron Pals", alice.getIndex(), 41),
    "an @ is shown as typed");
  alice.getDisplayName = () => "New Name";
  alice.getChatIcons = () => [41];
  say(1, "hi");
  assert.deepEqual(heard.get("bob")[3], core.encodeChatMessage("clan", "|hi", "<img=41>New Name", "Iron Pals", alice.getIndex(), 41),
    "the display name, with the chat icons in front");
  assert.equal(Chat.channelName({ name: "" }), "Group");
  assert.equal(say(0, "clan").handled, false, "clan type 0 is the clan's own");
});

test("Teleport to House's Group options: Choose lists the group's members online, Previous goes back to the last one", () => {
  const { Houses } = GroupIronman._test;
  const alice = account("alice");
  const bob = account("bob");
  const picked = [];
  const ask = (player, previous) => emit("teleports:group-house", { player, previous, pick: (owner) => picked.push(owner.getUsername()), handled: false });
  assert.equal(ask(alice, false).handled, false, "no group: SpellTeleports says live's line");
  formed(alice, bob);
  assert.equal(ask(alice, true).handled, true);
  assert.equal(said(alice), Houses.MESSAGE.NO_PREVIOUS);
  ask(alice, false);
  hooks.get("sendMultiChatboxPrompt").at(-1)();
  assert.deepEqual(picked, ["bob"]);
  ask(alice, true);
  assert.deepEqual(picked, ["bob", "bob"], "Previous: the same house");
  online.splice(online.indexOf(bob), 1);
  for (const handler of hooks.get("onPlayerLogout") ?? []) handler({ player: bob });
  ask(alice, true);
  assert.equal(said(alice), Houses.MESSAGE.PREVIOUS_OFFLINE);
});

test("inviting on The Node without commands: Apply invites, the invitee gets live's chat line, and Apply back on the inviter accepts", () => {
  const { Recruiting, Node } = GroupIronman._test;
  const alice = account("alice");
  const bob = account("bob");
  const carl = account("carl");
  const lines = [];
  for (const player of [alice, bob, carl]) {
    player.moveTo(new core.Location(Node.NODE_ARRIVAL.x, Node.NODE_ARRIVAL.y, 0));
    player.getSession = () => ({ sendClientPacket: (packet) => lines.push([player.getUsername(), packet]) });
  }
  const apply = (player, target) => emit("player:option-route", { player, target, option: Recruiting.APPLY_OPTION_SLOT, handled: false });
  assert.equal(Recruiting.APPLY_OPTION_SLOT, 1, "the slot an invitation line's option uses (chat_op_core: opplayer(1, name))");

  emit("grouping:create", { player: alice });
  wait();
  apply(alice, bob);
  assert.ok(groupOf(alice).invites.has(encoded("bob")), "Apply invites");
  const line = lines.filter(([to]) => to === "bob").at(-1)?.[1];
  assert.ok(line, "the invitee gets the invitation as a chat line");
  assert.deepEqual(line, core.encodeChatMessage("game", Recruiting.lineText(Recruiting.MESSAGE.FORM_GROUP("alice")), "alice", "", -1, Recruiting.INVITE_CHAT_TYPE.FORMING));
  // rebuildchatbox draws a 111/112 line's text after its first "|" (script632): the whole sentence.
  const drawn = (text) => (text.includes("|") ? text.slice(text.indexOf("|") + 1) : "");
  assert.equal(drawn(Recruiting.lineText(Recruiting.MESSAGE.FORM_GROUP("alice"))), "alice wants to form a group with you.");
  assert.equal(bob.log.messages.some((text) => text.includes("::group")), false, "no command in the invitation");

  wait();
  apply(bob, alice);
  assert.ok(groupOf(alice).members.has(encoded("bob")), "Apply back on the inviter (the chat line's option) accepts");

  wait();
  apply(bob, carl);
  assert.equal(said(bob), Recruiting.MESSAGE.NOT_LEADER, "a member who isn't the leader can't invite");

  const form = { player: alice, buttonId: core.CacheDefinitions.getComponentId("gim_creation_sidepanel:confirm"), action: 1, handled: false };
  GroupIronman._test.Tab.click(form);
  assert.ok(recordOf(alice).formed > 0, "Confirm in the creation panel forms the group");
  wait();
  apply(alice, carl);
  assert.equal(said(alice), Recruiting.MESSAGE.NOT_INVITING);
  Recruiting.toggle(alice);
  assert.equal(Recruiting.statusOf(alice, { role: "leader" }), Recruiting.STATUS.INVITING);
  wait();
  apply(alice, carl);
  assert.equal(said(alice), message("warnPrestige"), "a formed group's invitation still warns first");
  wait();
  apply(alice, carl);
  const groupWith = lines.filter(([to]) => to === "carl").at(-1)?.[1];
  assert.deepEqual(groupWith, core.encodeChatMessage("game", Recruiting.lineText(Recruiting.MESSAGE.GROUP_WITH("alice")), "alice", "", -1, Recruiting.INVITE_CHAT_TYPE.FORMED));

  const dana = account("dana");
  const erin = account("erin");
  erin.getSession = () => ({ sendClientPacket: (packet) => lines.push(["erin", packet]) });
  emit("grouping:create", { player: dana });
  wait();
  const target = { player: dana, target: erin, spellWidget: core.CacheDefinitions.getComponentId("gim_creation_sidepanel:invite"), handled: false };
  emit("magic:spell-on-player", target);
  assert.equal(target.handled, true);
  assert.ok(groupOf(dana).invites.has(encoded("erin")), "the creation panel's Invite used on a player");
  assert.deepEqual(lines.filter(([to]) => to === "erin").at(-1)?.[1],
    core.encodeChatMessage("game", Recruiting.lineText(Recruiting.MESSAGE.FORM_GROUP("dana")), "dana", "", -1, Recruiting.INVITE_CHAT_TYPE.FORMING),
    "the invited player gets the Form group line");
});

test("the group settings' rows: Step down picks the next leader and Cancel keeps the lead; Members removes and keeps a member", () => {
  const { Settings } = GroupIronman._test;
  const alice = account("alice");
  const bob = account("bob");
  formed(alice, bob);
  const prompts = [];
  Common.api.sendMultiChatboxPrompt = (player, title, ...pairs) => { prompts.push({ title, pairs }); return true; };
  const scripts = [];
  const sender = alice.getPacketSender();
  const recording = new Proxy(sender, {
    get: (target, key) => (key === "sendClientScript" ? (...args) => { scripts.push(args); return recording; } : target[key]),
  });
  alice.getPacketSender = () => recording;
  const click = (name) => Settings.click({ player: alice, buttonId: core.CacheDefinitions.getComponentId(`gim_settings:${name}`), action: 1, handled: false });
  const pick = (title, option) => {
    const prompt = prompts.filter((each) => each.title === title).at(-1);
    prompt.pairs[prompt.pairs.indexOf(option) + 1]();
  };

  Settings.open(alice);
  assert.deepEqual(scripts.map(([id]) => id), [5508, 5509, 5509, 5509], "the static box, then name, leader and members rows");
  assert.deepEqual(scripts.at(-1).slice(2), [1, 0, "Members:|alice, bob|Manage"], "the leader's button; the last row draws Close");

  click("abdication");
  pick(Settings.MESSAGE.WHO_LEADS, "bob");
  assert.equal(groupOf(alice).stepDown?.successor, encoded("bob"), "bob leads in 7 days");
  click("abdication");
  assert.equal(groupOf(alice).stepDown, null, "Cancel keeps the lead");

  click("members");
  pick(Settings.MESSAGE.WHICH_MEMBER, "bob");
  pick(Settings.MESSAGE.REMOVE("bob"), "Yes, remove them.");
  assert.equal(groupOf(alice).leaving.get(encoded("bob"))?.kicked, true, "bob is being removed");
  click("members");
  pick(Settings.MESSAGE.WHICH_MEMBER, "bob");
  pick(Settings.MESSAGE.KEEP("bob"), "Yes, keep them.");
  assert.equal(groupOf(alice).leaving.has(encoded("bob")), false, "kept");

  const bobClick = { player: bob, buttonId: core.CacheDefinitions.getComponentId("gim_settings:abdication"), action: 1, handled: false };
  Settings.click(bobClick);
  assert.equal(said(bob), Settings.MESSAGE.NOT_LEADER);
});

test("the rowboat at Tutorial Island's south end takes Group Ironmen to The Node", () => {
  const { Node } = GroupIronman._test;
  const alice = account("alice");
  const main = account("main", null);
  const row = (player) => {
    let handled = false;
    for (const actions of hooks.get("object:Rowboat")) handled = actions.Travel({ player, objectId: core.CacheDefinitions.getLocId("gim_boat") }) || handled;
    return handled;
  };
  assert.equal(row(alice), true);
  assert.deepEqual([alice.getLocation().getX(), alice.getLocation().getY()], [Node.NODE_ARRIVAL.x, Node.NODE_ARRIVAL.y]);
  row(main);
  assert.equal(said(main), Node.MESSAGE.BOAT_REFUSED);

  // Still on the tutorial: the crossing ends it ("tutorial-island:leave"), which lands them itself.
  const islander = account("islander");
  const asked = [];
  handlers.set("tutorial-island:leave", [(request) => { asked.push(request.player); request.handled = true; }]);
  assert.equal(row(islander), true);
  assert.deepEqual(asked, [islander]);
  assert.notDeepEqual([islander.getLocation().getX(), islander.getLocation().getY()], [Node.NODE_ARRIVAL.x, Node.NODE_ARRIVAL.y],
    "the tutorial's ending moves them, not the boat");
});

test("the Ring of Life works for a Hardcore Group Ironman in the minigames of the 2 March 2022 update", () => {
  const inArea = (player, pluginName) => Object.assign(player, { getArea: () => (pluginName ? { pluginName } : null) });
  const escape = (player) => emit("ring-of-life:can-escape", { player, allowed: false }).allowed;
  for (const plugin of ["TzhaarFightCaves", "Inferno", "KnightWaves", "MageTrainingArena", "Nightmare Zone", "PestControl"]) {
    assert.equal(escape(inArea(account(`hc-${plugin}`, "group-hardcore"), plugin)), true, plugin);
  }
  assert.equal(escape(inArea(account("ranked", "group"), "Inferno")), false, "Hardcore Group Ironmen only");
  assert.equal(escape(inArea(account("hcim", "hardcore"), "Inferno")), false, "not a solo Hardcore Ironman");
  assert.equal(escape(inArea(account("elsewhere", "group-hardcore"), "Wintertodt")), false, "only those minigames");
});

test("raids with outsiders: a Hardcore group's member is refused; a group with prestige is warned, then loses it", () => {
  const alice = account("alice", "group-hardcore");
  const bob = account("bob", "group-hardcore");
  formed(alice, bob);
  const stranger = account("stranger", null);
  const check = (players) => emit("group-pvm:can-start", { players, activity: "the Chambers of Xeric", allowed: true, reason: null });
  assert.equal(check([alice, bob]).allowed, true, "group mates only");
  const refused = check([alice, stranger]);
  assert.equal(refused.allowed, false);
  assert.equal(refused.reason, message("hardcoreOutsiders", { name: "alice", activity: "the Chambers of Xeric" }));
  alice.setDisplayName("New Name");
  assert.equal(check([alice, stranger]).reason, message("hardcoreOutsiders", { name: "New Name", activity: "the Chambers of Xeric" }));

  const carl = account("carl");
  const dana = account("dana");
  formed(carl, dana);
  // Warned before anything happens: the first start is refused, the group told, and a second goes ahead.
  const tob = (players) => emit("group-pvm:can-start", { players, activity: "the Theatre of Blood", allowed: true, reason: null });
  const first = tob([carl, stranger]);
  assert.deepEqual([first.allowed, first.reason], [false, message("prestigeOutsidersConfirm", { activity: "the Theatre of Blood" })]);
  assert.equal(said(dana), message("prestigeOutsidersWarning", { activity: "the Theatre of Blood" }), "the whole group is warned");
  assert.equal(recordOf(carl).prestige, true, "nothing lost yet");
  assert.equal(tob([carl, stranger]).allowed, true, "starting again goes ahead");
  assert.equal(tob([carl, stranger]).allowed, false, "a warning counts once");
  // Content with its own question afterwards (CoX's "Begin the raid.") is only warned when it asks,
  // and the check at the answer, without `confirms`, goes ahead on that warning.
  const coxCheck = (players, confirms) => emit("group-pvm:can-start", { players, activity: "the Chambers of Xeric", allowed: true, reason: null, confirms });
  assert.equal(coxCheck([carl, stranger], true).allowed, true);
  assert.equal(said(carl), message("prestigeOutsidersWarning", { activity: "the Chambers of Xeric" }));
  assert.equal(coxCheck([carl, stranger], false).allowed, true, "Begin, after the warning");
  // An outsider who came in while the question was up wasn't warned of: Begin refuses, and warns.
  assert.equal(coxCheck([carl, dana], true).allowed, true, "the question: group mates only");
  const begin = coxCheck([carl, dana, stranger], false);
  assert.deepEqual([begin.allowed, begin.reason], [false, message("prestigeOutsidersConfirm", { activity: "the Chambers of Xeric" })]);
  assert.equal(said(dana), message("prestigeOutsidersWarning", { activity: "the Chambers of Xeric" }));
  assert.equal(coxCheck([carl, dana, stranger], true).allowed, true);
  assert.equal(coxCheck([carl, dana, stranger], false).allowed, true, "asked again, Begin goes ahead");
  emit("group-pvm:started", { players: [carl, dana], activity: "the Chambers of Xeric" });
  assert.equal(recordOf(carl).prestige, true, "with group mates only, it stays");
  emit("group-pvm:started", { players: [carl, stranger], activity: "the Chambers of Xeric" });
  assert.equal(recordOf(carl).prestige, false);
  assert.ok(dana.log.messages.includes(message("prestigeLost")));
});

test("every group with prestige is warned by the same start, so one more goes ahead for all of them", () => {
  const alice = account("alice");
  const bob = account("bob");
  formed(alice, bob);
  const carl = account("carl");
  const dana = account("dana");
  formed(carl, dana);
  const start = () => emit("group-pvm:can-start", { players: [alice, carl], activity: "the Theatre of Blood", allowed: true, reason: null });
  assert.equal(start().allowed, false);
  for (const member of [bob, dana]) assert.equal(said(member), message("prestigeOutsidersWarning", { activity: "the Theatre of Blood" }));
  assert.equal(start().allowed, true, "the second start, not a third or fourth");
  emit("group-pvm:started", { players: [alice, carl], activity: "the Theatre of Blood" });
  assert.deepEqual([recordOf(alice).prestige, recordOf(carl).prestige], [false, false]);
});

// --- Boss doors, bans, combat achievements' team size, a ranked leaver's losses ------------------

test("a boss's door judges only the player walking in: a Hardcore member is kept out with outsiders inside, an outsider isn't kept out by them", () => {
  const alice = account("alice", "group-hardcore");
  const bob = account("bob", "group-hardcore");
  formed(alice, bob);
  const stranger = account("stranger", null);
  const door = (entrant, inside) => emit("group-pvm:can-start", { players: [entrant, ...inside], entrant, activity: "Nex", allowed: true, reason: null });
  assert.equal(door(alice, [bob]).allowed, true, "group mates only");
  const refused = door(alice, [stranger]);
  assert.equal(refused.allowed, false);
  assert.equal(refused.reason, message("hardcoreOutsidersYou", { name: "alice", activity: "Nex" }));
  assert.equal(door(stranger, [alice]).allowed, true, "a Hardcore member inside can't lock out the public");
});

test("a member banned for good costs a formed group its Group Prestige", () => {
  const alice = account("alice");
  const bob = account("bob");
  formed(alice, bob);
  const query = emit("grouping:of-account", { name: "bob", groups: [] });
  assert.deepEqual(query.groups.map((group) => group.id), [groupOf(alice).id], "found by name, as for an offline account");
  emit("account:banned", { name: "carl" });
  assert.equal(recordOf(alice).prestige, true, "someone else's ban");
  emit("account:banned", { name: "bob" });
  assert.equal(recordOf(alice).prestige, false);
  assert.ok(alice.log.messages.includes(message("prestigeLost")));
});

test("combat achievements: a Group Ironman's team is their group, 1 without one; others have no cap", () => {
  const alice = account("alice");
  const bob = account("bob");
  const main = account("main", null);
  const size = (player) => emit("combat-achievements:team-size", { player, size: null }).size;
  assert.equal(size(alice), 1);
  formed(alice, bob);
  assert.equal(size(alice), 2);
  assert.equal(size(main), null);
});

test("a ranked leaver loses tradeables, reward caskets and untradeable forms of tradeables; other untradeables stay", () => {
  const { Wipe } = GroupIronman._test;
  const named = new Map();
  const count = core.CacheDefinitions.getCounts().items;
  for (let id = 0; id < count && named.size < 6; id++) {
    const name = String(core.ItemDefinition.forId(id)?.getName?.() ?? "");
    if (["Reward casket (easy)", "Slayer helmet (i)", "Dharok's helm 100", "Scroll box (easy)", "Fire cape", "Abyssal whip"].includes(name) && !named.has(name)
      && !core.ItemDefinition.forId(id).isNoted?.()) named.set(name, id);
  }
  const lost = (name) => Wipe.lost(new Item(named.get(name), 1));
  assert.equal(named.size, 6, [...named.keys()].join(", "));
  assert.equal(lost("Abyssal whip"), true, "tradeable");
  assert.equal(lost("Reward casket (easy)"), true);
  assert.equal(lost("Slayer helmet (i)"), true, "imbued (the Wiki's test)");
  assert.equal(lost("Dharok's helm 100"), true, "degraded Barrows");
  assert.equal(lost("Scroll box (easy)"), false, "scroll boxes are kept");
  assert.equal(lost("Fire cape"), false);
});

test("a rename redraws the group's tab for its members online, with the new name", () => {
  const { Tab } = GroupIronman._test;
  const alice = account("alice");
  const bob = account("bob");
  const stranger = account("stranger");
  formed(alice, bob);
  const drawn = [];
  handlers.set("side-channels:refresh", [({ player }) => drawn.push([player.getUsername(),
    Tab.settingsSnapshot(Common.groupOf(player).group, recordOf(player)).members.map((member) => member.name)])]);
  DisplayNames.set("bob", "New Name", Date.now(), 0);
  bob.setDisplayName("New Name");
  emit("display-names:changed", { player: bob, previous: "bob", name: "New Name" });
  assert.deepEqual(drawn.map(([name]) => name).sort(), ["alice", "bob"]);
  for (const [, names] of drawn) assert.equal(names[1], "New Name");
  emit("display-names:changed", { player: stranger, previous: "stranger", name: "Else" });
  assert.equal(drawn.length, 2, "no group, nothing to redraw");
});
