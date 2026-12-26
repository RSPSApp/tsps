// Run after `yarn build`: node --test tests/immune-monsters-pay-no-experience.test.cjs
// Monsters that one weapon, style or spell alone can hurt: anything else at them is a 0 that pays no damage experience (a
// spell still pays its own), says what it said, and the right one lands and pays in full. Every plugin loaded, a player
// who logged in, and Attack, the spells and the weapons clicked as the client sends them, in real World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("immune-monsters-pay-no-experience");
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const LAWN = [3205, 3225, 0]; // Lumbridge, with room to the east
const COURTYARD = [3649, 3222, 0]; // five tiles south of where Ranis lands
const LIGHTHOUSE_CAVE = [2517, 4645, 0];
const FOLLOWER_POINT = [3335, 3902]; // in the Wilderness, where a recorded Justiciar appeared
const REMOVE_WEAPON = (387 << 16) | 18; // wornitems:slot3
const WORN_SHIELD = (387 << 16) | 20; // wornitems:slot5
const RUNES = ["MIND_RUNE", "AIR_RUNE", "WATER_RUNE", "EARTH_RUNE", "FIRE_RUNE", "CHAOS_RUNE", "DEATH_RUNE", "BLOOD_RUNE", "WRATH_RUNE"];
const FREE_SLOT = 20;

let core, I, N, S;
let Area, Followers, MageArenaII, Shared, Specials;
let next = 0;
/** Each player's hits, as they are queued. */
const queued = new WeakMap();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  ({ ItemIdentifiers: I, NpcIdentifiers: N, Skill: S } = core);
  core.RegionManager.init();
  ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  Area = require("../plugins/bosses/royaltitans/Area.RoyalTitans");
  Shared = require("../plugins/bosses/royaltitans/Shared.RoyalTitans");
  Specials = require("../plugins/bosses/royaltitans/Specials.RoyalTitans");
  Followers = require("../plugins/minigames/magearena/Followers.MageArena");
  MageArenaII = require("../plugins/minigames/magearena/MageArenaII.MageArena");
  const api = PM.createApi("ImmuneMonstersTest");
  api.onCustomEvent("combat:hit-queued", ({ player, hit }) => { queued.get(player)?.push(hit); });
  // No misses and no low rolls: what is a 0 here is one because the monster takes nothing.
  api.onCombatHitRoll((roll) => {
    if (queued.has(roll.attacker)) roll.forceAccurate = roll.forceMaxHit = true;
  });
});
after(() => PM.emitServerShutdown({}));

const channel = () => ({
  kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true, isOpen() { return this.readyState === 1; },
  send: () => true, onData() {}, onError() {}, onClose() {}, close() { this.readyState = 3; this.connected = false; }, disconnect() { this.close(); },
});

/** A player who has just logged in, standing at `at` with runes for every elemental spell. */
function enter(t, at = LAWN) {
  const name = `immune${next++}`;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.setAttribute("tutorial-island:progress", 1000);
  for (const skill of [S.ATTACK, S.STRENGTH, S.DEFENCE, S.RANGED, S.MAGIC, S.HITPOINTS]) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  core.RegionManager.loadMapFiles(at[0], at[1], true);
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  player.setAutoRetaliate(false);
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  RUNES.forEach((rune, slot) => player.getInventory().setItem(slot, new core.Item(I[rune], 1000)));
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    World.getPlayers().remove(player);
    core.TaskManager.cancelTasks(player);
  });
  const lines = [], hits = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (line) => { lines.push(line); return send(line); };
  queued.set(player, hits);
  const c = {
    player, lines, hits,
    ticks: (n) => { for (let i = 0; i < n; i++) { player.setHitpoints(99); World.process(); } },
    dispatch: (packet) => connection.dispatch([packet]),
    wield: async (itemId) => {
      player.getInventory().setItem(FREE_SLOT, new core.Item(itemId, 1));
      await c.dispatch({ type: "inventory_action", widgetId: core.Inventory.INTERFACE_ID, slot: FREE_SLOT, itemId, option: "Wield" });
      c.ticks(1);
      assert.equal(c.weapon(), itemId, `wielded: ${lines.join(" | ")}`);
    },
    weapon: () => player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.getId(),
    unwield: async () => {
      await c.dispatch({ type: "widget_action", widgetId: REMOVE_WEAPON, groupId: REMOVE_WEAPON >>> 16, childId: REMOVE_WEAPON & 0xffff, slot: -1, buttonNum: 1 });
      c.ticks(1);
      assert.ok(!(c.weapon() > 0), "taken off");
    },
    bow: async () => {
      await c.wield(I.MAGIC_SHORTBOW);
      player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(I.RUNE_ARROW, 100));
    },
    attack: (npc) => c.dispatch({ type: "npc_option", index: npc.getIndex(), clickType: 2 }),
    cast: (npc, spell) => {
      const { widgetId, itemId } = core.CacheDefinitions.getSpellByName(spell);
      return c.dispatch({ type: "spell_on_npc", targetIndex: npc.getIndex(), spellWidget: widgetId, spellChild: -1, spellItemId: itemId });
    },
  };
  c.ticks(2);
  return c;
}

