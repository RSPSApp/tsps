"use strict";

// Item icons and item search for the Bots section's setup forms (the section itself is
// PlayerScripts.WorldAdmin.js): they do not depend on a bot framework.

const { HttpError, send } = require("./Http.WorldAdmin");
const { itemIconDataUri } = require("./ItemIcons.WorldAdmin");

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

module.exports = { botRoutes };
