// Run: node --test tests/agents-mcp-cli.test.cjs
//
// scripts/agents/mcp (its logic is scripts/agents/mcp.cjs) against a stub HTTP server: no game server, no network beyond
// localhost. Every failure is a clear message and a nonzero exit; a JSON body and an event stream both succeed; --list and the
// one-JSON-object form stay as the guides show them.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const { execFile, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const SCRIPT = path.join(__dirname, "..", "..", "scripts", "agents", "mcp.cjs");
const SHIM = path.join(__dirname, "..", "..", "scripts", "agents", "mcp");

let server;
let port;
let handler;
let seen;
let dir;

before(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      seen.push({ url: req.url, method: req.method, accept: req.headers.accept, body: JSON.parse(body) });
      handler(req, res, JSON.parse(body));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = server.address().port;
  // A directory outside any repository with its own .env, as a worktree has.
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-cli-"));
  fs.writeFileSync(path.join(dir, ".env"), `CLIENT_PORT=3999\nAGENT_MCP_PORT=${port}\n`);
});

after(() => {
  server.closeAllConnections?.();
  server.close();
});

function cli(args, { env = {}, cwd = dir } = {}) {
  seen = [];
  const childEnv = { ...process.env, ...env };
  if (!("AGENT_MCP_PORT" in env)) delete childEnv.AGENT_MCP_PORT;
  return new Promise((resolve) => {
    execFile(process.execPath, [SCRIPT, ...args], { cwd, env: childEnv, timeout: 20_000 }, (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stdout: stdout.trim(), stderr: stderr.trim() });
    });
  });
}

const json = (status, value) => (req, res) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(value));
};
const ok = (result) => json(200, { jsonrpc: "2.0", id: 1, result });

test("a tool call: one JSON object in, the tools/call request on this worktree's port, the JSON-RPC answer out", async () => {
  handler = ok({ content: [{ type: "text", text: "{\"ok\":true}" }] });
  const out = await cli(["bot_plan", "{\"op\":\"run\",\"players\":[\"t1\"]}"]);
  assert.equal(out.code, 0, out.stderr);
  assert.deepEqual(JSON.parse(out.stdout).result.content[0].text, "{\"ok\":true}");
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, "/mcp");
  assert.match(seen[0].accept, /text\/event-stream/);
  assert.deepEqual(seen[0].body, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "bot_plan", arguments: { op: "run", players: ["t1"] } } });
});

