// Compares a live OSRS recording with what this server sends for the same clicks.
//
// The recording side is a fixture made from an RSProx recording (see fixtures/captures/README.md):
// the client's clicks (`actions`) and the server's interface, chat, varp, inventory and XP output
// (`ops`), and for clicks on the world the player's tile each tick, sounds and changes to the clicked
// locs. The server side is recorded here, at the packet encoders, so whatever path a plugin takes to
// the client is seen the same way. Both go through one normaliser into events (a chat line, a menu, an
// item box, a quest scroll, an interface opened or closed outside the chatbox, a message, a jingle, a varp
// change, an inventory or XP delta, a sound, a loc change, a step onto a tile) and are diffed in order.
const assert = require("node:assert/strict");
const Protocol = require("../dist/net/protocol/ClientProtocol");

const CHATBOX = { 231: "npc", 217: "player", 219: "options", 11: "itembox", 193: "itembox", 229: "messagebox" };
const SCROLL = 153;
const OPTIONS_SCRIPT = 58;
const uidOf = (uid) => [uid >>> 16, uid & 0xffff];

// Each wrapped encoder maps its arguments to the ops the fixture uses.
const ENCODERS = {
  encodeWidgetOpenSub: (target, group) => ({ op: "opensub", group, into: uidOf(target) }),
  encodeWidgetCloseSub: (target) => ({ op: "closesub", target: uidOf(target) }),
  encodeWidgetSetText: (uid, text) => ({ op: "text", widget: uidOf(uid), text: String(text ?? "") }),
  encodeWidgetSetNpcHead: (uid, npc) => ({ op: "npchead", widget: uidOf(uid), npc }),
  encodeWidgetSetPlayerHead: (uid) => ({ op: "playerhead", widget: uidOf(uid) }),
  encodeWidgetSetAnimation: (uid, anim) => ({ op: "anim", widget: uidOf(uid), anim }),
  encodeWidgetSetItem: (uid, obj) => ({ op: "item", widget: uidOf(uid), obj }),
  encodeRunClientScript: (id, args = []) => ({ op: "script", id, args: [...args] }),
  // PacketSender.sendInterfaceScript's path (WIDGET_RUN_SCRIPT): the same script, so either path is compared.
  encodeWidgetRunScript: (id, args = []) => ({ op: "script", id, args: [...args] }),
  encodeChatMessage: (kind, text, from, prefix, playerId, chatType) =>
    kind === "game" ? { op: "message", type: chatType ?? 0, text: String(text ?? "") } : null,
  encodePlayJingle: (id) => ({ op: "jingle", id }),
  // A sound with a tile is an area sound (live's SOUND_AREA, which carries a radius); without one, the player's own
  // (SYNTH_SOUND). The tile itself is not compared.
  encodeSound: (id, o = {}) => ({
    op: "sound", id, loops: Math.max(1, o.loops ?? 1), delay: Math.max(0, o.delay ?? 0),
    ...(o.x === undefined ? {} : { radius: o.radius }),
  }),
  encodeLocAddChange: (loc, x, y, level, shape, rot) => ({ op: "loc_add", loc, x, z: y, level, shape, rot }),
  encodeLocDel: (x, y, level, shape, rot) => ({ op: "loc_del", x, z: y, level, shape, rot }),
  encodeLocAnim: (loc, x, y, level, shape, rot, anim) => ({ op: "loc_anim", anim, x, z: y, level, shape }),
};
const made = new WeakMap();
let installed = false;
function install() {
  if (installed) return;
  installed = true;
  for (const [name, toOp] of Object.entries(ENCODERS)) {
    const original = Protocol[name];
    assert.equal(typeof original, "function", `ClientProtocol.${name}`);
    Protocol[name] = function (...args) {
      const frame = original.apply(this, args);
      const op = toOp(...args);
      if (op && frame && typeof frame === "object") made.set(frame, op);
      return frame;
    };
  }
}

/**
 * Records the ops sent to `player`'s client. `now()` gives the tick to stamp; `varps` and `varbits` are
 * read from the client's mirror after each tick (call `settle()`), and inventory and XP are diffed there
 * too, and with `tiles` the player's tile. `before` holds the watched values as they were when recording started.
 */
