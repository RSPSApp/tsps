// The Diary of Randas, as the user's capture "Underground Pass" (rev 243) shows it: Koftik at the bridge
// opens it from his "What does it say?" choice (t518, book 392). The lines are live's own breaks: the left
// page (text components 44-58) holds the first three paragraphs, the right page (60-74) the last two.
const TITLE = "The Diary of Randas";

const LEFT = [
  "It began as a whisper in my",
  "ears. Dismissing the sounds",
  "as the whistling of the wind, I",
  "steeled myself against these",
  "forces, and continued on my",
  "way.",
  "",
  "But the whispers became",
  "moans...",
  "",
  "At once fearsome and",
  "enticing like the call of some",
  "beautiful siren.",
];
const RIGHT = [
  "Join us!",
  "",
  "Our greatness lies within",
  "you, but only Zamorak can",
  "unlock your potential...",
];

const PAGES = [Object.fromEntries([
  ...LEFT.map((line, index) => [44 + index, line]),
  ...RIGHT.map((line, index) => [60 + index, line]),
])];

module.exports = { title: TITLE, pages: PAGES, LEFT, RIGHT };
