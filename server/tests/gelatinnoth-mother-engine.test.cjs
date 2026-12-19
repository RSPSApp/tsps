// Run after `yarn build`: node --test tests/gelatinnoth-mother-engine.test.cjs
//
// The Gelatinnoth Mother's weakness (plugins/npcs/GelatinnothMother.plugin.js) through the engine:
// a real Player, the real NPC definitions, hits queued with CombatFactory.addPendingHit (which pays
// the XP) and landed by the NPC's HitQueue, with the plugins registered through the real plugin API
// in load order (minigames/NightmareZone before npcs/GelatinnothMother).
//
// - A wrong-style hit gives no XP: it is zeroed as it is queued, before the XP (review of #7513, 1).
// - The Nightmare Zone's Recurrent damage reads the 0 she takes, not the rolled damage (review, 2).
// - A hit queued in her weakness that lands after she changes colour still does nothing.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const core = PluginManager.getCoreApi();
const HERE = { x: 3222, y: 3218 };
const WHITE_NORMAL = 6373; // nzone_hundred_minion5_air_normal: weak to air spells
const ORANGE_NORMAL = 6374; // nzone_hundred_minion5_melee_normal: weak to melee
let Mother, Common, PowerUps, nextIndex = 7513;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  new NpcDefinitionLoader().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(HERE.x, HERE.y);
  // Load order: plugins/minigames/ before plugins/npcs/, as PluginManager.loadFromDirectory walks them.
  require("../plugins/minigames/NightmareZone.plugin").register(PluginManager.createApi("NightmareZone"));
  Mother = require("../plugins/npcs/GelatinnothMother.plugin");
  Mother.register(PluginManager.createApi("GelatinnothMother"));
  Common = require("../plugins/minigames/nightmarezone/Common.NightmareZone");
  PowerUps = require("../plugins/minigames/nightmarezone/PowerUps.NightmareZone");
});

function scene(t, npcId) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++);
  player.setUsername("Gelatinnoth" + player.getIndex());
  player.setRights(core.PlayerRights.NONE);
  player.setAttribute("bot-skip-persistence", true);
  player.setRegistered(true);
  player.setLocation(new core.Location(HERE.x, HERE.y, 0));
  player.setNeedsPlacement(false);
  t.mock.method(player, "sendMessage", () => {});
  for (const skill of core.Skill.values()) {
    player.getSkillManager().setMaxLevel(skill, 99);
    player.getSkillManager().setCurrentLevel(skill, 99);
  }
  const npc = core.NPC.create(npcId, new core.Location(HERE.x, HERE.y + 1, 0));
  npc.isRegistered = () => true;
  npc.setNeedsPlacement(false);
  const tasks = [];
  t.mock.method(core.TaskManager, "submit", (task) => { task.setRunning(true); tasks.push(task); });
  const originalCycle = core.World.processCycle;
  t.after(() => {
    core.World.processCycle = originalCycle;
    for (const task of tasks) task.stop();
    npc.getCombat().getHitQueue().clear();
    for (const player of [...Common.dreams.keys()]) Common.dreams.delete(player);
  });
  /** Runs one game tick's tasks, then lands her due hits. */
  function tick() {
    core.World.processCycle++;
    for (let i = tasks.length - 1; i >= 0; i--) {
      const task = tasks[i];
      if (!(task.isRunning() && task.execute() !== false)) tasks.splice(i, 1);
    }
    npc.getCombat().getHitQueue().process(core.World.getProcessCycle());
  }
  return { player, npc, tick, tasks };
}

function xp(player) {
  const skills = player.getSkillManager();
  return { attack: skills.getExperience(core.Skill.ATTACK), hitpoints: skills.getExperience(core.Skill.HITPOINTS) };
}

/** A 20-damage melee hit, queued as a player's attack is. */
function meleeHit(player, npc, delay = 0) {
  const hit = new core.PendingHit(player, npc, new core.MeleeCombatMethod(), { damage: 20, rollAccuracy: false, delay });
  hit.setTotalDamage(20);
  core.CombatFactory.addPendingHit(hit);
  return hit;
}

test("a wrong-style hit on her pays no combat XP (white 6373, melee)", (t) => {
  const { player, npc, tick } = scene(t, WHITE_NORMAL);
  const before = xp(player);
  const hp = npc.getHitpoints();
  const hit = meleeHit(player, npc);
  assert.equal(hit.getTotalDamage(), 0, "zeroed as it is queued");
  assert.deepEqual(xp(player), before, "no Attack or Hitpoints XP");
  for (let i = 0; i < 3; i++) tick();
  assert.equal(npc.getHitpoints(), hp);
});

