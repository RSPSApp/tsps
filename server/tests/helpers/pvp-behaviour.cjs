// What a PvP bot must do, seen from the outside: a fight played tick by tick on the real server,
// recorded as what anyone in the game could see (tiles, hitpoints, prayers, the freeze timer, the
// special bar, worn and carried items, vengeance, what was said). Nothing here reads the bot's
// script, its state or its engine, so the same scenarios hold any implementation of pvp_fighter to
// the behaviour written down in docs/agents/pvp-behaviour.md.
//
// Each scenario runs in a fresh process (node tests/helpers/pvp-behaviour.cjs <scenario>): the whole
// server with BotScripts and no population of its own, bots deployed on pvp_fighter through
// bots:control (as the agent MCP and ::bots do), and stand-in humans for them to fight. Math.random
// is seeded and Date.now moves 600 ms a tick, so a scenario plays the same way every time; the
// checks in tests/pvp-behaviour.test.cjs are properties ("it ate", "it froze the human"), not traces.
"use strict";

const path = require("node:path");

const ROOT = path.resolve(__dirname, "../..");
const START_CLOCK = 1_800_000_000_000;
const TICK_MS = 600;

const HUMAN_MELEE = {
  skills: { attack: 70, strength: 70, defence: 70, hitpoints: 70, prayer: 43 },
  equipment: ["Rune scimitar", "Rune full helm", "Rune platebody", "Rune platelegs", "Rune kiteshield"],
};
const HUMAN_STRONG = {
  skills: { attack: 99, strength: 99, defence: 99, hitpoints: 99, prayer: 70 },
  equipment: ["Abyssal whip", "Dragon defender", "Fighter torso", "Rune platelegs", "Helm of neitiznot", "Amulet of glory", "Barrows gloves", "Dragon boots"],
};

/**
 * `bots` are deployed on pvp_fighter with these parameters at `at` (the plan row's `setup` too, when
 * given); `humans` stand where they are put and, with `fights`, attack the nearest bot when not
 * fighting. `emptyInventory` empties the bots' inventories on their second tick (once their kit is on); `noFood` takes only the food
 * (on the twentieth), `noRunes` the runes. `humansLast` gives the humans their hitpoints back every tick, for a fight that goes on to the end.
 */
