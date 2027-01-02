const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const { execFile, fork } = require("node:child_process");
const { resolveAccess, localOnlyMessage, originAllowed } = require("../plugins/tools/worldadmin/Access.WorldAdmin");
const { createRequestHandler, HttpError, send } = require("../plugins/tools/worldadmin/Http.WorldAdmin");
const { playerRoutes } = require("../plugins/tools/worldadmin/Players.WorldAdmin");
const { readPluginZip, downloadPluginRelease, savePluginZip, deletePluginZip } = require("../plugins/tools/worldadmin/PluginZip.WorldAdmin");
const { createPageServer, watchCertificate } = require("../plugins/tools/worldadmin/Tls.WorldAdmin");

function openPanel(url) {
  if (process.env.BROWSER === "none" || process.env.CI || process.env.SSH_CONNECTION) return;
  // Without -n, macOS can hand the link to a running headless Chrome instance.
  const [command, args] = process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
    : process.platform === "darwin" ? ["/usr/bin/open", ["-n", "-u", url]] : ["xdg-open", [url]];
  execFile(command, args, error => {
    // The error includes the command line and token.
    if (error) console.warn("[local-panel] Could not open the browser. Use the link above with your token.");
    else console.info("[local-panel] Sent the sign-in link to the default browser.");
  });
}

