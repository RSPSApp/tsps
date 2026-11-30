// Mage Arena II's Enchanted symbol and followers (issue #3701). Run after `yarn build`:
// node --test tests/mage-arena-ii.test.cjs
// Every plugin is loaded through the real PluginManager; real Players, NPCs, hits and tasks. Only the network is stubbed.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test, afterEach } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { OptionDialogue } = require("../dist/game/model/dialogues/entries/impl/OptionDialogue");

const core = PluginManager.getCoreApi();
const Items = core.ItemIdentifiers;
let MageArenaII;
let symbol;
let followers;
const WILDERNESS = [3200, 3880];
const BANK = [2539, 4712];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  await PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  // What GameBuilder does after loading: plugins that read the core API in onServerStartup need it before any hook runs.
  PluginManager.emitServerStartup({ timestamp: Date.now() });
  MageArenaII = require("../plugins/minigames/magearena/MageArenaII.MageArena");
  ({ symbol, followers } = require("../plugins/minigames/MageArena.plugin")._test);
});

afterEach(() => {
  for (const [npc, state] of [...followers.active]) followers.dismiss(npc, state);
});

function makePlayer({ at = WILDERNESS, stage = MageArenaII.STAGE.HUNTING, components = 0, inventory = [Items.ENCHANTED_SYMBOL] } = {}) {
  const player = new Player(null);
  player.getSession = () => ({ sendClientPacket: () => true });
  player.setUsername("ma2 tester");
  player.setRegistered(true);
  player.messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (message) => { player.messages.push(message); return send(message); };
  player.setLocation(new core.Location(at[0], at[1], 0));
  MageArenaII.setStage(player, stage);
  MageArenaII.setComponents(player, components);
  for (const id of inventory) player.getInventory().adds(id, 1);
  return player;
}

function activate(player) {
  return symbol.activate({ player, itemId: Items.ENCHANTED_SYMBOL });
}

function menu(player) {
  const current = player.getDialogueManager().getCurrent();
  return current instanceof OptionDialogue ? current.getOptions() : null;
}

function pick(player, option) {
  const options = menu(player);
  player.getDialogueManager().handleOption(options.indexOf(option) + 1);
}

/** The Wiki point (3335, 3902), where the recorded Justiciar appeared. */
const OPEN_POINT = [3335, 3902];

/** Puts the follower's point at OPEN_POINT and stands the player `distance` tiles south of it. */
function placeFollower(player, key, distance) {
  symbol.rotate(player);
  player.getAttribute(symbol.LOCATIONS_ATTRIBUTE)[key] = [...OPEN_POINT];
  player.setLocation(new core.Location(OPEN_POINT[0], OPEN_POINT[1] - distance, 0));
  return OPEN_POINT;
}

/** Summons the follower, then stands the player `distance` tiles south of its south-west tile. */
function summonBy(player, key, distance) {
  placeFollower(player, key, 1);
  activate(player);
  const [npc, state] = ownFollower(player, key);
  player.setLocation(new core.Location(npc.getLocation().getX(), npc.getLocation().getY() - distance, 0));
  return [npc, state];
}

const tick = (count) => { for (let i = 0; i < count; i++) core.TaskManager.process(); };

/** Records the synths and area sounds the player's client is sent. */
function recordSounds(t) {
  const synths = [];
  const area = [];
  t.mock.method(core.Sounds, "sendSound", (_entity, sound) => synths.push(sound.getId()));
  t.mock.method(core.Sounds, "playAreaSound", (options) => area.push([options.soundId, options.x, options.y]));
  return { synths, area };
}

const pendingDamage = (player) => player.getCombat().getHitQueue().pendingDamage.map((hit) => hit.getDamage());
const ownFollower = (player, key) => [...followers.active].find(([, state]) => state.player === player && state.follower.key === key);

test("the symbol only works in the Wilderness above ground", () => {
  const player = makePlayer({ at: BANK });
  assert.equal(activate(player), true);
  assert.deepEqual(player.messages, ["The symbol doesn't seem to work here, I should try using it in the Wilderness."]);
  assert.equal(pendingDamage(player).length, 0);
});

