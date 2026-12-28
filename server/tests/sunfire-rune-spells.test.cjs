// Run after `yarn build`: node --test tests/sunfire-rune-spells.test.cjs
//
// What sunfire runes do once made (Wiki: Sunfire rune). They "will count as Fire Runes when casting spells - but whenever you
// consume one, that spell will gain a 10% minimum hit" (Update: Varlamore: Part One - Overview); an endless source of fire
// runes doesn't spare them from an offensive fire spell. A tenth of the maximum before the tome of fire, rounded down
// (Wiki: Maximum magic hit). 100 of them make a burnt page a searing page (Wiki: Searing page).
// Real clicks, every plugin loaded, each tick in the server's order: tasks, the target, then the player.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("sunfire-rune-spells");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const Pouch = require("../plugins/items/runepouch/Common.RunePouch");
const Tomes = require("../plugins/items/elementaltomes/Common.ElementalTomes");

const FIELD = [3253, 3270];
const WILDERNESS = [3100, 3600];
const COW = 2790;
const INVENTORY = 149;
let core, realProcessCycle, cycle = 1000, next = 1;
/** The last bounds of a player's spell once every plugin has had its say. */
let bounds = null;
/** The fire runes the last cast had from a staff or tome, once every plugin has had its say. */
let supplied = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const at of [FIELD, WILDERNESS]) core.RegionManager.loadMapFiles(...at);
  PM.emitServerStartup({});
  const api = PM.createApi("SunfireRuneSpellsTest");
  api.onCustomEvent("combat:magic-hit-bounds", (request) => { if (request.attacker?.isPlayer?.()) bounds = request; });
  api.onCustomEvent("magic:spell-cost", ({ covered }) => {
    supplied = (covered ?? []).reduce((sum, item) => sum + (item.getId() === I.FIRE_RUNE ? item.getAmount() : 0), 0);
  });
  api.onCombatHitRoll((event) => { if (event.attacker?.isPlayer?.()) event.forceAccurate = true; });
  realProcessCycle = core.World.getProcessCycle;
  core.World.getProcessCycle = () => cycle;
});
after(() => {
  if (realProcessCycle) core.World.getProcessCycle = realProcessCycle;
  PM.emitServerShutdown({});
});

function actor(t, runes, { weapon, shield, magicDamage = 0, at = FIELD } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername("sunqa" + next++);
  p.setLocation(new core.Location(at[0], at[1], 0));
  p.setNeedsPlacement(false);
  assert.ok(core.World.getPlayers().add(p), "the player is in the world");
  p.setRegistered(true);
  for (const skill of [core.Skill.MAGIC, core.Skill.HITPOINTS, core.Skill.DEFENCE]) p.getSkillManager().setMaxLevel(skill, 99).setCurrentLevel(skill, 99, true);
  p.setSpellbook(core.MagicSpellbook.NORMAL);
  p.setAutoRetaliate(false); // a punch back would count towards the spell's damage
  for (const [id, amount] of runes) p.getInventory().add(new core.Item(id, amount), false);
  if (weapon) p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(weapon, 1));
  if (shield) p.getEquipment().setItem(core.Equipment.SHIELD_SLOT, shield);
  core.WeaponInterfaceManager.assign(p);
  core.BonusManager.update(p);
  p.getBonusManager().getOtherBonus()[core.BonusManager.MAGIC_STRENGTH] = magicDamage;
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (text) => { messages.push(text); return p.getPacketSender(); });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    p.setRegistered(false);
  });
  const npc = new core.NPC(COW, new core.Location(at[0] + 1, at[1], 0));
  core.World.getNpcs().add(npc);
  npc.setHitpoints(100000);
  t.after(() => core.World.getNpcs().remove(npc));
  return { p, c, npc, messages, has: (id) => p.getInventory().getAmount(id) };
}

