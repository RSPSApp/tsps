"use strict";
/**
 * Prying Times' quest journal, as live sends it (RSProx 3455 rev 235, the journal opened at stages 5, 10, 15, 20, 25
 * and 30). The OSRS Wiki has no transcript of it.
 * Ours: stage 5 shows its one recorded page (with Steve's task already in the captain's log) before he writes it too;
 * stage 25 shows its page until Steve is told, as it did once the crate was pried open; and no page was recorded after
 * the quest, so the completed journal strikes the recorded parts and leaves out the last part, whose struck words live
 * never showed; nor before it starts, so the not-started page (NOT_STARTED) keeps TSPS's earlier wording, rewrapped.
 */
const { page } = require("../JournalPage");

const NOT_STARTED = [
  "{I can start this quest by talking to ['Squawking' Steve Beanie{",
  "{in [The Pandemonium{ pub.",
  "",
  "{I need level 30 Smithing, level 12 Sailing and to have",
  "{completed [The Knight's Sword{.",
];

const COURIER = [
  "{I spoke to [Steve Beanie{ on [The Pandemonium{. He asked me to",
  "{collect a [Crate{ from [Port Sarim{ for him and bring it back to [The",
  "[Pandemonium{. I should consult my [Captain's Log{ for more",
  "{details.",
];
const COURIER_DONE = [
  "~I spoke to Steve Beanie on The Pandemonium. He asked me to",
  "~collect a Crate from Port Sarim for him and bring it back to The",
  "~Pandemonium.",
];
const DELIVERED = [
  "{I delivered the [Crate{ for [Steve{ as requested. I should let him",
  "{know it's arrived.",
];
const SPECIAL_KEY = [
  "{I delivered the [Crate{ for [Steve{ as requested. However, he",
  "{says we'll need a [Special Key{ created by a [Master Smith{ to",
  "{open it. I should see if [Thurgo{ at [Mudskipper Point{ can help",
  "{us.",
];
const SPECIAL_KEY_DONE = [
  "~I delivered the Crate for Steve as requested. However,",
  "~according to him, only a Special Key created by a Master",
  "~Smith would be able to open it.",
];
const CROWBAR = [
  "{I spoke with [Thurgo{ at [Mudskipper Point{ about the [Special Key{",
  "{and he helped me make a [Crowbar{. I should take this [Crowbar{",
  "{to [Steve{. If I lose it, I'll need to ask [Thurgo{ about making",
  "{another.",
];
const CROWBAR_DONE = [
  "~I spoke with Thurgo at Mudskipper Point about the Special Key",
  "~and he helped me make a Crowbar.",
];
const TEST = [
  "{I showed the [Crowbar{ to [Steve{. He seemed impressed, but he",
  "{wants me to test it before using it on his [Crate{. To do so, I",
  "{need to sail to the north west island of [The Pandemonium{,",
  "{find a [Crate of Drinks{ there and use the [Crowbar{ to open it.",
  "{Once I've done that, [Steve{ would also like me to sample the",
  "{contents of the [Crate of Drinks{.",
];
const TEST_DONE = [
  "~I showed the Crowbar to Steve. He seemed impressed, but he",
  "~asked me to test it before using it on his Crate. To do so, I",
  "~sailed to the north west island of The Pandemonium, found a",
  "~Crate of Drinks there and used the Crowbar to open it. Once",
  "~I'd done that, I sampled the contents of the Crate of Drinks.",
];
const OPEN_CRATE = [
  "{With the test complete, I can now use the [Crowbar{ to open",
  "{[Steve's Crate{ in [The Pandemonium{.",
];

/** Each stage's page (stages as PryingTimes.Quest.js keeps them), the highest reached first. */
const PAGES = [
  [35, [COURIER_DONE, SPECIAL_KEY_DONE, CROWBAR_DONE, TEST_DONE, "", "<col=ff0000>QUEST COMPLETE!"]],
  [30, [COURIER_DONE, SPECIAL_KEY_DONE, CROWBAR_DONE, TEST_DONE, OPEN_CRATE]],
  [25, [COURIER_DONE, SPECIAL_KEY_DONE, CROWBAR_DONE, TEST]],
  [20, [COURIER_DONE, SPECIAL_KEY_DONE, CROWBAR]],
  [15, [COURIER_DONE, SPECIAL_KEY]],
  [10, [COURIER_DONE, DELIVERED]],
  [5, [COURIER]],
];

/** The journal's lines at `stage`. */
function journalLines(stage) {
  const found = PAGES.find(([from]) => stage >= from);
  return page(...(found ? found[1] : [NOT_STARTED]));
}

module.exports = { journalLines };
