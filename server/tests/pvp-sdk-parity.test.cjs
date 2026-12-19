// Run after `yarn build`: node --test tests/pvp-sdk-parity.test.cjs
//
// Parity harness for the PvP bots' effects (plugins/bots/bot-scripts/pvp/PvpEffects.BotScripts.js).
// Each scenario is played twice from the same start, with the same random numbers: once with the
// direct calls the PvP brain made before it clicked (`Direct` below, kept here as the reference),
// once with the client clicks that replace them. The game state after the effect, and a few ticks
// later, has to match, and so does the effect trace.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
// The shipped world, PvpMode off, whatever world.local.json says: PvP mode hands out the locked prayers.
require("./helpers/pvp-mode-off.cjs");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { BotPlayerSession } = require("../dist/net/BotPlayerSession");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { PrayerHandler } = require("../dist/game/content/PrayerHandler");
const { MagicSpellbook } = require("../dist/game/model/MagicSpellbook");
const { CombatSpells } = require("../dist/game/content/combat/magic/CombatSpells");
const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const { Inventory } = require("../dist/game/model/container/impl/Inventory");
const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");
const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const Effects = require("../plugins/bots/bot-scripts/pvp/PvpEffects.BotScripts");
const { asTurn, playerServer } = require("../plugins/player-sdk/Queries.PlayerSdk");

// The reference every click is held to: the PvP brain's effects as it made them before they
// were clicks (the game's handlers, called directly), recording its own trace.
const { directEffects } = require("./helpers/pvp-direct-effects.cjs");
let directTrace = [];

let core;
let nextIndex = 1900;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  RegionManager.init();
  RegionManager.loadMapFiles(AT.x, AT.y);
});
after(() => PM.emitServerShutdown({}));

// Level 20 Wilderness, open ground north of the Edgeville ditch.
const AT = { x: 3094, y: 3660 };
const I = () => core.ItemIdentifiers;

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

function fighter(name, dx = 0) {
  const p = new Player(new BotPlayerSession(), new core.Location(AT.x + dx, AT.y, 0));
  p.setUsername(`${name}${nextIndex}`);
  p.setPlayerBot(true);
  p.setAttribute("bot-skip-persistence", true);
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS, core.Skill.RANGED, core.Skill.PRAYER, core.Skill.MAGIC]) {
    p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  }
  p.setHitpoints?.(99);
  assert.equal(core.World.getPlayers().add(p), true);
  for (let tick = 0; tick < 4 && p.isNeedsPlacement(); tick++) core.World.process();
  p.needsPlacement = false;
  p.setRegistered(true);
  WeaponInterfaceManager.assign(p);
  p.setArea(AreaManager.get(p.getLocation()));
  const said = [];
  const send = p.getPacketSender().sendMessage.bind(p.getPacketSender());
  p.getPacketSender().sendMessage = (message, ...rest) => { said.push(message); return send(message, ...rest); };
  p.said = said;
  return p;
}

function cleanup(players) {
  for (const p of players) {
    TaskManager.cancelTasks(p.getIndex());
    if (core.World.getPlayers().get(p.getIndex()) === p) core.World.getPlayers().remove(p);
  }
}

const items = (container) => container.getItems().map((item) => (item && item.getId() > 0 ? `${item.getId()}x${item.getAmount()}` : "")).join(",");

function snapshot(p, target) {
  const combat = p.getCombat();
  return {
    tile: [p.getLocation().getX(), p.getLocation().getY()],
    hitpoints: p.getHitpoints(),
    prayer: p.getSkillManager().getCurrentLevel(core.Skill.PRAYER),
    prayers: [...PrayerHandler.PROTECTION_PRAYERS, PrayerHandler.PIETY, PrayerHandler.PROTECT_ITEM, PrayerHandler.SMITE]
      .filter((id) => PrayerHandler.isActivated(p, id)),
    inventory: items(p.getInventory()),
    equipment: items(p.getEquipment()),
    combatTarget: combat.getTarget()?.getUsername?.()?.replace(/\d+$/, "") ?? null,
    castSpell: combat.getCastSpell?.()?.spellId?.() ?? null,
    autocast: combat.getAutocastSpell?.()?.spellId?.() ?? null,
    special: [p.isSpecialActivated?.() === true, p.getSpecialPercentage?.() ?? null],
    autoRetaliate: p.autoRetaliateReturn(),
    running: p.isRunningReturn(),
    // Area music a watched client is played (its unlocks pick a track at random) is the world's, not the effect's.
    said: p.said.filter((line) => !/^You have unlocked a new music track/.test(line)),
    target: target ? { hitpoints: target.getHitpoints(), frozen: target.getTimers().has(core.TimerKey.FREEZE) } : null,
  };
}

