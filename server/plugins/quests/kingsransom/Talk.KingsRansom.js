/**
 * King's Ransom: every conversation outside the courtroom and the scenes. The words are the Wiki's transcript page, cut
 * into live's order and menus by recording local 1003265; lines written out here are the recording's where the page has
 * other words or none (the tick is beside them).
 */
const { giveReward } = require("../QuestRuntime");
const { STAGE, EVIDENCE, ATTRIBUTE, VARBIT } = require("./State.KingsRansom");
const { npcSays, playerSays, says, menu, run, pick, box, boxes, linesOf, isLine, textOf, END } = require("./Script.KingsRansom");

const GOSSIP_PAGE = "Gossip";
/** The multi NPCs a click may name in place of the form they show. */
const MULTI = { ANNA: 1995, MERLIN: 4341, ARTHUR: 4339, CROMPERTY: 5314 };
const GUARD_PAGE = "Guard (Sinclair Mansion)";
const JAIL = { minX: 1895, maxX: 1912, minY: 4260, maxY: 4286 };
const KEEP = { minX: 1689, maxX: 1701, minY: 4250, maxY: 4264 };
const BASEMENT = { minX: 1855, maxX: 1880, minY: 4225, maxY: 4255 };
const ANNA_SHRUGS = 860; // t1183
const EMPTIED = "The knight empties his pockets and hands you everything that might be useful.";
const NOTHING_LEFT = "I already gave you everything I had in my pockets."; // t2284
const HOW_OUT = "How are you going to get all of us out of here?";

const from = (steps, start) => {
  const index = steps.findIndex((step) => textOf(step).startsWith(start));
  if (index < 0) throw new Error(`King's Ransom: no line "${start}"`);
  return steps.slice(index);
};
const before = (steps, start) => steps.slice(0, steps.length - from(steps, start).length);

const within = (location, box, levels = [0]) => {
  const x = location?.getX?.() ?? location?.x, y = location?.getY?.() ?? location?.y, z = location?.getZ?.() ?? location?.z ?? 0;
  return levels.includes(z) && x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
};

