/**
 * The Red Reef journal. RSProx 238/4152 recorded the page once, at stage 40 (tick 2237): the
 * crossed-out history and the stage-40 paragraph below are those lines as live sent them, each
 * with its trailing space. The current paragraph of every other stage is the OSRS Wiki's
 * journal transcript (Transcript:The_Red_Reef/Journal) with our own line breaks; {braces} mark
 * the words it shows in red.
 */
const NAVY = "<col=000080>";
const RED = "<col=800000>";
const LINE_CHARACTERS = 59; // the recorded lines run to 55-61 characters; live breaks them by width

/** One paragraph in the recorded form: navy, each highlight in red and back to navy, wrapped. */
function current(text) {
  // Words, each character knowing whether it is highlighted; `spaced` is a highlighted space before the word.
  const words = [];
  let word = [];
  let highlighted = false;
  let spaced = false;
  for (const character of text) {
    if (character === "{") highlighted = true;
    else if (character === "}") highlighted = false;
    else if (character !== " ") word.push({ character, highlighted });
    else {
      if (word.length) words.push({ word, spaced });
      word = [];
      spaced = highlighted;
    }
  }
  if (word.length) words.push({ word, spaced });
  const rows = [];
  let row = [];
  let length = 0;
  for (const entry of words) {
    if (row.length && length + 1 + entry.word.length > LINE_CHARACTERS) {
      rows.push(row);
      row = [];
      length = 0;
    }
    length += (row.length ? 1 : 0) + entry.word.length;
    row.push(entry);
  }
  if (row.length) rows.push(row);
  return rows.map((entries) => {
    let line = NAVY;
    let red = false;
    entries.forEach((entry, index) => {
      if (index > 0) {
        if (red && !entry.spaced) {
          line += NAVY;
          red = false;
        }
        line += " ";
      }
      for (const { character, highlighted: wanted } of entry.word) {
        if (wanted !== red) line += wanted ? RED : NAVY;
        red = wanted;
        line += character;
      }
    });
    return `${red ? line + NAVY : line} `;
  });
}

/** What is behind the player, a part at a time, as recorded (sent with <str> in front). */
const HISTORY = [
  // Raley
  [
    "I spoke to Raley at his home on the Great Conch. He mentioned",
    "Floopa had gone missing, so I offered to help find her.",
  ],
  // the Sacred Grove and Elder Katt
  [
    "I asked around town and was told that Floopa was seen",
    "heading towards the Sacred Grove. I went there and spoke to",
    "Elder Katt. She confirmed Floopa was inside and gave me",
    "permission to go in and speak with her.",
  ],
  // Floopa (three paragraphs)
  [
    "I found and spoke with Floopa in the Sacred Grove. She told",
    "me she needed to make a new spear to deal with a threat to",
    "her people, but was struggling to do so due to her injury.",
    "Upon further questioning, she revealed that she used to work",
    "for the Red Reef Trading Company, owned by Spencer",
    "Brentwood. However, they betrayed her, leading to her injury.",
    "She shared with me her suspicions that they might have been",
    "involved in the attack on the Little Pearl. I offered to",
    "investigate the Company to find out more, giving her more",
    "time to heal.",
  ],
  // Red Rock and the receptionist
  [
    "To begin my investigation, Floopa directed me to sail to Red",
    "Rock, an island west of the Great Conch, where the Red Reef",
    "Trading Company is based. Once there, I spoke with a",
    "Receptionist and offered my services to the Company. She",
    "arranged a meeting for me with her superior, Theodore",
    "Paxton.",
  ],
  // Paxton and Black Eye Bethel
  [
    "I spoke with Theodore Paxton and he asked me to deal with",
    "Black Eye Bethel, a pirate causing trouble for the Company. I",
    "sailed to her hideout at Last Light, south of Red Rock. Once",
    "there, I defeated Bethel and her crew.",
  ],
  // back to Paxton
  [
    "I returned to Theodore Paxton at Red Rock. He was impressed",
    "with my work and suggested I might be able to help his boss,",
    "Spencer Brentwood, with an issue.",
  ],
  // the Zenith
  [
    "I sailed out to the Zenith, Spencer Brentwood's ship, in the",
    "middle of the Red Reef. Once on board, I spoke with Spencer",
    "and he asked me to join him on a dive.",
  ],
  // the dive
  [
    "Spencer and I dived down to the seabed. Once there, he",
    "showed me some Red Coral, a valuable substance that the",
    "Red Reef Trading Company gathers and sells.",
  ],
];
/** The stage-40 paragraph, as recorded. */
const PLAN = [
  "<col=000080>I helped <col=800000>Spencer<col=000080> fix some damaged <col=800000>Coral Dredgers<col=000080> and we",
  "<col=000080>returned to the <col=800000>Zenith<col=000080>. Once we were back on board, <col=800000>Spencer<col=000080>",
  "<col=000080>revealed that he can no longer gather enough <col=800000>Red Coral<col=000080> to",
  "<col=000080>meet demand and that he needs a new source. He told me that",
  "<col=000080>he plans for a reef in the <col=800000>Pearl Bank<col=000080> to be this source, but",
  "<col=000080>that he first needs the <col=800000>Tortugans<col=000080> to leave the <col=800000>Little Pearl<col=000080>.",
  "<col=000080>With his previous attempts having failed, he tasked me with",
  "<col=000080>coming up with a new plan for getting them to leave. I should",
  "<col=000080>return to <col=800000>Floopa<col=000080> and <col=800000>Raley<col=000080> on the <col=800000>Great Conch<col=000080> and tell them",
  "<col=000080>what I've learnt.",
];

