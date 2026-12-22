// Run after `yarn build`: node --test tests/crafting-assembly.test.cjs
// Items made by using one carried item on another (#8342: a chisel on a fresh crab shell did nothing).
// First, every OSRS Wiki Crafting recipe of that kind (fixtures/crafting-item-on-item-wiki.json) gets an
// answer from some plugin once every plugin loads, unless it is listed below with its reason. Then the
// rules of plugins/skills/crafting/Assembly.Crafting.js, from each product's Wiki page: crab armour and
// its failure, Broodoo shields, the camphor crate, Bryophyta's staff, the accursed sceptre, oil
// lanterns, the strung rabbit foot, blue dye, the narwhal horn knife, sinew and the serpentine helm.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { recipes: WIKI_RECIPES } = require('./fixtures/crafting-item-on-item-wiki.json');

let core, I, next = 3870;
const bots = process.env.DISABLE_PLAYER_BOTS;

// Recipes nothing answers here, and why. The player has started no quest and is not in a bank.
// A quest-gated recipe stays on this list, so the test also checks that its gate holds.
const UNANSWERED = new Map([
  ...['Balloon structure', 'Origami balloon', 'Black balloon', 'Blue balloon', 'Green balloon', 'Orange balloon',
    'Pink balloon', 'Purple balloon', 'Red balloon', 'Yellow balloon']
    .map((name) => [name, 'Enlightened Journey, from its stage (EnlightenedJourney.Quest.js)']),
  ['A container', 'Animal Magnetism, at its stage (Common.AnimalMagnetism.js)'],
  ...['Castle sketch 1', 'Castle sketch 2', 'Castle sketch 3'].map((name) => [name, 'Darkness of Hallowvale, at its stage (Sketches.DarknessOfHallowvale.js)']),
  ...['Blank air rune', 'Blank earth rune', 'Blank fire rune', 'Blank mind rune', 'Blank water rune']
    .map((name) => [name, 'The Slug Menace, at its stage (SlugMenace.Quest.js)']),
  ['Deconstructed onyx', 'Monkey Madness II, at its stage (MonkeyMadnessII.Quest.js)'],
  ['Penguin bongos', 'Cold War, from its start (World.ColdWar.js)'],
  ...['Lunar boots', 'Lunar gloves', 'Lunar legs', 'Lunar torso'].map((name) => [name, "Lunar Diplomacy's clothes task only (LunarDiplomacy.Quest.js)"]),
  ...['Yak-hide armour (legs)', 'Yak-hide armour (top)'].map((name) => [name, 'The Fremennik Isles, from its stage (TheFremennikIsles.Quest.js)']),
  ...['Crab claw', 'Crab helmet', 'Broken crab claw', 'Broken crab shell']
    .map((name) => [name, "Freeing Pirate Pete, from its crab pen (stage 80; Assembly.Crafting.js, tested below)"]),
  ...['Archer icon', 'Berserker icon', 'Seers icon', 'Warrior icon'].map((name) => [name, 'after Desert Treasure II (AncientRingCrafting.plugin.js)']),
  ['Bow string', 'the Spin Flax spell, not an item on an item'],
  ['Molten glass', 'the Superglass Make spell, not an item on an item'],
  ['Fishing Crane#Repaired', 'the crane is an object (FishingCrane.plugin.js)'],
  ['Confliction gauntlets', 'not done: it must be made in a bank, which nothing checks yet'],
  ['Medallion of the Deep', "not done: it needs Sailing's waterlogged journal"],
]);

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = '1';
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => {
  PM.emitServerShutdown({});
  if (bots === undefined) delete process.env.DISABLE_PLAYER_BOTS; else process.env.DISABLE_PLAYER_BOTS = bots;
});

function members(t, value) {
  const saved = core.WorldDefinition.isMembersWorld;
  t.after(() => { core.WorldDefinition.isMembersWorld = saved; });
  core.WorldDefinition.isMembersWorld = () => value;
}

function withRandom(t, value) {
  const saved = Math.random;
  t.after(() => { Math.random = saved; });
  Math.random = () => value;
}