/** A monster east of the lawn's player, `distance` tiles from them. */
function monster(t, id, distance = 5) {
  const npc = core.NPC.create(id, new core.Location(LAWN[0] + distance, LAWN[1], LAWN[2]));
  npc.setHitpoints(5000);
  npc.setFlag("combat:no-retaliate");
  npc.getMovementQueue().setBlockMovement?.(true);
  World.getNpcs().add(npc);
  t.after(() => World.getNpcs().remove(npc));
  return npc;
}

const stageOf = (player, key, stage) => QuestRuntime.getRegisteredQuests().findLast((quest) => quest.key === key).setStage(player, stage);
const owned = (player, ...ids) => [...World.getNpcs()].find((npc) => ids.includes(npc?.getId()) && npc.getOwner?.() === player);

/** A boss that fights on its own terms makes no attack for the rest of the test: a pull, a bind or a freeze would stop the player's. */
const disarm = (npc) => npc.getCombat().setAttackDelay(10_000);

/** All a player's experience, its tenths included. */
const experience = (player) => player.getSkillManager().getSkills().getExperiences().reduce((sum, skill) => sum + skill, 0);

/**
 * One attack: the weapon's own, or `spell`. `between` runs once it is on its way. What it paid, a spell's own experience
 * (`own`), what it took off the monster, and the lines said as it was made and as it landed.
 */
async function strike(c, npc, { spell = null, between = null, wait = 6 } = {}) {
  const { player, hits, lines } = c;
  c.ticks(wait);
  hits.length = lines.length = 0;
  const had = experience(player), hitpoints = npc.getHitpoints();
  await (spell ? c.cast(npc, spell) : c.attack(npc));
  for (let i = 0; i < 12 && hits.length === 0; i++) c.ticks(1);
  assert.equal(hits.length, 1, `one attack: ${lines.join(" | ")}`);
  const paid = Math.round((experience(player) - had) * 100) / 100;
  const own = spell ? core.CombatSpells.getCombatSpellByName(spell).baseExperience() : 0;
  player.getCombat().reset();
  const made = lines.splice(0);
  await between?.();
  const [hit] = hits;
  const at = World.getProcessCycle();
  while (npc.getCombat().getHitQueue().getPendingHitsFrom(player).length > 0 && World.getProcessCycle() < at + 10) c.ticks(1);
  assert.ok(hit.isAccurate(), "no miss");
  return { paid, own, took: hitpoints - npc.getHitpoints(), rolled: hit.getTotalDamage(), made, landed: lines.splice(0) };
}

async function nothing(c, npc, what, options) {
  const { paid, own, took, made, landed } = await strike(c, npc, options);
  assert.deepEqual({ paid, took }, { paid: own, took: 0 }, `${what} at ${npc.getId()}: no damage and no experience for any`);
  return { made, landed };
}

async function hurts(c, npc, what, options) {
  const { paid, own, took, rolled, made, landed } = await strike(c, npc, options);
  assert.ok(rolled > 0 && took === rolled, `${what} at ${npc.getId()}: all ${rolled} land (${took})`);
  assert.ok(paid > own + rolled, `${what} at ${npc.getId()}: ${paid} paid for it`);
  return { made, landed };
}

test("the Warriors' Guild's cyclopes and animated armour take melee alone", async (t) => {
  const c = enter(t);
  for (const id of [N.CYCLOPS_10, N.CYCLOPS_2, N.ANIMATED_RUNE_ARMOUR]) {
    const npc = monster(t, id, 2);
    await c.bow();
    await nothing(c, npc, "an arrow");
    await nothing(c, npc, "Fire Wave", { spell: "Fire Wave" });
    await c.wield(I.ABYSSAL_WHIP);
    await hurts(c, npc, "a whip");
    World.getNpcs().remove(npc);
  }
});

test("Kamil takes fire spells alone of the spells, Fareed water spells", async (t) => {
  const c = enter(t);
  for (const [id, right, wrong] of [[N.KAMIL, "Fire", ["Water", "Wind", "Earth"]], [N.FAREED, "Water", ["Fire", "Wind", "Earth"]]]) {
    const npc = monster(t, id);
    for (const element of wrong) await nothing(c, npc, `${element} Wave`, { spell: `${element} Wave` });
    for (const tier of ["Strike", "Bolt", "Blast", "Wave", "Surge"]) await hurts(c, npc, `${right} ${tier}`, { spell: `${right} ${tier}` });
    await c.bow();
    await hurts(c, npc, "an arrow");
    World.getNpcs().remove(npc);
  }
});

