/**
 * Legends' Quest: Gujuo's conversations, on TalkCaves' machinery. The words are the dump's; this unit picks the
 * variant for each stage and runs what a line does when the user's capture (rev 243) does it:
 *
 * - He walks up by himself (t1289, t3811): "Gujuo approaches." and his line, with no "Hello there."; stage 4 on
 *   the first meeting. Talk-to opens with the player's "Hello there." (t1411, t1674, t6111).
 * - First meeting (t1289-1393): the messagebox for the handshake; stage 5 as "They mark the secret entrance to
 *   the caves..." is continued.
 * - After Ungadulu is met (t1674-1838): stage 8 as "The water contains special properties..." is continued
 *   (t1793); the sketch's objectbox (t1825) and the sketch itself as the line after it is continued (t1827).
 * - The gold bowl (t3170-3212): his offer; "Yes please!" has the player say "Yes, I'd like you to bless my gold
 *   bowl."; the game message, five overheads three ticks apart, the trance objectbox (item 721) three ticks
 *   after the last, the bowl blessed in its slot as it is continued and the second objectbox (item 722); then,
 *   as after "No thanks...", his stage's question and menu.
 * - The dried pool (t3811-3930): stage 15 as his first answer about the source is continued (t3835); the three
 *   menus that differ from the dump's (after the Snake Weed, Ardrigal and "I searched the caves" answers).
 * - Later (t6111-6144): the messagebox "Gujuo scratches his head for a moment."; any item but the bowl used on
 *   him (t6258).
 * - The new totem (t8163-8176): the gilded totem's objectbox, the totem and stage 45 as "Please accept this token
 *   of our friendship." is continued (t8174), the extra germinated seeds taken a line later (t8175).
 * - Each farewell (t1393, t1764, t1838, t3930, t6144, t8176): the Jungle unit takes him away as one of his
 *   parting lines shows; after "Goodbye." he stays (t1725).
 *
 * Wiki (Transcript:Legends' Quest; no capture): the Prayer level for the blessing and its refusal, the bowl
 * used on him, being led out of the jungle, his conversations at stages 10 to 13, 15 and 25 to 35, the totem
 * given again.
 */
const { talkMaySetOff } = require("../../world/LastClick");

const P = "contacting-the-kharazi-tribe-";
const V = Object.freeze({
  FIRST: `${P}swinging-the-bullroarer-inside-the-kharazi-jungle`,
  AGREED: `${P}talking-to-gujuo-after-agreeing-to-help-find-ungadulu`,
  SUN: "metal-of-the-sun",
  BOWL: "metal-of-the-sun-talking-to-gujou-with-a-golden-bowl",
  USE_BOWL: "metal-of-the-sun-using-a-golden-bowl-on-gujou",
  USE_OTHER: "metal-of-the-sun-using-any-other-item-on-gujou",
  BOOK: "book-of-binding-talking-to-gujou",
  FREED: "growing-a-yommi-tree-talking-to-gujou",
  GERMINATED: "growing-a-yommi-tree-talking-to-gujuo-after-germinating-the-seeds",
  DRIED: "growing-a-yommi-tree-talking-to-gujuo",
  POTION: "growing-a-yommi-tree-talking-to-gujou-again-after-learning-how-to-make-a-bravery-potion",
  SOURCE: "the-source-of-the-spring-talking-to-gujou-after-reaching-the-source",
  WATER: "growing-the-yommi-tree-talking-to-gujuo",
  TOTEM: "growing-the-yommi-tree-talking-to-gujuo-after-making-a-new-totem-pole",
  GILDED: "finishing-up",
  FRIEND: "finishing-up-talking-to-gujuo-again",
});

/** Step ids of the dump. */
const STEP = Object.freeze({
  HANDSHAKE: "B9zXRh", LED_OUT: "xvFNdr", LED_OUT_MOVE: "Ss9xRo",
  NO_SKETCH: "2R6aD9", HAS_SKETCH: "ckH_mY", SKETCH: "PkIGcg",
  WEAK_PRAYER: "kmrjEe", PRAYER: "31IbrV", MEDITATION: "gcOjOG", TRANCE: "eakisE", BLESSED: "fV9en4",
  BOWL_CONTINUES: ["_Hz4YC", "IWwM9X"],
  SCRATCHES: "MTuc-E", REPLACED: "7JMvJm", GILDED: "PrLJcc", TOTEM_AGAIN: "GMe_PH",
});

