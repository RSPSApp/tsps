"use strict";

/**
 * Defender of Varrock: the quest journal (interface 119) as live writes it.
 *
 * Every page is the user's revision 243 recording of the journal, opened at stages 4, 6, 18,
 * 32, 34, 36, 38, 40 and 46-48 (ticks 206-4109). Live highlights with @qj_highlight@, which
 * tsps does not render, so the highlights are written as <col=800000>, as the other quest
 * journals here are. The recording never opened the journal between 20 and 31; those pages are
 * built from the same captured paragraphs, with the struck/unstruck split inferred from the
 * stage. The candidate checklist strikes a name once the shield has been passed to them.
 */

const PAGES = {
  4: [
    "I spoke to <col=800000>Elias White</col> in the <col=800000>Jolly Boar Inn</col> north east of",
    "<col=800000>Varrock</col>. He told me that a patron of the <col=800000>Inn</col> claimed to have",
    "seen some <col=800000>Zombies</col> nearby. I offered to help investigate this.",
    "<col=800000>Elias</col> thinks we might be able to pick up their trail outside the",
    "<col=800000>Inn</col>."
  ],
  6: [
    "I spoke to <col=800000>Elias White</col> in the <col=800000>Jolly Boar Inn</col> north east of",
    "<col=800000>Varrock</col>. He told me that a patron of the <col=800000>Inn</col> claimed to have",
    "seen some <col=800000>Zombies</col> nearby. I offered to help investigate this",
    "and soon found the trail left by the <col=800000>Zombies</col> outside the <col=800000>Inn</col>. I",
    "should follow this trail with <col=800000>Elias</col> and see where it leads."
  ],
  18: [
    "<str>I spoke to Elias White in the Jolly Boar Inn north east of</str>",
    "<str>Varrock. He told me that a patron of the Inn claimed to have</str>",
    "<str>seen some Zombies nearby. I offered to help investigate this</str>",
    "<str>and soon found the trail left by the Zombies.</str>",
    "<str>Elias and I followed the trail left by the Zombies to a Trapdoor</str>",
    "<str>in Silvarea.</str>",
    "<col=800000>Elias</col> and I climbed through the <col=800000>Trapdoor</col> and found ourselves",
    "in a <col=800000>Mysterious Dungeon</col>. While exploring, we saw <col=800000>Zemouregal</col>,",
    "a <col=800000>Mahjarrat Necromancer</col>. We spied on <col=800000>Zemouregal</col> and saw",
    "him speaking to <col=800000>Arrav</col>, a long-dead hero from the <col=800000>Fourth Age</col>",
    "who had been reanimated by <col=800000>Zemouregal</col>. <col=800000>Elias</col> departed to",
    "warn <col=800000>Varrock</col> about this. I should keep exploring the <col=800000>Dungeon</col>."
  ],
  32: [
    "<str>I spoke to Elias White in the Jolly Boar Inn north east of</str>",
    "<str>Varrock. He told me that a patron of the Inn claimed to have</str>",
    "<str>seen some Zombies nearby. I offered to help investigate this</str>",
    "<str>and soon found the trail left by the Zombies.</str>",
    "<str>Elias and I followed the trail left by the Zombies to a Trapdoor</str>",
    "<str>in Silvarea.</str>",
    "<str>Elias and I climbed through the Trapdoor and found ourselves</str>",
    "<str>in a Mysterious Dungeon. While exploring, we saw Zemouregal,</str>",
    "<str>a Mahjarrat Necromancer. We spied on Zemouregal and saw</str>",
    "<str>him speaking to Arrav, a long-dead hero from the Fourth Age</str>",
    "<str>who had been reanimated by Zemouregal. Elias departed to</str>",
    "<str>warn Varrock about this.</str>",
    "<str>I continued exploring the Dungeon and encountered Arrav.</str>",
    "<str>However, rather than attacking, he spoke to me. He revealed</str>",
    "<str>his mind to still be intact and that he had been trying to resist</str>",
    "<str>Zemouregal's control. While speaking to me, he mentioned his</str>",
    "<str>Heart, but was called away by Zemouregal before he could say</str>",
    "<str>more.</str>",
    "<str>I continued exploring and saw Zemouregal preparing an army</str>",
    "<str>to attack Varrock.</str>",
    "I travelled to <col=800000>Varrock Palace</col> and reported my discoveries to",
    "<col=800000>Elias</col> and <col=800000>Captain Rovin</col>. <col=800000>Elias</col> suggested we might be able to",
    "defeat the <col=800000>Zombie Army</col> using the <col=800000>Shield of Arrav</col>. However,",
    "to do so, I'll need to find out how to use it. <col=800000>Elias</col> and <col=800000>Captain</col>",
    "<col=800000>Rovin</col> asked me to head to the <col=800000>Ruins of Camdozaal</col> beneath",
    "<col=800000>Ice Mountain</col> to learn more about the <col=800000>Shield</col> from its creators,",
    "the <col=800000>Imcando Dwarves</col>."
  ],
  34: [
    "<str>I spoke to Elias White in the Jolly Boar Inn north east of</str>",
    "<str>Varrock. He told me that a patron of the Inn claimed to have</str>",
    "<str>seen some Zombies nearby. I offered to help investigate this</str>",
    "<str>and soon found the trail left by the Zombies.</str>",
    "<str>Elias and I followed the trail left by the Zombies to a Trapdoor</str>",
    "<str>in Silvarea.</str>",
    "<str>Elias and I climbed through the Trapdoor and found ourselves</str>",
    "<str>in a Mysterious Dungeon. While exploring, we saw Zemouregal,</str>",
    "<str>a Mahjarrat Necromancer. We spied on Zemouregal and saw</str>",
    "<str>him speaking to Arrav, a long-dead hero from the Fourth Age</str>",
    "<str>who had been reanimated by Zemouregal. Elias departed to</str>",
    "<str>warn Varrock about this.</str>",
    "<str>I continued exploring the Dungeon and encountered Arrav.</str>",
    "<str>However, rather than attacking, he spoke to me. He revealed</str>",
    "<str>his mind to still be intact and that he had been trying to resist</str>",
    "<str>Zemouregal's control. While speaking to me, he mentioned his</str>",
    "<str>Heart, but was called away by Zemouregal before he could say</str>",
    "<str>more.</str>",
    "<str>I continued exploring and saw Zemouregal preparing an army</str>",
    "<str>to attack Varrock.</str>",
    "<str>I travelled to Varrock Palace and reported my discoveries to</str>",
    "<str>Elias and Captain Rovin. Elias suggested we might be able to</str>",
    "<str>defeat the Zombie Army using the Shield of Arrav. Elias and</str>",
    "<str>Captain Rovin asked me to head to the Ruins of Camdozaal</str>",
    "<str>beneath Ice Mountain to learn more about the Shield from its</str>",
    "<str>creators, the Imcando Dwarves.</str>",
    "I travelled to the <col=800000>Ruins of Camdozaal</col> and spoke with <col=800000>Ramarno</col>,",
    "the last of the <col=800000>Imcando Dwarves</col> there. He told me that the",
    "<col=800000>Sacred Forge</col> could give me access to something called the",
    "<col=800000>Dream Theatre</col>, where I might be able to learn more about the",
    "<col=800000>Shield of Arrav</col>. However, I'll first need to power the <col=800000>Forge</col>",
    "with <col=800000>Imbued Barronite</col>."
  ],
  36: [
    "<str>I spoke to Elias White in the Jolly Boar Inn north east of</str>",
    "<str>Varrock. He told me that a patron of the Inn claimed to have</str>",
    "<str>seen some Zombies nearby. I offered to help investigate this</str>",
    "<str>and soon found the trail left by the Zombies.</str>",
    "<str>Elias and I followed the trail left by the Zombies to a Trapdoor</str>",
    "<str>in Silvarea.</str>",
    "<str>Elias and I climbed through the Trapdoor and found ourselves</str>",
    "<str>in a Mysterious Dungeon. While exploring, we saw Zemouregal,</str>",
    "<str>a Mahjarrat Necromancer. We spied on Zemouregal and saw</str>",
    "<str>him speaking to Arrav, a long-dead hero from the Fourth Age</str>",
    "<str>who had been reanimated by Zemouregal. Elias departed to</str>",
    "<str>warn Varrock about this.</str>",
    "<str>I continued exploring the Dungeon and encountered Arrav.</str>",
    "<str>However, rather than attacking, he spoke to me. He revealed</str>",
    "<str>his mind to still be intact and that he had been trying to resist</str>",
    "<str>Zemouregal's control. While speaking to me, he mentioned his</str>",
    "<str>Heart, but was called away by Zemouregal before he could say</str>",
    "<str>more.</str>",
    "<str>I continued exploring and saw Zemouregal preparing an army</str>",
    "<str>to attack Varrock.</str>",
    "<str>I travelled to Varrock Palace and reported my discoveries to</str>",
    "<str>Elias and Captain Rovin. Elias suggested we might be able to</str>",
    "<str>defeat the Zombie Army using the Shield of Arrav. Elias and</str>",
    "<str>Captain Rovin asked me to head to the Ruins of Camdozaal</str>",
    "<str>beneath Ice Mountain to learn more about the Shield from its</str>",
    "<str>creators, the Imcando Dwarves.</str>",
    "<str>I travelled to the Ruins of Camdozaal and spoke with Ramarno,</str>",
    "<str>the last of the Imcando Dwarves there. He told me that the</str>",
    "<str>Sacred Forge would give me access to something called the</str>",
    "<str>Dream Theatre, where I'd be able to learn more about the</str>",
    "<str>Shield.</str>",
    "I used the <col=800000>Sacred Forge</col> to access the <col=800000>Dream Theatre</col> and was",
    "able to directly talk to <col=800000>Arrav</col> from within. He told me that the",
    "<col=800000>Shield of Arrav</col> is only usable by a direct descendant of",
    "<col=800000>Varrock's</col> original founder. I should return to <col=800000>Varrock</col> and tell",
    "<col=800000>Elias</col> and <col=800000>Captain Rovin</col> about this."
  ],
  38: [
    "<str>I spoke to Elias White in the Jolly Boar Inn north east of</str>",
    "<str>Varrock. He told me that a patron of the Inn claimed to have</str>",
    "<str>seen some Zombies nearby. I offered to help investigate this</str>",
    "<str>and soon found the trail left by the Zombies.</str>",
    "<str>Elias and I followed the trail left by the Zombies to a Trapdoor</str>",
    "<str>in Silvarea.</str>",
    "<str>Elias and I climbed through the Trapdoor and found ourselves</str>",
    "<str>in a Mysterious Dungeon. While exploring, we saw Zemouregal,</str>",
    "<str>a Mahjarrat Necromancer. We spied on Zemouregal and saw</str>",
    "<str>him speaking to Arrav, a long-dead hero from the Fourth Age</str>",
    "<str>who had been reanimated by Zemouregal. Elias departed to</str>",
    "<str>warn Varrock about this.</str>",
    "<str>I continued exploring the Dungeon and encountered Arrav.</str>",
    "<str>However, rather than attacking, he spoke to me. He revealed</str>",
    "<str>his mind to still be intact and that he had been trying to resist</str>",
    "<str>Zemouregal's control. While speaking to me, he mentioned his</str>",
    "<str>Heart, but was called away by Zemouregal before he could say</str>",
    "<str>more.</str>",
    "<str>I continued exploring and saw Zemouregal preparing an army</str>",
    "<str>to attack Varrock.</str>",
    "<str>I travelled to Varrock Palace and reported my discoveries to</str>",
    "<str>Elias and Captain Rovin. Elias suggested we might be able to</str>",
    "<str>defeat the Zombie Army using the Shield of Arrav. Elias and</str>",
    "<str>Captain Rovin asked me to head to the Ruins of Camdozaal</str>",
    "<str>beneath Ice Mountain to learn more about the Shield from its</str>",
    "<str>creators, the Imcando Dwarves.</str>",
    "<str>I travelled to the Ruins of Camdozaal and spoke with Ramarno,</str>",
    "<str>the last of the Imcando Dwarves there. He told me that the</str>",
    "<str>Sacred Forge would give me access to something called the</str>",
    "<str>Dream Theatre, where I'd be able to learn more about the</str>",
    "<str>Shield.</str>",
    "<str>I used the Sacred Forge to access the Dream Theatre and was</str>",
    "<str>able to directly talk to Arrav from within. He told me that only</str>",
    "<str>a direct descendant of Varrock's original founder would have</str>",
    "<str>the ability to use the Shield of Arrav.</str>",
    "I returned to <col=800000>Varrock</col> to find the <col=800000>Palace</col> under attack by",
    "<col=800000>Zemouregal's Zombie Army</col>. I need to find <col=800000>Elias</col> and <col=800000>Captain</col>",
    "<col=800000>Rovin</col>."
  ],
  40: [
    "<str>I spoke to Elias White in the Jolly Boar Inn north east of</str>",
    "<str>Varrock. He told me that a patron of the Inn claimed to have</str>",
    "<str>seen some Zombies nearby. I offered to help investigate this</str>",
    "<str>and soon found the trail left by the Zombies.</str>",
    "<str>Elias and I followed the trail left by the Zombies to a Trapdoor</str>",
    "<str>in Silvarea.</str>",
    "<str>Elias and I climbed through the Trapdoor and found ourselves</str>",
    "<str>in a Mysterious Dungeon. While exploring, we saw Zemouregal,</str>",
    "<str>a Mahjarrat Necromancer. We spied on Zemouregal and saw</str>",
    "<str>him speaking to Arrav, a long-dead hero from the Fourth Age</str>",
    "<str>who had been reanimated by Zemouregal. Elias departed to</str>",
    "<str>warn Varrock about this.</str>",
    "<str>I continued exploring the Dungeon and encountered Arrav.</str>",
    "<str>However, rather than attacking, he spoke to me. He revealed</str>",
    "<str>his mind to still be intact and that he had been trying to resist</str>",
    "<str>Zemouregal's control. While speaking to me, he mentioned his</str>",
    "<str>Heart, but was called away by Zemouregal before he could say</str>",
    "<str>more.</str>",
    "<str>I continued exploring and saw Zemouregal preparing an army</str>",
    "<str>to attack Varrock.</str>",
    "<str>I travelled to Varrock Palace and reported my discoveries to</str>",
    "<str>Elias and Captain Rovin. Elias suggested we might be able to</str>",
    "<str>defeat the Zombie Army using the Shield of Arrav. Elias and</str>",
    "<str>Captain Rovin asked me to head to the Ruins of Camdozaal</str>",
    "<str>beneath Ice Mountain to learn more about the Shield from its</str>",
    "<str>creators, the Imcando Dwarves.</str>",
    "<str>I travelled to the Ruins of Camdozaal and spoke with Ramarno,</str>",
    "<str>the last of the Imcando Dwarves there. He told me that the</str>",
    "<str>Sacred Forge would give me access to something called the</str>",
    "<str>Dream Theatre, where I'd be able to learn more about the</str>",
    "<str>Shield.</str>",
    "<str>I used the Sacred Forge to access the Dream Theatre and was</str>",
    "<str>able to directly talk to Arrav from within. He told me that only</str>",
    "<str>a direct descendant of Varrock's original founder would have</str>",
    "<str>the ability to use the Shield of Arrav.</str>",
    "I returned to <col=800000>Varrock</col> to find the <col=800000>Palace</col> under attack by",
    "<col=800000>Zemouregal's Zombie Army</col>. I spoke to <col=800000>Elias</col> and <col=800000>Captain Rovin</col>",
    "and they suggested I ask <col=800000>Reldo</col> for help in tracking down a",
    "descendant of <col=800000>Varrock's</col> original founder."
  ],
  44: [
    "<str>I spoke to Elias White in the Jolly Boar Inn north east of</str>",
    "<str>Varrock. He told me that a patron of the Inn claimed to have</str>",
    "<str>seen some Zombies nearby. I offered to help investigate this</str>",
    "<str>and soon found the trail left by the Zombies.</str>",
    "<str>Elias and I followed the trail left by the Zombies to a Trapdoor</str>",
    "<str>in Silvarea.</str>",
    "<str>Elias and I climbed through the Trapdoor and found ourselves</str>",
    "<str>in a Mysterious Dungeon. While exploring, we saw Zemouregal,</str>",
    "<str>a Mahjarrat Necromancer. We spied on Zemouregal and saw</str>",
    "<str>him speaking to Arrav, a long-dead hero from the Fourth Age</str>",
    "<str>who had been reanimated by Zemouregal. Elias departed to</str>",
    "<str>warn Varrock about this.</str>",
    "<str>I continued exploring the Dungeon and encountered Arrav.</str>",
    "<str>However, rather than attacking, he spoke to me. He revealed</str>",
    "<str>his mind to still be intact and that he had been trying to resist</str>",
    "<str>Zemouregal's control. While speaking to me, he mentioned his</str>",
    "<str>Heart, but was called away by Zemouregal before he could say</str>",
    "<str>more.</str>",
    "<str>I continued exploring and saw Zemouregal preparing an army</str>",
    "<str>to attack Varrock.</str>",
    "<str>I travelled to Varrock Palace and reported my discoveries to</str>",
    "<str>Elias and Captain Rovin. Elias suggested we might be able to</str>",
    "<str>defeat the Zombie Army using the Shield of Arrav. Elias and</str>",
    "<str>Captain Rovin asked me to head to the Ruins of Camdozaal</str>",
    "<str>beneath Ice Mountain to learn more about the Shield from its</str>",
    "<str>creators, the Imcando Dwarves.</str>",
    "<str>I travelled to the Ruins of Camdozaal and spoke with Ramarno,</str>",
    "<str>the last of the Imcando Dwarves there. He told me that the</str>",
    "<str>Sacred Forge would give me access to something called the</str>",
    "<str>Dream Theatre, where I'd be able to learn more about the</str>",
    "<str>Shield.</str>",
    "<str>I used the Sacred Forge to access the Dream Theatre and was</str>",
    "<str>able to directly talk to Arrav from within. He told me that only</str>",
    "<str>a direct descendant of Varrock's original founder would have</str>",
    "<str>the ability to use the Shield of Arrav.</str>",
    "<str>I returned to Varrock to find the Palace under attack by</str>",
    "<str>Zemouregal's Zombie Army.</str>",
    "I spoke to <col=800000>Reldo</col> in the <col=800000>Varrock Palace Library</col> and he helped",
    "me work out the names of the descendants of the <col=800000>Elders of</col>",
    "<col=800000>Avarrocka</col>. One of these people will be the descendant of",
    "<col=800000>Varrock's</col> original founder. <col=800000>Captain Rovin</col> gave me the <col=800000>Shield</col>",
    "<col=800000>of Arrav</col> which I can use to see who the right descendant is."
  ]
};