if (process.argv[2] === "--runner") {
  const preview = require("../../scripts/plugin-preview.cjs");
  function selectPreview() {
    const current = preview.active();
    process.env.TSPS_DEV_PLUGINS = current?.server ? path.join(preview.root, current.server) : "";
    return current?.server;
  }
  let lastServer = selectPreview();
  const nodemon = require("nodemon")({ script: "./src/main/typescript/elvarg/Server.ts", args: ["0"], ext: "ts,json,js", stdin: false });
  let quitting = false;
  setInterval(() => {
    const server = preview.active()?.server;
    if (!quitting && server !== lastServer) {
      lastServer = server;
      process.send?.("preview-changed");
    }
  }, 750).unref();
  const quit = () => {
    if (quitting) return;
    quitting = true;
    nodemon.emit("quit");
  };
  nodemon.on("start", () => process.send?.("starting"));
  nodemon.on("crash", () => process.send?.("crashed"));
  nodemon.on("exit", signal => {
    if (quitting) process.exit(0);
    if (!signal) process.send?.("idle");
  });
  process.on("message", message => {
    if (message === "quit") quit();
    if (message === "restart" && !quitting) {
      lastServer = selectPreview();
      nodemon.emit("restart");
    }
  });
  process.on("disconnect", quit);
} else {
  const tokenFile = path.resolve("data/definitions/world-admin.token");
  const access = resolveAccess(process.env, { tokenFile });
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "tsps-"));
  const socket = process.platform === "win32"
    ? `\\\\.\\pipe\\tsps-${path.basename(temporary)}`
    : path.join(temporary, "game.sock");
  let runner;
  let phase = "stopped";
  let waitingForStart = false;
  let restartAfterStop = false;
  let lastCatalogue;
  let closing = false;
  const definitions = path.dirname(tokenFile);
  const pluginDirectory = path.resolve("plugins");
  const offlineRoutes = new Set(["/api/zones", "/api/preview", "/api/apply", "/api/plugins/import", "/api/plugins/install", "/api/plugins/delete"]);

  function offline() {
    return phase === "stopped" && !runner;
  }

  function offlineConfig() {
    if (!offline()) throw new HttpError(409, "The game server is changing state.");
    require("ts-node/register/transpile-only");
    const { WorldConfigStore } = require("../src/main/typescript/elvarg/game/definition/WorldConfigStore");
    const { WorldConfigCatalog } = require("../src/main/typescript/elvarg/plugins/WorldConfigCatalog");
    const layers = WorldConfigStore.read(definitions);
    const catalog = WorldConfigCatalog.build(pluginDirectory, layers, true);
    return { WorldConfigStore, WorldConfigCatalog, layers, catalog };
  }

  function offlinePlan({ changes, localHash }, apply = false) {
    const { WorldConfigStore, layers, catalog } = offlineConfig();
    if (layers.localError || layers.localHash !== localHash) {
      throw new HttpError(409, "world.local.json changed or could not be read. Reload the panel.");
    }
    const plan = WorldConfigStore.plan(layers, changes, catalog);
    if (!apply) return { status: 200, body: plan };
    if (plan.errors.length) return { status: 400, body: plan };
    try {
      WorldConfigStore.write(definitions, plan.nextLocal, layers.localHash);
    } catch (error) {
      throw new HttpError(/changed since loaded|fix it by hand/.test(error.message) ? 409 : 500, error.message);
    }
    return { status: 200, body: { applied: "written", restartNeeded: true, plan } };
  }

  function installOffline(release) {
    const { WorldConfigCatalog } = offlineConfig();
    const { PluginManager, pluginNameFromFile } = require("../src/main/typescript/elvarg/plugins/PluginManager");
    const knownBundled = (lastCatalogue?.catalog.plugins ?? []).filter(plugin => !plugin.file.startsWith("imported/"));
    const files = fs.existsSync(pluginDirectory) ? PluginManager.discoverPluginFiles(pluginDirectory, PluginManager.MAX_PLUGIN_DEPTH) : [];
    savePluginZip(pluginDirectory, release, [...knownBundled, ...files.map(file => ({ file, name: pluginNameFromFile(file) }))]);
    WorldConfigCatalog.invalidate();
    return { status: 201, body: { name: release.manifest.name, version: release.manifest.version } };
  }

  function start() {
    phase = "starting";
    const child = fork(__filename, ["--runner"], {
      env: {
        ...process.env,
        TSPS_WORLD_ADMIN_SOCKET: socket,
        WORLD_ADMIN_TOKEN: access.token,
        // `dev:panel` is an explicit local-authoring entrypoint; set this to 0 to disable writes.
        CACHE_EDITOR_ENABLED: process.env.CACHE_EDITOR_ENABLED ?? "1",
      },
    });
    runner = child;
    let checkingPreview = false;
    async function restartForPreview() {
      if (checkingPreview || closing || runner !== child || phase === "stopping") return;
      checkingPreview = true;
      try {
        // A build can finish before the game starts serving the catalogue. Coalesce
        // those changes, even when nobody has the panel open in a browser.
        while (!closing && runner === child && (phase === "starting" || phase === "online")) {
          const game = await catalogue();
          if (closing || runner !== child) return;
          if (phase !== "starting") {
            await requestStop(true, game);
            return;
          }
          await new Promise(resolve => setTimeout(resolve, 750));
        }
      } catch (error) {
        console.warn("[plugin:dev] Server restart skipped:", error.message);
      } finally {
        checkingPreview = false;
      }
    }
    child.on("message", event => {
      if (event === "preview-changed") return restartForPreview();
      if (phase === "stopping" && event === "idle") {
        if (restartAfterStop) {
          restartAfterStop = false;
          phase = "starting";
          waitingForStart = true;
          child.send("restart");
        } else child.send("quit");
      } else if (event === "crashed" || event === "idle") phase = "failed";
      else if (phase !== "stopping" && event === "starting") {
        waitingForStart = false;
        phase = "starting";
      }
    });
    child.once("exit", () => {
      runner = undefined;
      phase = phase === "stopping" ? "stopped" : "failed";
      // The game may have saved a new startup list while the supervisor was running.
      for (const file of ["../.env", ".env"]) {
        if (!fs.existsSync(file)) continue;
        const value = require("node:util").parseEnv(fs.readFileSync(file, "utf8")).BOT_PLANS_RUN;
        if (value !== undefined) process.env.BOT_PLANS_RUN = value;
      }
      if (closing) process.exit(0);
    });
    child.on("error", error => console.error("[local-panel]", error.message));
  }

  function backend(url, request, method = request?.method ?? "GET") {
    return new Promise((resolve, reject) => {
      const headers = {
        ...request?.headers,
        Host: "localhost:0",
        Authorization: "Bearer " + access.token,
      };
      delete headers.host;
      delete headers.authorization;
      delete headers.cookie;
      if (headers.origin) headers.origin = "http://localhost:0";
      const proxy = http.request({ socketPath: socket, path: url, method, headers }, resolve);
      proxy.once("error", reject);
      if (request) {
        request.once("aborted", () => proxy.destroy());
        request.pipe(proxy);
      } else proxy.end();
    });
  }

  function offlinePlayers() {
    require("ts-node/register/transpile-only");
    const { PlayerRanks } = require("../src/main/typescript/elvarg/game/model/rights/PlayerRanks");
    const ranks = PlayerRanks.validate(JSON.parse(fs.readFileSync(path.join(definitions, "ranks.json"), "utf8")));
    return { ...lastCatalogue, ranks };
  }

  async function catalogue() {
    try {
      const response = await backend("/api/catalog");
      if (response.statusCode !== 200) throw new Error("Game panel unavailable");
      const chunks = [];
      for await (const chunk of response) chunks.push(chunk);
      const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (phase !== "stopping" && !waitingForStart) phase = "online";
      if (phase === "stopping" && data.lastFailure?.message.startsWith("Stop cancelled:")) {
        restartAfterStop = false;
        phase = "online";
      }
      lastCatalogue = data;
      return { status: 200, body: { ...data, serverStatus: phase } };
    } catch {
      if (phase === "online") phase = "starting";
      if (offline()) {
        const { layers, catalog } = offlineConfig();
        const importedNames = new Set(catalog.plugins.map(plugin => plugin.name));
        return { status: 200, body: {
          catalog: { ...catalog, world: [], options: catalog.options.filter(option => importedNames.has(option.owner)) },
          layers: { localHash: layers.localHash, localExists: layers.localExists, localError: layers.localError },
          offlinePluginEditing: true, mode: "manual", onlinePlayers: 0, serverStatus: phase,
        } };
      }
      return { status: 200, body: {
        catalog: lastCatalogue?.catalog ?? { plugins: [], options: [], world: [], membersWorld: true },
        layers: lastCatalogue?.layers ?? { localHash: "", localExists: false },
        mode: "dev", onlinePlayers: 0, serverStatus: phase,
      } };
    }
  }

  async function requestStop(restart, game) {
    if (phase !== "online" || game.body.serverStatus !== "online" || game.body.pending || game.body.countdown?.scheduled) {
      throw new HttpError(409, "Wait for the current server operation to finish.");
    }
    // Let the game save players and exit before asking nodemon to start it again.
    restartAfterStop = restart;
    phase = "stopping";
    try {
      const result = await backend("/api/server/shutdown", undefined, "POST");
      result.resume();
      if (result.statusCode !== 202) throw new Error("The server could not stop.");
    } catch (error) {
      if (phase === "stopping") {
        restartAfterStop = false;
        phase = "online";
      }
      throw new HttpError(409, error.message);
    }
    // Without the browser polling, the panel still needs to learn of a cancelled save.
    const child = runner;
    async function checkCancellation() {
      if (closing || runner !== child || phase !== "stopping") return;
      await catalogue();
      if (phase === "stopping") setTimeout(checkCancellation, 750).unref();
    }
    setTimeout(checkCancellation, 750).unref();
  }

  async function dispatch(request, response, url) {
    if (url.pathname === "/api/catalog") return false;
    if (offline() && offlineRoutes.has(url.pathname)) return false;
    if (!url.pathname.startsWith("/api/")) return false;
    if (url.pathname === "/api/server/shutdown") throw new HttpError(404, "Not found");
    if (request.method !== "GET" && !originAllowed(request)) throw new HttpError(403, "Cross-origin request refused");
    if (url.pathname.startsWith("/api/bot-scripts/") && (phase === "starting" || phase === "stopping")) {
      send(response, 503, { error: "The game server is changing state.", changingState: true });
      return true;
    }
    if (offline() && url.pathname.startsWith("/api/bot-scripts/")) {
      if (await require("./bot-catalog.cjs").offlineBotRoutes(request, response, url, offline)) return true;
      throw new HttpError(503, "Start the world to run bots.");
    }
    if (["/api/server/start", "/api/server/stop", "/api/server/restart"].includes(url.pathname)) {
      if (request.method !== "POST") throw new HttpError(405, "Method not allowed");
      request.resume();
      if (url.pathname.endsWith("/start") && ["stopped", "failed"].includes(phase)) {
        if (runner) { phase = "starting"; waitingForStart = true; runner.send("restart"); }
        else start();
      } else if (phase === "online" && (url.pathname.endsWith("/stop") || url.pathname.endsWith("/restart"))) {
        await requestStop(url.pathname.endsWith("/restart"), await catalogue());
      } else throw new HttpError(409, "The server is already changing state.");
      send(response, 202, { serverStatus: phase });
      return true;
    }
    try {
      const upstream = await backend(request.url, request);
      response.writeHead(upstream.statusCode, upstream.headers);
      upstream.pipe(response);
    } catch {
      if (request.method === "GET" && phase === "stopped" && await playerRoutes(request, response, url, undefined, offlinePlayers())) return true;
      send(response, 503, { error: "The game server is unavailable." });
    }
    return true;
  }

  // WORLD_ADMIN_TLS_CERT and _KEY make this listener https; the game behind the pipe stays http.
  const page = createPageServer(access.tls, createRequestHandler({
    token: access.token, loopback: access.loopback, port: () => server.address().port,
  }, {
    async catalog() {
      const result = await catalogue();
      result.body.panelVersion = Math.max(...["page.html", "panel.js", "panel.css", "Players.WorldAdmin.js", "PlayerTools.WorldAdmin.js", "PlayerTools.WorldAdmin.css"]
        .map(name => fs.statSync(path.join(pluginDirectory, "tools/worldadmin/panel", name)).mtimeMs));
      return result;
    },
    dispatch,
    zoneLayers: () => offlineConfig().layers,
    preview: body => offlinePlan(body),
    apply: body => offlinePlan(body, true),
    importPlugin: body => installOffline(readPluginZip(body)),
    installPlugin: async ({ packageId, version }) => installOffline(await downloadPluginRelease(packageId, version)),
    deletePlugin: ({ packageId }) => {
      const { WorldConfigCatalog } = offlineConfig();
      deletePluginZip(pluginDirectory, packageId);
      WorldConfigCatalog.invalidate();
      return { status: 200, body: { deleted: true } };
    },
  }, []));
  if (page.error) {
    console.error(`[local-panel] ${page.error}`);
    process.exit(1);
  }
  const { server } = page;
  server.listen(access.port, access.host, () => {
    for (const note of access.notes) console.warn("[local-panel]", note);
    if (page.secure) watchCertificate(server, access.tls);
    const tokenSource = access.tokenSource === "env" ? "WORLD_ADMIN_TOKEN" : path.relative(process.cwd(), tokenFile);
    const origin = page.secure ? `https://${access.loopback ? "localhost" : page.host}` : "http://localhost";
    const login = `${origin}:${server.address().port}/?token=`;
    console.info(`[local-panel] ${login}<token from ${tokenSource}>`);
    const localOnly = localOnlyMessage(access, server.address().port);
    if (localOnly) console.info(`[local-panel] ${localOnly}`);
    start();
    if (access.loopback) openPanel(login + encodeURIComponent(access.token));
  });
  process.on("exit", () => fs.rmSync(temporary, { recursive: true, force: true }));
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => {
    if (closing) return;
    closing = true;
    server.close();
    if (runner?.connected) runner.send("quit");
    else process.exit(0);
  });
}
