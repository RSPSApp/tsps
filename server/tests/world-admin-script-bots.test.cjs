// The world-admin panel's Script bots section: its API asks ScriptBots only through
// script-bots:control, and the page lists, deploys and removes bots through it.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { Readable } = require("node:stream");
const { test } = require("node:test");
const { JSDOM } = require(require.resolve("jsdom", { paths: [path.resolve(__dirname, "../../client")] }));

const panel = path.resolve(__dirname, "../plugins/tools/worldadmin/panel");
const { scriptBotRoutes } = require("../plugins/tools/worldadmin/ScriptBots.WorldAdmin");

/** A fake ScriptBots behind script-bots:control: one bot, two scripts. */
function fakeScriptBots() {
  const calls = [];
  const state = {
    bots: [{ username: "sb1", name: "sb1", at: { x: 3222, y: 3218, z: 0 }, script: { id: "roam", params: {} }, state: "running its script", takeover: null, deployedVia: "command" }],
  };
  const results = {
    list: () => state.bots,
    plans: () => [{ id: "p1", name: "P1", rows: [{ script: "roam", count: 2 }], deployed: null }],
    scripts: () => [{ id: "roam", params: { radius: { type: "number", label: "Tiles from the place", default: 6 } } }, { id: "skilling", params: { routine: {} } }],
    deploy: (event) => ({ ok: true, spawned: Array.from({ length: event.count }, (_, i) => `new${i}`) }),
    remove: (event) => { state.bots = state.bots.filter((bot) => bot.username !== event.username); return { removed: event.username }; },
    removeall: () => { const removed = state.bots.map((bot) => bot.username); state.bots = []; return { removed }; },
    hold: (event) => state.bots.find((bot) => bot.username === event.username),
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
  assert.deepEqual(snapshot.body.scripts.map((script) => script.id), ["roam", "skilling"]);
  assert.equal(snapshot.body.services, undefined, "there are no services: Living World is a script");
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

test("the Script bots section deploys and removes a bot", async (t) => {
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
  assert.match(container.textContent, /Bots \(1\)/);
  assert.match(container.textContent, /roam \(1\)/, "bots are grouped by script");
  assert.doesNotMatch(container.textContent, /Living World ·/);

  container.querySelector("form").dispatchEvent(new w.Event("submit", { cancelable: true }));
  await settle();
  const deploy = calls.find((call) => call.action === "deploy");
  assert.equal(deploy.script, "roam");
  assert.deepEqual(deploy.location, { x: 3222, y: 3218, z: 0 });
  assert.ok(flashes.some(([, text]) => /Logged in 1: new0/.test(text)));

  // Typed parameters: roam declares a number, so the deploy form has a number field for it.
  assert.ok([...container.querySelectorAll(".sb-param")].some((label) => /Tiles|radius/i.test(label.textContent) || /radius/i.test(label.title)));

  // Select the bot: its pane has the script's parameters, hold and remove.
  button("▸ roam (1)").click();
  await settle();
  container.querySelector(".sb-bot").click();
  await settle();
  assert.ok(button("Hold") && button("Apply parameters") && button("Remove"));
  button("Remove").click();
  await settle();
  assert.equal(state.bots.length, 0);
  assert.match(container.textContent, /No ScriptBots bots are logged in/);
  section.show(false, true);
});

test("a bot's detail and watching it in a game client", async () => {
  const { api } = fakeScriptBots();
  const item = (id, name, amount = 1) => ({ getId: () => id, getAmount: () => amount, getDefinition: () => ({ getName: () => name }) });
  const skill = (name) => ({ getName: () => name });
  const bot = {
    getUsername: () => "sb1", isPlayerBot: () => true, getHitpoints: () => 7, getRunEnergy: () => 90,
    getLocation: () => ({ getX: () => 3222, getY: () => 3218, getZ: () => 0 }),
    getSkillManager: () => ({ getMaxLevel: () => 10, getCurrentLevel: () => 9, getExperience: () => 1154, getCombatLevel: () => 3, getTotalLevel: () => 240 }),
    getInventory: () => ({ getItems: () => [item(995, "Coins", 25), null, item(1265, "Bronze pickaxe")] }),
    getEquipment: () => ({ getItems: () => [] }),
  };
  const viewer = { getUsername: () => "Admin", isPlayerBot: () => false };
  const controlled = [];
  api.core = {
    Skill: { HITPOINTS: skill("Hitpoints"), values: () => [skill("Hitpoints"), skill("Mining")] },
    World: { getPlayerByName: (name) => ({ sb1: bot, Admin: viewer }[name] ?? null), getPlayers: () => ({ forEach: (fn) => [bot, viewer].forEach(fn) }) },
    controlPlayer: (by, target, clear, options) => { controlled.push([by.getUsername(), target.getUsername(), options.readOnly]); return true; },
    releasePlayerControl: () => true,
  };
  const detail = await request(api, "GET", "/api/script-bots/bot?username=sb1");
  assert.equal(detail.status, 200);
  assert.equal(detail.body.combatLevel, 3);
  assert.deepEqual(detail.body.inventory.map((entry) => [entry.slot, entry.name, entry.amount]), [[0, "Coins", 25], [2, "Bronze pickaxe", 1]]);
  assert.deepEqual(detail.body.skills.map((entry) => entry.name), ["Hitpoints", "Mining"]);
  await assert.rejects(request(api, "GET", "/api/script-bots/bot?username=nobody"), { status: 404 });

  const snapshot = await request(api, "GET", "/api/script-bots");
  assert.deepEqual(snapshot.body.viewers, [{ username: "Admin", watching: null }], "only real players, not bots, can watch");
  assert.equal((await request(api, "POST", "/api/script-bots/watch", { bot: "sb1", viewer: "Admin" })).status, 200);
  assert.deepEqual(controlled, [["Admin", "sb1", true]], "watching is read only");
  await assert.rejects(request(api, "POST", "/api/script-bots/watch", { bot: "sb1", viewer: "Admin" }), { status: 409 });
  assert.equal((await request(api, "POST", "/api/script-bots/unwatch", { viewer: "Admin" })).status, 200);
});