const LIST_HEADER = "I still need to give the <col=800000>Shield</col> to the following people:";

const strike = (line) => (line.startsWith("<str>") || line === "" ? line : `<str>${line.replace(/<\/?col[^>]*>/g, "")}</str>`);
const unstrike = (line) => line.replace(/^<str>/, "").replace(/<\/str>$/, "");

/** Page 32's struck history, split where each base paragraph ends. */
function history32() {
  const lines = PAGES[32].filter((line) => line.startsWith("<str>"));
  const elias = lines.findIndex((line) => line === "<str>warn Varrock about this.</str>") + 1;
  const arrav = lines.findIndex((line) => line === "<str>more.</str>") + 1;
  const army = lines.findIndex((line) => line === "<str>to attack Varrock.</str>") + 1;
  return { toElias: lines.slice(0, elias), arrav: lines.slice(elias, arrav), army: lines.slice(arrav, army) };
}

const CHECKLIST = [
  { key: "roald", name: "King Roald" },
  { key: "aeonisig", name: "Aeonisig Raispher" },
  { key: "prysin", name: "Sir Prysin" },
  { key: "horvik", name: "Horvik" },
  { key: "romeo", name: "Romeo" },
  { key: "haig", name: "Curator Haig Halen" },
  { key: "dimintheis", name: "Dimintheis Fitzharmon" },
];