/**
 * A crafter carrying `items` ([id, amount] or id), with every skill at `level` and Crafting at `crafting`, and
 * Freeing Pirate Pete at stage `pirate` (80: Nung has opened the crab pen).
 */
function crafter(t, items, { crafting = 99, level = 99, pirate = 0 } = {}) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername('assembler' + next); p.setRegistered(true);
  p.setLocation(new core.Location(3222, 3218, 0)); p.needsPlacement = false;
  if (pirate) p.setAttribute('recipe-for-disaster:pirate-stage', pirate);
  const skills = p.getSkillManager();
  const xpFor = (lvl) => skills.constructor.EXP_ARRAY[lvl - 1];
  for (const skill of core.Skill.values()) {
    const lvl = skill === core.Skill.CRAFTING ? crafting : level;
    skills.setMaxLevel(skill, lvl, false).setCurrentLevel(skill, lvl, false).setExperience(skill, xpFor(lvl), false);
  }
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); core.TaskManager.cancelTasks(p); });
  for (const entry of items) {
    const [id, amount] = Array.isArray(entry) ? entry : [entry, 1];
    p.getInventory().add(new core.Item(id, amount), true);
  }
  const sent = { menu: null, chat: [], boxes: [], animations: [] };
  t.mock.method(p, 'sendMessage', (text) => sent.chat.push(text));
  const sender = p.getPacketSender();
  t.mock.method(sender, 'sendCreationMenu', (menu) => { sent.menu = menu; return sender; });
  t.mock.method(sender, 'sendTypedMessage', (_type, text) => { sent.chat.push(text); return sender; });
  t.mock.method(p.getDialogueManager(), 'startDialogues', (chain) => sent.boxes.push(chain.getDialogues().get(0).text));
  const perform = p.performAnimation.bind(p);
  t.mock.method(p, 'performAnimation', (animation) => { sent.animations.push(animation.getId()); return perform(animation); });
  const held = (id) => p.getInventory().getAmount(id);
  const xp = () => skills.getExperience(core.Skill.CRAFTING);
  return { p, sent, held, xp };
}

/** Uses the carried `usedId` on the carried `usedWithId`, as the client does. */
function use(p, usedId, usedWithId) {
  const items = p.getInventory().getItems();
  const a = items.findIndex((item) => item?.getId() === usedId);
  const b = items.findIndex((item, slot) => slot !== a && item?.getId() === usedWithId);
  const event = { player: p, usedItem: items[a], usedItemId: usedId, usedItemSlot: a, usedWithItem: items[b], usedWithItemId: usedWithId, usedWithItemSlot: b, handled: false };
  PM.emitItemOnItem(event);
  return event;
}

/** Plays `count` ticks; returns the chat lines of each, with index 0 the click's own tick. */
function ticks(sent, count, already = 0) {
  const byTick = [sent.chat.splice(0)];
  for (let i = 0; i < count; i++) {
    core.TaskManager.process();
    byTick.push(sent.chat.splice(0));
  }
  return byTick.slice(already);
}
const ticksSaying = (byTick, text) => byTick.flatMap((lines, tick) => lines.includes(text) ? [tick] : []);
const gained = (start, now, xp) => assert.equal(now - start, Math.floor(xp * core.GameConstants.EXPERIENCE_MULTIPLIER));

// --- The class: every Wiki recipe made from carried items gets an answer

