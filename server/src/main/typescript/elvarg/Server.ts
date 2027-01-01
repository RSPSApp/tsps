// Provide minimal browser globals for libs that expect window (e.g., phaser).
(global as any).window = (global as any).window ?? {};
(global as any).document = (global as any).document ?? { documentElement: {}, createElement: () => ({ canPlayType: () => "", getContext: () => ({ fillRect: () => {}, drawImage: () => {}, getImageData: () => ({ data: [0,0,0,0] }), putImageData: () => {} }) }) };
if (typeof (global as any).navigator === "undefined") {
(global as any).navigator = {};
}
(global as any).Image = (global as any).Image ?? function () { return {}; };
(global as any).HTMLCanvasElement = (global as any).HTMLCanvasElement ?? function () {};
import * as path from "path";
import * as fs from "fs";
import Module = require("module");
import { GameBuilder } from "./game/GameBuilder";
import { GameConstants } from "./game/GameConstants";
import { CachePipeline } from "./game/cache/CachePipeline";
import { World } from "./game/World";
import { ShutdownDeaths } from "./game/task/impl/ShutdownDeaths";
import { ObjectManager } from "./game/entity/impl/object/ObjectManager";
import { NetworkBuilder } from "./net/NetworkBuilder";
import { NetworkConstants } from "./net/NetworkConstants";
import { PluginManager } from "./plugins/PluginManager";
import { Flooder } from "./util/flood/Flooder";
import { ServerLogger } from "./util/ServerLogger";
import { PlayerPunishment } from "./util/PlayerPunishment";
import { Accounts } from "./game/entity/impl/player/Accounts";
import type { PlayerPersistence } from "./game/entity/impl/player/persistence/PlayerPersistence";

export interface ShutdownOptions {
  /**
   * Runs first, before plugins are told the server is shutting down. Throwing cancels the
   * shutdown with nothing stopped, so a check that can fail belongs here rather than in afterPersist.
   */
  beforeShutdown?: () => void;
  /** Runs after player persistence succeeds, before exit. Throwing cancels the shutdown. */
  afterPersist?: () => void;
  /** Process exit code for a plain exit (ignored by the nodemon restart mode). */
  exitCode?: number;
  /**
   * Called once, with why, when this shutdown does not go ahead: another shutdown is already
   * in progress, beforeShutdown threw, player persistence failed, or afterPersist threw. The
   * server keeps running.
   */
  onCancelled?: (reason: string) => void;
}

function notifyCancelled(options: ShutdownOptions, reason: string): void {
  try {
    options.onCancelled?.(reason);
  } catch (err) {
    console.error("[shutdown] onCancelled hook failed", err);
  }
}

/** How long a shutdown waits for its saves to be written before it is cancelled and the world goes on. */
const SHUTDOWN_SAVE_LIMIT_MS = 30_000;

function withinSaveTime<T>(writes: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`not written within ${SHUTDOWN_SAVE_LIMIT_MS / 1000} seconds`)), SHUTDOWN_SAVE_LIMIT_MS);
  });
  return Promise.race([writes, limit]).finally(() => clearTimeout(timer));
}

export class Server {
  private static flooder: Flooder = new Flooder();
  public static PRODUCTION = false;
  private static DEBUG_LOGGING = false;
  private static logger = {
    debug: (...args: any[]) => console.debug(...args),
    info: (...args: any[]) => console.info(...args),
    warn: (...args: any[]) => console.warn(...args),
    error: (...args: any[]) => console.error(...args),
  };
  private static updating = false;
  private static consolePatched = false;
  private static shuttingDown = false;
  private static gracefulHandlersInstalled = false;

  private static setupFileLogging() {
    if (Server.consolePatched) return;
    ServerLogger.install(path.join(process.cwd(), "logs", "server.log"));
    Server.consolePatched = true;
  }

