// Run after `yarn build`: node --test tests/troubled-tortugans-journal.test.cjs
//
// Troubled Tortugans' journal: the parts rsprox 235/3456 sends at stages 34 (both shield states), and the Wiki's
// words (Transcript:Troubled_Tortugans/Journal) from stage 36 on, read off the real openJournal's strings.
// The between-a-rock harness boots the real plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const NAVY = "<col=000080>";
const RED = "<col=800000>";
const DONE_34 = [
  "<str>I encountered an Injured Tortugan on a Remote Island in the",
  "<str>Unquiet Ocean. Despite her initial reluctance, I convinced her",
  "<str>to let me help with her injury.",
  "<str>I gathered some Seaweed and a Palm Leaf and used them to",
  "<str>make some Bandages for the Injured Tortugan. She thanked",
  "<str>me before introducing herself as Floopa. I suggested she get",
  "<str>more help with her injury and she asked me to take her to the",
  "<str>Great Conch.",
  "<str>I used my Boat to take Floopa to the Great Conch. We arrived",
  "<str>there and docked at the Summer Shore, where we were met by",
  "<str>Elder Korel. He sent Floopa to see Elder Raley for healing and",
  "<str>gave me permission to remain on the island.",
  "<str>I checked in with Floopa in Raley's home in the south east",
  "<str>corner of the Summer Shore. Raley got to work on helping her,",
  "<str>but he mentioned also needing to do some repair work due to",
  "<str>a recent attack on the town by a Gryphon.",
  "<str>I helped Raley by repairing some damage around town caused",
  "<str>by the Gryphon attack. I asked if he needed any further help",
  "<str>and he suggested I track down the Gryphon itself. I picked up",
  "<str>a trail in the middle of town and followed it to the Gryphon's",
  "<str>lair. I then went inside and dealt with the Gryphon.",
];
const NEWS = [
  `${NAVY}I returned to ${RED}Raley${NAVY} after dealing with the ${RED}Gryphon${NAVY}, but upon`,
  `${NAVY}arrival I found ${RED}Korel${NAVY} telling ${RED}Raley${NAVY} and ${RED}Floopa${NAVY} about another`,
  `${NAVY}${RED}Gryphon${NAVY} attacking the ${RED}Little Pearl${NAVY}, the island where the`,
  `${NAVY}tortugans lay their eggs. I offered to help and ${RED}Korel${NAVY} directed`,
];

const quest = () => QuestRuntime.questNamed("Troubled Tortugans");
const FREE_SHIELD = "troubled-tortugans:free-shield";

before(async () => {
  await H.boot();
  H.core.RegionManager.loadMapFiles(3167, 2476);
});
after(H.shutdown);

function journal(f) {
  const strings = [];
  const sender = f.player.getPacketSender();
  const original = sender.sendString.bind(sender);
  sender.sendString = (text, uid) => { if (uid >>> 16 === 119) strings.push(text); return original(text, uid); };
  QuestRuntime.openJournal(f.player, quest());
  sender.sendString = original;
  assert.equal(strings[0], "<col=7f0000>Troubled Tortugans</col>");
  return strings.slice(1);
}

test("the recorded stage 34 page, with and without Blunn's shield", (t) => {
  const f = H.actor(t, { at: [3167, 2476, 0] });
  quest().setStage(f.player, 34);
  assert.deepEqual(journal(f), [...DONE_34, ...NEWS,
    `${NAVY}me to sail to the ${RED}Little Pearl${NAVY} south of the ${RED}Great Conch${NAVY}. Before`,
    `${NAVY}doing so, I should make sure I pick up a ${RED}Shield${NAVY} from ${RED}Elder Blunn${NAVY}`,
    `${NAVY}in the ${RED}Market${NAVY} on the ${RED}Great Conch${NAVY} to help me defend against`,
    `${NAVY}the ${RED}Gryphon${NAVY}.`], "no shield yet");
  f.player.setAttribute(FREE_SHIELD, 2);
  assert.deepEqual(journal(f), [...DONE_34, ...NEWS,
    `${NAVY}me to sail to the ${RED}Little Pearl${NAVY} south of the ${RED}Great Conch${NAVY}.`], "shield given");
});