test("it lists the followers still to find, and each reading hurts 8 to 16", () => {
  const player = makePlayer();
  activate(player);
  assert.deepEqual(menu(player), ["Saradomin", "Guthix", "Zamorak", "Cancel"]);
  assert.equal(player.getDialogueManager().getCurrent().getTitle(), "Select an option");
  pick(player, "Guthix");
  assert.match(player.messages[0], /^The enchanted symbol is (ice cold|very cold|cold|warm|hot|very hot|incredibly hot|visibly shaking and burns to the touch)\.$/);
  assert.equal(player.messages[1], "The power of the enchanted symbol hurts you in the process.");
  const [damage] = pendingDamage(player);
  assert.ok(damage >= symbol.MIN_DAMAGE && damage <= symbol.MAX_DAMAGE, `8-16 (${damage})`);
  const rolls = [0, 0.999].map((r) => {
    const p = makePlayer();
    placeFollower(p, "guthix", 300);
    symbol.locate(p, MageArenaII.followerByKey("guthix"), () => r);
    return pendingDamage(p)[0];
  });
  assert.deepEqual(rolls, [8, 16]);
});

test("Cancel reads nothing and doesn't hurt", () => {
  const player = makePlayer();
  activate(player);
  pick(player, "Cancel");
  assert.equal(player.messages.length, 0);
  assert.equal(pendingDamage(player).length, 0);
});

test("handed-in and carried remains drop out of the list; one left needs no menu", () => {
  const player = makePlayer({ components: 1, inventory: [Items.ENCHANTED_SYMBOL, Items.ENTS_ROOTS] });
  activate(player);
  assert.equal(menu(player), null);
  assert.match(player.messages[0], /^The enchanted symbol is /);
  const after = makePlayer({ stage: MageArenaII.STAGE.COMPLETE, components: 1, inventory: [Items.ENCHANTED_SYMBOL, Items.DEMONS_HEART] });
  activate(after);
  assert.deepEqual(menu(after), ["Saradomin", "Guthix", "Cancel"], "after the miniquest all are tracked again but carried ones");
});

test("with every remains handed in it reads nothing and doesn't hurt", () => {
  const player = makePlayer({ stage: MageArenaII.STAGE.ALL_REMAINS, components: 7 });
  activate(player);
  assert.deepEqual(player.messages, []);
  assert.equal(pendingDamage(player).length, 0);
});

test("readings use the strange device's bands, and compare with the last one", () => {
  const player = makePlayer({ components: 3 });
  placeFollower(player, "zamorak", 120);
  activate(player);
  assert.equal(player.messages[0], "The enchanted symbol is warm.");
  const at = player.getLocation();
  player.setLocation(new core.Location(at.getX(), at.getY() + 60, 0));
  activate(player);
  assert.equal(player.messages[2], "The enchanted symbol is very hot, and warmer than last time.");
  activate(player);
  assert.equal(player.messages[4], "The enchanted symbol is very hot, and the same temperature as last time.");
  assert.deepEqual([14, 15, 29, 30, 69, 70, 99, 100, 149, 150, 199, 200, 499, 500].map(symbol.temperature), [
    "visibly shaking and burns to the touch", "incredibly hot", "incredibly hot", "very hot", "very hot", "hot", "hot",
    "warm", "warm", "cold", "cold", "very cold", "very cold", "ice cold",
  ]);
});

test("\"last time\" is the last reading of any follower, and a relocation keeps it (capture 3344)", () => {
  const player = makePlayer();
  symbol.rotate(player);
  const locations = player.getAttribute(symbol.LOCATIONS_ATTRIBUTE);
  locations.saradomin = [3200, 3900];
  locations.guthix = [3200, 3960];
  player.setLocation(new core.Location(3200, 3880, 0));
  const read = (key) => symbol.readingFor(player, MageArenaII.followerByKey(key)).text;
  assert.equal(read("saradomin"), "The enchanted symbol is incredibly hot.");
  assert.equal(read("guthix"), "The enchanted symbol is hot, but colder than last time.", "compared with Saradomin's 20");
  symbol.rotate(player);
  player.getAttribute(symbol.LOCATIONS_ATTRIBUTE).guthix = [3200, 3960];
  assert.equal(read("guthix"), "The enchanted symbol is hot, and the same temperature as last time.");
});

test("each temperature plays its recorded sound", (t) => {
  const { synths } = recordSounds(t);
  for (const distance of [20, 40, 80, 120, 170, 300]) {
    const player = makePlayer({ components: 3 });
    placeFollower(player, "zamorak", distance);
    activate(player);
  }
  assert.deepEqual(synths, [1197, 1200, 1200, 1202, 1198, 1199]);
  // Ice cold (500+) is out of reach of these points inside the Wilderness.
  assert.deepEqual(symbol.BANDS.at(-1).slice(1), ["ice cold", 1199]);
});

