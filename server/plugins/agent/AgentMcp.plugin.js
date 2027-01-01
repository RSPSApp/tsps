const http = require("http");
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StreamableHTTPServerTransport } = require("@modelcontextprotocol/sdk/server/streamableHttp.js");
const { createContext } = require("./mcp/Context.AgentMcp");

// Lets an MCP client (Claude Code, etc.) drive an online player for testing. Actions are
// injected as the same decoded client messages a real client produces, so they run through
// the normal ClientConnection dispatch; the player's own web client keeps rendering it all.
// The login tool brings a player online with no client at all, for testing without a browser.
//   AGENT_MCP=1 yarn dev   (optional AGENT_MCP_PORT, default 49700)
//   claude mcp add --transport http tsps http://127.0.0.1:49700/mcp
// Tools live in ./mcp/, one file per area.

const DEFAULT_PORT = 49700;
let httpServer = null;
let pluginApi = null;
const savedRights = new WeakMap();

function mcpEnabled() {
  return process.env.AGENT_MCP === "1";
}

/**
 * With MCP on, the whole server is a development target: every login is made a developer
 * for its session, so tools work without pinning usernames or hosts. The saved rank is
 * restored on logout (which runs before persistence), so a later login on a normal server
 * keeps its real rank.
 */
function grantDeveloperRights({ player }) {
  // Bots aren't driven through MCP; a shutdown save would keep the rank in their saves.
  if (!mcpEnabled() || player?.isPlayerBot?.() === true) return;
  if (!savedRights.has(player)) savedRights.set(player, { rights: player.getRights(), rankId: player.getRankId?.() });
  player.setRights(pluginApi.core.PlayerRights.DEVELOPER);
  // StaffCrowns may have read the rights before this hook ran.
  pluginApi.emitCustomEvent("account:refresh-chat-icons", { player });
}

function restoreRights({ player }) {
  if (!savedRights.has(player)) return;
  const saved = savedRights.get(player);
  if (saved.rankId !== undefined) player.setRankId(saved.rankId);
  else player.setRights(saved.rights);
  savedRights.delete(player);
}

// Headless playthroughs need normal damage and death; command temporarily elevates itself.
function normalPlayer(event) {
  event.player.setRights(pluginApi.core.PlayerRights.NONE);
  pluginApi.emitCustomEvent("account:refresh-chat-icons", { player: event.player });
}

// Sent to every MCP client: what to tell the person about watching and steering a player.
const INSTRUCTIONS = [
  "Drives players in a running tsps server with no client: everything works headless, so never start a game client for the person.",
  "The person can watch a player live, and steer it, from their own game client (they run it themselves: `yarn start`, then the worktree's client URL). Tell them so whenever you drive a player:",
  "- A player you create with `login`: give them its username and password. One login per account: to let them log in, `logout` it first, then keep driving the same name (no `login` again); the tools act on their connection.",
  "- An existing player (theirs, already online): give just the username, and never call `login`/`logout` for it.",
  "- Their own clicks interrupt yours; the camera is theirs. Without logging out they can only watch read-only, from the host panel's Bots section (Watch).",
  "Bots: a script is one player's brain (it runs the same on new bots and on existing players); a plan says which scripts run on how many players. `bot_plan` does everything with plans: get, save, update, delete, preview, deploy (on new bots, or a solo plan on one player), stop, stop_all and triggers. A run takes the plan's own trigger unless told otherwise: with one, bots come when it fires (optionally asking the waiting player first). Every script has a solo plan `<script>_solo` (one bot), the only kind that runs on a player; plans, not scripts, have categories. When bots come is the plan's trigger, never the script's, and never a content plugin's.",
].join("\n");

