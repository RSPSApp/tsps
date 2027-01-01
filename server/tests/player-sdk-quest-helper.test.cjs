"use strict";

// A bot asks Quest Helper as a player's client does: plugin messages on the quest-helper channel out (write.questHelper), the
// server's replies read from the packets the client is sent (ClientWidgets -> ClientQuestHelper -> read.getQuestHelper).
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const Widgets = require(path.join(__dirname, "../plugins/player-sdk/client/mirror/ClientWidgets.PlayerSdk.js"));
const QuestHelper = require(path.join(__dirname, "../plugins/player-sdk/client/mirror/ClientQuestHelper.PlayerSdk.js"));
const { PlayerActions } = require(path.join(__dirname, "../plugins/player-sdk/runtime/PlayerActions.PlayerSdk.js"));
const Protocol = require(path.join(__dirname, "../dist/net/protocol/ClientProtocol.js"));
const { encodeChunkedPluginMessage } = require(path.join(__dirname, "../plugins/quests/questhelper/Chunks.QuestHelper.js"));
const { QuestHelperRuntime } = require(path.join(__dirname, "../plugins/quests/questhelper/Runtime.QuestHelper.js"));

const fresh = () => ({ widgets: Widgets.newWidgets(), client: { varps: {}, varbits: {} }, hidden: new Map(), widgetItems: new Map() });
const frame = (data, channel = "quest-helper") => Protocol.encodePluginMessage(channel, data);

test("the client mirror keeps the Quest Helper's catalog, results and errors, and puts chunked replies back together", () => {
  const state = fresh();
  assert.equal(Widgets.apply(state, frame({ type: "catalog", protocol: 1, session: "s", quests: [{ questKey: "cooks_assistant" }] })), true);
  assert.equal(state.questHelper.catalog.quests[0].questKey, "cooks_assistant");
  // Another plugin's channel is not the Quest Helper's.
  Widgets.apply(state, frame({ type: "result", session: "s", sequence: 9 }, "entity-examine"));
  assert.equal(state.questHelper.results.length, 0);
  // A reply too large for one packet comes in chunks, as the server's runtime sends it (emit -> encodeChunkedPluginMessage).
  const big = { type: "result", protocol: 1, session: "s", sequence: 1, activeStep: { text: ["Talk to the Cook."], targets: [] }, panels: [{ text: ["x".repeat(40000)] }] };
  const frames = encodeChunkedPluginMessage(big);
  assert.ok(frames.length > 1 || frames[0].type === "chunk", "the reply is chunked");
  for (const part of frames) Widgets.apply(state, frame(part), 7);
  assert.equal(state.questHelper.results.length, 1);
  assert.deepEqual(state.questHelper.results[0].activeStep.text, ["Talk to the Cook."]);
  assert.equal(state.questHelper.results[0].tick, 7);
  Widgets.apply(state, frame({ type: "error", protocol: 1, session: "s", code: "QUEST_HELPER_UNAVAILABLE", message: "off" }), 8);
  assert.deepEqual([state.questHelper.error.code, state.questHelper.error.tick], ["QUEST_HELPER_UNAVAILABLE", 8]);
  assert.equal(QuestHelper.decode(Buffer.from("not json")), null);
});

