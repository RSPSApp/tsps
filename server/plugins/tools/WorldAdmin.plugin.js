const crypto = require("crypto");
const path = require("path");
const fs = require("fs");
const { resolveAccess, localOnlyMessage } = require("./worldadmin/Access.WorldAdmin");
const { createPageServer, reloadCertificate, watchCertificate } = require("./worldadmin/Tls.WorldAdmin");
const { createRequestHandler, HttpError, send } = require("./worldadmin/Http.WorldAdmin");
const { playerRoutes } = require("./worldadmin/Players.WorldAdmin");
const { broadcastRoutes } = require("./worldadmin/Broadcast.WorldAdmin");
const { PLAYER_TOOLS_CONFIG } = require("./worldadmin/PlayerTools.WorldAdmin");
const { botRoutes } = require("./worldadmin/Bots.WorldAdmin");
const { scriptBotRoutes, registerBotScripts } = require("./worldadmin/BotScripts.WorldAdmin");
const { readPluginZip, downloadPluginRelease, savePluginZip, deletePluginZip } = require("./worldadmin/PluginZip.WorldAdmin");

// The world config page's own HTTP listener (spec "Saving", "Restart", "Access").
//   WORLD_ADMIN_PORT (default 49600), WORLD_ADMIN_TOKEN (fixed token), WORLD_ADMIN_BIND (only with a 24+ character token)
//   WORLD_ADMIN_TLS_CERT and WORLD_ADMIN_TLS_KEY (PEM files: https instead of http, reloaded when renewed)
// Without WORLD_ADMIN_TOKEN the generated token is kept in data/definitions/world-admin.token
// (gitignored) so the page stays signed in across the restarts it triggers.
// The startup log prints the page URL and where the token is (never the token itself); open
// http://localhost:<port>/?token=<token> once and the page sets a cookie.
// Apply writes data/definitions/world.local.json only (never world.json):
//   manual     - written now, restart by hand;
//   dev        - nodemon restarts after the write (exit code 0);
//   supervised - TSPS_SUPERVISED=1, exits 75 so on-failure restart policies bring it back.
// With players online the write waits for the GameUpdate countdown and runs after players are saved.

const SUPERVISED_EXIT_CODE = 75;
const DEV_EXIT_CODE = 0;
const DEFAULT_COUNTDOWN_SECONDS = 60;
const MAX_COUNTDOWN_SECONDS = 24 * 60 * 60;
const PLUGIN_NAME = "WorldAdmin";
const PLUGIN_DIRECTORY = path.join(__dirname, "..");
const DEFINITIONS_DIRECTORY = () => path.resolve("data/definitions");
const TOKEN_FILE_NAME = "world-admin.token";
const SELF_OFF_WARNING =
  "This turns off the world config page; you'd need to edit world.local.json by hand to turn it back on.";

let pluginApi = null;
let httpServer = null;
let access = null;
let boundPort = null;
let stopCertificateWatch = null;
// The accepted Apply or plain restart on its way: { id, kind: "countdown" | "now", seconds?, restart }.
// `restart` is true for /api/restart, which has no config to write.
let pendingApply = null;
// Why the last accepted Apply did not happen: { at, message }. Cleared when a new one is accepted.
let lastFailure = null;

/**
 * How the server comes back after Apply. Under nodemon (`yarn dev`, `yarn start`, `dev:stress`,
 * or nodemon started by hand or from an IDE in server/) nodemon.json sets TSPS_RESTARTER=nodemon
 * in the server's environment. npm_lifecycle_event=dev (exported by npm/yarn for the "dev"
 * script) is kept as a fallback for a nodemon run with another config.
 */
function restartMode() {
  if (process.env.TSPS_SUPERVISED === "1") return "supervised";
  if (process.env.TSPS_RESTARTER === "nodemon" || process.env.npm_lifecycle_event === "dev") return "dev";
  return "manual";
}

function onlinePlayers() {
  return pluginApi.core.World.getPlayers()?.sizeReturn?.() ?? 0;
}

function gameUpdateStatus() {
  const payload = {};
  pluginApi.emitCustomEvent("GameUpdate:status", payload);
  return payload;
}

function shuttingDown() {
  return pluginApi.core.Server.isShuttingDown?.() === true;
}

/**
 * Drops a countdown Apply that GameUpdate no longer runs for us (cancelled in game with
 * ::gameUpdate cancel). Once the countdown has fired the shutdown is in progress, and its own
 * afterPersist / onCancelled settle the pending apply.
 */