/** Plays `scenario` from a fresh start in one mode; returns the state after the effect and after `ticks`. */
function play(mode, scenario, { ticks = 0, seed = 7 } = {}) {
  // The same world each time: the same cycle (bots take turns on a stride keyed to it), no NPCs
  // drawing random numbers, and the same random numbers.
  const World = core.World;
  World.processCycle = 1000;
  const npcs = World.processNpcMechanics;
  World.processNpcMechanics = () => {};
  const realNow = Date.now;
  let clock = 1_800_000_000_000;
  Date.now = () => clock;
  const process_ = World.process;
  World.process = function (...args) { clock += 600; return process_.apply(this, args); };
  const random = Math.random;
  // Ambient world content (hunter traps, storms, catapults) draws on its own timers; the fight
  // gets its own stream so both modes roll the same dice for the same swings.
  const fight = seeded(seed);
  const ambient = seeded(seed + 1);
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 200;
  Math.random = () => (/content[\\/]combat|orderedPlayersForCycle|BarrowsEquipment|PvpEffects|pvp/i.test(new Error().stack) ? fight() : ambient());
  const players = [];
  nextIndex += 1;
  try {
    const bot = fighter("parity");
    players.push(bot);
    const target = scenario.target ? fighter("target", 1) : null;
    if (target) players.push(target);
    scenario.setup?.(bot, target);
    // Every bot the SDK drives is mirrored (its session has a frame tap), so it is told what a client is told: both modes alike,
    // from the state the setup made (as the SDK's first read starts the mirror), and it sees the others a tick later.
    for (const p of players) require("../plugins/player-sdk/ClientView.PlayerSdk").track(p, core.World);
    core.World.process(); // a client sees the others from its next player sync, as at login
    directTrace = [];
    const fx = mode === "direct" ? directEffects({}, directTrace) : Effects;
    Effects.startTrace();
    // The effects are the bot's own: they run as its turn (one script = one player's brain).
    const returned = asTurn(playerServer(bot), () => scenario.act(bot, target, fx));
    const clicked = Effects.stopTrace();
    // The bot's clicks are acted on at its turn, later in the same tick (the brain runs before the turns), as a client's are.
    if (mode !== "direct") bot.getSession().processPackets();
    const trace = (mode === "direct" ? directTrace : clicked).map(({ player, ...rest }) => JSON.parse(JSON.stringify(rest).replace(/(player:[a-z]+)\d+/g, "$1")));
    const now = snapshot(bot, target);
    for (let i = 0; i < ticks; i++) core.World.process();
    return { returned, trace, now, later: snapshot(bot, target) };
  } finally {
    Math.random = random;
    Error.stackTraceLimit = limit;
    Date.now = realNow;
    World.process = process_;
    World.processNpcMechanics = npcs;
    cleanup(players);
  }
}

function withoutDamage({ hitpoints, target, said, ...rest }) {
  return { ...rest, said: said.filter((line) => !/\d+ damage|You eat|heal/i.test(line)), target: target && {} };
}

function assertParity(scenario, options) {
  const direct = play("direct", scenario, options);
  const sdk = play("sdk", scenario, options);
  assert.deepEqual(sdk.trace, direct.trace, "the same decisions");
  assert.deepEqual(sdk.returned, direct.returned, "the same result for the brain");
  assert.deepEqual(sdk.now, direct.now, "the same state in the deciding tick");
  // Hit rolls are not reproducible run to run even in one mode (direct against direct differs:
  // the engine's turn order and timers draw on shared global state), so the later state is
  // compared without damage: who fights whom, the spell, runes and gear used, prayers. (A freeze lands on the accuracy roll.)
  assert.deepEqual(withoutDamage(sdk.later), withoutDamage(direct.later), "the same state ticks later");
  return { direct, sdk };
}

