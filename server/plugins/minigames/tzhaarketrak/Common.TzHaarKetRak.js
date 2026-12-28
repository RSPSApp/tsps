/**
 * TzHaar-Ket-Rak's Challenges: what the units share - the plugin api, plugins/minigames/data/
 * tzhaar-ket-rak.json with its gameval names resolved to cache ids, tick timing, tiles, the
 * completion counts and the player's TzHaar name (Wiki: TzHaar, castes).
 */
const fs = require("fs");
const path = require("path");
const Names = require("../../areas/moruirek/Names.MorUiRek");
const { SIDE_TABS, playsOwnSong, restoreSideTabs } = require("../../quests/QuestScenes");

/** Completions of challenge n (1-6) are kept here and mirrored to its varp. */
const completionsAttribute = (challenge) => `tzhaar-ket-rak:challenge-${challenge}-completions`;
/** The Pets plugin reads this for the JalRek-Jad metamorphosis (Pets.plugin.js, JALREK_JAD). */
const PET_UNLOCK_ATTRIBUTE = "tzhaar-ket-rak:challenge-6";
const MET_ATTRIBUTE = "tzhaar-ket-rak:met";
const BEST_TIMES_ATTRIBUTE = "tzhaar-ket-rak:best-ticks";
/** The challenge last completed, kept until a failure: "It Wasn't a Fluke" (5th then 6th). */
const LAST_COMPLETED_ATTRIBUTE = "tzhaar-ket-rak:last-completed";
const SIX = 6;
/** The Infinite Challenge: menu option and challenge number 7 (data `infinite`). */
const INFINITE = 7;
/** The Leagues-only Challenge (data `special`). */
const SPECIAL = 8;
/** The most Jads killed in one Infinite Challenge. */
const INFINITE_BEST_ATTRIBUTE = "tzhaar-ket-rak:infinite-best-kills";

let api = null;
let core = null;
let data = null;
let ids = null;

function resolve(names, lookup, kind) {
  const out = {};
  for (const [key, name] of Object.entries(names)) {
    if (key.startsWith("_")) continue;
    const id = lookup(name);
    if (id === null || id === undefined) throw new Error(`[TzHaarKetRak] unknown ${kind} ${name}`);
    out[key] = id;
  }
  return out;
}

/** Set once by the plugin before any unit attaches. */
function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  data = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "tzhaar-ket-rak.json"), "utf8"));
  const cache = core.CacheDefinitions;
  ids = {
    npcs: resolve(data.names.npcs, (name) => cache.getNpcId(name), "npc"),
    varbits: resolve(data.names.varbits, (name) => cache.getVarbitId(name), "varbit"),
    varps: resolve(data.names.varps, (name) => cache.getVarpId(name), "varp"),
    locs: resolve(data.names.locs, (name) => cache.getLocId(name), "loc"),
    objs: resolve(data.names.objs, (name) => cache.getObjId(name), "obj"),
    menu: cache.getInterfaceId("menu"),
  };
}

/** Runs `action` once, `ticks` game ticks from now. */
function later(ticks, action) {
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(Math.max(1, ticks), null, false);
    }
    execute() {
      this.stop();
      action();
    }
  })());
}

const cycle = () => core.World.getProcessCycle();

const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const FADE_OVERLAY = 174;
const FADE_MESSAGE_UID = (FADE_OVERLAY << 16) | 4;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;

/** The screen fading to black (`out`) or back, its message blank and the health bar hidden (rsprox: fade_overlay script 948, 50 cycles). */
function fade(player, out) {
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  player.getPacketSender().sendString("", FADE_MESSAGE_UID);
  player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
  api.emitCustomEvent("boss-hud:reset", { player });
}

function closeFade(player) {
  player.getPacketSender().closeSubInterface(OVERLAY_ATMOSPHERE_UID);
}

/**
 * Prayers off and every level back to where it rests, Hitpoints and Prayer included, a divine potion's hold ended with no
 * line. Disease is cured with the one step of immunity a pool leaves (varp to -1 in all 51 recorded endings, rsprox 237/01151 tick 451).
 */
function restoreLevels(player) {
  api.emitCustomEvent("potions:end-divine", { player });
  api.emitCustomEvent("disease:cure", { player, immunity: 1 });
  core.PrayerHandler.deactivatePrayers(player, false);
  const skills = player.getSkillManager();
  for (const skill of core.Skill.values()) {
    const resting = skills.getRestingLevel(skill);
    if (skills.getCurrentLevel(skill) !== resting) skills.setCurrentLevel(skill, resting, true);
  }
}

/** The side tabs live reopens as a challenge ends (rsprox 235/03886 tick 159); its combat tab only gets its text again. */
const REOPENED_TABS = [SIDE_TABS.stats, SIDE_TABS.journal, SIDE_TABS.worn, SIDE_TABS.prayer, SIDE_TABS.magic, SIDE_TABS.settings, SIDE_TABS.emotes];

/** A challenge over, won or not: the PvP icons, the combat tab's text and the side tabs sent again. */
function refreshInterface(player) {
  api.emitCustomEvent("pvp-icons:remount", { player });
  core.WeaponInterfaceManager.sendCategoryText(player);
  restoreSideTabs(player, REOPENED_TABS);
}

/** Sends one of the data's varbits by its key there. */
function sendVarbit(player, key, value) {
  player.getPacketSender().sendVarbit(ids.varbits[key], value);
}

const busyPlayers = new WeakSet();

