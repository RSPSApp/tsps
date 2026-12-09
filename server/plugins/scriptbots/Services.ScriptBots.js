"use strict";

// Services: long-running managers built on ScriptBots, such as the Living World, that decide which
// bots log in, where and on which script. A service registers itself through the
// `script-bots:service` custom event, `{ service }`, from its plugin's register():
//
//   {
//     id: "living",                     // ::sbot living ..., bot_service, the panels
//     name: "Living World",
//     description: "…",
//     params?: { name: { type, label, default, min, max, ... } },   // as a bot script's params
//     start(params), stop(),            // on (with its parameters) and off; stop logs its bots out
//     configure?(params),               // new parameters while it runs; without it, a restart
//     status() -> { running, summary, details? }   // summary: one line of text
//     tick?(nowMs),                     // every game tick, after the bots' turns
//     command?: { name: "lw", help, run(words) -> string[] }   // its own chat command (admins)
//   }
//
// ScriptBots gives a service its game tick and its chat command, so the service needs nothing of
// the core API. Everyone controls services through `script-bots:control`: `services` lists them,
// `service { id, op: "start" | "stop" | "status" | "params" | "command", params, words }` runs one.
//
// A service has parameters like a bot script (same types and checks, Script.PlayerSdk): they are
// given when it starts (`::sbot living on population 500`, a deployment plan, the panels) and can
// change while it runs. ScriptBots keeps the values; a service has no world config of its own.

const { resolveParams, coerceParam } = require("../sdk/Script.PlayerSdk");

const services = new Map();
let pluginApi = null;
let commandOf = null;

function normalize(service) {
  if (!service || typeof service !== "object") throw new Error("A service is an object");
  const id = String(service.id ?? "").trim().toLowerCase();
  if (!/^[a-z][a-z0-9_-]{0,31}$/.test(id)) throw new Error(`Invalid service id '${service.id}'`);
  for (const name of ["start", "stop", "status"]) {
    if (typeof service[name] !== "function") throw new Error(`Service '${id}' needs ${name}()`);
  }
  const params = {};
  for (const [key, spec] of Object.entries(service.params ?? {})) {
    if (!/^[a-z][a-zA-Z0-9_]{0,31}$/.test(key) || !spec?.type) throw new Error(`Service '${id}': parameter '${key}' needs a type`);
    params[key] = Object.freeze({ label: key, ...spec });
  }
  const normalized = { ...service, id, name: String(service.name ?? id), params: Object.freeze(params) };
  normalized.values = resolveParams(normalized, {}, { partial: true });
  return normalized;
}

/** Parameters from an object, or from words: `name value ...` or `name=value ...`. */
function paramsFrom(service, given) {
  if (given === undefined || given === null) return {};
  if (typeof given === "object" && !Array.isArray(given)) return given;
  const words = (Array.isArray(given) ? given.map(String) : String(given).trim().split(/\s+/)).filter(Boolean);
  const out = {};
  for (let i = 0; i < words.length; i++) {
    const [key, inline] = words[i].split("=", 2);
    const value = inline !== undefined ? inline : words[++i];
    if (value === undefined) throw new Error(`No value for ${key}`);
    if (!Object.hasOwn(service.params, key)) throw new Error(`${service.name} has no parameter '${key}'; it takes ${Object.keys(service.params).join(", ") || "none"}`);
    out[key] = coerceParam(key, service.params[key], value.replace(/_/g, " "));
  }
  return out;
}

/** Applies new parameter values (merged onto the current ones); a running service gets them now. */
function setValues(service, given) {
  const values = resolveParams(service, { ...service.values, ...paramsFrom(service, given) });
  service.values = values;
  return values;
}

/** Registers a service; its chat command too, when it has one. */
function register(given) {
  const service = normalize(given);
  if (services.has(service.id)) throw new Error(`A service '${service.id}' is already registered`);
  services.set(service.id, service);
  const command = service.command;
  if (command?.name && typeof command.run === "function" && pluginApi && commandOf) {
    pluginApi.registerCommand(command.name, commandOf(service), pluginApi.core.PlayerRights.ADMINISTRATOR,
      command.help ?? `${service.name}: ::${command.name} help`);
  }
  return service;
}

function get(id) {
  const service = services.get(String(id ?? "").toLowerCase());
  if (!service) throw new Error(`No service '${id}'${services.size ? `; services: ${[...services.keys()].join(", ")}` : ""}`);
  return service;
}

function describe(service) {
  let status;
  try {
    status = service.status() ?? {};
  } catch (error) {
    status = { running: false, summary: `status failed: ${error.message}` };
  }
  return {
    id: service.id, name: service.name, description: service.description ?? "",
    running: status.running === true, summary: String(status.summary ?? ""), details: status.details ?? null,
    command: service.command?.name ?? null,
    params: Object.entries(service.params).map(([key, spec]) => ({ key, ...spec })),
    values: { ...service.values },
  };
}

const list = () => [...services.values()].map(describe);

const isRunning = (service) => {
  try {
    return service.status()?.running === true;
  } catch {
    return false;
  }
};

/**
 * One service operation: start (with parameters), stop, status, params (change them; a running
 * service takes them at once), or a command's words (`["who", "Zezima"]`).
 */
function run({ id, op = "status", params, words = [] }) {
  const service = get(id);
  switch (String(op).toLowerCase()) {
    case "start":
    case "on": {
      const values = setValues(service, params);
      if (isRunning(service)) applyRunning(service, values);
      else service.start(values);
      return describe(service);
    }
    case "params":
    case "set": {
      const values = setValues(service, params ?? words);
      if (isRunning(service)) applyRunning(service, values);
      return describe(service);
    }
    case "stop":
    case "off":
      service.stop();
      return describe(service);
    case "status":
      return describe(service);
    case "command": {
      if (typeof service.command?.run !== "function") throw new Error(`Service '${service.id}' takes no commands`);
      const text = Array.isArray(words) ? words.map(String) : String(words ?? "").trim().split(/\s+/).filter(Boolean);
      return { ...describe(service), lines: (service.command.run(text) ?? []).map(String) };
    }
    default:
      throw new Error(`No service operation '${op}'; operations: start, stop, status, params, command`);
  }
}

function applyRunning(service, values) {
  if (typeof service.configure === "function") {
    service.configure(values);
    return;
  }
  service.stop();
  service.start(values);
}

/** Each game tick, after the bots: every service's own tick. One failing does not stop the rest. */
function tick(nowMs = Date.now()) {
  for (const service of services.values()) {
    if (typeof service.tick !== "function") continue;
    try {
      service.tick(nowMs);
    } catch (error) {
      pluginApi?.log?.("script_bots_service_tick_failed", { service: service.id, error: error.message });
    }
  }
}

/** `commandFor(service)` builds the chat handler for a service's own command (Control does). */
function startServices(api, commandFor) {
  pluginApi = api;
  commandOf = commandFor;
  api.onCustomEvent("script-bots:service", (event) => {
    try {
      event.service = register(event.service);
      event.registered = true;
    } catch (error) {
      event.error = error.message;
    }
  });
}

module.exports = { startServices, register, list, run, get, tick, describe, paramsFrom, _services: services };
