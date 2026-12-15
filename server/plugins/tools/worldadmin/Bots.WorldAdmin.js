"use strict";

// Item icons and item search for the Bots section's setup forms (the section itself is
// BotScripts.WorldAdmin.js): they do not depend on a bot framework. And the bot API of /host's browser
// world, both of them behind its token (browserBotHandler).

const { createRequestHandler, HttpError, send } = require("./Http.WorldAdmin");
const { itemIconDataUri } = require("./ItemIcons.WorldAdmin");
const { scriptBotRoutes } = require("./BotScripts.WorldAdmin");

async function botRoutes(request, response, url, api) {
  if (url.pathname === "/api/bots/item-icon") {
    if (request.method !== "GET") throw new HttpError(405, "Method not allowed");
    const id = Number(url.searchParams.get("id"));
    if (!Number.isInteger(id) || id < 0 || id > 2147483647) throw new HttpError(400, "Choose a valid item ID.");
    const src = itemIconDataUri(api.core, id);
    if (!src) throw new HttpError(404, "No cached inventory sprite for that item.");
    send(response, 200, { id, src });
    return true;
  }
  if (url.pathname === "/api/bots/item-search") {
    if (request.method !== "GET") throw new HttpError(405, "Method not allowed");
    const text = (url.searchParams.get("text") ?? "").trim();
    if (!text || text.length > 100) throw new HttpError(400, "Enter 1–100 characters to search.");
    try {
      const query = new URLSearchParams({ kind: "item", text, limit: "20" });
      const result = await fetch(`http://127.0.0.1:${Number(process.env.WEBSOCKET_PORT || 43594)}/api/cache-search?${query}`, { signal: AbortSignal.timeout(5000) });
      if (!result.ok) throw new Error("Cache search unavailable.");
      send(response, 200, await result.json());
    } catch { throw new HttpError(503, "Item search needs the game server and CacheEditorCatalog plugin running."); }
    return true;
  }
  return false;
}

/**
 * /host's browser world has no world admin page: its browser plugin (rsps-website
 * host/templates/BrowserHostPlugin.ts) serves the Bots tab's API on a loopback port with this handler.
 */
function browserBotHandler(api, token, port) {
  return createRequestHandler({ token, loopback: true, port }, {
    async dispatch(request, response, url) {
      if (await scriptBotRoutes(request, response, url, api)) return true;
      if (await botRoutes(request, response, url, api)) return true;
      throw new HttpError(404, "Not found");
    },
  }, []);
}

module.exports = { botRoutes, browserBotHandler };