function recorder(player, { now, varps = [], varbits = [], tiles = false }) {
  install();
  const ops = [];
  const session = player.getSession();
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (frame) => {
    const op = made.get(frame);
    if (op) ops.push({ t: now(), ...op, ...(op.text === undefined ? {} : { text: op.text.replaceAll(player.getUsername(), "{player}") }) });
    return send(frame);
  };
  const sender = player.getPacketSender();
  const items = () => {
    const out = new Map();
    for (const item of player.getInventory().getValidItems()) out.set(item.getId(), (out.get(item.getId()) ?? 0) + item.getAmount());
    return out;
  };
  // Skill order is the client's stat order (Cooking = 7), as UPDATE_STAT carries it.
  const xp = () => [...player.getSkillManager().skills.experience];
  const tileOf = () => { const l = player.getLocation(); return { x: l.getX(), z: l.getY(), level: l.getZ() }; };
  let lastItems = items(), lastXp = xp(), lastTile = JSON.stringify(tileOf());
  const lastVarps = new Map(varps.map((id) => [id, sender.getVarp(id)]));
  const lastVarbits = new Map(varbits.map((id) => [id, sender.getVarbit(id)]));
  return {
    ops,
    before: { varps: Object.fromEntries(lastVarps), varbits: Object.fromEntries(lastVarbits) },
    settle() {
      const t = now();
      for (const id of varps) {
        const value = sender.getVarp(id);
        if (value !== lastVarps.get(id)) ops.push({ t, op: "varp", id, value });
        lastVarps.set(id, value);
      }
      for (const id of varbits) {
        const value = sender.getVarbit(id);
        if (value !== lastVarbits.get(id)) ops.push({ t, op: "varbit", id, value });
        lastVarbits.set(id, value);
      }
      const nowItems = items();
      for (const id of [...new Set([...lastItems.keys(), ...nowItems.keys()])].sort((a, b) => a - b)) {
        const delta = (nowItems.get(id) ?? 0) - (lastItems.get(id) ?? 0);
        if (delta) ops.push({ t, op: "inv", obj: id, delta });
      }
      lastItems = nowItems;
      const nowXp = xp();
      nowXp.forEach((value, stat) => { if (value !== lastXp[stat]) ops.push({ t, op: "xp", stat, delta: value - lastXp[stat] }); });
      lastXp = nowXp;
      const tile = tileOf();
      if (tiles && JSON.stringify(tile) !== lastTile) ops.push({ t, op: "tile", ...tile });
      lastTile = JSON.stringify(tile);
    },
  };
}

/**
 * One world tick for the harness's actor `f` in World.process's order: global tasks, then the player's turn as
 * Player.process takes it (client input, timers, movement, then walk-to interactions, which fire the tick after
 * arrival), plugin hooks, the walk-to sweep, then the client flush. quest-capture-harness's h.tick runs walk-to
 * interactions before movement, a tick late for anything the player walks up to.
 */
function worldTick(h, f) {
  const { core, PM } = h;
  const session = f.player.getSession();
  if (!session.__captureTurnInput) {
    session.setTurnPacketProcessor(() => f.connection.processTurnPackets(), () => f.connection.hasTurnInput());
    session.__captureTurnInput = true;
  }
  f.tick++;
  core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
  core.TaskManager.process();
  f.player.process();
  PM.emitPlayerProcess({ player: f.player });
  core.TaskManager.processRemainingWalkTo();
  session.flush(core.World.processCycle);
  f.player.resetUpdating();
}

const flat = (text) => String(text).replace(/<br>/g, " ").replace(/\s+/g, " ").trim();

/**
 * Ops to events. `opts.varpsBefore` turns the varps in `opts.deltaVarps` into deltas (quest points
 * differ between accounts); `opts.xpScale` divides XP (a Leagues recording's multiplier). `opts.wrap`
 * gives the lines the client draws a chat line on: live breaks lines with "<br>" on the server, this
 * server leaves a paragraph whole for the client to wrap (ChatTextLayout), so the drawn lines are
 * compared, not the "<br>"s.
 */