const TEXT = Object.freeze({
  APPROACHES: "Gujuo approaches.", // t1289, t3811; the dump has "Guojo approaches."
  DISAPPEARS: "Gujuo disappears into the Kharazi Jungle as swiftly as he appeared...",
  BLESS: "Yes, I'd like you to bless my gold bowl.", // t3185; the dump has no player line here
  OHM: "Ohhhhhmmmmmm", // t3190; the dump has a full stop
  EXTRA_SEEDS: "I'll take those extra germinated Yommi tree seeds to Ungadulu. We can't let them fall into the wrong hands.", // t8175
  NOTHING: "Nothing interesting happens.", // t6258
});
/** His parting lines: the capture has four of them and the Wiki a fifth, in closings the dump writes with others. */
const FAREWELLS = Object.freeze([
  "I am tired, Bwana, I must go and rest...", // t1393, t1423
  "Ouch! The mosquitoes are biting! I'm going for a swim...", // t1764
  "I must go and hunt now, Bwana...", // t1838, t6144
  "I have work to do Bwana, best of luck on your quest...", // t3930, t8176
  "I have to collect herbs now, Bwana...", // Wiki
  "I must check in on my people... these are dangerous times.", // Wiki
]);
/** t3190-3202: who chants, every three ticks from the game message; the trance box three ticks after the last. */
const CHANT = Object.freeze([["gujuo", TEXT.OHM], ["player", "Oooooommmmmmmmmm"], ["gujuo", TEXT.OHM], ["player", "Oooooohhhhmmmmmmmmmm"], ["gujuo", TEXT.OHM]]);
const CHANT_TICKS = 3;
const BLESSING_PRAYER = 42; // Wiki: "With less than 42 prayer"
// Wiki: "transported out of the jungle, next to the foresters south of Shilo Village". Ours: the tile beside them.
const OUT_OF_JUNGLE = Object.freeze([2865, 2941, 0]);

