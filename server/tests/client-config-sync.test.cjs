// Run after `yarn --cwd server build`:
//   cd server && node --test tests/client-config-sync.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const {
  CLIENT_CONFIG_ATTRIBUTE,
  CLIENT_CONFIG_MAX_DELTA_OPS,
  CLIENT_CONFIG_MAX_ENTRIES,
  CLIENT_CONFIG_MAX_JSON_BYTES,
  CLIENT_CONFIG_MAX_KEY_LENGTH,
  CLIENT_CONFIG_MAX_VALUE_LENGTH,
  applyClientConfigDelta,
  computeEntriesJsonBytes,
  entryJsonBytes,
  isValidClientConfigKey,
  isValidClientConfigValue,
  readPlayerClientConfig,
  sanitizeClientConfigEntries,
} = require("../dist/game/entity/impl/player/ClientConfigStore");
const {
  decodeClientPackets,
  decodeClientConfigSyncPayload,
  encodeClientConfigSync,
} = require("../dist/net/protocol/ClientProtocol");

const CLIENT_CONFIG_SYNC_CLIENT_OPCODE = 182;
const CLIENT_CONFIG_SYNC_SERVER_OPCODE = 222;

let persistence;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const Json = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  Json.register({
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    setPlayerPersistence() {},
    log() {},
  });
  persistence = new Json.JsonPlayerPersistence();
});

