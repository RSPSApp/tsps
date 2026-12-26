/**
 * Princess Astrid's courtship in Throne of Miscellania, as rsprox.com recording f239706f (rev 243) shows it: what counts,
 * counts with the line that says so.
 */
const RANDOM_OPTION = "[Random option]";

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
 * `bits`: the quest's courtship bits. `courted(player)`: she is the heir being won.
 * `credit(player, bit, affection)`: notes a step once.
 */
module.exports = function createAstrid(api, { bits, courted, credit }) {
  const NPC_ID = api.core.NpcIdentifiers.PRINCESS_ASTRID;
  const says = (text) => ({ type: "line", speaker: "Princess Astrid", text, speaker_ids: [NPC_ID] });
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

  return {
    /** What a line brings happens as it is shown. */
    noteLine(event) {
      const { player, text } = event;
      if (!courted(player)) return;
      const step = CREDITS.get(text);
      if (step) event.before = () => credit(player, ...step);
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
