/**
 * Shattered Relics' waystones in the world (data/league-shattered.json `sageEffects.waystone`;
 * Wiki: Waystone (Shattered Relics League)). Each is the cache's multiloc, whose varbit turns
 * Activate into Teleport; Teleport offers the other waystones this character has activated. The
 * portable waystone (FragmentSage) reaches them all.
 */
const Common = require("./Common.LeagueMode");
const Sage = require("./FragmentSage.LeagueMode");
const { data, isShattered } = require("./Shattered.LeagueMode");

/** Bit n: the nth of `places` is activated. */
const ACTIVATED_ATTRIBUTE = "league:waystones";
const SCENERY = 10;

const places = () => data.sageEffects.waystone.places;
const activated = (player) => Number(player.getAttribute(ACTIVATED_ATTRIBUTE)) || 0;

function varbitOf(place) {
  return Common.core.CacheDefinitions.getObject(place.loc).transformVarbit;
}

function spawn() {
  if (Common.worldLeague() !== data.league) return;
  const { GameObject, Location, ObjectManager, RegionManager } = Common.core;
  for (const place of places()) {
    const [x, y, z] = place.stone;
    RegionManager.loadMapFiles(x, y);
    ObjectManager.register(new GameObject(place.loc, new Location(x, y, z), SCENERY, 0, null), true);
  }
}

function send({ player }) {
  if (!isShattered(player)) return;
  places().forEach((place, index) => {
    if (activated(player) & (1 << index)) player.getPacketSender().sendVarbit(varbitOf(place), 1);
  });
}

function activate(player, index) {
  if (!isShattered(player)) return false;
  player.setAttribute(ACTIVATED_ATTRIBUTE, activated(player) | (1 << index));
  player.getPacketSender().sendVarbit(varbitOf(places()[index]), 1);
  player.sendMessage(data.messages.waystoneActivated.replace("{name}", places()[index].name));
  return true;
}

function teleport(player, index) {
  if (!isShattered(player) || !(activated(player) & (1 << index))) return false;
  const others = places().filter((_, other) => other !== index && activated(player) & (1 << other));
  if (others.length) Sage.waystoneMenu(player, 0, others);
  else player.sendMessage(data.messages.waystoneNone);
  return true;
}

module.exports = function attach(api) {
  api.persistAttribute(ACTIVATED_ATTRIBUTE, 0);
  api.onServerStartup(spawn);
  api.onCustomEvent("league:login", send);
  places().forEach((place, index) => api.onObjectInteraction(`${place.name} Waystone`, {
    Activate: ({ player }) => activate(player, index),
    Teleport: ({ player }) => teleport(player, index),
  }));
};

module.exports._test = { activate, teleport, send, spawn, ACTIVATED_ATTRIBUTE };
