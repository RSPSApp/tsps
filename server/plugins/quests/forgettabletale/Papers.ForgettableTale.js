"use strict";

/**
 * What the player reads in the Red Axe's archive: the employee records (the two-page book), the letter to the boatman (the
 * message scroll) and the report on the drunken dwarf (the letter scroll), line for line as rsprox.com
 * 327b24a21c014aa1ae5d4efdccc117b8 (ticks 1203-1229) and f0da29f3acf84751a16bf9cf54d3e906 (ticks 15893-15921) have them. Both
 * close the book at its first two pages; the others are the Wiki's words (Transcript:Forgettable Tale..., revid 15278851), the
 * line breaks ours.
 */
const { openBook, openedBook, bookPagesFromSpreads } = require("../QuestRuntime");

const RECORDS = {
  title: "Red Axe Employee Records",
  spreads: [
    [["Hreidmar, director of the", "Red Axe [employee #1]", "", "Information classified."], [
      "Grimsson, the Butcher of",
      "Barendir [employee #4297]",
      "",
      "Grimsson was once a soldier",
      "in the dwarven army and",
      "quickly made his way up the",
      "ranks, up to colonel. He",
      "served with the Black Guard",
      "at Ice Mountain and in",
      "Kandarin. He was present at",
      "the battle of Barendir where",
      "he fought against an army of",
      "trolls. It was here that he got",
      "his nickname, the Butcher of",
      "Barendir, as he mercilessly",
    ]],
    [[
      "killed the trolls even as",
      "they retreated in defeat.",
      "Here, also, he got his",
      "distinctive scar running",
      "across his forehead in a",
      "hand-to-hand battle with a",
      "particularly ferocious",
      "troll. After this battle",
      "Grimsson became more and",
      "more aggressive, even to his",
      "fellow dwarves. Following a",
      "particularly vicious attack",
      "on a comrade, he was",
      "dismissed from the Black",
      "Guard. Soon after, he was",
    ], [
      "recruited by the Red Axe.",
      "Here he's learned to control",
      "his rage and become even",
      "stronger. By now, he has",
      "become the right hand dwarf",
      "of the director. While he",
      "holds no official rank, he",
      "is still often",
      "affectionately referred to",
      "as 'The Colonel'.",
    ]],
    [[
      "Grunsh, Ogre Shaman",
      "[employee #38262]",
      "",
      "Found lost and near death in",
      "the ice cold mountains above",
      "Keldagrim, Grunsh was nearly",
      "mistaken for a troll at",
      "first. Taken in by the Red",
      "Axe and nursed back to",
      "health, it turned out that",
      "he was in fact a powerful",
      "ogre shaman. Intelligent by",
      "ogre standards, and",
      "steadfastly loyal to his",
      "rescuers, he has taken up a",
    ], [
      "prominent position in the",
      "ranks of the Red Axe. This",
      "is primarily due to the fact",
      "that since dwarves cannot",
      "use magic, they must rely on",
      "other races as spellcasters.",
      "Grunsh fits the bill",
      "perfectly.",
    ]],
  ],
};

/** messagescroll: 15 lines from component 1. */
const MESSAGE_SCROLL = { group: 220, first: 1, count: 15 };
const LETTER = [
  "",
  "I am writing to advise you that our secret preparations to the",
  "statue have been completed. All you need to do now is hit it",
  "with your boat. Take some gullible human along when you do,",
  "the mines are crawling with them these days. The human will",
  "surely get the major part of the blame.",
  "After this, the statue is going to be rebuilt in the image of our",
  "great director. You need not concern yourself with the how and",
  "why, but rest assured you will be compensated greatly.",
  "",
  "Regards,",
  "",
  "Colonel Grimsson of the Red Axe",
];

/** letterscroll: the title in component 2, and 71 lines after it. */
const LETTER_SCROLL = { group: 70, first: 2, count: 72 };
const REPORT = [
  "Report on Intruder",
  "We found a dwarf wandering in our mines. We",
  "weren't sure if he was a spy or simply an explorer, but",
  "we couldn't take any risks.",
  "We decided to send him back with his memory wiped,",
  "rather than put him to use as one of our test subjects.",
  "We can't afford having to explain another mysterious",
  "disappearance at this point.",
  "Additionally, we added something to the spell that would",
  "make him hungry for kebabs and thirsty for beer, so",
  "that whatever he can remember will be dismissed as the",
  "ravings of a drunken fool.",
  "Grunsh did a good job, he seems to be fitting in well.",
  "Nevertheless, the spell seems to have been a little bit too",
  "strong, the subject is unlikely to recover from his",
  "condition. His obsession with kebabs is a bit too extreme.",
  "Will tell Grunsh to adjust his spell next time.",
];

function unroll(player, { group, first, count }, lines) {
  const sender = player.getPacketSender();
  for (let line = 0; line < count; line++) sender.sendString(lines[line] ?? "", (group << 16) | (first + line));
  sender.sendInterface(group);
}

// Every spread mounts 392 again. A button queued before a replacement belongs to the old spread,
// including when the records replace another book or another book replaces the records. Another spread
// of the same open book takes it: two clicks on Next in one tick turn two pages.
const BOOK = 392;
const BOOK_BUTTONS = new Set([7, 75, 77]); // Close, Previous, Next
/** Mount -> the open book it shows, noted as a click finds it up. */
const shownBooks = new WeakMap();
function bookInput(input) {
  const { player, packet, clickedMount } = input;
  const resume = packet?.type === "dialogue_continue";
  if (clickedMount === undefined || (!resume && packet?.type !== "widget_action")) return;
  const group = resume ? packet.widgetId >>> 16 : packet.groupId;
  const child = resume ? packet.widgetId & 0xffff : packet.childId;
  if (group !== BOOK || !BOOK_BUTTONS.has(child)) return;
  const current = player.getPacketSender().getOpenSubInterfaces().find(mount => mount.groupId === BOOK);
  const book = openedBook(player);
  if (current && book) shownBooks.set(current, book);
  // An unwatched bot has no main window mounted: its click found none, and there is none now.
  if (clickedMount !== (current ?? null) && !(current && book && clickedMount && shownBooks.get(clickedMount) === book)) input.handled = true;
}

module.exports = {
  bookInput,
  readRecords: (player) => openBook(player, RECORDS.title, bookPagesFromSpreads(RECORDS.spreads)),
  readLetter: (player) => unroll(player, MESSAGE_SCROLL, LETTER),
  readReport: (player) => unroll(player, LETTER_SCROLL, REPORT),
};
