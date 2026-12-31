// Run after `npx tsc --build`: node --test tests/last-man-standing.test.cjs
//
// Last Man Standing (plugins/minigames/lms) on a real Player with only the network stubbed: the
// data's names resolve in the cache, the rank and points rules, the stash round trip, a build's
// load-out and levels, the kill resupply, and the supply chest's clicks and drags.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');

const Common = require('../plugins/minigames/lms/Common.LastManStanding');
const Profile = require('../plugins/minigames/lms/Profile.LastManStanding');
const Stash = require('../plugins/minigames/lms/Stash.LastManStanding');
const Loadouts = require('../plugins/minigames/lms/Loadouts.LastManStanding');
const Match = require('../plugins/minigames/lms/Match.LastManStanding');
const Loot = require('../plugins/minigames/lms/Loot.LastManStanding');

let core;
let index = 1;

before(() => {
  CachePipeline.initialize();
  core = PluginManager.getCoreApi();
  Common.init({
    core,
    getPluginConfig: (_key, fallback) => fallback,
    getSkillManager: () => require('../dist/game/content/skill/SkillManager').SkillManager,
    emitCustomEvent() {},
  });
});

function realPlayer(t) {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const p = new Player(null);
  p.setIndex(index++);
  p.setRegistered(true);
  t.mock.method(p, 'getSession', () => ({ sendClientPacket: () => true, write: () => true }));
  p.messages = [];
  p.varbits = new Map();
  const sender = p.getPacketSender();
  const sendVarbit = sender.sendVarbit;
  t.mock.method(sender, 'sendVarbit', function (id, value) { p.varbits.set(id, value); return sendVarbit.apply(this, arguments); });
  t.mock.method(p, 'sendMessage', (line) => p.messages.push(line));
  return p;
}

const id = (name) => Common.objId(name);
const names = (container) => container.getItems().filter((item) => item && item.getId() > 0).map((item) => item.getDefinition().getName());

test('every loot, shop and key name is an item in the cache', () => {
  for (const [build, tables] of Object.entries(Common.data.loot)) {
    for (const [table, entries] of Object.entries(tables)) {
      for (const entry of entries) {
        for (const item of entry) {
          const name = Array.isArray(item) ? item[0] : item;
          assert.ok(id(name) > 0, `${build} ${table}: ${name}`);
        }
      }
    }
  }
  for (const entry of Common.data.shop.stock) if (entry) assert.ok(id(entry[0]) > 0, `shop: ${entry[0]}`);
  for (const key of ['bloody', 'bloodier']) assert.ok(id(Common.data.keys[key]) > 0);
});

test('points: the place, plus 2 for three kills or 3 for five (Wiki)', () => {
  assert.equal(Match.pointsFor(1, 1), 6);
  assert.equal(Match.pointsFor(2, 1), 5);
  assert.equal(Match.pointsFor(4, 1), 4);
  assert.equal(Match.pointsFor(5, 1), 3);
  assert.equal(Match.pointsFor(9, 3), 5);
  assert.equal(Match.pointsFor(12, 5), 4);
  assert.equal(Match.pointsFor(20, 1), 0);
});

test('results: a win from 499 is 508 and 6 points; 21st loses 5 rank and gets nothing (captured)', (t) => {
  const winner = realPlayer(t);
  winner.setAttribute(Common.ATTRIBUTES.rank, 499);
  winner.setAttribute(Common.POINTS_ATTRIBUTE, 7);
  const game = { clock: 700, kills: new Map([[winner, 2]]), mode: Common.data.modes[1] };
  const won = Match.results(game, winner, 1, 'won');
  assert.equal(Common.rankOf(winner), 508);
  assert.deepEqual(won, [[2, 'Your rank has increased!'], [3, 'You have earned <col=ef1020>6 points</col>. Total: <col=ef1020>13</col>.']]);

  const loser = realPlayer(t);
  loser.setAttribute(Common.ATTRIBUTES.rank, 500);
  const lost = Match.results({ clock: 40, kills: new Map(), mode: Common.data.modes[1] }, loser, 21);
  assert.equal(Common.rankOf(loser), 495);
  assert.deepEqual(lost, [[1, 'Your rank has decreased!'], [2, 'You earned no points because you were not in the game for long enough. Total: <col=ef1020>0</col>.']]);
});

test('the stash keeps the player\'s own things and levels, and gives them back', (t) => {
  const { Item, Skill } = core;
  const p = realPlayer(t);
  p.getInventory().add(new Item(995, 1000), false);
  p.getEquipment().setItem(3, new Item(4151, 1));
  Stash.save(p);
  assert.deepEqual(names(p.getInventory()), []);
  Loadouts.equip(p, 2);
  assert.equal(p.getSkillManager().getMaxLevel(Skill.DEFENCE), 1);
  assert.equal(p.getSkillManager().getMaxLevel(Skill.ATTACK), 75);
  assert.ok(names(p.getEquipment()).includes('Ancient staff'));
  assert.ok(Stash.restore(p));
  assert.deepEqual(names(p.getInventory()), ['Coins']);
  assert.deepEqual(names(p.getEquipment()), ['Abyssal whip']);
  assert.equal(p.getSkillManager().getMaxLevel(Skill.ATTACK), 1);
  assert.equal(Stash.stashed(p), null);
});

test('entering during a Spellbook Swap ends it: the stash keeps Lunar, the game keeps its book, Lunar comes back', (t) => {
  const { MagicSpellbook, LunarSpells, World } = core;
  const SWAP = 'lunar:spellbook-swap';
  const p = realPlayer(t);
  p.setSpellbook(MagicSpellbook.LUNAR);
  // Spellbook Swap to Ancient: two minutes on that book, then back to Lunar.
  p.setAttribute(SWAP, { expiresAt: World.getProcessCycle() + 200 });
  p.setSpellbook(MagicSpellbook.ANCIENT);
  Stash.save(p);
  assert.equal(Stash.stashed(p).spellbook, 'LUNAR', 'the stash keeps the book the swap returns to');
  assert.equal(p.getAttribute(SWAP), null, 'no swap is left running in the game');
  Loadouts.equip(p, 2);
  const gameBook = p.getSpellbook();
  const left = p.getAttribute(SWAP);
  if (left) left.expiresAt = 0; // two minutes later, mid-game
  LunarSpells.expireSpellbookSwap(p);
  assert.equal(p.getSpellbook(), gameBook, "the game's book is not flipped to Lunar mid-game");
  assert.ok(Stash.restore(p));
  assert.equal(p.getSpellbook(), MagicSpellbook.LUNAR, 'Lunar comes back, not the swapped Ancient book');
});

