#!/usr/bin/env node
"use strict";
// The agent MCP from a shell: `scripts/agents/mcp <tool> '<json>'` or `scripts/agents/mcp --list` (the sh file runs this).
// It calls this worktree's server only: the port is AGENT_MCP_PORT from the worktree's .env, and a different AGENT_MCP_PORT in the
// shell is refused (it would reach another worktree's server). On success it prints the JSON-RPC answer, one line, and exits 0;
// every failure says what went wrong on stderr and exits nonzero (2: the call was not made, 1: the call failed).
// Tests: server/tests/agents-mcp-cli.test.cjs (a stub server, no game server).

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const USAGE = "usage: scripts/agents/mcp <tool> '<json object>' | --list   (one JSON object; bot_plan's op goes inside it: '{\"op\":\"run\",...}')";
const DEFAULT_PORT = 49700;
const DEFAULT_TIMEOUT_MS = 300_000;

class Refused extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/** The worktree root: git's top level for the current directory, or the directory itself outside a repository. */
function rootOf(cwd) {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return cwd;
  }
}

function envPort(root) {
  try {
    const lines = fs.readFileSync(path.join(root, ".env"), "utf8").split(/\r?\n/);
    const found = lines.map((line) => /^AGENT_MCP_PORT=(\d+)\s*$/.exec(line)).filter(Boolean).pop();
    return found ? Number(found[1]) : null;
  } catch {
    return null;
  }
}

/** The port to call, or a refusal: a shell AGENT_MCP_PORT that is not this worktree's own. */
function portFor({ cwd, env }) {
  const root = rootOf(cwd);
  const own = envPort(root);
  const shell = env.AGENT_MCP_PORT;
  if (shell !== undefined && shell !== "") {
    if (!/^\d+$/.test(shell)) throw new Refused(`mcp: AGENT_MCP_PORT=${shell} is not a port`, 2);
    if (own !== null && Number(shell) !== own) {
      throw new Refused(`mcp: AGENT_MCP_PORT=${shell} in this shell is not this worktree's port (${own} in ${path.join(root, ".env")}): unset it, or run from the worktree that owns ${shell}`, 2);
    }
    return Number(shell);
  }
  return own ?? DEFAULT_PORT;
}

/** The JSON-RPC request for the command line, or a refusal saying how to write it. */
function requestFor(argv) {
  const [tool, json, ...rest] = argv;
  if (!tool || tool === "-h" || tool === "--help") throw new Refused(USAGE, 2);
  if (tool === "--list") {
    if (json !== undefined) throw new Refused(`mcp: --list takes no arguments\n${USAGE}`, 2);
    return { tool, body: { jsonrpc: "2.0", id: 1, method: "tools/list" } };
  }
  if (!/^[a-z][a-z0-9_]*$/.test(tool)) throw new Refused(`mcp: '${tool}' is not a tool name\n${USAGE}`, 2);
  if (rest.length) throw new Refused(`mcp: ${tool} takes one JSON object, not ${rest.length + 1} arguments; put every field (op too) inside it\n${USAGE}`, 2);
  let args = {};
  if (json !== undefined) {
    try {
      args = JSON.parse(json);
    } catch (error) {
      throw new Refused(`mcp: the arguments for ${tool} are not JSON (${error.message})\n${USAGE}`, 2);
    }
    if (!args || typeof args !== "object" || Array.isArray(args)) throw new Refused(`mcp: the arguments for ${tool} must be one JSON object\n${USAGE}`, 2);
  }
  return { tool, body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } } };
}

/** The JSON-RPC message in an answer: a JSON body, or the last `data:` message of an event stream. */
function messageOf(text) {
  const data = text.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).filter(Boolean);
  const candidates = data.length ? data.reverse() : [text];
  for (const candidate of candidates) {
    try {
      const message = JSON.parse(candidate);
      if (message && typeof message === "object" && ("result" in message || "error" in message)) return message;
    } catch {
      // not this one
    }
  }
  return null;
}

const firstText = (result) => (result?.content ?? []).filter((part) => part?.type === "text").map((part) => part.text).join("\n");

/** Makes the call. Resolves to { code, stdout, stderr }; never throws. */
async function main(argv, { cwd = process.cwd(), env = process.env, fetchImpl = fetch } = {}) {
  let port;
  let request;
  try {
    request = requestFor(argv);
    port = portFor({ cwd, env });
  } catch (error) {
    if (error instanceof Refused) return { code: error.code, stdout: "", stderr: error.message };
    throw error;
  }
  const timeoutMs = Number(env.MCP_TIMEOUT_MS) > 0 ? Number(env.MCP_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS;
  const url = `http://127.0.0.1:${port}/mcp`;
  let response;
  let text;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify(request.body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    text = await response.text();
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      return { code: 1, stdout: "", stderr: `mcp: no answer from the agent MCP on port ${port} within ${Math.round(timeoutMs / 1000)} s (MCP_TIMEOUT_MS to wait longer)` };
    }
    return { code: 1, stdout: "", stderr: `mcp: no agent MCP on port ${port} (${error?.cause?.code ?? error?.message}); start this worktree's server with AGENT_MCP=1 (yarn start)` };
  }
  if (!response.ok) return { code: 1, stdout: "", stderr: `mcp: HTTP ${response.status} from the agent MCP on port ${port}: ${text.slice(0, 500)}` };
  const message = messageOf(text);
  if (!message) return { code: 1, stdout: "", stderr: `mcp: the answer from port ${port} is not a JSON-RPC message: ${text.slice(0, 500)}` };
  const line = JSON.stringify(message);
  if (message.error) return { code: 1, stdout: line, stderr: `mcp: ${request.tool}: JSON-RPC error ${message.error.code ?? ""}: ${message.error.message ?? "no message"}` };
  if (message.result?.isError) return { code: 1, stdout: line, stderr: `mcp: ${request.tool} failed: ${firstText(message.result).slice(0, 1000) || "no detail"}` };
  return { code: 0, stdout: line, stderr: "" };
}

module.exports = { main, requestFor, portFor, messageOf };

if (require.main === module) {
  main(process.argv.slice(2)).then(({ code, stdout, stderr }) => {
    if (stdout) process.stdout.write(`${stdout}\n`);
    if (stderr) process.stderr.write(`${stderr}\n`);
    process.exitCode = code;
  });
}
