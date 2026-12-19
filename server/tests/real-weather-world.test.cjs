// Run after `yarn build`: node --test tests/real-weather-world.test.cjs
// Server-wide Real Weather (docs/real-weather.md): what a player is sent at login and when another
// plugin sets a weather. Real players and their real packet senders. Two things are stood in for:
// the plugin's two settings, because the server reads them once, when it starts, and the list of
// players online, so the test needs no cache or map to put players in the World.
const assert = require("node:assert/strict");
const { before, beforeEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");

const plugin = require("../plugins/world/RealWeather.plugin");
const settings = { "RealWeather:shared": false, "RealWeather:preset": "Automatic" };
let core, login;
const events = {};
const online = [];

before(() => {
  const coreApi = PluginManager.getCoreApi();
  core = new Proxy({ World: { getPlayers: () => online } }, { get: (object, name) => object[name] ?? coreApi[name] });
  const real = PluginManager.createApi("RealWeatherTest");
  const api = new Proxy({ core,
    getPluginConfig: (key, fallback) => (key in settings ? settings[key] : fallback),
    onPlayerLogin: (handler) => { login = handler; },
    onCustomEvent: (name, handler) => { events[name] = handler; },
  }, { get: (object, name) => object[name] ?? real[name] ?? (() => {}) });
  plugin.register(api);
});

beforeEach(() => {
  settings["RealWeather:shared"] = false;
  settings["RealWeather:preset"] = "Automatic";
  events["real-weather:set"]({ preset: "Automatic" });
});

/** A real player, online, whose content-data sends are recorded (and still sent). */
function player(t, name) {
  const p = new Player(null);
  p.getSession = () => ({ sendClientPacket: () => true, write: () => true });
  p.setUsername(name);
  const sender = p.getPacketSender();
  const sendContentData = sender.sendContentData.bind(sender);
  p.weather = [];
  sender.sendContentData = (source, datasets) => {
    if (datasets?.[0]?.key === "worldWeather") p.weather.push({ source, row: datasets[0].rows[0] });
    return sendContentData(source, datasets);
  };
  online.push(p);
  t.after(() => { online.splice(online.indexOf(p), 1); });
  return p;
}

test("the settings are a boolean and a preset name", () => {
  assert.equal(plugin.config["RealWeather:shared"].type, "boolean");
  assert.equal(plugin.config["RealWeather:shared"].default, false);
  assert.equal(plugin.config["RealWeather:preset"].type, "string");
  assert.equal(plugin.config["RealWeather:preset"].default, "Automatic");
});

test("with the setting off, a login is told the world leaves the weather alone", (t) => {
  const p = player(t, "weatheroff");
  login({ player: p });
  assert.deepEqual(p.weather, [{ source: "server", row: { plugin: "realweatherplugin", shared: false, preset: "Automatic" } }]);
});

test("with the setting on, a login is sent the shared weather and the plugin to switch on", (t) => {
  settings["RealWeather:shared"] = true;
  settings["RealWeather:preset"] = "  Rain ";
  const p = player(t, "weatheron");
  login({ player: p });
  assert.deepEqual(p.weather.map((sent) => sent.row), [{ plugin: "realweatherplugin", shared: true, preset: "Rain" }]);
});

test("a preset that is not a name follows the forecast", (t) => {
  settings["RealWeather:shared"] = true;
  for (const [index, value] of ["", "   ", 7, null].entries()) {
    settings["RealWeather:preset"] = value;
    const p = player(t, `weatherbad${index}`);
    login({ player: p });
    assert.equal(p.weather[0].row.preset, "Automatic", String(value));
  }
});

test("real-weather:set shares a weather with everyone online, even with the setting off", (t) => {
  const a = player(t, "weatherevent1"), b = player(t, "weatherevent2");
  login({ player: a });
  login({ player: b });
  const request = { preset: "Blizzard" };
  events["real-weather:set"](request);
  assert.equal(request.handled, true);
  for (const p of [a, b]) {
    assert.deepEqual(p.weather.map((sent) => sent.row), [
      { plugin: "realweatherplugin", shared: false, preset: "Automatic" },
      { plugin: "realweatherplugin", shared: true, preset: "Blizzard" },
    ]);
  }
  // The same weather again sends nothing.
  events["real-weather:set"]({ preset: "Blizzard" });
  assert.equal(a.weather.length, 2);
  // A name this server does not know is passed on: the presets are the hub plugin's to know, and
  // it follows the forecast for one it does not have.
  events["real-weather:set"]({ preset: "Frogs" });
  assert.deepEqual(a.weather.at(-1).row, { plugin: "realweatherplugin", shared: true, preset: "Frogs" });
  const now = {};
  events["real-weather:get"](now);
  assert.deepEqual(now, { plugin: "realweatherplugin", shared: true, preset: "Frogs" });
  // Automatic ends the event: back to the world's own settings, here off.
  events["real-weather:set"]({ preset: "Automatic" });
  assert.deepEqual(b.weather.at(-1).row, { plugin: "realweatherplugin", shared: false, preset: "Automatic" });
  assert.equal(b.weather.length, 4);
});

test("Automatic in any case ends an event and is the forecast as a setting", (t) => {
  const p = player(t, "weathercase");
  login({ player: p });
  for (const name of ["automatic", "AUTOMATIC", "  Automatic  ", "", "   ", null, undefined, 7]) {
    events["real-weather:set"]({ preset: "Storm" });
    assert.equal(p.weather.at(-1).row.shared, true, String(name));
    events["real-weather:set"]({ preset: name });
    const now = {};
    events["real-weather:get"](now);
    assert.deepEqual(now, { plugin: "realweatherplugin", shared: false, preset: "Automatic" }, String(name));
    assert.deepEqual(p.weather.at(-1).row, now, String(name));
  }
  // Never an event to begin with: "automatic" does not start one.
  const before = p.weather.length;
  events["real-weather:set"]({ preset: "automatic" });
  assert.equal(p.weather.length, before);
  // As the world's setting, with sharing on, it is the forecast.
  settings["RealWeather:shared"] = true;
  settings["RealWeather:preset"] = "automatic";
  const q = player(t, "weathercase2");
  login({ player: q });
  assert.deepEqual(q.weather[0].row, { plugin: "realweatherplugin", shared: true, preset: "Automatic" });
});

test("a name the plugin may not have still starts an event (the names are the plugin's)", (t) => {
  const p = player(t, "weathertypo");
  login({ player: p });
  events["real-weather:set"]({ preset: "Rian" });
  assert.deepEqual(p.weather.at(-1).row, { plugin: "realweatherplugin", shared: true, preset: "Rian" });
});

test("a player who logs in during an event gets the event's weather", (t) => {
  events["real-weather:set"]({ preset: "Storm" });
  const p = player(t, "weatherlate");
  login({ player: p });
  assert.deepEqual(p.weather.map((sent) => sent.row), [{ plugin: "realweatherplugin", shared: true, preset: "Storm" }]);
});

test("a bot is sent nothing", (t) => {
  const p = player(t, "weatherbot");
  p.isPlayerBot = () => true;
  login({ player: p });
  assert.deepEqual(p.weather, []);
});