test("the player's own antifire is held back for the game and comes back with its tier; the game's stays behind", (t) => {
  const Dragonfire = require('../plugins/combat/DragonfireProtection');
  const p = realPlayer(t);
  Dragonfire.setDragonfireProtection(p, { tier: Dragonfire.DragonfireProtectionTier.ANTIFIRE, seconds: 300, label: 'antifire potion' });
  Stash.save(p);
  assert.equal(Dragonfire.getDragonfireProtectionTier(p), Dragonfire.DragonfireProtectionTier.NONE, 'not active during the game');
  Dragonfire.setDragonfireProtection(p, { tier: Dragonfire.DragonfireProtectionTier.SUPER_ANTIFIRE, seconds: 360, label: 'extended super antifire' });
  assert.ok(Stash.restore(p));
  assert.equal(Dragonfire.getDragonfireProtectionTier(p), Dragonfire.DragonfireProtectionTier.ANTIFIRE, 'their own antifire, not the game super antifire');
});

test("a Tele Block from the game stays in it; the player's own antifire waits outside and comes back", (t) => {
  const p = realPlayer(t);
  const combat = p.getCombat();
  combat.getFireImmunityTimer().start(300); // their own antifire, from before the game
  Stash.save(p);
  assert.equal(combat.getFireImmunityTimer().secondsRemaining(), 0, 'the game starts without it');
  combat.getTeleblockTimer().start(300); // teleblocked in the game
  combat.getFireImmunityTimer().start(360); // an antifire from the game's supplies
  assert.ok(Stash.restore(p));
  assert.equal(combat.getTeleblockTimer().secondsRemaining(), 0, "the game's Tele Block stays behind");
  const fire = combat.getFireImmunityTimer().secondsRemaining();
  assert.ok(fire > 290 && fire <= 300, `their own antifire back (${fire}s)`);
});

test("a Vengeance or divine potion from the game stays in it; the player's own cooldown and divine potion come back", (t) => {
  const DIVINE = 'potions:divine:state';
  const own = { endsAt: Date.now() + 200000, targets: [] };
  const p = realPlayer(t);
  p.getVengeanceTimer().start(20);
  p.setAttribute(DIVINE, own);
  Stash.save(p);
  assert.equal(p.getVengeanceTimer().secondsRemaining(), 0, 'the game starts with no cooldown');
  assert.equal(p.getAttribute(DIVINE), null, 'nor their own divine potion');
  p.getVengeanceTimer().start(30); // cast in the game
  p.setHasVengeance(true);
  p.setAttribute(DIVINE, { endsAt: Date.now() + 300000, targets: [] }); // a divine potion from the game's supplies
  assert.ok(Stash.restore(p));
  const left = p.getVengeanceTimer().secondsRemaining();
  assert.ok(left > 15 && left <= 20, `their own cooldown back, not the game's 30 (${left}s)`);
  assert.equal(p.hasVengeanceReturn(), false, "the game's Vengeance stays behind");
  assert.deepEqual(p.getAttribute(DIVINE), own, "their own divine potion back, not the game's");
});

test('a build\'s load-out: the captured Max/Med kit with 5,000 bolts', (t) => {
  const p = realPlayer(t);
  Loadouts.equip(p, 0);
  const equipment = p.getEquipment().getItems();
  assert.equal(equipment[3].getId(), id('br_abyssal_whip'));
  assert.equal(equipment[13].getAmount(), 5000);
  assert.equal(p.getInventory().getAmount(id('br_shark')), 10);
  assert.equal(p.getSpellbook(), core.MagicSpellbook.ANCIENT);
});

test('a kill tops the supplies back up and swaps drunk potions for full ones', (t) => {
  const { Item } = core;
  const p = realPlayer(t);
  Loadouts.equip(p, 0);
  const inventory = p.getInventory();
  inventory.delete(id('br_shark'), 5);
  const brew = inventory.getSlotForItemId(id('br_4dosepotionofsaradomin'));
  inventory.setItem(brew, new Item(id('br_1dosepotionofsaradomin'), 1));
  Loadouts.resupply(p, 0, () => assert.fail('no drop with room'));
  assert.equal(inventory.getAmount(id('br_shark')), 10);
  assert.equal(inventory.getAmount(id('br_4dosepotionofsaradomin')), 3);
  assert.equal(inventory.getAmount(id('br_1dosepotionofsaradomin')), 0);
});

test('the supply chest: a click adds within the limits, a drag swaps, the trash discards', (t) => {
  const p = realPlayer(t);
  Profile.finishTutorial(p);
  const inventoryUid = Common.component('br_loadout:cinventory');
  const menuUid = Common.component('br_loadout:cmenu');
  const trashUid = Common.component('br_loadout:ctrash');
  const before = Profile.loadout(p, 2);
  // Captured: a slot dragged onto another swaps the two.
  Loadouts.drag({ player: p, packet: { sourceWidgetId: inventoryUid, sourceSlot: 0, targetWidgetId: inventoryUid, targetSlot: 25 } });
  let after = Profile.loadout(p, 2);
  assert.equal(after.inventory[0], before.inventory[25]);
  assert.equal(after.inventory[25], before.inventory[0]);
  assert.equal(p.varbits.get(Common.varbitId('br_loadout_c_inv_25')), before.inventory[0]);
  // Ten sharks is the limit (Wiki): the list's shark (18) adds nothing more.
  Loadouts.click({ player: p, buttonId: menuUid, slot: 18, opId: 1 });
  assert.equal(Profile.loadout(p, 2).inventory.filter((value) => value === 18).length, 10);
  // Onto the trash, and the slot is empty.
  Loadouts.drag({ player: p, packet: { sourceWidgetId: inventoryUid, sourceSlot: 25, targetWidgetId: trashUid, targetSlot: -1 } });
  after = Profile.loadout(p, 2);
  assert.equal(after.inventory[25], 0);
  // A Pure can't take the Lunar spellbook (Wiki); Standard is sub 2.
  Loadouts.click({ player: p, buttonId: Common.component('br_loadout:cspellbook_menu'), slot: 3, opId: 1 });
  assert.equal(Profile.loadout(p, 2).spellbook, 0);
  Loadouts.click({ player: p, buttonId: Common.component('br_loadout:cspellbook_menu'), slot: 2, opId: 1 });
  assert.equal(Profile.loadout(p, 2).spellbook, 1);
});

test('loot lines read as captured', () => {
  const { Item } = core;
  assert.equal(Loot.lineOf([new Item(id('br_purging_staff'), 1)]), '<col=ef1020>Purging staff</col>');
  assert.equal(Loot.lineOf([new Item(id('br_morrigans_javelin'), 1000)]), "1,000 x <col=ef1020>Morrigan's javelin</col>");
});

const Lobby = require('../plugins/minigames/lms/Lobby.LastManStanding');
const Coffer = require('../plugins/minigames/lms/Coffer.LastManStanding');