// The round trip: actions.questHelper's frames go into the real runtime (a stand-in engine), and what the runtime sends goes
// back through the real plugin-message codec into the client mirror the reads answer from.
function roundTrip({ bridgeError = null, stopAfter = Infinity, onTick = null, answer = null, varbits = {}, varps = {}, cache = null, open = [] } = {}) {
  const state = fresh();
  let tick = 0;
  const quest = { key: "remote_cook", name: "Cook's Assistant", varpId: 29, getStage: () => 1, isStarted: () => true, isComplete: () => false, varpValue: (s) => s };
  const sheep = { ...quest, key: "remote_sheep", name: "Sheep Shearer", varpId: 179 };
  const player = {
    getAttribute: () => undefined, getInventory: () => ({ getItems: () => [] }), getEquipment: () => ({ getItems: () => [] }),
    getLocation: () => ({ getX: () => 3208, getY: () => 3214, getZ: () => 0 }), getUsername: () => "Bot",
  };
  const evaluated = [];
  const engine = {
    catalog: async () => ({ sourceCommit: "pinned", quests: [{ questKey: quest.key, supported: true }, { questKey: sheep.key, supported: true }], diagnostics: [] }),
    evaluate: async (request) => {
      evaluated.push(request);
      if (bridgeError) throw new Error(bridgeError);
      const custom = answer?.(request);
      if (custom) return { protocol: 1, session: request.session, ...custom };
      return { protocol: 1, session: request.session, status: "active", activeStep: { id: "talk", text: [request.questKey === sheep.key ? "Talk to Fred the Farmer." : "Talk to the Cook in Lumbridge Castle."], targets: [{ kind: "npc", id: 4626 }], dialogueChoices: ["What's wrong?"] } };
    },
    close: async () => {},
  };
  const sent = [];
  const runtime = new QuestHelperRuntime({ getQuests: () => [quest, sheep], engine, send: () => {} });
  // The plugin wraps each frame with encodePluginMessage (QuestHelper.plugin.js); so does this stand-in.
  runtime.send = (_p, data) => Widgets.apply(state, frame(data), tick);
  const sdk = { client: {
    read: {
      tick: () => tick,
      getGraphics: () => [],
      getInterfaces: () => open.map((groupId) => ({ groupId })),
      getQuestHelper: () => ({ catalog: state.questHelper?.catalog ?? null, results: state.questHelper?.results ?? [], error: state.questHelper?.error ?? null }),
      getQuestHelperSnapshot: () => ({ varps: { ...varps }, varbits: { ...varbits }, inventory: [], equipment: [], localPlayer: { index: 1, name: "Bot", x: 3208, y: 3214, plane: 0 }, npcs: [], objects: [], groundItems: [], widgets: [], baseX: 3152, baseY: 3160, plane: 0, tick }),
    },
    // One plugin_message client message per frame, decoded by the server as a client's would be.
    write: { questHelper: (data) => { sent.push(data); void runtime.receive(player, data); } },
    actions: {
      waitForCondition: async (predicate, timeoutTicks) => {
        if (--stopAfter < 0) throw new Error("Script stopped"); // what a stopped script's wait throws
        for (let t = 0; t <= timeoutTicks; t++) { const value = await predicate(); if (value) return value; tick += 1; await onTick?.(tick); await new Promise((r) => setImmediate(r)); }
        throw new Error(`Condition not met within ${timeoutTicks} ticks`); // the real waitForCondition's timeout
      },
    },
  }, ...(cache ? { data: { cache } } : {}) };
  // Another run on the same player (a new SDK: each execute_code call, each script run) has a session of its own.
  return { sdk, actions: new PlayerActions(sdk), another: () => new PlayerActions(sdk), sent, evaluated, state, runtime, player, tick: () => tick, advance: (n) => { tick += n; } };
}

// The Forsaken Tower's old notes (291): Quest Helper reads them when the client loads them (WidgetLoaded), and else says "Read the old notes." for ever.
test("actions.questHelper tells of the interfaces opened since the last ask that was answered, once each", async () => {
  const open = [593];
  let refuse = false;
  const { actions, evaluated } = roundTrip({ open, answer: () => { if (refuse) throw new Error("engine down"); } });
  const told = () => evaluated.at(-1).events.map((event) => [event.type, event.groupId]);
  await actions.questHelper("remote_cook");
  assert.deepEqual(told(), [["widgetLoaded", 593]]);
  open.push(291);
  refuse = true;
  assert.equal((await actions.questHelper("remote_cook")).success, false);
  refuse = false;
  await actions.questHelper("remote_cook", { events: [{ type: "gameTick" }] });
  assert.deepEqual(told(), [["widgetLoaded", 291], ["gameTick", undefined]], "the ask that failed told it nothing; the caller's own events stay");
  await actions.questHelper("remote_cook");
  assert.deepEqual(told(), []);
  open.pop();
  await actions.questHelper("remote_cook");
  open.push(291);
  await actions.questHelper("remote_cook");
  assert.deepEqual(told(), [["widgetLoaded", 291]], "opened again is loaded again");
});

