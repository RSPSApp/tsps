const assert = require("node:assert/strict");
const { test } = require("node:test");
const { INSTALLS } = require("../scripts/lib/build.cjs");
const { yarn } = require("../scripts/tools.json");

test("Setup installs exactly what npm run setup does, with the same Yarn", () => {
  const { setup } = require("../../package.json").scripts;
  assert.equal(INSTALLS.map(args => `npm exec --yes --package @yarnpkg/cli-dist@${yarn?.version} -- yarn ${args.join(" ")}`).join(" && "), setup);
});

test("launcher builds an independent client using this checkout's game port", t => {
  const { localClientEnv } = require("../scripts/lib/build.cjs");
  const { tempDir, put } = require("./helpers.cjs");
  const root = tempDir(t);
  put(root, { ".env": "WEBSOCKET_PORT=43722\nREACT_APP_DEFAULT_WS_URL=wss://worlds.rsps.app/game\n" });
  const env = localClientEnv(root);
  assert.equal(env.REACT_APP_SELF_HOSTED, "true");
  assert.equal(env.REACT_APP_DEFAULT_WS_URL, "ws://127.0.0.1:43722");
  assert.equal(env.REACT_APP_DEFAULT_SERVER_ADDRESS, "127.0.0.1:43722");
  assert.equal(env.REACT_APP_CACHE_BASE_URL, "/caches/");
});