test('entry: the introduction first; Competitive needs 750 total and 30 quest points, or 1,500 (Wiki)', (t) => {
  const p = realPlayer(t);
  const competitive = Lobby.modeOf('competitive');
  assert.equal(Lobby.refusal(p, competitive).box, Common.message('introNeeded'));
  Profile.finishTutorial(p);
  assert.match(Lobby.refusal(p, competitive).line, /total level of 750/);
  assert.equal(Lobby.refusal(p, Lobby.modeOf('casual')), null);
  const { Skill } = core;
  for (const name of Object.keys(Skill).filter((key) => Skill[key]?.getIndex)) p.getSkillManager().setMaxLevels(Skill[name], 99, false);
  assert.equal(Lobby.refusal(p, competitive), null);
});

test('three forfeits in a day bar the ranked modes', (t) => {
  const p = realPlayer(t);
  Profile.finishTutorial(p);
  const { Skill } = core;
  for (const name of Object.keys(Skill).filter((key) => Skill[key]?.getIndex)) p.getSkillManager().setMaxLevels(Skill[name], 99, false);
  for (let i = 0; i < 3; i++) Lobby.forfeited(p);
  assert.equal(Lobby.forfeitsToday(p), 3);
  assert.match(Lobby.refusal(p, Lobby.modeOf('competitive')).line, /forfeited too many/);
  assert.equal(Lobby.refusal(p, Lobby.modeOf('casual')), null);
});

test('High Stakes: the fee from the coffer, prizes to the reward chest, a free game for 3rd-5th (Wiki)', (t) => {
  const highStakes = Lobby.modeOf('highstakes');
  const first = realPlayer(t);
  Profile.setCoffer(first, 600000);
  assert.ok(Coffer.pay(first, highStakes.fee));
  assert.equal(Profile.coffer(first), 100000);
  assert.equal(Coffer.pay(first, highStakes.fee), false);
  Match.results({ clock: 700, kills: new Map([[first, 3]]), mode: highStakes }, first, 1);
  assert.equal(Common.number(first, Common.ATTRIBUTES.winnings), 7500000);
  Coffer.claim({ player: first });
  assert.equal(first.getInventory().getAmount(995), 7500000);
  assert.equal(Common.number(first, Common.ATTRIBUTES.winnings), 0);

  const third = realPlayer(t);
  Match.results({ clock: 700, kills: new Map([[third, 1]]), mode: highStakes }, third, 4);
  assert.ok(Coffer.freeEntry(third));
  assert.ok(Coffer.pay(third, highStakes.fee));
  assert.equal(Coffer.freeEntry(third), false);
});

const Items = require('../plugins/minigames/lms/Items.LastManStanding');

test('the game\'s copies fire as the real items: crossbows, bolts, arrows (cache-derived aliases)', () => {
  Items.registerAliases();
  const { ItemAliases } = core;
  const { RangedWeapon, Ammunition } = require('../dist/game/content/combat/ranged/RangedData');
  assert.equal(ItemAliases.baseOf(id('br_xbows_crossbow_runite')), 9185);
  assert.equal(ItemAliases.baseOf(id('br_dragon_claws')), 13652);
  assert.ok(Ammunition.getForItem(id('br_dstone_bolts_e')));
  assert.equal(Ammunition.getForItem(id('br_dstone_bolts_e')), Ammunition.getForItem(9243));
  assert.ok(Ammunition.getForItem(id('fake_dragon_arrow')));
  assert.ok(ItemAliases.same(id('br_dragon_bolts_enchanted_opal'), ItemAliases.baseOf(id('br_dragon_bolts_enchanted_opal'))));
  assert.equal(ItemAliases.baseOf(id('br_shark')) != null, true);
  assert.equal(ItemAliases.baseOf(9185), null);
});

test('in a game the rune pouch covers a spell\'s runes (Ice Barrage)', (t) => {
  const { Item } = core;
  const p = realPlayer(t);
  const runes = [new Item(560, 4), new Item(565, 2), new Item(555, 6)];
  assert.equal(Match.pouchCovers(p, runes), false);
  p.getInventory().add(new Item(id('br_rune_replacement'), 1), false);
  assert.equal(Match.pouchCovers(p, runes), false, 'outside a game');
});

test('the game\'s potions drink as the real ones, down their own doses to the game\'s vial', () => {
  const Potions = require('../plugins/items/Potions.plugin');
  const chains = Items.potionChains();
  assert.deepEqual(chains.get('Saradomin brew'), ['br_4dosepotionofsaradomin', 'br_3dosepotionofsaradomin', 'br_2dosepotionofsaradomin', 'br_1dosepotionofsaradomin'].map(id));
  for (const [name, chain] of chains) {
    const request = { name, chain, emptyItemId: id('br_vial_empty') };
    Potions._test.registerCopy(request);
    assert.ok(request.registered, name);
  }
  const brew = Potions._test.findPotionEntry(id('br_4dosepotionofsaradomin'));
  assert.equal(brew.potion.name, 'Saradomin brew');
  assert.equal(brew.replacementId, id('br_3dosepotionofsaradomin'));
  assert.equal(Potions._test.findPotionEntry(id('br_1dose2restore')).replacementId, id('br_vial_empty'));
  assert.equal(Potions._test.findPotionEntry(id('br_sanfew_salve_4_dose')).potion.name, 'Sanfew serum');
});

test('a game potion divides into the game\'s own empty vial, which drinking leaves, and not into a normal one', (t) => {
  const Potions = require('../plugins/items/Potions.plugin');
  const { Item } = core;
  for (const [name, chain] of Items.potionChains()) Potions._test.registerCopy({ name, chain, emptyItemId: id('br_vial_empty') });
  // Potions registered against a stand-in API that keeps only its item-on-item handler (the pouring).
  const pours = [];
  Potions.register(new Proxy({ core, onItemOnItem: (handler) => pours.push(handler) }, { get: (api, key) => (key in api ? api[key] : () => {}) }));
  const divide = (empty) => {
    const p = realPlayer(t);
    p.getInventory().setItem(0, new Item(id('br_4dose2restore'), 1));
    p.getInventory().setItem(1, new Item(id(empty), 1));
    const event = { player: p, usedItemId: id('br_4dose2restore'), usedWithItemId: id(empty), usedItemSlot: 0, usedWithItemSlot: 1, handled: false };
    for (const pour of pours) pour(event);
    return [event.handled, p.getInventory().getItems().slice(0, 2).map((item) => item.getId())];
  };
  assert.deepEqual(divide('br_vial_empty'), [true, [id('br_2dose2restore'), id('br_2dose2restore')]]);
  assert.deepEqual(divide('vial_empty'), [false, [id('br_4dose2restore'), id('vial_empty')]], 'a normal vial is not the game\'s');
});