function makePlayer(name) {
  const channel = {
    kind: "test",
    remoteAddress: "127.0.0.1",
    isOpen: () => true,
    send: () => true,
    close() {},
    onData() {},
    onError() {},
    onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(name);
  return p;
}

function encodeClientSyncFrame(payload) {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  return Buffer.concat([
    Buffer.from([CLIENT_CONFIG_SYNC_CLIENT_OPCODE, (body.length >> 8) & 0xff, body.length & 0xff]),
    body,
  ]);
}

test("ClientConfigStore validates keys, values, prototype pollution, entry count and byte budget", () => {
  assert.equal(isValidClientConfigKey("rl.config.xpglobes.Orb size"), true);
  assert.equal(isValidClientConfigKey("rl.config.runelite.xpglobesplugin"), true);
  assert.equal(isValidClientConfigKey("rl.config.pluginHub.hdplugin"), true);

  // Prefix, <group>.<key> structure, & migration exclusions
  assert.equal(isValidClientConfigKey("osrs.sidebar.state"), false);
  assert.equal(isValidClientConfigKey("rl.config."), false);
  assert.equal(isValidClientConfigKey("rl.config.nodot"), false);
  assert.equal(isValidClientConfigKey("rl.config..key"), false);
  assert.equal(isValidClientConfigKey("rl.config.group."), false);
  assert.equal(isValidClientConfigKey("rl.config.migrated.xpglobes"), false);

  // Forbidden prototype keys, null bytes, length bounds
  assert.equal(isValidClientConfigKey("__proto__"), false);
  assert.equal(isValidClientConfigKey("rl.config.__proto__.polluted"), false);
  assert.equal(isValidClientConfigKey("rl.config.group.constructor"), false);
  assert.equal(isValidClientConfigKey("rl.config.prototype.key"), false);
  assert.equal(isValidClientConfigKey("rl.config.group.bad\0key"), false);
  assert.equal(isValidClientConfigKey("rl.config.g." + "a".repeat(CLIENT_CONFIG_MAX_KEY_LENGTH)), false);
  assert.equal(
    isValidClientConfigKey("rl.config.g." + "a".repeat(CLIENT_CONFIG_MAX_KEY_LENGTH - "rl.config.g.".length)),
    true,
  );

  // Value bounds
  assert.equal(isValidClientConfigValue("ok"), true);
  assert.equal(isValidClientConfigValue("x".repeat(CLIENT_CONFIG_MAX_VALUE_LENGTH)), true);
  assert.equal(isValidClientConfigValue("x".repeat(CLIENT_CONFIG_MAX_VALUE_LENGTH + 1)), false);
  assert.equal(isValidClientConfigValue(42), false);
  assert.equal(isValidClientConfigValue(null), false);

  // Prototype pollution safety & null-prototype map
  const malicious = JSON.parse(
    '{"rl.config.runelite.fps":"true","rl.config.__proto__.x":"1","__proto__":{"polluted":"yes"},"rl.config.migrated.foo":"true","other.key":"nope"}',
  );
  const { next, changed } = applyClientConfigDelta(undefined, { set: malicious });
  assert.equal(changed, true);
  assert.equal(Object.getPrototypeOf(next), null);
  assert.equal(({}).polluted, undefined);
  assert.deepEqual({ ...next }, { "rl.config.runelite.fps": "true" });

  // No-op delta reports changed: false
  const noop = applyClientConfigDelta(next, { set: { "rl.config.runelite.fps": "true" } });
  assert.equal(noop.changed, false);

  // Remove deletes existing key and reports changed: true; removing again is a no-op
  const removed = applyClientConfigDelta(next, { remove: ["rl.config.runelite.fps"] });
  assert.equal(removed.changed, true);
  assert.deepEqual({ ...removed.next }, {});
  assert.equal(applyClientConfigDelta(removed.next, { remove: ["rl.config.runelite.fps"] }).changed, false);

  // Entry cap (512)
  const many = {};
  for (let i = 0; i < CLIENT_CONFIG_MAX_ENTRIES + 25; i++) {
    many[`rl.config.g.k${i}`] = "1";
  }
  const capped = applyClientConfigDelta({}, { set: many });
  assert.equal(Object.keys(capped.next).length, CLIENT_CONFIG_MAX_ENTRIES);

  // UTF-8 byte budget (56,000 bytes)
  const big = {};
  const chunk = "v".repeat(3000);
  for (let i = 0; i < 40; i++) {
    big[`rl.config.big.k${i}`] = chunk;
  }
  const budgeted = applyClientConfigDelta({}, { set: big });
  const encodedBytes = Buffer.byteLength(JSON.stringify({ entries: budgeted.next }), "utf8");
  assert.ok(encodedBytes <= CLIENT_CONFIG_MAX_JSON_BYTES, `expected <= ${CLIENT_CONFIG_MAX_JSON_BYTES}, got ${encodedBytes}`);
  assert.ok(Object.keys(budgeted.next).length > 0 && Object.keys(budgeted.next).length < 40);
});

test("CLIENT_CONFIG_SYNC binary packet round-trips both directions", () => {
  const delta = {
    set: {
      "rl.config.runelite.xpglobesplugin": "true",
      "rl.config.notes.notes": "héllo ⚔️",
    },
    remove: ["rl.config.xpglobes.Orb size"],
  };
  const clientFrame = encodeClientSyncFrame(delta);
  const decoded = decodeClientPackets(clientFrame);
  assert.equal(decoded.length, 1);
  assert.equal(decoded[0].type, "client_config_sync");
  assert.deepEqual({ ...decoded[0].set }, delta.set);
  assert.deepEqual(decoded[0].remove, delta.remove);

  // Reject invalid JSON structures
  assert.throws(() => decodeClientConfigSyncPayload(Buffer.from("[]", "utf8")));
  assert.throws(() => decodeClientConfigSyncPayload(Buffer.from('{"set":"bad"}', "utf8")));
  assert.throws(() => decodeClientConfigSyncPayload(Buffer.from('{"remove":"bad"}', "utf8")));

  // Server -> Client packet encoding (var-short header + normalized account + sanitized UTF-8 JSON)
  const serverFrame = encodeClientConfigSync({
    "rl.config.xpglobes.Orb size": "55",
    "rl.config.migrated.xpglobes": "true",
    "invalid.key": "dropped",
  }, "  Alice  ");
  assert.equal(serverFrame[0], CLIENT_CONFIG_SYNC_SERVER_OPCODE);
  const length = serverFrame.readUInt16BE(1);
  assert.equal(length, serverFrame.length - 3);
  const parsed = JSON.parse(serverFrame.subarray(3).toString("utf8"));
  assert.deepEqual(parsed, {
    account: "alice",
    entries: { "rl.config.xpglobes.Orb size": "55" },
  });

  // Empty account still encodes cleanly as { entries: {} } (with optional account)
  const emptyFrame = encodeClientConfigSync({});
  assert.equal(emptyFrame[0], CLIENT_CONFIG_SYNC_SERVER_OPCODE);
  assert.deepEqual(JSON.parse(emptyFrame.subarray(3).toString("utf8")), { entries: {} });

  const emptyWithAccount = encodeClientConfigSync({}, "Bob");
  assert.deepEqual(JSON.parse(emptyWithAccount.subarray(3).toString("utf8")), {
    account: "bob",
    entries: {},
  });
});

test("ClientConfigStore incremental UTF-8 byte accounting matches JSON.stringify byte-for-byte", () => {
  const entries = Object.create(null);
  let count = 0;
  let bytes = 0;

  const checkParity = (label) => {
    const incremental = computeEntriesJsonBytes(bytes, count);
    const actual = Buffer.byteLength(JSON.stringify({ entries }), "utf8");
    assert.equal(incremental, actual, `byte mismatch at ${label}`);
  };

  checkParity("empty");

  const samples = [
    ["rl.config.ascii.simple", "value123"],
    ["rl.config.escapes.quote\"and\\slash", "line1\nline2\t\"quoted\"\\path\r\b\f"],
    ["rl.config.utf8.héllo", "⚔️ 日本語 café 🚀 Ω"],
    ["rl.config.ctrl.chars", "\u0001\u001f\u2028\u2029"],
  ];

  for (const [k, v] of samples) {
    entries[k] = v;
    count++;
    bytes += entryJsonBytes(k, v);
    checkParity(`insert ${k}`);
  }

  // Replace an existing entry with multi-byte + escaped string
  const replaceKey = "rl.config.ascii.simple";
  const newValue = 'replaced "🔥" \\ \n value';
  bytes = bytes - entryJsonBytes(replaceKey, entries[replaceKey]) + entryJsonBytes(replaceKey, newValue);
  entries[replaceKey] = newValue;
  checkParity("replace");

  // Remove entries one by one down to empty
  for (const [k] of samples) {
    bytes -= entryJsonBytes(k, entries[k]);
    delete entries[k];
    count--;
    checkParity(`remove ${k}`);
  }
});

test("ClientConfigStore enforces CLIENT_CONFIG_MAX_DELTA_OPS and avoids O(N^2) CPU DoS", () => {
  // Build a 512-entry ~55 KB store
  const fullStore = Object.create(null);
  const val = "x".repeat(75);
  for (let i = 0; i < CLIENT_CONFIG_MAX_ENTRIES; i++) {
    fullStore[`rl.config.perf.k${String(i).padStart(4, "0")}`] = val;
  }
  const baseStore = sanitizeClientConfigEntries(fullStore);
  assert.equal(Object.keys(baseStore).length, CLIENT_CONFIG_MAX_ENTRIES);
  const baseBytes = Buffer.byteLength(JSON.stringify({ entries: baseStore }), "utf8");
  assert.ok(baseBytes > 50_000 && baseBytes <= CLIENT_CONFIG_MAX_JSON_BYTES, `expected ~55KB store, got ${baseBytes}`);

  // Build a hostile 2,500-key delta (2,500 updates/inserts)
  const hostileSet = Object.create(null);
  for (let i = 0; i < 2500; i++) {
    const key = i < CLIENT_CONFIG_MAX_ENTRIES
      ? `rl.config.perf.k${String(i).padStart(4, "0")}`
      : `rl.config.extra.k${i}`;
    hostileSet[key] = "y".repeat(75);
  }

  // Warmup once, then measure worst-case applyClientConfigDelta
  applyClientConfigDelta(baseStore, { set: { "rl.config.perf.k0000": "z".repeat(75) } });
  const t0 = performance.now();
  const res = applyClientConfigDelta(baseStore, { set: hostileSet });
  const elapsedMs = performance.now() - t0;

  assert.equal(res.changed, true);
  assert.ok(elapsedMs < 25, `expected 512-entry + 2500-key delta < 25ms, took ${elapsedMs.toFixed(2)}ms`);

  // Verify CLIENT_CONFIG_MAX_DELTA_OPS cap across remove + set combined
  const combinedRemove = [];
  for (let i = 0; i < 300; i++) combinedRemove.push(`rl.config.perf.k${String(i).padStart(4, "0")}`);
  const combinedSet = Object.create(null);
  for (let i = 0; i < 300; i++) combinedSet[`rl.config.new.k${i}`] = "1";
  const capped = applyClientConfigDelta(baseStore, { remove: combinedRemove, set: combinedSet });
  let added = 0;
  for (let i = 0; i < 300; i++) {
    if (Object.prototype.hasOwnProperty.call(capped.next, `rl.config.new.k${i}`)) added++;
  }
  assert.equal(added, CLIENT_CONFIG_MAX_DELTA_OPS - 300, "ops cap applies across remove + set combined");
});

test("client:config persists across PlayerSave JSON round-trip and defaults cleanly", () => {
  const beforePlayer = makePlayer("cfgplayer");
  const { next } = applyClientConfigDelta(beforePlayer.getAttribute(CLIENT_CONFIG_ATTRIBUTE), {
    set: {
      "rl.config.runelite.xpglobesplugin": "true",
      "rl.config.xpglobes.Orb size": "55",
      "rl.config.runelite.pinnedPlugins": "XP Globes",
    },
  });
  beforePlayer.setAttribute(CLIENT_CONFIG_ATTRIBUTE, next);

  const save = PlayerSave.fromPlayer(beforePlayer);
  const json = JSON.stringify(save, persistence.replacer.bind(persistence));

  const afterPlayer = makePlayer("cfgplayer");
  persistence.hydratePlayerSave(JSON.parse(json, persistence.reviver.bind(persistence))).applyToPlayer(afterPlayer);
  assert.deepEqual({ ...readPlayerClientConfig(afterPlayer) }, {
    "rl.config.runelite.xpglobesplugin": "true",
    "rl.config.xpglobes.Orb size": "55",
    "rl.config.runelite.pinnedPlugins": "XP Globes",
  });

  // Empty config omits redundant default on save and loads back as {}
  const freshPlayer = makePlayer("freshcfg");
  PlayerSave.applyAttributeDefaults(freshPlayer);
  assert.deepEqual({ ...readPlayerClientConfig(freshPlayer) }, {});
  const freshSave = PlayerSave.fromPlayer(freshPlayer);
  assert.equal(Object.prototype.hasOwnProperty.call(freshSave.attributes, CLIENT_CONFIG_ATTRIBUTE), false);
  const reloadedFresh = makePlayer("freshcfg");
  const freshJson = JSON.stringify(freshSave, persistence.replacer.bind(persistence));
  persistence.hydratePlayerSave(JSON.parse(freshJson, persistence.reviver.bind(persistence))).applyToPlayer(reloadedFresh);
  assert.deepEqual({ ...readPlayerClientConfig(reloadedFresh) }, {});
  assert.deepEqual({ ...sanitizeClientConfigEntries(reloadedFresh.getAttribute(CLIENT_CONFIG_ATTRIBUTE)) }, {});
});

test("client_config_sync while watching/controlling a bot applies to owner, saves owner, and replays on release", async () => {
  const sentFrames = [];
  const channel = {
    kind: "test",
    remoteAddress: "127.0.0.1",
    isOpen: () => true,
    send: (frame) => {
      sentFrames.push(Buffer.from(frame));
      return true;
    },
    close() {},
    onData() {},
    onError() {},
    onClose() {},
  };

  const owner = makePlayer("watchowner");
  owner.setRegistered(true);
  const bot = makePlayer("watchedbot");
  bot.setRegistered(true);
  bot.isPlayerBot = () => true;

  // Initial config on owner before entering Watch mode
  owner.setAttribute(
    CLIENT_CONFIG_ATTRIBUTE,
    applyClientConfigDelta(undefined, { set: { "rl.config.xpglobes.Orb size": "50" } }).next,
  );

  const connection = new ClientConnection(channel);
  connection.player = bot;
  let releasedCalled = false;
  connection.control = {
    owner,
    target: bot,
    targetSession: bot.getSession(),
    targetConnection: undefined,
    released: () => {
      releasedCalled = true;
    },
    readOnly: true,
  };

  const saveRequests = [];
  const originalPersistence = GameConstants.PLAYER_PERSISTENCE;
  const originalDebounce = ClientConnection.CLIENT_CONFIG_SAVE_DEBOUNCE_MS;
  GameConstants.PLAYER_PERSISTENCE = {
    ...originalPersistence,
    requestSave: (player, reason) => {
      saveRequests.push({ username: player.getUsername(), reason, config: { ...readPlayerClientConfig(player) } });
    },
  };
  ClientConnection.CLIENT_CONFIG_SAVE_DEBOUNCE_MS = 10;

  try {
    // 1. In Watch (readOnly: true) mode, client_config_sync updates owner (not bot) and schedules owner save
    await connection.dispatch([
      {
        type: "client_config_sync",
        set: {
          "rl.config.xpglobes.Orb size": "68",
          "rl.config.notes.watchNote": "saved during watch",
        },
        remove: [],
      },
    ]);

    assert.deepEqual(
      { ...readPlayerClientConfig(owner) },
      {
        "rl.config.xpglobes.Orb size": "68",
        "rl.config.notes.watchNote": "saved during watch",
      },
      "owner receives client_config_sync delta while watching bot",
    );
    assert.deepEqual({ ...readPlayerClientConfig(bot) }, {}, "watched bot config remains untouched");

    // Debounced save fires for owner even while connection.player is still the bot
    await new Promise((resolve) => setTimeout(resolve, 35));
    assert.equal(saveRequests.length, 1, "debounced save fired while watching bot");
    assert.equal(saveRequests[0].username, "watchowner");
    assert.equal(saveRequests[0].reason, "client-config");
    assert.equal(saveRequests[0].config["rl.config.xpglobes.Orb size"], "68");

    // 2. Another edit right before releasePlayerControl: timer survives release and saves owner,
    //    AND releasePlayerControl's bootstrap sends updated CLIENT_CONFIG_SYNC snapshot to owner.
    connection.control.readOnly = false;
    await connection.dispatch([
      {
        type: "client_config_sync",
        set: { "rl.config.xpglobes.Orb size": "74" },
        remove: ["rl.config.notes.watchNote"],
      },
    ]);
    assert.deepEqual(
      { ...readPlayerClientConfig(owner) },
      { "rl.config.xpglobes.Orb size": "74" },
      "owner receives client_config_sync delta in non-readonly control mode too",
    );

    sentFrames.length = 0;
    const released = connection.releasePlayerControl();
    assert.equal(released, true);
    assert.equal(releasedCalled, true);
    assert.equal(connection.getPlayer(), owner);

    // Inspect the individual CLIENT_CONFIG_SYNC frame queued by releasePlayerControl -> sendPlayerBootstrap
    const pendingPackets = owner.getSession().pendingPackets ?? [];
    const configFrame = pendingPackets.find((buf) => buf.length >= 3 && buf[0] === CLIENT_CONFIG_SYNC_SERVER_OPCODE);
    assert.ok(configFrame, "releasePlayerControl sends CLIENT_CONFIG_SYNC snapshot to owner");
    const bodyLen = configFrame.readUInt16BE(1);
    const snapshot = JSON.parse(configFrame.subarray(3, 3 + bodyLen).toString("utf8"));
    assert.deepEqual(snapshot, {
      account: "watchowner",
      entries: { "rl.config.xpglobes.Orb size": "74" },
    });

    // Pending save scheduled before release still fires for owner after release
    await new Promise((resolve) => setTimeout(resolve, 35));
    assert.equal(saveRequests.length, 2, "pending save scheduled during control fires after release");
    assert.equal(saveRequests[1].username, "watchowner");
    assert.deepEqual(saveRequests[1].config, { "rl.config.xpglobes.Orb size": "74" });

    // 3. Disconnecting (cleanup) while watching a bot still saves owner's updated config
    connection.player = bot;
    connection.control = {
      owner,
      target: bot,
      targetSession: bot.getSession(),
      targetConnection: undefined,
      released: () => {},
      readOnly: true,
    };
    await connection.dispatch([
      {
        type: "client_config_sync",
        set: { "rl.config.xpglobes.Orb size": "82" },
        remove: [],
      },
    ]);
    connection.cleanup("socket_close");
    assert.equal(saveRequests.length, 3, "cleanup while watching still saves owner");
    assert.equal(saveRequests[2].username, "watchowner");
    assert.equal(saveRequests[2].reason, "disconnect");
    assert.deepEqual(saveRequests[2].config, { "rl.config.xpglobes.Orb size": "82" });
  } finally {
    connection.clearClientConfigSaveTimer?.();
    ClientConnection.CLIENT_CONFIG_SAVE_DEBOUNCE_MS = originalDebounce;
    GameConstants.PLAYER_PERSISTENCE = originalPersistence;
  }
});
