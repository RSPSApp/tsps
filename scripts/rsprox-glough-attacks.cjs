#!/usr/bin/env node
// Glough's attacks joined to the player's position, distance and prayers, from an rsprox transcript.
//   node scripts/rsprox-glough-attacks.cjs <transcript.txt>   (TranscribeCommandKt output of a Glough fight; local only, it prints the player's name)
const fs = require("fs");
const lines = fs.readFileSync(process.argv[2], "utf8").split(/\r?\n/);
const prayers = { melee: 0, missiles: 0, magic: 0 };
let tick = 0, ent = null;
const state = {}; // tick -> { p, b, id, pray }
let p = null, b = null, id = null, weapon = '?', invMode = null, invIdx = 0;
const events = []; // { tick, kind, text }
const ATTACKS = { 4666: "MELEE(4666)", 7183: "STAMP(7183)", 7176: "SPELL(7176)" };
const snap = () => { state[tick] = { p, b, id, weapon, pray: Object.keys(prayers).filter((k) => prayers[k]).join("+") || "none" }; };
for (const line of lines) {
  const t = line.match(/^\[(\d+)\]/);
  if (t) { snap(); tick = +t[1]; ent = null; continue; }
  const indent = line.search(/\S/);
  const inv = line.match(/\[update_inv_(full|partial)\].*id=(\w+) \(\d+\)/);
  if (inv) { invMode = inv[2] === 'worn' ? inv[1] : null; invIdx = 0; }
  else if (invMode && /^\s+- /.test(line)) { const o = line.match(/(?:slot=(\d+), )?id=([\w-]+)/); const slot = invMode === 'full' ? invIdx++ : +o[1]; if (slot === 3) weapon = o[2] === '-1' ? 'none' : o[2]; }
  else if (invMode && !/\[objs\]/.test(line)) invMode = null;
  if (/Oh dear, you are dead|memory do you wish/.test(line)) events.push({ tick, kind: 'MARK', text: /dead/.test(line) ? 'DEATH' : 'BRAZIER' });
  if (/^\s+\[add\] npc=.*mm2_demon_glough \(7101\), coord=\(2099, 5675/.test(line)) events.push({ tick, kind: 'MARK', text: 'FIGHT START' });
  const pv = line.match(/\[varbit\] id=prayer_protectfrom(melee|missiles|magic) \(\d+\), old=\d+, new=(\d+)/);
  if (pv) prayers[pv[1]] = +pv[2];
  const m = indent === 8 && line.match(/\[(\w+)\] (npc|player)=\(index=\d+, (?:id=(\w+) \((\d+)\)|name=[\w ]+), coord=\(([^)]*)\)\)(?:, newcoord=\(([^)]*)\))?/);
  if (m) {
    const c = (m[6] || m[5]).split(",").map(Number);
    if (m[2] === "player") { p = c; ent = "player"; }
    else if (/glough/.test(m[3]) && m[1] !== "del") { b = c; id = +m[4]; ent = "boss"; }
    else ent = null;
    continue;
  }
  if (!ent || indent <= 8) { ent = null; continue; }
  const s = line.trim();
  const seq = s.match(/^\[sequence\] id=\w+ \((\d+)\)/);
  if (ent === "boss" && seq && ATTACKS[seq[1]] && !/delay=15/.test(s) || (ent === "boss" && seq && seq[1] === "7176" && /delay=15/.test(s))) {
    // 7176 is sent twice (delay=15 then again two ticks later); count the first only.
    if (!(seq[1] === "7176" && !/delay=15/.test(s))) events.push({ tick, kind: "atk", text: ATTACKS[seq[1]] });
  }
  if (ent === "player" && /^\[hit\]/.test(s)) events.push({ tick, kind: "hit", text: (/id=12/.test(s) ? "0b" : s.match(/value=(\d+)/)[1]) });
  if (ent === "player" && /^\[exactmove\]/.test(s)) {
    const mv = s.match(/to1=\(([^)]*)\).*to2=\(([^)]*)\)/);
    events.push({ tick, kind: "move", text: `${mv[1].split(",").slice(0, 2).join(",")}->${mv[2].split(",").slice(0, 2).join(",")}` });
  }
}
snap();
const SIZE = 2;
const dist = (s) => s.p && s.b ? Math.max(0, s.b[0] - s.p[0], s.p[0] - (s.b[0] + SIZE - 1), s.b[1] - s.p[1], s.p[1] - (s.b[1] + SIZE - 1)) : "?";
const at = (t) => state[t] ?? {};
let last = null;
for (const e of events) {
  const s = at(e.tick);
  const where = `p=${s.p?.slice(0, 2)} b=${s.b?.slice(0, 2)}(${s.id}) d=${dist(s)} pray=${s.pray} w=${s.weapon}`;
  if (e.kind === 'MARK') { console.log(`==== ${e.tick} ${e.text}`); continue; }
  if (e.kind === "atk") { last = e; console.log(`${e.tick} ${e.text.padEnd(12)} ${where}`); }
  else console.log(`${e.tick}   ${e.kind} ${e.text.padEnd(14)} (+${last ? e.tick - last.tick : "?"}) ${where}`);
}
