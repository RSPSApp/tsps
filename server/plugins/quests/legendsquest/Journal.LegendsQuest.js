/**
 * Legends' Quest: the quest journal.
 *
 * The user's capture "Legends' Quest" (rev 243) opens the journal eighteen times, at stages 1 (t317, t549),
 * 2 (t656, t675), 5 (t1398), 7 (t1624, t1630), 8 (t1885 to t3231, three different texts), 20 (t5549, t5684),
 * 45 (t8183) and 50 (t8332). Every sentence below is one of those openings'; the Wiki has no journal for the
 * quest. Live's @qj_normal@ and @qj_highlight@ are written as the navy and dark red they stand for.
 *
 * Recorded as a whole: the stages above, with what the account held (at 1: axe and machete without the notes,
 * then all three with papyrus and charcoal; at 8: nothing of the vessel, then a gold bowl and the Book of
 * Binding, then a blessed bowl and the book).
 *
 * Not recorded, assembled from the recorded sentences only:
 * - Stages 3, 4, 6, 10 to 19, 22 to 40 and 55 to 75 were never opened. Each shows the struck history a later
 *   opening has for what was done by then (HISTORY's `from` is the stage whose step the sentence tells of: that
 *   mapping is ours, live only shows the sentence is there by the next opening) and no line for what to do
 *   next, since none was recorded; 6 keeps 5's open line and 55 to 70 keep 50's.
 * - Stage 1's lines for an axe, a machete, papyrus or charcoal the player does not hold: the capture has
 *   them struck only. They are written as the notes' open line is ("The Radimus notes." at t317).
 * - Stage 8 chooses its open lines by what the player holds, as the three recorded texts fit the account's
 *   bowl and book at each.
 * - The dark path (Viyeldi stabbed) has no recording: its journal reads as the light path's.
 * - After the quest: the history, the stage-50 line struck, and the red "QUEST COMPLETE!" every live journal
 *   ends with (Ours: this quest's finished journal was not opened).
 */
const N = "<col=000080>"; // @qj_normal@
const H = "<col=800000>"; // @qj_highlight@
const struck = (lines) => lines.map((line) => `<str>${line}`);

/** t317, t549, t656: the opening lines while the map is being drawn and until the bullroarer. */
const ASKED = Object.freeze([
  `${H}Radimus Erkle${N} asked me to map the ${H}Kharazi jungle${N} and bring`,
  `${H}${N}back a ${H}gift${N} to display in the ${H}Legends' Guild${N}.`,
]);
/** Not recorded: the quest list's overview reads its start sentence from here; the Wiki's start point, our wording. */
const START = Object.freeze([
  `${N}I can start this quest by speaking to the ${H}Legends' Guards${N}`,
  `${N}just outside the ${H}Legends' Guild${N}.`,
]);
const NEED_JUNGLE = `${N}To get into the ${H}Kharazi jungle${N} I'll need:-`;
const NEED_MAP = `${N}To map the ${H}Kharazi jungle${N} I'll need:`;
const HAVE_JUNGLE = Object.freeze(["I have the Machete, Axe and Radimus notes which I need to", "get into the Kharazi jungle."]);
const HAVE_MAP = Object.freeze(["I have the papyrus and the charcoal which I need to map the", "Kharazi jungle."]);
const MUST_MAP = `${N}I need to ${H}map${N} the ${H}Kharazi jungle${N}.`;
/** t656. */
const MAPPED = "I have mapped the Kharazi jungle for Radimus Erkle.";
const MAKE_FRIENDS = Object.freeze([
  `${N}I need to make friends with a ${H}Kharazi tribesperson${N} and bring`,
  `${H}${N}back`,
  `${N}a ${H}gift${N} which can be displayed in the ${H}Legends' Guild${N}.`,
]);