test("prayers: on and off through the prayer buttons", () => {
  const { sdk } = assertParity({
    act(bot, target, fx) {
      fx.prayerOn(bot, PrayerHandler.PROTECT_FROM_MELEE);
      fx.prayerOn(bot, PrayerHandler.PIETY);
      fx.prayerOn(bot, PrayerHandler.PROTECT_ITEM);
      fx.prayerOff(bot, PrayerHandler.PIETY);
    },
  }, { ticks: 3 });
  assert.deepEqual(sdk.now.prayers, [PrayerHandler.PROTECT_FROM_MELEE, PrayerHandler.PROTECT_ITEM]);
});

test("eating and drinking: the first inventory option, read back in the same tick", () => {
  const { sdk } = assertParity({
    setup(bot) {
      bot.getInventory().set(0, new core.Item(I().SHARK, 1));
      bot.getInventory().set(1, new core.Item(I().SUPER_RESTORE_4_, 1));
      bot.setHitpoints(40);
      bot.getSkillManager().setCurrentLevels(core.Skill.PRAYER, 10, false);
    },
    act(bot, target, fx) {
      return [
        fx.itemAction(bot, I().SHARK, 0),
        fx.itemAction(bot, I().SUPER_RESTORE_4_, 1),
      ];
    },
  }, { ticks: 2 });
  assert.equal(sdk.now.hitpoints, 60, "the shark healed 20");
  assert.ok(sdk.now.prayer > 10, "the restore restored prayer");
});

test("weapon and ammunition switches through Wield", () => {
  assertParity({
    setup(bot) {
      bot.getInventory().set(0, new core.Item(I().RUNE_SCIMITAR, 1));
      bot.getInventory().set(1, new core.Item(I().MAGIC_SHORTBOW, 1));
      bot.getInventory().set(2, new core.Item(I().RUNE_ARROW, 100));
    },
    act(bot, target, fx) {
      fx.equip(bot, I().MAGIC_SHORTBOW, 1);
      fx.equip(bot, I().RUNE_ARROW, 2);
      fx.equip(bot, I().RUNE_SCIMITAR, 0);
    },
  });
});

test("Attack on a player, and the fight that follows", () => {
  const { sdk } = assertParity({
    target: true,
    setup(bot) {
      bot.getEquipment().setItem(Equipment.WEAPON_SLOT, new core.Item(I().RUNE_SCIMITAR, 1));
      WeaponInterfaceManager.assign(bot);
    },
    act(bot, target, fx) {
      fx.attack(bot, target);
    },
  }, { ticks: 6 });
  assert.equal(sdk.now.combatTarget, "target");
});

test("Ice Barrage and Tele Block cast on a player", () => {
  const barrage = assertParity({
    target: true,
    setup(bot) {
      bot.setSpellbook(MagicSpellbook.ANCIENT);
      bot.getInventory().set(0, new core.Item(I().WATER_RUNE, 100));
      bot.getInventory().set(1, new core.Item(I().BLOOD_RUNE, 100));
      bot.getInventory().set(2, new core.Item(I().DEATH_RUNE, 100));
    },
    act(bot, target, fx) {
      fx.castOn(bot, target, CombatSpells.ICE_BARRAGE.getSpell?.() ?? CombatSpells.ICE_BARRAGE);
    },
  }, { ticks: 6 });
  assert.notEqual(barrage.sdk.later.inventory, barrage.sdk.now.inventory, "the cast went off and used runes");
  assertParity({
    target: true,
    setup(bot) {
      bot.setSpellbook(MagicSpellbook.NORMAL);
      bot.getInventory().set(0, new core.Item(I().LAW_RUNE, 100));
      bot.getInventory().set(1, new core.Item(I().CHAOS_RUNE, 100));
      bot.getInventory().set(2, new core.Item(I().DEATH_RUNE, 100));
    },
    act(bot, target, fx) {
      fx.castOn(bot, target, CombatSpells.TELEBLOCK.getSpell?.() ?? CombatSpells.TELEBLOCK);
    },
  }, { ticks: 6 });
});