  private static installProductionPathResolver() {
    const moduleAny = Module as any;
    if (moduleAny.__elvargProdPathResolverInstalled) {
      return;
    }
    moduleAny.__elvargProdPathResolverInstalled = true;

    const originalResolveFilename = moduleAny._resolveFilename;
    const cwd = process.cwd();
    const sourceRoot = path.join(cwd, "src", "main", "typescript", "elvarg");
    const distRoot = path.join(cwd, "dist");
    const pluginsRoot = path.join(cwd, "plugins");
    const brokenPluginsPrefix = `${path.sep}Users${path.sep}plugins${path.sep}`;

    const resolveCandidate = (request: string, parent?: NodeModule): string => {
      if (typeof request !== "string" || request.length === 0) {
        return request;
      }

      const parentFilename =
        parent && typeof (parent as any).filename === "string"
          ? (parent as any).filename
          : null;
      const absoluteRequest =
        path.isAbsolute(request)
          ? request
          : parentFilename
            ? path.resolve(path.dirname(parentFilename), request)
            : request;

      if (absoluteRequest.startsWith(sourceRoot)) {
        const relativePath = path.relative(sourceRoot, absoluteRequest);
        return path.join(distRoot, relativePath);
      }

      if (absoluteRequest.startsWith(brokenPluginsPrefix)) {
        const relativePath = absoluteRequest.slice(brokenPluginsPrefix.length);
        return path.join(pluginsRoot, relativePath);
      }

      return request;
    };

    // Relative requests resolved for a directory, reused while their module stays loaded. Node
    // only keeps its own per-caller fast path for the call that first loaded a module, so a
    // require() inside a function resolves in full on every call: a package.json walk and stats,
    // about 90 µs each on Windows. With hundreds of players that was 15-20% of tick CPU
    // (bot logins and gear presets above all). A hit is only used while the resolved module is
    // still in require.cache, so Module._load returns the same module it would have; a module
    // dropped from the cache (a test reloading it) resolves again from disk.
    const resolvedRelative = new Map<string, string>();

    moduleAny._resolveFilename = function patchedResolveFilename(
      request: string,
      parent: NodeModule | undefined,
      isMain: boolean,
      options: any
    ) {
      const directory = !isMain && options === undefined && typeof request === "string" &&
        request.charCodeAt(0) === 46 /* "." */ && parent
        ? (parent as any).path ?? (typeof parent.filename === "string" ? path.dirname(parent.filename) : undefined)
        : undefined;
      const key = directory === undefined ? undefined : `${directory}\0${request}`;
      if (key !== undefined) {
        const hit = resolvedRelative.get(key);
        if (hit !== undefined && moduleAny._cache[hit] !== undefined) {
          return hit;
        }
      }
      const resolved = resolveUncached.call(this, request, parent, isMain, options);
      if (key !== undefined) {
        resolvedRelative.set(key, resolved);
      }
      return resolved;
    };

    function resolveUncached(this: unknown, request: string, parent: NodeModule | undefined, isMain: boolean, options: any): string {
      try {
        return originalResolveFilename.call(this, request, parent, isMain, options);
      } catch (originalError) {
        const rewritten = resolveCandidate(request, parent);
        if (rewritten === request) {
          throw originalError;
        }

        const directExists =
          fs.existsSync(rewritten) ||
          fs.existsSync(`${rewritten}.js`) ||
          fs.existsSync(`${rewritten}.json`) ||
          fs.existsSync(`${rewritten}.node`);
        if (!directExists) {
          throw originalError;
        }

        return originalResolveFilename.call(this, rewritten, parent, isMain, options);
      }
    }
  }

  private static installGlobalCrashHandlers() {
    // A dead log pipe (EPIPE) would otherwise loop: the handler below logs to the same pipe.
    for (const out of [process.stdout, process.stderr]) out.on("error", () => {});
    process.on("uncaughtException", (err) => {
      console.error("[fatal] uncaughtException", err);
    });
    process.on("unhandledRejection", (reason) => {
      console.error("[fatal] unhandledRejection", reason);
    });
  }

  private static installGracefulShutdownHandlers() {
    if (Server.gracefulHandlersInstalled) {
      return;
    }
    Server.gracefulHandlersInstalled = true;

    process.on("SIGINT", () => {
      void Server.gracefulShutdown("SIGINT");
    });
    process.on("SIGTERM", () => {
      void Server.gracefulShutdown("SIGTERM");
    });
    // Closing the terminal the server runs in.
    process.on("SIGHUP", () => {
      void Server.gracefulShutdown("SIGHUP");
    });
    process.once("SIGUSR2", () => {
      void Server.gracefulShutdown("SIGUSR2", "restart");
    });
  }

