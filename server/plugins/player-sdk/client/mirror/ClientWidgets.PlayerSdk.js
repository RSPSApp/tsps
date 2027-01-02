"use strict";

// What the client's interface layer holds, built from the packets the server sent it. The server writes every interface change
// to the client as a packet through the player's session (open, close, mount, text, actions, hidden, items, flags, colour, model,
// position, angle, scripts...), so one tap on the session sees them all, whichever PacketSender method or plugin sent them.
// Reads about interfaces (`getInterfaces`, `isInterfaceOpen`, `getWidgetText`, ...) answer from this model and nothing else.

const { fromCp1252 } = require("./Frames.PlayerSdk");

// The widget packets (ServerPackets.ts, `ServerPacketId`); tests/player-sdk-coverage.test.cjs checks these against the enum.
const OP = Object.freeze({
  INVENTORY_SLOT: 51, WIDGET_OPEN: 100, WIDGET_CLOSE: 101, WIDGET_SET_ROOT: 102, WIDGET_OPEN_SUB: 103, WIDGET_CLOSE_SUB: 104,
  WIDGET_SET_TEXT: 105, WIDGET_SET_HIDDEN: 106, WIDGET_SET_ITEM: 107, WIDGET_SET_NPC_HEAD: 108, WIDGET_SET_FLAGS_RANGE: 109,
  WIDGET_RUN_SCRIPT: 110, WIDGET_SET_FLAGS: 111, WIDGET_SET_FLAGS_RANGE_V2: 112, WIDGET_SET_ANGLE: 113, WIDGET_SET_ANIMATION: 114,
  WIDGET_SET_PLAYER_HEAD: 115, WIDGET_SET_ROTATE_SPEED: 116, WIDGET_SET_MODEL: 117, WIDGET_SET_POSITION: 118, WIDGET_SET_COLOUR: 119,
  TRIGGER_ONDIALOGABORT: 123, HIDE_NPC_OPS: 148, HIDE_OBJ_OPS: 149, RUN_CLIENT_SCRIPT: 170, WIDGET_SET_ACTIONS: 171,
  SHOP_OPEN: 150, SHOP_CLOSE: 152, TRADE_OPEN: 155, TRADE_UPDATE: 156, TRADE_CLOSE: 157,
  PLUGIN_MESSAGE: 6, // a client plugin's channel: only the Quest Helper's is read (ClientQuestHelper.PlayerSdk.js)
});

// Packets with a length prefix: 1 byte (-1) or 2 bytes (-2); every other widget packet has a fixed length.
const VARIABLE = new Map([[OP.INVENTORY_SLOT, 1], [OP.WIDGET_OPEN_SUB, 2], [OP.WIDGET_SET_TEXT, 2], [OP.WIDGET_RUN_SCRIPT, 2], [OP.RUN_CLIENT_SCRIPT, 2], [OP.WIDGET_SET_ACTIONS, 2], [OP.SHOP_OPEN, 2], [OP.TRADE_OPEN, 2], [OP.TRADE_UPDATE, 2], [OP.TRADE_CLOSE, 1], [OP.PLUGIN_MESSAGE, 2]]);

const MAX_SCRIPTS = 50;

function newWidgets() {
  return {
    vars: { varps: {}, varbits: {} }, root: -1, opened: new Map(), mounts: new Map(), text: new Map(), actions: new Map(), colour: new Map(), model: new Map(),
    position: new Map(), angle: new Map(), rotateSpeed: new Map(), flags: new Map(), npcHead: new Map(), playerHead: new Set(),
    animation: new Map(), interactionOptions: new Map(), scripts: [], hideNpcOps: false, hideObjOps: false,
    shop: null, trade: null, // the shop and the trade screen as the client was sent them (SHOP_OPEN, TRADE_OPEN / TRADE_UPDATE)
  };
}

/** Forgets what a group's widgets held (its mount went away: the client unloads it). */
function clearGroup(widgets, state, group) {
  for (const map of [widgets.text, widgets.actions, widgets.colour, widgets.model, widgets.position, widgets.angle, widgets.rotateSpeed,
    widgets.flags, widgets.npcHead, widgets.animation, state.widgetItems, state.hidden]) {
    for (const uid of [...map.keys()]) if (uid >>> 16 === group) map.delete(uid);
  }
  for (const uid of [...widgets.playerHead]) if (uid >>> 16 === group) widgets.playerHead.delete(uid);
}

/** What is mounted in a group closes with it, and what is mounted in that (client WidgetManager.closeSubInterface). */
function closeWithin(widgets, state, group) {
  for (const [mounted, mount] of [...widgets.mounts]) if (mount.targetUid >>> 16 === group && widgets.mounts.has(mounted)) closeMounted(widgets, state, mounted);
}