test("actions.questHelper asks for the quest list, selects the quest and reads the step back from the packets", async () => {
  const { actions, sent, evaluated } = roundTrip();
  const r = await actions.questHelper("remote_cook");
  assert.equal(r.success, true, JSON.stringify(r));
  assert.deepEqual(r.step.text, ["Talk to the Cook in Lumbridge Castle."]);
  assert.deepEqual(r.step.dialogueChoices, ["What's wrong?"]);
  assert.deepEqual(sent.map((f) => f.type), ["catalog", "select", "evaluate"]);
  assert.ok(sent.every((f) => f.protocol === 1 && f.session === sent[0].session && /^sdk-/.test(f.session)));
  // The server put its own state over the snapshot, as for a browser: the quest's var, its position.
  assert.equal(evaluated[0].snapshot.varps[29], 1);
  // A second ask: no new catalog or select, the next sequence.
  const again = await actions.questHelper("remote_cook");
  assert.equal(again.success, true);
  assert.deepEqual(sent.slice(3).map((f) => [f.type, f.sequence]), [["evaluate", 2]]);
});

test("actions.questHelper fails with the server's error, and on a bad quest key", async () => {
  const { actions } = roundTrip({ bridgeError: "engine down" });
  const r = await actions.questHelper("remote_cook");
  assert.equal(r.success, false);
  assert.match(r.message, /engine down/);
  assert.equal((await actions.questHelper("")).reason, "no_quest");
});

test("actions.questHelper for another quest reads that quest's step, not the last one's reply (live 2026-12-20: a bot got Cook's Assistant's step for Sheep Shearer)", async () => {
  const { actions, sent } = roundTrip();
  assert.deepEqual((await actions.questHelper("remote_cook")).step.text, ["Talk to the Cook in Lumbridge Castle."]);
  const sheep = await actions.questHelper("remote_sheep");
  assert.equal(sheep.success, true, JSON.stringify(sheep));
  assert.deepEqual(sheep.step.text, ["Talk to Fred the Farmer."]);
  // Every evaluate of a session has a sequence of its own, across quests.
  const sequences = sent.filter((f) => f.type === "evaluate").map((f) => f.sequence);
  assert.equal(new Set(sequences).size, sequences.length, JSON.stringify(sequences));
});

test("a script stopped while actions.questHelper waits is stopped, not told \"no reply\"", async () => {
  const { actions } = roundTrip({ stopAfter: 0 });
  await assert.rejects(actions.questHelper("remote_cook"), /Script stopped/);
});

test("a second run on the same player asks the quest list under its own session first, so its first ask is answered (review: run 2 failed 'Select a quest')", async () => {
  const { actions, another, sent } = roundTrip();
  assert.equal((await actions.questHelper("remote_cook")).success, true);
  const next = another();
  const r = await next.questHelper("remote_cook");
  assert.equal(r.success, true, JSON.stringify(r));
  const second = sent.slice(3);
  assert.deepEqual(second.map((f) => f.type), ["catalog", "select", "evaluate"]);
  assert.ok(second.every((f) => f.session === second[0].session && f.session !== sent[0].session));
});

test("an error from an earlier call, even the same tick, does not answer the next one (review: 'Unknown quest' answered Cook's Assistant)", async () => {
  const { actions } = roundTrip();
  const bad = await actions.questHelper("no_such_quest");
  assert.equal(bad.success, false);
  assert.match(bad.message, /Unknown quest/);
  const good = await actions.questHelper("remote_cook");
  assert.equal(good.success, true, JSON.stringify(good));
});