function pendingApplyNow(status) {
  if (
    pendingApply?.kind === "countdown" &&
    !(status.scheduled === true && status.id === pendingApply.id) &&
    !shuttingDown()
  ) {
    pendingApply = null;
  }
  return pendingApply;
}

function readLayers() {
  return pluginApi.core.WorldConfigStore.read(DEFINITIONS_DIRECTORY());
}

function plainObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

/** The store's plan, plus a warning when the change switches this page itself off. */
function planFor(layers, changes) {
  const catalog = pluginApi.core.WorldConfigCatalog.build(PLUGIN_DIRECTORY, layers);
  const plan = pluginApi.core.WorldConfigStore.plan(layers, changes, catalog);
  const switchedTo =
    plainObject(plan.nextLocal?.plugins)[PLUGIN_NAME] ?? plainObject(layers.shipped?.plugins)[PLUGIN_NAME];
  if (switchedTo !== false) return plan;
  return { ...plan, warnings: [...plan.warnings, SELF_OFF_WARNING] };
}

function layerSummary(layers) {
  const summary = { localHash: layers.localHash, localExists: layers.localExists };
  if (layers.localError) summary.localError = layers.localError;
  return summary;
}

function clientToolUrl(flag) {
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return `http://localhost:${port}/?${flag}=1`;
}

/** Plugins contribute query parameters; this host owns the local client origin. */
function pluginTools() {
  const event = { tools: [] };
  pluginApi.emitCustomEvent("WorldAdmin:tools", event);
  const seen = new Set();
  return (Array.isArray(event.tools) ? event.tools : []).filter(tool => tool && /^[a-z][a-z0-9-]{0,63}$/.test(tool.id) &&
    typeof tool.label === "string" && tool.label.trim().length > 0 && tool.label.length <= 60 &&
    tool.params && typeof tool.params === "object" && !Array.isArray(tool.params) &&
    Object.entries(tool.params).every(([key, value]) => /^[a-z][a-z0-9-]{0,39}$/.test(key) && typeof value === "string" && value.length <= 100) &&
    !seen.has(tool.id) && seen.add(tool.id)).slice(0, 20).flatMap(tool => {
      const base = clientToolUrl("cache");
      if (!base) return [];
      const url = new URL(base);
      for (const [key, value] of Object.entries(tool.params)) url.searchParams.set(key, value);
      return [{ id: tool.id, label: tool.label, url: url.href }];
    });
}

function catalogAction() {
  const layers = readLayers();
  const status = gameUpdateStatus();
  const pending = pendingApplyNow(status);
  const players = pluginApi.core.World.getPlayers()?.stream?.().filter(Boolean) ?? [];
  const bots = players.filter(player => player.isPlayerBot?.()).length;
  return {
    status: 200,
    body: {
      catalog: pluginApi.core.WorldConfigCatalog.build(PLUGIN_DIRECTORY, layers),
      layers: layerSummary(layers),
      cacheEditorUrl: clientToolUrl("cache"),
      mapEditorUrl: clientToolUrl("edit"),
      toolLinks: pluginTools(),
      mode: restartMode(),
      onlinePlayers: onlinePlayers(),
      playerCount: players.length - bots,
      botCount: bots,
      playerProfile: pluginApi.core.GameConstants?.WORLD_PROFILE,
      jsonPlayerSaves: pluginApi.core.GameConstants?.PLAYER_PERSISTENCE?.constructor.name === "JsonPlayerPersistence",
      countdown: {
        remainingSeconds: status.remainingSeconds ?? 0,
        scheduled: status.scheduled === true,
        available: status.remainingSeconds !== undefined,
      },
      pending: pending ? { kind: pending.kind, seconds: pending.seconds, restart: pending.restart } : null,
      lastFailure,
    },
  };
}

function previewAction({ changes }) {
  return { status: 200, body: planFor(readLayers(), changes) };
}

function checkPluginMutationAllowed() {
  const status = gameUpdateStatus();
  if (pendingApplyNow(status) || status.scheduled || shuttingDown()) {
    throw new HttpError(409, "Wait for the pending restart before changing installed plugins.");
  }
}

function installRelease(release) {
  checkPluginMutationAllowed();
  const catalog = pluginApi.core.WorldConfigCatalog;
  savePluginZip(PLUGIN_DIRECTORY, release, catalog.build(PLUGIN_DIRECTORY, readLayers()).plugins);
  catalog.invalidate();
  return { status: 201, body: { name: release.manifest.name, version: release.manifest.version } };
}

