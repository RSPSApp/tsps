/**
 * Troubled Tortugans journal, lines as live wrote them (RSProx 235/3456; pages at stages
 * 2, 8, 14, 22, 32 and 34). No page was recorded from stage 36 on: those words are the Wiki's
 * (Transcript:Troubled_Tortugans/Journal, rev 15236586), broken where live breaks a line (the
 * journal's p12_full font at 350px, which gives every recorded line here). Ours: which of their
 * words are highlighted, after the recorded pages' (names and places).
 */
const NAVY = "<col=000080>";

const navy = (lines) => lines.map((line) => NAVY + line);
const struck = (lines) => lines.map((line) => `<str>${line}`);
const plain = (line) => line.replace(/<col=[0-9a-f]{6}>/g, "");
const done = (lines) => struck(lines.map(plain));
const red = (text) => `<col=800000>${text}${NAVY}`;

const NOT_STARTED = [
  "I can start this quest by talking to an <col=800000>Injured Tortugan</col> on a",
  "<col=800000>Remote Island</col> in the Unquiet Ocean.",
  "",
  "I need completion of <col=800000>Pandemonium</col> and level 51 Slayer,",
  "48 Construction, 45 Sailing, 45 Hunter, 40 Woodcutting and",
  "34 Crafting.",
];

// Each part: the lines while it is current, and the crossed-out lines once it is behind.
const MEETING = {
  current: navy([
    `I encountered an ${red("Injured Tortugan")} on a ${red("Remote Island")} in the`,
    `${red("Unquiet Ocean")}. Despite her initial reluctance, I convinced her`,
    "to let me help with her injury. She suggested I gather some",
    `${red("Seaweed")} and a ${red("Palm Leaf")} on the ${red("Island")} and use them to make`,
    `her some ${red("Bandages")}.`,
  ]),
  done: done([
    "I encountered an Injured Tortugan on a Remote Island in the",
    "Unquiet Ocean. Despite her initial reluctance, I convinced her",
    "to let me help with her injury.",
  ]),
};
const BANDAGES = {
  current: navy([
    `I gathered some ${red("Seaweed")} and a ${red("Palm Leaf")} and used them to`,
    `make some ${red("Bandages")} for the ${red("Injured Tortugan")}. She thanked`,
    `me before introducing herself as ${red("Floopa")}. I suggested she get`,
    "more help with her injury and she asked me to take her to the",
    `${red("Great Conch")}. ${red("Floopa")} will join me on my ${red("Boat")} when ready.`,
  ]),
  done: done([
    "I gathered some Seaweed and a Palm Leaf and used them to",
    "make some Bandages for the Injured Tortugan. She thanked",
    "me before introducing herself as Floopa. I suggested she get",
    "more help with her injury and she asked me to take her to the",
    "Great Conch.",
  ]),
};
const ARRIVAL = {
  current: navy([
    `I used my ${red("Boat")} to take ${red("Floopa")} to the ${red("Great Conch")}. We arrived`,
    `there and docked at the ${red("Summer Shore")}, where we were met by`,
    `${red("Elder Korel")}. He sent ${red("Floopa")} to see ${red("Elder Raley")} for healing and`,
    "gave me permission to remain on the island. I should head",
    `over to ${red("Elder Raley's")} home in the south east corner of the`,
    `${red("Summer Shore")} and see how ${red("Floopa's")} doing.`,
  ]),
  done: done([
    "I used my Boat to take Floopa to the Great Conch. We arrived",
    "there and docked at the Summer Shore, where we were met by",
    "Elder Korel. He sent Floopa to see Elder Raley for healing and",
    "gave me permission to remain on the island.",
  ]),
};
const HOUSE_LINES = [
  "I checked in with Floopa in Raley's home in the south east",
  "corner of the Summer Shore. Raley got to work on helping her,",
  "but he mentioned also needing to do some repair work due to",
  "a recent attack on the town by a Gryphon.",
];
const HOUSE = { current: navy(HOUSE_LINES), done: done(HOUSE_LINES) };

const REPAIRED = navy([
  `I helped ${red("Raley")} by repairing some damage around town caused`,
  `by the ${red("Gryphon")}. I asked if he needed any further help and he`,
  `suggested I track down the ${red("Gryphon")} itself. I should be able to`,
  "pick up its trail somewhere in the middle of town.",
]);
const LAIR_LINES = [
  `I helped ${red("Raley")} by repairing some damage around town caused`,
  `by the ${red("Gryphon")} attack. I asked if he needed any further help`,
  `and he suggested I track down the ${red("Gryphon")} itself. I picked up`,
  `a trail in the middle of town and followed it to the ${red("Gryphon's")}`,
];
const LAIR_CURRENT = navy([
  ...LAIR_LINES,
  `lair. I then went inside and dealt with the ${red("Gryphon")}. I should`,
  `return to ${red("Raley")} and let him know.`,
]);
const LAIR_DONE = done([
  ...LAIR_LINES,
  "lair. I then went inside and dealt with the Gryphon.",
]);

