"use strict";
/**
 * The Giant Dwarf's quest journal. No recording opens it, so its words are put together from two sources:
 *  - Quest Helper's own texts (TheGiantDwarf.java, pinned 06da90f), which it compares with the live journal: the lines marked QH
 *    below are those, letter for letter ("one boots" too), with their line breaks;
 *  - the RuneScape Wiki's journal transcript (runescape.wiki, "Transcript:The Giant Dwarf/Journal"), RuneScape 3's journal of the
 *    same quest, for every other line. The OSRS Wiki has no transcript of it.
 * Ours: the line breaks of the RuneScape Wiki's lines (live's widest are about 60 letters), the words marked "ours", and that
 * finished lines stay, struck out, as in the recorded journal of Between a Rock....
 * docs/quests/giant-dwarf/README.md has the table.
 */
const red = (text) => `<col=800000>${text}</col>`;
const struck = (...lines) => lines.map((line) => `<str>${line}`);

const BOAT = struck("I have been taken to Keldagrim, capital of the dwarven", "realm, but accidentally knocked over a huge statue on the", "way in.");
const PROMISED = struck("I have been asked to assist in the rebuilding of the", "statue and have promised to do so.");
const ASKED = struck("Blasidar the sculptor asked me to get several things for", "his model, so that he can start on the rebuilding of the", "statue.");

function boots(state) {
  const saro = struck("Saro, the proprietor of the Quality Armour shop, recently", "sold an exquisite pair of boots to an eccentric old dwarf.");
  const dromund = [...saro, ...struck("I spoke to Dromund, the eccentric old dwarf north of the", "bank in Keldagrim-West, and he told me that he will never", "sell his boots, not under any circumstance.")];
  const stolen = [...dromund, ...struck("I have sneakily stolen a pair of boots from an eccentric", "old dwarf.")];
  switch (state) {
    case "given": return [...stolen, ...struck("I have given an exquisite pair of boots to Riki, the", "sculptor's model.")];
    case "pair": return [...stolen,
      `I have the ${red("exquisite pair of boots")} that the ${red("sculptor")} needs.`, // QH
      `I should bring this ${red("pair of boots")} to ${red("Riki")}, the ${red("sculptor's")}`, `${red("model")}.`];
    case "one": return [...dromund,
      ...struck("I have sneakily stolen one boots from the old dwarf."), // QH
      `I have stolen one ${red("boot")}. Now I must somehow find a way to`, `${red("grab")} the ${red("other boot")}.`];
    case "dromund": return [...dromund,
      `I must find some way to get the ${red("pair of boots")} from the`, `${red("eccentric old dwarf")}.`]; // QH, then ours
    case "saro": return [...saro,
      `I should seek out the ${red("eccentric old dwarf")} in ${red("Keldagrim-")}`, // QH
      `${red("West")}, and ask him about the ${red("pair of boots")} he bought`, "recently."];
    default: return [`I must find an ${red("exquisite pair of boots")} that can be passed`, `off as ${red("King Alvis'")} boots.`];
  }
}

function clothes(state) {
  const vermundi = struck("I have spoken to Vermundi, the owner of a stall in the", "Keldagrim palace marketplace. She says she might be able", "to help me to make the kind of clothes I need.");
  const librarian = [...vermundi, ...struck("The librarian told me that he has a book that can help me", "somewhere in the library.")];
  const book = [...librarian, ...struck("I have given the book on dwarven costumes to Vermundi, the", "owner of the clothes stall in the Keldagrim palace", "marketplace.")];
  const loaded = [...book, ...struck("I have loaded up the spinning machine with some coal and", "some logs.")];
  const lit = [...loaded, ...struck("I have started up the dwarven spinning machine in the", "palace market.")];
  switch (state) {
    case "given": return [...lit, ...struck("I have given some exquisitely designed clothes to Riki,", "the sculptor's model.")];
    case "made": return [...lit,
      `I have the ${red("exquisite clothes")} that the ${red("sculptor")} needs. Now I`, // QH
      `just need to give the clothes to ${red("Riki")}, the ${red("sculptor's")}`, `${red("model")}.`];
    case "lit": return [...lit,
      `I should ask ${red("Vermundi")}, the owner of the ${red("clothes stall")} in the`, // QH
      `palace market, to make me the ${red("clothes")} I need.`];
    case "loaded": return [...loaded,
      `I have to start up the dwarven ${red("spinning machine")} in the`, // QH
      `palace market by ${red("lighting the logs")}.`];
    case "book-given": return [...book,
      `I need to fuel the dwarven ${red("spinning machine")} next to`, "Vermundi.",
      `I must get ${red("coal")} and ${red("logs")}.`]; // QH
    case "book": return [...librarian,
      `I should return to ${red("Vermundi")}, the owner of the clothes stall`, "in the Keldagrim-East palace marketplace,",
      `with the ${red("book on dwarven costumes")} that I got from the`, "library."]; // QH, then the Wiki's
    case "librarian": return [...librarian,
      `I must find a ${red("book on dwarven costumes")} somewhere in the`,
      `library of Keldagrim-West. I should search the ${red("top shelves")}`, `${red("of the bookcases")}.`]; // QH to "I should "
    case "vermundi": return [...vermundi,
      `I should speak to the ${red("librarian")} in Keldagrim-West. He`, // QH
      "should be able to help me with the designs of King Alvis'", "clothes."];
    default: return [`I must find some ${red("clothes")} that exactly match the design of`, `the original statue of ${red("King Alvis")}.`];
  }
}