async function installPluginAction({ packageId, version }) {
  checkPluginMutationAllowed();
  return installRelease(await downloadPluginRelease(packageId, version));
}

function deletePluginAction({ packageId }) {
  checkPluginMutationAllowed();
  deletePluginZip(PLUGIN_DIRECTORY, packageId);
  pluginApi.core.WorldConfigCatalog.invalidate();
  return { status: 200, body: { deleted: true } };
}

function writeError(err) {
  const message = err instanceof Error ? err.message : String(err);
  return { status: /changed since loaded|fix it by hand/.test(message) ? 409 : 500, body: { error: message } };
}

function recordFailure(id, reason) {
  const plainRestart = pendingApply?.id === id && pendingApply.restart;
  if (pendingApply?.id === id) pendingApply = null;
  const message = `Restart cancelled: ${reason}.${plainRestart ? "" : " Nothing was written."}`;
  lastFailure = { at: new Date().toISOString(), message };
}

/**
 * The beforeShutdown hook: refuses a restart whose write is already doomed (world.local.json
 * edited by hand or broken since Apply), before any plugin is shut down. afterPersist checks
 * again, for an edit made while players are being saved.
 */
function checkBeforeShutdown(id, expectedHash) {
  return function checkWorldConfigUnchanged() {
    let reason = null;
    try {
      const layers = readLayers();
      if (layers.localError) reason = `world.local.json does not parse (${layers.localError}); fix it by hand first`;
      else if (layers.localHash !== expectedHash) reason = "world.local.json changed since loaded; reload the page and try again";
    } catch (err) {
      reason = err instanceof Error ? err.message : String(err);
    }
    if (reason === null) return;
    console.error(`[world-admin] world.local.json not written, restart cancelled: ${reason}`);
    recordFailure(id, reason);
    throw new Error(reason);
  };
}

/** The afterPersist hook: writes what Apply accepted, refusing if the file changed since. */
function deferredWrite(id, nextLocal, expectedHash) {
  return function writeWorldConfig() {
    try {
      pluginApi.core.WorldConfigStore.write(DEFINITIONS_DIRECTORY(), nextLocal, expectedHash);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      console.error(`[world-admin] world.local.json not written, restart cancelled: ${reason}`);
      recordFailure(id, reason);
      throw err;
    }
    if (pendingApply?.id === id) pendingApply = null;
    console.info("[world-admin] world.local.json written; restarting");
  };
}

// Written by a dev-mode restart after the saves: nodemon only starts the server again when a file it
// watches changes (a clean exit on its own leaves it waiting), and a restart has no config to write.
const RESTART_MARKER = "world-admin.restart.json";

/** The afterPersist hook of a dev-mode restart: touches the marker so nodemon restarts. */
function restartMarker(id) {
  return function writeRestartMarker() {
    const file = path.join(DEFINITIONS_DIRECTORY(), RESTART_MARKER);
    fs.writeFileSync(file, JSON.stringify({ restartedAt: new Date().toISOString() }) + "\n");
    if (pendingApply?.id === id) pendingApply = null;
    console.info(`[world-admin] ${RESTART_MARKER} written; nodemon restarts the server`);
  };
}

/** Server.shutdown's onCancelled: the restart did not happen and the server keeps running. */
function restartCancelled(id) {
  return function onRestartCancelled(reason) {
    // A refused write already recorded the precise reason (and cleared the pending apply).
    if (pendingApply?.id !== id && lastFailure) return;
    console.warn(`[world-admin] restart cancelled: ${reason}`);
    recordFailure(id, reason);
  };
}

function restartNow(id, shutdownOptions, reason) {
  pendingApply = { id, kind: "now", restart: reason === "restart" };
  return {
    status: 202,
    body: { applied: "restarting" },
    // Only once the 202 has been sent: the shutdown may exit the process.
    afterResponse: () => pluginApi.core.Server.shutdown(reason, shutdownOptions),
  };
}

/** `seconds` isn't a countdown the page accepts: the 400, else null. */
function badSeconds(seconds) {
  if (Number.isInteger(seconds) && seconds > 0 && seconds <= MAX_COUNTDOWN_SECONDS) return null;
  return { status: 400, body: { error: `seconds must be a whole number from 1 to ${MAX_COUNTDOWN_SECONDS}` } };
}

/** A restart (a page's, a countdown, a shutdown) is already on its way: the 409, else null. */
function restartAlreadyPending() {
  const status = gameUpdateStatus();
  if (pendingApplyNow(status) || status.scheduled === true || status.remainingSeconds > 0 || shuttingDown()) {
    return { status: 409, body: { error: "A restart is already pending; cancel it first" } };
  }
  return null;
}