test("each rotation gives every follower its own point of the Wiki map's 19", () => {
  const player = makePlayer();
  symbol.rotate(player);
  const points = MageArenaII.getFollowers().map((follower) => symbol.locationOf(player, follower).join(","));
  assert.equal(symbol.SPAWN_POINTS.length, 19);
  assert.equal(new Set(points).size, 3);
  const all = symbol.SPAWN_POINTS.map((point) => point.join(","));
  for (const point of points) assert.ok(all.includes(point), point);
  // The three points the recorded followers' arrival sounds played on (capture 3344).
  for (const recorded of ["3335,3902", "3279,3823", "3140,3868"]) assert.ok(all.includes(recorded), recorded);
});

test("a location saved in the old shape is chosen afresh", () => {
  const player = makePlayer({ components: 3 });
  player.setAttribute(symbol.LOCATIONS_ATTRIBUTE, { zamorak: { point: 5, tile: [3214, 3880] } });
  assert.equal(symbol.locationOf(player, MageArenaII.followerByKey("zamorak")), null);
  activate(player);
  assert.ok(Array.isArray(symbol.locationOf(player, MageArenaII.followerByKey("zamorak"))));
});

test("once the locations rotate the next use only says so, then asks", () => {
  const player = makePlayer();
  symbol.rotate(player);
  player.setAttribute(symbol.TIMER_ATTRIBUTE, 0);
  activate(player);
  assert.deepEqual(player.messages, [symbol.MESSAGES.moved]);
  assert.equal(pendingDamage(player).length, 0);
  assert.equal(String(player.getDialogueManager().getCurrent().getText()).replace(/\s+/g, " "), symbol.MESSAGES.moved);
  player.getDialogueManager().advance();
  assert.deepEqual(menu(player), ["Saradomin", "Guthix", "Zamorak", "Cancel"]);
  assert.equal(symbol.timerOf(player), symbol.TIMER_START);
});

test("the location timer steps every 10 ticks, only in the Wilderness", () => {
  const player = makePlayer();
  symbol.rotate(player);
  assert.equal(symbol.TIMER_STEP_TICKS, 10, "capture 3344");
  assert.equal(symbol.TIMER_STEP_TICKS * symbol.TIMER_START * 0.6, 25 * 60, "the Wiki's 25 minutes");
  tick(symbol.TIMER_STEP_TICKS - 1);
  assert.equal(symbol.timerOf(player), symbol.TIMER_START, "not a step before 10 ticks");
  tick(1);
  assert.equal(symbol.timerOf(player), symbol.TIMER_START - 1);
  player.setLocation(new core.Location(...BANK, 0));
  tick(2 * symbol.TIMER_STEP_TICKS);
  assert.equal(symbol.timerOf(player), symbol.TIMER_START - 1);
});

test("at visibly shaking the follower appears by its point, once, through its spawning form", (t) => {
  const { synths, area } = recordSounds(t);
  const player = makePlayer({ components: 6 });
  const [px, py] = placeFollower(player, "saradomin", 12);
  activate(player);
  assert.equal(player.messages[0], "The enchanted symbol is visibly shaking and burns to the touch.");
  assert.deepEqual(synths, [1197]);
  assert.deepEqual(area, [[1930, px, py]], "the arrival sound plays on the point");
  const [npc] = ownFollower(player, "saradomin");
  const off = Math.max(Math.abs(npc.getLocation().getX() - px), Math.abs(npc.getLocation().getY() - py));
  assert.ok(off <= followers.SPAWN_OFFSET, `its south-west tile within 2 of the point (${off})`);
  assert.equal(npc.getRealId(), core.NpcIdentifiers.JUSTICIAR_ZACHARIAH_2);
  assert.equal(npc.getId(), core.NpcIdentifiers.JUSTICIAR_ZACHARIAH, "his spawning form first");
  activate(player);
  assert.match(player.messages[2], /^The enchanted symbol is visibly shaking and burns to the touch, and the same temperature as last time\.$/);
  assert.equal([...followers.active].filter(([, s]) => s.player === player).length, 1, "no second one");
  tick(2);
  assert.equal(npc.getId(), core.NpcIdentifiers.JUSTICIAR_ZACHARIAH_2, "then himself, two ticks on (capture 3344)");
});