test('every Wiki Crafting recipe made by using one carried item on another gets an answer, but the listed ones', (t) => {
  members(t, true);
  const unnoted = (ids) => ids.filter((id) => !core.ItemDefinition.forId(id).isNoted());
  const { p, sent } = crafter(t, []);
  const inventory = p.getInventory();
  const unanswered = new Set();
  for (const recipe of WIKI_RECIPES) {
    let answered = false;
    // Each combination of the items' ids (an item name can have several), capped, then every ordered pair.
    let combos = [[]];
    for (const [, , ids] of recipe.items) combos = combos.flatMap((base) => unnoted(ids).slice(0, 4).map((id) => [...base, id])).slice(0, 24);
    for (const combo of combos) {
      for (let a = 0; a < combo.length && !answered; a++) {
        for (let b = 0; b < combo.length && !answered; b++) {
          if (a === b || combo[a] === combo[b]) continue;
          core.TaskManager.cancelTasks(p.getIndex());
          core.TaskManager.cancelTasks(p);
          inventory.resetItems();
          combo.forEach((id, k) => inventory.add(new core.Item(id, Math.max(1, recipe.items[k][1])), false));
          answered = use(p, combo[a], combo[b]).handled;
        }
      }
      if (answered) break;
    }
    sent.chat.length = 0; sent.boxes.length = 0; sent.menu = null;
    if (!answered) unanswered.add(recipe.output);
  }
  core.TaskManager.cancelTasks(p.getIndex());
  core.TaskManager.cancelTasks(p);
  const missing = [...unanswered].filter((name) => !UNANSWERED.has(name));
  assert.deepEqual(missing, [], 'nothing answers these: a plugin is missing them');
  const outputs = new Set(WIKI_RECIPES.map((recipe) => recipe.output));
  for (const name of UNANSWERED.keys()) {
    assert.ok(outputs.has(name), `${name} is not in the fixture`);
    assert.ok(unanswered.has(name), `${name} is answered now: take it off the list`);
  }
});

// --- Crab armour (Wiki: Crab helmet, Crab claw, Broken crab shell; #8342)

test('a chisel on a fresh crab shell makes a crab helmet the tick after, for 32.5 XP, keeping the chisel (#8342)', (t) => {
  members(t, true);
  withRandom(t, 0);
  const { p, sent, held, xp } = crafter(t, [I.CHISEL, I.FRESH_CRAB_SHELL], { crafting: 15, pirate: 80 });
  const start = xp();
  assert.equal(use(p, I.CHISEL, I.FRESH_CRAB_SHELL).handled, true);
  assert.equal(sent.menu, null, 'one shell needs no menu');
  const byTick = ticks(sent, 3);
  assert.deepEqual(ticksSaying(byTick, 'You make a crab helmet.'), [1]);
  assert.equal(held(I.CRAB_HELMET), 1);
  assert.equal(held(I.FRESH_CRAB_SHELL), 0);
  assert.equal(held(I.CHISEL), 1);
  assert.ok(sent.animations.includes(890), 'the chisel animation');
  gained(start, xp(), 32.5);
});

test('a fresh crab claw makes a crab claw, used either way round, and a jeweller\'s chisel will do', (t) => {
  members(t, true);
  withRandom(t, 0);
  const { p, sent, held } = crafter(t, [I.JEWELLERS_CHISEL, I.FRESH_CRAB_CLAW], { crafting: 15, pirate: 80 });
  assert.equal(use(p, I.FRESH_CRAB_CLAW, I.JEWELLERS_CHISEL).handled, true);
  ticks(sent, 1);
  assert.equal(held(I.CRAB_CLAW), 1);
  assert.equal(held(I.JEWELLERS_CHISEL), 1);
});

test('a failed roll breaks the shell or claw and gives no XP; the roll follows the Wiki curve (40/240)', (t) => {
  members(t, true);
  // At level 15 the curve gives (1 + floor(40 * 84/98 + 240 * 14/98 + 0.5)) / 256 = 70/256.
  withRandom(t, 70 / 256);
  const shell = crafter(t, [I.CHISEL, I.FRESH_CRAB_SHELL], { crafting: 15, pirate: 80 });
  const start = shell.xp();
  use(shell.p, I.CHISEL, I.FRESH_CRAB_SHELL);
  assert.deepEqual(ticks(shell.sent, 1)[1], ['You mis-hit the chisel and break the shell.']);
  assert.equal(shell.held(I.BROKEN_CRAB_SHELL), 1);
  assert.equal(shell.held(I.CRAB_HELMET), 0);
  assert.equal(shell.xp(), start);

  Math.random = () => 69.99 / 256;
  const claw = crafter(t, [I.CHISEL, I.FRESH_CRAB_CLAW], { crafting: 15, pirate: 80 });
  use(claw.p, I.CHISEL, I.FRESH_CRAB_CLAW);
  ticks(claw.sent, 1);
  assert.equal(claw.held(I.CRAB_CLAW), 1, 'just under the chance succeeds');

  Math.random = () => 0.999;
  const broken = crafter(t, [I.CHISEL, I.FRESH_CRAB_CLAW], { crafting: 15, pirate: 80 });
  use(broken.p, I.CHISEL, I.FRESH_CRAB_CLAW);
  assert.deepEqual(ticks(broken.sent, 1)[1], ['You mis-hit the chisel and break the claw.']);
  assert.equal(broken.held(I.BROKEN_CRAB_CLAW), 1);
});

