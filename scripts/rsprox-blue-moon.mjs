#!/usr/bin/env node
// A one-line-per-tick timeline of the recording player's Blue Moon fight in an rsprox transcript,
// for checking the off-glyph burn, the cold (pmoon_boss_condition), the Frost Storm fire and the
// Weapon Freeze blocks. Tiles are offsets [dx,dy] from the Moon's south-west tile.
//
//   node scripts/rsprox-blue-moon.mjs <transcript.txt> [--all]
//
// Fields: `me dx,dy` (where the player stands after the tick), `glyph N@dx,dy` (the threat
// circle's tile when it moves), `focus N`, `hit splat:value` (on the player), `cold a->b`,
// `seq <anim>` (player), `moon <anim>`, `msg "..."`, `fire+ n` / `fire- n` (blue fire locs),
// `on fire` (the player stands on a tile holding blue fire), `block <id>@dx,dy <anim>`, `spot <id>`
// (on the player), `varbit name a->b` for the other pmoon_boss varbits. With --all every tick in
// the fight is printed, otherwise only ticks where something other than `me` happened.
import fs from "node:fs";

const [file, ...rest] = process.argv.slice(2);
if (!file) {
  console.error("usage: rsprox-blue-moon.mjs <transcript.txt> [--all]");
  process.exit(2);
}
const all = rest.includes("--all");
const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
let localIndex = null;
for (const line of lines.slice(0, 12)) {
  const m = line.match(/^local player index: (\d+)/);
  if (m) localIndex = Number(m[1]);
}

const MOON = 13017;
const CIRCLE = 13015;
const FIRE = 51053;
// The pmoon_boss varbits by id, for transcripts older than rev 234 that print no names.
const VARBITS = { 9847: "in_combat", 9848: "current_focus", 9851: "last_focus", 9853: "condition", 9854: "blue_wearprevent",
  9855: "blue_brazier_lit_left", 9856: "blue_brazier_lit_right", 9857: "ad_hp", 9862: "hide_npc", 9863: "icicle_state" };
const BLOCKS = new Set([13022, 13023, 13024, 13025]);
let origin = null;
const off = (x, y) => (origin ? `${x - origin[0]},${y - origin[1]}` : `${x},${y}`);
const fire = new Set();
let me = null;
let glyph = null;
let fight = false;
let out = [];
let tick = null;
let actor = null;

function flush() {
  if (!tick || !fight) return;
  if (me && fire.has(me.join(","))) tick.ev.push("ON FIRE");
  if (me && glyph && origin) {
    const dx = me[0] - glyph[0], dy = me[1] - glyph[1];
    const in2 = dx >= 0 && dx <= 1 && dy >= 0 && dy <= 1;
    const in3 = dx >= 0 && dx <= 2 && dy >= 0 && dy <= 2;
    if (!in3) tick.ev.push("OFF");
    else if (!in2) tick.ev.push("off2x2");
  }
  if (all || tick.ev.length) console.log(`${tick.n} me ${me ? off(...me) : "?"} | ${tick.ev.join(" | ")}`);
}