test("each arrives in its spawning form, for as long as its spawn animation lasts", () => {
  for (const [key, components, spawning, itself, ticks] of [
    ["saradomin", 6, 5977, 7858, 2], ["guthix", 5, 7513, 7859, 3], ["zamorak", 3, 7515, 7860, 5],
  ]) {
    const player = makePlayer({ components });
    const [npc, state] = summonBy(player, key, 2);
    assert.equal(npc.getId(), spawning, key);
    tick(ticks - 1);
    assert.equal(npc.getId(), spawning, `${key} still arriving`);
    tick(1);
    assert.equal(npc.getId(), itself, key);
    followers.dismiss(npc, state);
  }
});

test("the followers have their cache animations, recorded sounds and death timing", () => {
  const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
  const of = (id) => {
    const d = NpcDefinition.forId(id);
    return [d.getAttackAnim(), d.getDefenceAnim(), d.getDeathAnim(), d.getHitSound(), d.getDeathSound(), d.getDeathTicks()];
  };
  assert.deepEqual(of(7858), [7853, 7965, 7854, 29, 3880, 5]);
  assert.deepEqual(of(7859), [7848, 7846, 7850, 824, 823, 3]);
  assert.deepEqual(of(7860), [7840, 7838, 7843, 399, 398, 3]);
  assert.equal(NpcDefinition.forId(7514).getHitSound(), 273);
});

test("each follower goes for its finder as it arrives (the run; Wiki: \"appear and attack you\")", () => {
  for (const [key, components] of [["saradomin", 6], ["guthix", 5], ["zamorak", 3]]) {
    const player = makePlayer({ components });
    const [npc, state] = summonBy(player, key, 2);
    tick(6);
    assert.equal(npc.getCombat().getTarget(), player, key);
    followers.dismiss(npc, state);
  }
});

test("a follower goes when its owner dies, and when the locations move", () => {
  const player = makePlayer({ components: 3 });
  placeFollower(player, "zamorak", 1);
  activate(player);
  const [first] = ownFollower(player, "zamorak");
  // Even when a death handler ahead of this one claims the death (Death's office, a first grave).
  const claimed = { player, killer: null, itemsLost: true, handled: true };
  PluginManager.emitPlayerDeath(claimed);
  PluginManager.emitPlayerDefeated(first, player);
  assert.equal(first.isRegistered(), false, "Wiki: if you're killed, you'll have to kill the follower again");
  placeFollower(player, "zamorak", 1);
  activate(player);
  const [second] = ownFollower(player, "zamorak");
  symbol.rotate(player);
  assert.equal(second.isRegistered(), false, "the creatures have moved locations");
  assert.equal(ownFollower(player, "zamorak"), undefined);
});

test("a follower leaves with its owner", () => {
  const player = makePlayer({ components: 3 });
  placeFollower(player, "zamorak", 1);
  activate(player);
  const [npc] = ownFollower(player, "zamorak");
  PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
  assert.equal(followers.stateOf(npc), null);
  assert.equal(npc.isRegistered(), false);
});

test("a follower goes when its owner leaves the Wilderness, freeing its point for others", () => {
  const first = makePlayer({ components: 3 });
  placeFollower(first, "zamorak", 1);
  activate(first);
  const [npc] = ownFollower(first, "zamorak");
  first.setLocation(new core.Location(...BANK, 0));
  for (let i = 0; i < 5; i++) core.TaskManager.process();
  assert.equal(npc.isRegistered(), false);
  const second = makePlayer({ components: 3 });
  placeFollower(second, "zamorak", 1);
  activate(second);
  assert.ok(ownFollower(second, "zamorak"), "the same point summons again");
});

test("only a follower's own god spell hurts it", () => {
  const player = makePlayer({ components: 6 });
  placeFollower(player, "saradomin", 2);
  activate(player);
  const [npc] = ownFollower(player, "saradomin");
  const method = new core.MagicCombatMethod();
  const strike = new core.PendingHit(player, npc, method, 1).setSpell(core.CombatSpells.SARADOMIN_STRIKE.getSpell());
  const claws = new core.PendingHit(player, npc, method, 1).setSpell(core.CombatSpells.CLAWS_OF_GUTHIX.getSpell());
  const melee = new core.PendingHit(player, npc, new core.MeleeCombatMethod(), 1);
  for (const hit of [strike, claws, melee]) hit.setTotalDamage(20);
  for (const hit of [strike, claws, melee]) PluginManager.emitNpcHitModify(npc, hit);
  assert.equal(strike.getTotalDamage(), 20);
  assert.equal(claws.getTotalDamage(), 0);
  assert.equal(melee.getTotalDamage(), 0);
});