const PEARL_NEWS = [
  `I returned to ${red("Raley")} after dealing with the ${red("Gryphon")}, but upon`,
  `arrival I found ${red("Korel")} telling ${red("Raley")} and ${red("Floopa")} about another`,
  `${red("Gryphon")} attacking the ${red("Little Pearl")}, the island where the`,
  `tortugans lay their eggs. I offered to help and ${red("Korel")} directed`,
];
const PEARL_WITH_SHIELD = [`me to sail to the ${red("Little Pearl")} south of the ${red("Great Conch")}.`];
const PEARL_NEEDS_SHIELD = [
  `me to sail to the ${red("Little Pearl")} south of the ${red("Great Conch")}. Before`,
  `doing so, I should make sure I pick up a ${red("Shield")} from ${red("Elder Blunn")}`,
  `in the ${red("Market")} on the ${red("Great Conch")} to help me defend against`,
  `the ${red("Gryphon")}.`,
];

const UPON_ARRIVAL = [
  `me to sail to the ${red("Little Pearl")} south of the ${red("Great Conch")}. Upon`,
  `arrival, I saw a ${red("Strange Ship")} with ${red("Red Sails")} sailing away from`,
  "the island. However, before I can worry about that, I'll need to",
];
const ARRIVED_WITH_SHIELD = navy([...PEARL_NEWS, ...UPON_ARRIVAL, `help deal with the ${red("Gryphon")}.`]);
const ARRIVED_NEEDS_SHIELD = [
  ...navy([
    ...PEARL_NEWS,
    ...UPON_ARRIVAL,
    `help deal with the ${red("Gryphon")}. To do so, I should make sure I have`,
    `a suitable ${red("Shield")} from ${red("Elder Blunn")} in the ${red("Market")} on the <col=800000>Great`,
  ]),
  `<col=800000>Conch${NAVY} to help defend me.`,
];
const PEARL_DONE = struck([
  "I returned to Raley after dealing with the Gryphon, but upon",
  "arrival I found Korel telling Raley and Floopa about another",
  "Gryphon attack on the Little Pearl, the island where the",
  "tortugans lay their eggs. I offered to help and Korel directed",
  "me to sail to the Little Pearl south of the Great Conch. Upon",
  "arrival, I saw a Strange Ship with Red Sails sailing away from",
  "the island.",
]);

const KOREL_AFTER_FIGHT = navy([
  `I helped ${red("Korel")} kill the ${red("Gryphon")} on the ${red("Little Pearl")}. I should talk`,
  `to him about the ${red("Strange Ship")} I saw.`,
]);
const RETURN_HOME = navy([
  `I helped ${red("Korel")} kill the ${red("Gryphon")} on the ${red("Little Pearl")}. I then spoke`,
  `to him about the ${red("Strange Ship")} I saw. He was concerned, noting`,
  `that the ${red("Little Pearl")} had never been attacked by gryphons`,
  `before. He suggested I return to the ${red("Great Conch")} to let ${red("Raley")}`,
  `and ${red("Floopa")} know.`,
]);
const KOREL_DONE = struck([
  "I helped Korel kill the Gryphon on the Little Pearl. I then spoke",
  "to him about the Strange Ship I saw. He was concerned, noting",
  "that the Little Pearl had never been attacked by gryphons",
  "before.",
]);

const COMPLETE_TAIL = struck([
  "I returned to the Great Conch and discussed the Strange Ship",
  "I saw. Floopa seemed especially concerned, but said she",
  "needed time to heal before properly considering the meaning",
  "of it. Raley thanked me for all my help and suggested I return",
  "later after giving Floopa time to heal.",
]);

/** The journal for `stage`; `shieldTaken` drops the reminder to collect Blunn's shield. */
function journalLines(stage, shieldTaken) {
  if (stage < 2) return NOT_STARTED;
  if (stage < 8) return MEETING.current;
  const lines = [...MEETING.done];
  if (stage < 14) return [...lines, ...BANDAGES.current];
  lines.push(...BANDAGES.done);
  if (stage < 16) return [...lines, ...ARRIVAL.current];
  lines.push(...ARRIVAL.done);
  if (stage < 22) return [...lines, ...HOUSE.current];
  lines.push(...HOUSE.done);
  if (stage < 32) return [...lines, ...REPAIRED];
  if (stage < 34) return [...lines, ...LAIR_CURRENT];
  lines.push(...LAIR_DONE);
  if (stage < 36) {
    return [...lines, ...navy([...PEARL_NEWS, ...(shieldTaken ? PEARL_WITH_SHIELD : PEARL_NEEDS_SHIELD)])];
  }
  if (stage < 40) return [...lines, ...(shieldTaken ? ARRIVED_WITH_SHIELD : ARRIVED_NEEDS_SHIELD)];
  lines.push(...PEARL_DONE);
  if (stage < 42) return [...lines, ...KOREL_AFTER_FIGHT];
  if (stage < 44) return [...lines, ...RETURN_HOME];
  // The recorded completions (Goblin Diplomacy, Waterfall Quest) end on this line, with no closing tag.
  return [...lines, ...KOREL_DONE, ...COMPLETE_TAIL, "", "<col=ff0000>QUEST COMPLETE!"];
}

module.exports = { journalLines };
