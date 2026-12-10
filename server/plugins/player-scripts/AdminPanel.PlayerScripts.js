"use strict";

// The in-game admin panel's Bots tab (plugins/tools/adminpanel, Bots.AdminPanel.js), answered by
// PlayerScripts. `admin:bots` lists the player scripts as launchers and logs bots in on one, where the
// admin stands or in Lumbridge, with the script's default params (::sbot and ::sbots set others).
// `admin:bot-controls` lists the bots and pauses one ("manual") or sets it following the admin
// ("recruit", the follow_player script). `::bots` opens the tab.

const Control = require("./Control.PlayerScripts");

const LUMBRIDGE = Object.freeze({ x: 3222, y: 3218, z: 0 });
const MAX_DEPLOY = 50;

function allowed(api, player) {
  const { PlayerRights, PluginManager } = api.core;
  return !!player && PlayerRights.hasAdminRights(player) && PluginManager.playerHasCommandRights(player, "sbot");
}

function control(action, args = {}) {
  const event = { ...args, action };
  Control.answer(event);
  if (event.error) throw new Error(event.error);
  return event.result;
}

function adminBots(api, event) {
  event.handled = true;
  event.allowed = allowed(api, event.actor);
  if (!event.allowed) {
    event.error = "You do not have permission to deploy bots.";
    return;
  }
  event.limit = MAX_DEPLOY;
  event.managed = control("list").length;
  event.capacity = null;
  if (event.action === "catalogue") {
    event.launchers = control("scripts").map((script) => ({
      key: `script:${script.id}`, kind: "activity", name: script.name, detail: script.group ?? "tools",
      description: script.description, setupFields: [], location: LUMBRIDGE, allowLocation: true, allowSkills: false,
    }));
  } else if (event.action === "deploy") {
    try {
      if (!Number.isSafeInteger(event.count) || event.count < 1 || event.count > MAX_DEPLOY) throw new Error(`Choose 1-${MAX_DEPLOY} bots.`);
      const where = event.actor.getLocation();
      const location = event.usePlayerLocation ? { x: where.getX(), y: where.getY(), z: where.getZ() } : LUMBRIDGE;
      const script = String(event.key ?? "").replace(/^script:/, "");
      const { spawned } = control("deploy", { script, count: event.count, location, source: "admin-panel" });
      event.result = { ok: spawned.length > 0, message: `Logged in ${spawned.length} on ${script}.` };
    } catch (error) {
      event.result = { ok: false, error: error.message };
    }
  }
}

function botControls(api, event) {
  event.handled = true;
  if (!allowed(api, event.actor)) {
    event.error = "You do not have permission to control bots.";
    return;
  }
  if (event.action === "catalogue") {
    event.bots = control("list").slice(0, 200).map((bot) => ({ username: bot.username, name: bot.name, mode: bot.takeover ? "paused" : bot.script.id }));
    event.allowed = { behavior: true };
    event.modes = ["manual", "recruit"];
    return;
  }
  try {
    if (event.operation !== "behavior") throw new Error("Use ::sbots for that.");
    if (event.mode === "manual") control("hold", { username: event.username });
    else if (event.mode === "recruit") control("assign", { username: event.username, script: "follow_player", params: { owner: event.actor.getUsername(), kit: "none" } });
    else throw new Error("Use ::sbots for that.");
  } catch (error) {
    event.error = error.message;
  }
}

function register(api) {
  api.onCustomEvent("admin:bots", (event) => adminBots(api, event));
  api.onCustomEvent("admin:bot-controls", (event) => botControls(api, event));
  api.registerCommand("bots", ({ player }) => {
    const event = { player, tab: "bots", handled: false };
    api.emitCustomEvent("admin:open", event);
    if (!event.handled) player.sendMessage("Use ::sbots for the bots window.");
    return true;
  }, api.core.PlayerRights.ADMINISTRATOR, "Open the admin panel's Bots tab");
}

module.exports = { register, _test: { adminBots, botControls } };
