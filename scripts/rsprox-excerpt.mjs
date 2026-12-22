#!/usr/bin/env node
// A shareable excerpt of an rsprox transcript: only the ticks and actors that back a claim, with
// the recording player's name replaced, so a local capture can be quoted in a PR without
// publishing the raw .bin (which also holds the friends list, chat-channel members and an account
// hash).
//
//   node scripts/rsprox-excerpt.mjs <transcript.txt> --ticks 110-117,166-178 --npcs 7222,7223 [--player]
//
// Keeps, per tick in range: movement and extended info of NPCs with the given ids, and with
// --player the recording player's own movement. Everything else (interfaces, inventories, chat,
// varps, other players) is dropped. Prints to stdout, and refuses to print if a player name
// survives.
import fs from "node:fs";

const args = process.argv.slice(2);
const file = args[0];
const opt = (name) => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1]; };
if (!file || !opt("--ticks") || !opt("--npcs")) {
  console.error("usage: rsprox-excerpt.mjs <transcript.txt> --ticks FROM-TO[,FROM-TO] --npcs ID[,ID] [--player]");
  process.exit(2);
}
const ranges = opt("--ticks").split(",").map((range) => range.split("-").map(Number));
const inRange = (tick) => ranges.some(([from, to]) => tick >= from && tick <= (to ?? from));
const npcIds = new Set(opt("--npcs").split(",").map(Number));
const withPlayer = args.includes("--player");

const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
const header = {};
for (const line of lines.slice(0, 12)) {
  const m = line.match(/^(version|local player index): (.*)$/);
  if (m) header[m[1]] = m[2].trim();
}
const localIndex = Number(header["local player index"]);
const names = new Set();

// `id=gameval (123)` (rev 243+) or `Name (id=123)` (older) after `npc=(index=N, `.
const npcId = (line) => Number(line.match(/npc=\(index=\d+, (?:id=[a-z0-9_]+ \((\d+)\)|.*?\(id=(\d+)\)|id=(\d+))/)?.slice(1).find(Boolean));
const playerIndex = (line) => Number(line.match(/player=\(index=(\d+)/)?.[1]);

const out = [
  `# rsprox transcript excerpt: ticks ${opt("--ticks")}, NPC ids ${[...npcIds].join(", ")}${withPlayer ? ", the recording player" : ""}`,
  `# revision ${header.version ?? "?"}; made with scripts/rsprox-excerpt.mjs; the player's name is replaced with "player"`,
];
let tick = -1;
let keep = false;
let tickOpen = false;
for (const line of lines) {
  const t = line.match(/^\[(\d+)\]/);
  if (t) { tick = Number(t[1]); keep = false; tickOpen = false; continue; }
  if (!inRange(tick)) continue;
  // An entity entry opens at 8 spaces; its own details are indented further.
  if (/^ {8}\[/.test(line)) {
    if (/ npc=\(/.test(line)) keep = npcIds.has(npcId(line));
    else if (/ player=\(/.test(line)) keep = withPlayer && playerIndex(line) === localIndex;
    else keep = false;
  } else if (!/^ {12,}/.test(line)) {
    keep = false;
  }
  if (!keep) continue;
  if (/\[(details|say|chat)\]/.test(line)) continue;
  for (const m of line.matchAll(/name="?([^",)]+)"?/g)) names.add(m[1]);
  const clean = line.replace(/name="[^"]*"/g, 'name="player"').replace(/name=[^,)"]+/g, "name=player");
  if (!tickOpen) { out.push(`[${tick}]`); tickOpen = true; }
  out.push(clean);
}

const text = out.join("\n") + "\n";
for (const name of names) {
  if (name !== "player" && text.includes(name)) {
    console.error(`refusing: "${name}" survives in the excerpt`);
    process.exit(1);
  }
}
process.stdout.write(text);