  private static async gracefulShutdown(
    reason: string,
    mode: "exit" | "restart" = "exit",
    options: ShutdownOptions = {}
  ): Promise<void> {
    if (Server.shuttingDown) {
      console.info(`[shutdown] ${reason} ignored: shutdown already in progress`);
      notifyCancelled(options, "a shutdown is already in progress");
      return;
    }
    Server.shuttingDown = true;

    try {
      options.beforeShutdown?.();
    } catch (err) {
      console.error("[shutdown] beforeShutdown hook failed; shutdown cancelled before anything stopped.", err);
      Server.shuttingDown = false;
      notifyCancelled(options, err instanceof Error ? err.message : String(err));
      return;
    }

    let recoveryFiles: string[] = [];

    // From here no tick runs (GameEngine) and no login or packet is acted on (ClientConnection). A countdown
    // or a command calls this from within a tick, which is finished first, whole.
    await new Promise<void>((resolve) => setImmediate(resolve));

    try {
      const onlinePlayers = World.getPlayers().sizeReturn();
      console.info(
        `[shutdown] ${reason} received. Persisting ${onlinePlayers} online players...`
      );
      const pending: Promise<unknown>[] = [];
      PluginManager.emitServerShutdown({ timestamp: Date.now(), waitUntil: work => pending.push(work) });
      // After the hooks: they leave a dying player alone, and would carry one who has just respawned to the end of a trip.
      ShutdownDeaths.finish();
      const saved = World.savePlayers("shutdown");
      GameConstants.PLAYER_PERSISTENCE.holdSaves();
      // Last-played times are written lazily (Accounts.touchLastPlayed).
      Accounts.flush();
      const persistence = GameConstants.PLAYER_PERSISTENCE;
      const written = typeof persistence.refusedAtShutdown === "function"
        ? persistence.refusedAtShutdown() : (persistence as PlayerPersistence).flush().then(() => []);
      const [refused] = await withinSaveTime(Promise.all([written, PlayerPunishment.flush(), ...pending]));
      if (saved.failed > refused.length) throw new Error(`${saved.failed} player snapshot(s) failed`);
      if (refused.length > 0) {
        recoveryFiles = persistence.writeRecoveryFiles(refused);
        refused.forEach(({ key, refusal }, index) => console.error(
          `[shutdown] ${key} COULD NOT BE SAVED (${refusal}). Their unsaved progress is in ${recoveryFiles[index]}. `
          + 'They can\'t log in until it is restored or dismissed with "yarn saves:recover".'
        ));
      }
      console.info("[shutdown] Player persistence completed.");
    } catch (err) {
      console.error("[shutdown] Persistence failed; shutdown cancelled. Fix the error and retry the shutdown.", err);
      Server.resumeWorld();
      notifyCancelled(options, `saving players failed (${err instanceof Error ? err.message : String(err)})`);
      return;
    }

    try {
      options.afterPersist?.();
    } catch (err) {
      console.error("[shutdown] afterPersist hook failed; shutdown cancelled.", err);
      // The world goes on with these characters: the next shutdown writes their state then.
      for (const file of recoveryFiles) {
        try {
          fs.rmSync(file, { force: true });
        } catch (error) {
          console.error(`[shutdown] ${file} could not be removed. The server goes on, so it is out of date: remove it by hand.`, error);
        }
      }
      Server.resumeWorld();
      notifyCancelled(options, err instanceof Error ? err.message : String(err));
      return;
    }

    try {
      console.info(`[shutdown] Removed ${ObjectManager.removePluginObjects()} plugin objects.`);
    } catch (err) {
      console.error("[shutdown] Removing plugin objects failed", err);
    }

    try {
      console.info(`[shutdown] Removed ${PluginManager.removeUnownedPluginNpcs()} plugin NPCs.`);
    } catch (err) {
      console.error("[shutdown] Removing plugin NPCs failed", err);
    }

    if (mode === "restart") {
      console.info("[shutdown] Continuing nodemon restart (SIGUSR2).");
      process.kill(process.pid, "SIGUSR2");
      return;
    }

    process.exit(options.exitCode ?? 0);
  }

