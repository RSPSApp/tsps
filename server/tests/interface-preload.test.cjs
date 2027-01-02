const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { inflateSync } = require("node:zlib");
const { test } = require("node:test");
const { CustomInterfaceRegistry: registry } = require("../dist/game/interfaces/CustomInterfaceRegistry");
const { ContentApi } = require("../dist/net/http/ContentApi");

test("the login screen and game socket advertise the same current public interfaces", t => {
  t.after(() => registry.clear());
  let login, title;
  require("../plugins/world/CustomSprites.plugin").register({
    core: { CustomInterfaceRegistry: registry, WorldDefinition: { getWorldClientProfile() {} } },
    registerContentEndpoint(name, handler) { if (name === "login-screen") title = () => handler(null, []); },
    onCustomEvent() {}, log() {},
  });
  require("../plugins/world/ClientContent.plugin").register({
    core: { CustomInterfaceRegistry: registry },
    onServerStartup() {},
    onPlayerLogin(handler) { login = handler; },
    onCustomEvent() {},
  });
  assert.equal(title().interfacePack, undefined);
  const group = { groupId: 30002, widgets: [{ text: "First" }] };
  registry.register(group);
  const hash = title().interfacePack;
  const get = () => ContentApi.resolve("GET", "/api/interfaces/preload/" + hash);
  const data = Buffer.from(JSON.parse(get().body), "base64");
  assert.equal(createHash("sha256").update(data).digest("hex"), hash);
  assert.deepEqual(JSON.parse(inflateSync(data)), [group]);
  let sent;
  login({ player: { getPacketSender: () => ({ sendContentData(_, rows) { sent = rows; } }) } });
  assert.deepEqual(sent, [{ key: "interfacePack", rows: [hash] }]);
  registry.register({ ...group, widgets: [] });
  assert.notEqual(title().interfacePack, hash);
  assert.equal(get().status, 404);
  assert.equal(ContentApi.resolve("GET", "/api/interfaces/30002").status, 200);
  registry.clear();
  assert.equal(title().interfacePack, undefined);
});