function normalise(ops, {
  varpsBefore = {}, deltaVarps = [], xpScale = 1, scripts = [], wrap = (text) => text.split("<br>"),
  varbitsOf = {}, deltaVarbits = [], varbitsBefore = {},
} = {}) {
  const events = [];
  const varp = new Map(Object.entries(varpsBefore).map(([k, v]) => [Number(k), v]));
  let box = null, scroll = null;
  const close = () => { box = null; };
  // Interfaces opened outside the chatbox (the quest scroll, any other modal), by the target they were opened into.
  // Their opening and closing are compared by group and tick: the target's id differs between revisions (live 227
  // opens the scroll into 164:16, this server into 161:16), and a close names only the target.
  const modals = new Map();
  const modal = (t, group, open) => events.push({ t, kind: "modal", group, open });
  const varbit = new Map(Object.entries(varbitsBefore).map(([k, v]) => [Number(k), v]));
  const varbitEvent = (t, id, value, before) => deltaVarbits.includes(id)
    ? { t, kind: "varbit", id, delta: value - (before ?? 0) }
    : { t, kind: "varbit", id, value };
  const closeScroll = () => {
    if (!scroll) return;
    const lines = [...scroll.lines.entries()].sort((a, b) => a[0] - b[0]).map(([, text]) => text).filter(Boolean);
    events.push({ t: scroll.t, kind: "scroll", title: scroll.title, item: scroll.item, lines });
    scroll = null;
  };
  for (const op of ops) {
    if (scroll && op.t !== scroll.t) closeScroll();
    if (op.op === "opensub" && CHATBOX[op.group]) {
      box = { t: op.t, kind: CHATBOX[op.group], group: op.group };
      events.push(box); // filled in by the ops that follow
      continue;
    }
    if (op.op === "opensub" && op.into[0] !== 162) {
      const key = op.into.join(":");
      if (modals.has(key)) modal(op.t, modals.get(key), false); // opening into a target replaces what was there
      modals.set(key, op.group);
      modal(op.t, op.group, true);
      continue;
    }
    if (op.op === "closesub" && modals.has(op.target.join(":"))) {
      const key = op.target.join(":");
      modal(op.t, modals.get(key), false);
      modals.delete(key);
      continue;
    }
    const [group, child] = op.widget ?? op.target ?? [];
    if (group === SCROLL && (op.op === "text" || op.op === "item")) {
      scroll ??= { t: op.t, title: null, item: null, lines: new Map() };
      if (op.op === "item") scroll.item = op.obj;
      else if (child === 4) scroll.title = op.text;
      else if (child >= 9 && child <= 15) scroll.lines.set(child, op.text);
      continue;
    }
    if (box && group === box.group) {
      if (op.op === "text") {
        if (op.text === "Click here to continue") box.continue = true;
        else if (box.kind === "npc" || box.kind === "player") {
          if (child === 4) box.name = op.text;
          else if (child === 6) { box.text = flat(op.text); box.lines = wrap(op.text).map((line) => line.trim()); }
        } else if (op.text) (box.texts ??= []).push(flat(op.text));
      } else if (op.op === "npchead") box.npc = op.npc;
      else if (op.op === "playerhead") box.head = "player";
      else if (op.op === "anim") box.anim = op.anim;
      else if (op.op === "item") (box.objs ??= []).push(op.obj);
      continue;
    }
    if (op.op === "script" && op.id === OPTIONS_SCRIPT && box?.kind === "options") {
      box.title = op.args[0];
      box.options = String(op.args[1]).split("|");
      continue;
    }
    if (op.op === "closesub" && op.target[0] === 162) { close(); continue; }
    if (op.op === "script") { if (scripts.includes(op.id)) events.push({ t: op.t, kind: "script", id: op.id, args: op.args }); continue; }
    if (op.op === "message") { events.push({ t: op.t, kind: "message", type: op.type, text: op.text }); continue; }
    if (op.op === "jingle") { events.push({ t: op.t, kind: "jingle", id: op.id }); continue; }
    if (op.op === "varp" && varbitsOf[op.id]) {
      // A varp that packs varbits (one side may send the varp, the other the varbit): compare the varbits.
      const before = varp.get(op.id) ?? 0;
      varp.set(op.id, op.value);
      for (const { id, lo, hi } of varbitsOf[op.id]) {
        const mask = 2 ** (hi - lo + 1) - 1;
        const was = Math.floor(before / 2 ** lo) & mask, value = Math.floor(op.value / 2 ** lo) & mask;
        if (was !== value) events.push(varbitEvent(op.t, id, value, was));
      }
      continue;
    }
    if (op.op === "varbit") {
      events.push(varbitEvent(op.t, op.id, op.value, varbit.get(op.id)));
      varbit.set(op.id, op.value);
      continue;
    }
    if (op.op === "varp") {
      const before = varp.get(op.id);
      varp.set(op.id, op.value);
      events.push(deltaVarps.includes(op.id)
        ? { t: op.t, kind: "varp", id: op.id, delta: op.value - (before ?? 0) }
        : { t: op.t, kind: "varp", id: op.id, value: op.value });
      continue;
    }
    if (op.op === "inv") { events.push({ t: op.t, kind: "inv", obj: op.obj, delta: op.delta }); continue; }
    if (op.op === "xp") { events.push({ t: op.t, kind: "xp", stat: op.stat, delta: op.delta / xpScale }); continue; }
    if (op.op === "sound") {
      events.push({ t: op.t, kind: "sound", id: op.id, loops: op.loops, delay: op.delay, ...(op.radius === undefined ? {} : { radius: op.radius }) });
      continue;
    }
    if (op.op === "tile") { events.push({ t: op.t, kind: "tile", x: op.x, z: op.z, level: op.level }); continue; }
    if (op.op === "loc_add" || op.op === "loc_del" || op.op === "loc_anim") {
      const { t, op: kind, ...fields } = op;
      events.push({ t, kind, ...fields });
      continue;
    }
  }
  closeScroll();
  // Within a tick the order packets go out in is not compared: sort each tick's events by kind and content.
  const rank = (e) => ["tile", "loc_del", "loc_add", "loc_anim", "varp", "varbit", "inv", "xp", "sound", "jingle", "modal", "scroll", "npc", "player", "options", "itembox", "messagebox", "message", "script"].indexOf(e.kind);
  return events
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.t - b.e.t || rank(a.e) - rank(b.e) || identity(a.e).localeCompare(identity(b.e)) || a.i - b.i)
    .map(({ e }) => e);
}