/**
 * `stage` is varbit 9655; `given(key)` says whether the shield was passed to that candidate.
 * Stages are the plugin's (see DefenderOfVarrock.Quest.js).
 */
function buildJournal(stage, complete, given) {
  if (stage < 2) {
    return [
      "I can start this quest by talking to <col=800000>Elias White</col> in the",
      "<col=800000>Jolly Boar Inn</col>, north east of <col=800000>Varrock</col>.",
    ];
  }
  if (stage < 6) return PAGES[4].slice();
  if (stage < 18) return PAGES[6].slice();
  if (stage < 22) return PAGES[18].slice();
  if (stage < 32) {
    const parts = history32();
    if (stage < 26) return [...parts.toElias, ...parts.arrav.map(unstrike)];
    return [...parts.toElias, ...parts.arrav, ...parts.army.map(unstrike)];
  }
  if (stage < 34) return PAGES[32].slice();
  if (stage < 36) return PAGES[34].slice();
  if (stage < 38) return PAGES[36].slice();
  if (stage < 40) return PAGES[38].slice();
  if (stage < 44) return PAGES[40].slice();
  const lines = complete || stage >= 50 ? PAGES[44].map(strike) : PAGES[44].slice();
  if (!complete) {
    lines.push("", LIST_HEADER);
    for (const entry of CHECKLIST) {
      const done = entry.key === "dimintheis" ? stage >= 50 : given(entry.key);
      lines.push(done ? `<str>${entry.name}</str>` : `<col=800000>${entry.name}</col>`);
    }
    return lines;
  }
  lines.push("", "<col=ff0000>QUEST COMPLETE!</col>");
  return lines;
}

module.exports = { buildJournal, CHECKLIST };
