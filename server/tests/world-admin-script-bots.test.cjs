// The world-admin panel's Script bots section: its API asks ScriptBots only through
// script-bots:control, and the page lists services, deploys and removes bots through it.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { Readable } = require("node:stream");
const { test } = require("node:test");
const { JSDOM } = require(require.resolve("jsdom", { paths: [path.resolve(__dirname, "../../client")] }));

const panel = path.resolve(__dirname, "../plugins/tools/worldadmin/panel");
const { scriptBotRoutes } = require("../plugins/tools/worldadmin/ScriptBots.WorldAdmin");

/** A fake ScriptBots behind script-bots:control: one bot, two scripts, the Living World service. */
function fakeScriptBots() {
  const calls = [];
  const state = {
    bots: [{ username: "sb1", name: "sb1", at: { x: 3222, y: 3218, z: 0 }, script: { id: "roam", params: {} }, state: "running its script", takeover: null, deployedVia: "command" }],
    living: false,
  };
  const results = {
    list: () => state.bots,
    scripts: () => [{ id: "roam", params: { radius: {} } }, { id: "skilling", params: { routine: {} } }],
    services: () => [{ id: "living", name: "Living World", running: state.living, summary: state.living ? "300 accounts" : "not started yet" }],
    deploy: (event) => ({ ok: true, spawned: Array.from({ length: event.count }, (_, i) => `new${i}`) }),
    remove: (event) => { state.bots = state.bots.filter((bot) => bot.username !== event.username); return { removed: event.username }; },
    removeall: () => { const removed = state.bots.map((bot) => bot.username); state.bots = []; return { removed }; },
    hold: (event) => state.bots.find((bot) => bot.username === event.username),
    service: (event) => { state.living = event.op === "start"; return results.services()[0]; },
  };
  const api = {
    emitCustomEvent(name, event) {
      if (name !== "script-bots:control") return;
      calls.push(event);
      const action = results[event.action];
      if (!action) event.error = `No action ${event.action}`;
      else event.result = action(event);
    },
  };
  return { api, calls, state };
}

/** Runs one request through the routes: { status, body } or null when the route is not theirs. */
async function request(api, method, pathname, body) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  Object.assign(req, { method, url: pathname, headers: { "content-type": "application/json", origin: "http://localhost:49600", host: "localhost:49600", "sec-fetch-site": "same-origin" } });
  let status = 0;
  let text = "";
  const res = {
    headersSent: false,
    writeHead(code) { status = code; this.headersSent = true; return this; },
    setHeader() {}, end(chunk) { text += chunk ?? ""; },
  };
  const handled = await scriptBotRoutes(req, res, new URL(pathname, "http://localhost:49600"), api);
  return handled ? { status, body: text ? JSON.parse(text) : null } : null;
}

test("the routes ask script-bots:control only, and refuse actions outside the panel's set", async () => {
  const { api, calls } = fakeScriptBots();
  const snapshot = await request(api, "GET", "/api/script-bots");
  assert.equal(snapshot.status, 200);
  assert.equal(snapshot.body.available, true);
  assert.deepEqual(snapshot.body.services.map((service) => service.id), ["living"]);
  const deploy = await request(api, "POST", "/api/script-bots/control", { action: "deploy", script: "roam", count: 2, location: { x: 1, y: 2, z: 0 } });
  assert.deepEqual(deploy.body.result.spawned, ["new0", "new1"]);
  assert.equal(calls.at(-1).source, "panel");
  await assert.rejects(() => request(api, "POST", "/api/script-bots/control", { action: "run", code: "x" }), /Unknown action/);
  assert.equal(await request(api, "GET", "/api/bots"), null, "the PlayerBots routes are not this file's");
});

test("without ScriptBots the snapshot says so instead of failing", async () => {
  const snapshot = await request({ emitCustomEvent() {} }, "GET", "/api/script-bots");
  assert.equal(snapshot.body.available, false);
  assert.match(snapshot.body.error, /not running/);
});

test("the Script bots section turns the Living World on, deploys and removes a bot", async (t) => {
  const { api: game, calls, state } = fakeScriptBots();
  const dom = new JSDOM("<main></main>", { runScripts: "outside-only", url: "http://localhost:49600/" });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.eval(fs.readFileSync(path.join(panel, "panel.js"), "utf8"));
  w.eval(fs.readFileSync(path.join(panel, "ScriptBots.WorldAdmin.js"), "utf8"));
  const flashes = [];
  const api = async (pathname, body) => {
    const result = await request(game, body === undefined ? "GET" : "POST", pathname, body);
    return { ok: result.status === 200, status: result.status, body: result.body };
  };
  const container = w.document.querySelector("main");
  const section = w.LocalScriptBots.mount(container, w.LocalPluginPanel.el, api, (kind, text) => flashes.push([kind, text]));
  section.show(true, true);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  await settle();
  const button = (text) => [...container.querySelectorAll("button")].find((b) => b.textContent === text);
  assert.match(container.textContent, /Living World · off/);
  assert.match(container.textContent, /Logged in \(1\)/);

  button("Turn on").click();
  await settle();
  assert.equal(state.living, true);
  assert.match(container.textContent, /Living World · on/);
  const asked = calls.find((call) => call.action === "service");
  assert.deepEqual([asked.id, asked.op, asked.source], ["living", "start", "panel"]);

  container.querySelector("form").dispatchEvent(new w.Event("submit", { cancelable: true }));
  await settle();
  const deploy = calls.find((call) => call.action === "deploy");
  assert.equal(deploy.script, "roam");
  assert.deepEqual(deploy.location, { x: 3222, y: 3218, z: 0 });
  assert.ok(flashes.some(([, text]) => /Logged in 1: new0/.test(text)));

  button("Remove").click();
  await settle();
  assert.equal(state.bots.length, 0);
  assert.match(container.textContent, /No ScriptBots bots are logged in/);
  section.show(false, true);
});