test("a follower's god spell and melee hit up to their Wiki max, every 6 ticks; melee only beside it", () => {
  const player = makePlayer({ components: 6 });
  player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  const [npc, state] = summonBy(player, "saradomin", 1);
  const Method = followers.createCombatMethod();
  let landed = 0;
  for (let i = 0; i < 60; i++) {
    const method = new Method();
    method.start(npc, player);
    if (!method.attack) continue; // a special (one in five): no ordinary hit
    if (followers.edgeDistance(npc, player) > 0) assert.equal(method.attack.style, "MAGIC", "no melee from range");
    const [hit] = method.hits(npc, player);
    assert.ok(hit.getTotalDamage() <= (method.attack.style === "MAGIC" ? 26 : 43));
    if (hit.isAccurate()) landed++;
  }
  assert.ok(landed > 0, "some attacks land");
  assert.equal(new Method().attackSpeed(npc), 6);
  state.bound = true;
  npc.getCombat().attack(player);
  if (followers.besideSide(npc, player)) {
    assert.equal(new Method().attackSpeed(npc), 3, "the bound sword swings every 3 ticks (Wiki)");
  }
});

test("Protect from Magic halves a follower's hits rather than blocking them (Wiki; 235/03344 L182501)", (t) => {
  const player = makePlayer({ components: 6 });
  player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  const [npc] = summonBy(player, "saradomin", 3);
  t.mock.method(core.Misc, "randomInclusive", (min, max) => max);
  t.mock.method(Math, "random", () => 0); // an accurate, maximum roll
  const open = followers.magicHit(npc, player, 26);
  t.mock.method(core.PrayerHandler, "isActivated", (_mob, prayer) => prayer === core.PrayerHandler.PROTECT_FROM_MAGIC);
  const prayed = followers.magicHit(npc, player, 26);
  assert.ok(open.getTotalDamage() > 0);
  assert.ok(prayed.getTotalDamage() > 0, "it still lands through the prayer");
  assert.equal(prayed.getTotalDamage(), Math.floor(open.getTotalDamage() * followers.PROTECTED_DAMAGE_FACTOR));
  // CombatFactory.applyProtectionPrayer skips a hit that bypasses protection, so it isn't zeroed again.
  assert.equal(prayed.bypassesProtectionPrayer(), true);
});

test("bound or not, a follower never melees from range", (t) => {
  const player = makePlayer({ components: 6 });
  const [npc, state] = summonBy(player, "saradomin", 8);
  state.bound = true;
  t.mock.method(core.Misc, "randomInclusive", (min) => min);
  assert.equal(followers.meleeOrMagic(npc, player, state).style, "MAGIC");
});

test("a shock wave on a freeze-immune player binds nothing", () => {
  const player = makePlayer({ components: 6 });
  const [npc, state] = summonBy(player, "saradomin", 2);
  player.getTimers().registers(core.TimerKey.FREEZE_IMMUNITY, 20);
  followers.shockWave(npc, player, state);
  core.TaskManager.process();
  core.TaskManager.process();
  assert.equal(state.bound, false);
});

test("a dying follower's pending specials don't land", () => {
  const player = makePlayer({ components: 6 });
  const [npc, state] = summonBy(player, "saradomin", 3);
  followers.teleBlock(npc, player, state);
  npc.setHitpoints(0);
  core.TaskManager.process();
  core.TaskManager.process();
  assert.equal(core.TeleBlock.isBlocked(player), false);
});

test("the shock wave drags the player to a free tile on a side of the Justiciar", () => {
  const player = makePlayer({ components: 6 });
  const [npc] = summonBy(player, "saradomin", 3);
  const tile = followers.dragTile(npc, player);
  assert.ok(tile, "a free side tile");
  player.setLocation(tile);
  assert.equal(followers.besideSide(npc, player), true, "beside him on a side, not a corner");
});