test("from the Little Pearl on, the Wiki's words, breaks where live breaks them", (t) => {
  const f = H.actor(t, { at: [3167, 2476, 0] });
  const arrival = [
    `${NAVY}me to sail to the ${RED}Little Pearl${NAVY} south of the ${RED}Great Conch${NAVY}. Upon`,
    `${NAVY}arrival, I saw a ${RED}Strange Ship${NAVY} with ${RED}Red Sails${NAVY} sailing away from`,
    `${NAVY}the island. However, before I can worry about that, I'll need to`,
    `${NAVY}help deal with the ${RED}Gryphon${NAVY}.`,
  ];
  quest().setStage(f.player, 36);
  f.player.setAttribute(FREE_SHIELD, 2);
  assert.deepEqual(journal(f), [...DONE_34, ...NEWS, ...arrival], "arrived, shield given");
  f.player.setAttribute(FREE_SHIELD, 0);
  assert.deepEqual(journal(f), [...DONE_34, ...NEWS, ...arrival.slice(0, 3),
    `${NAVY}help deal with the ${RED}Gryphon${NAVY}. To do so, I should make sure I have`,
    `${NAVY}a suitable ${RED}Shield${NAVY} from ${RED}Elder Blunn${NAVY} in the ${RED}Market${NAVY} on the ${RED}Great`,
    `${RED}Conch${NAVY} to help defend me.`], "arrived, no shield yet");

  const pearlDone = [
    "<str>I returned to Raley after dealing with the Gryphon, but upon",
    "<str>arrival I found Korel telling Raley and Floopa about another",
    "<str>Gryphon attack on the Little Pearl, the island where the",
    "<str>tortugans lay their eggs. I offered to help and Korel directed",
    "<str>me to sail to the Little Pearl south of the Great Conch. Upon",
    "<str>arrival, I saw a Strange Ship with Red Sails sailing away from",
    "<str>the island.",
  ];
  quest().setStage(f.player, 40);
  assert.deepEqual(journal(f), [...DONE_34, ...pearlDone,
    `${NAVY}I helped ${RED}Korel${NAVY} kill the ${RED}Gryphon${NAVY} on the ${RED}Little Pearl${NAVY}. I should talk`,
    `${NAVY}to him about the ${RED}Strange Ship${NAVY} I saw.`], "Shellbane dead");
  quest().setStage(f.player, 42);
  assert.deepEqual(journal(f), [...DONE_34, ...pearlDone,
    `${NAVY}I helped ${RED}Korel${NAVY} kill the ${RED}Gryphon${NAVY} on the ${RED}Little Pearl${NAVY}. I then spoke`,
    `${NAVY}to him about the ${RED}Strange Ship${NAVY} I saw. He was concerned, noting`,
    `${NAVY}that the ${RED}Little Pearl${NAVY} had never been attacked by gryphons`,
    `${NAVY}before. He suggested I return to the ${RED}Great Conch${NAVY} to let ${RED}Raley${NAVY}`,
    `${NAVY}and ${RED}Floopa${NAVY} know.`], "Korel told");
  quest().setStage(f.player, 44);
  assert.deepEqual(journal(f), [...DONE_34, ...pearlDone,
    "<str>I helped Korel kill the Gryphon on the Little Pearl. I then spoke",
    "<str>to him about the Strange Ship I saw. He was concerned, noting",
    "<str>that the Little Pearl had never been attacked by gryphons",
    "<str>before.",
    "<str>I returned to the Great Conch and discussed the Strange Ship",
    "<str>I saw. Floopa seemed especially concerned, but said she",
    "<str>needed time to heal before properly considering the meaning",
    "<str>of it. Raley thanked me for all my help and suggested I return",
    "<str>later after giving Floopa time to heal.",
    "",
    "<col=ff0000>QUEST COMPLETE!"], "complete");
});