async function tick(f, packet) {
  core.TaskManager.process();
  for (const mobile of [f.p, f.npc]) mobile.setNeedsPlacement(false); // the client update does this
  cycle++;
  f.npc.process();
  if (packet) {
    await f.c.dispatch([packet]);
    f.c.processTurnPackets();
  }
  f.p.process();
}
/** Casts `name` on the cow and waits out its cooldown; what the hit took off the cow. */
async function cast(f, name) {
  const spell = core.CacheDefinitions.getSpellByName(name);
  const hitpoints = f.npc.getHitpoints();
  bounds = null;
  await tick(f, { type: "spell_on_npc", targetIndex: f.npc.getIndex(), spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId });
  for (let i = 0; i < 7; i++) await tick(f);
  return hitpoints - f.npc.getHitpoints();
}
const amounts = (f, ...ids) => ids.map(f.has);
/** Fire Blast: 4 air, 5 fire, 1 death. Fire Surge: 7 air, 10 fire, 1 wrath. */
const BLAST = [[I.AIR_RUNE, 400], [I.DEATH_RUNE, 100]];

test("they pay for fire runes before plain ones, and the spell hits a tenth of its maximum at least", async (t) => {
  const f = actor(t, [...BLAST, [I.FIRE_RUNE, 100], [I.SUNFIRE_RUNE, 100]]);
  await cast(f, "Fire Blast");
  assert.deepEqual(amounts(f, I.SUNFIRE_RUNE, I.FIRE_RUNE, I.AIR_RUNE, I.DEATH_RUNE), [95, 100, 396, 99]);
  assert.ok(bounds.maxHit >= 10);
  assert.equal(bounds.minHit, Math.floor(bounds.maxHit / 10));
});

test("without them the same spell has no minimum", async (t) => {
  const f = actor(t, [...BLAST, [I.FIRE_RUNE, 100]]);
  await cast(f, "Fire Blast");
  assert.equal(f.has(I.FIRE_RUNE), 95);
  assert.equal(bounds.minHit, 0);
});

test("no hit of 25 casts falls under the minimum", async (t) => {
  const f = actor(t, [...BLAST, [I.SUNFIRE_RUNE, 500]], { magicDamage: 200 });
  const dealt = [];
  for (let i = 0; i < 25; i++) dealt.push(await cast(f, "Fire Blast"));
  assert.ok(bounds.minHit >= 4, `a minimum worth testing: ${bounds.minHit}`);
  assert.ok(Math.min(...dealt) >= bounds.minHit, `${bounds.minHit}..${bounds.maxHit}: ${dealt.join(" ")}`);
  assert.ok(Math.max(...dealt) <= bounds.maxHit);
  assert.equal(f.has(I.SUNFIRE_RUNE), 500 - 25 * 5);
});

test("one is enough: plain fire runes make up the rest and the cast still gains it", async (t) => {
  const f = actor(t, [...BLAST, [I.FIRE_RUNE, 10], [I.SUNFIRE_RUNE, 1]]);
  await cast(f, "Fire Blast");
  assert.deepEqual(amounts(f, I.SUNFIRE_RUNE, I.FIRE_RUNE), [0, 6]);
  assert.ok(bounds.minHit > 0);
  await cast(f, "Fire Blast");
  assert.equal(f.has(I.FIRE_RUNE), 1);
  assert.equal(bounds.minHit, 0, "none left: the next cast has no minimum");
});

test("with an endless source of fire runes they are still spent, and still give the minimum", async (t) => {
  const f = actor(t, [...BLAST, [I.SUNFIRE_RUNE, 7]], { weapon: I.STAFF_OF_FIRE });
  await cast(f, "Fire Blast");
  assert.deepEqual([f.has(I.SUNFIRE_RUNE), supplied], [2, 0]);
  assert.ok(bounds.minHit > 0);
  await cast(f, "Fire Blast");
  assert.deepEqual([f.has(I.SUNFIRE_RUNE), supplied], [0, 3], "the last two, the staff the other three");
  assert.ok(bounds.minHit > 0);
  await cast(f, "Fire Blast");
  assert.deepEqual([f.has(I.DEATH_RUNE), supplied, bounds.minHit], [97, 5, 0], "the staff alone");
});

