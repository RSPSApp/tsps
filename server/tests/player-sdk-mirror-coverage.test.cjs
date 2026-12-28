"use strict";

// Every PacketSender method that changes what a client holds (`state`) is either recorded in the ClientView mirror or is
// listed as wire-tapped, and the widget decoder is correct against the real encoders.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const view = require(path.join(__dirname, "../plugins/player-sdk/client/mirror/ClientView.PlayerSdk.js"));
const Widgets = require(path.join(__dirname, "../plugins/player-sdk/client/mirror/ClientWidgets.PlayerSdk.js"));
const fs = require("node:fs");

test("every state method has a record or is wire-tapped", () => {
  const source = fs.readFileSync(path.join(__dirname, "../plugins/player-sdk/client/mirror/ClientView.PlayerSdk.js"), "utf8");
  const recorded = new Set([...source.matchAll(/^ {4}(\w+): \(/gm)].map((m) => m[1]).concat(["sendSubInterface", "mountSubInterface"]));
  const missing = Object.entries(view.SENDER_METHODS)
    .filter(([name, kind]) => kind === "state" && !recorded.has(name) && !view.WIRE_TAPPED.has(name))
    .map(([name]) => name);
  assert.deepEqual(missing, [], `state methods with neither a record nor a WIRE_TAPPED entry: ${missing.join(", ")}`);
  for (const name of view.WIRE_TAPPED) assert.equal(view.SENDER_METHODS[name], "state", `${name} is not a state method`);
});

test("widget opcodes match ServerPacketId", () => {
  const ts = fs.readFileSync(path.join(__dirname, "../src/main/typescript/elvarg/net/protocol/ServerPackets.ts"), "utf8");
  for (const [name, code] of Object.entries(Widgets.OP)) {
    const match = ts.match(new RegExp(`\\b${name}\\s*=\\s*(\\d+)`));
    assert.ok(match, `${name} missing from ServerPackets.ts`);
    assert.equal(Number(match[1]), code, name);
  }
});

test("the decoder reads what the encoders write", () => {
  const protocol = require(path.join(__dirname, "../dist/net/protocol/ClientProtocol.js"));
  const state = { widgetItems: new Map(), hidden: new Map(), client: { varps: {}, varbits: {} }, widgets: Widgets.newWidgets() };
  const uid = (12 << 16) | 5;
  Widgets.apply(state, protocol.encodeWidgetOpenSub((161 << 16) | 16, 12, 0, { varps: { 7: 9 }, varbits: { 3: 4 }, hiddenUids: [uid], postScripts: [{ scriptId: 55, args: [1, "x"] }] }), 3);
  assert.deepEqual(state.widgets.mounts.get(12), { targetUid: (161 << 16) | 16, type: 0 });
  assert.equal(state.widgets.vars.varps[7], 9);
  assert.equal(state.widgets.vars.varbits[3], 4);
  assert.equal(state.hidden.get(uid), true);
  assert.deepEqual(state.widgets.scripts[0], { tick: 3, scriptId: 55, args: [1, "x"], when: "post" });
  Widgets.apply(state, protocol.encodeWidgetSetText(uid, "hello"));
  assert.equal(state.widgets.text.get(uid), "hello");
  Widgets.apply(state, protocol.encodeWidgetCloseSub((161 << 16) | 16));
  // sendClientScript (RUN_CLIENT_SCRIPT, a u16 id): an options dialogue's list is script 58 sent this way.
  Widgets.apply(state, protocol.encodeRunClientScript(58, ["Select an Option", "Who are you?|Bye."]), 4);
  assert.deepEqual(state.widgets.scripts.at(-1), { tick: 4, scriptId: 58, args: ["Select an Option", "Who are you?|Bye."], when: "now" });
  assert.equal(state.widgets.mounts.has(12), false);
  assert.equal(state.widgets.text.has(uid), false);
});
