const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const Potions = require('../plugins/items/Potions.plugin');
const custom = new Map(), persisted = new Map();
const questLogins = [], worldSpawns = [];
let core, drink, brew, variant;
const STAGE = 'quest.one_small_favour.stage';
// Live's varp 416 (OneSmallFavour.bin): 75 Sanfew asked, 80 on "Yep, it's a deal." before his recipe (t3164), 84 the tea
// brewed (t3208), 86 the tea handed to Bleemadge.
const ASKED = 75, DEAL = 80, BREWED = 84;
function emit(name, event) { for (const handler of custom.get(name) ?? []) handler(event); }
function api(kind) {
  return new Proxy({ core,
    persistAttribute(key, value) { persisted.set(key, value); },
    onPlayerLogin(handler) { if (kind === 'quest') questLogins.push(handler); },
    spawnNpc(definition) { worldSpawns.push(definition); },
    onCustomEvent(name, handler) { custom.set(name, [...custom.get(name) ?? [], handler]); },
    emitCustomEvent: emit,
    onItemFirstAction(handler) { if (kind === 'potions') drink = handler; },
    onItemOnItem(handler) { if (kind === 'quest') brew = handler; },
    onNpcDialogueVariant(handler) { if (kind === 'quest') variant = handler; },
  }, { get: (object, key) => object[key] ?? (() => {}) });
}
before(async () => {
  await CachePipeline.initialize(process.cwd());
  core = PluginManager.getCoreApi();
  Potions.register(api('potions'));
  require('../plugins/quests/quests/OneSmallFavour.Quest')(api('quest'));
});
function player(t, stage = DEAL, herblore = 18) {
  const p = new Player(null), messages = [];
  p.setAttribute(STAGE, stage); p.setPoisonDamage(0); p.setRunEnergy(50);
  const sender = new Proxy({}, { get: () => () => sender });
  t.mock.method(p, 'getPacketSender', () => sender);
  t.mock.method(p, 'sendMessage', message => messages.push(message));
  p.getSkillManager().setCurrentLevel(core.Skill.HERBLORE, herblore, false);
  p.getSkillManager().setMaxLevel(core.Skill.HERBLORE, herblore);
  return { p, messages, put(id, slot = 0, amount = 1) { p.getInventory().setItem(slot, new core.Item(id, amount)); } };
}
function deal(p, changes = {}) {
  emit('npc-dialogue:choice', { player: p, npcId: core.NpcIdentifiers.SANFEW, pages: [{ page: 'One Small Favour' }],
    option: "Yep, it's a deal.", ...changes });
}
function ingredients(f) {
  for (const [slot, key, amount] of [[0, 'HARRALANDER', 1], [1, 'GUAM_LEAF', 2], [2, 'MARRENTILL', 1], [3, 'CUP_OF_HOT_WATER', 1]]) {
    f.put(core.ItemIdentifiers[key], slot, amount);
  }
}
function make(p) {
  // t3208: a guam leaf on the cup of hot water, the other herbs held.
  const event = { player: p, usedItemId: core.ItemIdentifiers.GUAM_LEAF,
    usedWithItemId: core.ItemIdentifiers.CUP_OF_HOT_WATER, handled: false };
  brew(event); return event;
}
test('all tea doses are refused before Sanfew tells the recipe, without consumption or a drink cooldown', t => {
  for (const stage of [0, 5, 70, ASKED]) for (const dose of [1, 2, 3, 4]) {
    const f = player(t, stage), id = core.ItemIdentifiers[`GUTHIX_REST_${dose}_`]; f.put(id);
    drink({ player: f.p, itemId: id, slot: 0 });
    assert.equal(f.p.getInventory().getItems()[0].getId(), id);
    assert.equal(f.p.getTimers().has(core.TimerKey.POTION), false);
    assert.match(f.messages.join(' '), /Sanfew/);
  }
});
test("Sanfew's deal sets 80 on the pick (t3164) and unlocks every dose", t => {
  for (const dose of [1, 2, 3, 4]) {
    const f = player(t, ASKED); deal(f.p); assert.equal(f.p.getAttribute(STAGE), DEAL);
    const id = core.ItemIdentifiers[`GUTHIX_REST_${dose}_`]; f.put(id);
    drink({ player: f.p, itemId: id, slot: 0 });
    assert.equal(f.p.getInventory().getItems()[0].getId(), Potions._test.findPotionEntry(id).replacementId);
  }
});
test('the deal only moves the stage from Sanfew, on his favour page, at 75', t => {
  for (const changes of [{ npcId: core.NpcIdentifiers.AGGIE }, { pages: [{ page: 'Druidic Ritual' }] }]) {
    const f = player(t, ASKED); deal(f.p, changes); assert.equal(f.p.getAttribute(STAGE), ASKED);
  }
  const early = player(t, 70); deal(early.p); assert.equal(early.p.getAttribute(STAGE), 70);
});
test('purchased tea cannot bypass Sanfew by advancing through Bleemadge', t => {
  const f = player(t, ASKED); f.put(core.ItemIdentifiers.GUTHIX_REST_4_);
  const npcId = core.NpcIdentifiers.CAPTAIN_BLEEMADGE;
  assert.ok(Number.isInteger(npcId));
  assert.equal(variant({ player: f.p, npcId }), null);
  emit('npc-dialogue:action', { player: f.p, npcId, stepId: '30_mgi', pages: [{ page: 'One Small Favour' }] });
  emit('npc-dialogue:choice', { player: f.p, npcId, option: "Ok, I'll go and get you some T.R.A.S.H.", pages: [{ page: 'One Small Favour' }] });
  assert.equal(f.p.getAttribute(STAGE), ASKED);
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.GUTHIX_REST_4_), 1);
  deal(f.p);
  assert.match(variant({ player: f.p, npcId }), /giving-bleemadge-the-tea/);
  // The hand-over box (AL3iNH) takes the tea as it is continued, with 86 (t3297); the cup goes too.
  const box = { player: f.p, npcId, stepId: 'AL3iNH', kind: 'message', text: 'You hand over the cup of herbal tea.', pages: [{ page: 'One Small Favour' }] };
  emit('npc-dialogue:action', box);
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.GUTHIX_REST_4_), 1);
  box.after();
  emit('npc-dialogue:action', { player: f.p, npcId, stepId: '30_mgi', pages: [{ page: 'One Small Favour' }] });
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.GUTHIX_REST_4_), 0);
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.EMPTY_CUP), 0);
  assert.equal(f.p.getAttribute(STAGE), 86);
});
test('later quest stages keep the drinking unlock, with no Herblore drinking gate', t => {
  for (const stage of [DEAL, BREWED, 86, 200, 280, 285]) {
    const f = player(t, stage, 1);
    const id = core.ItemIdentifiers.GUTHIX_REST_4_; f.put(id);
    drink({ player: f.p, itemId: id, slot: 0 });
    assert.equal(f.p.getInventory().getItems()[0].getId(), core.ItemIdentifiers.GUTHIX_REST_3_);
  }
});
test('brewing before the recipe preserves all ingredients', t => {
  const f = player(t, 5); ingredients(f);
  const ids = f.p.getInventory().getItems().map(item => [item.getId(), item.getAmount()]);
  make(f.p);
  assert.deepEqual(f.p.getInventory().getItems().map(item => [item.getId(), item.getAmount()]), ids);
  assert.match(f.messages.join(' '), /Sanfew/);
});
// Wiki (Guthix rest): before starting One Small Favour, "You have no idea what effect this would have."
test('brewing before starting One Small Favour gives the Wiki line and keeps the ingredients', t => {
  const f = player(t, 0); ingredients(f);
  const ids = f.p.getInventory().getItems().map(item => [item.getId(), item.getAmount()]);
  make(f.p);
  assert.deepEqual(f.p.getInventory().getItems().map(item => [item.getId(), item.getAmount()]), ids);
  assert.ok(f.messages.includes('You have no idea what effect this would have.'), f.messages.join(' | '));
});
test('brewing needs level eighteen; at 80 it makes the three-dose tea from all four herbs and sets 84 (t3208)', t => {
  const low = player(t, DEAL, 17); ingredients(low); make(low.p);
  assert.equal(low.p.getInventory().getAmount(core.ItemIdentifiers.HARRALANDER), 1);
  assert.match(low.messages.join(' '), /18 Herblore/);
  const ready = player(t, DEAL); ingredients(ready);
  const before = ready.p.getSkillManager().getExperience(core.Skill.HERBLORE);
  make(ready.p);
  assert.equal(ready.p.getInventory().getAmount(core.ItemIdentifiers.GUTHIX_REST_3_), 1);
  for (const key of ['HARRALANDER', 'GUAM_LEAF', 'MARRENTILL', 'CUP_OF_HOT_WATER']) {
    assert.equal(ready.p.getInventory().getAmount(core.ItemIdentifiers[key]), 0, key);
  }
  assert.equal(ready.p.getSkillManager().getExperience(core.Skill.HERBLORE) - before, 59);
  assert.ok(ready.messages.includes('You make some Guthix Rest Tea.'));
  assert.equal(ready.p.getAttribute(STAGE), BREWED);
});
test('unrelated drinks stay usable and an existing drink restriction still wins', t => {
  const f = player(t, 0); f.put(core.ItemIdentifiers.ENERGY_POTION_4_);
  drink({ player: f.p, itemId: core.ItemIdentifiers.ENERGY_POTION_4_, slot: 0 });
  assert.equal(f.p.getInventory().getItems()[0].getId(), core.ItemIdentifiers.ENERGY_POTION_3_);
  const denied = player(t, 86); denied.put(core.ItemIdentifiers.GUTHIX_REST_4_);
  denied.p.getTimers().extendOrRegister(core.TimerKey.POTION, 3);
  drink({ player: denied.p, itemId: core.ItemIdentifiers.GUTHIX_REST_4_, slot: 0 });
  assert.equal(denied.p.getInventory().getItems()[0].getId(), core.ItemIdentifiers.GUTHIX_REST_4_);
});