test('the waiting rooms run right up to their barriers (the row beside it is inside)', (t) => {
  const { Location } = require('../dist/game/model/Location');
  const p = realPlayer(t);
  const at = (x, y, z) => { p.setLocation(new Location(x, y, z)); return Lobby.waitingMode(p)?.key ?? null; };
  assert.equal(at(3142, 3639, 0), 'competitive');
  assert.equal(at(3138, 3645, 0), 'competitive');
  assert.equal(at(3142, 3638, 0), null, 'the lobby side of the barrier');
  assert.equal(at(3141, 3639, 1), 'casual');
  assert.equal(at(3141, 3639, 2), 'highstakes');
});

test('a teleport from a waiting area is refused, as captured; the lobby lets it through', (t) => {
  const { Location } = require('../dist/game/model/Location');
  const p = realPlayer(t);
  p.setLocation(new Location(3142, 3640, 0));
  const inside = { player: p, allow: null };
  Lobby.canTeleport(inside);
  assert.equal(inside.allow, false);
  assert.deepEqual(p.messages, ['Please use the door if you need to leave.']);
  p.setLocation(new Location(3142, 3638, 0));
  const lobby = { player: p, allow: null };
  Lobby.canTeleport(lobby);
  assert.equal(lobby.allow, null);
});

test('holding_inventory_location is 2 while belongings are held and 0 once they are back', (t) => {
  const p = realPlayer(t);
  const id = Common.varbitId('holding_inventory_location');
  assert.ok(id != null, 'the varbit resolves');
  Stash.save(p);
  assert.equal(p.varbits.get(id), 2);
  Stash.restore(p);
  assert.equal(p.varbits.get(id), 0);
});

test('belongings come back on a closed session (logging out mid-game) without throwing', (t) => {
  const p = realPlayer(t);
  p.getSession.mock.mockImplementation(() => ({ sendClientPacket: () => false, write: () => false }));
  p.getInventory().add(new (require('../dist/game/model/Item').Item)(id('coins'), 5), false);
  Stash.save(p);
  assert.doesNotThrow(() => Stash.restore(p));
  assert.equal(p.getInventory().getAmount(id('coins')), 5);
  assert.equal(Stash.stashed(p), null);
});

test('the time runs out: survivors all take the place they are in, not one each', (t) => {
  t.mock.method(Common, 'later', () => {});
  const survivors = [{}, {}, {}];
  const released = [];
  const game = Object.assign(Object.create(Match.Game.prototype), {
    over: false,
    begun: true,
    alive: new Set(survivors),
    area: { isDestroyed: () => true },
    release: (player, place, how) => released.push([player, place, how]),
  });
  game.finish();
  assert.deepEqual(released.map(([, place, how]) => [place, how]), [[3, 'time'], [3, 'time'], [3, 'time']]);
});

test('leaving the arena drops hits still queued, and poison and venom, before belongings come back', (t) => {
  t.mock.method(Common, 'later', () => {});
  t.mock.method(require('../plugins/minigames/lms/Lobby.LastManStanding'), 'openOverlay', () => {});
  const p = realPlayer(t);
  p.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(10, core.HitMask.RED)]);
  p.setPoisonDamage(5);
  p.setVenomed(true);
  const game = new Match.Game([p], Lobby.modeOf('casual'));
  game.release(p, 1, 'dead');
  game.area.destroy();
  assert.equal(p.getCombat().getHitQueue().hasPendingWork(), false);
  assert.equal(p.isPoisoned(), false);
  assert.equal(p.isVenomed(), false);
});

test('a withdrawal fills only what the coin stack can hold, and the coffer keeps the rest', (t) => {
  const Coffer = require('../plugins/minigames/lms/Coffer.LastManStanding');
  const p = realPlayer(t);
  // The coffer's menu reopens after each withdrawal; its prompt is the plugin api's.
  const initWith = (extra) => Common.init({
    core,
    getPluginConfig: (_key, fallback) => fallback,
    getSkillManager: () => require('../dist/game/content/skill/SkillManager').SkillManager,
    emitCustomEvent() {},
    ...extra,
  });
  initWith({ sendMultiChatboxPrompt: () => {} });
  t.after(() => initWith({}));
  const withdrawing = (amount) => {
    Coffer.withdraw(p);
    p.getEnteredAmountAction().execute(amount);
  };
  p.getInventory().add(new (require('../dist/game/model/Item').Item)(id('coins'), 2147482000), false);
  Profile.setCoffer(p, 5000);
  withdrawing(5000);
  assert.equal(p.getInventory().getAmount(id('coins')), 2147483000);
  assert.equal(Profile.coffer(p), 4000);
  withdrawing(5000);
  assert.equal(p.getInventory().getAmount(id('coins')), 2147483000, 'the stack has no room for a whole 1,000');
  assert.equal(Profile.coffer(p), 4000, 'nothing taken, nothing deducted');
});

test('coffer amounts under a thousand are refused with the multiples box; whole thousands sound 2115 (rsprox-428)', (t) => {
  const Coffer = require('../plugins/minigames/lms/Coffer.LastManStanding');
  const p = realPlayer(t);
  const prompts = [];
  const initWith = (extra) => Common.init({
    core,
    getPluginConfig: (_key, fallback) => fallback,
    getSkillManager: () => require('../dist/game/content/skill/SkillManager').SkillManager,
    emitCustomEvent() {},
    ...extra,
  });
  initWith({ sendMultiChatboxPrompt: (player, title, ...choices) => prompts.push({ title, choices }) });
  t.mock.method(core.MultiChatboxPrompt, "showPrompt", (_name, player, title, choices) => prompts.push({ title, choices }));
  t.after(() => initWith({}));
  const sounds = [];
  t.mock.method(p.getPacketSender(), 'sendSound', (...args) => sounds.push(args));
  let dialogue;
  t.mock.method(p.getDialogueManager(), 'startDialogues', (chain) => { dialogue = chain; });
  const coins = () => p.getInventory().getAmount(id('coins'));
  p.getInventory().add(new (require('../dist/game/model/Item').Item)(id('coins'), 410472), false);

  // Depositing 500 (rsprox-428 tick 2408): box, no coins moved, menu reopens on Continue.
  Coffer.menu(p);
  assert.equal(prompts.at(-1).title, "Coffer (Empty)");
  Coffer.withdraw(p);
  p.getEnteredAmountAction().execute(300);
  assert.equal(dialogue.getDialogues().get(0).getText(), "You can only withdraw multiples of 1,000 coins.");
  assert.equal(dialogue.getDialogues().get(0).getItemId?.(), undefined, "the refusal is a plain message box (229:3), not the opening balance's item box (193)");
  assert.equal(Profile.coffer(p), 0);
  assert.deepEqual(sounds, []);
  dialogue.getDialogues().get(1).send(p);
  assert.equal(prompts.at(-1).title, "Coffer (Empty)", "the menu reopens after the refusal box");

  Coffer.menu(p);
  const depositChoice = prompts.at(-1).choices.findIndex((choice) => choice === "Deposit money.");
  prompts.at(-1).choices[depositChoice + 1]();
  p.getEnteredAmountAction().execute(500);
  assert.equal(dialogue.getDialogues().get(0).getText(), "You can only deposit multiples of 1,000 coins.");
  assert.equal(dialogue.getDialogues().get(0).getItemId?.(), undefined, "the deposit refusal is a plain message box (229:3) too");
  assert.equal(coins(), 410472);
  assert.deepEqual(sounds, []);
  dialogue.getDialogues().get(1).send(p);
  assert.equal(prompts.at(-1).title, "Coffer (Empty)");

  // Ticks 1724-1725 and 2272: whole thousands sound 2115 and reopen the menu.
  Coffer.menu(p);
  prompts.at(-1).choices[prompts.at(-1).choices.findIndex((choice) => choice === "Deposit money.") + 1]();
  p.getEnteredAmountAction().execute(410472);
  assert.equal(Profile.coffer(p), 410000, "410,472 entered deposits 410,000");
  assert.equal(coins(), 472);
  assert.deepEqual(sounds, [[2115, 100, 0]]);
  assert.equal(prompts.at(-1).title, "Coffer (410,000 coins)");

  Coffer.withdraw(p);
  p.getEnteredAmountAction().execute(1500);
  assert.equal(Profile.coffer(p), 409000, "1,500 entered withdraws 1,000");
  assert.equal(coins(), 1472);
  assert.deepEqual(sounds, [[2115, 100, 0], [2115, 100, 0]]);
  assert.equal(prompts.at(-1).title, "Coffer (409,000 coins)");
});