test("a hit in her weakness pays the XP for its damage (orange 6374, melee)", (t) => {
  const { player, npc, tick } = scene(t, ORANGE_NORMAL);
  const before = xp(player);
  const hp = npc.getHitpoints();
  meleeHit(player, npc);
  const after = xp(player);
  // Her Wiki infobox has no XP bonus, so the formula's +7.5% applies (240 hitpoints, 150 defence bonuses).
  assert.equal(after.attack - before.attack, 86, "4 XP a damage at the formula's +7.5%");
  assert.ok(after.hitpoints - before.hitpoints >= 26, `Hitpoints XP: ${after.hitpoints - before.hitpoints}`);
  for (let i = 0; i < 3; i++) tick();
  assert.equal(npc.getHitpoints(), hp - 20);
});

/** A Rumble dream with Recurrent damage active, as Dream.NightmareZone would make it. */
function recurrentDream(player, npc) {
  const state = { tick: 10, npcs: new Set([npc]), dream: { mode: "rumble" } };
  PowerUps.powerState(state).active.recurrent = state.tick + 75;
  Common.dreams.set(player, state);
  npc.__nightmareZone = { player };
  assert.equal(PowerUps.active(state, "recurrent"), true);
}

test("Recurrent damage does not copy a hit she blocked: white 6373 stays at full health", (t) => {
  const { player, npc, tick } = scene(t, WHITE_NORMAL);
  recurrentDream(player, npc);
  const hp = npc.getHitpoints();
  meleeHit(player, npc);
  for (let i = 0; i < 4; i++) tick();
  assert.equal(npc.getHitpoints(), hp);
});

test("Recurrent damage copies a hit in her weakness: orange 6374 takes 20, then 15", (t) => {
  const { player, npc, tick } = scene(t, ORANGE_NORMAL);
  recurrentDream(player, npc);
  const hp = npc.getHitpoints();
  meleeHit(player, npc);
  for (let i = 0; i < 4; i++) tick();
  assert.equal(npc.getHitpoints(), hp - 20 - 15);
});

test("a hit in her weakness that lands after she changes colour does nothing, Recurrent included", (t) => {
  const { player, npc, tick } = scene(t, ORANGE_NORMAL);
  recurrentDream(player, npc);
  const hp = npc.getHitpoints();
  meleeHit(player, npc); // her first fight starts her 30-tick cycle
  for (let i = 0; i < 28; i++) tick();
  assert.equal(npc.getId(), ORANGE_NORMAL);
  assert.equal(npc.getHitpoints(), hp - 20 - 15);
  const late = meleeHit(player, npc, 3);
  assert.equal(late.getTotalDamage(), 20, "orange: melee is her weakness as it is queued");
  for (let i = 0; i < 6; i++) tick();
  assert.equal(npc.getId(), 6378, "she turned brown (earth) while it flew");
  assert.equal(npc.getHitpoints(), hp - 20 - 15, "it lands as 0 and Recurrent copies nothing");
});

/** A 20-damage spell, queued as a player's cast is (MagicCombatMethod.hits sets the spell first). */
function spellHit(player, npc, key) {
  const spell = core.CombatSpells[key];
  player.getCombat().setCastSpell(spell);
  const hit = new core.PendingHit(player, npc, new core.MagicCombatMethod(), { damage: 20, rollAccuracy: false }).setSpell(spell);
  hit.setTotalDamage(20);
  core.CombatFactory.addPendingHit(hit);
  return hit;
}

test("white 6373 takes an air spell, with its Magic XP, and blocks a water spell, without", (t) => {
  const { player, npc, tick } = scene(t, WHITE_NORMAL);
  const magic = () => player.getSkillManager().getExperience(core.Skill.MAGIC);
  const hp = npc.getHitpoints();
  let before = magic();
  assert.equal(spellHit(player, npc, "WIND_STRIKE").getTotalDamage(), 20);
  assert.equal(magic() - before, 43, "2 Magic XP a damage at the formula's +7.5%");
  before = magic();
  assert.equal(spellHit(player, npc, "WATER_STRIKE").getTotalDamage(), 0);
  assert.equal(magic(), before, "none for the blocked water spell");
  for (let i = 0; i < 3; i++) tick();
  assert.equal(npc.getHitpoints(), hp - 20);
});
