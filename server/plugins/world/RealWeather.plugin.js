// Server-wide Real Weather. The client's Real Weather plugin (RSPSApp/tsps-client-plugins,
// plugins/realweather) works its forecast out per player: from the region, the wall clock and that
// player's own settings, so two players standing together can see different weather, and a player
// who never found the plugin sees none.
//
// With "Shared weather" on, this tells every client so. The client switches the plugin on for
// players who have made no choice about it (anyone who removed it or switched it off keeps that),
// and the plugin shapes its forecast and clock from its defaults instead of the player's settings:
// everyone in a region then sees the same weather and time of day. How it looks stays the player's
// (quality, fog, sounds, reduced effects). "World weather" fixes the weather instead of following
// the forecast. Other plugins set it for an event with the custom event `real-weather:set`
// { preset } (a blizzard for a boss), and "Automatic" hands it back. An event's weather is shared
// while it lasts even with the setting off, so it also switches the plugin on for players who have
// made no choice. The two settings are read when the server starts: a change on the host panel
// applies after the restart that follows it. See docs/real-weather.md.
const DATASET = "worldWeather";
const SHARED_CONFIG = "RealWeather:shared";
const PRESET_CONFIG = "RealWeather:preset";
// The hub plugin this is for, by its config key. The server names it in the row; the client
// switches it on, for players who have made no choice about it, only if its own list allows it
// (WORLD_ADOPTABLE_PLUGINS in the client's PluginManager.ts, today this plugin alone).
const PLUGIN = "realweatherplugin";
// The forecast. Every other preset is the hub plugin's to know (its WeatherConfig.ts, Weather): a
// name is passed through as it is, and the plugin follows the forecast for one it does not have.
const AUTOMATIC = "Automatic";

let api = null;
let core = null;
/** A preset another plugin set for now (`real-weather:set`); null follows the world's setting. */
let eventPreset = null;
/** What each player was last sent, so an unchanged state sends nothing. */
const sent = new WeakMap();

/**
 * A preset name as it is sent: trimmed, and the forecast for anything that is not a name or is
 * "Automatic" in any case ("automatic", "AUTOMATIC").
 */
function presetOf(value) {
  const preset = typeof value === "string" ? value.trim() : "";
  return !preset || preset.toLowerCase() === AUTOMATIC.toLowerCase() ? AUTOMATIC : preset;
}

function state() {
  const shared = api.getPluginConfig(SHARED_CONFIG, false) === true;
  const preset = eventPreset ?? presetOf(api.getPluginConfig(PRESET_CONFIG, AUTOMATIC));
  // An event's weather is shared for as long as it lasts, even on a world with the setting off.
  return { plugin: PLUGIN, shared: shared || eventPreset !== null, preset };
}

function send(player) {
  if (!player || player.isPlayerBot?.() === true) return;
  const row = state();
  const key = `${row.shared}:${row.preset}`;
  if (sent.get(player) === key) return;
  sent.set(player, key);
  // Always sent, shared or not: a client that came from a world with shared weather is told to stop.
  player.getPacketSender().sendContentData("server", [{ key: DATASET, rows: [row] }]);
}

function sendAll() {
  core.World.getPlayers().forEach((player) => { if (player) send(player); });
}

/**
 * `real-weather:set` { preset }: the weather for everyone, until it is set again. "Automatic" (in
 * any case), an empty name or no name ends it, and the world's own settings apply again.
 *
 * Any other name starts an event, **including one the hub plugin does not have** (a typo such as
 * "Rian"): the names are the plugin's to know, not this server's. Sharing is then on for everyone
 * online, players with no saved choice get the plugin switched on, and the plugin follows the
 * forecast for the name it does not know. Send a name from the plugin's `Weather` list.
 */
function set(request) {
  const preset = presetOf(request?.preset);
  eventPreset = preset === AUTOMATIC ? null : preset;
  if (request) request.handled = true;
  sendAll();
}

module.exports = {
  name: "Real Weather",
  description: "Gives every player the same Real Weather: on for everyone, one forecast and clock, and a weather the world or an event can set.",
  config: {
    [SHARED_CONFIG]: {
      type: "boolean", label: "Shared weather", default: false,
      help: "Real Weather is switched on for players who haven't chosen otherwise, and everyone with it on sees the same forecast and time of day. Off leaves the weather to each player's own plugin and settings.",
    },
    [PRESET_CONFIG]: {
      type: "string", label: "World weather", default: AUTOMATIC,
      help: "With shared weather on: Automatic follows the regional forecast. A Real Weather preset by name (Rain, Storm, Blizzard, Fog, Sandstorm, ...) is the weather everywhere, all the time.",
    },
  },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.onPlayerLogin(({ player }) => { sent.delete(player); send(player); });
    api.onCustomEvent("real-weather:set", set);
    api.onCustomEvent("real-weather:get", (request) => { if (request) Object.assign(request, state()); });
  },
};
