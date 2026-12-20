"use strict";

/**
 * The statistics board by the lair's entrance (loc scoreboard_magggot01_default01, 61105, "Read"). Live opens
 * interface maggot_king_scoreboard (957) as a main modal, after toplevel_mainmodal_open (-1, -1), and fills six
 * lines: Personal Killcount, Personal Deaths, Personal Best Time, then the same three for the world.
 *
 * The personal kill count and best time are the ones the fight already keeps (Recovery.MaggotKing.js);
 * deaths count when a player dies in the lair. The world figures are this server's own, kept in a file, so
 * they start at 0 and "-" (the board's own placeholder) rather than the live game's millions.
 */
const fs = require("node:fs");
const path = require("node:path");
const Common = require("./Common.MaggotKing");

const SCOREBOARD_LOC = "scoreboard_magggot01_default01";
/** The loc's display name, which is what the object hooks ask for. */
const SCOREBOARD_NAME = "Scoreboard";
const INTERFACE_NAME = "maggot_king_scoreboard";
/** toplevel_mainmodal_open (-1, -1), run before the board as live does. */
const SCRIPT_MAINMODAL_OPEN = 2524;
const COMPONENT = {
  title: "title_text", kills: "pkc_content", deaths: "pd_content", best: "pbt_content",
  worldKills: "gkc_content", worldDeaths: "gd_content", worldBest: "gbt_content",
};
const TITLE = "Maggot King Statistics";
const DEATHS_ATTRIBUTE = "maggot-king:deaths";

let FILE = path.join(process.cwd(), "data", "saves", "maggot-king-scoreboard.json");
let world = null;
/** The fight's own figures (kill count, best time), handed in by Recovery.attach. */
let owner = null;

const count = value => (Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value) : 0);
const number = value => count(value).toLocaleString("en-US");
const cache = () => Common.core().CacheDefinitions;
const uid = component => cache().getComponentId(`${INTERFACE_NAME}:${component}`);

function records() {
  if (world) return world;
  let saved = null;
  try { saved = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { saved = null; }
  world = { kills: count(saved?.kills), deaths: count(saved?.deaths), best: count(saved?.best) };
  return world;
}

function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(records()));
    fs.renameSync(`${FILE}.tmp`, FILE);
  } catch (error) {
    console.warn(`[maggot-king] scoreboard could not be saved: ${error.message}`);
  }
}

/** A kill, from Recovery.MaggotKing.js with the fight's length in ticks. */
function killed(ticks) {
  const totals = records();
  totals.kills++;
  if (ticks > 0 && (totals.best <= 0 || ticks < totals.best)) totals.best = ticks;
  save();
}

/** A death inside the lair. */
function died(player) {
  player.setAttribute(DEATHS_ATTRIBUTE, count(player.getAttribute(DEATHS_ATTRIBUTE)) + 1);
  records().deaths++;
  save();
}

/** m:ss as the board shows a time; "-" when there is none. */
function time(ticks, format) {
  return ticks > 0 ? format(ticks) : "-";
}

function lines(player, { kills, best, format }) {
  const totals = records();
  return new Map([
    [COMPONENT.title, TITLE],
    [COMPONENT.kills, number(kills)],
    [COMPONENT.deaths, number(player.getAttribute(DEATHS_ATTRIBUTE))],
    [COMPONENT.best, time(best, format)],
    [COMPONENT.worldKills, number(totals.kills)],
    [COMPONENT.worldDeaths, number(totals.deaths)],
    [COMPONENT.worldBest, time(totals.best, format)],
  ]);
}

function read({ player }, own) {
  const sender = player.getPacketSender();
  sender.sendInterfaceScript(SCRIPT_MAINMODAL_OPEN, [-1, -1]);
  sender.sendInterface(cache().getInterfaceId(INTERFACE_NAME));
  for (const [component, text] of lines(player, own)) sender.sendString(text, uid(component));
  return true;
}

/** The board's Read option: the personal and world figures, in the interface the cache names. */
function openBoard(event) {
  // "Scoreboard" is also the Nightmare's, Araxxor's, Duke's... board: only this loc is ours.
  if (event.objectId !== cache().getLocId(SCOREBOARD_LOC)) return false;
  const { player } = event;
  return read(event, { kills: owner.kills(player), best: owner.best(player), format: owner.format });
}

function attach(api, own) {
  owner = own;
  api.persistAttribute(DEATHS_ATTRIBUTE, 0);
  // The loc carries a conditional option name (opcode 101): op 1 becomes nameless and is not drawn while
  // varbit 15449 (varp 5610 bit 4) reads 0..0. The hook is the loc's name, so it starts working the moment
  // something sets that flag.
  api.onObjectInteraction(SCOREBOARD_NAME, { Read: openBoard });
}

module.exports = {
  attach, killed, died, lines, read, INTERFACE_NAME, COMPONENT, DEATHS_ATTRIBUTE, SCOREBOARD_LOC, SCOREBOARD_NAME,
  /** Tests: keep the world records in `file`, from scratch. */
  _useFile(file) { FILE = file; world = null; },
};