test("a blighted surge sack pays the whole cast: no sunfire runes, with a staff of fire or without", async (t) => {
  for (const weapon of [undefined, I.STAFF_OF_FIRE]) {
    const f = actor(t, [[I.BLIGHTED_SURGE_SACK, 5], [I.SUNFIRE_RUNE, 50]], { weapon, at: WILDERNESS });
    await cast(f, "Fire Wave");
    assert.deepEqual([...amounts(f, I.BLIGHTED_SURGE_SACK, I.SUNFIRE_RUNE), supplied, bounds.minHit], [4, 50, 0, 0]);
  }
});

test("a staff's fire runes for another kind of spell spend none, and lava runes still go first", async (t) => {
  const { MagicOnItemPacketListener } = require("../dist/net/packet/impl/MagicOnItemPacketListener");
  const f = actor(t, [[I.SUNFIRE_RUNE, 20], [I.LAVA_RUNE, 2], [I.NATURE_RUNE, 1]]);
  const alchemy = [new core.Item(I.NATURE_RUNE, 1), new core.Item(I.FIRE_RUNE, 5)];
  const costs = () => new MagicOnItemPacketListener().runeCosts(f.p, 1178, alchemy).map((item) => [item.getId(), item.getAmount()]);
  assert.deepEqual(costs(), [[I.NATURE_RUNE, 1], [I.LAVA_RUNE, 2], [I.SUNFIRE_RUNE, 3]]);
  f.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.STAFF_OF_FIRE, 1));
  assert.deepEqual(costs(), [[I.NATURE_RUNE, 1]]);
});

test("a spell of another element spends them for its fire runes, but gains no minimum", async (t) => {
  const f = actor(t, [[I.AIR_RUNE, 100], [I.CHAOS_RUNE, 100], [I.DEATH_RUNE, 100], [I.SUNFIRE_RUNE, 10]], { magicDamage: 200 });
  await cast(f, "Wind Blast");
  assert.deepEqual([f.has(I.SUNFIRE_RUNE), f.has(I.DEATH_RUNE), bounds.minHit], [10, 99, 0], "Wind Blast has no fire runes");
  f.p.setSpellbook(core.MagicSpellbook.ANCIENT);
  await cast(f, "Smoke Rush");
  assert.deepEqual([f.has(I.SUNFIRE_RUNE), f.has(I.CHAOS_RUNE), bounds.minHit], [9, 98, 0], "Smoke Rush: 1 air, 1 fire, 2 chaos, 2 death");
  assert.ok(bounds.maxHit >= 10);
});

test("those in the rune pouch are spent as well", async (t) => {
  const f = actor(t, [...BLAST, [I.RUNE_POUCH, 1], [I.FIRE_RUNE, 100]]);
  assert.ok(Pouch.isRune(I.SUNFIRE_RUNE), "the cache lets it in the pouch");
  Pouch.store(f.p, I.SUNFIRE_RUNE, 10);
  await cast(f, "Fire Blast");
  assert.deepEqual([Pouch.amountOf(f.p, I.SUNFIRE_RUNE), f.has(I.FIRE_RUNE)], [5, 100]);
  assert.ok(bounds.minHit > 0);
});

test("a cast whose runes the weapon saved consumed none, so it has no minimum", async (t) => {
  const f = actor(t, [...BLAST, [I.SUNFIRE_RUNE, 10]], { weapon: I.KODAI_WAND });
  const random = t.mock.method(Math, "random", () => 0);
  await cast(f, "Fire Blast");
  assert.deepEqual([f.has(I.SUNFIRE_RUNE), f.has(I.DEATH_RUNE), bounds.minHit], [10, 100, 0]);
  random.mock.mockImplementation(() => 0.99);
  await cast(f, "Fire Blast");
  assert.deepEqual([f.has(I.SUNFIRE_RUNE), f.has(I.DEATH_RUNE)], [5, 99]);
  assert.ok(bounds.minHit > 0);
});

