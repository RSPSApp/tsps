// Run after `yarn build`: node --test tests/bots-keep-area-clocks.test.cjs
//
// Areas that count time on their own turns run every tick for a bot too (Area.runsEveryTurnForBots). A bot that stands
// still with nobody near gets one turn in twelve, and its area one of those in three, so the Tears of Guthix cave gave a
// bot many times a player's time, and shaping a golem took many times as long. Each bot here stands still in the real area of a
// headless world, and what the area counts is read after a number of ticks.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const PM = require("../dist/plugins/PluginManager").PluginManager;

/** The Castle Wars game and Hallowvale's state as their plugins make them: neither is exported. */
const made = {};
function keep(name, file, factory) {
  const path = require.resolve(file), real = require(path);
  if (factory) {
    const create = real[factory];
    real[factory] = (...args) => (made[name] = create(...args));
  } else require.cache[path].exports = (...args) => (made[name] = real(...args));
}
keep("castleWars", "../plugins/minigames/castlewars/Game.CastleWars");
keep("hallowvale", "../plugins/quests/hallowvale/State.DarknessOfHallowvale", "createState");

const Tears = require("../plugins/minigames/tearsofguthix/Cave.TearsOfGuthix");
const BountyHunter = require("../plugins/minigames/bountyhunter/State.BountyHunter");
const GnomeBall = require("../plugins/minigames/gnomeball/Pitch.GnomeBall");
const RoguesDen = require("../plugins/minigames/roguesden/Run.RoguesDen");
const Golems = require("../plugins/npcs/CamdozaalGolems.plugin")._test;
const Mixology = require("../plugins/minigames/mixology/Shared.Mixology");
const Mine = require("../plugins/quests/betweenarock/Mine.BetweenARock");
const Hallowvale = require("../plugins/quests/hallowvale/State.DarknessOfHallowvale");

const VAMP_HASSLE = Hallowvale.VARBIT.VAMP_HASSLE;
const { lobby } = require("../plugins/minigames/bountyhunter/data/crater.json");
const LOBBY = [Math.floor((lobby.minX + lobby.maxX) / 2), Math.floor((lobby.minY + lobby.maxY) / 2), lobby.z ?? 0];
const WARRIOR_TRIAL_STARTED = 1 << (5 * 3);

function click(core, player, object, option) {
  const at = object.getLocation();
  PM.emitObjectInteraction({ player, objectId: object.getId(), object, location: { x: at.getX(), y: at.getY(), z: at.getZ() },
    definition: core.ObjectDefinition.forPlayer(object.getId(), player), option, clickType: 1, handled: false });
}
const owned = (core, player) => [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === player);
function counting(target, method) {
  const real = target[method];
  let calls = 0;
  target[method] = function (...args) { calls++; return real.apply(this, args); };
  return () => calls;
}