function define(api, common, engine) {
  const { STAGE, NPC, ITEM } = common;
  const { Skill } = api.core;
  const { play, staged, steps, flat, isLine, spoken, at, statement, silent, level, stage } = engine;

  // ---- which conversation ---------------------------------------------------------------------------
  function variantFor(player) {
    const s = stage(player);
    if (s >= STAGE.GILDED) return V.FRIEND;
    if (s >= STAGE.REPLACED) return V.GILDED;
    if (s >= STAGE.TOTEM) return V.TOTEM;
    if (s >= STAGE.SOURCE_WATER) return V.WATER;
    if (s >= STAGE.LOWER_CAVES) return V.SOURCE;
    if (s >= STAGE.SOURCE) return V.POTION;
    if (s >= STAGE.POOL_DRIED) return V.DRIED;
    if (s >= STAGE.GERMINATED) return V.GERMINATED;
    if (s >= STAGE.DEMON_FIRE) return V.FREED;
    if (s >= STAGE.SACRED_WATER) return V.BOOK;
    if (s >= STAGE.MET_UNGADULU) return V.SUN;
    if (s >= STAGE.AGREED) return V.AGREED;
    return V.FIRST;
  }
  const hello = () => steps(V.SUN)[0]; // the player's "Hello there."
  const isHello = (step) => typeof step?.player === "string" && step.player === "Hello there.";
  /** A variant's own steps from Gujuo's first line on, as he opens when he walks up by himself. */
  function opening(player, variant) {
    const list = steps(variant);
    let body = list.slice(list.findIndex((step) => step.type === "line" && step.speaker === "Gujuo"));
    if (variant === V.FIRST) {
      // The dump repeats "Sorry, it was a mistake?" as a second menu of its own; live has the one menu (t1292).
      body = body.slice(0, body.findIndex((step) => step.type === "choice") + 1);
    } else if (variant === V.GILDED && common.has(player, ITEM.YOMMI_SEEDS_GERMINATED)) {
      // t8175: with germinated seeds left over he takes them before he goes.
      const leaving = body.findIndex((step) => isLine(step) && isFarewell(spoken(step)));
      body = [...body.slice(0, leaving), { type: "line", speaker: "Gujuo", text: TEXT.EXTRA_SEEDS, speaker_ids: [NPC.GUJUO] }, ...body.slice(leaving)];
    }
    return body;
  }
  const isFarewell = (text) => FAREWELLS.includes(text);

  /** The gold bowl is offered a blessing wherever his talk of the vessel applies. */
  const offersBlessing = (player) => stage(player) >= STAGE.MET_UNGADULU && common.has(player, ITEM.GOLD_BOWL);

  function converse(player, npc, { approached = false, firstMeeting = false } = {}) {
    const s = stage(player);
    if (s < STAGE.BULLROARER) return false;
    if (approached && !firstMeeting) common.message(player, TEXT.APPROACHES);
    common.advance(player, STAGE.MET_GUJUO);
    const variant = variantFor(player);
    const lead = approached ? [] : [hello()];
    if (offersBlessing(player)) {
      // After the blessing, and after "No thanks...", he asks his stage's question (t3175, t3210).
      const offer = steps(V.BOWL).filter((step) => !isHello(step));
      return play(player, "gujuo", V.BOWL, { npc, data: { content: variant }, select: () => [...lead, ...offer, ...opening(player, variant)] });
    }
    return play(player, "gujuo", variant, { npc, select: () => [...lead, ...opening(player, variant)] });
  }
  /**
   * For the Jungle unit, as he reaches the player by himself after the bullroarer (t1289, t3811). On the first
   * meeting the Jungle unit has sent "Gujuo approaches." and set stage 4 itself.
   */
  const gujuo = (player, npc = common.findSpawn(player, NPC.GUJUO), { firstMeeting = false } = {}) =>
    converse(player, npc, { approached: true, firstMeeting });
  /** For the Jungle unit, once the pole is replaced and he stands by it: his greeting and the gilded totem. */
  const gujuoTotem = (player, npc = common.findSpawn(player, NPC.GUJUO), { approached = false } = {}) => converse(player, npc, { approached });
  const talk = (player, npc) => converse(player, npc);

  // ---- leaving ----------------------------------------------------------------------------------------
  function leaves(player, options = {}) {
    if (common.units.jungle?.gujuoLeaves) return common.units.jungle.gujuoLeaves(player, options);
    if (!options.silent) common.message(player, TEXT.DISAPPEARS);
    common.despawn(player, NPC.GUJUO);
  }
  function ledOut(event) {
    const { player } = event;
    if (!talkMaySetOff(event)) return;
    event.handled = true;
    common.moveTo(player, OUT_OF_JUNGLE);
    leaves(player, { silent: true });
  }

  // ---- the blessing -------------------------------------------------------------------------------------
  function meditation(player, state) {
    const current = common.talks.during(player, null, true);
    CHANT.forEach(([who, text], index) => common.later(player, CHANT_TICKS * (index + 1), () => {
      if (engine.talking.get(player) !== state || !current()) return;
      if (who === "player") player.forceChat(text);
      else if (state.npc?.isRegistered?.() !== false) state.npc?.forceChat?.(text);
    }));
  }
  const bless = (player) => common.replaceInSlot(player, ITEM.GOLD_BOWL, ITEM.BLESSED_BOWL, 1);
  const blessingSteps = () => flat(steps(V.BOWL)).filter((step) => step.id === STEP.WEAK_PRAYER || step.id === STEP.PRAYER);

  function line(request, state, text) {
    const { step } = request;
    if (typeof step?.player === "string" || !isFarewell(text)) return;
    // Ours: any of his parting lines; the capture has a different one for the same closing (t1764, t1838).
    const parting = FAREWELLS[Math.floor(Math.random() * FAREWELLS.length)];
    request.text = parting;
    // The Jungle unit shows the line itself with his going; without it the line is shown here.
    request.before = () => leaves(request.player, { line: parting });
  }

  function choice(event, state) {
    const { option } = event;
    state.sketched = false;
    if (state.variant === V.BOWL && option === "Yes please!") {
      event.steps = staged([{ player: TEXT.BLESS }, ...blessingSteps()]);
    } else if (state.variant === V.USE_BOWL && option === "Yes, I'd like to bless my golden bowl.") {
      // Wiki: "above", the blessing of "Yes please!" and what follows it there.
      event.steps = staged([{ player: TEXT.BLESS }, ...blessingSteps(), ...opening(event.player, variantFor(event.player))]);
    } else if (state.variant === V.USE_BOWL && option === "No thanks, I'll wait.") {
      // Wiki: "Continues from above", his stage's question.
      const declined = steps(V.USE_BOWL).flatMap((step) => step.options ?? []).find((entry) => entry.text === option);
      event.steps = staged([...(declined?.steps ?? []).filter((step) => step.type !== "action"), ...opening(event.player, variantFor(event.player))]);
    }
  }

  const ownsTotem = (player) => common.carries(player, ITEM.GILDED_TOTEM)
    || (player.getBanks?.() ?? []).some((bank) => (bank?.getAmount?.(ITEM.GILDED_TOTEM) ?? 0) > 0);
  function giveTotem(player) {
    common.advance(player, STAGE.GILDED);
    if (!ownsTotem(player)) common.give(player, ITEM.GILDED_TOTEM);
  }
  function takeSeeds(player) {
    const amount = player.getInventory().getAmount(ITEM.YOMMI_SEEDS_GERMINATED);
    if (amount > 0) common.take(player, ITEM.YOMMI_SEEDS_GERMINATED, amount);
  }

  engine.groups.gujuo = {
    head: NPC.GUJUO,
    variants: [V.FIRST, V.AGREED, V.SUN, V.BOWL, V.BOOK, V.FREED, V.GERMINATED, V.DRIED, V.POTION, V.SOURCE, V.WATER, V.TOTEM, V.FRIEND],
    line,
    // t3190-3202: the chant runs on its own clock from the game message.
    say: () => null,
    choice,
    // Wiki: it "appears regardless if you actually lost it", and he hands over another. Ours: only at stage 45,
    // while the totem is the player's to carry.
    hidden: (player, text) => text === "I've lost the totem pole you gave me." && stage(player) !== STAGE.GILDED,
    alias: {
      "I want to develop friendly relations with your people.": "I've been sent by the Legends' Guild.",
      "Ok thanks for your help.": "Okay, thanks for your help.",
      "Okay thanks for your help.": "Okay, thanks for your help.",
      "Ungadulu called me 'Vacu'. What does that mean?": "Ungadulu called me a 'Vacu'",
      "The sacred water pool has dried up, but I need more water.": "The water pool has dried up, but I need more water.",
      // Ours: the Wiki's "above" for this option names no line of its own; his offer of help is the answer to it.
      "Can you help me reach the source?": "If I looked for the source, could you help me?",
    },
    shown: new Map(),
    after: new Map([
      // t1393
      ["They mark the secret entrance to the caves where Ungadulu communes with the spirits. If you rescue him, he will surely entrust you with the Yommi tree seeds, and we can restore our totem.",
        at(STAGE.MET_GUJUO, (player) => common.advance(player, STAGE.AGREED))],
      // t1793
      ["The water contains special properties, but they will only be retained if it's stored in a blessed vessel made from the metal of the sun. It's no easy task, but I'm sure an adventurer like you could manage it.",
        at(STAGE.MET_UNGADULU, (player) => common.advance(player, STAGE.VESSEL))],
      // t1827
      ["Here, this is what the vessel should look like... I hope that helps.", (player, state) => {
        if (common.has(player, ITEM.SKETCH)) return;
        common.give(player, ITEM.SKETCH);
        state.sketched = true;
      }],
      // t3835
      ["Oh, Bwana, it is a terrible place. Be thankful you don't have to go there.", at(STAGE.POOL_DRIED, (player) => common.advance(player, STAGE.SOURCE))],
      // t8174, t8175
      ["Please accept this token of our friendship.", at(STAGE.REPLACED, giveTotem)],
      ["Take this to your Legends' Guild - let them know that you are a friend of the Kharazi. And please, come back and visit us anytime.", takeSeeds],
    ]),
    menus: new Map([
      // t1292: the dump lists "I've been sent by the Legends' Guild." here too.
      ["Greetings, Bwana. Why do you make such strange sounds and disturb the peace of the jungle?",
        ["I was hoping to attract the attention of a Kharazi tribe member.", "Sorry, it was a mistake?"]],
      // Wiki: the dump's menu here is empty; the two answers of "That's quite alright, Bwana..." (t1300) follow.
      ["Well, it worked! I am Gujuo, proud member of the Kharazi tribe. What did you want to talk about, Bwana?",
        ["I've been sent by the Legends' Guild.", "I'm lost, can you show me the way out?"]],
      // t3866
      ["There's some marsh to the south of Tai Bwo Wannai village - maybe you could check there? It likes to grow near jungle vines, so look carefully.",
        ["Where can I find Ardrigal?", "Where's the source of the pure water?", "If I looked for the source, could you help me?",
          "Will I really need this Potion? I'm already pretty brave.", "Okay, thanks for your help."]],
      // t3911
      ["The herb grows in the shade of the palm, so check carefully.",
        ["Where can I find Snake Weed?", "Where's the source of the pure water?", "If I looked for the source, could you help me?",
          "Will I really need this Potion? I'm already pretty brave.", "Okay, thanks for your help."]],
      // t3885
      ["The source of the sacred water is a terribly dangerous place. Perhaps the elders have hidden the path, or buried it under rubble?",
        ["Okay, I won't go...", "Where's the source of the pure water?", "If I looked for the source, could you help me?"]],
    ]),
    boxes: new Map([
      [STEP.HANDSHAKE, statement], // t1319
      [STEP.LED_OUT, statement],
      [STEP.SKETCH, { items: [ITEM.SKETCH] }], // t1825
      // t3187
      [STEP.MEDITATION, { plain: true, run: meditation }],
      // t3205; t3208: the bowl changes as the box is continued.
      [STEP.TRANCE, { items: [ITEM.GOLD_BOWL], delayTicks: CHANT_TICKS * (CHANT.length + 1), after: bless }],
      [STEP.BLESSED, { items: [ITEM.BLESSED_BOWL] }],
      [STEP.SCRATCHES, statement], // t6127
      [STEP.GILDED, { items: [ITEM.GILDED_TOTEM] }], // t8172
      [STEP.TOTEM_AGAIN, { items: [ITEM.GILDED_TOTEM], run: (player) => common.give(player, ITEM.GILDED_TOTEM) }],
    ]),
    /** His leaving is the Jungle unit's, with the parting line; the dump's own message steps for it are not sent. */
    message: (event) => (/^Guj(uo|ou) disappears/.test(String(event.text ?? "")) ? silent : null),
    actions: new Map([
      [STEP.LED_OUT_MOVE, ledOut],
      ...STEP.BOWL_CONTINUES.map((id) => [id, (event) => { event.handled = true; }]),
    ]),
    answers: new Map([
      [STEP.NO_SKETCH, (player) => !common.has(player, ITEM.SKETCH)],
      // t1827: the menu follows the hand-over; "Similar to the one..." is for a sketch held before the question.
      [STEP.HAS_SKETCH, (player) => common.has(player, ITEM.SKETCH) && !engine.talking.get(player)?.sketched],
      [STEP.WEAK_PRAYER, (player) => level(player, Skill.PRAYER) < BLESSING_PRAYER],
      [STEP.PRAYER, (player) => level(player, Skill.PRAYER) >= BLESSING_PRAYER],
    ]),
  };

  /** An item used on him: the gold bowl is offered a blessing; nothing else interests him (t6258). */
  function useItem(player, npc, itemId) {
    if (itemId === ITEM.GOLD_BOWL && stage(player) >= STAGE.MET_UNGADULU) {
      return play(player, "gujuo", V.USE_BOWL, { npc, data: { content: variantFor(player) } });
    }
    common.message(player, TEXT.NOTHING);
    return play(player, "gujuo", V.USE_OTHER, { npc });
  }

  return { gujuo, gujuoTotem, talk, useItem, variantFor, leaves };
}

module.exports = { define, V, STEP, TEXT, FAREWELLS, CHANT, CHANT_TICKS, BLESSING_PRAYER, OUT_OF_JUNGLE };
