const test = require("node:test");
const assert = require("node:assert/strict");
const StaffCrowns = require("../plugins/interface/StaffCrowns.plugin.js");

test("StaffCrowns pushes account:chat-icons on account:refresh-chat-icons (not on login)", () => {
  const events = new Map();
  let onLogin = null;
  const sent = [];

  const PlayerRights = {
    NONE: { getId: () => 0 },
    MODERATOR: { getId: () => 1 },
    ADMINISTRATOR: { getId: () => 2 },
    OWNER: { getId: () => 3 },
    DEVELOPER: { getId: () => 4 },
  };

  const api = {
    core: {
      PlayerRights,
      encodePluginMessage: (channel, data) => ({ channel, data }),
    },
    onPlayerLogin(fn) {
      onLogin = fn;
    },
    onCustomEvent(name, fn) {
      if (!events.has(name)) events.set(name, []);
      events.get(name).push(fn);
    },
    emitCustomEvent(name, payload) {
      for (const fn of events.get(name) || []) fn(payload);
    },
  };

  StaffCrowns.register(api);

  let rights = PlayerRights.NONE;
  let chatIcons = [];
  const player = {
    getRights: () => rights,
    setRights: (next) => {
      rights = next;
    },
    getChatIcons: () => chatIcons,
    setChatIcons: (next) => {
      chatIcons = [...next];
    },
    getSession: () => ({
      sendClientPacket: (pkt) => sent.push(pkt),
    }),
  };

  // Login sets icons without pushing a redundant plugin_message (handshake already carries them).
  onLogin({ player });
  assert.deepEqual(chatIcons, []);
  assert.equal(sent.length, 0);

  // Mid-session promotion pushes account:chat-icons with [1] (JMod crown).
  player.setRights(PlayerRights.DEVELOPER);
  api.emitCustomEvent("account:refresh-chat-icons", { player });
  assert.deepEqual(chatIcons, [1]);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], { channel: "account:chat-icons", data: { chatIcons: [1] } });

  // Dropping rights mid-session pushes account:chat-icons with [] to clear the input crown.
  player.setRights(PlayerRights.NONE);
  api.emitCustomEvent("account:refresh-chat-icons", { player });
  assert.deepEqual(chatIcons, []);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1], { channel: "account:chat-icons", data: { chatIcons: [] } });
});

test("custom account badges share the managed crown dataset and live icon list", (t) => {
  const Assets = require("../plugins/tools/cache-editor/Assets.CacheEditor.cjs");
  const row = (frame, colour) => ({ frame, width: 1, height: 1, rgba: Buffer.from(colour).toString("base64") });
  const rank = row(128, [1, 2, 3, 255]);
  const badge = row(250, [4, 5, 6, 255]);
  t.mock.method(Assets, "customModIcons", () => [rank]);
  let onLogin;
  let refresh;
  let crown = { kind: "sprite", id: 2000000 };
  const sent = [];
  const live = [];
  let icons = [];
  const player = {
    getRankId: () => 1,
    getChatIcons: () => icons,
    setChatIcons: (value) => { icons = value; },
    getPacketSender: () => ({ sendContentData: (...args) => sent.push(args) }),
    getSession: () => ({ sendClientPacket: (message) => live.push(message) }),
  };
  StaffCrowns.register({
    core: {
      PlayerRanks: { all: () => [{ crown }], resolve: () => ({ crown }) },
      encodeContentData: (_source, datasets) => Buffer.from(JSON.stringify(datasets)),
      encodePluginMessage: (channel, data) => ({ channel, data }),
    },
    onPlayerLogin: (fn) => { onLogin = fn; },
    onCustomEvent: (_name, fn) => { refresh = fn; },
    emitCustomEvent(name, request) {
      if (name === "account:custom-chat-icons") {
        request.rows.push(row(128, [9, 9, 9, 255]), { ...badge, frame: 251, rgba: "invalid" }, badge);
      } else if (name === "account:chat-icon") {
        request.icon = 3;
        request.badges.push(128, 250, 250, 251);
      }
    },
  });
  onLogin({ player });
  assert.deepEqual(sent, [["server", [{ key: "customModIcons", rows: [rank, badge] }]]]);
  assert.deepEqual(icons, [128, 250]);
  crown = undefined;
  refresh({ player });
  assert.deepEqual(live, [{ channel: "account:chat-icons", data: { chatIcons: [3, 250] } }]);
});
