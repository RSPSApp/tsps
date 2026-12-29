"use strict";

// The client keeps the main window's size until the next size script (917 or 2524). Live sends one
// before every main window it opens; PacketSender puts the ordinary size back for a window of ours
// that sends none after one that changed it (issue 11336). client/tests/main-modal-size.test.ts
// shows the layout on the real gameframes.
const assert = require("node:assert/strict");
const test = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver?.();
const { PacketSender } = require("../dist/net/packet/PacketSender");
const { encodeRunClientScript, encodeWidgetOpenSub, encodeWidgetRunScript } = require("../dist/net/protocol/ClientProtocol");

const MAIN_MODAL = (161 << 16) | 16, SIDE_MODAL = (161 << 16) | 74;
const MENU = 187, RELICS = 655, AREAS = 512;
const hex = (packet) => Buffer.from(packet).toString("hex");
const script = (id, ...args) => hex(encodeWidgetRunScript(id, args));
const open = (group, target = MAIN_MODAL, options) => hex(encodeWidgetOpenSub(target, group, 0, options));
const RESET = script(917, -1, -1);

function setup() {
  let interfaceId = -1;
  const sent = [];
  const sender = new PacketSender({
    getInterfaceId: () => interfaceId, setInterfaceId: (id) => { interfaceId = id; },
    isPlayerBot: () => false, getAttribute: () => undefined, setAttribute() {},
    getFrameUpdater: () => ({ clearGroup() {} }),
    getSession: () => ({ sendClientPacket: (packet) => sent.push(hex(packet)), write() {} }),
  });
  return { sender, take: () => sent.splice(0) };
}

test("a window that sends no size is reset right before it opens, once", () => {
  const { sender, take } = setup();
  sender.sendInterface(MENU);
  assert.deepEqual(take(), [open(MENU)], "nothing to reset at first");
  sender.sendInterfaceScript(917, [-1, -3]).sendInterface(RELICS);
  assert.deepEqual(take(), [script(917, -1, -3), open(RELICS)]);
  sender.sendInterface(MENU);
  assert.deepEqual(take(), [RESET, open(MENU)]);
  sender.sendInterface(MENU).sendInterface(AREAS);
  assert.deepEqual(take(), [open(MENU), open(AREAS)]);
});

test("a window with its own size gets no reset, whichever way it sends it", () => {
  const { sender, take } = setup();
  sender.sendInterfaceScript(917, [-1, -3]).sendInterface(RELICS);
  sender.sendClientScript(2524, -1, -2).sendInterface(AREAS);
  assert.deepEqual(take(), [script(917, -1, -3), open(RELICS), hex(encodeRunClientScript(2524, [-1, -2])), open(AREAS)]);
  sender.sendInterface(AREAS);
  assert.deepEqual(take(), [open(AREAS)], "the same window again keeps it");
  sender.sendSubInterface(SIDE_MODAL, 238, 3);
  assert.equal(take().includes(RESET), false, "another pane does not touch it");

  const options = { postScripts: [{ scriptId: 917, args: [-1, -3] }] };
  sender.sendInterfaceScript(2524, [-1, -1]).sendSubInterface(MAIN_MODAL, RELICS, 0, options);
  take();
  sender.sendInterface(MENU);
  assert.deepEqual(take(), [RESET, open(MENU)], "a size sent with the open counts too");
});