/** start(s) begins what is timed and returns how to read it after `ticks`. */
const CLOCKS = {
  "the Tears of Guthix cave": { at: [3251, 9516, 2], ticks: 250, start({ player }) {
    player.setAttribute("quest.points", 200);
    assert.ok(Tears.enter(player, {}) !== false);
    return () => assert.ok(!(Tears._test.games.get(player)?.ticksLeft > 0), "200 ticks for 200 quest points, and out");
  } },
  "golem crafting": { at: [2596, 2255, 0], ticks: 21, skills: { crafting: 70 }, quests: { "Fallen From Grace": "complete" },
    inventory: ["Chisel", "Hammer", ["Sunstone", 4]], start({ player, core }) {
      const id = core.CacheDefinitions.getLocId("golem_station_1");
      let plinth;
      for (let x = 2588; x <= 2604 && !plinth; x++) for (let y = 2247; y <= 2263 && !plinth; y++) plinth = core.MapObjects.get(id, new core.Location(x, y, 0), null);
      player.moveTo(new core.Location(plinth.getLocation().getX(), plinth.getLocation().getY() + 1, 0));
      player.needsPlacement = false;
      click(core, player, plinth, "Start-golem");
      click(core, player, plinth, "Shape-golem");
      return () => assert.equal(player.getAttribute("golem-crafting:stations")[1].progress[0], 5, "a side takes 5 strokes of 4 ticks");
    } },
  "a dark cave": { at: [3168, 9572, 0], ticks: 60, skills: { hitpoints: 99 }, start: ({ player }) => () => assert.ok(player.getHitpoints() < 80, "bitten") },
  "the Bounty Hunter lobby": { at: LOBBY, ticks: 201, async start({ player, t }) {
    const target = (await scenario(t, { at: LOBBY })).player;
    BountyHunter.targets.set(player, target);
    BountyHunter.targets.set(target, player);
    return () => assert.equal(BountyHunter.targets.has(player), false, "two minutes, and the target is gone");
  } },
  "the Castle Wars respawn room": { at: [2426, 3076, 1], ticks: 201, start({ player }) {
    made.castleWars.setTeamId(player, made.castleWars.data.TEAM.SARADOMIN);
    made.castleWars.resetIdleTicks(player);
    return () => assert.notDeepEqual([player.getLocation().getX(), player.getLocation().getY()], [2426, 3076], "sent back to the lobby");
  } },
  "the gnome ball pitch": { at: [2395, 3488, 0], ticks: 60, start({ player }) {
    GnomeBall.beginGame(player);
    return () => assert.ok(GnomeBall._test.sessions.get(player).ticks >= 58);
  } },
  "Tarn's dog cave": { at: [3150, 4650, 0], ticks: 60, skills: { prayer: 60 }, prayer: 60,
    start: ({ player, core }) => () => assert.equal(player.getSkillManager().getCurrentLevel(core.Skill.PRAYER), 30) },
  "Koschei's arena": { at: [2657, 10082, 2], ticks: 66, skills: { hitpoints: 99 }, start({ player, core }) {
    player.setAttribute("quest.fremennik_trials.stage", 1);
    player.setAttribute("quest.fremennik_trials.trials", WARRIOR_TRIAL_STARTED);
    return () => assert.equal(owned(core, player).length, 1, "Koschei comes within 65 ticks");
  } },
  "Dondakan's mine": { at: [2380, 4960, 0], ticks: 100, equipment: ["Gold helmet"], start({ player }) {
    player.setAttribute("quest.between_a_rock.stage", 90);
    Mine.startTimer(player);
    return () => assert.equal(Mine.timeLeft(player), 700);
  } },
  Meiyerditch: { at: [3609, 3186, 0], ticks: 501, start({ player }) {
    player.setAttribute("quest.darkness_of_hallowvale.stage", 180);
    player.setAttribute(Hallowvale.VARS_ATTRIBUTE, Hallowvale.impliedVarbits(180));
    player.setAttribute(Hallowvale.SAVE_VERSION_ATTRIBUTE, 1);
    made.hallowvale.set(player, VAMP_HASSLE, 2);
    return () => assert.equal(made.hallowvale.get(player, VAMP_HASSLE), 1, "left alone for 500 ticks after the mines");
  } },
  "Black Eye Bethel's lighthouse": { at: [2862, 2325, 2], ticks: 120, skills: { hitpoints: 99, defence: 99 }, start({ player, core }) {
    player.setAttribute("quest.the_red_reef.stage", 24);
    player.getArea().postEnter(player);
    const lines = counting(owned(core, player)[0], "forceChat");
    return () => assert.ok(lines() >= 4, `a sweep every 19 ticks, after ${lines()} calls`);
  } },
  "the Rogues' Den maze": { at: [2953, 5025, 1], ticks: 3, skills: { hitpoints: 99, agility: 99, thieving: 99 }, start({ player, core }) {
    // The maze puts whoever has no run back in the lobby, so it goes in with one.
    player.setAttribute(RoguesDen.ACCESS_ATTRIBUTE, true);
    const run = RoguesDen.start(player);
    player.moveTo(new core.Location(2953, 5025, 1));
    return () => assert.equal(run.ticks, 3);
  } },
  "a Camdozaal golem": { at: [2960, 5800, 0], ticks: 4, start({ player, core }) {
    const state = { npc: core.NPC.create(1, player.getLocation().clone()), owner: player, rising: Golems.RISE_TICKS + 1 };
    state.npc.setRegistered(true);
    Golems.stateByPlayer.set(player, state);
    return () => assert.equal(state.rising, 1);
  } },
  "the Mixology lab": { at: [1394, 9326, 0], ticks: 30, skills: { herblore: 81 }, start({ player, core }) {
    const { id, x, y, z } = Mixology.LOC.RETORT;
    Mixology.set(player, Mixology.VARBIT.MET_SUPERVISOR, 1);
    player.getInventory().adds(Mixology.potion(1).unfinished, 1);
    click(core, player, new core.GameObject(id, new core.Location(x, y, z), 10, 1, null), "Concentrate-potion");
    return () => assert.equal(player.getInventory().getAmount(Mixology.potion(1).finished), 1, "18 ticks at level 81");
  } },
  "Iban's temple": { at: [2137, 4648, 1], ticks: 40, skills: { hitpoints: 99 }, start({ player }) {
    player.setAttribute("quest.underground_pass.stage", 9);
    const bolts = counting(player.getPacketSender(), "sendGraphic");
    return () => assert.ok(bolts() >= 35, `${bolts()} bolts`);
  } },
};

for (const [name, { ticks, start, ...setup }] of Object.entries(CLOCKS)) {
  test(`${name} keeps a bot's time as a player's`, async (t) => {
    const s = await scenario(t, { seed: 5, ...setup });
    const check = await start({ ...s, t });
    for (let i = 0; i < ticks; i++) s.core.World.process();
    check();
  });
}