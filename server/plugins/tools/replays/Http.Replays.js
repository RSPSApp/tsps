const Recordings = require("./Recordings.Replays");

const route = "/services/replays";

// Only the loopback MCP listener can select the developer view. The game port always needs a key.
function personal(event) {
  if (event.handled || !/^\/services\/replays(?:[/?]|$)/.test(event.request.url)) return;
  event.handled = true;
  void serve(event.request, event.response, false);
}

async function serve(request, response, developer) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Type", "application/json");
  if (request.method === "OPTIONS") {
    response.setHeader("Access-Control-Allow-Headers", "Authorization");
    response.setHeader("Access-Control-Allow-Methods", "GET, POST");
    response.writeHead(204).end();
    return;
  }
  try {
    const url = new URL(request.url, "http://localhost");
    const segments = url.pathname.slice(route.length).split("/").filter(Boolean);
    const params = url.searchParams;
    params.delete("key");
    params.delete("code");
    const token = /^Bearer ([\w-]{32})$/.exec(request.headers.authorization)?.[1];
    if (token) params.set(request.method === "POST" && segments[0] === "session" && segments.length === 1 ? "code" : "key", token);
    const result = request.method === "GET" ? Recordings.endpoint(params, segments, developer)
      : request.method === "POST" ? await Recordings.change(params, segments, developer) : undefined;
    response.writeHead(result === undefined ? 404 : 200).end(JSON.stringify(result ?? { error: "Replay unavailable" }));
  } catch (error) {
    console.error("[replays] request failed", error);
    response.writeHead(500).end(JSON.stringify({ error: "Replay request failed" }));
  }
}

module.exports = { personal, serve };