test("with a tome of fire the minimum is a tenth of the maximum before its boost", async (t) => {
  const book = new core.Item(I.TOME_OF_FIRE_EMPTY_);
  const definition = Tomes.getDefinition(book.getId());
  Tomes.set(book, definition, 100, definition.pageId);
  const f = actor(t, [...BLAST, [I.SUNFIRE_RUNE, 50]], { shield: book });
  // Tried over a range, so that some maximum has another tenth before the boost than after it.
  const seen = [];
  for (let magicDamage = 0; magicDamage <= 200; magicDamage += 25) {
    f.p.getBonusManager().getOtherBonus()[core.BonusManager.MAGIC_STRENGTH] = magicDamage;
    await cast(f, "Fire Blast");
    assert.equal(bounds.maxHit, Math.floor(bounds.beforeTome * 1.1));
    seen.push([bounds.minHit, Math.floor(bounds.beforeTome / 10), Math.floor(bounds.maxHit / 10)]);
  }
  for (const [minimum, before] of seen) assert.equal(minimum, before);
  assert.ok(seen.some(([, before, after]) => before !== after), JSON.stringify(seen));
});

const combine = async (f, used, target) => {
  const slot = (id) => f.p.getInventory().getSlotForItemId(id);
  await tick(f, { type: "inventory_use_on", slot: slot(used), itemId: used, widgetId: INVENTORY << 16,
    target: { kind: "inventory", slot: slot(target), itemId: target } });
};

test("100 of them make a burnt page a searing page, whichever is used on the other", async (t) => {
  const f = actor(t, [[I.SUNFIRE_RUNE, 250], [I.BURNT_PAGE, 3]]);
  await combine(f, I.SUNFIRE_RUNE, I.BURNT_PAGE);
  assert.deepEqual(amounts(f, I.SUNFIRE_RUNE, I.BURNT_PAGE, I.SEARING_PAGE), [150, 2, 1]);
  await combine(f, I.BURNT_PAGE, I.SUNFIRE_RUNE);
  assert.deepEqual(amounts(f, I.SUNFIRE_RUNE, I.BURNT_PAGE, I.SEARING_PAGE), [50, 1, 2]);
  assert.deepEqual(f.messages, []);
  await combine(f, I.SUNFIRE_RUNE, I.BURNT_PAGE);
  assert.deepEqual(amounts(f, I.SUNFIRE_RUNE, I.BURNT_PAGE, I.SEARING_PAGE), [50, 1, 2]);
  assert.deepEqual(f.messages, ["You need 100 sunfire runes to make a searing page."]);
});

test("a full inventory makes the page when a stack ends, and refuses when neither does", async (t) => {
  const fill = (f) => { while (f.p.getInventory().getFreeSlots() > 0) f.p.getInventory().add(new core.Item(I.LOBSTER, 1), false); };
  const last = actor(t, [[I.SUNFIRE_RUNE, 100], [I.BURNT_PAGE, 5]]);
  fill(last);
  await combine(last, I.SUNFIRE_RUNE, I.BURNT_PAGE);
  assert.deepEqual(amounts(last, I.SUNFIRE_RUNE, I.BURNT_PAGE, I.SEARING_PAGE), [0, 4, 1]);
  const none = actor(t, [[I.SUNFIRE_RUNE, 101], [I.BURNT_PAGE, 5]]);
  fill(none);
  await combine(none, I.SUNFIRE_RUNE, I.BURNT_PAGE);
  assert.deepEqual(amounts(none, I.SUNFIRE_RUNE, I.BURNT_PAGE, I.SEARING_PAGE), [101, 5, 0]);
});

test("a preset loadout's runes or page never make a real one", async (t) => {
  for (const preset of [I.SUNFIRE_RUNE, I.BURNT_PAGE]) {
    const f = actor(t, [[I.SUNFIRE_RUNE, 200], [I.BURNT_PAGE, 5]]);
    for (const item of f.p.getInventory().getItems()) if (item?.getId() === preset) item.setMetaValue(core.Item.PRESET_META, true);
    await combine(f, I.SUNFIRE_RUNE, I.BURNT_PAGE);
    assert.deepEqual(amounts(f, I.SUNFIRE_RUNE, I.BURNT_PAGE, I.SEARING_PAGE), [200, 5, 0]);
  }
});