test("an event-stream answer: the data line's message is printed", async () => {
  handler = (req, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "streamed" }] } })}\n\n`);
  };
  const out = await cli(["list_scripts"]);
  assert.equal(out.code, 0, out.stderr);
  assert.equal(JSON.parse(out.stdout).result.content[0].text, "streamed");
  assert.deepEqual(seen[0].body.params, { name: "list_scripts", arguments: {} }, "no arguments is an empty object");
});

test("--list asks tools/list", async () => {
  handler = ok({ tools: [{ name: "login", inputSchema: { type: "object" } }] });
  const out = await cli(["--list"]);
  assert.equal(out.code, 0, out.stderr);
  assert.equal(JSON.parse(out.stdout).result.tools[0].name, "login");
  assert.deepEqual(seen[0].body, { jsonrpc: "2.0", id: 1, method: "tools/list" });
});

test("malformed input is refused before any call, exit 2, with the right form", async () => {
  for (const [args, pattern] of [
    [[], /usage/],
    [["login", "{username:t1}"], /not JSON/],
    [["login", "[1,2]"], /one JSON object/],
    [["bot_plan", "op", "run", "{\"players\":[\"t1\"]}"], /one JSON object.*op too/s],
    [["Bad Tool"], /not a tool name/],
    [["--list", "x"], /takes no arguments/],
  ]) {
    const out = await cli(args);
    assert.equal(out.code, 2, `${args.join(" ")}: ${out.stderr}`);
    assert.match(out.stderr, pattern, args.join(" "));
    assert.equal(seen.length, 0, `${args.join(" ")}: nothing was sent`);
  }
});

test("a shell AGENT_MCP_PORT that is not this worktree's is refused; the same port is fine", async () => {
  handler = ok({ content: [] });
  const wrong = await cli(["list_scripts"], { env: { AGENT_MCP_PORT: "49700" } });
  assert.equal(wrong.code, 2);
  assert.match(wrong.stderr, /AGENT_MCP_PORT=49700 .* not this worktree's port \(\d+ in .*\.env\)/);
  assert.equal(seen.length, 0);
  const same = await cli(["list_scripts"], { env: { AGENT_MCP_PORT: String(port) } });
  assert.equal(same.code, 0, same.stderr);
});

test("no server on the port: a clear message, exit 1", async () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-cli-none-"));
  const probe = http.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const free = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  fs.writeFileSync(path.join(empty, ".env"), `AGENT_MCP_PORT=${free}\n`);
  const out = await cli(["list_scripts"], { cwd: empty });
  assert.equal(out.code, 1);
  assert.match(out.stderr, new RegExp(`no agent MCP on port ${free}.*AGENT_MCP=1`));
});

test("a server that does not answer in time: a timeout, exit 1", async () => {
  handler = () => {}; // never answers
  const out = await cli(["list_scripts"], { env: { MCP_TIMEOUT_MS: "300" } });
  assert.equal(out.code, 1);
  assert.match(out.stderr, /no answer from the agent MCP on port \d+ within 0 s/);
});

test("an HTTP error: the status and body, exit 1", async () => {
  handler = (req, res) => { res.writeHead(500, { "content-type": "text/plain" }); res.end("boom"); };
  const out = await cli(["list_scripts"]);
  assert.equal(out.code, 1);
  assert.match(out.stderr, /HTTP 500 .*boom/);
});

test("a JSON-RPC error: its code and message, exit 1", async () => {
  handler = json(200, { jsonrpc: "2.0", id: 1, error: { code: -32602, message: "Unknown tool: nope" } });
  const out = await cli(["nope"]);
  assert.equal(out.code, 1);
  assert.match(out.stderr, /nope: JSON-RPC error -32602: Unknown tool: nope/);
});

test("a tool that fails (isError): its text on stderr, the answer on stdout, exit 1", async () => {
  handler = ok({ isError: true, content: [{ type: "text", text: "No player named t9 is online" }] });
  const out = await cli(["execution_status", "{\"player\":\"t9\"}"]);
  assert.equal(out.code, 1);
  assert.match(out.stderr, /execution_status failed: No player named t9 is online/);
  assert.equal(JSON.parse(out.stdout).result.isError, true);
});

test("an answer that is not JSON-RPC: exit 1", async () => {
  handler = (req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end("<html>not here</html>"); };
  const out = await cli(["list_scripts"]);
  assert.equal(out.code, 1);
  assert.match(out.stderr, /not a JSON-RPC message/);
});

test("the sh entry forwards its arguments to mcp.cjs", { skip: spawnSync("sh", ["-c", "exit 0"]).status !== 0 && "no sh on this machine" }, async () => {
  handler = ok({ tools: [] });
  seen = [];
  const env = { ...process.env };
  delete env.AGENT_MCP_PORT;
  const out = await new Promise((resolve) => execFile("sh", [SHIM.replace(/\\/g, "/"), "--list"], { cwd: dir, env, timeout: 20_000 }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr })));
  assert.equal(out.code, 0, out.stderr);
  assert.deepEqual(JSON.parse(out.stdout.trim()).result, { tools: [] });
  const bad = await new Promise((resolve) => execFile("sh", [SHIM.replace(/\\/g, "/"), "login", "{bad"], { cwd: dir, env, timeout: 20_000 }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stderr })));
  assert.equal(bad.code, 2);
  assert.match(bad.stderr, /not JSON/);
});
