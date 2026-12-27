"use strict";
/**
 * Pandemonium's quest journal, as live sends it (RSProx rev 235: 3651 ticks 543, 730, 774, 1108 and 1352, and 3448
 * ticks 909, 971, 1017 and 1197; the journal opened at stages 10, 20, 22, 24, 30, 36 and 40). The OSRS Wiki has no
 * transcript of it.
 * Ours: a recorded page also stands for the unrecorded stages that share its step (8 with 10, 26 with 24, 32 with 30,
 * 34 and 38 with 36, 42 with 40). Stages 2-6, 12-18, 28 and 44 on were never recorded: they show the struck parts
 * live shows later, then TSPS's earlier wording for the step (rewrapped). From stage 46 on the pages leave out the
 * cargo part (collected at Port Sarim, delivered to The Pandemonium), whose struck words no recording shows; stage 44
 * says the cargo was delivered, and the completed page strikes the recorded parts.
 */
const { page } = require("../JournalPage");

const JOB_DONE = [
  "~I spoke to Will and Anne on the Port Sarim docks. They offered",
  "~me a role within their new salvaging business.",
];
const SAIL = [
  "{I spoke to [Will{ and [Anne{ on their [Boat{ and they asked me to",
  "{sail them to a spot east of the [Karamja Shipyard{ to gather",
  "{some salvage.",
];
const SAIL_DONE = [
  "~I joined Will and Anne on their Boat and sailed them to a spot",
  "~east of the Karamja Shipyard to gather some salvage.",
];
const SALVAGE_DONE = [
  "~I manned the Salvaging Hook on the Boat and used it to collect",
  "~a Cup and a Medallion. However, I was then betrayed by Will",
  "~and Anne. They took the Medallion and pushed me overboard,",
  "~but I washed up on a nearby Island. I explored this Island and",
  "~found it to be home to a bar called The Pandemonium.",
];
const STEVE = [
  "{I spoke to [Steve Beanie{, the bartender of [The Pandemonium{. I",
  "{learned from him that [Will{ and [Anne{ recently stole a [Map{ from",
  "{[The Pandemonium{ and it was that [Map{ that led them to the",
  "{[Medallion{. [Steve{ suggested I discuss the [Map{ with its",
  "{previous owner, [Ribs{, a regular at [The Pandemonium{.",
];
const STEVE_DONE = [
  "~I spoke to Steve Beanie, the bartender of The Pandemonium. I",
  "~learned from him that Will and Anne recently stole a Map from",
  "~The Pandemonium and it was that Map that led them to the",
  "~Medallion.",
];
const RIBS = [
  "{At [Steve's{ suggestion, I spoke with [Ribs{, the previous owner",
  "{of the [Map{ and a regular at [The Pandemonium{. He believed the",
  "{[Medallion{ taken by [Will{ and [Anne{ to be cursed, and suggested",
  "{I might want to try and hunt them down. I should discuss this",
  "{with [Steve{.",
];
const RIBS_DONE = [
  "~At Steve's suggestion, I spoke with Ribs, the previous owner",
  "~of the Map and a regular at The Pandemonium. He believed the",
  "~Medallion taken by Will and Anne to be cursed, and suggested",
  "~I might want to try and hunt them down.",
];
const BOAT = [
  "{I spoke to [Steve{ about hunting down [Will{ and [Anne{. He told me",
  "{I'd need a [Boat{ of my own and directed me to [Junior Jim{ on",
  "{the docks of [The Pandemonium{.",
];
const BOAT_DONE = [
  "~I spoke to Steve about hunting down Will and Anne. He told me",
  "~I'd need a Boat of my own and directed me to Junior Jim on",
  "~the docks of The Pandemonium.",
];
const RAFT = [
  "{I spoke to [Junior Jim{ and traded the [Cup{ I found in exchange",
  "{for a [Raft{. He then helped me build myself a [Cargo Hold{ on my",
  "{new [Raft{. With that done, I should speak to him again about",
  "{heading out to sea.",
];
const RAFT_DONE = [
  "~I spoke to Junior Jim and traded the Cup I found in exchange",
  "~for a Raft. He then helped me build myself a Cargo Hold on my",
  "~new Raft. He also gave me a Captain's Log to track my",
  "~adventures out at sea with.",
];
const CARGO = [
  "{For my first adventure on my new [Raft{, [Junior Jim{ suggested",
  "{I pick up some [Cargo{ from [Port Sarim{ for him. I should sail",
  "{there and collect the [Cargo{. [Jim{ said the [Port Master{ there",
  "{would be able to help me if needed.",
];
const CARGO_COLLECTED = [
  "{For my first adventure on my new [Raft{, [Junior Jim{ suggested",
  "{I pick up some [Cargo{ from [Port Sarim{ for him. I sailed there",
  "{and collected the [Cargo{. I should now deliver it to the [Port",
  "[Master{ on [The Pandemonium{.",
];

const TO_STEVE = [JOB_DONE, SAIL_DONE, SALVAGE_DONE, STEVE_DONE, RIBS_DONE, BOAT_DONE];
const TO_JIM = [...TO_STEVE, RAFT_DONE];

/** Each stage's page (stages as Pandemonium.Quest.js keeps them), the highest reached first. */
const PAGES = [
  [50, [...TO_JIM, "", "<col=ff0000>QUEST COMPLETE!"]],
  [46, [...TO_JIM, "", "{I should now check back in with [Steve{ and see if he has an", "{update on Will and Anne."]],
  [44, [...TO_JIM, "", "{I delivered Jim's Cargo to The Pandemonium. I should let [Jim{", "{know."]],
  [40, [...TO_JIM, CARGO_COLLECTED]],
  [34, [...TO_JIM, CARGO]],
  [30, [...TO_STEVE, RAFT]],
  [28, [...TO_STEVE, "", "{I traded the Cup I found in exchange for a Raft. I should", "{gather a [hammer{ and a [saw{, board my Raft and build a", "[Cargo Hold{."]],
  [24, [JOB_DONE, SAIL_DONE, SALVAGE_DONE, STEVE_DONE, RIBS_DONE, BOAT]],
  [22, [JOB_DONE, SAIL_DONE, SALVAGE_DONE, STEVE_DONE, RIBS]],
  [20, [JOB_DONE, SAIL_DONE, SALVAGE_DONE, STEVE]],
  [16, [JOB_DONE, SAIL_DONE, SALVAGE_DONE, "", "{I should discuss my situation with [Steve Beanie{."]],
  [12, [JOB_DONE, SAIL_DONE, "", "{I should man the [Salvaging Hook{ when ready."]],
  [8, [JOB_DONE, SAIL]],
  [2, [JOB_DONE, "", "{I should let them know when I'm ready to board the Boat."]],
];

const NOT_STARTED = [
  "{I can start this quest by talking to [Will{ and [Anne{ on the",
  "{docks of [Port Sarim{.",
];

/** The journal's lines at `stage`. */
function journalLines(stage) {
  const found = PAGES.find(([from]) => stage >= from);
  return page(...(found ? found[1] : [NOT_STARTED]));
}

module.exports = { journalLines };
