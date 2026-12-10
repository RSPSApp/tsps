"use strict";

// Filling minigames with bots. A bot script with a `fill` field says when the world should log
// bots in for it: Last Man Standing while a real player waits for more, Bounty Hunter while a
// real player is in the crater... The minigame itself knows nothing of bots; this host service
// looks at the world as anyone could (who stands where) and logs bots in and out through the host:
//
//   fill: {
//     every: 1,                         run every N game ticks
//     run(fill) { ... },                decide: fill.deploy(...), fill.remove(name)
//   }
//
// `fill` hands the decision what it needs: the real players standing in a box, the bots it
// logged in (with where they stand and their params), a deploy and a remove, the world's config.
// A bot it logs in leaves the world once its script finishes (its game is over for it).

const FILL_SOURCE = "fill:";

const fills = {
  tick: 0,
  /** Per script id: its deployments not yet in the world's list, and a serial for names. */
  byScript: new Map(),
};

function hostModule() {
  return require("./Host.BotScripts");
}

function world() {
  return require("../player-sdk/Server.PlayerSdk").worldServer();
}

/** Inside [x0, y0, x1, y1] on plane z (z omitted: any plane). */
function inBox(tile, [x0, y0, x1, y1], z) {
  return !!tile && tile.x >= x0 && tile.x <= x1 && tile.y >= y0 && tile.y <= y1 && (z == null || (tile.z ?? 0) === z);
}

function filler(script) {
  const S = world();
  const { host, deploy, remove } = hostModule();
  let own = fills.byScript.get(script.id);
  if (!own) fills.byScript.set(script.id, own = { serial: 0 });
  const source = `${FILL_SOURCE}${script.id}`;
  const bots = () => [...host.entries.values()]
    .filter((entry) => entry.source === source && entry.script.id === script.id)
    .map((entry) => {
      const handle = S.player(entry.username);
      return {
        name: entry.username,
        params: entry.player.getAttribute?.("bot-scripts:params") ?? {},
        at: handle && S.online(handle) ? S.location(handle) : null,
        instanced: handle ? S.instance(handle) != null : false,
        online: !!handle && S.online(handle),
        deployedAt: entry.deployedAt,
      };
    });
  return {
    tick: fills.tick,
    /** Real players (not bots, client connected) standing in a box on plane z. */
    realPlayersIn(box, z) {
      return S.realPlayers().filter((player) => inBox(S.location(player), box, z)).map((player) => ({ name: S.name(player), at: S.location(player) }));
    },
    /** Every player (bots too) standing in a box on plane z. */
    playersIn(box, z) {
      return S.allPlayers().filter((player) => inBox(S.location(player), box, z)).map((player) => ({ name: S.name(player), at: S.location(player), bot: S.isBot(player) }));
    },
    bots,
    inBox,
    /** Logs one bot in at `at` on this script with `params`; its name from `prefix`. Null when none could. */
    deploy({ at, params = {}, prefix = "Bot" }) {
      try {
        const [name] = deploy({ script: script.id, params, count: 1, at, prefix: `${prefix}${++own.serial}`, source, activity: script.fillActivity ?? script.id });
        return name ?? null;
      } catch (error) {
        S.log("bot_scripts_fill_failed", { script: script.id, error: error.message });
        return null;
      }
    },
    remove(name) {
      try {
        remove(name);
        return true;
      } catch {
        return false;
      }
    },
    config(key, fallback) {
      const value = S.config(key);
      return value === undefined || value === null ? fallback : value;
    },
  };
}

/** Once a game tick, from the host's tick: every script's fill rule that is due. */
function tickFills() {
  fills.tick += 1;
  const { scripts } = hostModule();
  for (const script of scripts().values()) {
    const fill = script.fill;
    if (!fill || fills.tick % (fill.every ?? 1) !== 0) continue;
    try {
      fill.run(filler(script));
    } catch (error) {
      world().log("bot_scripts_fill_rule_failed", { script: script.id, error: error.message });
    }
  }
}

/** Whether a bot was logged in by a fill rule (it leaves once its script finishes). */
function isFillSource(source) {
  return typeof source === "string" && source.startsWith(FILL_SOURCE);
}

module.exports = { tickFills, isFillSource, inBox, FILL_SOURCE, _test: { fills, filler } };