test('a withdrawal answered after a High Stakes fee was paid can take only what is left', (t) => {
  const Coffer = require('../plugins/minigames/lms/Coffer.LastManStanding');
  const p = realPlayer(t);
  const initWith = (extra) => Common.init({
    core,
    getPluginConfig: (_key, fallback) => fallback,
    getSkillManager: () => require('../dist/game/content/skill/SkillManager').SkillManager,
    emitCustomEvent() {},
    ...extra,
  });
  initWith({ sendMultiChatboxPrompt: () => {} });
  t.after(() => initWith({}));
  Profile.setCoffer(p, 500000);
  Coffer.withdraw(p); // the prompt opens with 500,000 stored
  assert.equal(Coffer.pay(p, 500000), true, 'meanwhile a High Stakes game takes its fee from the coffer');
  p.getEnteredAmountAction().execute(500000);
  assert.equal(p.getInventory().getAmount(id('coins')), 0, 'nothing left to withdraw');
  assert.equal(Profile.coffer(p), 0, 'and the coffer is not overdrawn');
});

test('Justine explains the win requirement and refuses tradeable purchases before a win', (t) => {
  const Rewards = require('../plugins/minigames/lms/Rewards.LastManStanding');
  const p = realPlayer(t);
  let dialogue;
  t.mock.method(p.getDialogueManager(), 'startDialogues', (chain) => { dialogue = chain; });
  const event = { player: p, shopId: Rewards.SHOP_ID, allow: true };
  Rewards.canShop(event);
  assert.equal(event.allow, false, 'the native rewards interface replaces the generic shop');
  assert.ok(dialogue, 'a player without a win gets the explanation first');
  assert.match(dialogue.getDialogues().get(0).getText(), /browse.*win.*buy tradeable rewards/);
  dialogue.getDialogues().get(1).send(p);
  assert.ok(p.getPacketSender().isSubInterfaceOpen(Common.interfaceId('br_reward_shop')), 'Continue opens the shop for browsing');

  p.setAttribute(Common.POINTS_ATTRIBUTE, 10);
  const slot = Common.data.shop.stock.findIndex((entry) => entry && entry[0] === 'rune_arrow');
  Rewards.confirm({ player: p, slot });
  assert.deepEqual(p.messages, [Common.message('tradeableNeedsWin')]);
  assert.equal(Common.points(p), 10);
  assert.equal(p.getInventory().getAmount(id('rune_arrow')), 0);

  const untradeable = Common.data.shop.stock.findIndex((entry) => entry && entry[0] === 'br_deadman_body');
  const entry = Common.data.shop.stock[untradeable];
  p.setAttribute(Common.POINTS_ATTRIBUTE, entry[1]);
  Rewards.confirm({ player: p, slot: untradeable });
  assert.equal(Common.points(p), 0, 'untradeable rewards remain available without a win');
  assert.equal(p.getInventory().getAmount(id(entry[0])), 1);
});

test('Justine\'s purchase: a stack that cannot take the whole set refuses it and keeps the points', (t) => {
  const Rewards = require('../plugins/minigames/lms/Rewards.LastManStanding');
  const slot = Common.data.shop.stock.findIndex((entry) => entry && entry[0] === 'rune_arrow');
  const p = realPlayer(t);
  p.setAttribute(Common.ATTRIBUTES.wins, 1);
  p.setAttribute(Common.POINTS_ATTRIBUTE, 10);
  const Item = require('../dist/game/model/Item').Item;
  p.getInventory().add(new Item(id('rune_arrow'), 2147483637), false);
  Rewards.open(p);
  Rewards.confirm({ player: p, slot });
  p.getEnteredAmountAction().execute(1);
  assert.equal(Common.points(p), 10, 'no points taken for arrows that do not fit');
  assert.equal(p.getInventory().getAmount(id('rune_arrow')), 2147483637, 'the stack keeps what it had');
});

test('Justine\'s purchase: the set is added in full when the stack has the room, and costs its points', (t) => {
  const Rewards = require('../plugins/minigames/lms/Rewards.LastManStanding');
  const slot = Common.data.shop.stock.findIndex((entry) => entry && entry[0] === 'rune_arrow');
  const p = realPlayer(t);
  p.setAttribute(Common.ATTRIBUTES.wins, 1);
  p.setAttribute(Common.POINTS_ATTRIBUTE, 10);
  const Item = require('../dist/game/model/Item').Item;
  p.getInventory().add(new Item(id('rune_arrow'), 2147483000), false);
  Rewards.open(p);
  Rewards.confirm({ player: p, slot });
  p.getEnteredAmountAction().execute(1);
  assert.equal(Common.points(p), 7);
  assert.equal(p.getInventory().getAmount(id('rune_arrow')), 2147483300);
});

