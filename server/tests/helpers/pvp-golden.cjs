// Golden traces of the PvP bots: real fights, played tick by tick, written down so a change to the
// PvP engine (its port onto the player SDK, above all) can be held to what the bots did before.
//
// Each scenario runs in a fresh process (node tests/helpers/pvp-golden.cjs <scenario>): the whole
// server with BotScripts and no population of its own, PvP bots deployed on the pvp_fighter script
// with their profile and kit pinned, and a stand-in human for them to find (the engine seeks
// real players only). Math.random is seeded and Date.now is a clock that moves 600 ms a tick, so a
// scenario plays the same way every time. The process prints the scenario's trace as JSON: for
// every participant, a line each time its state changes, and the bots' effects (PvpEffects).
//
// tests/pvp-golden.test.cjs compares the traces with tests/fixtures/pvp-golden.json, and writes
// them with PVP_GOLDEN_RECORD=1.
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
 * The scenarios: `bots` are deployed on pvp_fighter with these parameters, at `at`; `humans` stand
 * where they are put and fight back (`fights`: attack the nearest bot when not fighting). A human
 * stands where the Wilderness level lets the bot and it attack each other. Every tile is open and
 * reachable from the others (3094,3660 is walled in: a bot there can never be reached).
 */
const SCENARIOS = {
  edge_melee: {
    seed: 8, ticks: 260,
    bots: [{ at: [3100, 3660], params: { profile: "standard", kit: "zerker_venge_ags", hotspot: "roaming" } }],
    humans: [{ at: [3096, 3662], setup: HUMAN_MELEE, fights: true }],
  },
  halberd_to_ags: {
    seed: 53, ticks: 45,
    bots: [{ at: [3100, 3800], params: { profile: "veteran", kit: "dhalberd_venge_ags", hotspot: "roaming" } }],
    humans: [{ at: [3102, 3802], setup: HUMAN_STRONG, fights: true }],
  },
  ancient_staff: {
    seed: 7, ticks: 24,
    bots: [{ at: [3100, 3800], params: { profile: "standard", kit: "nh_pure", hotspot: "roaming" } }],
    humans: [{ at: [3102, 3802], setup: { skills: { ...HUMAN_STRONG.skills, defence: 1, attack: 60 }, equipment: ["Dragon scimitar"] }, fights: true }],
  },
  step_away: {
    seed: 7, ticks: 32,
    bots: [{ at: [3100, 3800], params: { profile: "standard", kit: "main_whip", hotspot: "roaming", fightsPerHour: 0 } }],
    humans: [{ at: [3100, 3799], setup: { ...HUMAN_STRONG, equipment: ["Abyssal whip"] }, fights: false }],
  },
  frozen_click: {
    seed: 7, ticks: 32,
    bots: [{ at: [3100, 3800], params: { profile: "standard", kit: "main_whip", hotspot: "roaming", fightsPerHour: 0 } }],
    humans: [{ at: [3100, 3799], setup: { ...HUMAN_STRONG, equipment: ["Abyssal whip"] }, fights: false }],
  },
  deep_wild_nh: {
    seed: 23, ticks: 300,
    bots: [{ at: [3100, 3800], params: { profile: "elite", kit: "sotd_hybrid_claws", hotspot: "roaming" } }],
    humans: [{ at: [3102, 3802], setup: HUMAN_STRONG, fights: true }],
  },
  outmatched_eats_and_runs: {
    seed: 5, ticks: 360,
    bots: [{ at: [3100, 3800], params: { profile: "novice", kit: "granite_fifty_def", hotspot: "roaming" } }],
    humans: [{ at: [3102, 3802], setup: HUMAN_STRONG, fights: true }],
  },
  ornate_maul: {
    seed: 6, ticks: 28,
    bots: [{ at: [3100, 3660], params: { profile: "veteran", kit: "gmaul_rusher", hotspot: "roaming" } }],
    humans: [{ at: [3096, 3662], setup: HUMAN_MELEE, fights: true }],
  },
  rusher_specs: {
    seed: 41, ticks: 200,
    bots: [{ at: [3100, 3660], params: { profile: "veteran", kit: "dds_rusher", hotspot: "roaming" } }],
    humans: [{ at: [3096, 3662], setup: HUMAN_MELEE, fights: true }],
  },
  f2p_binder: {
    seed: 53, ticks: 260,
    bots: [{ at: [3100, 3800], params: { profile: "standard", kit: "f2p_bind_blast", hotspot: "roaming" } }],
    humans: [{ at: [3103, 3803], setup: HUMAN_MELEE, fights: true }],
  },
  // PvP-only bots with no human to fight pick each other: a fight, retreats and re-engagements.
  // The human does not fight back or attack first, but it is a real player inside the level range, so a bot
  // may choose it once its rival has retreated; which seeds do depends on the random draws (checked with seeds
  // 1 to 6 before and after the Infernal shale deposit started drawing: three of six seeds each time).
  bots_fight_each_other: {
    seed: 2, ticks: 360,
    bots: [
      { at: [3102, 3660], params: { profile: "standard", kit: "karils_venge_ags", hotspot: "roaming" } },
      { at: [3098, 3664], params: { profile: "veteran", kit: "blowpipe_venge_ags", hotspot: "roaming" } },
    ],
    humans: [{ at: [3096, 3662], setup: HUMAN_STRONG, fights: false }],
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
  req("dist/Server").Server.installProductionPathResolver();
  // Recorded on the shipped world (PvpMode off), not each machine's gitignored world.local.json:
  // PvP mode hands out the locked prayers and pays blood money for a kill.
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
  const Effects = req("plugins/bots/bot-scripts/pvp/PvpEffects.BotScripts");

  // The clock and the random numbers run from boot, so what the world draws at start-up (a
  // plugin's first event, a timer) is the same every time too.
  // Each call site draws from its own stream while the server boots: which plugin loads first
  // (and so draws first) must not change what any of them draws.
  // A call site is keyed by its file relative to the checkout, line and column: no absolute path,
  // so the draws are the same in any checkout.
  const streams = new Map();
  const root = ROOT.replace(/\\/g, "/");
  const siteKey = (frame) => frame.replace(/\\/g, "/").replace(/file:\/\/\/?/g, "").split(root).join("").trim();
  Math.random = () => {
    const site = siteKey(new Error().stack.split("\n")[2] ?? "");
    let stream = streams.get(site);
    if (!stream) {
      let hash = scenario.seed;
      for (let i = 0; i < site.length; i++) hash = (Math.imul(hash, 31) + site.charCodeAt(i)) | 0;
      stream = seeded(hash);
      streams.set(site, stream);
    }
    return stream();
  };
  let clock = START_CLOCK;
  Date.now = () => clock;
  // Timers (SecondsTimer) read the monotonic clock: it is the same clock.
  performance.now = () => clock - START_CLOCK;
  // No population: the world is the scenario's.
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
  // Script routines are installed on the first tick after startup.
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

  // From here on, the same numbers every time.
  Math.random = seeded(scenario.seed);
  if (process.env.PVP_GOLDEN_RANDOM_LOG) {
    const random = Math.random;
    const log = [];
    Math.random = () => {
      log.push(new Error().stack.split("\n").slice(2, 6).map((l) => l.trim().replace(/\(.*\/(plugins|dist)\//, "($1/")).join(" < "));
      return random();
    };
    process.on("exit", () => require("node:fs").writeFileSync(process.env.PVP_GOLDEN_RANDOM_LOG, log.join("\n")));
  }
  World.processCycle = 1000;
  clock = START_CLOCK + 3_600_000;

  const humans = scenario.humans.map(({ at, setup, fights }, i) => {
    const session = new BotPlayerSession();
    // A connected client, as far as the bots can tell: they seek real players only.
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
    return { player, fights };
  });

  const usernames = scenario.bots.map(({ at, params }, i) => {
    const event = { action: "deploy", script: "pvp_fighter", params, count: 1, names: [`DevBot${i + 1}`], location: { x: at[0], y: at[1], z: at[2] ?? 0 }, source: "golden" };
    PM.emitCustomEvent("bots:control", event);
    if (event.error) throw new Error(event.error);
    return event.result.spawned[0];
  });
  // A deployed bot enters the world on a tick.
  const online = (username) => [...World.getPlayers()].find((p) => p?.getUsername() === username && p.isRegistered?.());
  for (let tick = 0; tick < 4 && !usernames.every(online); tick++) World.process();
  const bots = usernames.map((username) => {
    const player = online(username);
    if (!player) throw new Error(`${username} did not spawn`);
    return player;
  });

  const { pvpRuntime } = req("plugins/bots/bot-scripts/pvp/PvpFight.BotScripts");
  const items = (container) => container.getItems()
    .map((item) => (item && item.getId() > 0 ? (item.getAmount() > 1 ? `${item.getId()}x${item.getAmount()}` : `${item.getId()}`) : ""))
    .join(",").replace(/,+$/, "");
  const PRAYERS = Object.entries(PrayerHandler).filter(([key, value]) => /^[A-Z_]+$/.test(key) && Number.isInteger(value));
  const { STATUS_ATTRIBUTE } = require("../../plugins/player-sdk/ScriptRuntime.PlayerSdk");
  const describe = (player, isBot) => {
    const at = player.getLocation();
    const combat = player.getCombat();
    const target = combat.getTarget?.()?.getUsername?.() ?? "-";
    const parts = [
      `${at.getX()},${at.getY()},${at.getZ()}`,
      `hp ${player.getHitpoints()}`,
      `pray ${player.getSkillManager().getCurrentLevel(core.Skill.PRAYER)}`,
      `on [${PRAYERS.filter(([, id]) => PrayerHandler.isActivated(player, id)).map(([key]) => key).join(" ")}]`,
      `target ${target}`,
      `spec ${player.getSpecialPercentage?.() ?? "-"}${player.isSpecialActivated?.() ? "*" : ""}`,
      `frozen ${player.getTimers().has(core.TimerKey.FREEZE) ? "y" : "n"}`,
      `eq ${items(player.getEquipment())}`,
      `inv ${items(player.getInventory())}`,
    ];
    if (isBot) {
      // A paused script can still auto-retaliate. Never record that as a healthy fight.
      const status = player.getAttribute(STATUS_ATTRIBUTE);
      if (status?.error) throw new Error(player.getUsername() + ": " + status.error);
      const pvp = pvpRuntime().statesByName.get(player.getUsername())?.pvp;
      parts.push(`phase ${pvp?.phase ?? "-"}${pvp?.retreat ? " retreat" : ""}`, `foe ${pvp?.targetUsername ?? "-"}`);
    }
    return parts.join(" | ");
  };

  const participants = [...bots.map((player) => ({ player, isBot: true })), ...humans.map(({ player }) => ({ player, isBot: false }))];
  const lines = {};
  const last = new Map();
  for (const { player } of participants) lines[player.getUsername()] = [];
  const effects = [];
  const trace = Effects.startTrace();

  const nearestBot = (human) => bots
    .filter((bot) => bot.isRegistered?.() && bot.getHitpoints() > 0)
    .map((bot) => ({ bot, d: bot.getLocation().getDistance(human.getLocation()) }))
    .filter(({ d }) => d <= 12)
    .sort((a, b) => a.d - b.d)[0]?.bot ?? null;

  let client;
  if (name === "step_away" || name === "frozen_click") {
    pvpRuntime().statesByName.get(usernames[0]).roaming.nextWalkAt = Infinity;
    const human = humans[0].player;
    human.setAutoRetaliate(false);
    // Attach the input queue while keeping the opponent human during combat.
    human.setPlayerBot(true);
    core.attachBotInput(human);
    human.setPlayerBot(false);
    const { PlayerSDK } = req("plugins/player-sdk/Sdk.PlayerSdk");
    client = new PlayerSDK({ core, username: human.getUsername(), owner: human });
  }
  for (let tick = 0; tick < scenario.ticks; tick++) {
    for (const { player, fights } of humans) {
      if (!fights || player.getHitpoints() <= 0 || player.getCombat().getTarget()) continue;
      const foe = player.getCombat().getAttacker?.() ?? nearestBot(player);
      if (foe) player.getCombat().attack(foe);
    }
    if (client && tick === 2) client.client.write.interactPlayer(bots[0].getIndex(), "Attack");
    if (client && tick === 4) {
      if (name === "frozen_click") humans[0].player.getTimers().registers(core.TimerKey.FREEZE, 25);
      client.client.write.walk(3100, 3798);
    }
    step();
    await new Promise((resolve) => setImmediate(resolve));
    for (const { player, isBot } of participants) {
      const name = player.getUsername();
      const line = describe(player, isBot);
      if (last.get(name) !== line) {
        last.set(name, line);
        lines[name].push(`${tick} ${line}`);
      }
    }
    for (const effect of trace.splice(0)) effects.push(`${tick} ${JSON.stringify(effect)}`);
  }
  Effects.stopTrace();
  return { scenario: name, seed: scenario.seed, ticks: scenario.ticks, lines, effects };
}

if (require.main === module) {
  play(process.argv[2]).then((result) => {
    // Exit once the pipe has taken it all: a large trace is written in parts.
    process.stdout.write(`\n@@GOLDEN@@${JSON.stringify(result)}\n`, () => process.exit(0));
  }, (error) => {
    process.stderr.write(`${error.stack ?? error}\n`);
    process.exit(1);
  });
}

module.exports = { SCENARIOS, play };