/** The struck history of t1398 to t8332, each with the stage from which it shows. */
const HISTORY = Object.freeze([
  [3, ["Radimus Erkle asked me to map the Kharazi jungle, establish", "friendly relations with the Kharazi tribe, and bring back a gift",
    "to display in the Legends Guild."]],
  [3, ["I've mapped the Kharazi Jungle for Radimus Erkle."]],
  [4, ["A jungle forester took a copy of my Kharazi map and gave me", "a bullroarer which I used to attract Gujuo's attention."]],
  [7, ["I agreed to help Gujuo by freeing Ungadulu the shaman. He is", "in some caves in North West Kharazi."]],
  [7, ["The Shaman Ungadulu is trapped in a flaming octagram."]],
  [8, ["Ungadulu acted strange, but he mentioned sacred water."]],
  [11, ["I used sacred water on the flames to get into the octogram."]],
  [11, ["I used the book of binding on Ungadulu and ", "a demon called Nezikchened appeared! I think Ungadulu is", "possessed by this demon."]],
  [12, ["I used the Book of Binding to force the demon Nezikchened", "out of Ungadulu. Then I slew the demon."]],
  [12, ["Ungadulu studies supernatural spirits!"]],
  [13, ["I used sacred water to germinate the Yommi tree seeds that", "Ungadulu gave me."]],
  [16, ["Gujuo said the sacred water source is in the Viyeldi Caves. I", "had to make a Bravery Potion in order to enter the caves. The",
    "Viyeldi Caves are under the caves where Ungadulu is."]],
  [17, ["I fixed chunks of crystal into a dragon heart shape."]],
  [18, ["I made a glowing dragon heart stone from chunks of crystal", "which gave me access to a strange cave."]],
  [19, ["A strange spirit seems to be guarding the sacred water."]],
  [20, ["The spirit gave me a dagger and said I have to kill Viyeldi with", "it if I want to get some sacred water."]],
  [22, ["The spirit Echnid Zekin gave me a dagger and asked me to kill", "Viyeldi. The spirit turned out to be a demon in disguise. I",
    "wasn't tricked, though and I defeated the demon with", "Ungadulu's help."]],
  [30, ["I made a Yommi tree totem pole by growing a Yommi tree and", "watering it with sacred water."]],
  [32, ["I used the totem pole on the Kharazi's polluted totem pole", "and the demon Nezikchened appeared again."]],
  [32, ["I tried to replace the Kharazi's polluted totem pole with the", "new one but Nezikchened appeared."]],
  [35, ["I fought Nezikchened and finally defeated him."]],
  [40, ["I replaced the Kharazi's polluted totem pole with the new one."]],
]);
/** t8183: the last history lines while the gilded totem is carried. */
const GILDED_HISTORY = Object.freeze(["Gujuo gave me a fine gilded totem pole for freeing the", "Kharazi jungle from Nezikchened's demonic power."]);
/** t8332: what replaces them once Radimus has the totem. */
const RETURNED_HISTORY = Object.freeze([
  "After mapping the Kharazi jungle for Radimus Erkle I freed", "the jungle from the power of a foul demon called", "Nezikchened.",
  "In return for this heroic action, Gujuo of the Kharazi tribe", "presented me with a gilded totem pole.",
  "I've handed the totem pole and map over to Radimus.",
]);

/** The open lines of the recorded stages. */
const OPEN = Object.freeze({
  // t1398
  AGREED: [`${N}I agreed to help ${H}Gujuo${N} by releasing ${H}Ungadulu the shaman${N},`,
    `${H}${N}who is being held in some ${H}caves${N} in ${H}North West Kharazi${N}.`],
  // t1624
  MET_UNGADULU: [`${H}Ungadulu${N} is acting weird and talking a lot of nonsense,`, `${H}${N}perhaps someone else can help me understand what he's`,
    `${H}${N}talking about.`, `${N}I need to get some ${H}Yommi tree seeds${N} from ${H}Ungadulu${N}.`],
  // t1885
  VESSEL: [`${N}Gujuo mentioned a ${H}blessed vessel${N} made from ${H}metal${N} of the`,
    `${N}${H}${H}sun${N}. ${N}Perhaps I can get some ${H}sacred water${N} with this?`],
  // t2778, t3231
  VESSEL_KNOWN: "Gujuo said I need a blessed vessel of sun metal.",
  GOLD_BOWL: `${N}I have a ${H}golden bowl${N}, now it needs to be ${H}blessed${N}.`,
  BLESSED_BOWL: `${N}I have a ${H}blessed golden bowl${N}, now I need some ${H}sacred water${N}.`,
  BOOK: [`${N}I found a ${H}Book of Binding${N} which may provide some clue as to`, `${H}${N}how I can release ${H}Ungadulu${N}.`],
  // t5549
  DAGGER: [`${N}The ${H}spirit${N} said I should return the ${H}dagger${N} to him once I had`, `${N}${H}${H}killed Viyeldi${N}.`,
    `${N}I have a death dagger from the ${H}spirit${N}, ${H}Echned Zekin${N}, who`, `${H}${N}asked me to kill ${H}Viyeldi${N}.`,
    `${N}I need to find a way to get some ${H}sacred water${N}.`],
  // t8183
  GILDED: [`${N}This ${H}gilded totem pole${N} will make a fine addition to the ${H}Legends'`, `${N}${H}Guild${N}!`],
  // t8332
  RETURNED: [`${H}Radimus${N} asked me to join him inside the ${H}Legends' Guild${N} to`, `${H}${N}discuss my reward.`],
});
const RETURNED_PLAIN = Object.freeze(["Radimus asked me to join him inside the Legends' Guild to", "discuss my reward."]);
const QUEST_COMPLETE = "<col=ff0000>QUEST COMPLETE!</col>";

