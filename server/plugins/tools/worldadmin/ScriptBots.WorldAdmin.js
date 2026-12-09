"use strict";

// The Script bots section's API: the ScriptBots framework's bots (plugins/scriptbots),
// asked only through its `script-bots:control` custom event. WorldAdmin requires nothing of
// ScriptBots, so either can be off; the PlayerBots routes (Bots.WorldAdmin) are separate.
//
//   GET  /api/script-bots           { available, bots, scripts }
//   GET  /api/script-bots/bot?username=   one bot's skills, inventory, equipment and vitals
//   POST /api/script-bots/watch     { bot, viewer }  show a bot in a viewer's game client (read only)
//   POST /api/script-bots/unwatch   { viewer }
//   POST /api/script-bots/control   { action, ...arguments } for the actions below

const { HttpError, readJson, send } = require("./Http.WorldAdmin");
const { originAllowed } = require("./Access.WorldAdmin");

const ACTIONS = new Set(["deploy", "remove", "removeall", "hold", "release", "assign", "params", "plan-deploy", "plan-stop", "plan-delete", "plan-save"]);

function control(api, action, args = {}) {
  const event = { ...args, action };
  api.emitCustomEvent("script-bots:control", event);
  if (event.error) throw new HttpError(400, event.error);
  if (event.result === undefined) throw new HttpError(503, "The ScriptBots plugin is not running.");
  return event.result;
}

const USERNAME = /^[a-z0-9][a-z0-9 _-]{0,19}$/i;
const watching = new Map(); // viewer (lower case) -> { bot, release }

function items(container) {
  return (container?.getItems?.() ?? []).flatMap((item, slot) => {
    const id = item?.getId?.() ?? 0;
    if (id <= 0) return [];
    return [{ slot, id, name: item.getDefinition?.()?.getName?.() ?? `Item ${id}`, amount: item.getAmount?.() ?? 1 }];
  });
}

/** A bot's vitals, skills and what it carries and wears, read from the live player. */
function detail(api, username) {
  const player = api.core?.World?.getPlayerByName?.(username);
  if (!player) throw new HttpError(404, "That bot is not online.");
  const skills = player.getSkillManager?.();
  const at = player.getLocation?.();
  return {
    username: player.getUsername(),
    hitpoints: player.getHitpoints?.() ?? 0,
    maxHitpoints: skills?.getMaxLevel?.(api.core.Skill.HITPOINTS) ?? 0,
    combatLevel: skills?.getCombatLevel?.() ?? 0,
    totalLevel: skills?.getTotalLevel?.() ?? 0,
    runEnergy: player.getRunEnergy?.() ?? 0,
    location: at ? { x: at.getX(), y: at.getY(), z: at.getZ() } : null,
    skills: api.core.Skill.values().map((skill) => ({
      name: skill.getName(), level: skills?.getCurrentLevel?.(skill) ?? 1, max: skills?.getMaxLevel?.(skill) ?? 1, xp: skills?.getExperience?.(skill) ?? 0,
    })),
    inventory: items(player.getInventory?.()),
    equipment: items(player.getEquipment?.()),
  };
}

/** Real players online, for "watch in game client". */
function viewers(api, botNames) {
  const out = [];
  try {
    api.core.World.getPlayers()?.forEach((player) => {
      if (player && !player.isPlayerBot?.() && !botNames.has(player.getUsername().toLowerCase())) {
        out.push({ username: player.getUsername(), watching: watching.get(player.getUsername().toLowerCase())?.bot ?? null });
      }
    });
  } catch {
    // no world: no viewers
  }
  return out.sort((a, b) => a.username.localeCompare(b.username));
}

function watch(api, body) {
  const bot = String(body?.bot ?? "");
  const viewerName = String(body?.viewer ?? "");
  if (!USERNAME.test(bot) || !USERNAME.test(viewerName)) throw new HttpError(400, "Choose a bot and an online game client.");
  const target = api.core.World.getPlayerByName(bot);
  const viewer = api.core.World.getPlayerByName(viewerName);
  if (!target) throw new HttpError(404, "Bot is no longer online.");
  if (!viewer || viewer.isPlayerBot?.()) throw new HttpError(403, "Log in to the game as a real player before watching a bot.");
  const key = viewer.getUsername().toLowerCase();
  if (watching.has(key)) throw new HttpError(409, "This viewer is already watching a bot; stop watching first.");
  const clear = () => watching.delete(key);
  if (!api.core.controlPlayer(viewer, target, clear, { readOnly: true })) {
    throw new HttpError(409, "Could not switch the game client to this bot. Finish any active interaction and try again.");
  }
  watching.set(key, { bot: target.getUsername(), target });
  return { watching: target.getUsername(), viewer: viewer.getUsername() };
}

function unwatch(api, body) {
  const viewerName = String(body?.viewer ?? "");
  if (!USERNAME.test(viewerName)) throw new HttpError(400, "Choose an online game client.");
  const key = viewerName.toLowerCase();
  const held = watching.get(key);
  if (!held || !api.core.releasePlayerControl(held.target)) throw new HttpError(409, "That viewer is not watching a bot.");
  watching.delete(key);
  return { watching: null, viewer: viewerName };
}

function snapshot(api) {
  try {
    const bots = control(api, "list");
    const names = new Set(bots.map((bot) => bot.username.toLowerCase()));
    return {
      available: true, bots, scripts: control(api, "scripts"), plans: control(api, "plans"),
      viewers: viewers(api, names), clientUrl: `http://localhost:${Number(process.env.PORT || 3000)}`,
    };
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
  if (url.pathname === "/api/script-bots/bot") {
    if (request.method !== "GET") throw new HttpError(405, "Method not allowed");
    send(response, 200, detail(api, String(url.searchParams.get("username") ?? "")));
    return true;
  }
  if (url.pathname === "/api/script-bots/watch" || url.pathname === "/api/script-bots/unwatch") {
    if (request.method !== "POST") throw new HttpError(405, "Method not allowed");
    if (!originAllowed(request)) throw new HttpError(403, "Cross-origin request refused");
    const body = await readJson(request);
    send(response, 200, url.pathname.endsWith("/watch") ? watch(api, body) : unwatch(api, body));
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