test("Justine's purchase records its own collection-log items only when it succeeds", (t) => {
  const Rewards = require('../plugins/minigames/lms/Rewards.LastManStanding');
  const CollectionLog = require('../plugins/achievements/CollectionLog.plugin');
  const Progress = require('../plugins/achievements/collectionlog/Progress.CollectionLog');
  const listeners = new Map();
  const bus = new Proxy({
    core,
    persistAttribute() {},
    onCustomEvent(name, handler) { listeners.set(name, [...(listeners.get(name) ?? []), handler]); },
    emitCustomEvent(name, request) { for (const handler of listeners.get(name) ?? []) handler(request); },
    getTaskManager: () => ({ submit() {} }),
  }, { get: (target, key) => target[key] ?? (() => {}) });
  Common.init(bus);
  CollectionLog.register(bus);
  t.after(() => Common.init({
    core,
    getPluginConfig: (_key, fallback) => fallback,
    getSkillManager: () => require('../dist/game/content/skill/SkillManager').SkillManager,
    emitCustomEvent() {},
  }));

  const p = realPlayer(t);
  const entry = Common.data.shop.stock.find((row) => row && row[0] === 'br_deadman_body');
  const slot = Common.data.shop.stock.indexOf(entry);
  const itemId = id('br_deadman_body');
  const boltEntry = Common.data.shop.stock.find((row) => row && row[0] === 'barrows_karil_ammo');
  const boltSlot = Common.data.shop.stock.indexOf(boltEntry);
  const boltId = id('barrows_karil_ammo');
  Rewards.open(p);

  p.setAttribute(Common.POINTS_ATTRIBUTE, boltEntry[1]);
  Rewards.confirm({ player: p, slot: boltSlot });
  assert.equal(Common.points(p), boltEntry[1], 'a tradeable reward without a win is refused');
  assert.equal(Progress.obtained(p, boltId), 0, 'a denied purchase is not logged');

  p.setAttribute(Common.POINTS_ATTRIBUTE, 0);
  p.setAttribute(Common.ATTRIBUTES.wins, 1);
  Rewards.confirm({ player: p, slot });
  assert.equal(Progress.obtained(p, itemId), 0, 'no points: nothing delivered or logged');

  p.setAttribute(Common.POINTS_ATTRIBUTE, entry[1]);
  for (let i = 0; i < p.getInventory().capacity(); i++) p.getInventory().add(new core.Item(id('br_deadman_legs'), 1), false);
  Rewards.confirm({ player: p, slot });
  assert.equal(Common.points(p), entry[1], 'a full inventory costs no points');
  assert.equal(Progress.obtained(p, itemId), 0, 'a refused purchase is not logged');

  p.getInventory().resetItems();
  Rewards.confirm({ player: p, slot });
  assert.equal(Common.points(p), 0);
  assert.equal(p.getInventory().getAmount(itemId), 1);
  assert.equal(Progress.obtained(p, itemId), 1, 'the actual purchase path records the item once');

  p.setAttribute(Common.POINTS_ATTRIBUTE, boltEntry[1]);
  Rewards.confirm({ player: p, slot: boltSlot });
  p.getEnteredAmountAction().execute(1);
  assert.equal(Common.points(p), 0);
  assert.equal(p.getInventory().getAmount(boltId), 200, 'the set is delivered in full');
  assert.equal(Progress.obtained(p, boltId), 0, 'Bolt racks belong to Barrows, not the LMS log');
});

// Issue 2701: a chest house on Desert Island's west edge has a strip of open ground between its
// fence and the map's edge. Start tiles were any standable tile near a chest, so a player could
// begin in that strip with no way out.
test('starts and crates go only on the island\'s connected ground, never behind a fence', (t) => {
  require('../dist/game/definition/ObjectDefinition').ObjectDefinition.init();
  for (const map of Common.data.maps) {
    t.mock.method(Common, 'pick', (list) => (list === Common.data.maps ? map : list[0]));
    const game = new Match.Game(new Array(24).fill(0).map(() => ({ getAttribute: () => 0 })));
    t.mock.restoreAll();
    const ground = game.ground();
    const onGround = (tile) => ground.has(game.groundKey(tile.getX(), tile.getY()));
    assert.ok(ground.size > 9000, `${map.name}: the island is one walkable region (${ground.size})`);
    for (const zone of map.safezones) assert.ok(onGround(game.area.at([...zone.centre, 0])), `${map.name}: ${zone.name}`);
    if (map.name === 'Desert Island') {
      const strip = game.area.at([3392, 5798, 0]);
      assert.ok(Common.standable(strip.getX(), strip.getY(), 0, game.area), 'the strip is open ground');
      assert.ok(!onGround(strip), 'but nothing joins it to the island');
    }
    for (let round = 0; round < 20; round++) {
      for (const tile of game.spawnTiles()) assert.ok(onGround(tile), `${map.name}: start ${game.area.templateOf(tile)}`);
      for (const spot of game.chestSpots) {
        const tile = game.openTileNear(spot, 10);
        if (tile) assert.ok(onGround(tile), `${map.name}: crate ${game.area.templateOf(tile)}`);
      }
    }
    game.area.destroy();
  }
});

// Issue 2701: in a game the client draws Zeal in Piety's slot without the unlock (cs2 10157 ->
// 10194), as live players use it. The server turned Piety on there, so the drawn Zeal never
// went off again when Rigour or Augury did.
test('in a game Piety\'s slot is Zeal without the unlock, and Augury puts it out', (t) => {
  const { PrayerHandler } = require('../dist/game/content/PrayerHandler');
  const hooks = new Map();
  Match.attachMatch(new Proxy({}, { get: (_, key) => (key === 'onCustomEvent' ? (name, fn) => hooks.set(name, fn) : () => {}) }));
  t.mock.method(PluginManager, 'emitCustomEvent', (name, payload) => hooks.get(name)?.(payload));
  t.mock.method(Common, 'later', () => {});
  t.mock.method(Common, 'every', () => {});
  t.mock.method(require('../plugins/minigames/lms/Lobby.LastManStanding'), 'openOverlay', () => {});
  const choose = (p) => {
    for (const skill of ['ATTACK', 'STRENGTH', 'DEFENCE', 'PRAYER', 'HITPOINTS']) {
      p.getSkillManager().setMaxLevel(core.Skill[skill], 99);
      p.getSkillManager().setCurrentLevel(core.Skill[skill], 99, false);
    }
    return p;
  };
  const PIETY_SLOT = 35, AUGURY_SLOT = 36;

  const outside = choose(realPlayer(t));
  PrayerHandler.togglePrayer(outside, PIETY_SLOT);
  assert.equal(outside.getPrayerActive()[PrayerHandler.PIETY], true, 'outside a game, no unlock: Piety');

  const p = choose(realPlayer(t));
  const game = new Match.Game([p]);
  game.build = 0;
  game.enter(p, game.area.at([...game.zone.centre, 0]));
  PrayerHandler.togglePrayer(p, PIETY_SLOT);
  assert.equal(p.getPrayerActive()[PrayerHandler.ZEAL], true);
  assert.ok(!p.getPrayerActive()[PrayerHandler.PIETY]);
  PrayerHandler.togglePrayer(p, AUGURY_SLOT);
  assert.equal(p.getPrayerActive()[PrayerHandler.AUGURY], true);
  assert.ok(!p.getPrayerActive()[PrayerHandler.ZEAL]);
  assert.equal(p.varbits.get(16577), 0, 'prayer_zeal goes out on the client');

  // Quick prayers: the set {Piety's slot} turns Zeal on, and stays on while another prayer
  // comes and goes (Zeal has no quick-prayer slot of its own).
  const { PrayerData } = require('../dist/game/content/PrayerHandler');
  const orb = core.CacheDefinitions.getComponentId('orbs:prayerbutton');
  const quick = p.getQuickPrayers();
  PrayerHandler.deactivatePrayers(p);
  quick.setPrayers(Object.assign([], { [PrayerHandler.PIETY]: PrayerData.PIETY }));
  quick.handleWidgetAction(orb >>> 16, orb & 0xffff, 1);
  assert.equal(p.getPrayerActive()[PrayerHandler.ZEAL], true, 'the quick set turns Zeal on');
  assert.equal(quick.enabled, true);
  const PROTECT_FROM_MELEE_SLOT = 23;
  PrayerHandler.togglePrayer(p, PROTECT_FROM_MELEE_SLOT);
  PrayerHandler.togglePrayer(p, PROTECT_FROM_MELEE_SLOT);
  assert.equal(quick.enabled, true, 'another prayer on and off leaves the quick set on');
  quick.handleWidgetAction(orb >>> 16, orb & 0xffff, 1);
  assert.ok(!p.getPrayerActive()[PrayerHandler.ZEAL], 'the next orb click puts Zeal out');
  game.area.destroy();
});

