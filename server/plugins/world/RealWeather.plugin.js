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
// { preset } (a blizzard for a boss), and "Automatic" hands it back. See docs/real-weather.md.
const DATASET = "worldWeather";
const SHARED_CONFIG = "RealWeather:shared";
const PRESET_CONFIG = "RealWeather:preset";
// The plugin's presets (plugins/realweather/WeatherConfig.ts, Weather), by saved value.
const PRESETS = [
  "Automatic", "Clear", "Overcast", "Windy", "Gale", "Heatwave", "Pollen drift", "Drizzle", "Rain", "Sun shower",
  "Hail", "Freezing rain", "Storm", "Thunderstorm", "Hurricane", "Fog", "Extreme fog", "Light snow", "Snow",
  "Heavy snow", "Blizzard", "Thundersnow", "Diamond dust", "Sandstorm", "Dust devils", "Arcane aurora", "Fey lights",
];

let api = null;
let core = null;
/** A preset another plugin set for now (`real-weather:set`); null follows the world's setting. */
let eventPreset = null;
/** What each player was last sent, so an unchanged state sends nothing. */
const sent = new WeakMap();

function state() {
  const shared = api.getPluginConfig(SHARED_CONFIG, false) === true;
  const configured = String(api.getPluginConfig(PRESET_CONFIG, "Automatic"));
  const preset = eventPreset ?? (PRESETS.includes(configured) ? configured : "Automatic");
  return { shared: shared || eventPreset !== null, preset };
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

/** `real-weather:set` { preset }: one of PRESETS; "Automatic" or nothing ends the event. */
function set(request) {
  const preset = String(request?.preset ?? "Automatic");
  if (!PRESETS.includes(preset)) return;
  eventPreset = preset === "Automatic" ? null : preset;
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
      type: "enum", label: "World weather", default: "Automatic",
      values: PRESETS.map((value) => ({ value, label: value })),
      help: "With shared weather on: Automatic follows the regional forecast; anything else is the weather everywhere, all the time.",
    },
  },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.onPlayerLogin(({ player }) => { sent.delete(player); send(player); });
    api.onCustomEvent("real-weather:set", set);
    api.onCustomEvent("real-weather:get", (request) => { if (request) Object.assign(request, state()); });
    // A setting changed on the host panel reaches players already online within a few seconds.
    const timer = setInterval(sendAll, 5000);
    timer.unref?.();
  },
};
