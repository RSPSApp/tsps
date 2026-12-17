// Run after `yarn build`: node --test tests/skotizo-loot-wiring.test.cjs
// Skotizo's kill with every plugin loaded (Wiki: Skotizo, Konar quo Maten, Brimstone key, Reanimated
// demon spawn, Dark Ankou): a lair kill on Konar's Catacombs greater-demon task counts once for the
// task and drops its loot on his tile for the killer, a brimstone key among it; Skotos comes through
// the Pets plugin rather than onto the floor; and his reanimated demon spawns and dark ankou drop
// nothing. While one of these deaths is handled every chance hits: a death hook registered before the
// plugins makes Math.random 0, and one registered after them puts it back, so each table, tertiary,
// totem and key roll lands.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { SkillManager } = require("../dist/game/content/skill/SkillManager");
const Data = require("../plugins/skills/slayer/Data.Slayer");
const Tasks = require("../plugins/skills/slayer/Tasks.Slayer");
const Keys = require("../plugins/skills/slayer/Keys.Slayer");
const Common = require("../plugins/bosses/skotizo/Common.Skotizo");
const Lair = require("../plugins/bosses/skotizo/Lair.Skotizo");

const core = PluginManager.getCoreApi();
const KONAR = 8;
const SKOTOS = 21273;
const DARK_CLAW = 21275;
const JAR_OF_DARKNESS = 19701;
const DARK_TOTEM = 19685;
const ANCIENT_SHARD = 19677;
/** The drop table's ensouled demon head (ItemIdentifiers' ENSOULED_DEMON_HEAD is 13501). */
const ENSOULED_DEMON_HEAD = 13502;
const INFERNAL_ASHES = 25778;
const BRIMSTONE_KEY = 23083;

const taskId = (name) => [...Data.get().taskById.values()].find((task) => task.displayName === name).id;
const varp = (player, name) => player.getPacketSender().getVarp(CacheDefinitions.getVarpId(name));
const tileOf = (location) => [location.getX(), location.getY(), location.getZ()].join(",");