test("special attack through the spec bar", () => {
  const { sdk } = assertParity({
    setup(bot) {
      bot.getEquipment().setItem(Equipment.WEAPON_SLOT, new core.Item(I().DRAGON_DAGGER_P_PLUS_PLUS_ ?? I().DRAGON_DAGGER, 1));
      WeaponInterfaceManager.assign(bot);
    },
    act(bot, target, fx) {
      return fx.specialAttack(bot);
    },
  });
  assert.equal(sdk.returned, true, "the bar was clicked");
  assert.equal(sdk.now.special[0], true, "and the special attack is on after the bot's turn");
});

test("autocast set through the combat tab's spell selector", () => {
  const { sdk } = assertParity({
    setup(bot) {
      bot.setSpellbook(MagicSpellbook.ANCIENT);
      bot.getEquipment().setItem(Equipment.WEAPON_SLOT, new core.Item(I().ANCIENT_STAFF, 1));
      WeaponInterfaceManager.assign(bot);
    },
    act(bot, target, fx) {
      fx.autocast(bot, CombatSpells.ICE_BARRAGE.getSpell?.() ?? CombatSpells.ICE_BARRAGE);
    },
  });
  assert.ok(sdk.now.autocast != null, "autocasting Ice Barrage");
  assertParity({
    setup(bot) {
      bot.setSpellbook(MagicSpellbook.ANCIENT);
      bot.getEquipment().setItem(Equipment.WEAPON_SLOT, new core.Item(I().ANCIENT_STAFF, 1));
      WeaponInterfaceManager.assign(bot);
      asTurn(playerServer(bot), () => Effects.autocast(bot, CombatSpells.ICE_BARRAGE.getSpell?.() ?? CombatSpells.ICE_BARRAGE));
    },
    act(bot, target, fx) {
      fx.autocast(bot, null);
    },
  });
});

