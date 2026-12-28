/**
 * Princess Astrid's courtship in Throne of Miscellania, as rsprox.com recording f239706f (rev 243) shows it: what counts,
 * counts with the line that says so, and a gift leaves the slot it was offered from as she thanks the player.
 */
const PAGE = "Throne of Miscellania";
const RANDOM_OPTION = "[Random option]";
/** Any of her talks on the page does: only the answer is played. */
const ANY_TALK = "gaining-the-approval-of-princess-astrid-talking-to-princess-astrid-after-finishing-the-third-set-of-dialogues";
/** Her answers to the emotes that count (Wiki transcript; f239706f has the first of each). */
const EMOTE_REPLIES = {
  dance: ["Impressive. I like someone who knows how to dance."],
  kiss: ["*giggle* My, aren't you the charmer?", "That's very sweet, darling."],
};

/** The fourth option of her topics: one of these (Wiki transcript), which she answers with "...What?". */
const JOKES = [
  "Beards? Dangerous, flammable and make you look mad!",
  "Care to sign my petition for pet frogs?",
  "Cattle prod? Weapon of choice I reckon.",
  "Don't threaten me with a dead fish!",
  "He is clearly 1 cup short of a full service.",
  "I'm a little teapot, short and stout...",
  "I'm rubber you're glue.........!",
  "Lies!!! It's all lies!!!",
  "Look over there! A King Black Dragon!",
  "Lumbridge? No, I wouldn't be seen dead there.",
  "Nah, that Kalphite was weedier than your garden.",
  "Selling ring of poverty 30 mil!",
  "Sneaky sneaky stick da chompy.",
  "What level do you need to cook cats?",
];

function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * `talks`: the quest's guarded talks. `bits`: the quest's courtship bits. `courted(player)`: she is the heir being won.
 * `credit(player, bit, affection)`: notes a step once. `accept(player, npcId)`: she takes the ring.
 */
module.exports = function createAstrid(api, { talks, bits, courted, credit, accept }) {
  const NPC_ID = api.core.NpcIdentifiers.PRINCESS_ASTRID;
  const says = (text) => ({ type: "line", speaker: "Princess Astrid", text, speaker_ids: [NPC_ID] });
  /** Player -> the gift they last offered her, or her brother: { slot, itemId }. */
  const offered = new WeakMap();

  /** The line a step is noted with -> its bit and the affection it is worth. */
  const CREDITS = new Map([
    ["That is true. However, I am willing to give you a chance; if you impress me enough, I will consider trusting you as our regent.", [bits.MET, 10]],
    ["I'm so glad you agree!", [bits.S1_D1, 1]],
    ["How do you know I wouldn't hit you as well?", [bits.S1_D2, 1]],
    ["Yes, my father made a wise decision when he chose him to be his advisor.", [bits.S1_D3, 1]],
    ["Very well, Princess.", [bits.FORMAL, 5]],
    ["Thank you.", [bits.S2_D1, 1]],
    ["He realised that neither of us have an army.", [bits.S2_D2, 1]],
    ["It's good to know someone who shares my interests.", [bits.S2_D3, 1]],
    ["Not yet, my dear; let us just say you have made it onto the shortlist.", [bits.GIFT_TALK, 6]],
    ["I'm glad you like it.", [bits.S3_D1, 1]],
    ["Haha! Oh yes, quite the bard, he is.", [bits.S3_D2, 1]],
    ["Exactly! Perhaps you could take me with you sometime, dear.", [bits.S3_D3, 1]],
  ]);

  const THANKS = new Map([
    ["Thank you! They're lovely!", receiveFlowers],
    ["Thank you! It's lovely!", receiveBow],
    ["Oh, my dear, I thought you'd never ask! Of course I'll marry you!", receiveRing],
  ]);

  /** Takes the offered gift from the slot it was offered from; gone from there, no other is taken for it. Whether it did. */
  function take(player) {
    const gift = offered.get(player);
    offered.delete(player);
    if (!gift) return false;
    const inventory = player.getInventory();
    if (inventory.getItems()[gift.slot]?.getId() !== gift.itemId) return false;
    inventory.deleteAtSlot(gift.slot, 1);
    return true;
  }

  function receive(player, bit, name) {
    if (!take(player)) return void talks.end(player);
    credit(player, bit, 1);
    player.sendMessage(`You give Princess Astrid the ${name}.`);
  }

  function receiveFlowers(player) {
    receive(player, bits.S1_GIVE, "flowers");
  }

  function receiveBow(player) {
    receive(player, bits.S2_GIVE, "bow");
  }

  function receiveRing(player, npcId) {
    if (accept(player, npcId)) player.sendMessage("You give Princess Astrid the ring.");
    else talks.end(player);
  }

  return {
    take,
    /** Whether her offer is one of `itemIds`. */
    isOffered: (player, itemIds) => itemIds.has(offered.get(player)?.itemId),
    forget: (player) => offered.delete(player),
    /** Offers her, or her brother, the item used on them, in the talk of `variant`. */
    offer({ player, itemId, slot, npc, npcId, target }, variant) {
      offered.set(player, { itemId, slot });
      talks.play(player, npcId ?? target?.getId() ?? NPC_ID, PAGE, variant, { npc: npc ?? target ?? null });
    },
    /** Her answer to the emote that counts. */
    answerEmote(player, emote) {
      const replies = EMOTE_REPLIES[emote];
      const reply = says(replies[Math.floor(Math.random() * replies.length)]);
      talks.play(player, NPC_ID, PAGE, ANY_TALK, { select: () => [reply] });
    },
    /** What a line brings happens as it is shown. */
    noteLine(event) {
      const { player, npcId, text } = event;
      if (!courted(player)) return;
      const thanked = THANKS.get(text), step = CREDITS.get(text);
      if (thanked) event.before = () => thanked(player, npcId);
      else if (step) event.before = () => credit(player, ...step);
    },
    /** Her topics' menus: the three answers in any order, then a joke. */
    fillMenu(menu) {
      const answers = menu.options.filter(({ text }) => text !== RANDOM_OPTION);
      if (answers.length === menu.options.length) return;
      const joke = JOKES[Math.floor(Math.random() * JOKES.length)];
      menu.options = [...shuffled(answers), { text: joke, steps: [{ player: joke }, says("...What?")] }];
    },
  };
};
