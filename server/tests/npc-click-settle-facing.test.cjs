// Run after the server build: node --test tests/npc-click-settle-facing.test.cjs
// Live (docs/npc-click-facing.md; rsprox.net 4249 t23-27, 4269 t38-42): a click on an NPC that opens a shop
// or the bank sends the face-the-NPC block at the click and, a tick after the interface opens, one fixed
// angle; the player stops following the NPC, even after the interface closes. ShopManager.open and Bank.open
// settle the turn, so every route to a shop or the bank does it.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { Mobile } = require('../dist/game/entity/impl/Mobile');
const { TaskManager } = require('../dist/game/task/TaskManager');
const { Location } = require('../dist/game/model/Location');

function actor(x, y) {
  const m = Object.create(Mobile.prototype);
  m.interactingMobile = null;
  m.interactionGeneration = 0;
  m.positionToFace = null;
  m.location = new Location(x, y, 0);
  m.getLocation = () => m.location;
  const flags = [];
  m.getUpdateFlag = () => ({ flag: f => flags.push(f), flagged: () => false });
  m.flags = flags;
  return m;
}

test('settleFacingOn drops the interaction and fixes the angle on the NPC tile a tick later', () => {
  const player = actor(3212, 3246);
  const npc = actor(3211, 3246);
  player.setMobileInteraction(npc);
  player.settleFacingOn(npc);
  assert.ok(player.getInteractingMobile() === npc, 'still on the NPC on the click tick');
  npc.location = new Location(3211, 3247, 0); // it walks off before the tick ends
  TaskManager.process();
  assert.ok(player.getInteractingMobile() == null, 'the interaction is gone');
  assert.ok(player.positionToFace.getX() === 3211 && player.positionToFace.getY() === 3247);
  npc.location = new Location(3211, 3250, 0);
  TaskManager.process();
  assert.ok(player.positionToFace.getY() === 3247, 'a later NPC move does not turn the player');
});

test('settleFacingOn leaves an interaction something else set in between', () => {
  const player = actor(3212, 3246);
  const npc = actor(3211, 3246);
  const other = actor(3215, 3246);
  player.setMobileInteraction(npc);
  player.settleFacingOn(npc);
  player.setMobileInteraction(other);
  TaskManager.process();
  assert.ok(player.getInteractingMobile() === other);
  assert.ok(player.positionToFace == null);
});

// A shop or the bank opening settles the turn, whichever route opened it: the NPC's own Trade or
// Bank option, or the last line of its Talk-to (live, rsprox.com revisions 241-242: Fortunato
// and Ali Morrisane open their shops from a dialogue and nothing re-aims at the NPC afterwards).
const path = require('node:path');
const { before } = require('node:test');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { NPC } = require('../dist/game/entity/impl/npc/NPC');
const { ShopDefinition } = require('../dist/game/definition/ShopDefinition');
const { ShopDefinitionLoader } = require('../dist/game/definition/loader/impl/ShopDefinitionLoader');
const { ShopManager } = require('../dist/game/model/container/shop/ShopManager');

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  assert.equal(new ShopDefinitionLoader().load(), true, "the server's shops");
  ShopManager.initialize();
});

function customer() {
  const player = new Player(null);
  player.setUsername(`settle${Math.floor(Math.random() * 1e6)}`);
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true });
  player.setLocation(new Location(3212, 3246, 0));
  return player;
}

function shopkeeper(x, y) {
  const npc = Object.create(NPC.prototype);
  npc.location = new Location(x, y, 0);
  npc.getLocation = () => npc.location;
  return npc;
}

for (const [name, open] of [
  ['a shop', player => assert.equal(ShopManager.open(player, ShopDefinition.all()[0].getId()), true)],
  ['the bank', player => player.getBank(0).open()],
]) {
  test(`${name} opening while turned to an NPC fixes the angle on its tile a tick later`, () => {
    const player = customer();
    const npc = shopkeeper(3211, 3246);
    player.setMobileInteraction(npc);
    open(player);
    assert.ok(player.getInteractingMobile() === npc, 'still on the NPC on the opening tick');
    npc.location = new Location(3210, 3246, 0);
    TaskManager.process();
    assert.ok(player.getInteractingMobile() == null, 'the interaction is gone');
    assert.ok(player.getPositionToFace().getX() === 3210 && player.getPositionToFace().getY() === 3246);
  });
}

test('opening the bank leaves an NPC the player is fighting, and a player, alone', () => {
  const fighter = customer();
  const foe = shopkeeper(3211, 3246);
  fighter.setMobileInteraction(foe);
  fighter.getCombat().setTarget(foe);
  fighter.getBank(0).open();
  TaskManager.process();
  assert.ok(fighter.getInteractingMobile() === foe);

  const follower = customer();
  const friend = customer();
  follower.setMobileInteraction(friend);
  follower.getBank(0).open();
  TaskManager.process();
  assert.ok(follower.getInteractingMobile() === friend);
});

// A banker click with a locked PIN brings up the keypad, and the bank only opens once the PIN is
// answered. Live (rsprox.net 4269 t38-42, 4287 t31-34) turns the player a tick after the keypad
// opens, before any answer, so the player must not keep tracking the banker while it is up.
test('a locked PIN: the player stops following the banker the tick after the keypad opens', () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Common = require('../plugins/interface/bankpin/Common.BankPin');
  const Settings = require('../plugins/interface/bankpin/Settings.BankPin');
  const api = new Proxy({ core: { ...PluginManager.getCoreApi(), Bank: { isOpen: () => false } } },
    { get: (target, key) => target[key] ?? (() => {}) });
  Common.init(api);
  const player = customer();
  Common.set(player, 'settings', 1);
  Common.set(player, 'hash', Common.hash(player, '1234'));
  const banker = shopkeeper(3211, 3246);
  player.setMobileInteraction(banker);
  Settings.canBank({ player, allow: null, source: 'open' });
  assert.ok(player.getInteractingMobile() === banker, 'still on the banker on the keypad tick');
  banker.location = new Location(3210, 3246, 0);
  TaskManager.process();
  assert.ok(player.getInteractingMobile() == null, 'gone a tick after the keypad opened, PIN unanswered');
  assert.ok(player.getPositionToFace().getX() === 3210 && player.getPositionToFace().getY() === 3246);
});