test("a lair kill on Konar's Catacombs task drops every unique for the killer, Skotos follows through the Pets plugin, and his adds drop nothing", async (t) => {
  const oldBots = process.env.DISABLE_PLAYER_BOTS, oldSubmit = core.TaskManager.submit, random = Math.random;
  const oldError = console.error, errors = [], tasks = new Set(), actors = [], sessions = [], ownedNpcs = new Set();
  const groundBefore = new Set(core.World.getItems());
  let started = false;
  process.env.DISABLE_PLAYER_BOTS = "1";
  t.after(() => {
    Math.random = random;
    try {
      for (const task of tasks) if (task.isRunning()) task.stop();
      for (const session of sessions) for (const monster of session.area.getNpcs()) ownedNpcs.add(monster);
      for (const session of sessions) {
        if (!session.area.isDestroyed() && session.area.hasMember(session.player)) session.area.leave(session.player, false);
        if (!session.ended) session.end();
      }
      for (const actor of actors) {
        PluginManager.emitPlayerLogout({ player: actor, username: actor.getUsername() });
        if (actor.isRegistered()) core.World.getPlayers().removes(actor);
      }
      for (const item of [...core.World.getItems()]) {
        if (!groundBefore.has(item) && actors.some((actor) => item.getOwner() === actor.getUsername())) core.ItemOnGroundManager.deregister(item);
      }
      core.ItemOnGroundManager.process();
      if (started) PluginManager.emitServerShutdown({});
      for (const task of tasks) if (task.isRunning()) task.stop();
      core.World.process();
      assert.ok(sessions.every((session) => session.ended && session.area.isDestroyed()), "fixture lairs are destroyed");
      assert.ok([...ownedNpcs].every((monster) => !monster.isRegistered() && !core.World.getAddNPCQueue().includes(monster)), "fixture NPCs, the pet among them, are removed");
      assert.ok([...tasks].every((task) => !task.isRunning()), "fixture tasks are stopped");
      assert.deepEqual(errors, [], "execution and teardown have no hidden plugin errors");
    } finally {
      core.TaskManager.submit = oldSubmit; console.error = oldError;
      if (oldBots === undefined) delete process.env.DISABLE_PLAYER_BOTS; else process.env.DISABLE_PLAYER_BOTS = oldBots;
    }
  });
  core.TaskManager.submit = function (...args) { if (args[0]) tasks.add(args[0]); return oldSubmit.apply(this, args); };
  console.error = (...args) => { errors.push(args.map(String).join(" ")); return oldError.apply(console, args); };
  await CachePipeline.initialize(path.resolve(__dirname, ".."));

  // Death hooks run in the order they were registered: this one before every plugin's, `last`'s after them.
  const lucky = new Set(), deaths = new Set(), rolled = new Map(), taskKills = [];
  PluginManager.createApi("SkotizoLootLuckFirst").onNpcDeath(({ npc }) => {
    if (lucky.has(npc)) Math.random = () => 0;
  });
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  const last = PluginManager.createApi("SkotizoLootLuckLast");
  last.onNpcDeath(({ npc }) => {
    if (!lucky.has(npc)) return;
    Math.random = random;
    deaths.add(npc);
  });
  // Each kill's loot once every plugin has edited it (the Pets plugin takes its pet out).
  last.onCustomEvent("npc-drops:roll", (event) => {
    if (lucky.has(event.npc)) rolled.set(event.npc, event.drops.map((drop) => drop.itemId ?? drop.id));
  });
  last.onCustomEvent("slayer:task-kill", ({ npc, offTask }) => {
    if (lucky.has(npc)) taskKills.push({ npc, offTask: offTask === true });
  });
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1662, 10049);
  core.RegionManager.loadMapFiles(2257, 5650);
  PluginManager.emitServerStartup({}); started = true;
  assert.equal(CacheDefinitions.getObjId("konar_key"), BRIMSTONE_KEY, "Konar's key is the brimstone key");

  const channel = () => ({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
  const player = new Player(new PlayerSession(channel())); actors.push(player);
  player.setUsername("skloot"); player.setLongUsername(core.Misc.stringToLongBigInt("skloot"));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(1662, 10049, 0));
  assert.equal(core.World.getPlayers().add(player), true); player.needsPlacement = false;
  const skills = player.getSkillManager();
  skills.setExperience(core.Skill.SLAYER, SkillManager.getExperienceForLevel(99));
  skills.setMaxLevel(core.Skill.SLAYER, 99); skills.setCurrentLevel(core.Skill.SLAYER, 99, true);

  // Konar's greater demons in the Catacombs of Kourend: the real task varps, as her assignment sets them.
  const area = [...Data.get().areas.values()].find((entry) => entry.id === 1);
  assert.equal(area.name, "Catacombs of Kourend");
  const sender = player.getPacketSender();
  sender.sendConfig(CacheDefinitions.getVarpId("slayer_target"), taskId("Greater Demons"));
  sender.sendConfig(CacheDefinitions.getVarpId("slayer_count"), 5);
  sender.sendConfig(CacheDefinitions.getVarpId("slayer_count_original"), 5);
  sender.sendVarbit(CacheDefinitions.getVarbitId("slayer_master"), KONAR);
  sender.sendConfig(CacheDefinitions.getVarpId("slayer_area"), area.id);
  assert.deepEqual([Tasks.current(player).masterId, Tasks.current(player).area.id], [KONAR, area.id]);

  const session = Lair.arrive(player); sessions.push(session);
  const { fight } = session, boss = fight.boss;
  for (const monster of session.area.getNpcs()) ownedNpcs.add(monster);
  // His adds as the fight makes them: a summon's spawns near the player, and a dark ankou.
  fight.summon();
  const spawns = [...fight.minions];
  assert.equal(spawns.length, Common.DATA.minions.count, "the summon raises its spawns");
  fight.ankou = fight.spawnNpc(Common.DATA.npcs.ankou, session.randomTile(1));
  assert.ok(fight.ankou, "the dark ankou rises");
  const adds = [...spawns, fight.ankou];
  for (const monster of adds) ownedNpcs.add(monster);
  const bossTile = tileOf(boss.getLocation());
  // The world's own ground spawns appeared at startup, so the loot is what lands from here on.
  const groundBeforeKills = new Set(core.World.getItems());

  for (const monster of [...adds, boss]) {
    lucky.add(monster);
    monster.getCombat().addDamage(player, monster.getMaxHitpoints());
    monster.setHitpoints(0);
  }
  for (let i = 0; i < 60 && deaths.size < lucky.size; i++) core.World.process();
  assert.equal(Math.random, random, "chances are random again once the deaths are handled");
  assert.equal(deaths.size, lucky.size, "Skotizo and every add die to the player");
  assert.deepEqual(errors, [], "no plugin reports an error while the deaths are handled");

  // The adds roll nothing even when every chance hits: no table, and the lair is not the Catacombs' floor.
  for (const monster of adds) {
    assert.deepEqual(rolled.get(monster), [], `NPC ${monster.getId()}'s death rolls and drops nothing`);
  }
  assert.ok(taskKills.filter(({ npc }) => npc !== boss).every(({ offTask }) => offTask), "no add counts for the task");

  // Skotizo's loot: every unique and tertiary, on his tile, for the killer only.
  const loot = core.World.getItems().filter((item) => !groundBeforeKills.has(item));
  assert.ok(loot.length > 0 && loot.every((item) => item.getOwner() === player.getUsername()), "only the killer gets the loot");
  assert.deepEqual([...new Set(loot.map((item) => tileOf(item.getPosition())))], [bossTile], "all of it on Skotizo's tile");
  const ids = loot.map((item) => item.getItem().getId());
  for (const [id, name] of [[DARK_CLAW, "dark claw"], [JAR_OF_DARKNESS, "jar of darkness"], [DARK_TOTEM, "whole dark totem"],
    [ENSOULED_DEMON_HEAD, "ensouled demon head"], [INFERNAL_ASHES, "infernal ashes"], [ANCIENT_SHARD, "ancient shards"],
    [BRIMSTONE_KEY, "brimstone key (Konar task)"]]) {
    assert.ok(ids.includes(id), `${name} on the ground`);
  }

  // Skotos: rolled, then taken by the Pets plugin, following the player and insured.
  const follower = player.getAttribute("pets:current");
  if (follower) ownedNpcs.add(follower);
  assert.equal(ids.includes(SKOTOS), false, "Skotos is no ground item");
  assert.equal(rolled.get(boss).includes(SKOTOS), false, "the Pets plugin took Skotos out of the loot");
  assert.equal(follower?.isRegistered?.(), true, "a pet follows the player");
  assert.equal(follower.getId(), core.NpcIdentifiers.SKOTOS_2, "the follower is Skotos");
  assert.ok((player.getAttribute("pets.owned") ?? []).includes(SKOTOS), "Skotos is insured");

  // Kill credit: once for Konar's task, and his key chance is the Wiki's for his level.
  assert.equal(varp(player, "slayer_count"), 4, "the kill counts once for Konar's Catacombs task");
  assert.deepEqual(taskKills.filter(({ npc }) => npc === boss).map(({ offTask }) => offTask), [false], "one on-task kill for Skotizo");
  assert.equal(Keys.chance({ denominator: Keys.brimstoneDenominator }, boss), 1 / 56, "{{Brimstone rarity|321}}: 1/56");
});
