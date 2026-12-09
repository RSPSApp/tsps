"use strict";

// Services: long-running managers built on ScriptBots, such as the Living World, that decide which
// bots log in, where and on which script. A service registers itself through the
// `script-bots:service` custom event, `{ service }`, from its plugin's register():
//
//   {
//     id: "living",                     // ::sbot living ..., bot_service, the panels
//     name: "Living World",
//     description: "…",
//     start(), stop(),                  // on and off; stop logs its bots out
//     status() -> { running, summary, details? }   // summary: one line of text
//     tick?(nowMs),                     // every game tick, after the bots' turns
//     command?: { name: "lw", help, run(words) -> string[] }   // its own chat command (admins)
//   }
//
// ScriptBots gives a service its game tick and its chat command, so the service needs nothing of
// the core API. Everyone controls services through `script-bots:control`: `services` lists them,
// `service { id, op: "start" | "stop" | "status" | "command", words }` runs one.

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
  return { ...service, id, name: String(service.name ?? id) };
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
  };
}

const list = () => [...services.values()].map(describe);

/** One service operation: start, stop, status, or a command's words (`["who", "Zezima"]`). */
function run({ id, op = "status", words = [] }) {
  const service = get(id);
  switch (String(op).toLowerCase()) {
    case "start":
    case "on":
      service.start();
      return describe(service);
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
      throw new Error(`No service operation '${op}'; operations: start, stop, status, command`);
  }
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

module.exports = { startServices, register, list, run, get, tick, describe, _services: services };