test("a pvp_fighter bot clicks through its own SDK, acted on at its turn as a client's click is", () => {
  const bot = fighter("bound");
  try {
    const sent = [];
    const { PlayerSDK } = require("../plugins/player-sdk/Sdk.PlayerSdk");
    const sdk = new PlayerSDK({ core, username: bot.getUsername(), owner: bot });
    const send = sdk.send.bind(sdk);
    sdk.send = (message) => { sent.push(message.type); return send(message); };
    Effects.bindSdk(bot, sdk);
    assert.equal(Effects.boundSdk(bot), sdk);
    Effects.prayerOn(bot, PrayerHandler.PROTECT_FROM_MELEE);
    assert.ok(!PrayerHandler.isActivated(bot, PrayerHandler.PROTECT_FROM_MELEE), "queued: not acted on inside the call");
    assert.deepEqual(sent, ["widget_action"]);
    bot.getSession().processPackets();
    assert.equal(PrayerHandler.isActivated(bot, PrayerHandler.PROTECT_FROM_MELEE), true, "acted on at the bot's turn");
    Effects.unbindSdk(bot, { other: true });
    assert.equal(Effects.boundSdk(bot), sdk, "another SDK cannot unbind it");
    Effects.unbindSdk(bot, sdk);
    assert.equal(Effects.boundSdk(bot), null);
    // Unbound (a bot on any routine eating when hit): the click goes through the bot's own client
    // (sdk.admin.client), on its own turn.
    asTurn(playerServer(bot), () => Effects.prayerOff(bot, PrayerHandler.PROTECT_FROM_MELEE));
    bot.getSession().processPackets(); // its turn
    assert.ok(!PrayerHandler.isActivated(bot, PrayerHandler.PROTECT_FROM_MELEE));
    // Outside any player's turn the engine only reads: acting throws.
    assert.throws(() => Effects.prayerOn(bot, PrayerHandler.PROTECT_FROM_MELEE), /one script = one player's brain/);
    // And on another player's turn too: a script acts only on its own player.
    const other = fighter("other", 1);
    try {
      assert.throws(() => asTurn(playerServer(other), () => Effects.prayerOn(bot, PrayerHandler.PROTECT_FROM_MELEE)), /one script = one player's brain/);
    } finally {
      cleanup([other]);
    }
    assert.equal(PrayerHandler.isActivated(bot, PrayerHandler.PROTECT_FROM_MELEE), false);
    assert.deepEqual(sent, ["widget_action"], "not through the unbound SDK");
  } finally {
    cleanup([bot]);
  }
});

test("auto retaliate and run settings", () => {
  // One change of each a tick: a second change in the same tick would read the setting the client was last sent, as a client does.
  const { sdk } = assertParity({
    act(bot, target, fx) {
      fx.setAutoRetaliate(bot, false);
      fx.setRunning(bot, false);
    },
  });
  assert.equal(sdk.now.autoRetaliate, false);
});

test("a PvP kit's style and free-to-play are read from its gear, and a hotspot draws kits in its band", () => {
  const { listKits, kitIsF2p, kitStyle, kitCombatLevel, getKit } = require("../plugins/bots/bot-scripts/pvp/PvpKits.BotScripts");
  const { buildPvpMetadata, getPvpProfile } = require("../plugins/bots/bot-scripts/pvp/PvpAssignment.BotScripts");
  const { getWildernessHotspot } = require("../plugins/bots/bot-scripts/pvp/WildernessHotspotRegistry.BotScripts");
  // The free-to-play kits are named so; reading it from the gear keeps members items out of them.
  for (const kit of listKits()) assert.equal(kitIsF2p(kit), kit.id.startsWith("f2p_"), kit.id);
  assert.equal(kitStyle(getKit("zerker_whip")), "melee");
  assert.equal(kitStyle(getKit("karils_venge_ags")), "range");
  assert.equal(kitStyle(getKit("ancients_hybrid")), "hybrid");
  for (const id of ["edge_low", "edge_mid", "edge_mains", "varrock_ditch"]) {
    const hotspot = getWildernessHotspot(id);
    for (let i = 0; i < 40; i++) {
      const metadata = buildPvpMetadata({ hotspotId: id });
      const kit = getKit(metadata.kitId);
      assert.equal(kitIsF2p(kit), hotspot.f2p, `${id}: ${kit.id}`);
      assert.equal(metadata.preferredCombatStyle, kitStyle(kit));
      const band = hotspot.combatLevelRange;
      const level = kitCombatLevel(kit, getPvpProfile(metadata.profileId));
      if (band) assert.ok(level >= band.min && level <= band.max, `${id}: ${kit.id} is level ${level}`);
    }
  }
  assert.equal(buildPvpMetadata({ hotspotId: "edge_mid", style: "range" }).preferredCombatStyle, "range");
});

test("canPray follows the unlocks the server enforces, so a bot falls back to a prayer it has", () => {
  const { PvpCombatExecutionNode } = require("../plugins/bots/bot-scripts/pvp/PvpCombatExecutionNode.BotScripts");
  const bot = fighter("lock");
  const target = fighter("foe", 1);
  try {
    asTurn(playerServer(bot), () => {
      const S = require("../plugins/bots/bot-scripts/pvp/Game.BotScripts").server();
      // 99 Prayer and Defence, no Knight Waves and no scroll: the prayer book greys these out.
      assert.equal(S.client.queries.canPray(bot, PrayerHandler.PIETY), false);
      assert.equal(S.client.queries.canPray(bot, PrayerHandler.CHIVALRY), false);
      assert.equal(S.client.queries.canPray(bot, PrayerHandler.RIGOUR), false);
      assert.equal(S.client.queries.canPray(bot, PrayerHandler.ULTIMATE_STRENGTH), true);
      // The client learns an unlock from the varbit the server sends (PrayerUnlocks syncUnlocks).
      bot.setAttribute("prayer:rigour-unlocked", true);
      PM.emitCustomEvent("prayer:sync-unlocks", { player: bot });
      assert.equal(S.client.queries.canPray(bot, PrayerHandler.RIGOUR), true);
      bot.setAttribute("prayer:rigour-unlocked", false);
      PM.emitCustomEvent("prayer:sync-unlocks", { player: bot });
      assert.equal(S.client.queries.canPray(bot, PrayerHandler.RIGOUR), false);
      // A read Deadeye scroll makes the Eagle Eye slot Deadeye, which needs 62 Prayer.
      bot.getSkillManager().setMaxLevels(core.Skill.PRAYER, 50, false).setCurrentLevels(core.Skill.PRAYER, 50, true);
      assert.equal(S.client.queries.canPray(bot, PrayerHandler.EAGLE_EYE), true);
      bot.setAttribute(PrayerHandler.DEADEYE_UNLOCKED_ATTRIBUTE, true);
      PM.emitCustomEvent("prayer:sync-unlocks", { player: bot });
      assert.equal(S.client.queries.canPray(bot, PrayerHandler.EAGLE_EYE), false);
      bot.setAttribute(PrayerHandler.DEADEYE_UNLOCKED_ATTRIBUTE, false);
      PM.emitCustomEvent("prayer:sync-unlocks", { player: bot });
      bot.getSkillManager().setMaxLevels(core.Skill.PRAYER, 99, false).setCurrentLevels(core.Skill.PRAYER, 99, true);
      const node = new PvpCombatExecutionNode({});
      node.reviewPrayers(bot, { pvp: { hotspotId: "edge_mains" } }, target, Date.now(), { confidenceTier: 2 });
      bot.getSession().processPackets();
      assert.ok(!PrayerHandler.isActivated(bot, PrayerHandler.PIETY), "locked Piety stays off");
      assert.ok(!PrayerHandler.isActivated(bot, PrayerHandler.RIGOUR), "locked Rigour stays off");
    });
  } finally {
    cleanup([bot, target]);
  }
});

test("asking canPray changes nothing: a Fight Pits champion keeps its skull", () => {
  const T = require("../plugins/minigames/TzhaarFightPits.plugin")._test;
  const bot = fighter("champ");
  try {
    T.endGame(bot);
    assert.equal(T.isChampion(bot), true);
    const said = bot.said.length;
    asTurn(playerServer(bot), () => {
      const S = require("../plugins/bots/bot-scripts/pvp/Game.BotScripts").server();
      // Switching an overhead prayer on would drop the skull; asking whether it could must not.
      for (const id of [PrayerHandler.PROTECT_FROM_MELEE, PrayerHandler.SMITE, PrayerHandler.PIETY]) S.client.queries.canPray(bot, id);
    });
    bot.getSession().processPackets();
    assert.equal(T.isChampion(bot), true, "the champion's skull stays");
    assert.equal(bot.getSkullIconId(), 1, "the red champion skull is still drawn");
    // A watched client is played its area's music; nothing else is said.
    assert.deepEqual(bot.said.slice(said).filter((line) => !/^You have unlocked a new music track/.test(line)), [], "no message");
    assert.ok(!PrayerHandler.isActivated(bot, PrayerHandler.PROTECT_FROM_MELEE));
  } finally {
    T.dropChampionSkull({ player: bot });
    cleanup([bot]);
  }
});

test("a standard PvP bot activates an offensive prayer alongside Smite", () => {
  const { PvpCombatExecutionNode } = require("../plugins/bots/bot-scripts/pvp/PvpCombatExecutionNode.BotScripts");
  const bot = fighter("pray");
  const target = fighter("foe", 1);
  try {
    const node = new PvpCombatExecutionNode({});
    const state = { pvp: { hotspotId: "edge_mains" } };
    asTurn(playerServer(bot), () => {
      node.reviewPrayers(bot, state, target, Date.now(), { confidenceTier: 2 });
      bot.getSession().processPackets();
      assert.ok(PrayerHandler.isActivated(bot, PrayerHandler.SMITE));
      assert.ok(node.resolveOffensivePrayerPriority(state, "melee").some(id => PrayerHandler.isActivated(bot, id)));
      node.reviewPrayers(bot, state, target, Date.now(), { confidenceTier: 1 });
      bot.getSession().processPackets();
      assert.ok(!node.resolveOffensivePrayerPriority(state, "melee").some(id => PrayerHandler.isActivated(bot, id)));
    });
  } finally {
    cleanup([bot, target]);
  }
});

test("both hybrid kits that can start with a rune crossbow have bolts equipped at login", () => {
  const { stateKitSetup } = require("../plugins/bots/bot-scripts/pvp/PvpLoadoutPolicy.BotScripts");
  for (const kitId of ["ancients_hybrid", "anti_pk_whip"]) {
    const state = { pvp: { kitId, profileId: "standard" } };
    const setup = stateKitSetup(state);
    assert.ok(setup.equipment.some(([id]) => id === state.pvp.generatedPrimaryWeaponId), kitId);
    assert.ok(setup.equipment.some(([id, amount]) => id === I().DRAGONSTONE_BOLTS_E_ && amount > 0), kitId);
  }
});

test("a Lunar PvP bot can actually cast Vengeance from its starting inventory", () => {
  const { stateKitSetup } = require("../plugins/bots/bot-scripts/pvp/PvpLoadoutPolicy.BotScripts");
  const bot = fighter("lunar");
  try {
    const setup = stateKitSetup({ pvp: { kitId: "zerker_venge_ags", profileId: "standard" } });
    assert.equal(setup.spellbook, "lunar");
    assert.equal(setup.inventory.length, 28);
    bot.setSpellbook(MagicSpellbook.LUNAR);
    setup.inventory.forEach(([id, amount], slot) => bot.getInventory().set(slot, new core.Item(id, amount)));
    asTurn(playerServer(bot), () => Effects.castSelf(bot, "Vengeance"));
    bot.getSession().processPackets();
    assert.ok(bot.hasVengeanceReturn(), bot.said.join(", "));
  } finally {
    cleanup([bot]);
  }
});

test("a fighter restores its original kit once after 50 quiet ticks, restarted by an attack", (t) => {
  const Host = require("../plugins/bots/Host.Bots");
  const [name] = Host.deploy({ script: "pvp_fighter", at: AT, params: { kit: "main_whip", fightsPerHour: 0 } });
  const entry = Host.entryOf(name);
  const bot = entry.player;
  const victim = fighter("victim", 1);
  t.after(() => { Host.remove(name); cleanup([bot, victim]); });
  for (let i = 0; i < 5 && !entry.ready; i++) core.World.process();
  assert.ok(entry.ready);
  t.mock.method(entry.action, "update", () => "running");
  const gear = items(bot.getEquipment()), pack = items(bot.getInventory());
  const start = core.World.getProcessCycle();
  let tick = start;
  t.mock.method(core.World, "getProcessCycle", () => tick);
  const turn = (elapsed) => { tick = start + elapsed; Host.turn(entry, Date.now()); };
  bot.getInventory().resetItems();
  bot.getEquipment().resetItems();
  bot.setHitpoints(12);
  bot.setSpecialPercentage(10);
  bot.setRunEnergy(20);
  bot.setPoisonDamage(4);
  bot.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 1, false);
  PM.emitPlayerDefeated(bot, victim);
  turn(49);
  assert.equal(bot.getHitpoints(), 12);
  PM.emitCombatHitPrepare({ attacker: victim, target: bot, combatType: core.CombatType.MELEE });
  turn(50);
  turn(98);
  assert.equal(bot.getHitpoints(), 12);
  assert.equal(bot.getInventory().getValidItems().length, 0);
  turn(99);
  assert.equal(bot.getHitpoints(), bot.getSkillManager().getMaxLevel(core.Skill.HITPOINTS));
  assert.equal(bot.getSkillManager().getCurrentLevel(core.Skill.PRAYER), bot.getSkillManager().getMaxLevel(core.Skill.PRAYER));
  assert.equal(bot.getSpecialPercentage(), 100);
  assert.equal(bot.getRunEnergy(), 100);
  assert.equal(bot.getPoisonDamage(), 0);
  assert.equal(items(bot.getEquipment()), gear);
  assert.equal(items(bot.getInventory()), pack);
  bot.setHitpoints(42);
  turn(160);
  assert.equal(bot.getHitpoints(), 42);
  PM.emitPlayerDefeated(bot, victim);
  PM.emitPlayerDefeated(victim, bot);
  turn(211);
  assert.equal(bot.getHitpoints(), 42);
});

test("coordinated PvP outfits fit the wearer and never increase the rolled equipment value", (t) => {
  const { getKit, KIT_DEFINITIONS } = require("../plugins/bots/bot-scripts/pvp/PvpKits.BotScripts");
  const { __testing: { buildGeneratedKit, dressKit } } = require("../plugins/bots/bot-scripts/pvp/PvpLoadoutPolicy.BotScripts");
  const { gameData } = require("../plugins/player-sdk/Data.PlayerSdk");
  const data = gameData();
  const expected = new Set(KIT_DEFINITIONS.outfits.flatMap(group => group.sets.flat()).map(key => I()[key]));
  for (let n = 1; n <= 50; n++) expected.add(I()[`TEAM_${n}_CAPE`]);
  t.mock.method(Math, "random", seeded(8126));
  for (const { kits } of KIT_DEFINITIONS.outfits) {
    for (const kitId of kits) {
      const definition = getKit(kitId);
      assert.ok(definition, kitId);
      for (let i = 0; i < 160; i++) {
        const { kit } = buildGeneratedKit(null, { pvp: { kitId, profileId: "elite" } });
        for (const { id } of kit.equipment) {
          if (expected.has(id)) {
            assert.ok(data.canWearWithStats(kit.stats, id), kitId);
            expected.delete(id);
          }
        }
      }
    }
  }
  assert.deepEqual([...expected], []);
  const poor = [{ id: I().IRON_PLATEBODY, amount: 1 }];
  assert.equal(dressKit(getKit("main_whip"), poor, () => true, () => 0), poor);
  const setValue = (kit) => ["head", "weapon", "body", "legs"].reduce(
    (sum, slot) => sum + data.item(I()[kit.equipment[slot]]).value, 0);
  for (const kitId of ["full_guthan", "full_torag", "fremennik_berserker"]) {
    assert.ok(setValue(getKit(kitId)) <= setValue(getKit("full_dharok")), kitId);
    const { kit } = buildGeneratedKit(null, { pvp: { kitId, profileId: "standard" } });
    assert.equal(kit.equipment.length, 9, kitId);
    assert.ok(kit.equipment.every(({ id }) => data.canWearWithStats(kit.stats, id)), kitId);
  }
});

test("F2P PKers cover all three styles at pure, adamant and rune Defence with room for finishers", () => {
  const { eligibleKits, kitStyle } = require("../plugins/bots/bot-scripts/pvp/PvpKits.BotScripts");
  const { stateKitSetup } = require("../plugins/bots/bot-scripts/pvp/PvpLoadoutPolicy.BotScripts");
  const buckets = new Map([1, 30, 40].map(def => [def, new Set()]));
  for (const kit of eligibleKits({ f2p: true })) {
    const state = { pvp: { kitId: kit.id, profileId: "standard" } };
    const setup = stateKitSetup(state);
    assert.ok(buckets.has(setup.skills.defence), kit.id);
    buckets.get(setup.skills.defence).add(kitStyle(kit));
    const food = setup.inventory.filter(([id]) => id === I().SWORDFISH || id === I().ANCHOVY_PIZZA);
    assert.equal(food.length, 22, kit.id);
    if (kit.magic) {
      assert.ok(state.pvp.f2pAutocast);
      const rune = kit.magic.tier === "bolt" ? I().CHAOS_RUNE : I().DEATH_RUNE;
      assert.ok(setup.inventory.some(([id, amount]) => id === rune && amount === 32), kit.id);
      assert.ok(setup.equipment.some(([id]) => id === I().STAFF_OF_AIR) ||
        setup.inventory.some(([id]) => id === I().AIR_RUNE), kit.id);
    }
  }
  for (const styles of buckets.values()) assert.deepEqual(styles, new Set(["melee", "range", "hybrid"]));
});
