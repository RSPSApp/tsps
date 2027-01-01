# Shared Real Weather

Players in the same region can share a forecast and day/night cycle. The server can also
set a single weather preset everywhere. Each player keeps their own graphics and audio options.

## Set up a world

Install **Real Weather** from the server Plugin Hub. Existing world settings apply after restart.

1. To enable Real Weather for every visitor, select **Client → Required plugins → Real Weather**.
   The equivalent world definition is `"clientProfile": { "required": ["real-weather"] }`.
   Leave it optional if players should decide whether to run the plugin.
2. In the server's **Real Weather** plugin, turn on **Shared weather** (`RealWeather:shared`,
   off by default).
3. Leave **World weather** (`RealWeather:preset`) on **Automatic** for regional forecasts,
   or enter a preset such as **Rain**, **Storm** or **Blizzard**. Restart to apply the settings.

Requiring the plugin and sharing weather are independent. A required plugin with sharing off
uses personal settings. Sharing alone affects only players who run Real Weather. Leaving the
world restores personal choices.

## Plugin messages

The server sends `{ shared, preset }` on the `real-weather` channel at login and when an event
changes the weather. A plugin enabled after login requests the current state with
`{ type: "get" }`. Only the requesting player receives that reply. Clients cannot set world weather.

## For other plugins

```js
api.emitCustomEvent("real-weather:set", { preset: "Blizzard" });  // everyone, until changed
api.emitCustomEvent("real-weather:set", { preset: "Automatic" }); // back to the world's setting (any case)
const now = {}; api.emitCustomEvent("real-weather:get", now);     // now.shared, now.preset
```

An event temporarily enables sharing even when **Shared weather** is off. It leaves plugin
installation and activation to the world profile and player. Automatic, a blank value, or a
missing preset clears the override. Preset names are case insensitive. The hub plugin falls
back to the regional forecast for unknown names.