/** `axe`: { state, sapphires, sharpened, librarian, reldo, thurgo, knightsSword }. */
function battleaxe({ state, sapphires, sharpened, librarian, reldo, thurgo, knightsSword }) {
  if (state === "none") return [`I must find the ${red("original axe")} of ${red("King Alvis")}.`];
  const santiri = struck("Santiri, the proprietor of the Quality Weapons shop is the", "keeper of the axe, but it is too battered to be of any", "use!");
  const repaired = [...santiri, ...struck("I have totally repaired the battleaxe I was given.")];
  if (state === "given") return [...repaired, ...struck("I have given King Alvis' original battleaxe to Riki, the", "sculptor's model.")];
  if (state === "restored") {
    return [...repaired, `I must give the ${red("restored battleaxe")} to ${red("Riki")}, the ${red("sculptor's")}`, `${red("model")}.`]; // QH
  }
  const lines = [...santiri];
  if (knightsSword) {
    lines.push(...struck("I previously met an Imcando dwarf when seeking a", "replacement for the knight's sword. Thurgo lives at the",
      "very southern peninsula of Asgarnia, just south of Port", "Sarim.", "I gave Thurgo a redberry pie to persuade him to help me."));
  }
  lines.push(...struck("I have been given King Alvis' ancient axe, old and battered", "though it is."));
  if (sharpened) {
    return [...lines, ...struck("An Imcando dwarf has sharpened the blade of my battleaxe."),
      `I must craft ${red("three sapphires")} on the hilt of the ${red("battleaxe")} I`, "was given."];
  }
  if (sapphires) {
    lines.push(...struck("I have placed some sapphires on the hilt of the battleaxe", "I was given."));
    if (!thurgo) lines.push(`I must find an ${red("Imcando dwarf")} to sharpen the blade.`); // ours: the line below without its done half
  } else {
    lines.push(`I must find an ${red("Imcando dwarf")} to sharpen the blade and I must`, `craft ${red("three sapphires")} on the hilt of the ${red("battleaxe")}.`);
  }
  if (thurgo) return [...lines, `I must give ${red("Thurgo")} an ${red("iron bar")} to sharpen the battleaxe.`];
  if (knightsSword) return lines;
  if (reldo) {
    lines.push(`I should look for an ${red("Imcando dwarf")} near the cliffs on the`, `${red("Asgarnian southern peninsula")}. Reldo also told me`,
      `Imcando dwarves really like ${red("redberry pie")}.`);
  } else if (librarian) {
    lines.push(`I should ask ${red("Reldo")} in the ${red("Varrock Palace library")} about`, "Imcando dwarves, as Hugi the librarian suggested.");
  } else {
    lines.push(`I should ask the ${red("librarian")} in the ${red("Keldagrim-West library")}`, "about Imcando dwarves, as Santiri suggested.");
  }
  return lines;
}

/**
 * The lines at `part`: "started", "blasidar", "items", "consortium", "veldaban" or "complete". `boots`, `clothes` and `axe` say how
 * far each item is; only "items" reads them, later parts have all three given.
 */
function journal(part, items = {}) {
  if (part === "started") {
    return [...BOAT, `I must speak to ${red("Commander Veldaban")} of the ${red("Black Guard")}, in`, "connection with the statue that was knocked over."];
  }
  if (part === "blasidar") {
    return [...BOAT, ...PROMISED, `I must speak to ${red("Blasidar")}, a ${red("sculptor")} who lives in`,
      `${red("Keldagrim-East")}, in the building north-west of the brewery.`, `I must assist him with the rebuilding of the ${red("statue")} of`, `${red("King Alvis")}.`];
  }
  const asked = [...BOAT, ...PROMISED, ...ASKED];
  if (part === "items") {
    const given = items.boots === "given" && items.clothes === "given" && items.axe.state === "given";
    const search = given ? [] : [`I must find some items for ${red("Blasidar")} the ${red("sculptor")} in`, `${red("Keldagrim-East")} and give them to ${red("Riki")}, his ${red("model")}. I`,
      `should ask people around the ${red("city")} about the items.`];
    return [...asked, ...search, ...boots(items.boots), ...clothes(items.clothes), ...battleaxe(items.axe),
      ...(given ? [`Now that the ${red("model")} has all his props, I must speak again to`, `${red("Blasidar")}, the ${red("sculptor")}.`] : [])];
  }
  const gathered = [...asked, ...boots("given"), ...clothes("given"), ...battleaxe({ state: "given" }),
    ...struck("I have completed all the tasks that the sculptor asked me", "to do.")];
  if (part === "consortium") {
    return [...gathered, `${red("Blasidar")} the ${red("sculptor")} needs an answer from the`, `${red("Consortium")} on which head is to be put upon the new`,
      `statue. It is up to me to get the ${red("Consortium")} to make a`, `decision. I should speak to a company ${red("director")}.`];
  }
  const pledged = [...gathered, ...struck("I have pledged my support for one of the directors of the", "Consortium of mining companies.")];
  if (part === "veldaban") {
    return [...pledged, `I should go into the ${red("Consortium meeting")} to solve the`, `problem of whose head is to go upon the ${red("statue")} once and`,
      `for all. It would be a good idea to return to ${red("Commander")}`, `${red("Veldaban")} first.`];
  }
  return [...pledged, ...struck("I have witnessed a meeting of the Consortium. The director", "of the Red Axe was not well pleased that he was not chosen",
    "for the statue. He has decided to boycott the Trade Octagon", "in protest.", "The statue has also been rebuilt, which ends my", "involvement with the Giant Dwarf."),
  "", "<col=ff0000>QUEST COMPLETE!</col>"];
}

module.exports = { journal };