function buildMcpServer(core) {
  const server = new McpServer({ name: "tsps-agent", version: "1.0.0" }, { instructions: INSTRUCTIONS });
  const ctx = createContext(core, server);
  require("./mcp/Session.AgentMcp")(ctx);
  require("./mcp/World.AgentMcp")(ctx);
  require("./mcp/Travel.AgentMcp")(ctx, { areas: pluginApi.getAreaManager() });
  require("./mcp/Dialogue.AgentMcp")(ctx);
  require("./mcp/Edit.AgentMcp")(ctx);
  const build = require("./mcp/EditBuild.AgentMcp")(ctx);
  require("./mcp/EditNpcs.AgentMcp")(ctx);
  require("./mcp/EditWarps.AgentMcp")(ctx, () => pluginApi.emitCustomEvent("map-warps:changed", {}));
  require("./mcp/EditGroundItems.AgentMcp")(ctx);
  const terrain = require("./mcp/EditTerrain.AgentMcp")(ctx);
  require("./mcp/EditLandscape.AgentMcp")(ctx);
  require("./mcp/MapCreator.AgentMcp")(ctx);
  const templates = require("./mcp/EditTemplates.AgentMcp")(ctx, { build, terrain });
  const styles = require("./mcp/EditStyles.AgentMcp")(ctx, { build, terrain, objectsIn: templates.objectsIn });
  require("./mcp/EditGenerators.AgentMcp")(ctx, { build, terrain, styles });
  require("./mcp/EditSizes.AgentMcp")(ctx);
  require("./mcp/Bank.AgentMcp")(ctx);
  require("./mcp/Shop.AgentMcp")(ctx);
  require("./mcp/Social.AgentMcp")(ctx);
  require("./mcp/Testing.AgentMcp")(ctx);
  require("./mcp/QuestHelper.AgentMcp")(ctx);
  require("./mcp/Cache.AgentMcp")(ctx);
  require("./mcp/Load.AgentMcp")(ctx);
  require("./mcp/Perf.AgentMcp")(ctx);
  require("./mcp/Vision.AgentMcp")(ctx);
  require("./mcp/Replays.AgentMcp")(ctx);
  require("./mcp/Sdk.AgentMcp")(ctx, { emit: (name, payload) => pluginApi.emitCustomEvent(name, payload) });
  return server;
}

async function handleRequest(core, port, request, response) {
  if (request.url?.startsWith("/services/replays")) {
    const origin = new URL(require("./mcp/Vision.AgentMcp").clientUrl()).origin;
    if (request.headers.host !== `127.0.0.1:${port}` || request.headers.origin !== origin ||
        ["forwarded", "x-real-ip", "x-forwarded-for"].some(key => request.headers[key] !== undefined)) {
      response.writeHead(403).end();
      return;
    }
    response.setHeader("Access-Control-Allow-Origin", origin);
    return require("../tools/replays/Http.Replays").serve(request, response, true);
  }
  if (!request.url?.startsWith("/mcp")) {
    response.statusCode = 404;
    response.end();
    return;
  }
  // Stateless: a fresh server per request, players are named on every tool call.
  const server = buildMcpServer(core);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableDnsRebindingProtection: true,
    allowedHosts: [`127.0.0.1:${port}`, `localhost:${port}`],
  });
  response.on("close", () => {
    transport.close();
    server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(request, response);
  } catch (error) {
    console.warn("[agent-mcp] request failed", error);
    if (!response.headersSent) {
      response.statusCode = 500;
      response.end();
    }
  }
}

function startMcpServer(api) {
  if (process.env.AGENT_MCP !== "1") return;
  const port = Number(process.env.AGENT_MCP_PORT) || DEFAULT_PORT;
  httpServer = http.createServer((request, response) => handleRequest(api.core, port, request, response));
  httpServer.on("error", (error) => console.error("[agent-mcp] server error", error.message));
  // Localhost only: anyone who can reach this can drive any online player.
  httpServer.listen(port, "127.0.0.1", () =>
    console.info(`[agent-mcp] listening on http://127.0.0.1:${port}/mcp`));
}

function stopMcpServer() {
  httpServer?.close();
  httpServer = null;
}

module.exports = {
  name: "AgentMcp",
  description: "Runs an MCP server that lets a tool such as Claude Code drive an online player for testing. Active only when AGENT_MCP=1 is set.",
  buildMcpServer,
  register(api) {
    pluginApi = api;
    startMcpServer(api);
    api.onServerShutdown(stopMcpServer);
    api.onPlayerLogin(grantDeveloperRights);
    api.onPlayerLogout(restoreRights);
    api.onCustomEvent("agent-mcp:normal-player", normalPlayer);
  },
  _test: { grantDeveloperRights, restoreRights, mcpEnabled },
};