test("Ice Barrage is dodged by leaving the tile (Wiki)", (t) => {
  t.mock.method(core.Misc, "randomInclusive", (min, max) => max);
  t.mock.method(Math, "random", () => 0); // the barrage's accuracy roll lands
  const player = makePlayer({ components: 6 });
  const [npc, state] = summonBy(player, "saradomin", 3);
  followers.iceBarrage(npc, player, state);
  const at = player.getLocation();
  player.setLocation(new core.Location(at.getX() + 1, at.getY(), 0));
  core.TaskManager.process();
  core.TaskManager.process();
  assert.equal(player.getTimers().has(core.TimerKey.FREEZE), false);
  followers.iceBarrage(npc, player, state);
  core.TaskManager.process();
  core.TaskManager.process();
  assert.equal(player.getTimers().has(core.TimerKey.FREEZE), true, "frozen when still on it");
});

test("Porazdir's energy ball does nothing from 12 tiles (Wiki)", () => {
  const player = makePlayer({ components: 3 });
  const [npc, state] = summonBy(player, "zamorak", 14);
  const before = pendingDamage(player).length;
  followers.energyBall(npc, player, state);
  assert.ok(player.messages.includes("<col=ef1020>Porazdir fires a ball of energy directly linked to his power!"));
  core.TaskManager.process();
  core.TaskManager.process();
  assert.equal(pendingDamage(player).length, before, "no damage from 12+ tiles");
});

test("a follower's Tele Block lasts 2 minutes, fades with it, and leaves anyone else's", (t) => {
  t.mock.method(core.Misc, "randomInclusive", (min, max) => max);
  t.mock.method(Math, "random", () => 0); // the block's accuracy roll lands
  const player = makePlayer({ components: 6 });
  let [npc, state] = summonBy(player, "saradomin", 2);
  followers.teleBlock(npc, player, state);
  core.TaskManager.process();
  core.TaskManager.process();
  assert.equal(core.TeleBlock.isBlocked(player), true);
  assert.ok(player.messages.some((m) => /cast on you by Justiciar Zachariah\. It will expire in 2 minutes\./.test(m)));
  followers.dismiss(npc, state);
  assert.equal(core.TeleBlock.isBlocked(player), false, "its block fades with it");

  [npc, state] = summonBy(player, "saradomin", 2);
  followers.teleBlock(npc, player, state);
  core.TaskManager.process();
  core.TaskManager.process();
  state.teleBlockUntil = 0; // its own block has run out
  core.TeleBlock.remove(player);
  core.TeleBlock.apply(player, "a PKer");
  followers.dismiss(npc, state);
  assert.equal(core.TeleBlock.isBlocked(player), true, "someone else's block stays");
});

test("Derwen's 2nd attack and every 6th after summon an energy ball between him and the player", (t) => {
  t.mock.method(core.Misc, "randomInclusive", (min, max) => Math.min(max, Math.max(min, 3))); // one ball tile
  const player = makePlayer({ components: 5 });
  const [npc, state] = summonBy(player, "guthix", 6);
  const summons = [];
  for (let attack = 1; attack <= 14; attack++) {
    if (followers.chooseAttack(npc, player, state) === null) summons.push(attack);
  }
  assert.deepEqual(summons, [2, 8, 14], "as live: t5836 and t5872 of a fight from t5830");
  assert.deepEqual([followers.landingTicks(106), followers.landingTicks(86)], [3, 2], "as recorded");
  // Every summon above aimed at the same tile: the ball lands landingTicks(end) later.
  const centre = core.Projectile.centreOf(npc);
  const end = 46 + 10 * centre.getDistance(followers.ballTile(npc, player));
  for (let i = 1; i < followers.landingTicks(end); i++) core.TaskManager.process();
  assert.equal(state.healers.size, 0, "no ball before it lands");
  core.TaskManager.process();
  assert.ok(state.healers.size >= 1, "a ball appears as the projectile lands");
  const [ball] = state.healers;
  const from = player.getLocation();
  const off = Math.max(Math.abs(ball.getLocation().getX() - from.getX()), Math.abs(ball.getLocation().getY() - from.getY()));
  assert.ok(off >= 2 && off <= 4, `2-4 tiles from the player (${off})`);
  assert.equal(ball.getRealId(), core.NpcIdentifiers.COL_FF9040_ENERGY_BALL_COL);
  followers.dismiss(npc, state);
  assert.equal(ball.isRegistered(), false, "its balls go with it");
});