/**
 * With players online, the GameUpdate countdown of `seconds`, then the shutdown with
 * `shutdownOptions`; with nobody online (or GameUpdate off), the shutdown now.
 */
function scheduleRestart(id, seconds, shutdownOptions, reason) {
  if (onlinePlayers() > 0) {
    const start = { seconds, id, ...shutdownOptions };
    pluginApi.emitCustomEvent("GameUpdate:start", start);
    if (start.error) return { status: 409, body: { error: start.error } };
    if (start.accepted === true) {
      lastFailure = null;
      pendingApply = { id, kind: "countdown", seconds, restart: reason === "restart" };
      return { status: 202, body: { applied: "countdown", seconds } };
    }
    // Nothing answered: GameUpdate is switched off, so there is no countdown.
  }
  lastFailure = null;
  return restartNow(id, shutdownOptions, reason);
}

function applyAction({ changes, localHash, seconds = DEFAULT_COUNTDOWN_SECONDS }) {
  const refused = badSeconds(seconds) ?? restartAlreadyPending();
  if (refused) return refused;
  const layers = readLayers();
  if (layers.localError) {
    return { status: 409, body: { error: `world.local.json does not parse (${layers.localError}); fix it by hand first` } };
  }
  if (localHash !== layers.localHash) {
    return { status: 409, body: { error: "world.local.json changed since you loaded it; reload the page" } };
  }
  const plan = planFor(layers, changes);
  if (plan.errors.length > 0) return { status: 400, body: plan };

  const mode = restartMode();
  if (mode === "manual") {
    try {
      pluginApi.core.WorldConfigStore.write(DEFINITIONS_DIRECTORY(), plan.nextLocal, layers.localHash);
    } catch (err) {
      return writeError(err);
    }
    lastFailure = null;
    console.info("[world-admin] world.local.json written; takes effect at the next restart");
    return { status: 200, body: { applied: "written", restartNeeded: true, plan } };
  }

  const id = crypto.randomUUID();
  const shutdownOptions = {
    beforeShutdown: checkBeforeShutdown(id, layers.localHash),
    afterPersist: deferredWrite(id, plan.nextLocal, layers.localHash),
    onCancelled: restartCancelled(id),
    exitCode: mode === "supervised" ? SUPERVISED_EXIT_CODE : DEV_EXIT_CODE,
  };
  return scheduleRestart(id, seconds, shutdownOptions, "worldConfig");
}

/**
 * Restarts without a config change, e.g. to run a new build: the update countdown for online
 * players first, as Apply does. Only where something brings the server back (nodemon, or a
 * supervisor with TSPS_SUPERVISED=1); without one a restart would only stop the world.
 */
function restartAction({ seconds = DEFAULT_COUNTDOWN_SECONDS }) {
  const refused = badSeconds(seconds) ?? restartAlreadyPending();
  if (refused) return refused;
  const mode = restartMode();
  if (mode === "manual") {
    return {
      status: 409,
      body: { error: "Nothing would start the server again: run it under a supervisor with TSPS_SUPERVISED=1, or under nodemon" },
    };
  }
  const id = crypto.randomUUID();
  const shutdownOptions = {
    onCancelled: restartCancelled(id),
    exitCode: mode === "supervised" ? SUPERVISED_EXIT_CODE : DEV_EXIT_CODE,
  };
  if (mode === "dev") shutdownOptions.afterPersist = restartMarker(id);
  return scheduleRestart(id, seconds, shutdownOptions, "restart");
}

function cancelAction() {
  const payload = {};
  pluginApi.emitCustomEvent("GameUpdate:cancel", payload);
  if (pendingApply?.kind === "countdown" && !shuttingDown()) pendingApply = null;
  return { status: 200, body: { cancelled: payload.cancelled === true } };
}