test("the player's own Quest Helper panel open: the bot sends nothing and fails as panel_open; once it is shut, the bot asks", async () => {
  const { actions, sent, runtime, player, advance } = roundTrip();
  // The owner's browser panel: its quest list and a step, under the browser's session.
  await runtime.receive(player, { type: "catalog", protocol: 1, session: "browser-1" });
  await new Promise((r) => setImmediate(r));
  const r = await actions.questHelper("remote_cook");
  assert.equal(r.reason, "panel_open", JSON.stringify(r));
  assert.equal(sent.length, 0, "nothing sent: the panel's session stays open");
  advance(20);
  assert.equal((await actions.questHelper("remote_cook")).success, true);
});

test("a run's first ask watches for the player's panel before sending: a panel evaluating each tick, unseen at the start, is not closed (review: the first ask after a login)", async () => {
  let rt = null, pl = null;
  const panel = { errors: 0, frames: 0 };
  // The owner's browser panel evaluates once a tick from the run's first tick on; the mirror has recorded nothing of it before.
  const ctx = roundTrip({ onTick: async (tick) => {
    panel.frames += 1;
    if (panel.frames === 1) { await rt.receive(pl, { type: "catalog", protocol: 1, session: "browser-1" }); await rt.receive(pl, { type: "select", protocol: 1, session: "browser-1", questKey: "remote_cook" }); return; }
    await rt.receive(pl, { type: "evaluate", protocol: 1, session: "browser-1", questKey: "remote_cook", sequence: panel.frames, snapshot: { varps: {}, varbits: {}, inventory: [], equipment: [], localPlayer: { index: 1, name: "Bot", x: 3208, y: 3214, plane: 0 }, npcs: [], objects: [], groundItems: [], widgets: [], baseX: 3152, baseY: 3160, plane: 0, tick }, events: [] });
  } });
  rt = ctx.runtime; pl = ctx.player;
  const send = rt.send;
  rt.send = (player, data) => { if (data.session === "browser-1" && data.type === "error") panel.errors += 1; return send(player, data); };
  const r = await ctx.actions.questHelper("remote_cook");
  assert.equal(r.reason, "panel_open", JSON.stringify(r));
  assert.equal(ctx.sent.length, 0, "nothing sent under the bot's session");
  assert.equal(panel.errors, 0, "the panel's session was left alone");
});

test("actions.questHelper answers the engine's loc definition requests from the cache, as the client's panel does, and keeps them", async () => {
  // Live 2026-12-22, A Ruff Situation: past the stray dog every bot got "Snapshot requires 165 known cache definitions" and stood
  // still. A client holds its cache; the panel records what the engine asks for and sends it with every later snapshot.
  const box = { name: "null", actions: [], sizeX: 1, sizeY: 1, mapSceneId: -1, mapFunctionId: -1, transforms: [...Array(25).fill(62490), 62491, 62490], transformVarbit: 15889, transformVarp: -1 };
  const shown = { name: "Chewed box", actions: ["Inspect", null, null, null, null], sizeX: 1, sizeY: 1, mapSceneId: -1, mapFunctionId: -1, transforms: null, transformVarbit: -1, transformVarp: -1 };
  const cache = { locType: (id) => (id === 62489 ? box : id === 62491 ? shown : null), varbitType: () => null };
  const answer = (request) => request.snapshot.objectDefinitions?.[62489] ? null
    : { status: "unavailable", activeStep: null, requests: [{ kind: "objectDefinitions", id: 62489 }, { kind: "objectDefinitions", id: 777 }] };
  const { actions, evaluated } = roundTrip({ answer, varbits: { 15889: 25 }, cache });
  const r = await actions.questHelper("remote_cook");
  assert.equal(r.success, true, JSON.stringify(r));
  assert.deepEqual(r.step.text, ["Talk to the Cook in Lumbridge Castle."]);
  assert.equal(evaluated.length, 2, "asked, answered, asked again in one call");
  const sentBox = evaluated[1].snapshot.objectDefinitions[62489];
  assert.equal(sentBox.impostor.id, 62491, "the multi-loc this client shows, by its own varbit");
  assert.equal(sentBox.impostor.name, "Chewed box");
  assert.deepEqual(sentBox.impostorIds.length, 27);
  assert.equal(evaluated[1].snapshot.objectDefinitions[777], undefined, "an id the cache does not have is not made up");
  await actions.questHelper("remote_cook");
  assert.equal(evaluated.length, 3, "the next ask carries them from the start");
  assert.ok(evaluated[2].snapshot.objectDefinitions[62489]);
});