/** Loot drop notifications on, untradeables too (varbits 5399 and 5402). */
function notifyDrops(player) {
  const sender = player.getPacketSender();
  sender.sendVarbit(5399, 1);
  sender.sendVarbit(5402, 1);
  return () => player.messages.filter((m) => /Untradeable drop: Justiciar's hand/.test(m));
}

test("remains drop for an owner without them, announced once by the loot notification", async () => {
  const player = makePlayer({ components: 6 });
  const announced = notifyDrops(player);
  const [npc] = summonBy(player, "saradomin", 2);
  const drops = [{ itemId: Items.JUSTICIARS_HAND, amount: 1 }];
  PluginManager.emitCustomEvent("npc-drops:roll", { player, npc, npcId: npc.getRealId(), drops, damagers: [player] });
  await null;
  assert.equal(drops.length, 1);
  assert.deepEqual(announced(), ["<col=ef1020>Untradeable drop: Justiciar's hand</col>"]);
  player.getInventory().adds(Items.JUSTICIARS_HAND, 1);
  const again = [{ itemId: Items.JUSTICIARS_HAND, amount: 1 }];
  PluginManager.emitCustomEvent("npc-drops:roll", { player, npc, npcId: npc.getRealId(), drops: again, damagers: [player] });
  await null;
  assert.equal(again.length, 0, "no second hand while one is carried");
  assert.equal(announced().length, 1);
});

test("its real death drops the remains for the killer, gated while one is carried", async () => {
  const player = makePlayer({ components: 6 });
  const announced = notifyDrops(player);
  const [npc] = summonBy(player, "saradomin", 2);
  const at = npc.getLocation();
  const death = () => PluginManager.emitNpcDeath({ killer: player, damagers: [player], npc, npcId: npc.getRealId(),
    location: { x: at.getX(), y: at.getY(), z: at.getZ() }, remains: null });
  death();
  await null;
  assert.equal(announced().length, 1, "the drop rolled with the follower still known");
  player.messages.length = 0;
  player.getInventory().adds(Items.JUSTICIARS_HAND, 1);
  death();
  await null;
  assert.equal(announced().length, 0, "no second hand while one is carried");
  core.TaskManager.process();
  assert.equal(followers.stateOf(npc), null, "forgotten a tick later");
  PluginManager.removeNpc(npc); // what the death task does; it doesn't run here
});

test("remains can't be banked (silently) and are always lost on death; the symbol can be", () => {
  const player = makePlayer();
  for (const id of [Items.JUSTICIARS_HAND, Items.ENTS_ROOTS, Items.DEMONS_HEART]) {
    assert.equal(PluginManager.emitCanBankItem(player, new core.Item(id, 1)), false);
    assert.equal(PluginManager.emitShouldKeepItemOnDeath(player, new core.Item(id, 1)), false);
  }
  assert.deepEqual(player.messages, []);
  assert.notEqual(PluginManager.emitCanBankItem(player, new core.Item(Items.ENCHANTED_SYMBOL, 1)), false);
});

/** Every stack put on the floor, in place of the world's ground items. */
function recordGround(t) {
  const ground = [];
  t.mock.method(core.ItemOnGroundManager, "registerLocation", (_owner, item, at) => {
    ground.push({ id: item.getId(), x: at.getX(), y: at.getY() });
  });
  return ground;
}

test("dying destroys remains outright, and the symbol unless it is a kept item", (t) => {
  const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
  const ground = recordGround(t);
  // What a grave or the Wilderness rules are handed; neither may even see a destroyed item.
  const handedOn = [];
  const emitDrops = PluginManager.emitPlayerDeathDrops.bind(PluginManager);
  t.mock.method(PluginManager, "emitPlayerDeathDrops", (event) => {
    handedOn.push(...[...event.items, ...event.untradeables].map((item) => item.getId()));
    emitDrops(event);
  });
  const die = (inventory) => {
    const player = makePlayer({ inventory });
    const kept = PlayerDeathTask.dropItems(player, null, player.getLocation()).map((item) => item.getId());
    return { kept, floor: ground.splice(0).map((stack) => stack.id), handedOn: handedOn.splice(0) };
  };
  // Three whips or claws outrank the symbol for the three kept slots.
  const outranked = die([Items.ENCHANTED_SYMBOL, Items.JUSTICIARS_HAND,
    Items.DRAGON_CLAWS, Items.ABYSSAL_WHIP, Items.ABYSSAL_WHIP, Items.ABYSSAL_WHIP]);
  assert.equal(outranked.kept.length, 3);
  for (const id of [Items.ENCHANTED_SYMBOL, Items.JUSTICIARS_HAND]) {
    assert.equal(outranked.kept.includes(id), false, `${id} not kept`);
    assert.equal(outranked.floor.includes(id), false, `${id} not on the floor`);
    assert.equal(outranked.handedOn.includes(id), false, `${id} destroyed, not handed on`);
  }
  const alone = die([Items.ENCHANTED_SYMBOL, Items.JUSTICIARS_HAND]);
  assert.deepEqual(alone, { kept: [Items.ENCHANTED_SYMBOL], floor: [], handedOn: [] });
});

test("a dead follower's loot lands on its middle tile in a puff, with or without remains to drop", async (t) => {
  const ground = recordGround(t);
  const { area } = recordSounds(t);
  const player = makePlayer({ components: 6 });
  const [npc] = summonBy(player, "saradomin", 2);
  const at = npc.getLocation();
  const middle = [at.getX() + 1, at.getY() + 1];
  const puffs = [];
  t.mock.method(player.getPacketSender(), "sendGlobalGraphic",
    (graphic, tile) => puffs.push([graphic.id, graphic.height, tile.getX(), tile.getY()]));
  const die = async () => {
    area.length = 0;
    puffs.length = 0;
    PluginManager.emitNpcDeath({ killer: player, damagers: [player], npc, npcId: npc.getRealId(),
      location: { x: at.getX(), y: at.getY(), z: at.getZ() }, remains: null });
    await null;
    assert.deepEqual(puffs, [[86, 124, ...middle]]);
    assert.deepEqual(area.filter(([id]) => id === 1930), [[1930, ...middle]]);
    return ground.splice(0).filter((stack) => stack.id === Items.JUSTICIARS_HAND);
  };
  assert.deepEqual(await die(), [{ id: Items.JUSTICIARS_HAND, x: middle[0], y: middle[1] }]);
  player.getInventory().adds(Items.JUSTICIARS_HAND, 1);
  assert.deepEqual(await die(), [], "no second hand, but still the puff");
  core.TaskManager.process();
  PluginManager.removeNpc(npc); // what the death task does; it doesn't run here
});

test("the specials send their cache projectiles, and Derwen's summon its sound", (t) => {
  const { synths } = recordSounds(t);
  const sent = [];
  t.mock.method(core.Projectile.prototype, "sendProjectile", function () { sent.push(this.projectileId); });
  for (const [key, components, act, id] of [["zamorak", 3, "energyBall", 1514], ["saradomin", 6, "shockWave", 1515]]) {
    const player = makePlayer({ components });
    const [npc, state] = summonBy(player, key, 3);
    sent.length = 0;
    followers[act](npc, player, state);
    assert.deepEqual(sent, [id], act);
    followers.dismiss(npc, state);
  }
  const player = makePlayer({ components: 5 });
  const [npc, state] = summonBy(player, "guthix", 6);
  sent.length = 0;
  synths.length = 0;
  followers.chooseAttack(npc, player, { ...state, attacks: 1 });
  assert.deepEqual(sent, [1512]);
  assert.deepEqual(synths, [822]);
});

test("Derwen's and Porazdir's spells drain 1 + 5%, as live (197 to 187, 195 to 185)", () => {
  const player = makePlayer();
  player.getSkillManager().setMaxLevel(core.Skill.DEFENCE, 99, false).setCurrentLevel(core.Skill.DEFENCE, 197, false);
  followers.drain(player, "DEFENCE");
  assert.equal(player.getSkillManager().getCurrentLevel(core.Skill.DEFENCE), 187);
  player.getSkillManager().setMaxLevel(core.Skill.MAGIC, 99, false).setCurrentLevel(core.Skill.MAGIC, 195, false);
  followers.drain(player, "MAGIC");
  assert.equal(player.getSkillManager().getCurrentLevel(core.Skill.MAGIC), 185);
});

test("destroying the symbol or remains warns as the Wiki words it", () => {
  const prompt = { item: new core.Item(Items.ENCHANTED_SYMBOL, 1), warning: "" };
  PluginManager.emitCustomEvent("destroy-item:prompt", prompt);
  assert.equal(prompt.warning, "Kolodion will offer you a replacement at the Mage Arena bank.");
  const roots = { item: new core.Item(Items.ENTS_ROOTS, 1), warning: "" };
  PluginManager.emitCustomEvent("destroy-item:prompt", roots);
  assert.equal(roots.warning, "You will have to locate and defeat the Guthixian Ent again.");
});
