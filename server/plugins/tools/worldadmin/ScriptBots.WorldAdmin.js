"use strict";

// The Script bots section's API: the ScriptBots framework's bots (plugins/scriptbots),
// asked only through its `script-bots:control` custom event. WorldAdmin requires nothing of
// ScriptBots, so either can be off; the PlayerBots routes (Bots.WorldAdmin) are separate.
//
//   GET  /api/script-bots           { available, bots, scripts }
//   POST /api/script-bots/control   { action, ...arguments } for the actions below

const { HttpError, readJson, send } = require("./Http.WorldAdmin");
const { originAllowed } = require("./Access.WorldAdmin");

const ACTIONS = new Set(["deploy", "remove", "removeall", "hold", "release", "assign", "params", "plan-deploy", "plan-stop", "plan-delete"]);

function control(api, action, args = {}) {
  const event = { ...args, action };
  api.emitCustomEvent("script-bots:control", event);
  if (event.error) throw new HttpError(400, event.error);
  if (event.result === undefined) throw new HttpError(503, "The ScriptBots plugin is not running.");
  return event.result;
}

function snapshot(api) {
  try {
    return { available: true, bots: control(api, "list"), scripts: control(api, "scripts"), plans: control(api, "plans") };
  } catch (error) {
    return { available: false, error: error.message };
  }
}

async function scriptBotRoutes(request, response, url, api) {
  if (url.pathname === "/api/script-bots") {
    if (request.method !== "GET") throw new HttpError(405, "Method not allowed");
    send(response, 200, snapshot(api));
    return true;
  }
  if (url.pathname === "/api/script-bots/control") {
    if (request.method !== "POST") throw new HttpError(405, "Method not allowed");
    if (!originAllowed(request)) throw new HttpError(403, "Cross-origin request refused");
    const body = await readJson(request);
    const action = String(body?.action ?? "");
    if (!ACTIONS.has(action)) throw new HttpError(400, `Unknown action '${action}'`);
    const result = control(api, action, { ...body, source: "panel" });
    send(response, 200, { result });
    return true;
  }
  return false;
}

module.exports = { scriptBotRoutes, snapshot, ACTIONS };