// What identifies an event when lining the two lists up; the rest are fields to compare.
const identity = (e) => {
  switch (e.kind) {
    case "npc": case "player": return `${e.kind}:${e.text}`;
    case "options": return `options:${(e.options ?? []).join("|")}`;
    case "itembox": case "messagebox": return `${e.kind}:${(e.texts ?? []).join("|")}`;
    case "message": return `message:${e.text}`;
    case "varp": return `varp:${e.id}`;
    case "varbit": return `varbit:${e.id}`;
    case "inv": return `inv:${e.obj}`;
    case "xp": return `xp:${e.stat}`;
    case "jingle": return `jingle:${e.id}`;
    case "script": return `script:${e.id}`;
    case "sound": return `sound:${e.id}`;
    case "modal": return `modal:${e.group}:${e.open ? "open" : "close"}`;
    // A step onto another tile, or a change to another loc, is a different event: one that only moved in time is a tick.
    case "tile": case "loc_add": case "loc_del": case "loc_anim": return `${e.kind}:${e.x},${e.z},${e.level}`;
    default: return e.kind;
  }
};

/** The differences between two events of one identity: each field, then the tick. */
function compare(a, b) {
  const out = [];
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (key === "t" || key === "group") continue;
    if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) {
      out.push({ type: "field", event: identity(a), field: key, live: a[key], ours: b[key], t: a.t });
    }
  }
  if (a.t !== b.t) out.push({ type: "tick", event: identity(a), live: a.t, ours: b.t });
  return out;
}

/** Lines the lists up (longest common subsequence on identity) and lists every difference. */
function diff(live, ours) {
  const n = live.length, m = ours.length;
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    L[i][j] = identity(live[i]) === identity(ours[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  }
  const out = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && identity(live[i]) === identity(ours[j])) {
      out.push(...compare(live[i], ours[j]));
      i++; j++;
    } else if (j < m && (i === n || L[i][j + 1] >= L[i + 1][j])) {
      out.push({ type: "extra", event: identity(ours[j]), ours: ours[j] });
      j++;
    } else {
      out.push({ type: "missing", event: identity(live[i]), live: live[i] });
      i++;
    }
  }
  // An event both sides have, on different ticks, can come out as one missing and one extra where the
  // alignment crossed another moved event: report it as the tick it moved by.
  for (const missing of out.filter((d) => d.type === "missing")) {
    const extra = out.find((d) => d.type === "extra" && d.event === missing.event);
    if (!extra) continue;
    out.splice(out.indexOf(extra), 1);
    out.splice(out.indexOf(missing), 1, ...compare(missing.live, extra.ours));
  }
  return out;
}

/** One line per difference, for an assertion message or a report. */
const describe = (d) => d.type === "field"
  ? `${d.event} [${d.field}] live ${JSON.stringify(d.live)}, ours ${JSON.stringify(d.ours)}`
  : d.type === "tick" ? `${d.event} at tick ${d.ours}, live ${d.live}`
    : d.type === "missing" ? `missing: ${JSON.stringify(d.live)}` : `extra: ${JSON.stringify(d.ours)}`;

module.exports = { recorder, normalise, diff, describe, identity, worldTick };
