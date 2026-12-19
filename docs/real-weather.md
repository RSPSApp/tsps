# Real Weather, server-wide

The Real Weather client plugin ([tsps-client-plugins](https://github.com/RSPSApp/tsps-client-plugins/tree/main/plugins/realweather))
works out its forecast on each player's machine, from the region, the wall clock and that player's
own settings. `server/plugins/world/RealWeather.plugin.js` lets a world make it one weather for
everyone.

## World settings

| Setting | Default | What it does |
| --- | --- | --- |
| `RealWeather:shared` (Shared weather) | off | Real Weather is switched on for players who have made no choice about it, and everyone with it on sees the same forecast and time of day. |
| `RealWeather:preset` (World weather) | Automatic | With shared weather on: Automatic follows the regional forecast; any other preset is the weather everywhere. |

## What happens on the client

The server sends `sendContentData("server", [{ key: "worldWeather", rows: [{ shared, preset }] }])`
at login and when the state changes. It is always sent, so a client that came from a shared world
is told to stop.

- The client keeps it as `OsrsClient.worldWeather` (unset unless `shared`).
- `PluginManager.adoptForWorld("realweatherplugin")` installs the plugin from the hub and switches
  it on, once, for a player with no saved choice. A player who installed, removed or switched it
  keeps what they chose, so switching the plugin off is the opt-out.
- The plugin reads `worldWeather` and replaces the settings that shape the forecast and the clock
  with its defaults: season, change interval, forecast mode, the pattern toggles, regional logic,
  the time mode and the day/night cycle length. The forecast is already keyed by region and wall
  clock, so it then comes out the same for everyone. How the weather looks stays the player's.

## For other plugins

```js
api.emitCustomEvent("real-weather:set", { preset: "Blizzard" });  // everyone, until changed
api.emitCustomEvent("real-weather:set", { preset: "Automatic" }); // back to the world's setting
const now = {}; api.emitCustomEvent("real-weather:get", now);     // now.shared, now.preset
```

An event preset turns sharing on for as long as it lasts, even on a world with the setting off.