test("only magic secateurs hurt the Tanglefoot and its babies, in hand as the hit is made", async (t) => {
  const c = enter(t);
  const told = "I can't deal any damage...";
  for (const id of [N.TANGLEFOOT, N.BABY_TANGLEFOOT]) {
    const npc = monster(t, id, 1);
    await c.wield(I.ABYSSAL_WHIP);
    assert.deepEqual(await nothing(c, npc, "a whip"), { made: [told], landed: [] });
    assert.deepEqual(await nothing(c, npc, "Fire Wave", { spell: "Fire Wave" }), { made: [], landed: [] });
    // rsprox.com b85fec742e26406f99241ade6214c86a: drawn while a spell flies (ticks 3023-3025), off as their hit lands (3028-3029).
    await nothing(c, npc, "Fire Wave, then the secateurs", { spell: "Fire Wave", between: () => c.wield(I.MAGIC_SECATEURS) });
    assert.deepEqual(await hurts(c, npc, "the secateurs"), { made: [], landed: [] });
    await hurts(c, npc, "the secateurs, then none", { between: () => c.unwield() });
    World.getNpcs().remove(npc);
  }
});

test("Ranis Drakan takes the Ivandis flail alone and nothing in the air, his vyrewatch the flail", async (t) => {
  const c = enter(t, COURTYARD);
  const { player } = c;
  stageOf(player, "taste_of_hope", 150);
  c.ticks(3);
  const ranis = owned(player, 8244);
  assert.ok(ranis, "he is here for the player");
  disarm(ranis);
  const flailOnly = "Ranis can only be harmed by the Ivandis flail.";
  const airborne = "Ranis is airborne - deal with his vyrewatch first!";
  const vyrewatchOnly = "Your weapon cannot harm the vyrewatch - only the Ivandis flail or Rod of Ivandis can.";
  const fire = { spell: "Fire Wave" };
  assert.deepEqual(await nothing(c, ranis, "Fire Wave", fire), { made: [], landed: [flailOnly] });
  assert.deepEqual(await nothing(c, ranis, "Fire Wave, then the flail", { ...fire, between: () => c.wield(I.IVANDIS_FLAIL) }), { made: [], landed: [flailOnly] });
  await hurts(c, ranis, "the flail");
  assert.deepEqual((await hurts(c, ranis, "the flail, then none", { ...fire, between: () => c.unwield() })).landed, []);
  await c.wield(I.IVANDIS_FLAIL);

  // He takes off at 65% of his hitpoints: what was on its way misses him, what is made after that pays nothing.
  const takeOff = () => core.CombatFactory.addPendingHit(new core.PendingHit(player, ranis, core.CombatFactory.MELEE_COMBAT,
    { damage: 200, delay: 0, rollAccuracy: false, experience: false }));
  const late = await strike(c, ranis, { ...fire, between: takeOff });
  assert.ok(late.paid > late.own, "rolled before he took off");
  assert.equal(late.took, 200, "only the hit that sent him up");
  assert.deepEqual(late.landed.filter((line) => line === airborne), [airborne]);
  // In the air he is his flying form, which has no Attack (cache npc 8246): an attack on him is refused outright.
  c.ticks(6);
  c.hits.length = c.lines.length = 0;
  await c.cast(ranis, fire.spell);
  c.ticks(6);
  assert.deepEqual({ hits: c.hits.length, lines: c.lines.splice(0) }, { hits: 0, lines: ["You can't attack this npc."] });
  const vyrewatch = owned(player, 8256);
  assert.ok(vyrewatch, "his vyrewatch fight for him");
  disarm(vyrewatch);
  vyrewatch.setHitpoints(5000);
  await hurts(c, vyrewatch, "the flail", fire);
  await c.unwield();
  assert.deepEqual((await nothing(c, vyrewatch, "Fire Wave", fire)).landed, [vyrewatchOnly]);
});

test("the dagannoth mother takes the weakness of the colour she has as the hit is made", async (t) => {
  const c = enter(t, LIGHTHOUSE_CAVE);
  const { player } = c;
  stageOf(player, "horror_from_the_deep", 5);
  PM.emitCustomEvent("npc-dialogue:action", { player, npcId: N.JOSSIK_2, stepId: "yh8sGI" });
  const [WHITE, BLUE] = [N.DAGANNOTH_MOTHER_4, N.DAGANNOTH_MOTHER_5];
  c.ticks(9);
  const mother = owned(player, WHITE);
  assert.ok(mother, "she is ashore, white");
  disarm(mother);
  mother.setHitpoints(5000);
  await nothing(c, mother, "Water Wave, white", { spell: "Water Wave", wait: 0 });
  await hurts(c, mother, "Wind Wave, white", { spell: "Wind Wave" });
  while (!c.lines.includes("The Dagannoth changes to blue...")) c.ticks(1);
  assert.equal(mother.getId(), BLUE);
  await nothing(c, mother, "Wind Wave, blue", { spell: "Wind Wave", wait: 5 });
  // 30 ticks to the next colour. rsprox.com bddf481588aa420ea6249abd7f2f843b, ticks 2192-2194: she changes on the tick it lands.
  await hurts(c, mother, "Water Wave, on its way as she turns orange", {
    spell: "Water Wave", wait: 0, between: () => { while (mother.getId() === BLUE) c.ticks(1); },
  });
});

