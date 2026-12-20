// World profiles control plugin activation. This channel only shares forecast settings.
const CHANNEL = "real-weather";
const SHARED_CONFIG = "RealWeather:shared";
const PRESET_CONFIG = "RealWeather:preset";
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
  return !preset || preset.length > 64 || preset.toLowerCase() === AUTOMATIC.toLowerCase() ? AUTOMATIC : preset;
}

function state() {
  const shared = api.getPluginConfig(SHARED_CONFIG, false) === true;
  const preset = eventPreset ?? presetOf(api.getPluginConfig(PRESET_CONFIG, AUTOMATIC));
  // An event's weather is shared for as long as it lasts, even on a world with the setting off.
  return { shared: shared || eventPreset !== null, preset };
}

function send(player, force = false) {
  if (!player || player.isPlayerBot?.() === true) return;
  const row = state();
  const key = `${row.shared}:${row.preset}`;
  if (!force && sent.get(player) === key) return;
  player.getSession().sendClientPacket(core.encodePluginMessage(CHANNEL, row));
  sent.set(player, key);
}

function login({ player }) {
  send(player, true);
}

// A plugin enabled after login may have missed the initial state. Only reply to its player.
function receive(event) {
  if (event.channel !== CHANNEL || event.data?.type !== "get") return;
  event.handled = true;
  send(event.player, true);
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
 * online, and the plugin follows the forecast for the name it does not know.
 */
function set(request) {
  const preset = presetOf(request?.preset);
  eventPreset = preset === AUTOMATIC ? null : preset;
  if (request) request.handled = true;
  sendAll();
}

module.exports = {
  name: "Real Weather",
  description: "Share a forecast, clock or weather preset with players using Real Weather.",
  config: {
    [SHARED_CONFIG]: {
      type: "boolean", label: "Shared weather", default: false,
      help: "Share the forecast and time of day. To enable Real Weather for everyone, select it under Client → Required plugins.",
    },
    [PRESET_CONFIG]: {
      type: "string", label: "World weather", default: AUTOMATIC,
      help: "With shared weather on: Automatic follows the regional forecast. A Real Weather preset by name (Rain, Storm, Blizzard, Fog, Sandstorm, ...) is the weather everywhere, all the time.",
    },
  },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.onPlayerLogin(login);
    api.onCustomEvent("network:plugin-message", receive);
    api.onCustomEvent("real-weather:set", set);
    api.onCustomEvent("real-weather:get", (request) => { if (request) Object.assign(request, state()); });
  },
};
