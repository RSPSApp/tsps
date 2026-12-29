"use strict";

/**
 * How live shows the lines of Forgettable Tale...'s page: the chat head of each recorded one (data/chatheads.json, by speaker and
 * the transcript's words), and its words where the transcript has them otherwise. From rsprox.com
 * 3038ef54154c46ea9989051591be23bb (A), f0da29f3acf84751a16bf9cf54d3e906 (B) and 327b24a21c014aa1ae5d4efdccc117b8 (C), alike
 * wherever two of them have a line. A line none of them has keeps the default head.
 */
const HEADS = require("./data/chatheads.json");

const WORDS = new Map([
  // A t1648, B t10600
  ["You silly human! Silly shilly silly *hic* hman. You need FOUR seeds, and grow them into hops.",
    "You silly human! Silly shilly silly *hic* human. You need FOUR seeds, and grow them into hops."],
  // A t1753, B t10678
  ["I might... oh yeah, I jusht might have a sheed like that.", "I might... oh yesh, I jusht might have a sheed like that."],
  // A t2572, B t11420
  ["That was fun! Here, I've got one Kelda seed left. A sociable chap like you is more than welcome to it.",
    "That was fun! Here, I've got one Kelda seed left. A sociable human like you is more than welcome to it."],
  // B t16718, C t1962
  ["Very kind ob you, [player name]!", "Very kind of you, [player name]!"],
  // C t821, t871, t898; A t6574, t6624, t6651
  ["No, not yet. He may still prove useful to us.", "No, not yet... He may still prove useful to us."],
  ["Yes, things would have been so much easier with the statue.", "Yes... things would have been so much easier with the statue."],
  ["Pesky human, huh? Well, I think I have enough info now. I'd better explore the rest of these mines.",
    "Pesky human huh? Well, I think I have enough info now. I'd better explore the rest of these mines."],
]);

/**
 * The director greets a member of his company in one of his four usual ways (The Giant Dwarf's transcript): the first in
 * C t429 (Blue Opal) and A t6167 (Yellow Fortune), the last in B t15048 (Yellow Fortune). The quest's page has another line,
 * which none of the three have.
 */
const GREETING = "Hello [player name]! Have you seen the statue? It looks beautiful! It's a pity it's been overshadowed by the departure of the Red Axe.";
const GREETINGS = [
  "Hello again, [player name], come in!", "Come in, come in my friend!", "The [company name] is pleased to see you again!",
  "Welcome back, [player name], it's great to see you again!",
];

const REQUEST = "[item]", COMPANY = "[company name]", DIRECTOR = `${COMPANY} Director`;
/** The player's answer to the rowdy dwarf: the transcript's for most items, and live's for one that is easily had. */
const HARD_TO_GET = "What?? Where am I going to get that!";
const EASY_TO_GET = "Sure, let me just get that from the bank!", EASY_HEAD = 567;

module.exports = function createLines({ ItemDefinition, ItemIdentifiers: I, NpcIdentifiers: N }) {
  /** The two directors recorded, each with his greetings' heads; the other five's lines keep the default head. */
  const DIRECTORS = new Map([
    [N.BLUE_OPAL_DIRECTOR_2, { [GREETINGS[0]]: 567 }], [N.YELLOW_FORTUNE_DIRECTOR_2, { [GREETINGS[0]]: 567, [GREETINGS[3]]: 568 }],
  ]);
  /** Of the speakers with several NPCs in the world, the one recorded; another of the name keeps the default head. */
  const RECORDED = new Map([[DIRECTOR, [...DIRECTORS.keys()]], ["Cart conductor", [N.CART_CONDUCTOR_8]], ["Rowdy dwarf", [N.ROWDY_DWARF]], ["Gauss", [N.GAUSS]]]);
  /** Whose head the Red Axe's own have in their talk (A t6561-6651, C t808-898). */
  const RED_AXE = { "Red Axe Director": N.RED_AXE_DIRECTOR_3, "Red Axe Henchman": N.RED_AXE_HENCHMAN_2, "Ogre shaman": N.OGRE_SHAMAN_2 };
  /** The one item live asked for with that answer (A t1764-1768); a white apron got the transcript's (B t10689-10693). */
  const EASY = new Set([I.BROKEN_GLASS_2]);
  /** Asked for as "some ..."; the broken glass is recorded (A t1764), the others are ours by it. */
  const SOME = new Set([I.BROKEN_GLASS_2, I.ASHES, I.BAT_BONES, I.STUDDED_CHAPS, I.SWAMP_TAR, I.VAMPYRE_DUST]);

  /** The rowdy dwarf's item as he says it: "a white apron" (B t10689), "some broken glass" (A t1764). */
  function requestPhrase(itemId) {
    const name = (ItemDefinition.forId(itemId)?.getName?.() ?? "item").toLowerCase();
    if (SOME.has(itemId)) return `some ${name}`;
    return `${/^[aeiou]/.test(name) ? "an" : "a"} ${name}`;
  }

  /**
   * Gives an "npc-dialogue:line" of the quest's page live's words. `request()`: the item the rowdy dwarf wants now;
   * `company`: the player's.
   */
  function dress(event, { request, company }) {
    const raw = event.step.text ?? event.step.player ?? event.step.npc;
    const speaker = typeof event.step.player === "string" ? "player" : event.step.speaker;
    if (RED_AXE[speaker] && HEADS[speaker]?.[raw]) event.speakerId = RED_AXE[speaker];
    if (!RECORDED.has(speaker) || RECORDED.get(speaker).includes(event.npcId)) event.expression = HEADS[speaker]?.[raw] ?? event.expression;
    if (raw === GREETING) {
      const words = GREETINGS[Math.floor(Math.random() * GREETINGS.length)];
      event.text = words.replace(COMPANY, () => company);
      event.expression = DIRECTORS.get(event.npcId)?.[words] ?? event.expression;
    }
    else if (raw.includes(REQUEST)) event.text = raw.replace(REQUEST, () => requestPhrase(request()));
    else if (raw === HARD_TO_GET && EASY.has(request())) Object.assign(event, { text: EASY_TO_GET, expression: EASY_HEAD });
    else if (raw.includes(COMPANY)) event.text = raw.replace(COMPANY, () => company);
    else if (WORDS.has(raw)) event.text = WORDS.get(raw);
  }

  return { dress, requestPhrase };
};