function closeMounted(widgets, state, group) {
  widgets.mounts.delete(group);
  clearGroup(widgets, state, group);
  closeWithin(widgets, state, group);
}

const cString = (buffer, at) => {
  let end = at;
  while (end < buffer.length && buffer[end] !== 0) end++;
  return { value: fromCp1252(buffer.subarray(at, end)), next: end + 1 };
};

/** The scripts' arguments as the packet carries them: ints, int arrays (type 3) and string arrays (type 4). Best effort: a malformed list ends the read. */
function readArgs(buffer, at) {
  const out = [];
  const count = buffer[at++];
  for (let i = 0; i < count && at < buffer.length; i++) {
    const kind = buffer[at];
    if (kind === 3 || kind === 4) {
      const length = buffer.readUInt16BE(at + 1);
      at += 3;
      const list = [];
      for (let n = 0; n < length; n++) {
        if (kind === 4) { const text = cString(buffer, at); list.push(text.value); at = text.next; } else { list.push(buffer.readInt32BE(at)); at += 4; }
      }
      out.push(list);
    } else if (kind === 2) { out.push(Number(buffer.readBigInt64BE(at + 1))); at += 9; } else if (kind === 0) { const text = cString(buffer, at + 1); out.push(text.value); at = text.next; } else { out.push(buffer.readInt32BE(at + 1)); at += 5; }
  }
  return { args: out, next: at };
}

/** One side of a trade packet: player id, name, accepted flags and the offered items. */
function readTradeParty(buffer, at) {
  const playerId = buffer.readInt16BE(at);
  const name = cString(buffer, at + 2);
  let cursor = name.next;
  const accepted = buffer[cursor] === 1, confirmAccepted = buffer[cursor + 1] === 1, count = buffer[cursor + 2];
  cursor += 3;
  const offers = [];
  for (let i = 0; i < count; i++) { offers.push({ slot: buffer.readUInt16BE(cursor), id: buffer.readUInt16BE(cursor + 2), amount: buffer.readInt32BE(cursor + 4) }); cursor += 8; }
  return { party: { playerId, name: name.value, accepted, confirmAccepted, offers }, next: cursor };
}

function readPairs(buffer, at, shortKeys) {
  const out = {};
  const count = buffer[at++];
  for (let i = 0; i < count; i++) {
    if (shortKeys) { out[buffer.readUInt16BE(at)] = buffer.readInt32BE(at + 2); at += 6; } else { out[buffer.readInt32BE(at)] = buffer.readInt32BE(at + 4); at += 8; }
  }
  return { values: out, next: at };
}

/** Var pairs after a u16 count, as WIDGET_RUN_SCRIPT carries them (ids and values are ints). */
function readVars(buffer, at) {
  const out = {};
  if (at + 2 > buffer.length) return { values: out, next: at };
  const count = buffer.readUInt16BE(at);
  at += 2;
  for (let i = 0; i < count; i++) { out[buffer.readInt32BE(at)] = buffer.readInt32BE(at + 4); at += 8; }
  return { values: out, next: at };
}

/** The varps, then the varbits a packet carries, told as if each was sent by itself (a varbit changes its varp: ClientView's setVar). */
function setVars(state, varps, varbits) {
  const set = state.setVar ?? ((kind, id, value) => { state.widgets.vars[kind][id] = value; });
  for (const [kind, values] of [["varps", varps], ["varbits", varbits]]) for (const [id, value] of Object.entries(values)) set(kind, Number(id), value);
}

/** The inventories a script packet ends with: each replaces the client's copy of that inventory (its owner group stays). */
function readScriptInventories(state, buffer, at) {
  const count = buffer[at++] ?? 0;
  for (let i = 0; i < count; i++) {
    const inventoryId = buffer.readUInt16BE(at), sent = buffer.readUInt16BE(at + 4);
    at += 6;
    const items = [];
    for (let n = 0; n < sent; n++) {
      const slot = buffer.readUInt16BE(at), id = buffer.readUInt16BE(at + 2) - 1;
      let amount = buffer[at + 4];
      at += 5;
      if (amount === 255) { amount = buffer.readInt32BE(at); at += 4; }
      if (id >= 0 && amount > 0) items.push({ slot, id, amount });
    }
    state.inventories?.set(inventoryId, { inventoryId, ownerGroupId: state.inventories.get(inventoryId)?.ownerGroupId ?? null, items });
  }
}

