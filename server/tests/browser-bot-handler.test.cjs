// /host's browser world serves the Bots tab's API through browserBotHandler (rsps-website
// host/templates/BrowserHostPlugin.ts requires it): behind its token, the bot scripts routes and the item routes.
// Run: node --test tests/browser-bot-handler.test.cjs
const assert = require("node:assert/strict");
const http = require("node:http");
const { test } = require("node:test");
const { browserBotHandler } = require("../plugins/tools/worldadmin/Bots.WorldAdmin");

test("the browser bot API needs its token, serves /api/bot-scripts and the item routes, and nothing else", async () => {
  const token = "test-browser-bots-token";
  const server = http.createServer(browserBotHandler({ core: {} }, token, () => server.address().port));
  try {
    await new Promise((resolve, reject) => server.listen(0, "127.0.0.1", resolve).once("error", reject));
    const base = `http://127.0.0.1:${server.address().port}`;
    const headers = { Authorization: `Bearer ${token}` };
    assert.equal((await fetch(base + "/api/bot-scripts/overview")).status, 401);
    assert.notEqual((await fetch(base + "/api/bot-scripts/overview", { headers })).status, 404, "bot scripts routes are served");
    assert.equal((await fetch(base + "/api/bots/item-icon?id=-1", { headers })).status, 400, "item routes are served");
    assert.equal((await fetch(base + "/api/bots", { headers })).status, 404, "the routine API is gone");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
