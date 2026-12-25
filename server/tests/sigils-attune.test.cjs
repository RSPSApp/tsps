// Run after `yarn build`: node --test tests/sigils-attune.test.cjs
//
// Deadman sigils (docs/deadman-sigils.md): Attune/Unlock/Unattune in the inventory, three attune slots with the unlocks outside
// them, the pairs that can't be combined, combat and skull refusals, the duplicate cash-out and the death keep.
// Real engine: every plugin loaded, real Players, the item action hook and the real PlayerDeathTask.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
const DATA = require("../plugins/items/sigils/data/sigils.json");

let core;
let bank = true;
let next = 9800;
before(async () => {
  PluginManager.pluginConfigCache = { "DeadmanMode:enabled": true };
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  // Registered after the real LeagueMode answer, so it has the last word: `bank` says whether the player stands in one.
  PluginManager.createApi("SigilsBankTest").onCustomEvent("league:near-bank", (query) => { query.near = bank; });
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));

const sigil = (name) => DATA.sigils.find((entry) => entry.name === `Sigil of ${name}`);

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("sigil" + player.getIndex());
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3234, 3222, 0));
  const messages = [];
  t.mock.method(player.getPacketSender(), "sendMessage", (message) => { messages.push(message); return player.getPacketSender(); });
  t.after(() => player.setRegistered(false));
  return { player, messages };
}

/** Puts the sigil in the next free slot and returns its slot. */
function give(player, entry, attuned = false) {
  const slot = player.getInventory().getEmptySlot();
  player.getInventory().setItem(slot, new core.Item(attuned ? entry.attuned : entry.unattuned, 1));
  return slot;
}

/** Clicks the option the cache gives the item in that slot, through the real item action hook. */
function click(player, slot, option) {
  const item = player.getInventory().getItems()[slot];
  const index = core.CacheDefinitions.getItem(item.getId()).inventoryActions.indexOf(option);
  assert.ok(index >= 0, `${option} is an option of item ${item.getId()}`);
  return PluginManager.emitItemAction({ player, interfaceId: core.Inventory.INTERFACE_ID, item, itemId: item.getId(), slot, clickType: index + 1, option, handled: false });
}

const idAt = (player, slot) => player.getInventory().getItems()[slot].getId();
const answer = (player, option) => core.MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: option, action: option });

test("Attune turns the sigil into its attuned form in place and Unattune turns it back", (t) => {
  const { player } = actor(t);
  const resilience = sigil("Resilience");
  const slot = give(player, resilience);
  assert.equal(click(player, slot, "Attune"), true);
  assert.equal(idAt(player, slot), resilience.attuned);
  assert.equal(click(player, slot, "Unattune"), true);
  assert.equal(idAt(player, slot), resilience.unattuned);
});

test("an attuned sigil works from the bank too, and a fourth attune sigil is refused", (t) => {
  const { player, messages } = actor(t);
  player.getBank(0).add(new core.Item(sigil("Resilience").attuned, 1), false);
  click(player, give(player, sigil("Consistency")), "Attune");
  click(player, give(player, sigil("Barrows")), "Attune");
  const fourth = give(player, sigil("Fortification"));
  click(player, fourth, "Attune");
  assert.equal(idAt(player, fourth), sigil("Fortification").unattuned, "refused, unchanged");
  assert.match(messages.at(-1), /3 sigils attuned/);
});

test("an unattuned sigil's bank placeholder is not an attuned sigil", (t) => {
  const { player } = actor(t);
  player.getBank(0).add(new core.Item(sigil("Resilience").attuned, 0), false);
  for (const name of ["Consistency", "Barrows", "Fortification"]) click(player, give(player, sigil(name)), "Attune");
  assert.equal(player.getInventory().getItems().filter((i) => i && i.getId() === sigil("Fortification").attuned).length, 1);
});

test("unlock sigils don't use a slot and stay unlocked", (t) => {
  const { player } = actor(t);
  for (const name of ["Resilience", "Consistency", "Barrows"]) click(player, give(player, sigil(name)), "Attune");
  const deft = give(player, sigil("Deft Strikes"));
  assert.equal(click(player, deft, "Unlock"), true);
  assert.equal(idAt(player, deft), sigil("Deft Strikes").attuned);
  const meticulousness = give(player, sigil("Meticulousness"));
  click(player, meticulousness, "Unlock");
  assert.equal(idAt(player, meticulousness), sigil("Meticulousness").attuned);
  assert.deepEqual(core.CacheDefinitions.getItem(sigil("Deft Strikes").attuned).inventoryActions.filter(Boolean), ["Destroy"], "no Unattune on an unlock");
});