test('several shells open the make menu and make one every 3 ticks from the tick after the choice', (t) => {
  members(t, true);
  withRandom(t, 0);
  const { p, sent, held } = crafter(t, [I.CHISEL, I.FRESH_CRAB_SHELL, I.FRESH_CRAB_SHELL, I.FRESH_CRAB_SHELL], { pirate: 80 });
  use(p, I.FRESH_CRAB_SHELL, I.CHISEL);
  assert.ok(sent.menu, 'a menu');
  assert.deepEqual(sent.menu.getItems(), [I.CRAB_HELMET]);
  sent.menu.execute(I.CRAB_HELMET, 3);
  assert.deepEqual(ticksSaying(ticks(sent, 8), 'You make a crab helmet.'), [1, 4, 7]);
  assert.equal(held(I.CRAB_HELMET), 3);
});

test('below level 15 the tick after the click brings the level box and nothing is made', (t) => {
  members(t, true);
  const { p, sent, held } = crafter(t, [I.CHISEL, I.FRESH_CRAB_SHELL], { crafting: 14, pirate: 80 });
  assert.equal(use(p, I.CHISEL, I.FRESH_CRAB_SHELL).handled, true);
  assert.deepEqual(sent.boxes, []);
  ticks(sent, 2);
  assert.deepEqual(sent.boxes, ['You need a Crafting level of 15 to craft this.']);
  assert.equal(held(I.FRESH_CRAB_SHELL), 1);
});

test('free-to-play worlds leave crab armour alone; a preset shell is refused', (t) => {
  members(t, false);
  const free = crafter(t, [I.CHISEL, I.FRESH_CRAB_SHELL], { pirate: 80 });
  assert.equal(use(free.p, I.CHISEL, I.FRESH_CRAB_SHELL).handled, false);

  members(t, true);
  const preset = crafter(t, [I.CHISEL], { pirate: 80 });
  const shell = new core.Item(I.FRESH_CRAB_SHELL, 1);
  shell.setMetaValue(core.Item.PRESET_META, true);
  preset.p.getInventory().add(shell, false);
  use(preset.p, I.CHISEL, I.FRESH_CRAB_SHELL);
  assert.deepEqual(preset.sent.chat, ['Preset items cannot be used for this.']);
  ticks(preset.sent, 2);
  assert.equal(preset.held(I.CRAB_HELMET), 0);
});