/** Applies one server packet (a whole frame: opcode, length prefix, payload) to the model. Packets that are not widget packets are ignored. */
function apply(state, frame, tick = 0) {
  const widgets = state.widgets;
  const opcode = frame[0];
  const prefix = VARIABLE.get(opcode);
  const at = 1 + (prefix ?? 0);
  const p = frame.subarray(at);
  switch (opcode) {
    case OP.TRIGGER_ONDIALOGABORT: state.prompt = null; break;
    case OP.WIDGET_OPEN: widgets.opened.set(p.readUInt16BE(0), { modal: p[2] === 1 }); break;
    case OP.WIDGET_CLOSE: widgets.opened.delete(p.readUInt16BE(0)); clearGroup(widgets, state, p.readUInt16BE(0)); closeWithin(widgets, state, p.readUInt16BE(0)); break;
    case OP.WIDGET_SET_ROOT: widgets.root = p.readUInt16BE(0); break;
    case OP.WIDGET_OPEN_SUB: {
      const target = p.readInt32BE(0), group = p.readUInt16BE(4), type = p[6];
      for (const [mounted, mount] of widgets.mounts) {
        // Reopened in place (the same group at the same target): the client keeps it loaded (WidgetManager.openSubInterface closes
        // the old mount without unloading it), so what was just sent to it stays (a second diary row clicked while the journal is open).
        // Lines the new text did not overwrite stay too, as sent: a reader takes the count the client is given (the diary journal: varp
        // 334, script 6845's second argument), not every line that has text.
        if (mounted === group && mount.targetUid === target) closeWithin(widgets, state, group);
        else if (mount.targetUid === target || mounted === group) closeMounted(widgets, state, mounted);
      }
      widgets.mounts.set(group, { targetUid: target, type });
      // Opening keeps what was sent to the group before it opened (the diary journal's lines): if_settext loads a group
      // and opening it does not reload it; only a close unloads it (client WidgetManager.closeSubInterface).
      // The packet also carries the varps and varbits the interface opens with, and widgets to hide.
      const varps = readPairs(p, 7, true);
      const bits = readPairs(p, varps.next, true);
      setVars(state, varps.values, bits.values);
      let cursor = bits.next;
      const hidden = p[cursor++];
      for (let i = 0; i < hidden; i++) { state.hidden.set(p.readInt32BE(cursor), true); cursor += 4; }
      const pre = p[cursor++];
      for (let i = 0; i < pre; i++) { const id = p.readInt32BE(cursor); const read = readArgs(p, cursor + 4); widgets.scripts.push({ tick, scriptId: id, args: read.args, when: "pre" }); cursor = read.next; }
      const post = p[cursor++];
      for (let i = 0; i < post; i++) { const id = p.readInt32BE(cursor); const read = readArgs(p, cursor + 4); widgets.scripts.push({ tick, scriptId: id, args: read.args, when: "post" }); cursor = read.next; }
      break;
    }
    case OP.WIDGET_CLOSE_SUB: {
      const target = p.readInt32BE(0);
      for (const [group, mount] of widgets.mounts) if (mount.targetUid === target) closeMounted(widgets, state, group);
      break;
    }
    case OP.WIDGET_SET_TEXT: widgets.text.set(p.readInt32BE(0), cString(p, 4).value); break;
    case OP.WIDGET_SET_ACTIONS: {
      const uid = p.readInt32BE(0), count = p[4], labels = [];
      let cursor = 5;
      for (let i = 0; i < count; i++) { const text = cString(p, cursor); labels.push(text.value); cursor = text.next; }
      widgets.actions.set(uid, labels);
      break;
    }
    case OP.WIDGET_SET_HIDDEN: state.hidden.set(p.readInt32BE(0), p[4] === 1); break;
    case OP.WIDGET_SET_ITEM: state.widgetItems.set(p.readInt32BE(0), [{ slot: 0, id: p.readUInt16BE(4), amount: p.readInt32BE(6) }]); break;
    case OP.WIDGET_SET_NPC_HEAD: widgets.npcHead.set(p.readInt32BE(0), p.readUInt16BE(4)); break;
    case OP.WIDGET_SET_PLAYER_HEAD: widgets.playerHead.add(p.readInt32BE(0)); break;
    case OP.WIDGET_SET_FLAGS: widgets.flags.set(p.readInt32BE(0), [{ from: -1, to: -1, flags: p.readInt32BE(4), ops: null }]); break;
    case OP.WIDGET_SET_FLAGS_RANGE:
    case OP.WIDGET_SET_FLAGS_RANGE_V2: {
      const uid = p.readInt32BE(0);
      const list = (widgets.flags.get(uid) ?? []).filter((entry) => entry.from !== -1);
      list.push({ from: p.readUInt16BE(4), to: p.readUInt16BE(6), flags: p.readInt32BE(8), ops: opcode === OP.WIDGET_SET_FLAGS_RANGE_V2 ? p.readInt32BE(12) : null });
      widgets.flags.set(uid, list);
      break;
    }
    case OP.WIDGET_SET_ANGLE: widgets.angle.set(p.readInt32BE(0), { x: p.readUInt16BE(4), y: p.readUInt16BE(6), zoom: p.readUInt16BE(8) }); break;
    case OP.WIDGET_SET_ANIMATION: widgets.animation.set(p.readInt32BE(0), p.readInt16BE(4)); break;
    case OP.WIDGET_SET_ROTATE_SPEED: { const packed = p.readInt32BE(4); widgets.rotateSpeed.set(p.readInt32BE(0), { y: packed >> 16, x: (packed << 16) >> 16 }); break; }
    case OP.WIDGET_SET_MODEL: widgets.model.set(p.readInt32BE(0), p.readInt32BE(4)); break;
    case OP.WIDGET_SET_POSITION: widgets.position.set(p.readInt32BE(0), { x: p.readInt16BE(4), y: p.readInt16BE(6) }); break;
    case OP.WIDGET_SET_COLOUR: widgets.colour.set(p.readInt32BE(0), p.readUInt16BE(4)); break;
    case OP.WIDGET_RUN_SCRIPT: {
      // The script's arguments, then the varps, varbits and inventories the client applies before it runs (the Grand Exchange's
      // offers are sent this way); a packet with no script (id -1) only carries an inventory.
      const read = readArgs(p, 4);
      widgets.scripts.push({ tick, scriptId: p.readInt32BE(0), args: read.args, when: "now" });
      const varps = readVars(p, read.next);
      const bits = readVars(p, varps.next);
      setVars(state, varps.values, bits.values);
      readScriptInventories(state, p, bits.next);
      break;
    }
    // PacketSender.sendClientScript: the same arguments after a u16 script id (an options dialogue is script 58 sent this way).
    case OP.RUN_CLIENT_SCRIPT: { const read = readArgs(p, 2); widgets.scripts.push({ tick, scriptId: p.readUInt16BE(0), args: read.args, when: "now" }); break; }
    case OP.SHOP_OPEN: {
      const id = cString(p, 0), name = cString(p, id.next);
      let cursor = name.next;
      const currency = p.readUInt16BE(cursor), general = p[cursor + 1] === 1, count = p.readUInt16BE(cursor + 5);
      cursor += 7;
      const items = [];
      for (let slot = 0; slot < count; slot++) {
        items.push({ slot: p.readUInt16BE(cursor), id: p.readUInt16BE(cursor + 2), count: p.readInt32BE(cursor + 4), defaultCount: p.readInt32BE(cursor + 8), price: p.readInt32BE(cursor + 12), sellPrice: p.readInt32BE(cursor + 16) });
        cursor += 20;
      }
      widgets.shop = { id: id.value, name: name.value, currency, general, items };
      break;
    }
    case OP.SHOP_CLOSE: widgets.shop = null; break;
    case OP.TRADE_OPEN:
    case OP.TRADE_UPDATE: {
      const sessionId = cString(p, 0), stage = p[sessionId.next] === 1 ? "confirm" : "offer", info = cString(p, sessionId.next + 1);
      const self = readTradeParty(p, info.next), other = readTradeParty(p, self.next);
      widgets.trade = { sessionId: sessionId.value, stage, info: info.value, self: self.party, other: other.party };
      break;
    }
    case OP.TRADE_CLOSE: widgets.trade = null; break;
    case OP.HIDE_NPC_OPS: widgets.hideNpcOps = p[0] === 1; break;
    case OP.HIDE_OBJ_OPS: widgets.hideObjOps = p[0] === 1; break;
    case OP.PLUGIN_MESSAGE: return require("./ClientQuestHelper.PlayerSdk").accept(state, p, tick);
    default: return false;
  }
  while (widgets.scripts.length > MAX_SCRIPTS) widgets.scripts.shift();
  return true;
}

/** Taps the session: every frame the server writes to this client is applied to the model (and still sent). */
function tap(player, state, tick, session = player.getSession?.()) {
  if (!session || typeof session.sendClientPacket !== "function" || session.__sdkWidgetTap === true) return;
  const send = session.sendClientPacket.bind(session);
  session.__sdkWidgetTap = true;
  session.sendClientPacket = (frame) => {
    try {
      if (Buffer.isBuffer(frame) && frame.length > 0) apply(state, frame, tick());
    } catch (_) {
      // A packet the model cannot read leaves the model as it was; the client still gets it.
    }
    return send(frame);
  };
}

module.exports = { OP, newWidgets, apply, tap, clearGroup };