const RED_ROCK = "To begin my investigation, {Floopa} directed me to sail to {Red Rock}, an island west of the {Great Conch}, where the {Red Reef Trading Company} is based.";
const RECEPTIONIST = `${RED_ROCK} Once there, I spoke with a {Receptionist} and offered my services to the {Company}. She arranged a meeting for me with her superior, {Theodore Paxton}.`;
const PAXTON = "I spoke with {Theodore Paxton} and he asked me to deal with {Black Eye Bethel}, a pirate causing trouble for the {Company}.";
const PAXTON_SENT = `${PAXTON} He directed me to sail to her hideout at {Last Light}, south of {Red Rock}.`;
const SHIPS = `${PAXTON_SENT} I was attacked by some {Pirate Ships} on arrival, but I was able to destroy them.`;

/** [first stage, parts of HISTORY already crossed out, the current paragraphs]. */
const PAGES = [
  [2, 0, ["I spoke to {Raley} at his home on the {Great Conch}. He mentioned {Floopa} had gone missing, so I offered to help find her. I should ask around town and see if anyone has seen her."]],
  [6, 1, ["I asked around town and apparently {Floopa} was heading towards the {Sacred Grove} in the middle of the island. I should look for her there."]],
  [10, 2, [
    "I found and spoke with {Floopa} in the {Sacred Grove}. She told me she needed to make a new spear to deal with a threat to her people, but was struggling to do so due to her injury.",
    "Upon further questioning, she revealed that she used to work for the {Red Reef Trading Company}, owned by {Spencer Brentwood}. However, they betrayed her, leading to her injury.",
    "She shared with me her suspicions that they might have been involved in the attack on the {Little Pearl}. I offered to investigate the {Company} to find out more, giving her more time to heal. She directed me to sail to {Red Rock}, an island west of the {Great Conch}, where the {Company} is based.",
  ]],
  [12, 3, [RED_ROCK]],
  [14, 3, [`${RECEPTIONIST} While I wait, she suggested I inspect the {Display Cases} around her to learn more about the {Company}.`]],
  [16, 3, [`${RECEPTIONIST} I should speak with him in his office.`]],
  [18, 4, [PAXTON_SENT]],
  [20, 4, [`${SHIPS} I should now be able to dock at the island.`]],
  [22, 4, [`${SHIPS} I should now deal with the {Pirates} on the island itself.`]],
  [24, 4, [`${SHIPS} I then also defeated some {Pirates} on the island itself. With them dead, I now just need to deal with {Bethel} herself.`]],
  [26, 4, [`${PAXTON} I sailed to her hideout at {Last Light}, south of {Red Rock}. Once there, I defeated {Bethel} and her crew. I should now return to {Theodore Paxton}.`]],
  [28, 5, ["I returned to {Theodore Paxton} at {Red Rock}. He was impressed with my work and suggested I might be able to help his boss, {Spencer Brentwood}, with an issue. He directed me to sail out to the {Zenith}, {Spencer's} ship. I can find it in the middle of the {Red Reef}."]],
  [30, 6, ["I sailed out to the {Zenith}, {Spencer Brentwood's} ship, in the middle of the {Red Reef}. Once on board, I spoke with {Spencer} and he asked me to join him on a dive. I should let him know when I'm ready to do so."]],
  [32, 7, ["{Spencer} and I dived down to the seabed. Once there, he showed me some {Red Coral}, a valuable substance that the {Red Reef Trading Company} gathers and sells. He then asked me to help him repair some of the {Coral Dredgers} used to gather the {Red Coral}. I need to fix the northern {Dredger} while {Spencer} sorts out the eastern one."]],
  [36, 8, ["{Spencer} asked me to help him repair some of the {Coral Dredgers} used to gather {Red Coral}. I fixed up the northern {Coral Dredger} for him. I should speak to him at the eastern one and let him know."]],
  [38, 8, ["I helped {Spencer} fix some damaged {Coral Dredgers} and we returned to the {Zenith}. I should speak to him there and see if he'll now tell me about the issue he wants me to deal with."]],
];
const PLAN_STAGE = 40;

const struck = (parts) => parts.flat().map((line) => `<str>${line}`);

const NOT_STARTED = [
  ...current("I can start this quest by talking to {Raley} at his home on the {Great Conch}."),
  "",
  ...current("I will need level 52 Sailing, level 48 Smithing and to have completed {Troubled Tortugans}."),
];

// No page was recorded after completion: the recorded history, then the Wiki's closing paragraph.
const COMPLETE = [
  ...struck(HISTORY),
  ...current("I helped Spencer fix some damaged Coral Dredgers and we returned to the Zenith. Once we were back on board, Spencer revealed that he could no longer gather enough Red Coral to meet demand and that he needed a new source. He told me of a plan for a reef in the Pearl Bank to be his source, but that he couldn't begin work there due to the Tortugans on the Little Pearl. With his previous attempts having failed, he tasked me with coming up with a new plan for getting them to leave the island. I returned to Floopa and Raley on the Great Conch and told them what I'd learnt and they started forming a plan for dealing with Spencer.")
    .map((line) => `<str>${line.slice(NAVY.length)}`),
  "",
  "<col=ff0000>QUEST COMPLETE!</col>",
];

/** The journal's lines for a stage (the quest varbit's value), as the client is sent them. */
function journalLines(stage, completionStage) {
  if (stage >= completionStage) return COMPLETE;
  if (stage >= PLAN_STAGE) return [...struck(HISTORY), ...PLAN];
  let page = null;
  for (const entry of PAGES) if (stage >= entry[0]) page = entry;
  if (!page) return NOT_STARTED;
  return [...struck(HISTORY.slice(0, page[1])), ...page[2].flatMap(current)];
}

module.exports = { journalLines };