test("crab armour waits for Freeing Pirate Pete's crab pen (stage 80) or a freed Pete; before that the chisel does nothing", (t) => {
  // Wiki (Crab helmet, Crab claw): "Partial completion of Freeing Pirate Pete". Fresh crab shell: the partial
  // completion is what opens the Mogre Camp, whose crab pen the shells and claws come from.
  members(t, true);
  withRandom(t, 0);
  const early = crafter(t, [I.CHISEL, I.FRESH_CRAB_SHELL, I.FRESH_CRAB_CLAW], { pirate: 70 });
  assert.equal(use(early.p, I.CHISEL, I.FRESH_CRAB_SHELL).handled, false);
  assert.equal(use(early.p, I.FRESH_CRAB_CLAW, I.CHISEL).handled, false);
  ticks(early.sent, 4);
  assert.deepEqual([early.held(I.FRESH_CRAB_SHELL), early.held(I.FRESH_CRAB_CLAW), early.held(I.CRAB_HELMET), early.held(I.CRAB_CLAW)], [1, 1, 0, 0]);
  assert.deepEqual(early.sent.chat, []);

  const pen = crafter(t, [I.CHISEL, I.FRESH_CRAB_CLAW], { pirate: 80 });
  assert.equal(use(pen.p, I.CHISEL, I.FRESH_CRAB_CLAW).handled, true);
  ticks(pen.sent, 2);
  assert.equal(pen.held(I.CRAB_CLAW), 1);

  const freed = crafter(t, [I.CHISEL, I.FRESH_CRAB_SHELL]);
  freed.p.setAttribute('recipe-for-disaster:rescues', 4);
  assert.equal(use(freed.p, I.CHISEL, I.FRESH_CRAB_SHELL).handled, true);
  ticks(freed.sent, 2);
  assert.equal(freed.held(I.CRAB_HELMET), 1);
});

// --- Other chisel and knife work (Wiki: Serpentine helm, Narwhal horn knife, Sinew)

test('a chisel on a serpentine visage makes the uncharged helm the tick after, for 120 XP at 52 Crafting', (t) => {
  members(t, true);
  const { p, sent, held, xp } = crafter(t, [I.CHISEL, I.SERPENTINE_VISAGE], { crafting: 52 });
  const start = xp();
  use(p, I.SERPENTINE_VISAGE, I.CHISEL);
  assert.deepEqual(ticksSaying(ticks(sent, 2), 'You make a serpentine helm.'), [1]);
  assert.equal(held(I.SERPENTINE_HELM_UNCHARGED_), 1);
  gained(start, xp(), 120);

  const low = crafter(t, [I.CHISEL, I.SERPENTINE_VISAGE], { crafting: 51 });
  use(low.p, I.CHISEL, I.SERPENTINE_VISAGE);
  ticks(low.sent, 1);
  assert.deepEqual(low.sent.boxes, ['You need a Crafting level of 52 to craft this.']);
});

test('a narwhal horn knife is made at once and then cuts sinew from a damaged monkey tail as a knife does', (t) => {
  members(t, true);
  const { p, sent, held, xp } = crafter(t, [I.CHISEL, I.NARWHAL_HORN, I.DAMAGED_MONKEY_TAIL], { crafting: 51 });
  let start = xp();
  use(p, I.CHISEL, I.NARWHAL_HORN);
  assert.deepEqual(sent.chat, ['You make a narwhal horn knife.'], 'at once');
  assert.equal(held(I.NARWHAL_HORN_KNIFE), 1);
  gained(start, xp(), 73);

  start = xp();
  use(p, I.NARWHAL_HORN_KNIFE, I.DAMAGED_MONKEY_TAIL);
  assert.deepEqual(ticksSaying(ticks(sent, 2), 'You make some sinew.'), [1]);
  assert.equal(held(I.SINEW), 1);
  assert.equal(held(I.NARWHAL_HORN_KNIFE), 1);
  gained(start, xp(), 15);

  const knife = crafter(t, [I.KNIFE, I.DAMAGED_MONKEY_TAIL], { crafting: 10 });
  use(knife.p, I.DAMAGED_MONKEY_TAIL, I.KNIFE);
  ticks(knife.sent, 1);
  assert.equal(knife.held(I.SINEW), 1);
});

// --- Pieces with nails (Wiki: Broodoo shield, Camphor crate)

test('a hammer on a tribal mask with 2 snakeskins and 8 nails of any kind makes its Broodoo shield (10) at once', (t) => {
  members(t, true);
  const shields = [[I.TRIBAL_MASK, I.BROODOO_SHIELD_10_, 2410], [I.TRIBAL_MASK_3, I.BROODOO_SHIELD_10__3, 2411], [I.TRIBAL_MASK_5, I.BROODOO_SHIELD_10__5, 2409]];
  for (const [mask, shield, animation] of shields) {
    const { p, sent, held, xp } = crafter(t, [I.HAMMER, mask, [I.SNAKESKIN, 2], [I.IRON_NAILS, 10]], { crafting: 35 });
    const start = xp();
    assert.equal(use(p, I.HAMMER, mask).handled, true);
    assert.deepEqual(sent.chat, ['You make a broodoo shield.']);
    assert.equal(held(shield), 1);
    assert.equal(held(mask), 0);
    assert.equal(held(I.SNAKESKIN), 0);
    assert.equal(held(I.IRON_NAILS), 2);
    assert.equal(held(I.HAMMER), 1);
    assert.ok(sent.animations.includes(animation));
    gained(start, xp(), 100);
  }
});

