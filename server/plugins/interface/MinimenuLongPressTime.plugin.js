/**
 * All Settings > Controls: "Minimenu long-press time" (setting 233, a number row the mobile list
 * shows). Its varbit (13835) holds the milliseconds a finger rests before the menu opens. A new
 * time is asked for in live's words, and one outside live's limits becomes the nearest of them
 * (the live mobile client, January 2027). Until the player chooses, it is the row's default in
 * settings.json: the 300 that live sends at login (rsprox.com 2accb152c3ca4aa790b0de6fe549beb4,
 * 9ed89577f7c941c18e51487fe7d73a0b).
 */
const Value = require("./ValueWarning");

const SETTING_ID = 233;
const MIN_MS = 100;
const MAX_MS = 1000;
const PROMPT = `Set minimenu long-press time in milliseconds (Min: ${MIN_MS}, Max: ${MAX_MS}):`;

let pluginApi = null;

function settingClicked(request) {
  if (request.handled || request.settingId !== SETTING_ID) return;
  request.handled = true;
  Value.promptSetting(pluginApi, request.player, SETTING_ID, PROMPT, MAX_MS, MIN_MS);
}

module.exports = {
  name: "MinimenuLongPressTime",
  description: "Settings option for how long a finger rests before the menu opens on mobile, asked as a number of milliseconds.",
  register(api) {
    pluginApi = api;
    api.onCustomEvent("settings:setting-clicked", settingClicked);
  },
  _test: { settingClicked, setApi: (api) => { pluginApi = api; } },
};