test("a multi-loc's variant is read from its varp when its varbit came at login, not as a single packet (review #9190)", async () => {
  // The chewed box shows 62491 at varbit 15889 = 25. Sent before the script's first read, the value is only in the client's varps.
  const box = { name: "null", actions: [], sizeX: 1, sizeY: 1, mapSceneId: -1, mapFunctionId: -1, transforms: [...Array(25).fill(62490), 62491, 62490], transformVarbit: 15889, transformVarp: -1 };
  const shown = { name: "Chewed box", actions: ["Inspect", null, null, null, null], sizeX: 1, sizeY: 1, mapSceneId: -1, mapFunctionId: -1, transforms: null, transformVarbit: -1, transformVarp: -1 };
  const cache = { locType: (id) => (id === 62489 ? box : id === 62491 ? shown : null), varbitType: (id) => (id === 15889 ? { varp: 5742, lsb: 3, msb: 8 } : null) };
  const answer = (request) => request.snapshot.objectDefinitions?.[62489] ? null
    : { status: "unavailable", activeStep: null, requests: [{ kind: "objectDefinitions", id: 62489 }] };
  const { actions, evaluated } = roundTrip({ answer, varps: { 5742: 25 << 3 }, cache });
  const r = await actions.questHelper("remote_cook");
  assert.equal(r.success, true, JSON.stringify(r));
  assert.equal(evaluated[1].snapshot.objectDefinitions[62489].impostor.id, 62491, "the variant the client shows, from the varp's bits");
});

test("actions.questHelper without a cache to answer from returns the engine's answer after one ask", async () => {
  const answer = () => ({ status: "unavailable", activeStep: null, requests: [{ kind: "objectDefinitions", id: 1 }] });
  const { actions, evaluated } = roundTrip({ answer });
  const r = await actions.questHelper("remote_cook");
  assert.equal(evaluated.length, 1);
  assert.equal(r.result.status, "unavailable");
});

test("actions.questHelper answers a varbit the engine asks for from the client's own varp, as a client reads one", async () => {
  // Live 2026-12-22, A Ruff Situation's den: "Snapshot requires varbit 15893", a varbit this client was never sent on its own.
  const cache = { locType: () => null, varbitType: (id) => (id === 15893 ? { varp: 5742, lsb: 7, msb: 8 } : null) };
  const answer = (request) => request.snapshot.varbits?.[15893] !== undefined ? null
    : { status: "unavailable", activeStep: null, requests: [{ kind: "varbit", id: 15893 }] };
  const { actions, evaluated } = roundTrip({ answer, varps: { 5742: (2 << 7) | 25 }, cache });
  const r = await actions.questHelper("remote_cook");
  assert.equal(r.result.status, "active", JSON.stringify(r.result));
  assert.equal(evaluated.length, 2);
  assert.equal(evaluated[1].snapshot.varbits[15893], 2, "bits 7-8 of varp 5742");
  assert.deepEqual(evaluated[1].snapshot.varbitDefinitions[15893], { varp: 5742, lsb: 7, msb: 8 });
});