test('a Broodoo shield short on nails or snakeskin says so; one too low gets the level box', (t) => {
  members(t, true);
  const nails = crafter(t, [I.HAMMER, I.TRIBAL_MASK, [I.SNAKESKIN, 2], [I.BRONZE_NAILS, 7]], { crafting: 35 });
  use(nails.p, I.HAMMER, I.TRIBAL_MASK);
  assert.deepEqual(nails.sent.chat, ['You need 8 nails to make this.']);
  const skin = crafter(t, [I.HAMMER, I.TRIBAL_MASK, I.SNAKESKIN, [I.BRONZE_NAILS, 8]], { crafting: 35 });
  use(skin.p, I.SNAKESKIN, I.TRIBAL_MASK);
  assert.deepEqual(skin.sent.chat, ['You need 2 snakeskin to make this.']);
  const low = crafter(t, [I.HAMMER, I.TRIBAL_MASK, [I.SNAKESKIN, 2], [I.BRONZE_NAILS, 8]], { crafting: 34 });
  use(low.p, I.HAMMER, I.TRIBAL_MASK);
  ticks(low.sent, 1);
  assert.deepEqual(low.sent.boxes, ['You need a Crafting level of 35 to craft this.']);
  assert.equal(low.held(I.BRONZE_NAILS), 8);
});

test('a camphor crate needs a hammer and a chisel, either used on the logs, and 4 adamantite nails', (t) => {
  members(t, true);
  const noChisel = crafter(t, [I.HAMMER, I.CAMPHOR_LOGS, [I.ADAMANTITE_NAILS, 4]], { crafting: 62 });
  use(noChisel.p, I.HAMMER, I.CAMPHOR_LOGS);
  assert.deepEqual(noChisel.sent.chat, ['You need a chisel to make this.']);

  const { p, sent, held, xp } = crafter(t, [I.HAMMER, I.CHISEL, I.CAMPHOR_LOGS, [I.ADAMANTITE_NAILS, 5]], { crafting: 62 });
  const start = xp();
  use(p, I.CHISEL, I.CAMPHOR_LOGS);
  assert.deepEqual(ticksSaying(ticks(sent, 2), 'You make a camphor crate.'), [1]);
  assert.equal(held(I.CAMPHOR_CRATE), 1);
  assert.equal(held(I.ADAMANTITE_NAILS), 1);
  assert.equal(held(I.HAMMER), 1);
  assert.equal(held(I.CHISEL), 1);
  gained(start, xp(), 50);
});

test('a wielded Imcando hammer counts as the hammer', (t) => {
  members(t, true);
  const { p, sent, held } = crafter(t, [I.CHISEL, I.CAMPHOR_LOGS, [I.ADAMANTITE_NAILS, 4]], { crafting: 62 });
  p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.IMCANDO_HAMMER, 1));
  use(p, I.CHISEL, I.CAMPHOR_LOGS);
  ticks(sent, 1);
  assert.equal(held(I.CAMPHOR_CRATE), 1);
});

// --- Two items put together (Wiki: Bryophyta's staff, Accursed sceptre, Oil lantern, Strung rabbit foot)