  /** A cancelled shutdown: the world ticks, logs players in and saves them again. */
  private static resumeWorld(): void {
    Server.shuttingDown = false;
    GameConstants.PLAYER_PERSISTENCE.resumeSaves();
    ShutdownDeaths.resume();
  }

  public static async main(args: string[]): Promise<void> {
    try {
      Server.setupFileLogging();
      Server.installGlobalCrashHandlers();
      Server.installGracefulShutdownHandlers();
      Server.installProductionPathResolver();

      const productionArg = args.find((arg) => arg === "0" || arg === "1");
      if (productionArg) {
        Server.PRODUCTION = productionArg === "1";
      }
      const disablePlayerBots = args.includes("--disablePlayerBots");
      if (disablePlayerBots) {
        process.env.DISABLE_PLAYER_BOTS = "1";
        console.info("[Server] --disablePlayerBots: no bots log in at startup");
      }
      const stressTestArg = args.find((arg) => arg.startsWith("--stressTest"));
      if (stressTestArg) {
        const [, rawCount] = stressTestArg.split("=");
        const count = rawCount ? Number(rawCount) : 300;
        process.env.STRESS_TEST_BOT_COUNT = String(
          Number.isFinite(count) && count > 0 ? Math.floor(count) : 300
        );
        // Stress-test bots replace the startup bot population (Bots.plugin).
        // Bots are normally excluded from visibility work; a stress run wants that
        // cost measured, so opt in unless explicitly disabled.
        if (process.env.STRESS_TEST_BOT_UPDATES !== "0") {
          process.env.STRESS_TEST_BOT_UPDATES = "1";
        }
        console.info(
          `[Server] --stressTest enabled (${process.env.STRESS_TEST_BOT_COUNT} stress_test bots,` +
          ` botVisibilityUpdates=${process.env.STRESS_TEST_BOT_UPDATES})`
        );
      }

      const cache = await CachePipeline.initialize();
      console.info(`[cache] active ${cache.name} (revision ${cache.revision})`);

      PluginManager.loadFromDirectory(path.join(process.cwd(), "plugins"));
      GameConstants.PLAYER_PERSISTENCE.opened?.();

      console.debug(
        `[server] initializing in ${
          Server.PRODUCTION ? "production" : "development"
        } mode`
      );
      // Start game logic (schedules GameEngine ticks, loads definitions, etc.)
      new GameBuilder().initialize();
      Server.releaseStartupMemory();
      new NetworkBuilder().initialize(NetworkConstants.WEBSOCKET_PORT);
    } catch (e) {
      console.log(e, "error");
      console.error(`An error occurred while binding the Bootstrap: ${e}`);
      process.exit(1);
    }
  }

  /**
   * Startup peaks well above the steady heap, and the tick loop never idles long enough for V8's
   * memory reducer to hand the freed pages back (~300 MiB on native Node). One last-resort GC does.
   */
  private static releaseStartupMemory(): void {
    try {
      require("v8").setFlagsFromString("--expose-gc");
      require("vm").runInNewContext("gc")({ type: "major", execution: "sync", flavor: "last-resort" });
    } catch {
      // Runtimes without these builtins (the browser host's WebContainer) manage their own memory.
    }
  }

  public static logDebug(logMessage: string) {
    if (!Server.DEBUG_LOGGING) {
      return;
    }

    Server.logger.info(logMessage);
  }

  public static getLogger() {
    return Server.logger;
  }

  /** True from the start of a graceful shutdown until it exits or cancels itself. */
  public static isShuttingDown(): boolean {
    return Server.shuttingDown;
  }

  public static isUpdating() {
    return Server.updating;
  }

  public static setUpdating(isUpdating: boolean) {
    Server.updating = isUpdating;
  }

  /** Trigger the graceful shutdown sequence (persist players, then exit the process). */
  public static shutdown(reason: string = "shutdown", options: ShutdownOptions = {}): void {
    void Server.gracefulShutdown(reason, "exit", options);
  }

  public static getFlooder() {
    return Server.flooder;
  }
}

if (require.main === module) {
  void Server.main(process.argv.slice(2).length > 0 ? process.argv.slice(2) : ["1"]);
}