test("actions.questHelper walks a chain of asks in one call: one varbit a round, then the definitions (A Ruff Situation's den: 15893, 15891, 15890, then 168 locs)", async () => {
  const chain = [15893, 15891, 15890, 15892, 15894, 15895];
  const cache = { locType: (id) => (id === 7 ? { name: "Bed", actions: [], transforms: null, transformVarbit: -1, transformVarp: -1 } : null), varbitType: (id) => (chain.includes(id) ? { varp: 5742, lsb: 0, msb: 0 } : null) };
  const answer = (request) => {
    const missing = chain.find((id) => request.snapshot.varbits?.[id] === undefined);
    if (missing !== undefined) return { status: "unavailable", activeStep: null, requests: [{ kind: "varbit", id: missing }] };
    return request.snapshot.objectDefinitions?.[7] ? null : { status: "unavailable", activeStep: null, requests: [{ kind: "objectDefinitions", id: 7 }] };
  };
  const { actions, evaluated } = roundTrip({ answer, cache });
  const r = await actions.questHelper("remote_cook", { timeoutTicks: 200 });
  assert.equal(r.result.status, "active", JSON.stringify(r.result));
  assert.equal(evaluated.length, chain.length + 2);
});

test("a multi-loc's variant follows its varp when the whole varp was sent after the varbit, as the client reads it (review #9190)", async () => {
  // The client folds a varbit packet into its varp, and a later varp packet overwrites both: the varp holds the newest value. Here the
  // varbit was sent as 25, then varp 5742 as 3 << 3: the client reads varbit 15889 as 3, so the box shows its default variant.
  const box = { name: "null", actions: [], sizeX: 1, sizeY: 1, mapSceneId: -1, mapFunctionId: -1, transforms: [...Array(25).fill(62490), 62491, 62490], transformVarbit: 15889, transformVarp: -1 };
  const plain = (name) => ({ name, actions: [], sizeX: 1, sizeY: 1, mapSceneId: -1, mapFunctionId: -1, transforms: null, transformVarbit: -1, transformVarp: -1 });
  const cache = { locType: (id) => (id === 62489 ? box : id === 62490 ? plain("null") : id === 62491 ? plain("Chewed box") : null), varbitType: (id) => (id === 15889 ? { varp: 5742, lsb: 3, msb: 8 } : null) };
  const answer = (request) => request.snapshot.objectDefinitions?.[62489] ? null
    : { status: "unavailable", activeStep: null, requests: [{ kind: "objectDefinitions", id: 62489 }] };
  const { actions, evaluated } = roundTrip({ answer, varbits: { 15889: 25 }, varps: { 5742: 3 << 3 }, cache });
  const r = await actions.questHelper("remote_cook");
  assert.equal(r.success, true, JSON.stringify(r));
  assert.equal(evaluated[1].snapshot.objectDefinitions[62489].impostor.id, 62490, "the varp's newer value, not the older varbit packet");
});


test("a bundled guide uses only the local snapshot and leaves the channel free", async () => {
  const varps = { 29: 1 };
  const {sdk, actions, sent, evaluated, tick} = roundTrip({ varps });
  const {localScreen} = require("../plugins/player-sdk/client/mirror/ClientQuestHelper.PlayerSdk");
  const first = await actions.questHelper("cooks_assistant");
  assert.equal(first.result.status, "active");
  assert.match(first.step.text.join(" "), /bucket/i);
  const screen = localScreen(sdk);
  assert.match(screen.result.session, /^local-/);
  assert.equal(screen.catalog.quests.find(q => q.questKey === "cooks_assistant").stage, 1);
  screen.result.status = "closed";
  assert.equal(localScreen(sdk).result.status, "active");
  QuestHelper.recordChoice(sdk, "<col=ff0000>Guthix</col>");
  assert.equal(QuestHelper.lastChoice(sdk), "Guthix");
  varps[29] = 2;
  assert.equal((await actions.questHelper("cooks_assistant")).result.status, "closed");
  assert.equal((await actions.questHelper("cooks_assistant")).result.status, "complete");
  assert.equal(QuestHelper.lastChoice(sdk), undefined);
  assert.equal(tick(), 0);
  assert.deepEqual(sent, []);
  assert.deepEqual(evaluated, []);
  assert.equal((await actions.questHelper("remote_cook")).success, true);
  assert.equal(localScreen(sdk), null);
});
