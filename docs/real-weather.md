# Real Weather, server-wide

The Real Weather client plugin ([tsps-client-plugins](https://github.com/RSPSApp/tsps-client-plugins/tree/main/plugins/realweather))
works out its forecast on each player's machine, from the region, the wall clock and that player's
own settings. `server/plugins/world/RealWeather.plugin.js` lets a world make it one weather for
everyone.

## World settings

| Setting | Default | What it does |
| --- | --- | --- |
| `RealWeather:shared` (Shared weather) | off | Real Weather is switched on for players who have made no choice about it, and everyone with it on sees the same forecast and time of day. |
| `RealWeather:preset` (World weather) | Automatic | With shared weather on: Automatic follows the regional forecast; a Real Weather preset by name (Rain, Storm, Blizzard, ...) is the weather everywhere. |

The server reads both when it starts. A change on the host panel applies after the restart that
follows it; players already online are not sent a changed setting. Server-wide weather is not an
OSRS feature, and it switches a client plugin on for players who have not chosen it, so it is off
unless the world turns it on.

The preset is a name, not a list this repository keeps: the presets are the hub plugin's
(`plugins/realweather/WeatherConfig.ts`, `Weather`), and it follows the forecast for a name it
does not have.

## What happens on the client

The server sends `sendContentData("server", [{ key: "worldWeather", rows: [{ plugin, shared, preset }] }])`
at login, and to everyone online when an event sets a weather. It is always sent, so a client that
came from a shared world is told to stop. `plugin` is the hub plugin's config key
(`realweatherplugin`): the server names it, and the client switches it on only if its own list
allows it (below).

- The client keeps it as `OsrsClient.worldWeather` (unset unless `shared`).
- `PluginManager.adoptForWorld(row.plugin)` installs the named plugin from the hub and switches it
  on, once, for a player with no saved choice, **if the client lets a world ask for it**:
  `WORLD_ADOPTABLE_PLUGINS` (`PluginManager.ts`) lists those plugins, today Real Weather alone, and
  any other key is ignored. A server cannot use the row to install hub code of its choosing. A player who installed, removed or switched it
  (under the current keys or the legacy `runelite.*` ones) keeps what they chose, so switching the
  plugin off is the opt-out. `client/tests/world-plugin-adoption.test.ts` holds it to that.
- The plugin reads `worldWeather` and replaces the settings that shape the forecast and the clock
  with its defaults: season, change interval, forecast mode, the pattern toggles, regional logic,
  the time mode and the day/night cycle length. The forecast is already keyed by region and wall
  clock, so it then comes out the same for everyone. How the weather looks stays the player's.

## For other plugins

```js
api.emitCustomEvent("real-weather:set", { preset: "Blizzard" });  // everyone, until changed
api.emitCustomEvent("real-weather:set", { preset: "Automatic" }); // back to the world's setting (any case)
const now = {}; api.emitCustomEvent("real-weather:get", now);     // now.shared, now.preset
```

An event preset turns sharing on for as long as it lasts, **even on a world with the setting
off**: every player online is sent the weather, and those who have made no choice about the plugin
get it switched on. A plugin that sets a weather is making that choice for the world.

"Automatic" ends an event in any case. Any other name starts one, including a name the plugin does
not have (a typo such as "Rian"): the server does not keep the plugin's list, so it cannot tell.
Sharing is then on and the plugin follows the forecast for that name. Send a name from the plugin's
`Weather` list.

Tests: `server/tests/real-weather-world.test.cjs`.
