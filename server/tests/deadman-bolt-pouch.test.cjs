// Run after `yarn build`: node --test tests/deadman-bolt-pouch.test.cjs
// The bolt pouch is closed to a Deadman character (Wiki: Deadman Mode#Other disabled content and restrictions).
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const Closed = require("../plugins/modes/deadman/Closed.DeadmanMode");
const BoltPouch = require("../plugins/items/BoltPouch.plugin");

test("Open is refused to a Deadman character only", () => {
  const handlers = new Map();
  const hooks = { getPluginConfig: () => true, onCustomEvent: (name, handler) => handlers.set(name, handler),
    core: { ObjectIdentifiers: {}, CacheDefinitions: { getLocId: () => 0 } } };
  const api = new Proxy(hooks, { get: (target, key) => target[key] ?? (() => {}) });
  Closed(api);
  const ask = (profile) => {
    const request = { player: { getProfile: () => profile }, disabled: false };
    handlers.get("bolt-pouch:disabled")(request);
    return request.disabled;
  };
  assert.equal(ask("deadman"), true);
  assert.equal(ask("main"), false);

  BoltPouch.register(new Proxy({ core: {}, emitCustomEvent: (name, event) => handlers.get(name)?.(event) },
    { get: (target, key) => target[key] ?? (() => {}) }));
  const sent = [];
  assert.equal(BoltPouch._test.open({ player: { getProfile: () => "deadman", sendMessage: (m) => sent.push(m) } }), true);
  assert.deepEqual(sent, ["That isn't available on this world."]);
});