const actions = {
  async dispatch(request, response, url) {
    if (url.pathname === "/api/server/shutdown" && process.env.TSPS_WORLD_ADMIN_SOCKET) {
      if (request.method !== "POST") throw new HttpError(405, "Method not allowed");
      if (shuttingDown() || pendingApplyNow(gameUpdateStatus())) throw new HttpError(409, "A restart is already pending.");
      lastFailure = null;
      response.once("finish", () => pluginApi.core.Server.shutdown("localPanelStop", {
        exitCode: 0,
        onCancelled(reason) { lastFailure = { at: new Date().toISOString(), message: `Stop cancelled: ${reason}` }; },
      }));
      send(response, 202, { stopping: true });
      return true;
    }
    if (await scriptBotRoutes(request, response, url, pluginApi)) return true;
    if (await botRoutes(request, response, url, pluginApi)) return true;
    if (await broadcastRoutes(request, response, url, pluginApi)) return true;
    return playerRoutes(request, response, url, pluginApi);
  },
  importPlugin: (body) => installRelease(readPluginZip(body)),
  installPlugin: installPluginAction,
  deletePlugin: deletePluginAction,
  catalog: catalogAction,
  zoneLayers: readLayers,
  preview: previewAction,
  apply: applyAction,
  restart: restartAction,
  cancel: cancelAction,
};

// The listener stays open through a shutdown: when the shutdown cancels itself the page still
// shows why. Process exit (or nodemon's SIGUSR2 restart) releases the port, and unref keeps the
// listener from holding the process open by itself.
async function startWorldAdmin() {
  if (process.env.BROWSER_HOST === "1" || httpServer) return;
  const tokenFile = path.join(DEFINITIONS_DIRECTORY(), TOKEN_FILE_NAME);
  access = resolveAccess(process.env, { tokenFile });
  for (const note of access.notes) console.warn(`[world-admin] ${note}`);
  // Behind the local panel (TSPS_WORLD_ADMIN_SOCKET) the panel serves https; its pipe stays http.
  const socket = process.env.TSPS_WORLD_ADMIN_SOCKET;
  const page = createPageServer(socket ? null : access.tls, createRequestHandler(
    { token: access.token, loopback: access.loopback, port: () => boundPort },
    actions,
    pluginApi.core.WorldConfigStore.worldSettingKeys(),
  ));
  if (page.error) return console.error(`[world-admin] ${page.error}`);
  const { server } = page;
  if (socket && process.platform !== "win32") require("fs").rmSync(socket, { force: true });
  const listening = await new Promise((resolve) => {
    server.on("error", (error) => {
      console.error(`[world-admin] server error: ${error.message}`);
      resolve(false);
    });
    if (socket) server.listen(socket, () => resolve(true));
    else server.listen(access.port, access.host, () => resolve(true));
  });
  if (!listening) return;
  server.unref();
  httpServer = server;
  boundPort = socket ? 0 : server.address().port;
  if (page.secure) stopCertificateWatch = watchCertificate(server, access.tls);
  if (socket) return;
  console.info(`[world-admin] listening on ${access.host}:${boundPort}${page.secure ? " (https)" : ""}`);
  // Loopback mode only answers to localhost; beyond it, the link names the certificate's host.
  const origin = page.secure ? `https://${access.loopback ? "localhost" : page.host}` : "http://localhost";
  console.info(`[world-admin] world config page: ${startupLinkMessage(`${origin}:${boundPort}/`, access.tokenSource, tokenFile)}`);
  const localOnly = localOnlyMessage(access, boundPort);
  if (localOnly) console.info(`[world-admin] ${localOnly}`);
}

/** The startup line. It never contains the token: logs end up in server.log and journald. */
function startupLinkMessage(url, tokenSource, tokenFile) {
  if (tokenSource === "env") return `${url}?token=<WORLD_ADMIN_TOKEN> (the configured WORLD_ADMIN_TOKEN)`;
  if (tokenSource === "file") {
    const shown = path.relative(process.cwd(), tokenFile).split(path.sep).join("/");
    return `${url}?token=<token from ${shown}>`;
  }
  return `${url} (the token could not be saved; set WORLD_ADMIN_TOKEN to use the page)`;
}

/** Tests only: close the listener and forget the state. */
function stopWorldAdmin() {
  const server = httpServer;
  httpServer = null;
  pendingApply = null;
  lastFailure = null;
  stopCertificateWatch?.();
  stopCertificateWatch = null;
  if (!server) return Promise.resolve();
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections?.();
  });
}

module.exports = {
  name: PLUGIN_NAME,
  description: "Local web page for editing world.json settings and plugin switches.",
  config: {
    [PLAYER_TOOLS_CONFIG]: {
      type: "boolean", label: "Player tools", default: true,
      help: "Show live teleport, item, skill and quest controls in the Players panel. The panel token grants owner access.",
    },
  },
  register(api) {
    pluginApi = api;
    api.onServerStartup(startWorldAdmin);
    registerBotScripts(api);
  },
  _test: { stop: stopWorldAdmin, reloadCertificate: () => reloadCertificate(httpServer, access.tls) },
};