const SCENARIOS = {
  edge_melee: {
    seed: 8, ticks: 260,
    bots: [{ at: [3100, 3660], params: { profile: "standard", kit: "zerker_venge_ags", hotspot: "roaming" } }],
    humans: [{ at: [3096, 3662], setup: HUMAN_MELEE, fights: true }],
  },
  idle_human: {
    seed: 3, ticks: 80,
    bots: [{ at: [3100, 3800], params: { profile: "standard", kit: "main_whip", hotspot: "roaming" } }],
    humans: [{ at: [3103, 3803], setup: HUMAN_STRONG, fights: false }],
  },
  veteran_prays: {
    seed: 53, ticks: 60,
    bots: [{ at: [3100, 3800], params: { profile: "veteran", kit: "dhalberd_venge_ags", hotspot: "roaming" } }],
    humans: [{ at: [3102, 3802], setup: HUMAN_STRONG, fights: true }],
  },
  ancient_staff: {
    seed: 7, ticks: 40,
    bots: [{ at: [3100, 3800], params: { profile: "standard", kit: "nh_pure", hotspot: "roaming" } }],
    humans: [{ at: [3102, 3802], setup: { skills: { ...HUMAN_STRONG.skills, defence: 1, attack: 60 }, equipment: ["Dragon scimitar"] }, fights: true }],
  },
  outmatched: {
    seed: 5, ticks: 400,
    bots: [{ at: [3100, 3800], params: { profile: "novice", kit: "granite_fifty_def", hotspot: "roaming" } }],
    // A bot whose quests are done swaps its gear (2ccc9528c5) and its specials kill HUMAN_STRONG in 40 ticks, before it needs a second
    // meal; a human in the best armour and with the Fire cape outlasts it, as the scenario's name says.
    humans: [{ at: [3102, 3802], setup: { skills: HUMAN_STRONG.skills, equipment: ["Abyssal whip", "Dragon defender", "Bandos chestplate", "Bandos tassets", "Helm of neitiznot", "Amulet of torture", "Barrows gloves", "Dragon boots", "Fire cape"] }, fights: true }],
  },
  rusher_specs: {
    seed: 41, ticks: 200,
    bots: [{ at: [3100, 3660], params: { profile: "veteran", kit: "dds_rusher", hotspot: "roaming" } }],
    humans: [{ at: [3096, 3662], setup: HUMAN_MELEE, fights: true }],
  },
  // No food: once hurt, it must get away (run, or teleport below level 20).
  no_food: {
    seed: 11, ticks: 200, emptyInventory: true,
    bots: [{ at: [3100, 3690], params: { profile: "standard", kit: "main_whip", hotspot: "roaming", retreatChance: 100 } }],
    humans: [{ at: [3102, 3692], setup: HUMAN_STRONG, fights: true }],
  },
  // Its food gone at level 17: it teleports out, and once left alone the plan puts it back where it was, restocked.
  // They must be fighting by the tick its food goes: a bot left alone then is just restocked where it stands. Their combat levels are
  // 15 apart (107 and 122), so both have to stand at level 15 or deeper, wherever the bot wanders; the f2p pair (76 and 85) may stand at 14.
  teleports_out: {
    seed: 13, ticks: 160, noFood: true,
    bots: [{ at: [3100, 3650], params: { profile: "standard", kit: "main_whip", hotspot: "roaming", retreatChance: 100 } }],
    humans: [{ at: [3102, 3652], setup: HUMAN_STRONG, fights: true }],
  },
  teleports_out_f2p: {
    seed: 11, ticks: 160, noFood: true,
    bots: [{ at: [3100, 3630], params: { profile: "standard", kit: "f2p_rune_tank", hotspot: "roaming", retreatChance: 100 } }],
    humans: [{ at: [3102, 3632], setup: HUMAN_MELEE, fights: true }],
  },
  // A mage whose runes run out: the ancient staff casts Ice Barrage with water, blood and death runes, and with none it fights on with the
  // dark bow it carries. (A kit with no staff carries no runes: there is nothing to run out of.) The human lasts: a bot's special can kill one.
  out_of_runes: {
    seed: 7, ticks: 60, noRunes: true, humansLast: true,
    bots: [{ at: [3100, 3800], params: { profile: "elite", kit: "elite_ancients_dbow", hotspot: "roaming" } }],
    humans: [{ at: [3102, 3802], setup: HUMAN_STRONG, fights: true }],
  },
};

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function play(name) {
  const scenario = SCENARIOS[name];
  if (!scenario) throw new Error(`No scenario ${name}; there are ${Object.keys(SCENARIOS).join(", ")}`);

  delete process.env.DISABLE_PLAYER_BOTS;
  const req = (file) => require(path.join(ROOT, file));
  if (!process.env.PLAYER_SAVE_DATABASE_PATH) require("./isolated-plugin-runtime.cjs")("pvp-behaviour");
  req("dist/Server").Server.installProductionPathResolver();
  require("./pvp-mode-off.cjs");
  const { CachePipeline } = req("dist/game/cache/CachePipeline");
  const { PluginManager: PM } = req("dist/plugins/PluginManager");
  const { RegionManager } = req("dist/game/collision/RegionManager");
  const { Player } = req("dist/game/entity/impl/player/Player");
  const { BotPlayerSession } = req("dist/net/BotPlayerSession");
  const { WeaponInterfaceManager } = req("dist/game/content/combat/WeaponInterfaceManager");
  const { AreaManager } = req("dist/game/model/areas/AreaManager");
  const { PrayerHandler } = req("dist/game/content/PrayerHandler");
  const { planSetup, applySetup } = req("plugins/accounts/setup/Setup.AccountSetup");

  let random = seeded(scenario.seed);
  Math.random = () => random();
  let clock = START_CLOCK;
  Date.now = () => clock;
  performance.now = () => clock - START_CLOCK;
  PM.pluginConfigCache = { "Bots:allowedActivities": ["developer"] };
  const quiet = { log: console.log, info: console.info, warn: console.warn };
  console.log = console.info = console.warn = () => {};
  try {
    await CachePipeline.initialize(ROOT);
    PM.loadFromDirectory(path.join(ROOT, "plugins"));
    PM.emitServerStartup({});
    RegionManager.init();
  } finally {
    Object.assign(console, quiet);
  }
  const core = PM.getCoreApi();
  const World = core.World;
  const step = () => {
    clock += TICK_MS;
    World.process();
  };
  step();
  step();

  const places = [...scenario.bots, ...scenario.humans].map(({ at }) => at);
  const loaded = new Set();
  for (const [x, y] of places) {
    for (const dx of [-64, 0, 64]) for (const dy of [-64, 0, 64]) {
      const key = `${(x + dx) >> 6},${(y + dy) >> 6}`;
      if (!loaded.has(key)) {
        loaded.add(key);
        RegionManager.loadMapFiles(x + dx, y + dy);
      }
    }
  }
  random = seeded(scenario.seed);
  World.processCycle = 1000;
  clock = START_CLOCK + 3_600_000;

  const said = [];
  const listen = (player) => {
    const forceChat = player.forceChat.bind(player);
    player.forceChat = (text) => {
      said.push({ name: player.getUsername(), text: String(text) });
      return forceChat(text);
    };
  };

  const humans = scenario.humans.map(({ at, setup, fights }, i) => {
    const session = new BotPlayerSession();
    session.getChannel = () => ({ readyState: 1 });
    const player = new Player(session, new core.Location(at[0], at[1], at[2] ?? 0));
    player.setUsername(`Human${i + 1}`);
    player.setAttribute("bot-skip-persistence", true);
    if (!World.getPlayers().add(player)) throw new Error("No room for the human");
    for (let tick = 0; tick < 4 && player.isNeedsPlacement(); tick++) World.process();
    player.needsPlacement = false;
    player.setRegistered(true);
    applySetup(player, planSetup(setup, core), core);
    WeaponInterfaceManager.assign(player);
    player.setArea(AreaManager.get(player.getLocation()));
    listen(player);
    return { player, fights };
  });

  const usernames = scenario.bots.map(({ at, params, setup }, i) => {
    const event = { action: "deploy", script: "pvp_fighter", params, count: 1, names: [`DevBot${i + 1}`], location: { x: at[0], y: at[1], z: at[2] ?? 0 }, source: "behaviour", ...(setup ? { setup } : {}) };
    PM.emitCustomEvent("bots:control", event);
    if (event.error) throw new Error(event.error);
    return event.result.spawned[0];
  });
  const online = (username) => [...World.getPlayers()].find((p) => p?.getUsername() === username && p.isRegistered?.());
  for (let tick = 0; tick < 4 && !usernames.every(online); tick++) World.process();
  const bots = usernames.map((username) => {
    const player = online(username);
    if (!player) throw new Error(`${username} did not spawn`);
    listen(player);
    return player;
  });

  const { gameData } = require("../../plugins/player-sdk/data/Data.PlayerSdk");
  const { STATUS_ATTRIBUTE } = require("../../plugins/player-sdk/runtime/ScriptRuntime.PlayerSdk");
  const PRAYERS = Object.entries(PrayerHandler).filter(([key, value]) => /^[A-Z_]+$/.test(key) && Number.isInteger(value));
  const ids = (container) => container.getItems().filter((item) => item && item.getId() > 0).map((item) => [item.getId(), item.getAmount()]);
  const look = (player, isBot) => {
    const at = player.getLocation();
    if (isBot) {
      const status = player.getAttribute(STATUS_ATTRIBUTE);
      if (status?.error) throw new Error(player.getUsername() + ": " + status.error);
    }
    return {
      at: [at.getX(), at.getY(), at.getZ()],
      hp: player.getHitpoints(),
      maxHp: player.getSkillManager().getMaxLevel(core.Skill.HITPOINTS),
      prayer: player.getSkillManager().getCurrentLevel(core.Skill.PRAYER),
      prayers: PRAYERS.filter(([, id]) => PrayerHandler.isActivated(player, id)).map(([key]) => key),
      sinceSwing: player.getCombat().ticksSinceSwing(),
      target: player.getCombat().getTarget?.()?.getUsername?.() ?? null,
      spec: player.getSpecialPercentage?.() ?? null,
      frozen: player.getTimers().has(core.TimerKey.FREEZE),
      venged: player.hasVengeanceReturn?.() === true,
      equipment: ids(player.getEquipment()),
      inventory: ids(player.getInventory()),
      online: !!player.isRegistered?.(),
    };
  };

  const nearestBot = (human) => bots
    .filter((bot) => bot.isRegistered?.() && bot.getHitpoints() > 0)
    .map((bot) => ({ bot, d: bot.getLocation().getDistance(human.getLocation()) }))
    .filter(({ d }) => d <= 12)
    .sort((a, b) => a.d - b.d)[0]?.bot ?? null;

  // What Ice Barrage costs besides the staff's elements: taking these from the bag is what leaves the staff with nothing to cast.
  const CASTING_RUNES = [core.ItemIdentifiers.WATER_RUNE, core.ItemIdentifiers.BLOOD_RUNE, core.ItemIdentifiers.DEATH_RUNE];
  const ticks = [];
  for (let tick = 0; tick < scenario.ticks; tick++) {
    // After its first ticks, when its account's setup has given it its kit.
    if (scenario.emptyInventory && tick === 2) for (const bot of bots) bot.getInventory().resetItems().refreshItems();
    const taken = scenario.noFood && tick === 20 ? (id) => gameData().isFood(id) : scenario.noRunes && tick === 10 ? (id) => CASTING_RUNES.includes(id) : null;
    if (taken) for (const bot of bots) {
      const inventory = bot.getInventory();
      inventory.getItems().forEach((item, slot) => { if (item?.getId() > 0 && taken(item.getId())) inventory.getItems()[slot] = new core.Item(-1, 0); });
      inventory.refreshItems();
    }
    if (scenario.humansLast) for (const { player } of humans) player.setHitpoints(player.getSkillManager().getMaxLevel(core.Skill.HITPOINTS));
    for (const { player, fights } of humans) {
      if (!fights || player.getHitpoints() <= 0 || player.getCombat().getTarget()) continue;
      const foe = player.getCombat().getAttacker?.() ?? nearestBot(player);
      if (foe) player.getCombat().attack(foe);
    }
    step();
    await new Promise((resolve) => setImmediate(resolve));
    const seen = { tick, said: said.splice(0) };
    for (const player of bots) seen[player.getUsername()] = look(player, true);
    for (const { player } of humans) seen[player.getUsername()] = look(player, false);
    ticks.push(seen);
  }
  const items = { runes: CASTING_RUNES, staff: core.ItemIdentifiers.ANCIENT_STAFF, bow: core.ItemIdentifiers.DARK_BOW };
  return { scenario: name, seed: scenario.seed, items, bots: usernames, humans: humans.map(({ player }) => player.getUsername()), ticks };
}

if (require.main === module) {
  play(process.argv[2]).then((result) => {
    process.stdout.write(`\n@@BEHAVIOUR@@${JSON.stringify(result)}\n`, () => process.exit(0));
  }, (error) => {
    process.stderr.write(`${error.stack ?? error}\n`);
    process.exit(1);
  });
}

module.exports = { SCENARIOS, play };