test("Bryophyta's essence and a battlestaff, either way round, make the uncharged staff at 62 Crafting for no XP", (t) => {
  members(t, true);
  const { p, sent, held, xp } = crafter(t, [I.BATTLESTAFF, I.BRYOPHYTAS_ESSENCE], { crafting: 62 });
  const start = xp();
  use(p, I.BATTLESTAFF, I.BRYOPHYTAS_ESSENCE);
  assert.deepEqual(ticksSaying(ticks(sent, 2), "You make Bryophyta's staff."), [1]);
  assert.equal(held(I.BRYOPHYTAS_STAFF_UNCHARGED_), 1);
  assert.equal(held(I.BATTLESTAFF), 0);
  assert.equal(xp(), start);
});

test("the Skull of Vet'ion on Thammaron's sceptre (u) or (au) makes the accursed sceptre of the same form at 85", (t) => {
  members(t, true);
  for (const [sceptre, accursed] of [[I.THAMMARONS_SCEPTRE_U_, I.ACCURSED_SCEPTRE_U_], [I.THAMMARONS_SCEPTRE_AU_, I.ACCURSED_SCEPTRE_AU_]]) {
    const { p, sent, held } = crafter(t, [sceptre, I.SKULL_OF_VETION], { crafting: 85 });
    use(p, I.SKULL_OF_VETION, sceptre);
    assert.deepEqual(ticksSaying(ticks(sent, 2), 'You make an accursed sceptre.'), [1]);
    assert.equal(held(accursed), 1);
    assert.equal(held(I.SKULL_OF_VETION), 0);
  }
  const low = crafter(t, [I.THAMMARONS_SCEPTRE_U_, I.SKULL_OF_VETION], { crafting: 84 });
  use(low.p, I.THAMMARONS_SCEPTRE_U_, I.SKULL_OF_VETION);
  ticks(low.sent, 1);
  assert.deepEqual(low.sent.boxes, ['You need a Crafting level of 85 to craft this.']);
});

test('an oil lantern frame with an oil lamp or an empty one makes that lantern for 50 XP at 26 Crafting', (t) => {
  members(t, true);
  for (const [lamp, lantern, line] of [[I.OIL_LAMP, I.OIL_LANTERN, 'You make an oil lantern.'], [I.EMPTY_OIL_LAMP, I.EMPTY_OIL_LANTERN, 'You make an empty oil lantern.']]) {
    const { p, sent, held, xp } = crafter(t, [I.OIL_LANTERN_FRAME, lamp], { crafting: 26 });
    const start = xp();
    use(p, lamp, I.OIL_LANTERN_FRAME);
    assert.deepEqual(ticksSaying(ticks(sent, 2), line), [1]);
    assert.equal(held(lantern), 1);
    gained(start, xp(), 50);
  }
});

test('a ball of wool on a rabbit foot makes a strung rabbit foot at 37 Crafting for 4 XP', (t) => {
  members(t, true);
  const { p, sent, held, xp } = crafter(t, [I.BALL_OF_WOOL, I.RABBIT_FOOT], { crafting: 37 });
  const start = xp();
  use(p, I.BALL_OF_WOOL, I.RABBIT_FOOT);
  assert.deepEqual(ticksSaying(ticks(sent, 2), 'You put some string on your rabbit foot.'), [1]);
  assert.equal(held(I.STRUNG_RABBIT_FOOT), 1);
  gained(start, xp(), 4);
});

// --- Blue dye (Wiki: Blue wizard robe, Blue wizard hat)

test('blue dye on a black robe or a wizard hat dyes it blue at once for 2.5 XP, on free-to-play worlds too', (t) => {
  members(t, false);
  for (const [clothing, dyed, line] of [[I.BLACK_ROBE, I.BLUE_WIZARD_ROBE, 'You dye the robe blue.'], [I.WIZARD_HAT, I.BLUE_WIZARD_HAT, 'You dye the hat blue.']]) {
    const { p, sent, held, xp } = crafter(t, [I.BLUE_DYE, clothing], { crafting: 1 });
    const start = xp();
    assert.equal(use(p, I.BLUE_DYE, clothing).handled, true);
    assert.deepEqual(sent.chat, [line]);
    assert.equal(held(dyed), 1);
    assert.equal(held(I.BLUE_DYE), 0);
    assert.equal(held(clothing), 0);
    gained(start, xp(), 2.5);
  }
});