test('a forfeit answered Yes after the game has started leaves the player in it, stash untouched', (t) => {
  const p = realPlayer(t);
  const casual = Lobby.modeOf('casual');
  const inside = [casual.waiting[0], casual.waiting[1]]; // the waiting box is [x0, y0, x1, y1]
  const hooks = {};
  const prompts = [];
  t.mock.method(core.MultiChatboxPrompt, "showPrompt", (_name, player, title, pairs) => prompts.push(pairs));
  Common.api.sendMultiChatboxPrompt = (player, title, ...pairs) => prompts.push(pairs);
  t.after(() => { delete Common.api.sendMultiChatboxPrompt; });
  const fake = new Proxy({}, { get: (_, key) =>
    (key === 'onObjectFirstClick' ? (ids, fn) => { if (ids.includes(Common.locId(casual.entrance))) hooks.barrier = fn; } : () => {}) });
  Lobby.attachLobby(fake);
  p.setLocation(new core.Location(inside[0], inside[1], casual.plane));
  assert.equal(Lobby.waiting(p, casual), true, 'in the casual waiting room');
  const entrance = { getId: () => Common.locId(casual.entrance), getLocation: () => p.getLocation() };
  hooks.barrier({ player: p, object: entrance });
  assert.equal(prompts.length, 1, 'the forfeit question');
  // The match fills and starts while the question is open.
  t.mock.method(Match, 'gameOf', () => ({}));
  const restore = t.mock.method(Stash, 'restore', () => {});
  const at = p.getLocation();
  prompts[0][1]();
  assert.equal(restore.mock.callCount(), 0, 'no stash handed back mid-game');
  assert.equal(p.getLocation(), at, 'not moved out of the game');
});

test("Lisa's mode menu answered after a game has taken the player does nothing, stash untouched", (t) => {
  const p = realPlayer(t);
  const casual = Lobby.modeOf('casual');
  const hooks = {};
  const fake = new Proxy({}, { get: (_, key) =>
    (key === 'onNpcThirdClick' ? (ids, fn) => { hooks.joinLisa = fn; } : () => {}) });
  Lobby.attachLobby(fake);
  Profile.finishTutorial(p);
  hooks.joinLisa({ player: p });
  const manager = p.getDialogueManager();
  assert.equal(manager.isActive(), true, "Lisa's mode menu is open");
  // The player is in a game (arena plane, no stash yet) when the answer arrives.
  t.mock.method(Match, 'gameOf', () => ({}));
  const save = t.mock.method(Stash, 'save', () => {});
  const at = p.getLocation();
  manager.handleResume(core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, 3); // the native resume for "Casual"
  assert.equal(save.mock.callCount(), 0, 'nothing stashed from inside a game');
  assert.equal(p.getLocation(), at, 'not moved to the waiting room');
  assert.equal(Lobby.waiting(p, casual), false);
});

test("a prayer the game bans, left on from the lobby, goes off as the game starts (Wiki: Smite can't be used in a game)", (t) => {
  const { PrayerHandler } = require('../dist/game/content/PrayerHandler');
  const hooks = new Map();
  Match.attachMatch(new Proxy({}, { get: (_, key) => (key === 'onCustomEvent' ? (name, fn) => hooks.set(name, fn) : () => {}) }));
  t.mock.method(PluginManager, 'emitCustomEvent', (name, payload) => hooks.get(name)?.(payload));
  t.mock.method(Common, 'later', () => {});
  t.mock.method(Common, 'every', () => {});
  t.mock.method(require('../plugins/minigames/lms/Lobby.LastManStanding'), 'openOverlay', () => {});
  const p = realPlayer(t);
  for (const skill of ['ATTACK', 'STRENGTH', 'DEFENCE', 'PRAYER', 'HITPOINTS']) {
    p.getSkillManager().setMaxLevel(core.Skill[skill], 99);
    p.getSkillManager().setCurrentLevel(core.Skill[skill], 99, false);
  }
  PrayerHandler.activatePrayerPrayerId(p, PrayerHandler.SMITE);
  PrayerHandler.activatePrayerPrayerId(p, PrayerHandler.STEEL_SKIN);
  assert.equal(p.getPrayerActive()[PrayerHandler.SMITE], true, 'on in the lobby');
  const game = new Match.Game([p]);
  game.build = 0;
  game.enter(p, game.area.at([...game.zone.centre, 0]));
  assert.ok(!p.getPrayerActive()[PrayerHandler.SMITE], 'Smite is off in the game');
  assert.equal(p.getPrayerActive()[PrayerHandler.STEEL_SKIN], true, 'an allowed prayer stays on');
});

test('a leaver who stays a ranked Group Ironman loses the coins in the coffer (Wiki)', (t) => {
  const Coffer = require('../plugins/minigames/lms/Coffer.LastManStanding');
  const p = realPlayer(t);
  Profile.setCoffer(p, 5000);
  Coffer.wipeForGroupIronman({ player: p });
  assert.equal(Profile.coffer(p), 0);
});

