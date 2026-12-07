/**
 * Desert Treasure II's quest journal, as live sends its lines (rsprox 1703, rev 226: journal opened
 * at t3310, with the chapters open and the Strangler serum drunk, and at t16775, imprisoned with the
 * fourth medallion taken). Live writes the quest as a story: each finished step is a struck-through
 * paragraph, the current step is navy with its places in maroon, and while a chapter has a
 * current step a blank line follows it.
 *
 * Steps the capture never shows as current are marked "Ours": their struck text is live's, but
 * the navy line for them is our own wording, wrapped like live's.
 */
const NAVY = "<col=000080>";
const RED = "<col=800000>";
const red = (text) => `${RED}${text}${NAVY}`;
const struck = (lines) => lines.map((line) => `<str>${line}`);

/** Our navy lines, wrapped about as wide as live's (it breaks near 62 characters). */
function ours(text, width = 62) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    if (line && (line + " " + word).length > width) {
      lines.push(NAVY + line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(NAVY + line);
  return lines;
}

/** The opening, struck once done (t3310 and t16775 agree word for word). */
const OPENING = Object.freeze({
  vault: [
    "I found an Ancient Vault north east of Nardah. I used Ancient",
    "Magicks to open the door, but I was followed inside by",
    "Asgarnia Smith. He explained that he'd been trying to gain",
    "access to the Vault for some time, believing it to contain",
    "valuable treasure.",
  ],
  statues: [
    "I had a look around the Vault and found four statues. Each of",
    "the four statues was inscribed with a name, with the four",
    "names being Vardorvis, Perseriya, Duke Sucellus and The",
    "Whisperer.",
  ],
  terry: [
    "I spoke to Terry Balando at the Digsite Exam Centre about the",
    "four names. He wasn't able to help, but directed me to Dr",
    "Banikan at a new dig on the eastern edge of the Digsite. He",
    "suspected I'd be able to learn more in an old Military",
    "Installation beneath his dig.",
  ],
  installation: [
    "I managed to gain access to the Military Installation and",
    "started exploring it with Dr Banikan. Together, we found a",
    "Modified Golem and managed to activate it. I was then able to",
    "use it to obtain information on the four names. Dr Banikan",
    "also obtained some information from it on something called a",
    "Frostenhorn before leaving in a hurry.",
  ],
});

/** t3310: the line under the opening while the chapters are being tracked down. */
const CHAPTERS_OPEN = [
  `${NAVY}Using the information obtained from the ${red("Digsite")}, I can now`,
  `${NAVY}hopefully track down what happened to the four individuals`,
  `${NAVY}whose statues I found in the ${red("Ancient Vault")}.`,
];

/** t3310: each chapter's first line, before it is entered. Vardorvis' (before Barus) is Ours. */
const CHAPTER_INTRO = Object.freeze({
  leviathan: [
    `${NAVY}I need to find out what happened to ${red("Perseriya")}. The`,
    `${NAVY}information I found at the ${red("Digsite")} suggested she was sucked`,
    `${NAVY}into the ${red("Abyssal Rift")} in the ${red("Temple of the Eye")}. I can access`,
    `${NAVY}the ${red("Temple")} via the portal in the ${red("Wizards' Tower")}.`,
  ],
  sucellus: [
    `${NAVY}I need to find out what happened to ${red("Duke Sucellus")}. The`,
    `${NAVY}information I found at the ${red("Digsite")} suggested he was once`,
    `${NAVY}based in ${red("Ghorrock Prison")}. I should be able to access the`,
    `${NAVY}${RED}Prison${NAVY} via the ${red("Dungeon")} beneath ${red("Weiss")}.`,
  ],
  whisperer: [
    `${NAVY}I need to find out what happened to ${red("The Whisperer")}. The`,
    `${NAVY}information I found at the ${red("Digsite")} suggested she was based`,
    `${NAVY}at ${red("Lassar")}. Although ${red("Lassar")} has been long since destroyed,`,
    `${NAVY}it's possible the city of ${red("Camdozaal")} beneath ${red("Ice Mountain")} was`,
    `${NAVY}built atop the ruins. Apparently, some ${red("Archaeologists")}`,
    `${NAVY}recently set up a dig in ${red("Camdozaal")}. I should see if they can`,
    `${NAVY}help me.`,
  ],
});

/** t3310: the Stranglewood so far, struck, by the Vardorvis step each paragraph needs. */
const STRANGLEWOOD_DONE = [
  [2, [
    "The information I found at the Digsite implied that Vardorvis",
    "travelled to Kourend. Barus, a local historian, suggested he",
    "might have ended up in the Stranglewood, south west of the",
    "kingdom.",
  ]],
  [9, [
    "I travelled to the Stranglewood via a boat from south of",
    "Mount Quidamortem. Soon after my arrival, I encountered",
    "Kasonde Shaw, who'd travelled to the Stranglewood to search",
    "for secrets on Soul Transference. However, his search was",
    "hindered by infected creatures inhabiting the area known as",
    "the Strangled.",
  ]],
  [12, [
    "To avoid attacks from the Strangled, Kasonde directed me to",
    "collect some ingredients for a Potion to help mask us from",
    "them.",
  ]],
  [14, [
    "I collected the ingredients for Kasonde, but upon returning to",
    "him, I found that some Strangled had attacked and infected",
    "him. Feeling weak, he directed me to the Ritual Site,",
    "suspecting there might be something of use there.",
  ]],
];
/** t3310, at Vardorvis step 16 (serum drunk). */
const SERUM_DRUNK = [
  `${NAVY}I made and drank the ${red("Strangler Serum")}. I should now be able to`,
  `${NAVY}bypass the ${red("Strangled")} on the way to the ${red("Ritual Site")}.`,
];

/** t16775: each chapter once its medallion is recovered. */
const CHAPTER_RECOVERED = Object.freeze({
  vardorvis: [
    "I followed Vardorvis' trail and it led me to The Stranglewood.",
    "There, with help from Kasonde Shaw, I was able to recover a",
    "Medallion that once belonged to him.",
  ],
  leviathan: [
    "I followed Perseriya's trail and it led me to The Scar. There,",
    "with help from Wizard Persten, I was able to recover a",
    "Medallion that once belonged to her.",
  ],
  sucellus: [
    "I followed Duke Sucellus' trail and it led me to Ghorrock Prison.",
    "There, with help from the Assassin, I was able to recover a",
    "Medallion that once belonged to him.",
  ],
  whisperer: [
    "I followed The Whisperer's trail and it led me to the Lassar",
    "Undercity. There, with help from Ketla, I was able to recover a",
    "Medallion that once belonged to her.",
  ],
});
/** t16775: the first pursuer meeting, under the first medallion returned. */
const FIRST_MEETING = [
  "On my way back to the Ancient Vault, I was met by a",
  "Mysterious Figure. She offered to reward me in return for the",
  "Medallion, but I refused. She left, but promised that we'd",
  "meet again soon.",
];
const RETURNED = ["first", "second", "third", "fourth"].map((nth) => `I safely returned the ${nth} Medallion to the Ancient Vault.`);
/** t16775: imprisoned, the last medallion taken. */
const CAPTURED = [
  `${NAVY}On my way back to the ${red("Ancient Vault")}, I was confronted and`,
  `${NAVY}captured by the ${red("Mysterious Figure")}. She imprisoned me and`,
  `${NAVY}took the ${red("Medallion")}. I'll need to return to her ${red("Hideout")} north of`,
  `${NAVY}the ${red("Ruins of Unkah")} to confront her and recover it.`,
];
const CAPTURED_DONE = CAPTURED.map((line) => line.replace(/<col=[0-9a-f]+>/g, ""));

/**
 * @param q the quest's state readers: stage(p), S, CHAPTER_KEYS, chapterValue(p, key),
 *   chapterPlaced, chapterFound, placementOrder(p) (chapter keys in the order placed),
 *   pursuerMeetings(p), smithIntroDone(p), vardorvisProgress(p), lastChapter(p),
 *   inLastMedallionTrial(p), cellActive(p), figureDefeated(p), CHAPTER_UNLOCKED,
 *   stepLines(p, key) and lastMedallionLines(p) and
 *   finaleLines(p) (our step sentences).
 */
function createJournal(q) {
  const { S } = q;

  function openingLines(p) {
    const s = q.stage(p);
    const lines = [];
    // Ours: the opening's own navy lines are never captured; ours say what to do next.
    if (!q.smithIntroDone(p)) return ours(s >= S.STARTED ? "Inspect the four statues and plaque in the Ancient Vault, and speak to Asgarnia Smith." : "");
    lines.push(...struck(OPENING.vault));
    if (s < S.VAULT) return [...lines, ...ours("Inspect the four statues and plaque in the Ancient Vault, then tell Asgarnia Smith what I found.")];
    lines.push(...struck(OPENING.statues));
    if (s < S.DIG) return [...lines, ...ours("Asgarnia Smith suggested I ask Terry Balando at the Digsite Exam Centre about the four names.")];
    lines.push(...struck(OPENING.terry));
    if (s < S.CHAPTERS) {
      const step = s >= S.MACHINE ? "Use the Modified Golem to learn about the four names."
        : s >= S.GUARDIAN ? "Explore the Military Installation beneath the Digsite with Dr Banikan."
          : s >= S.ROCKS ? "Clear the rocks into the Military Installation and deal with its guardian."
            : "Find Dr Banikan at his dig on the eastern edge of the Digsite.";
      return [...lines, ...ours(step)];
    }
    lines.push(...struck(OPENING.installation));
    return lines;
  }

  /** One chapter's block while it is unfinished: its struck history, then its navy step. */
  function chapterInProgress(p, key) {
    if (q.chapterFound(p, key)) return [...struck(CHAPTER_RECOVERED[key]), ...ours(q.stepLines(p, key).join(" "))];
    if (key === "vardorvis") {
      const progress = q.vardorvisProgress(p);
      const lines = STRANGLEWOOD_DONE.filter(([at]) => progress >= at).flatMap(([, text]) => struck(text));
      return [...lines, ...(progress === 16 ? SERUM_DRUNK : ours(q.stepLines(p, key).join(" ")))];
    }
    if (q.chapterValue(p, key) <= q.CHAPTER_UNLOCKED && CHAPTER_INTRO[key]) return [...CHAPTER_INTRO[key]];
    return ours(q.stepLines(p, key).join(" "));
  }

  function chapterBlocks(p) {
    const placed = q.placementOrder(p);
    const blocks = placed.map((key, index) => [
      ...struck(CHAPTER_RECOVERED[key]),
      ...(index === 0 && q.pursuerMeetings(p) >= 1 ? struck(FIRST_MEETING) : []),
      `<str>${RETURNED[index]}`,
    ]);
    for (const key of q.CHAPTER_KEYS) {
      if (placed.includes(key)) continue;
      blocks.push({ open: true, lines: chapterInProgress(p, key) });
    }
    return blocks;
  }

  /** Joins blocks; a blank line follows each block that ends on a navy step (t3310, t16775). */
  function join(blocks) {
    const out = [];
    blocks.forEach((block, index) => {
      const lines = Array.isArray(block) ? block : block.lines;
      out.push(...lines);
      const navy = lines.length && !lines[lines.length - 1].startsWith("<str>");
      if (navy && index < blocks.length - 1) out.push("");
    });
    return out;
  }

  function buildJournal(p) {
    const s = q.stage(p);
    if (s < S.STARTED) {
      return ["I can start this quest by investigating the <col=800000>Ancient Vault</col> north-east of <col=800000>Nardah</col>."];
    }
    if (s < S.CHAPTERS) return openingLines(p);
    const opening = openingLines(p);
    if (s === S.CHAPTERS) {
      const last = q.lastChapter(p);
      if (last && q.inLastMedallionTrial(p)) {
        const finished = q.placementOrder(p).map((key, index) => [
          ...struck(CHAPTER_RECOVERED[key]),
          ...(index === 0 && q.pursuerMeetings(p) >= 1 ? struck(FIRST_MEETING) : []),
          `<str>${RETURNED[index]}`,
        ]).flat();
        const lines = [...opening, ...finished, ...struck(CHAPTER_RECOVERED[last])];
        // t16775 (out of the cell, items found) still shows the capture as the current step, so
        // it stays until the Figure is beaten; what comes after it is Ours.
        if (q.figureDefeated(p)) return [...lines, ...struck(CAPTURED_DONE), ...ours(q.lastMedallionLines(p).join(" "))];
        if (q.cellActive(p)) return [...lines, ...CAPTURED];
        return [...lines, ...ours(q.lastMedallionLines(p).join(" "))];
      }
      const untouched = q.CHAPTER_KEYS.some((key) => !q.chapterPlaced(p, key) && q.chapterValue(p, key) <= q.CHAPTER_UNLOCKED);
      return join([untouched ? { lines: [...opening, ...CHAPTERS_OPEN] } : opening, ...chapterBlocks(p)]);
    }
    // The finale and completion: everything before is struck (Ours past t16775). Only three
    // medallions reach the statues; Smith takes the fourth, so it is never "returned".
    const placed = q.placementOrder(p).slice(0, 3);
    const history = [
      ...opening,
      ...placed.flatMap((key, index) => [
        ...struck(CHAPTER_RECOVERED[key]),
        ...(index === 0 ? struck(FIRST_MEETING) : []),
        `<str>${RETURNED[index]}`,
      ]),
      ...q.CHAPTER_KEYS.filter((key) => !placed.includes(key)).flatMap((key) => struck(CHAPTER_RECOVERED[key])),
      ...struck(CAPTURED_DONE),
    ];
    if (s >= S.COMPLETE) return [...history, "", "<col=ff0000>QUEST COMPLETE!</col>"];
    return [...history, ...ours(q.finaleLines(p).join(" "))];
  }

  return { buildJournal };
}

module.exports = { createJournal, OPENING, CHAPTER_RECOVERED, CAPTURED, NAVY };
