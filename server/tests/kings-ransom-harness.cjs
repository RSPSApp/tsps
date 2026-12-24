// What the King's Ransom tests share, on the quest capture harness: ticks and tiles are recording local 1003265's.
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

h.key = "kings_ransom";
const EXTRA = ["sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset", "sendJingle", "sendObjectAnimation", "sendInterface", "sendInterfaceColour",
  "sendClientScript", "closeInterface", "sendHideNpcOps", "sendHideObjOps", "sendSound", "sendObject"];

function actor(t, stage, at, { items = [], attributes = {}, done = ["murder_mystery"] } = {}) {
  const f = h.actor(t, { stage, at, items, attributes, done });
  const sender = f.player.getPacketSender();
  for (const name of EXTRA) {
    if (typeof sender[name] !== "function") continue;
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.calls.push({ tick: f.tick, name, args }); return original(...args); };
  }
  return f;
}
const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const varbits = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).map((c) => c.args[1]);
const varbit = (f, id) => varbits(f, id).at(-1);
const has = (f, id) => f.player.getInventory().getAmount(id);
const says = (f, text) => f.messages.some((m) => m.text === text);
const camera = (f, from = 0) => f.calls.slice(from).filter((c) => c.name.startsWith("sendCamera"));
/** The offset of the player's copy from the real map, from a tile known in both. */
const offset = (f, [x, y]) => { const [px, py] = tile(f); return [px - x, py - y]; };
const npcsOf = (f, id) => [...h.core.World.getNpcs()].filter((npc) => npc?.getId() === id && npc.getOwner?.() === f.player);
const spokenBy = (f, text) => f.said.find((line) => line.text.startsWith(text));
/** A scene left clean: the minimap, the ops, the cutscene marks and the camera are the player's again. */
function assertRestored(f) {
  for (const id of [6719, 542, 12139]) assert.equal(varbit(f, id) ?? 0, 0, `varbit ${id} is back`);
  assert.equal(f.calls.findLast((c) => c.name === "sendHideNpcOps")?.args[0] ?? false, false);
  assert.equal(f.calls.findLast((c) => c.name.startsWith("sendCamera"))?.name ?? "sendCameraReset", "sendCameraReset");
}
async function until(f, done, limit = 60) {
  for (let i = 0; i < limit && !done(); i++) h.tick(f);
  assert.ok(done(), `not reached in ${limit} ticks; said ${JSON.stringify(f.said.slice(-3))}`);
}

/** h.converse with a longer patience: the jury takes six ticks before the judge calls for order. */
async function converse(f, start, picks = [], quiet = 9) {
  const from = f.said.length, queue = [...picks];
  await start();
  for (let idle = 0, i = 0; i < 400 && idle < quiet; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who !== "menu") await h.continueLine(f);
    else if (queue.length) await h.choose(f, queue.shift());
    else break;
  }
  const shown = h.shown(f);
  const lines = f.said.slice(from).map((s) => s.who === "menu" ? `MENU[${s.title ?? ""}]: ${s.text}` : `${s.who}: ${s.text}`);
  // A menu shown again unchanged is not a new line to the recorder.
  if (shown?.who === "menu" && !lines.at(-1)?.startsWith("MENU")) lines.push(`MENU[${shown.title ?? ""}]: ${shown.text}`);
  return lines;
}

module.exports = { h, converse, actor, tile, varbit, varbits, has, says, camera, offset, npcsOf, spokenBy, assertRestored, until };