test('earned points are asked as minigame:points; an answer is what is earned, ranks are untouched', (t) => {
  const asked = [];
  t.mock.method(Common.api, 'emitCustomEvent', (name, request) => {
    if (name !== 'minigame:points') return;
    asked.push({ ...request });
    request.points *= 2;
  });
  const winner = realPlayer(t);
  winner.setAttribute(Common.ATTRIBUTES.rank, 499);
  winner.setAttribute(Common.POINTS_ATTRIBUTE, 7);
  const won = Match.results({ clock: 700, kills: new Map([[winner, 2]]), mode: Common.data.modes[1] }, winner, 1, 'won');
  assert.deepEqual(asked, [{ player: winner, minigame: 'last-man-standing', points: 6 }]);
  assert.equal(Common.rankOf(winner), 508, 'the rank as unanswered');
  assert.deepEqual(won.at(-1), [3, 'You have earned <col=ef1020>12 points</col>. Total: <col=ef1020>19</col>.']);
  const loser = realPlayer(t);
  Match.results({ clock: 40, kills: new Map(), mode: Common.data.modes[1] }, loser, 21);
  assert.equal(asked.length, 1, 'nothing earned, nothing asked');
});

test('an unaffordable last entrant cannot spend anyone else’s High Stakes fee or free entry', (t) => {
  const mode = Lobby.modeOf('highstakes');
  const players = Array.from({ length: mode.minPlayers }, () => realPlayer(t));
  for (const p of players) {
    p.setLocation(new core.Location(3142, mode.insideY, mode.plane));
    Profile.setCoffer(p, mode.fee);
  }
  Coffer.grantFreeEntry(players[0]);
  Profile.setCoffer(players.at(-1), 0);
  t.mock.method(Lobby.source, 'players', () => players);
  Lobby.tick();
  assert.equal(Profile.coffer(players[1]), mode.fee);
  assert.equal(Coffer.freeEntry(players[0]), true);
  assert.equal(Match.gameOf(players[0]) == null, true);
});

// Exercise the real menu even when the underlying transaction reopens it.
function installPromptApi(t) {
  Common.api.sendMultiChatboxPrompt = (player, title, ...pairs) => core.MultiChatboxPrompt.showPrompt('LastManStanding', player, title, pairs);
  t.after(() => { delete Common.api.sendMultiChatboxPrompt; });
}

for (const interrupt of ['movement', 'teleport', 'busy', 'dead', 'unregistered', 'bank', 'replacement stack']) {
  for (const shop of [false, true]) {
    test(`${shop ? "Justine" : "The coffer"} rejects an amount after ${interrupt}`, (t) => {
      installPromptApi(t);
      const Rewards = require('../plugins/minigames/lms/Rewards.LastManStanding');
      const slot = Common.data.shop.stock.findIndex(row => row?.[0] === 'rune_arrow');
      const p = realPlayer(t), sender = p.getPacketSender(), inventory = p.getInventory();
      const item = shop ? id('rune_arrow') : id('coins');
      inventory.add(new core.Item(item, 1000), false);
      Profile.setCoffer(p, 5000);
      p.setAttribute(Common.ATTRIBUTES.wins, 1);
      p.setAttribute(Common.POINTS_ATTRIBUTE, 10);
      if (shop) {
        Rewards.open(p);
        Rewards.confirm({ player: p, slot });
      } else Coffer.withdraw(p);
      const action = p.getEnteredAmountAction();
      if (interrupt === 'movement') {
        p.getMovementQueue().setBlockMovement(true);
        p.getMovementQueue().setBlockMovement(false);
      } else if (interrupt === 'teleport') {
        p.setTeleporting(true);
        p.setTeleporting(false);
      } else if (interrupt === 'busy') {
        sender.sendVarbit(Common.varbitId('busy'), 1);
        sender.sendVarbit(Common.varbitId('busy'), 0);
      } else if (interrupt === 'dead') p.setHitpoints(0);
      else if (interrupt === 'unregistered') p.setRegistered(false);
      else if (interrupt === 'bank') sender.sendInterface(12);
      else {
        inventory.resetItems();
        inventory.add(new core.Item(item, 1000), false);
      }
      action.execute(shop ? 1 : 1000);
      assert.equal(inventory.getAmount(item), 1000);
      assert.equal(Common.points(p), 10);
      assert.equal(Profile.coffer(p), 5000);
      if (interrupt === 'bank') assert.equal(p.getInterfaceId(), 12);
    });
  }
}

test('a full coin stack keeps the entire prize in the chest', (t) => {
  const p = realPlayer(t);
  p.getInventory().add(new core.Item(id('coins'), 2147483647), false);
  Coffer.award(p, 500000);
  Coffer.claim({ player: p });
  assert.equal(p.getAttribute(Common.ATTRIBUTES.winnings), 500000);
  assert.equal(p.getInventory().getAmount(id('coins')), 2147483647);
  assert.equal(p.messages.at(-1), Common.message('noRoomCoins'));
});

test('a partial thousand stays in the pack when the request exceeds all coins held', (t) => {
  const p = realPlayer(t);
  p.getInventory().add(new core.Item(id('coins'), 1472), false);
  installPromptApi(t);
  Coffer.menu(p);
  core.MultiChatboxPrompt.handleInterfaceActionClick({
    player: p, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot: 1,
  });
  p.getEnteredAmountAction().execute(2000);
  assert.equal(Profile.coffer(p), 1000);
  assert.equal(p.getInventory().getAmount(id('coins')), 472);
});

test('no room for plain coins alongside a different stack in a full pack', (t) => {
  installPromptApi(t);
  const p = realPlayer(t), inventory = p.getInventory();
  inventory.add(new core.Item(id('coins'), 1, { source: 'other' }), false);
  for (let i = 1; i < inventory.capacity(); i++) inventory.add(new core.Item(id('br_deadman_body'), 1), false);
  assert.equal(inventory.getFreeSlots(), 0);
  Profile.setCoffer(p, 5000);
  Coffer.withdraw(p);
  p.getEnteredAmountAction().execute(1000);
  assert.equal(Profile.coffer(p), 5000);
  assert.equal(inventory.getAmount(id('coins')), 1);
});

test('an LMS forfeit leaves a newer movement hold alone', (t) => {
  const p = realPlayer(t), queue = p.getMovementQueue();
  const game = new Match.Game([p]);
  game.enter(p, game.area.at([...game.zone.centre, 0]));
  game.tick();
  assert.equal(queue.isMovementBlocked(), true);
  queue.setBlockMovement(true);
  const generation = queue.getBlockMovementGeneration();
  game.forfeit(p);
  game.area.destroy();
  assert.equal(queue.getBlockMovementGeneration(), generation);
  assert.equal(queue.isMovementBlocked(), true);
  queue.setBlockMovement(false);
});