/** Tells the client whether the player is busy: with the challenge menu open, and through the entry. */
function setBusy(player, busy) {
  if (busyPlayers.has(player) === busy) return;
  if (busy) busyPlayers.add(player);
  else busyPlayers.delete(player);
  sendVarbit(player, "busy", busy ? 1 : 0);
}

/** On Single or Shuffle the player's own song goes on: the challenge's songs are the Area mode's, the one they are recorded in. */
const ownSong = (player) => playsOwnSong(api, player);

/** Holds the area music back, or lets it go. */
function holdMusic(player, held) {
  player.setAttribute(core.PlayerSession.MUSIC_HOLD_ATTRIBUTE, held);
}

function silence(player, fades = data.music.silenceFades) {
  const { Music } = core;
  player.getSession().setCurrentMusicTrack(-1);
  player.getPacketSender().sendSong(Music.SILENCE_TRACK, fades).sendConfig(Music.CURRENT_TRACK_VARP, -1);
}

/** Plays a song as the current track, which the area music then starts again when it ends. */
function playSong(player, track, fades) {
  player.getSession().setCurrentMusicTrack(track);
  player.getPacketSender().sendSong(track, fades);
}

/** "M:SS.t" for a duration in game ticks (0.6 s each), as the challenge lines print it. */
function formatTicks(ticks) {
  const tenths = Math.max(0, Math.round(ticks * 6));
  const minutes = Math.floor(tenths / 600);
  const seconds = Math.floor((tenths % 600) / 10);
  return `${minutes}:${String(seconds).padStart(2, "0")}.${tenths % 10}`;
}

/**
 * "m:ss.cc", as the Infinite Challenge's time line prints it (rsprox 227/00227: "0:22.80"); a
 * whole second drops the hundredths (227/910572: "0:30").
 */
function formatCentis(ticks, keepZeros = false) {
  const centis = Math.max(0, Math.round(ticks * 60));
  const minutes = Math.floor(centis / 6000);
  const seconds = Math.floor((centis % 6000) / 100);
  const whole = `${minutes}:${String(seconds).padStart(2, "0")}`;
  return centis % 100 === 0 && !keepZeros ? whole : `${whole}.${String(centis % 100).padStart(2, "0")}`;
}

/** How long a challenge of 1 to 6 lasted: "0:03.00" with precise timing on (rsprox 235/03886; won, 227/00228 tick 79). */
function lastedTime(player, ticks) {
  const precise = player.getPacketSender().getVarbit?.(ids.varbits.preciseTiming) === 1;
  return precise ? formatCentis(ticks, true) : formatTicks(ticks);
}

/** "First" to "Sixth", and "Infinite" for the Infinite Challenge. */
function ordinal(number) {
  if (number === SPECIAL) return data.special.ordinal;
  return number === INFINITE ? data.infinite.ordinal : data.ordinals[number - 1];
}

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six"];

function message(key, values = {}) {
  return data.messages[key].replace(/{(\w+)}/g, (_, name) => String(values[name] ?? ""));
}
const toLocation = ([x, y, z]) => new core.Location(x, y, z ?? 0);
const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

function inBox(location, [minX, maxX, minY, maxY]) {
  const x = location.getX();
  const y = location.getY();
  return location.getZ() === 0 && x >= minX && x <= maxX && y >= minY && y <= maxY;
}

function completions(player, challenge) {
  return Number(player.getAttribute?.(completionsAttribute(challenge))) || 0;
}

function completedAllSix(player) {
  for (let challenge = 1; challenge <= SIX; challenge++) if (completions(player, challenge) === 0) return false;
  return true;
}

/** The league `player`'s character is in (LeagueMode's `league:profile`), or 0. */
function leagueOf(player) {
  const query = { player, league: null };
  api?.emitCustomEvent?.("league:profile", query);
  return Number(query.league) || 0;
}

/**
 * Whether `player` is a character of a league where Ket-Rak waives the Inferno and offers the
 * Leagues-only Challenge (LeagueMode's `league:profile`, one of the data's `leagues`).
 */
function inLeague(player) {
  return (data?.leagues ?? []).includes(leagueOf(player));
}

/** TzKal-Zuk defeated at least once (the Inferno's own completion count). */
function defeatedZuk(player) {
  return (Number(player.getAttribute?.("inferno:completions")) || 0) > 0;
}

/**
 * The caste a TzHaar calls the player by (Wiki TzHaar): the skill pair with the highest total,
 * ties going Mej, Ket, Xil, Hur.
 */
function caste(player) {
  return Names.caste(player, core.Skill);
}

/** Xo once into the inner city, Kal once TzKal-Zuk is beaten (Wiki TzHaar, honorifics). */
function honorific(player) {
  return defeatedZuk(player) ? "Kal" : "Xo";
}

module.exports = {
  init, later, cycle, toLocation, fade, closeFade, sendVarbit, setBusy, ownSong, holdMusic, silence, playSong, lastedTime, formatTicks, formatCentis, ordinal, message, NUMBER_WORDS, randomInt, inBox, completions, completedAllSix, defeatedZuk, caste, honorific,
  inLeague, leagueOf, completionsAttribute, PET_UNLOCK_ATTRIBUTE, MET_ATTRIBUTE, BEST_TIMES_ATTRIBUTE, LAST_COMPLETED_ATTRIBUTE, SIX, INFINITE, SPECIAL, INFINITE_BEST_ATTRIBUTE,
  get api() { return api; },
  get core() { return core; },
  get data() { return data; },
  get ids() { return ids; },
  refreshInterface, restoreLevels,
};
