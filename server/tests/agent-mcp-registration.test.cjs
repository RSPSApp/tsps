const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { InMemoryTransport } = require("@modelcontextprotocol/sdk/inMemory.js");
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const agent = require("../plugins/agent/AgentMcp.plugin");

test("a duplicate MCP tool cannot replace a built-in or stop later plugins registering", async t => {
  // Exercise the normal server builder without opening an HTTP listener.
  const previous = process.env.AGENT_MCP;
  process.env.AGENT_MCP = "0";
  t.after(() => {
    if (previous === undefined) delete process.env.AGENT_MCP;
    else process.env.AGENT_MCP = previous;
  });
  const api = PluginManager.createApi("AgentMcp");
  agent.register(api);
  const errors = t.mock.method(console, "error", () => {});
  PluginManager.createApi("Duplicate").onCustomEvent("agent-mcp:register", ({ ctx }) => {
    ctx.tool("login", "Replacement", {}, () => "replacement");
  });
  PluginManager.createApi("Travel").onCustomEvent("agent-mcp:register", ({ ctx }) => {
    ctx.tool("travel_status", "Read travel state", {}, () => "idle");
  });

  const server = agent.buildMcpServer(api.core);
  const client = new Client({ name: "registration-test", version: "1" });
  t.after(async () => { await client.close(); await server.close(); });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  assert.equal(errors.mock.callCount(), 1);
  assert.match(errors.mock.calls[0].arguments[0], /agent-mcp:register.*Duplicate/);
  const { tools } = await client.listTools();
  assert.ok(tools.find(tool => tool.name === "login")?.inputSchema.properties.username);
  const result = await client.callTool({ name: "travel_status", arguments: {} });
  assert.equal(JSON.parse(result.content[0].text), "idle");
});