test("Unattune frees the slot", (t) => {
  const { player } = actor(t);
  const slots = ["Resilience", "Consistency", "Barrows"].map((name) => give(player, sigil(name)));
  for (const slot of slots) click(player, slot, "Attune");
  const extra = give(player, sigil("Fortification"));
  click(player, extra, "Attune");
  click(player, slots[0], "Unattune");
  click(player, extra, "Attune");
  assert.equal(idAt(player, extra), sigil("Fortification").attuned);
});

for (const [first, second] of [["the Swashbuckler", "the Gunslinger"], ["the Swashbuckler", "Arcane Swiftness"], ["the Gunslinger", "Arcane Swiftness"]]) {
  test(`${first} and ${second} can't be combined, either way round`, (t) => {
    for (const [one, other] of [[first, second], [second, first]]) {
      const fresh = actor(t).player;
      const slot = give(fresh, sigil(one));
      click(fresh, slot, core.CacheDefinitions.getItem(sigil(one).unattuned).inventoryActions[0]);
      assert.equal(idAt(fresh, slot), sigil(one).attuned, "the first one is attuned");
      const blocked = give(fresh, sigil(other));
      click(fresh, blocked, core.CacheDefinitions.getItem(sigil(other).unattuned).inventoryActions[0]);
      assert.equal(idAt(fresh, blocked), sigil(other).unattuned);
    }
  });
}

// The Wiki only says these pairs' effects "do not stack", with no limit on permanent sigils: both can be held.
for (const [first, second] of [["Resistance", "Titanium"], ["Aggression", "Rampage"], ["Fortification", "the Rampart"]]) {
  test(`${first} and ${second} can be attuned together, either way round`, (t) => {
    for (const [one, other] of [[first, second], [second, first]]) {
      const { player } = actor(t);
      const a = give(player, sigil(one)), b = give(player, sigil(other));
      for (const slot of [a, b]) click(player, slot, core.CacheDefinitions.getItem(idAt(player, slot)).inventoryActions[0]);
      assert.equal(idAt(player, a), sigil(one).attuned);
      assert.equal(idAt(player, b), sigil(other).attuned);
    }
  });
}

test("sigils of different groups combine", (t) => {
  const { player } = actor(t);
  const a = give(player, sigil("Aggression"));
  const b = give(player, sigil("Fortification"));
  click(player, a, "Attune");
  click(player, b, "Attune");
  assert.equal(idAt(player, b), sigil("Fortification").attuned);
});

test("combat and a skull refuse both Attune and Unattune", (t) => {
  const { player, messages } = actor(t);
  const slot = give(player, sigil("Resilience"));
  t.mock.method(player, "isSkulled", () => true);
  click(player, slot, "Attune");
  assert.equal(idAt(player, slot), sigil("Resilience").unattuned);
  assert.match(messages.at(-1), /combat or skulled/);
  t.mock.method(player, "isSkulled", () => false);
  click(player, slot, "Attune");
  t.mock.method(core.CombatFactory, "inLiveCombat", () => true);
  click(player, slot, "Unattune");
  assert.equal(idAt(player, slot), sigil("Resilience").attuned);
  assert.match(messages.at(-1), /combat or skulled/);
});

test("Attune and Unattune need a bank", (t) => {
  const { player, messages } = actor(t);
  const slot = give(player, sigil("Resilience"));
  bank = false;
  t.after(() => { bank = true; });
  click(player, slot, "Attune");
  assert.equal(idAt(player, slot), sigil("Resilience").unattuned);
  assert.match(messages.at(-1), /only attune a sigil while in a bank/);
  bank = true;
  click(player, slot, "Attune");
  bank = false;
  click(player, slot, "Unattune");
  assert.equal(idAt(player, slot), sigil("Resilience").attuned);
  assert.match(messages.at(-1), /only unattune a sigil while in a bank/);
});

test("the permanent world has no Deadman's skull, Skull Store or Skull Points", (t) => {
  const { player } = actor(t);
  player.setProfile("deadman");
  PluginManager.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false, profile: "deadman" });
  assert.equal(player.getInventory().getAmount(33065), 0, "no skull");
  PluginManager.emitPlayerLevelUp({ player, skill: core.Skill.MINING, oldLevel: 1, newLevel: 99 });
  PluginManager.emitCustomEvent("treasure-trails:casket-opened", { player, tier: "master" });
  const query = { player, balance: null };
  PluginManager.emitCustomEvent("deadman:skull-points-balance", query);
  assert.equal(query.balance, null, "nothing keeps a balance");
  assert.ok(!player.getAttribute("deadman:skull-points-earned"), "nothing is earned");
});

test("a duplicate offers 125,000 coins and cashing out removes it", (t) => {
  const { player } = actor(t);
  const resilience = sigil("Resilience");
  player.getBank(0).add(new core.Item(resilience.attuned, 1), false);
  const slot = give(player, resilience);
  assert.equal(click(player, slot, "Attune"), true);
  assert.match(core.MultiChatboxPrompt.getPending(player).title, /125,000 coins/);
  assert.equal(idAt(player, slot), resilience.unattuned, "nothing happens before the answer");
  assert.equal(answer(player, 1), true);
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.COINS), 125000);
  assert.equal(player.getInventory().getAmount(resilience.unattuned), 0, "the duplicate is gone");
});