test("a Mage Arena II follower takes its own god's spell alone", async (t) => {
  const c = enter(t, [FOLLOWER_POINT[0], FOLLOWER_POINT[1] - 6, 0]);
  const { player } = c;
  player.setAttribute("mage-arena:charge:saradomin", 100);
  const justiciar = Followers.summon(player, MageArenaII.followerByKey("saradomin"), FOLLOWER_POINT);
  disarm(justiciar);
  c.ticks(3);
  assert.equal(justiciar.getId(), N.JUSTICIAR_ZACHARIAH_2);
  justiciar.setHitpoints(5000);
  await c.wield(I.SARADOMIN_STAFF);
  await hurts(c, justiciar, "Saradomin Strike", { spell: "Saradomin Strike" });
  await nothing(c, justiciar, "Fire Wave", { spell: "Fire Wave" });
  await c.bow();
  await nothing(c, justiciar, "an arrow");
});

test("the dragonfire shield's blast pays Defence for what it does, nothing at a cyclops", async (t) => {
  for (const [id, check] of [[N.CYCLOPS_10, nothing], [N.HILL_GIANT, hurts]]) {
    const c = enter(t);
    const npc = monster(t, id, 2);
    const shield = new core.Item(I.DRAGONFIRE_SHIELD, 1); // full
    c.player.getEquipment().setItem(core.Equipment.SHIELD_SLOT, shield);
    c.ticks(1);
    await c.dispatch({ type: "widget_action", widgetId: WORN_SHIELD, groupId: WORN_SHIELD >>> 16, childId: WORN_SHIELD & 0xffff, slot: -1, buttonNum: 2, itemId: I.DRAGONFIRE_SHIELD });
    c.player.getSkillManager().setCurrentLevels(S.DEFENCE, 5000, false); // it rolls its own accuracy, on Defence
    t.mock.method(Math, "random", () => 0.5);
    await check(c, npc, "the blast", { wait: 0 });
    t.mock.restoreAll();
    assert.equal(shield.getMetaValue("dragonfire-shield"), 49, "it was the blast");
    World.getNpcs().remove(npc);
  }
});

test("no spell pays at a Royal Titans wall, the one that clears it either", async (t) => {
  const c = enter(t);
  const { player } = c;
  const session = Area._test.createSession();
  session.players.push(player);
  Area._test.placeInArena(session, player);
  const entry = player.getLocation().clone();
  t.after(() => { session.area.destroy(); World.process(); });
  for (let i = 0; i < 40 && !session.eldric?.isRegistered(); i++) c.ticks(1);
  for (const titan of [session.branda, session.eldric]) titan.setAttribute(Shared.ARMED_AT_ATTRIBUTE, Infinity); // no walls of their own
  for (const [titan, hint, right, wrong] of [[session.branda, Shared.FIRE_HINT, "Water Wave", "Fire Wave"], [session.eldric, Shared.ICE_HINT, "Fire Wave", "Water Wave"]]) {
    player.moveTo(entry); // off any row: a wall can't rise under the player
    Specials.startRow(titan, player);
    c.ticks(Shared.ROW_SPAWN_TICKS + 1);
    const walls = [...session.rows];
    assert.equal(walls.length, 5);
    const middle = walls[2];
    const splats = [], show = middle.addTickHit.bind(middle);
    middle.addTickHit = (splat) => { splats.push(splat.getDamage()); show(splat); };
    const unpaid = async (spell, wait) => {
      const { paid, took, made, landed } = await strike(c, middle, { spell, wait });
      assert.deepEqual({ paid, took, made }, { paid: 0, took: 0, made: [] }, spell);
      return landed;
    };
    assert.deepEqual(await unpaid(wrong, 1), [hint]);
    assert.ok(session.rows.has(middle), "still there");
    splats.length = 0;
    assert.deepEqual(await unpaid(right, 5), []);
    assert.deepEqual(walls.filter((wall) => session.rows.has(wall)), [walls[0], walls[4]], "it and the ones either side are gone");
    assert.deepEqual(splats, [], "with no hitsplat"); // rsprox 235/03402, tick 720
    c.ticks(Shared.ROW_LIFETIME_TICKS);
  }
});
