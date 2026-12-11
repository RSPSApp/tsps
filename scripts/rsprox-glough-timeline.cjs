#!/usr/bin/env node
// Prints a compact per-tick timeline of Glough's fight from an rsprox transcript.
//   node scripts/rsprox-glough-timeline.cjs <transcript.txt>   (TranscribeCommandKt output of a Glough fight; local only, it prints the player's name)
const fs = require("fs");
const lines = fs.readFileSync(process.argv[2], "utf8").split(/\r?\n/);
let tick = null, entity = null, entityIndent = 0;
const out = [];
const short = (s) => s.trim().replace(/\s+/g, " ").slice(0, 230);
for (const line of lines) {
  const t = line.match(/^\[(\d+)\]/);
  if (t) { tick = +t[1]; entity = null; continue; }
  const indent = line.search(/\S/);
  const m = indent === 8 && line.match(/^\s+\[(\w+)\] (npc|player)=\((index=\d+), (?:id=([\w]+) \((\d+)\)|name=([\w ]+)), coord=\(([^)]*)\)\)(?:, newcoord=\(([^)]*)\))?/);
  if (m) {
    const name = m[4] || m[6];
    entity = /glough/.test(name) || m[6] ? `${m[2] === "npc" ? name + "(" + m[5] + ")" : "PLAYER"} @${m[8] || m[7]}` : null;
    entityIndent = indent;
    if (entity && /glough/.test(name) && (m[1] === "add" || m[1] === "del" || m[1] === "teleport")) out.push(`${tick} ${m[1].toUpperCase()} ${entity}`);
    continue;
  }
  if (entity && indent > entityIndent) {
    if (/\[(sequence|spotanim|hit|exactmove|say|transformation|headicon)\]/.test(line)) out.push(`${tick}   ${entity} ${short(line)}`);
    continue;
  }
  entity = null;
  if (/\[(map_projanim_v5|map_anim|cam_shake|message_game|npc_headicon_specific)\]/.test(line)) out.push(`${tick} ${short(line)}`);
  else if (/\[(source|target)\]/.test(line)) out.push(`${tick}     ${short(line)}`);
}
console.log(out.join("\n"));
