const assert = require("node:assert/strict");
const { test } = require("node:test");
const config = require("../../client/config/clientEnv.ts");

test("private builds ignore relay routes and public directory choices", () => {
  process.env.REACT_APP_SELF_HOSTED = "true";
  process.env.REACT_APP_DEFAULT_WS_URL = "ws://127.0.0.1:43722";
  process.env.REACT_APP_DEFAULT_SERVER_ADDRESS = "127.0.0.1:43722";
  process.env.REACT_APP_SERVERS_JSON = '[{"address":"public.example"}]';
  global.window = { location: new URL("http://127.0.0.1:3000/play/remote?browser-host-client=1") };
  try {
    assert.equal(config.getClientConfig().restoreLastServer, false);
    assert.equal(config.getDefaultWsUrl(), "ws://127.0.0.1:43722");
    assert.deepEqual(config.getConfiguredServers().map(s => s.address), ["127.0.0.1:43722"]);
    assert.equal(config.getWebRtcRelayConfig(), undefined);
    assert.equal(config.getBrowserHostWorldConfig(), undefined);
    assert.equal(config.isBrowserHostClient(), false);
    process.env.REACT_APP_SELF_HOSTED = "false";
    assert.equal(config.getWebRtcRelayConfig().signalUrl, "wss://worlds.rsps.app");
    assert.equal(config.getClientConfig().restoreLastServer, true);
  } finally {
    delete global.window;
    for (const key of ["REACT_APP_SELF_HOSTED", "REACT_APP_DEFAULT_WS_URL", "REACT_APP_DEFAULT_SERVER_ADDRESS", "REACT_APP_SERVERS_JSON"]) delete process.env[key];
  }
});


test("loopback browsers are private even with an older .env", () => {
  global.window = { location: new URL("http://127.0.0.1:3000/") };
  try {
    assert.equal(config.isSelfHostedClient(), true);
    assert.equal(config.getDefaultWsUrl(), "ws://127.0.0.1:43594");
    assert.equal(config.getDefaultServerName(), "RSPSProject Local");
    assert.equal(config.getWebRtcRelayConfig(), undefined);
    assert.equal(config.getClientConfig().restoreLastServer, false);
    global.window.location = new URL("https://example.com/");
    assert.equal(config.isSelfHostedClient(), false);
  } finally { delete global.window; }
});