module.exports = function createTalk(api, state, script, { complete }) {
  const { Animation, Equipment, ItemIdentifiers: I, NpcIdentifiers: N, ObjectIdentifiers: O } = api.core;
  const THREAD = I.CRIMINALS_THREAD_2;
  const carries = (player, id) => player.getInventory().getAmount(id) > 0;
  const owns = (player, id) => api.core.Bank.owns(player, id);
  const lines = (name) => linesOf(script.variant(name));

  function questDone(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  // --- Gossip -----------------------------------------------------------------------------------------------------------

  const HISTORY = "snooping-around-asking-gossip-about-the-sinclairs";
  const ABOUT_ANNA = "Tell me about Anna Sinclair.";
  const WHERE_ANNA = "Tell me where Anna Sinclair is being held."; // offered as a talk opens once it is known (t974)

  function topics(player, fresh = false) {
    const back = () => [topics(player)];
    const anna = linesOf(script.option(HISTORY, ABOUT_ANNA));
    const known = fresh && state.stage(player) >= STAGE.ANNA_KNOWN;
    return menu([
      { text: "Tell me about the family.", steps: [...script.option(HISTORY, "Tell me about the family."), pick(back)] },
      { text: "Tell me about the mansion.", steps: [...script.option(HISTORY, "Tell me about the mansion."), pick(back)] },
      { text: known ? WHERE_ANNA : ABOUT_ANNA, steps: [...(known ? [playerSays(WHERE_ANNA), ...anna.slice(1)] : anna),
        run((who) => state.advance(who, STAGE.ANNA_KNOWN)), END] },
      { text: "Never mind.", steps: [playerSays("Never mind.")] },
    ]);
  }

  function gossip(event) {
    const { player } = event;
    const stage = state.stage(player);
    if (stage >= STAGE.COMPLETE) return script.page(event, "after-king-s-ransom", GOSSIP_PAGE);
    if (stage < STAGE.STARTED) {
      // The opening thanks the player for finding Lord Sinclair's murderer.
      return questDone(player, "murder_mystery") && script.page(event, "strange-things-are-afoot-talking-to-gossip");
    }
    if (stage < STAGE.INVESTIGATE) return script.page(event, "strange-things-are-afoot-talking-to-gossip-again");
    if (stage < STAGE.EVIDENCE_SHOWN) return script.page(event, "peril-at-the-end-house-talking-to-gossip-after-talking-to-the-guard");
    if (stage < STAGE.HISTORY) {
      const page = lines(HISTORY);
      return script.play(event, [
        page[0],
        // The page's huff is for a player who called him a gossip; the recording's never had (t943-945).
        ...(state.is(player, ATTRIBUTE.RUDE) ? page.slice(1) : [
          npcSays("Their history? Oh what a lurid tale that is! Why, I could go on for hours."),
          playerSays("Well, I don't really have hours. Can you condense it?"),
          npcSays("Hmph, well, I suppose. What do you want to know?"),
        ]),
        run((who) => state.advance(who, STAGE.HISTORY)),
        topics(player),
      ]);
    }
    if (stage < STAGE.ANNA_KNOWN) return script.play(event, [...lines("snooping-around-talking-to-gossip-again"), topics(player)]);
    if (stage < STAGE.ATTORNEY) return script.play(event, [topics(player, true)]);
    if (stage < STAGE.ARTHUR_FREED) return script.page(event, "devil-s-advocate-talking-to-gossip-after-becoming-an-attorney");
    return script.page(event, "back-at-the-round-table-talking-to-gossip-before-finishing-the-quest");
  }

  /** "Don't tell him.": he is short with the player the next time (Wiki transcript). */
  function snub({ player, npcId, option }) {
    if (npcId === N.GOSSIP && option === "Don't tell him." && state.stage(player) === STAGE.INVESTIGATE) player.setAttribute(ATTRIBUTE.RUDE, 1);
  }

  // --- the mansion's guard ----------------------------------------------------------------------------------------------

  const RETURN = "breaking-and-entering-returning-to-the-guard-with-the-evidence";
  const HARM = (item) => `Oh right! With this evidence and the ${item} you brought me, we know they had intentions to do harm to King Arthur.`;
  const EXHIBITS = [
    { bit: EVIDENCE.FORM, item: I.ADDRESS_FORM, option: "I have proof that the Sinclairs have left.",
      shown: "You present the guard with the change of address form.", // t890
      said: () => from(script.option(RETURN, "I have proof that the Sinclairs have left."), "A form?") },
    { bit: EVIDENCE.NOTE, item: I.SCRAP_PAPER, option: "I have proof that links the Sinclairs to Camelot.",
      shown: "You present the guard with the scrap of paper.",
      said: (player) => {
        const talk = from(script.option(RETURN, "I have proof that links the Sinclairs to Camelot."), "Aha!");
        return state.evidence(player) & EVIDENCE.ARMOUR ? [...before(talk, "Oh, right."), npcSays(HARM("armour"))] : talk; // t910
      } },
    { bit: EVIDENCE.ARMOUR, item: I.BLACK_KNIGHT_HELM, option: "I have proof of foul play.",
      shown: "You present the guard with the black full helm.",
      said: (player) => [
        ...before(from(script.option(RETURN, "I have proof of foul play."), "Hmm, this armour"), "Oh right!"),
        npcSays(state.evidence(player) & EVIDENCE.NOTE ? HARM("note") // the page's own line
          : "That's true, but we don't know that the Sinclairs have actually gone to Camelot. For all we know the knights were there just for social reasons."), // t902
      ] },
  ];

  /** The council's month, once he has all three; a player who walked off hears it again (t911, t913). */
  const caseMade = () => [...from(script.option(RETURN, "I have proof of foul play."), "Thank you, "), run((player) => state.advance(player, STAGE.EVIDENCE_SHOWN))];

  function present(player, { bit, item, option, shown, said }) {
    if (!carries(player, item)) return [playerSays(option), npcSays("Really? Where?"), playerSays("Errr, I seem to have left it somewhere.")];
    return [
      playerSays(option),
      run((who) => { who.getInventory().deleteNumber(item, 1); state.showEvidence(who, bit); }),
      box(item, shown),
      ...said(player),
      pick((who) => state.evidence(who) === EVIDENCE.ALL ? caseMade() : []),
    ];
  }

  function mansionGuard(event) {
    const { player } = event;
    const stage = state.stage(player);
    if (stage >= STAGE.COMPLETE) return script.page(event, "standard-dialogue-after-king-s-ransom", GUARD_PAGE);
    if (stage < STAGE.STARTED) return false;
    if (stage < STAGE.INVESTIGATE) {
      return script.play(event, [...lines("peril-at-the-end-house-talking-to-the-guard"), run((who) => state.advance(who, STAGE.INVESTIGATE))]);
    }
    if (stage < STAGE.EVIDENCE_SHOWN) {
      if (state.evidence(player) === EVIDENCE.ALL) return script.play(event, caseMade());
      return script.play(event, [npcSays("Any luck getting into the mansion? Did you get some evidence?"), menu([
        ...EXHIBITS.filter(({ bit }) => !(state.evidence(player) & bit)).map((exhibit) => ({ text: exhibit.option, steps: [pick((who) => present(who, exhibit))] })),
        { text: "Never mind.", steps: [playerSays("Never mind.")] },
      ])]);
    }
    if (stage >= STAGE.ANNA_KNOWN && stage < STAGE.ATTORNEY) return script.page(event, "snooping-around-talking-to-the-guard-after-learning-about-anna");
    if (stage === STAGE.ATTORNEY) return script.page(event, "ace-detective-part-2-talking-to-sinclair-guard");
    if (stage < STAGE.ARTHUR_FREED) return script.page(event, "breaking-and-entering-talking-to-the-guard-after-giving-him-the-evidence");
    return script.page(event, "back-at-the-round-table-talking-to-sinclair-guard-before-turning-in-the-quest");
  }

  // --- the servants and the courthouse ----------------------------------------------------------------------------------

  const SERVANTS = new Map([
    [N.DONOVAN_THE_FAMILY_HANDYMAN, "donovan"], [N.PIERRE, "pierre"], [N.HOBBES, "hobbes"], [N.LOUISA, "louisa"], [N.MARY, "mary"],
    [N.STANFORD, "stanford"],
  ]);

  /** Their pages lost the indentation that makes the five questions one menu, as the other servants' have it. */
  const FLAT_TESTIMONY = new Set(["louisa", "donovan"]);
  function oneMenu(steps) {
    const first = steps.findIndex((step) => step.type === "choice");
    const options = [];
    for (const step of steps.slice(first)) {
      if (step.type === "choice") options.push(...step.options.map((option) => ({ text: option.text, steps: linesOf(option.steps ?? []) })));
      else if (isLine(step)) options.at(-1).steps.push(step);
    }
    const ask = () => [menu(options.map((option) => ({ text: option.text, steps: [...option.steps, pick(ask)] })))];
    return [...steps.slice(0, first), pick(ask)];
  }

  function servant(event) {
    const name = SERVANTS.get(event.npcId);
    const stage = state.stage(event.player);
    if (stage < STAGE.STARTED || stage >= STAGE.COMPLETE) return false;
    if (stage >= STAGE.ATTORNEY && FLAT_TESTIMONY.has(name)) return script.play(event, oneMenu(script.variant(`ace-detective-part-2-${name}-s-testimony`)));
    if (stage >= STAGE.ATTORNEY) return script.page(event, `ace-detective-part-2-${name === "hobbes" ? name : `${name}-s`}-testimony`);
    if (stage >= STAGE.EVIDENCE_SHOWN) return script.page(event, `snooping-around-${name}`);
    const asked = stage >= STAGE.INVESTIGATE;
    if (name === "pierre") return script.page(event, `peril-at-the-end-house-talking-to-pierre-${asked ? "after" : "before"}-talking-to-the-guard`);
    if (name === "stanford") {
      return script.page(event, asked ? "peril-at-the-end-house-stanford-after-talking-to-the-guard"
        : "peril-at-the-end-house-talking-to-stanford-before-talking-to-the-guard");
    }
    return asked && script.page(event, `breaking-and-entering-talking-to-${name}`);
  }

  function itemOnNpc(event) {
    const id = event.npc?.getId?.() ?? event.target?.getId?.() ?? event.npcId;
    const item = event.itemId ?? event.item?.getId?.();
    if (!SERVANTS.has(id) || !EXHIBITS.some((exhibit) => exhibit.item === item)) return;
    const stage = state.stage(event.player);
    if (stage < STAGE.STARTED || stage >= STAGE.COMPLETE) return;
    event.handled = true;
    script.play({ player: event.player, npc: event.npc ?? event.target, npcId: id }, [npcSays("I don't know anything about that.")]);
  }

  function courtGuard(event) {
    const { player, npcId } = event;
    const stage = state.stage(player);
    if (stage < STAGE.HISTORY) return false;
    if (stage >= STAGE.COMPLETE || state.disguised(player)) {
      return npcId === N.GUARD_63 && script.play(event, [ // t3755
        npcSays("Welcome to the Seers' Village courthouse. Court is not in session today, so you're not allowed downstairs."),
      ]);
    }
    return script.page(event, `devil-s-advocate-talking-to-guard-${npcId === N.GUARD_63 ? 1 : 2}-at-the-courthouse`);
  }

  const handThread = (player) => giveReward(player, THREAD, 1);
  const THREAD_GIVEN = "She hands you a thread.";

  function anna(event) {
    const { player, npc } = event;
    const stage = state.stage(player);
    // Ours: 20 too, for a save from before Gossip's own topic was the lead to her.
    if (stage < STAGE.HISTORY || stage >= STAGE.COMPLETE) return false;
    if (stage >= STAGE.STATUE) return script.page(event, "in-justice-has-prevailed-talking-to-anna-again");
    if (stage >= STAGE.VERDICT) {
      return script.play(event, [...lines("in-justice-has-prevailed-talking-to-anna-in-her-cell"), run((who) => state.advance(who, STAGE.STATUE))]);
    }
    if (stage >= STAGE.ATTORNEY) {
      if (carries(player, THREAD)) return script.page(event, "devil-s-advocate-talking-to-anna-after-agreeing-to-help-her");
      return script.play(event, [...lines("devil-s-advocate-claiming-another-criminal-s-thread"), run(handThread), box(THREAD, THREAD_GIVEN)]);
    }
    const MEET = "devil-s-advocate-talking-to-anna";
    const deal = script.option(MEET, "Okay, I guess I don't have much of a choice.");
    return script.play(event, [
      ...lines(MEET).map((step) => textOf(step).startsWith("Why should I believe you?")
        ? { ...step, onShow: () => npc?.performAnimation?.(new Animation(ANNA_SHRUGS)) } : step),
      menu([
        { text: "Okay, I guess I don't have much of a choice.", steps: [
          { ...deal[0], onShow: (who) => state.advance(who, STAGE.ATTORNEY) },
          ...before(deal, "You can use it").slice(1),
          run(handThread), box(THREAD, THREAD_GIVEN),
          ...from(deal, "You can use it"),
        ] },
        { text: "No, thank you.", steps: [playerSays("No, thank you.")] },
      ]),
    ]);
  }

  // --- the cell ---------------------------------------------------------------------------------------------------------

  /** Each knight's head in the cell, and what the page or the recording has him say; those hung on the wall are locs. */
  const KNIGHTS = {
    bedivere: { head: N.SIR_BEDIVERE, items: [I.SHARK, I.AIR_RUNE], thanks: "Thanks.", plan: () => [ // t2170
      playerSays("If we break out of this cell, do you reckon you can take on the Black Knights in the keep?"),
      npcSays("You just let me at them. We'll see how they like surprise attacks."),
    ] },
    tristram: { head: N.SIR_TRISTRAM, items: [I.IRON_DAGGER, I.BALL_OF_WOOL], thanks: "Thanks... I think.",
      ask: "I'm looking for inspiration. Have you got any useful objects in your pockets?", first: () => [ // t2044
        npcSays("It is good to see you again, brave adventurer, but under such sad circumstances. To first have our great King turned to stone and to then have our most prized treasure, the Holy Grail, stolen from us, is indeed the"),
        npcSays("worst of days."),
      ] },
    palomedes: { head: N.SIR_PALOMEDES, refuse: "I'm sorry, I don't have any pockets.",
      ask: "I'm working on it. Have you got any useful objects in your pockets?", first: () => [ // t2053
        playerSays("How are things hanging, Palomedes?"),
        npcSays("Hanging? I'm not hanging. But I am very angry at being captured by those Black 'Knights', as they call themselves."),
      ] },
    lancelot: { head: N.SIR_LANCELOT, items: [I.THREAD, I.HALF_AN_APPLE_PIE], thanks: "Pie? How very useful to our cause.",
      emptied: "The knight empties his pockets and hands you everything he thinks might be useful." },
    lucan: { head: N.SIR_LUCAN, refuse: "I'm afraid not. I didn't have anything with me when we were captured." },
    pelleas: { head: N.SIR_PELLEAS_3, items: [I.JUG, I.LOGS], thanks: "Great, these will be a huge help.",
      ask: "We need to get through the cell door, but I haven't got anything to open it. Have you got any useful objects in your pockets?" },
    gawain: { head: N.SIR_GAWAIN_3, items: [I.VIAL, I.RAW_COD], thanks: "Gee, thanks. You've contributed so much to my plan." },
    // Wiki, Sir Kay: a law rune and vodka; the recording was cut off before his pockets.
    kay: { head: N.SIR_KAY_3, items: [I.LAW_RUNE, I.VODKA], thanks: "Err, thanks.",
      ask: "The quickest way is through the cell door, but I don't have anything to pick the lock with. Have you got any useful objects in your pockets?" },
  };
  const ON_THE_WALL = new Map([[O.SIR_BEDIVERE, "bedivere"], [O.SIR_TRISTRAM, "tristram"], [O.SIR_PALOMEDES, "palomedes"], [O.SIR_LANCELOT, "lancelot"],
    [O.SIR_LUCAN, "lucan"]]);
  const IN_THE_CELL = new Map([[N.SIR_PELLEAS_3, "pelleas"], [N.SIR_GAWAIN_3, "gawain"], [N.SIR_KAY_3, "kay"]]);

  function pockets(player, name) {
    const knight = KNIGHTS[name];
    const asked = [npcSays(HOW_OUT), playerSays(knight.ask ?? "I'm not sure yet. Have you got any useful objects in your pockets?")];
    if (knight.refuse) return [...asked, npcSays(knight.refuse)];
    if (state.emptied(player, name)) return [...asked, npcSays(NOTHING_LEFT)];
    return [
      ...asked,
      run((who) => {
        if (state.emptied(who, name)) return;
        state.empty(who, name);
        for (const item of knight.items) giveReward(who, item, 1);
      }),
      boxes(...knight.items, knight.emptied ?? EMPTIED),
      playerSays(knight.thanks),
    ];
  }

  function knight(event, name) {
    const { player } = event;
    const stage = state.stage(player);
    if (stage < STAGE.JAIL || stage >= STAGE.COMPLETE) return false;
    const { head, first, plan } = KNIGHTS[name];
    const steps = stage >= STAGE.CELL_OPEN ? lines(`prison-break-talking-to-the-knights-in-the-cell-after-an-unsuccessful-escape-sir-${name}`)
      : stage >= STAGE.LIFTING ? pockets(player, name)
        : stage >= STAGE.PLAN ? plan?.() ?? lines(`the-round-tables-have-turned-talking-to-the-knights-after-talking-to-merlin-sir-${name}`)
          : first?.() ?? lines(`the-round-tables-have-turned-talking-to-the-knights-before-talking-to-merlin-sir-${name}`);
    return script.play({ player, npc: event.npc ?? null, npcId: head, head }, steps);
  }

  const BRIEFING = "the-round-tables-have-turned-talking-to-merlin";
  const PLANS = ["Reclaim Camelot", "Retrieve the Holy Grail", "Save King Arthur"];
  const planMenu = (again = false) => menu([
    ...PLANS.map((text) => ({ text, steps: [...script.option(BRIEFING, text), pick(() => [planMenu(true)])] })),
    ...(again ? [{ text: "Never mind", steps: [playerSays("Never mind.")] }] : []),
  ], again ? "What do you want to discuss next?" : "Which would you like to discuss?"); // t2115

  function situation(again = false) {
    const plan = script.option(BRIEFING, "What do we do now?");
    const back = () => [situation(true)];
    return menu([
      ...["Tell me where King Arthur is.", "Tell me about Morgan Le Faye and the Sinclairs."].map((text) => (
        { text, steps: [...script.option(BRIEFING, text), pick(back)] })),
      { text: "What do we do now?", steps: [
        ...plan.map((step) => textOf(step).startsWith("Let's talk about a plan") ? { ...step, onShow: (who) => state.advance(who, STAGE.PLAN) } : step),
        planMenu(),
      ] },
      ...(again ? [{ text: "Never mind.", steps: [playerSays("Never mind.")] }] : []), // t2077
    ]);
  }

  function reminders() {
    const back = () => [reminders()];
    return menu([
      { text: "Let's talk about our plan.", steps: [pick(() => [planMenu()])] },
      { text: "Remind me where King Arthur is.", steps: [...script.option(BRIEFING, "Tell me where King Arthur is."), pick(back)] },
      { text: "Remind me about Morgan Le Faye and the Sinclairs.", steps: [...script.option(BRIEFING, "Tell me about Morgan Le Faye and the Sinclairs."), pick(back)] },
      { text: "Never mind.", steps: [playerSays("Never mind.")] }, // ours, so the menu can be left
    ]);
  }

  function merlin(event) {
    const { player } = event;
    const stage = state.stage(player);
    if (within(event.location, JAIL)) {
      if (stage < STAGE.JAIL || stage >= STAGE.LIFTING) return false;
      return script.play(event, stage < STAGE.PLAN ? [...lines(BRIEFING), situation()] : [reminders()]);
    }
    if (stage < STAGE.COMPLETE) return false;
    const waves = { player, complete: false };
    api.emitCustomEvent("knight-waves:is-complete", waves);
    // Nothing to offer yet: he goes straight to his story (t3965).
    if (!waves.complete && owns(player, I.HAIR_CLIP)) return script.page(event, "post-quest-dialogue-talking-to-merlin");
    return script.page(event, "after-king-s-ransom", "Merlin");
  }

  // --- the keep, the wizard and the King --------------------------------------------------------------------------------

  const IN_THE_KEEP = new Map([
    [N.SIR_LUCAN_2, "lucan"], [N.SIR_LANCELOT_2, "lancelot"], [N.SIR_BEDIVERE_2, "bedivere"], [N.SIR_TRISTRAM_2, "tristram"],
    [N.SIR_PELLEAS_2, "pelleas"], [N.SIR_GAWAIN_2, "gawain"], [N.SIR_KAY_2, "kay"],
  ]);

  function keepKnight(event) {
    const stage = state.stage(event.player);
    if (stage < STAGE.CELL_OPEN || stage >= STAGE.COMPLETE || !within(event.player.getLocation(), KEEP, [0, 1, 2])) return false;
    return script.play(event, lines(`prison-break-talking-to-knights-sir-${IN_THE_KEEP.get(event.npcId)}`).map((step) => (
      step.speaker === "Renegade Knight" ? says(step.speaker, N.RENEGADE_KNIGHT_2, step.text) : step)));
  }

  const CROMPERTY = "the-king-in-the-stone-talking-to-wizard-cromperty";
  const LOST_SCROLL = "I seem to have lost the scroll you gave me; could I have another?";

  /** The scroll on "There you go." (t3382). */
  const scroll = (player) => owns(player, I.ANIMATE_ROCK_SCROLL)
    ? [npcSays("Oh, it looks like you still have the scroll I gave you.")]
    : [npcSays("There you go.", { onShow: (who) => {
      if (!owns(who, I.ANIMATE_ROCK_SCROLL)) giveReward(who, I.ANIMATE_ROCK_SCROLL, 1);
      state.flag(who, ATTRIBUTE.SCROLL, VARBIT.CHAT_CHOICE);
    } })];

  function spellQuestions(player) {
    const again = `${CROMPERTY}-again`;
    const back = () => [spellQuestions(player)];
    const option = (text) => ({ text, steps: [...script.option(again, text), pick(back)] });
    return menu([
      ...(owns(player, I.ANIMATE_ROCK_SCROLL) ? [] : [{ text: LOST_SCROLL, steps: [
        playerSays(LOST_SCROLL), pick(scroll), ...from(lines(CROMPERTY), "So what do I do with this spell?"),
      ] }]),
      option("What did I need for the spell to work?"),
      option("How do I get into the Black Knights' Fortress?"),
      { text: "Never mind.", steps: [playerSays("Never mind.")] },
    ]);
  }

  function cromperty(event) {
    const { player } = event;
    const stage = state.stage(player);
    if (stage < STAGE.GRAIL || stage >= STAGE.ARTHUR_FREED) return false;
    const talk = lines(CROMPERTY);
    if (stage >= STAGE.CROMPERTY) return script.play(event, [...lines(`${CROMPERTY}-again`), pick((who) => [spellQuestions(who)])]);
    return script.play(event, [
      ...before(talk, "So what do I do with this spell?"), pick(scroll), ...from(talk, "So what do I do with this spell?"),
      run((who) => state.advance(who, STAGE.CROMPERTY)),
    ]);
  }

  const ARTHUR = "infiltrating-the-black-knights-fortress-again-talking-to";

  function arthur(event) {
    const { player } = event;
    const stage = state.stage(player);
    if (within(event.location, BASEMENT)) {
      if (stage !== STAGE.ARTHUR_FREED) return false;
      if (state.disguised(player)) return script.play(event, lines(`${ARTHUR}-guard-arthur-again`));
      const spare = [I.BRONZE_MED_HELM, I.IRON_CHAINBODY];
      if (!spare.every((id) => carries(player, id))) return script.play(event, lines(`${ARTHUR}-king-arthur-without-a-guard-disguise`));
      const talk = lines(`${ARTHUR}-king-arthur-with-a-spare-disguise`);
      return script.play(event, talk.map((step, index) => index < talk.length - 1 ? step : { ...step, onShow: (who) => { // t3710
        if (state.disguised(who) || !spare.every((id) => carries(who, id))) return;
        for (const id of spare) who.getInventory().deleteNumber(id, 1);
        state.disguise(who);
      } }));
    }
    if (stage >= STAGE.COMPLETE) return script.page(event, "post-quest-dialogue-talking-to-king-arthur-after-the-quest");
    if (stage !== STAGE.ARTHUR_FREED || !state.disguised(player)) return false;
    return script.play(event, [...lines("back-at-the-round-table-talking-to-king-arthur"), run(complete)]);
  }

  /** The fortress's guards take the player for one of their own (Wiki transcript; not recorded). */
  function fortressGuard(event) {
    const { player } = event;
    const stage = state.stage(player);
    if (stage < STAGE.CROMPERTY || stage >= STAGE.COMPLETE) return false;
    const worn = (slot) => player.getEquipment().get(slot)?.getId?.();
    if (blackArmour(player)) return script.page(event, "infiltrating-the-black-knights-fortress-again-while-wear-black-knight-armour");
    if (worn(Equipment.HEAD_SLOT) === I.BRONZE_MED_HELM && worn(Equipment.BODY_SLOT) === I.IRON_CHAINBODY) {
      return script.page(event, "infiltrating-the-black-knights-fortress-again-while-wearing-a-guard-disguise");
    }
    return false;
  }

  /** Full black armour: plain, trimmed, gold-trimmed or elite; the heraldic kits do not pass (Wiki). */
  const PIECE = { HEAD_SLOT: /^(elite )?black full helm( \([tg]\))?$/i, BODY_SLOT: /^(elite )?black platebody( \([tg]\))?$/i,
    LEG_SLOT: /^(elite )?black plate(legs|skirt)( \([tg]\))?$/i };
  function blackArmour(player) {
    return Object.entries(PIECE).every(([slot, name]) => {
      const item = player.getEquipment().get(Equipment[slot]);
      return name.test(item?.getDefinition?.()?.getName?.() ?? "");
    });
  }

  function squire(event) {
    if (state.stage(event.player) < STAGE.COMPLETE) return false;
    const request = { player: event.player, npcId: event.npcId, npc: event.npc, handled: false };
    api.emitCustomEvent("knight-waves:squire", request);
    return request.handled || script.page(event, "post-quest-dialogue-talking-to-squire");
  }

  // --- who answers ------------------------------------------------------------------------------------------------------

  const TALKS = new Map([
    [N.GOSSIP, gossip], [N.GUARD_63, courtGuard], [N.GUARD_64, courtGuard], [N.SQUIRE_13, squire],
    // Murder Mystery's own talks run on this guard until it is done.
    [N.GUARD_61, (event) => questDone(event.player, "murder_mystery") && mansionGuard(event)],
    ...[MULTI.ANNA, N.ANNA, N.ANNA_2, N.ANNA_3].map((id) => [id, anna]),
    ...[MULTI.MERLIN, N.MERLIN, N.MERLIN_2].map((id) => [id, merlin]),
    ...[MULTI.ARTHUR, N.KING_ARTHUR, N.ARTHUR, N.KING_ARTHUR_2, N.KING_ARTHUR_3].map((id) => [id, arthur]),
    ...[MULTI.CROMPERTY, N.WIZARD_CROMPERTY, N.WIZARD_CROMPERTY_2].map((id) => [id, cromperty]),
    ...[...SERVANTS.keys()].map((id) => [id, servant]),
    ...[...IN_THE_CELL].map(([id, name]) => [id, (event) => knight(event, name)]),
    ...[...IN_THE_KEEP.keys()].map((id) => [id, keepKnight]),
    ...[N.FORTRESS_GUARD_2, N.FORTRESS_GUARD_3, N.FORTRESS_GUARD_4, N.FORTRESS_GUARD_5].map((id) => [id, fortressGuard]),
  ]);

  function talk(event) {
    const option = event.definition?.getActions?.()?.[event.clickType - 1];
    if (option !== "Talk-to") return;
    const answer = TALKS.get(event.npcId) ?? TALKS.get(event.npc?.getId?.());
    if (answer?.(event)) event.handled = true;
  }

  /** The knights hung on the cell's wall. */
  function hungKnight(event) {
    const name = ON_THE_WALL.get(event.objectId);
    if (!name || !knight({ player: event.player }, name)) return false;
    event.handled = true;
    return true;
  }

  /** The Wiki's "If the player has lost the thread" in the servants' testimony, and Merlin's memorabilia. */
  function condition({ player, stepId }) {
    if (stepId === "Juwj4h") return !carries(player, THREAD);
    if (stepId === "regXwW") return !owns(player, I.HAIR_CLIP); // Wiki, Hair clip
    return null;
  }

  /** Merlin's replacement hair clip. */
  function hairClip(event) {
    if (event.stepId !== "3bPxLY") return;
    event.handled = true;
    if (!owns(event.player, I.HAIR_CLIP)) giveReward(event.player, I.HAIR_CLIP, 1);
  }

  return { talk, hungKnight, snub, itemOnNpc, condition, hairClip, blackArmour, fortressGuard };
};
Object.assign(module.exports, { JAIL, KEEP, BASEMENT, within });