function createJournal(common) {
  const { STAGE, ITEM } = common;
  const AXE = /(^| )(axe|felling axe)$/i;

  /** Any woodcutting axe, held or worn (the capture's was a rune axe in the pack). */
  function hasAxe(player) {
    const named = (item) => {
      const name = item?.getDefinition?.()?.getName?.();
      return typeof name === "string" && AXE.test(name) && !/pickaxe|battleaxe/i.test(name);
    };
    return [...(player.getInventory().getItems?.() ?? []), ...(player.getEquipment?.()?.getItems?.() ?? [])].some(named);
  }
  const hasMachete = (player) => [ITEM.MACHETE, ITEM.OPAL_MACHETE, ITEM.JADE_MACHETE, ITEM.RED_TOPAZ_MACHETE]
    .some((id) => common.carries(player, id));
  /** A thing on the need lists: struck once held (t317, t549); open as the notes' own line is. */
  const need = (held, article, name) =>
    held ? `<str>${article ? `${article} ` : ""}${name}` : `${N}${article ? `${article} ` : ""}${H}${name}${N}.`;

  function started(player) {
    const lines = [...ASKED, NEED_JUNGLE];
    const axe = hasAxe(player), machete = hasMachete(player), notes = common.has(player, ITEM.RADIMUS_NOTES);
    lines.push(need(axe, "An", "Axe"), need(machete, "A", "Machete"), need(notes, "The", "Radimus notes"));
    if (!(axe && machete && notes)) return lines;
    lines.push(...struck(HAVE_JUNGLE), NEED_MAP);
    const papyrus = common.has(player, ITEM.PAPYRUS), charcoal = common.has(player, ITEM.CHARCOAL);
    lines.push(need(papyrus, "", "Papyrus"), need(charcoal, "", "Charcoal"));
    if (papyrus && charcoal) lines.push(...struck(HAVE_MAP), MUST_MAP);
    return lines;
  }

  function history(stage) {
    const lines = [];
    for (const [from, text] of HISTORY) if (stage >= from) lines.push(...struck(text));
    if (stage >= STAGE.RETURNED) lines.push(...struck(RETURNED_HISTORY));
    else if (stage >= STAGE.GILDED) lines.push(...struck(GILDED_HISTORY));
    return lines;
  }

  /** t1885, t2778, t3231: the vessel, by what the player holds of it. */
  function vessel(player) {
    const blessed = [ITEM.BLESSED_BOWL, ITEM.BLESSED_BOWL_WATER, ITEM.BLESSED_BOWL_PURE].some((id) => common.has(player, id));
    const gold = [ITEM.GOLD_BOWL, ITEM.BOWL_WATER, ITEM.BOWL_PURE].some((id) => common.has(player, id));
    const lines = blessed || gold
      ? [`<str>${OPEN.VESSEL_KNOWN}`, blessed ? OPEN.BLESSED_BOWL : OPEN.GOLD_BOWL]
      : [...OPEN.VESSEL];
    if (common.has(player, ITEM.BINDING_BOOK)) lines.push(...OPEN.BOOK);
    return lines;
  }

  function open(player, stage) {
    if (stage >= STAGE.COMPLETE) return [...struck(RETURNED_PLAIN), QUEST_COMPLETE];
    if (stage >= STAGE.RETURNED) return OPEN.RETURNED;
    if (stage >= STAGE.GILDED) return OPEN.GILDED;
    if (stage === STAGE.DAGGER) return OPEN.DAGGER;
    if (stage === STAGE.VESSEL) return vessel(player);
    if (stage === STAGE.MET_UNGADULU) return OPEN.MET_UNGADULU;
    if (stage === STAGE.AGREED || stage === STAGE.FOUND_CAVE) return OPEN.AGREED;
    return [];
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle?.getStage?.(player) ?? common.stage(player);
    if (stage <= STAGE.NOT_STARTED) return [...START];
    if (stage === STAGE.STARTED) return started(player);
    if (stage === STAGE.MAPPED) return [...ASKED, `<str>${MAPPED}`, ...MAKE_FRIENDS];
    return [...history(stage), ...open(player, stage)];
  }

  return { buildJournal };
}

module.exports = { createJournal, QUEST_COMPLETE };
