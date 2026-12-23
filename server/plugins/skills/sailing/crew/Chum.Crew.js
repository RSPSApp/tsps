// A crewmate on a chum station (rsprox 907 ticks 1505, 2696, 3881 and 3885; videos in
// docs/deep-sea-trawling.md): they bait each shoal nearby for the captain, once until it next stops,
// with an offcut from the hold that the shoal takes. A shoal they meet on its way they bait at once.
const common = require("./Common.Crew");
const trawling = require("../trawling/Common.Trawling");
const chum = require("../trawling/Chum.Trawling");
const { BLUE, coloured } = require("../trawling/Lines.Trawling");
const shoals = require("../trawling/Shoals.Trawling");

/** `crew_facility` of chum stations (table 176). */
const CREW_FACILITY_CHUM = 9;
/** They ask for offcuts every 11 ticks by a shoal (video w-AbsPku-TM, 56.1 s to 168.3 s). */
const ASK_TICKS = 11;
const NO_OFFCUTS = "Your crewmate on the chum station can't find any offcuts in the cargo hold.";
const NO_OFFCUTS_SAID = "I can't find any offcuts in the cargo hold.";
/** Video jQSgW57nehw, 749 s. */
const BAITED_SAID = "Urgh, the smell is atrocious!";
/** Ours: how often one with a line for the station says it, a tick by a shoal, as at a hook a roll. */
const CHATTER_CHANCE = 1 / 360;
const WORDLESS = "ghost_jenkins";

/** Everyone at a chum station, by their NPC. */
const workers = new Map();

/** A line over a crewmate's head; Jenkins only ever woos. */
function say({ npc, crew }, text) {
  if (crew.key === WORDLESS) require("./Lines.Crew").say(npc, crew, "idle");
  else npc.forceChat(text);
}

function workStation(npc, worker) {
  if (npc.isRegistered?.() === false) {
    workers.delete(npc);
    return;
  }
  const { player, boat, owned, member } = worker;
  const station = chum.stationOn(boat);
  // On the tick the shoal comes into reach, as their nets' first pull (907 tick 3881).
  const shoal = station && shoals.inReach(boat, station.loc, true);
  // A shoal that stops is baited on the tick after (907 ticks 1505 and 3885).
  if (!shoal || shoal.at.elapsed === 0) return;
  if (Math.random() < CHATTER_CHANCE) require("./Lines.Crew").say(member.npc, member.crew, "chum");
  // The captain's levels count, as they do for a net their crew works.
  if (shoal.baited.has(player) || chum.refusal(player, owned, station)) return;
  const taken = chum.takeOffcut(chum.baitsFor(station, shoal), (itemId) => chum.takeFromHold(player, owned, itemId));
  if (taken) {
    chum.spread(member.npc, boat, station);
    shoal.baited.add(player);
    player.sendMessage(coloured(BLUE, `${member.crew.name} has baited a nearby ${shoal.kind.name} shoal with some ${chum.NAMES[taken]}.`));
    say(member, BAITED_SAID);
    return;
  }
  const now = trawling.clock();
  if (now - worker.lastAsked < ASK_TICKS) return;
  worker.lastAsked = now;
  player.sendMessage(NO_OFFCUTS);
  say(member, NO_OFFCUTS_SAID);
}

/** Every tick, once boats and shoals have moved. */
function tick() {
  trawling.eachSession("a crewmate's chum station", workers, workStation);
}

/** Works the boat's chum station until the job stops. */
function work(player, boat, owned, member) {
  const worker = { player, boat, owned, member, lastAsked: -Infinity };
  workers.set(member.npc, worker);
  return {
    stop: () => {
      if (workers.get(member.npc) === worker) workers.delete(member.npc);
    },
  };
}

function attach(api) {
  common.init(api);
}

module.exports = attach;
module.exports.work = work;
module.exports.tick = tick;
module.exports.CREW_FACILITY_CHUM = CREW_FACILITY_CHUM;
