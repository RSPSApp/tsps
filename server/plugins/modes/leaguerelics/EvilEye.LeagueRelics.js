/**
 * Evil Eye (https://oldschool.runescape.wiki/w/Evil_Eye_(Demonic_Pacts_League)), Demonic Pacts'
 * tier 3 relic: the Evil eye teleports to the entrance of the Combat Achievements' bosses and
 * raids (the Barrows' chest or its surface, each Moon of Peril on its own), only in areas the
 * character has unlocked, from any Wilderness level. Teleport (or its area submenu, the cache's
 * subops; worn the same) lists an area's destinations; Last-destination repeats the last; Wear
 * and Destroy are the game's own. The cast is the eye's own, as 237/04057 records it: the pick,
 * evil_eye_cast01 with spotanim leagues_6_evil_eye a tick on, with the caster's synths 11467 and
 * 11466 (delays 36, 76; every recorded cast, rsprox.net 1098-1162, 4190), the move four ticks after
 * that, and the destination's tile in varp league_default_teleport_last_destination (sent with the
 * pick; live, a tick later with the cast). The menus are live's, interface 187 (237/04057, 01104,
 * 01107, 01133): "Select a region" with the areas not unlocked struck through, then "Evil Eye
 * teleports - <region>" with its bosses and Back; the recordings list five areas' labels (the
 * data's `label`), the rest keep the Wiki's names. Live strikes some bosses in an unlocked area
 * too: Inferno and TzHaar-Ket-Rak, in Mor Ul Rek's inner city, until the Fight Caves are completed
 * (rsprox.net 1098, 3276; struck and refused here through `teleport:destination-refusal`, answered
 * by MorUiRek); Amoxliatl until The Heart of Darkness is complete (1098-1140; the destination's
 * `quest`); Doom of Mokhaiotl until The Final Dawn is complete (the Wiki's "Teleports by Area"; the
 * same `quest`).
 *
 * The destinations (data/league-evil-eye.json) are the Wiki's "Teleports by Area" rows, each on
 * live's recorded landing where one is recorded, else a tile the server's own data gives for the
 * boss's entrance.
 */
const Common = require("./Common.LeagueRelics");
const Teleports = require("./Teleports.LeagueRelics");
const DATA = require("../data/league-evil-eye.json");

const KEY = "evil-eye";

let effect;
let bosses;

function active(player) {
  return Common.effectActive(player, effect);
}

/** An option's handler for the relic's owner; anyone else's click goes on to the game's own (false). */
function only(fn) {
  return (event) => {
    if (!active(event.player)) return false;
    event.handled = true;
    fn(event);
  };
}

/** Live's title over a region's bosses. */
function areaTitle(region) {
  return DATA.menu.areaTitle.replace("{region}", region);
}

function teleport(event) {
  bosses.teleport(event);
}

function last(event) {
  bosses.last(event);
}

module.exports = function attach(api) {
  effect = Common.data.effects.evilEye;
  bosses = Teleports.areaTeleports({
    key: KEY, title: DATA.menu.title, areaTitle, areas: DATA.areas, cast: Teleports.itemCast(effect.cast),
    lastVarp: api.core.CacheDefinitions.getVarpId(effect.cast.lastVarp),
  });
  Teleports.attachMenu(api);
  api.persistAttribute(Teleports.lastAttribute(KEY), null);
  api.onItemAction(effect.toolName, { Teleport: only(teleport), "Last-destination": only(last) });
};

Object.assign(module.exports, { KEY });