for (const line of lines) {
  const header = line.match(/^\[(\d+)\]\s*$/);
  if (header) {
    flush();
    tick = { n: Number(header[1]), ev: [] };
    actor = null;
    continue;
  }
  if (!tick) continue;
  const t = line.trim();
  let m;
  if ((m = t.match(/^\[(add|idle|walk|run|teleport|del|crawl)\] (npc|player)=\(index=(\d+)(.*)$/))) {
    const [, op, kind, idx, restOf] = m;
    const coord = (restOf.match(/newcoord=\((\d+), (\d+)/) ?? restOf.match(/coord=\((\d+), (\d+)/))?.slice(1).map(Number);
    if (kind === "player") {
      actor = Number(idx) === localIndex ? { me: true } : { other: true };
      if (actor.me && coord) me = coord;
      continue;
    }
    // rev 234+: `id=name (13017)`; older transcripts: `id=13017`.
    const id = Number(restOf.match(/^, id=(?:\S+ \()?(\d+)/)?.[1]);
    actor = { npc: id, idx };
    if (id === MOON) {
      if (op === "add" && coord) { origin = coord; fight = true; }
      if (op === "del") tick.ev.push(`moon del`);
    }
    if (id === CIRCLE && op === "add" && coord) { glyph = coord; tick.ev.push(`glyph@${off(...coord)}`); }
    if (id === CIRCLE && op === "del" && glyph && coord && coord[0] === glyph[0] && coord[1] === glyph[1]) glyph = null;
    if (BLOCKS.has(id) && op === "add" && coord) tick.ev.push(`block+ ${id}@${off(...coord)}`);
    continue;
  }
  if (!fight && !t.includes("pmoon")) continue;
  if ((m = t.match(/^\[hit\] id=(\d+), value=(\d+)/)) && actor?.me) tick.ev.push(`hit ${m[1]}:${m[2]}`);
  else if ((m = t.match(/^\[sequence\] id=(\S+?)(?: \((\d+)\))?$/)) && m[1] !== "-1") {
    if (actor?.me) tick.ev.push(`seq ${m[1]}`);
    else if (actor?.npc === MOON) tick.ev.push(`moon ${m[1]}`);
    else if (actor?.npc && BLOCKS.has(actor.npc)) tick.ev.push(`block ${actor.npc}#${actor.idx} ${m[1]}`);
  } else if ((m = t.match(/^\[spotanim\] id=(\S+) \((\d+)\)/)) && actor?.me) tick.ev.push(`spot ${m[1]}`);
  else if ((m = t.match(/^\[transformation\] id=(\S+)/)) && actor?.npc && BLOCKS.has(actor.npc)) tick.ev.push(`block#${actor.idx} -> ${m[1]}`);
  else if ((m = t.match(/^\[varbit\] id=(?:pmoon_boss_(\w+) \((\d+)\)|(\d+)), old=(-?\d+), new=(-?\d+)/)) && (m[1] || VARBITS[m[3]])) {
    const [name, a, b] = [m[1] ?? VARBITS[m[3]], m[4], m[5]];
    if (name === "condition") tick.ev.push(`cold ${a}->${b}`);
    else if (name === "current_focus") tick.ev.push(`focus ${b}`);
    else if (name !== "hp") tick.ev.push(`${name} ${a}->${b}`);
  } else if ((m = t.match(/^\[message_game\] type=\w+, message="(.*)"/)) && fight) tick.ev.push(`msg "${m[1].replace(/<[^>]+>/g, "")}"`);
  else if ((m = t.match(/^\[loc_add_change(?:_v\d)?\] (?:id=(?:\S+ \()?(\d+)\)?, )?coord=\((\d+), (\d+), \d+\)(?:, id=(?:\S+ \()?(\d+))?/))) {
    if (Number(m[1] ?? m[4]) === FIRE) { fire.add(`${m[2]},${m[3]}`); tick.ev.fireAdd = (tick.ev.fireAdd ?? 0) + 1; }
  } else if ((m = t.match(/^\[loc_del\] coord=\((\d+), (\d+), \d+\)/))) {
    if (fire.delete(`${m[1]},${m[2]}`)) tick.ev.fireDel = (tick.ev.fireDel ?? 0) + 1;
  } else if ((m = t.match(/^\[loc_anim\] coord=\((\d+), (\d+), \d+\).*anim=(\S+)/)) && fight && !fire.has(`${m[1]},${m[2]}`)) {
    tick.ev.push(`locanim ${off(Number(m[1]), Number(m[2]))} ${m[3]}`);
  }
  if (tick.ev.fireAdd && !tick.ev.includes("fire+")) tick.ev.push("fire+");
  if (tick.ev.fireDel && !tick.ev.includes("fire-")) tick.ev.push("fire-");
}
flush();
