// The Lumbridge resident who saw the cave goblin in the cellar (docs/quests/the-lost-tribe/README.md).
//
// Transcript:The Lost Tribe (revision 15398483): "the NPC who saw the goblin ... can be the cook,
// hans, bob, or aereck". Their lines are spoken by "NPC", and the player and Sigmund name them as
// "[NPC]"; each of the four answers with their own "Asking ..." section when they are not the
// witness. rsprox 20261112T152024-5ab63b4 (revision 242): Hans was that account's witness; asked
// "Do you know what happened in the cellar?" he spoke the witness lines (ticks 69-73), and the
// Duke's option read "Hans says he saw something in the cellar" (tick 115), Sigmund's "... enough to
// prove Hans's story" (tick 313).
//
// The witness is published in lost_tribe_contact (varbit 537) as the quest starts: Hans 0, Bob 1, the Cook 2,
// Father Aereck 3 (rsprox.com d00b6958 tick 174, 26131eda tick 5100, d205f0c7 tick 236, 30e858e7 tick 2645).
//
// The Cook is "The cook" to the Duke (d205f0c7 tick 349) and "the cook's story" to Sigmund (d205f0c7 tick 512,
// b6907149 tick 5103, 133c4634 tick 13913). Father Aereck goes by his full name with both (30e858e7 ticks 2892,
// 3079).
//
// Ours: which of the four it is, picked evenly when the quest starts (the Wiki gives no odds; Father
// Aereck is left out while the player is in the middle of The Restless Ghost, whose dialogue he keeps). A save
// from before the witness was stored gets one at login: picked the same way while still asking around, Bob after.
const WITNESS_ATTRIBUTE = "lost-tribe:witness";
const WITNESS_VARIANT = "a-hole-in-the-wall-talking-to-the-npc-who-saw-the-goblin";
const WITNESS_AGAIN_VARIANT = `${WITNESS_VARIANT}-talking-to-them-again`;
const VARBIT_CONTACT = 537; // lost_tribe_contact, bits 17-18
const PLACEHOLDER_SPEAKER = "NPC";
const CELLAR_QUESTION = /what happened in the (castle )?cellar\?$/i;

module.exports = function createWitness(api) {
  const { NpcIdentifiers } = api.core;
  // 1-based, as saved: 0 is "not picked yet".
  const WITNESSES = [
    { npcId: NpcIdentifiers.COOK_7, name: "Cook", contact: 2, subject: "The cook", possessive: "the cook's", midSentence: "the cook",
      variant: "a-hole-in-the-wall-asking-the-cook" },
    { npcId: NpcIdentifiers.HANS, name: "Hans", contact: 0, subject: "Hans", possessive: "Hans's", midSentence: "Hans",
      variant: "a-hole-in-the-wall-asking-hans" },
    { npcId: NpcIdentifiers.BOB_15, name: "Bob", contact: 1, subject: "Bob", possessive: "Bob's", midSentence: "Bob",
      variant: "a-hole-in-the-wall-asking-bob" },
    { npcId: NpcIdentifiers.FATHER_AERECK, name: "Father Aereck", contact: 3, subject: "Father Aereck", possessive: "Father Aereck's", midSentence: "Father Aereck",
      variant: "a-hole-in-the-wall-asking-father-aereck" },
  ];
  /** Saves from before the witness was picked were told by Bob, the only witness then. */
  const LEGACY_WITNESS = 3;
  const BY_NPC = new Map(WITNESSES.map((witness) => [witness.npcId, witness]));

  api.persistAttribute(WITNESS_ATTRIBUTE, 0);

  /** `exclude` (npc ids) leaves out someone who can't answer yet: Father Aereck mid-Restless Ghost. */
  function pick(player, exclude = []) {
    const open = WITNESSES.map((witness, index) => [witness, index + 1]).filter(([witness]) => !exclude.includes(witness.npcId));
    player.setAttribute(WITNESS_ATTRIBUTE, open[Math.floor(Math.random() * open.length)][1]);
    publish(player);
  }

  /** Tells the client who saw the goblin; 0 before the quest starts, as live. */
  function publish(player) {
    const witness = WITNESSES[(Number(player.getAttribute(WITNESS_ATTRIBUTE)) || 0) - 1];
    player.getPacketSender().sendVarbit(VARBIT_CONTACT, witness?.contact ?? 0);
  }

  /** The player's witness; a save already past asking around keeps Bob. */
  function of(player, askedAround, exclude = []) {
    let index = Number(player.getAttribute(WITNESS_ATTRIBUTE)) || 0;
    // Still asking around, nobody has told the player anything yet: a witness who can't answer now
    // (Father Aereck once The Restless Ghost is under way) is swapped for another.
    const unavailable = !askedAround && exclude.includes(WITNESSES[index - 1]?.npcId);
    if (index < 1 || index > WITNESSES.length || unavailable) {
      if (askedAround) {
        player.setAttribute(WITNESS_ATTRIBUTE, LEGACY_WITNESS);
        publish(player);
      } else pick(player, exclude);
      index = Number(player.getAttribute(WITNESS_ATTRIBUTE));
    }
    return WITNESSES[index - 1];
  }

  const candidate = (npcId) => BY_NPC.get(npcId) ?? null;

  /** "[NPC] says ..." and "... prove [NPC]'s story" with the witness's name. */
  function fill(text, witness) {
    return String(text).replace(/\[NPC\]'s/g, (_, offset) => (offset === 0 ? cap(witness.possessive) : witness.possessive))
      .replace(/\[NPC\]/g, witness.subject);
  }

  function cap(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  /** The witness section's lines, without its one-option menu: what the cellar question leads to. */
  const witnessAnswer = (steps) => steps[0]?.options?.[0]?.steps ?? [];

  return {
    WITNESS_VARIANT, WITNESS_AGAIN_VARIANT, PLACEHOLDER_SPEAKER, CELLAR_QUESTION,
    pick, of, publish, candidate, fill, witnessAnswer,
  };
};