test('One Small Favour logins reuse the canonical Cromperty spawn instead of adding a second wizard (#2892)', t => {
  const root = core.CacheDefinitions.getNpcId('ardounge_wizard');
  const records = require('../data/definitions/npc-spawns.json').filter(row =>
    row.id === root || [core.NpcIdentifiers.WIZARD_CROMPERTY, core.NpcIdentifiers.WIZARD_CROMPERTY_2].includes(row.id));
  assert.equal(records.length, 1, 'the canonical spawn is already supplied by npc-spawns');
  assert.equal(records[0].id, root, 'preserve the diary-dependent parent NPC');
  const f = player(t, 0);
  questLogins.forEach(handler => handler({ player: f.p }));
  questLogins.forEach(handler => handler({ player: f.p }));
  assert.equal(worldSpawns.some(row => [root, ...core.CacheDefinitions.getNpc(root).transforms].includes(row.id)), false);
  // Gnormadium (1359) and Bleemadge (6090) are npc-spawns.json's multinpc parents too: the quest adds no copy of either.
  assert.deepEqual(worldSpawns.map(row => row.id), [], 'no quest NPC is spawned beside its npc-spawns.json entry');
  const spawned = require('../data/definitions/npc-spawns.json').map(row => row.id);
  assert.ok(spawned.includes(1359) && spawned.includes(6090));
});
test('the surviving parent resolves both diary forms into the existing Cromperty favour dialogue', t => {
  const root = core.CacheDefinitions.getNpcId('ardounge_wizard');
  const npc = core.NPC.create(root, new core.Location(2683, 3326));
  for (const reward of [0, 1]) {
    const f = player(t, 100);
    t.mock.method(f.p, 'getPacketSender', () => ({ getVarp: () => reward, getVarbit: () => reward }));
    const npcId = npc.getContentId(f.p);
    assert.equal(npcId, core.CacheDefinitions.getNpc(root).transforms[reward]);
    assert.equal(npc.getCurrentDefinition(f.p).getName(), 'Wizard Cromperty');
    assert.match(variant({ player: f.p, npcId }), /asking-wizard-cromperty-for-a-spell$/);
    f.p.setAttribute(STAGE, 140);
    f.put(core.ItemIdentifiers.IRON_OXIDE);
    assert.match(variant({ player: f.p, npcId }), /wizard-cromperty-with-the-iron-oxide$/);
    assert.equal(npc.getRealId(), root);
  }
});