test("keeping the duplicate changes nothing, and a duplicate unlock is offered too", (t) => {
  const { player } = actor(t);
  const deft = sigil("Deft Strikes");
  give(player, deft, true);
  const slot = give(player, deft);
  click(player, slot, "Unlock");
  answer(player, 2);
  assert.equal(idAt(player, slot), deft.unattuned);
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.COINS), 0);
});

test("a cash-out whose sigil moved is refused", (t) => {
  const { player } = actor(t);
  const resilience = sigil("Resilience");
  give(player, resilience, true);
  const slot = give(player, resilience);
  click(player, slot, "Attune");
  player.getInventory().deleteAtSlot(slot, 1);
  answer(player, 1);
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.COINS), 0);
});

test("a cash-out near the coin limit is refused and keeps the sigil", (t) => {
  const { player, messages } = actor(t);
  const resilience = sigil("Resilience");
  give(player, resilience, true);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.COINS, 2147483647 - 100), false);
  const slot = give(player, resilience);
  click(player, slot, "Attune");
  answer(player, 1);
  assert.equal(idAt(player, slot), resilience.unattuned);
  assert.ok(messages.length > 0);
});

test("an attuned sigil is kept on death beyond the kept count, an unattuned one is not", (t) => {
  const { player } = actor(t);
  const attunedSlot = give(player, sigil("Resilience"), true);
  const plainSlot = give(player, sigil("Consistency"));
  for (let i = 0; i < 3; i++) give(player, sigil("Barrows"));
  const kept = PlayerDeathTask.getItemsToKeep(player, 0);
  assert.ok(kept.includes(player.getInventory().getItems()[attunedSlot]), "attuned sigil kept with a count of 0");
  assert.ok(!kept.includes(player.getInventory().getItems()[plainSlot]));
  assert.ok(!kept.some((item) => item.getId() === sigil("Barrows").unattuned));
});

test("an attuned sigil survives Destroy (refused on the Yes), an unattuned one is destroyed", (t) => {
  const { player, messages } = actor(t);
  t.mock.method(player.getPacketSender(), "isChatboxInterface", () => true);
  const destroy = (slot) => {
    const item = player.getInventory().getItems()[slot];
    const event = { player, interfaceId: core.Inventory.INTERFACE_ID, item, itemId: item.getId(), slot, dropToGround: true, handled: false };
    assert.equal(PluginManager.emitItemDropPolicy(event), true, "the destroy confirmation opens");
    PluginManager.emitInterfaceActionClick({ player, buttonId: 584 << 16, groupId: 584, slot: 0, action: 1, handled: false });
  };
  const attunedSlot = give(player, sigil("Resilience"), true);
  const plainSlot = give(player, sigil("Consistency"));
  destroy(attunedSlot);
  assert.match(messages.at(-1), /unattune the Sigil before you can destroy/);
  assert.equal(idAt(player, attunedSlot), sigil("Resilience").attuned);
  destroy(plainSlot);
  assert.equal(idAt(player, plainSlot), -1);
  const request = { player, itemId: sigil("Resilience").attuned, source: "bank", allowed: true, message: null };
  PluginManager.emitCustomEvent("destroy-item:allowed", request);
  assert.equal(request.allowed, false, "the bank incinerator too");
});

test("a cash-out whose attuned copy has since gone is refused", (t) => {
  const { player } = actor(t);
  const resilience = sigil("Resilience");
  const attunedSlot = give(player, resilience, true);
  const slot = give(player, resilience);
  click(player, slot, "Attune");
  player.getInventory().deleteAtSlot(attunedSlot, 1);
  answer(player, 1);
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.COINS), 0);
  assert.equal(idAt(player, slot), resilience.unattuned);
});

test("an Ultimate Ironman keeps an attuned sigil too, in either hook registration order", (t) => {
  const hooks = PluginManager.shouldKeepItemOnDeathHooks;
  const original = [...hooks];
  t.after(() => hooks.splice(0, hooks.length, ...original));
  for (const order of [original, [...original].reverse()]) {
    hooks.splice(0, hooks.length, ...order);
    const { player } = actor(t);
    player.setAttribute("ironman:mode", "ultimate");
    const slot = give(player, sigil("Resilience"), true);
    const plain = give(player, sigil("Consistency"));
    const kept = PlayerDeathTask.getItemsToKeep(player, 3);
    assert.ok(kept.includes(player.getInventory().getItems()[slot]), "attuned kept (the real Ultimate Ironman hook is loaded)");
    assert.ok(!kept.includes(player.getInventory().getItems()[plain]), "everything else is still lost");
  }
});
