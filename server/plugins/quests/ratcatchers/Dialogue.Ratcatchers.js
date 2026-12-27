/**
 * Ratcatchers' conversations: who says which part when, the lines that move the quest on, and what they hand over.
 *
 * The words are the "Ratcatchers" transcript page, brought in line with the user's two revision 243 recordings (local
 * 1003249 and 1003250) in osrsreboxed-db. `MOVES` lists the line after which each value of `ratcatch_var` was sent.
 *
 * - **The snake charmer** asks one coin more than the player has left: 99,795 with 99,794 held, and 19,808, 19,805, 19,804
 *   and 19,803 the same way. Talking to him gets only the trance; a coin in his bowl gets the conversation.
 * - **Felkrash** names the cat she has trained and the quest ends as the naming closes; without an overgrown cat it ends
 *   after "I can only train overgrown cats into wily cats.".
 * - **Wiki:** a rat pole falls to the floor when the backpack is full (Transcript:Ratcatchers).
 *
 * Ours: a player without any cat gets the sisters' "without your cat" line from the first meeting on; Jack picks up where
 * he was when a talk is dropped right after the hand-over; and the Apothecary mixes at once for a player who comes back
 * with everything.
 */
const { STAGE, ATTRIBUTE, RATS_TO_CATCH } = require("./State.Ratcatchers");
const { PAGE } = require("./Script.Ratcatchers");
const { talkMaySetOff } = require("../../world/LastClick");

const EMPTY_POLE = 6773, FULL_POLE = 6779;
const MANUAL = 6767;
const MANUAL_ZOOM = 400;
const CAST_SEQ = "human_castheal";
const SHRUG_SEQ = 856; // emote_no
const APOTHECARY_TOPIC = "Talk about the Ratcatchers Quest.";
const APOTHECARY_TOPIC_CONDITION = "t1XORf";
const CHARMER_PAGE = "Ali the Snake Charmer", COIN_TALK = "standard-dialogue-using-a-coin-on-the-money-pot";
const PRICE = 100, CHARMED_PRICE = 50;
/** The names the ratcatchers' "Can you tell me where I can find" menus offer, and the stage each joins at. */
const KNOWN_FROM = { "Hooknosed Jack": STAGE.JIMMY_TOLD, "Smokin' Joe": STAGE.JACK_TOLD_2, "The Face": STAGE.JOE_TOLD, Felkrash: STAGE.FELKRASH_TASK };

module.exports = function attachDialogue(api, { state, talk, cats, mansion, warehouse, naming }) {
  const { Animation, Bank, CacheDefinitions, Equipment, ItemIdentifiers: I, NpcIdentifiers: N } = api.core;
  const { giveReward, questStartMessage } = require("../QuestRuntime");

  const GERTRUDE = new Set([N.GERTRUDE, N.GERTRUDE_2]);
  const SISTERS = new Set([N.GRIMESQUIT, N.PHINGSPET]);
  const CHARMERS = new Set([N.ALI_THE_SNAKE_CHARMER, N.BADIR_THE_SNAKE_CHARMER]);
  const POX = new Set([N.POX, N.POX_2]);
  const MONEY_BOWL = 6230;
  const accepted = new WeakSet();
  const soldTo = new WeakMap();
  /** The page's own step ids: the Apothecary plays the quest's steps from a menu on his own page. */
  const ownSteps = talk.stepIds();

  const held = (player, id, amount = 1) => player.getInventory().getAmount(id) >= amount;
  const owned = (player, id) => Bank.owns(player, id);
  const holdsAll = (player, ids) => ids.every((id) => held(player, id));
  const isPole = (id) => id >= EMPTY_POLE && id <= FULL_POLE;
  const hasPole = (player) => isPole(player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() ?? -1)
    || (player.getInventory().getItems?.() ?? []).some((item) => item && isPole(item.getId()));
  /** A bucket of milk, or one use of a bottomless bucket holding regular milk (Wiki, Ratcatchers: Items required). */
  const hasMilk = (player) => {
    const request = { player, type: I.BUCKET_OF_MILK, holds: held(player, I.BUCKET_OF_MILK) };
    if (!request.holds) api.emitCustomEvent("bottomless-milk:holds", request);
    return request.holds;
  };
  const hasCure = (player) => hasMilk(player) && holdsAll(player, cureParts);
  const poisonParts = [I.VIAL, I.KWUARM, I.RED_SPIDERS_EGGS];
  const cureParts = [I.UNICORN_HORN_DUST, I.MARRENTILL];
  const ownsTools = (player) => owned(player, I.SNAKE_CHARM) && owned(player, I.MUSIC_SCROLL);
  const beer = (player) => [I.BEER, I.BEER_2].find((id) => held(player, id));
  const training = (player) => {
    const request = { player, overgrown: false, wily: false };
    api.emitCustomEvent("pets:wily-cat-status", request);
    return request;
  };
  const trainable = (player) => { const cat = training(player); return cat.overgrown && !cat.wily; };
  const animate = (npc, id) => npc?.performAnimation?.(new Animation(id));

  // ---- which part of the transcript ----

  const ours = (variant) => ({ page: PAGE, variant });
  const own = (page, variant) => ({ page, variant });

  function sisters(player, npcId, stage) {
    if (stage === STAGE.STARTED || stage === STAGE.SISTERS_TASK) {
      if (!cats.cats(player).length) return ours("grimesquit-phingspet-talking-to-the-sisters-without-your-cat-with-you");
      if (stage === STAGE.STARTED) return ours("grimesquit-phingspet-after-speaking-with-gertrude");
      return ours(state.ratsCaught(player) >= RATS_TO_CATCH
        ? "grimesquit-phingspet-talking-to-the-sisters-after-completing-their-task" : "grimesquit-phingspet-before-catching-8-rats");
    }
    if (stage < STAGE.COMPLETE) return ours("grimesquit-phingspet-talking-to-the-sisters-again");
    return own(npcId === N.GRIMESQUIT ? "Grimesquit" : "Phingspet", hasPole(player)
      ? "standard-dialogue-after-the-completion-of-ratcatchers" : "standard-dialogue-after-the-quest-without-a-rat-pole");
  }

  function jimmy(stage) {
    if (stage < STAGE.RATS_CAUGHT) return null;
    if (stage === STAGE.RATS_CAUGHT) return ours("jimmy-dazzler-s-task-after-helping-grimesquit-and-phingspet");
    if (stage <= STAGE.AT_MANOR) return ours("jimmy-dazzler-s-task-before-following-the-map");
    if (stage === STAGE.MANOR_CLEARED) return ours("jimmy-dazzler-s-task-returning-to-jimmy");
    return own("Jimmy Dazzler", "standard-dialogue-after-completing-ratcatchers");
  }

  const JACK = {
    [STAGE.JIMMY_TOLD]: "hooknosed-jack-receiving-jack-s-task",
    [STAGE.JACK_TASK]: "hooknosed-jack-before-poisoning-the-rat-holes",
    [STAGE.HOLES_POISONED]: "hooknosed-jack-after-poisoning-the-rat-holes",
    [STAGE.POX_POISONED]: "hooknosed-jack-talking-to-jack-before-speaking-to-the-apothecary",
    [STAGE.HAS_ANTIPOISON]: "hooknosed-jack-returning-to-jack",
    [STAGE.JACK_TOLD]: "hooknosed-jack-talking-to-jack-before-killing-the-king-rat",
    [STAGE.KING_RAT_KILLED]: "hooknosed-jack-returning-to-jack-2",
  };

  function pox(player, stage) {
    const understands = cats.understands(player);
    if (stage >= STAGE.HOLES_POISONED && stage < STAGE.JACK_TOLD) return own("Pox", "standard-dialogue-during-ratcatchers-while-pox-is-poisoned");
    const when = stage >= STAGE.JACK_TOLD ? "after-finishing" : "before-starting";
    return own("Pox", `standard-dialogue-${when}-ratcatchers-${understands ? "with" : "without"}-a-catspeak-amulet`);
  }

  function joe(stage) {
    if (stage < STAGE.JACK_TOLD_2) return null;
    if (stage === STAGE.JACK_TOLD_2) return ours("smokin-joe-meeting-joe");
    if (stage === STAGE.JOE_TASK) return ours("smokin-joe-talking-to-joe-again-before-smoking-out-the-rats");
    if (stage === STAGE.RATS_SMOKED) return ours("smokin-joe-returning-to-smokin-joe");
    return own("Smokin' Joe", "standard-dialogue-after-completing-ratcatchers");
  }

  function face(stage) {
    if (stage < STAGE.JOE_TOLD) return null;
    if (stage >= STAGE.COMPLETE) return own("The Face", "standard-dialogue-after-ratcatchers");
    if (stage === STAGE.JOE_TOLD) return ours("port-sarim-the-face");
    if (stage === STAGE.FELKRASH_TASK) return ours("port-sarim-returning-to-the-face-for-ideas");
    return ours(stage < STAGE.RATS_CHARMED ? "port-sarim-returning-to-the-face-for-ideas-after-hearing-the-story"
      : "back-to-port-sarim-talking-to-the-face-after-charming-the-rats");
  }

  function felkrash(stage) {
    if (stage < STAGE.JOE_TOLD) return null;
    if (stage >= STAGE.COMPLETE) return own("Felkrash", "standard-dialogue-after-ratcatchers");
    if (stage === STAGE.JOE_TOLD) return ours("port-sarim-meeting-felkrash");
    if (stage === STAGE.FELKRASH_TASK) return ours("port-sarim-meeting-felkrash-speaking-with-felkrash-again-before-ridding-the-port-of-rats");
    return ours(stage < STAGE.RATS_CHARMED ? "port-sarim-returning-to-the-face-for-ideas-speaking-to-felkrash-after-hearing-the-face-s-story"
      : "back-to-port-sarim-returning-to-felkrash");
  }

  function selectVariant({ npcId, player }) {
    if (!player) return null;
    const stage = state.stage(player);
    if (POX.has(npcId)) return pox(player, stage);
    if (stage <= 0) return null;
    if (SISTERS.has(npcId)) return sisters(player, npcId, stage);
    if (npcId === N.JIMMY_DAZZLER) return jimmy(stage);
    if (npcId === N.HOOKNOSED_JACK) {
      if (stage >= STAGE.JACK_TOLD_2) return own("Hooknosed Jack", "standard-dialogue-after-completing-ratcatchers");
      return JACK[stage] ? ours(JACK[stage]) : null;
    }
    if (npcId === N.SMOKIN_JOE) return joe(stage);
    if (npcId === N.THE_FACE) return face(stage);
    if (npcId === N.FELKRASH) return felkrash(stage);
    return null;
  }

  // ---- the Wiki's conditions ----

  const not = (test) => (player) => !test(player);
  const has = (id) => (player) => held(player, id);
  const speaks = cats.understands;
  const ingredients = (milk, dust, herb) => (player) =>
    hasMilk(player) === milk && held(player, I.UNICORN_HORN_DUST) === dust && held(player, I.MARRENTILL) === herb;
  const hasPoison = (player) => held(player, I.RAT_POISON) || held(player, I.RAT_POISON_2);
  const inArdougne = (player) => mansion.inArdougne(player);
  const full = (player) => player.getInventory().isFull();
  const handedOver = (player) => state.progress(player) === 75;
  const noDirections = (player) => !owned(player, I.DIRECTIONS);
  /** Whether the charm was the player's before this sale: the line about it comes after the hand-over. */
  const keptCharm = (player) => soldTo.get(player) ?? held(player, I.SNAKE_CHARM);
  const lostCharm = (player) => !owned(player, I.SNAKE_CHARM);
  const lostScroll = (player) => !owned(player, I.MUSIC_SCROLL);
  const lostBasket = (player) => !owned(player, I.SNAKE_BASKET) && !owned(player, I.SNAKE_BASKET_FULL);
  /** The charmer's starter kit: a slot for each part still missing. */
  const noRoomForKit = (player) => player.getInventory().getFreeSlots() < Number(lostCharm(player)) + Number(lostBasket(player));

  const CONDITIONS = {
    "li-06O": (player) => held(player, I.CAT_TRAINING_MEDAL) || held(player, I.CAT_TRAINING_MEDAL_2),
    qPzFE2: speaks, _XnXUZ: speaks, rRPak0: speaks, BhFO88: speaks,
    p6XN7V: not(speaks), "4BWQj8": not(speaks), N9Bofo: not(speaks), YmvVQG: not(speaks),
    W34JbN: (player) => cats.follower(player) !== null, vBRIIK: (player) => cats.follower(player) === null,
    SmLs0E: (player) => holdsAll(player, poisonParts),
    "69pSR8": (player) => state.ratsCaught(player) > 0,
    pLdpkw: (player) => state.ratsCaught(player) === 0,
    zR3O1D: full, BYgsaP: full,
    l4gLK1: noDirections,
    AFPtqQ: (player) => !noDirections(player) && !held(player, I.DIRECTIONS),
    bo7ayW: inArdougne, yDwv53: not(inArdougne),
    "5NkB3q": (player) => state.stage(player) < STAGE.MANOR_CLEARED && !cats.hasGrown(player),
    vF77Xl: (player) => state.stage(player) < STAGE.JIMMY_TOLD,
    FNXjCb: (player) => state.stage(player) >= STAGE.JIMMY_TOLD,
    vQqpQQ: hasPoison, "D8_-jY": not(hasPoison),
    "5oihvY": (player) => holdsAll(player, poisonParts), wtHzOM: (player) => !holdsAll(player, poisonParts),
    PU8SsX: hasCure, "35pa5j": hasCure, jxmWwl: not(hasCure),
    "8I4xiD": has(I.CAT_ANTIPOISON), BjUxQ6: not(has(I.CAT_ANTIPOISON)),
    "f-gOyn": (player) => held(player, I.CAT_ANTIPOISON) || handedOver(player),
    zOKZ9O: (player) => !held(player, I.CAT_ANTIPOISON) && !handedOver(player),
    "urtVm-": (player) => beer(player) !== undefined, t5vHT4: (player) => beer(player) === undefined,
    IiDjIT: cats.wearsCharos, bdEDyk: not(cats.wearsCharos),
    ycyeAF: keptCharm, hsahNP: keptCharm,
    WbGJHc: (player) => lostScroll(player) && state.stage(player) >= STAGE.HAS_CHARM,
    v8GKhp: (player) => !lostScroll(player) || state.stage(player) < STAGE.HAS_CHARM,
    SpbdeZ: (player) => lostCharm(player) && !lostScroll(player),
    NqCxPD: (player) => lostScroll(player) && !lostCharm(player),
    nqrJQU: (player) => lostCharm(player) && lostScroll(player),
    "R-ZW5K": noRoomForKit,
    nJAtvc: (player) => !lostCharm(player) && lostBasket(player), "8yZQDi": (player) => lostCharm(player) && !lostBasket(player),
    "18_JZ8": (player) => lostCharm(player) && lostBasket(player), bQculI: (player) => !lostCharm(player) && !lostBasket(player),
    zwP5KS: trainable,
    y2nrAo: (player) => training(player).wily,
    MaGFY6: (player) => { const cat = training(player); return !cat.overgrown && !cat.wily; },
    xdcQte: not(trainable), FUEPJO: trainable,
    YxIHPp: ingredients(false, false, false), JsJWNW: ingredients(true, false, false), Oes1zP: ingredients(false, true, false),
    "P-9UZj": ingredients(false, false, true), "7MacdK": ingredients(true, false, true), qHPXZ9: ingredients(true, true, false),
    "6XvDHd": ingredients(false, true, true),
  };

  function answerCondition({ player, stepId }) {
    if (!player) return null;
    if (stepId === APOTHECARY_TOPIC_CONDITION) {
      const stage = state.stage(player);
      return stage === STAGE.POX_POISONED || stage === STAGE.HAS_ANTIPOISON || stage >= STAGE.COMPLETE;
    }
    const answer = CONDITIONS[stepId];
    return answer ? Boolean(answer(player)) : null;
  }

  // ---- the lines that move the quest ----

  const move = (from, to) => (player) => state.advance(player, from, to);
  const mark = (value) => (player) => state.mark(player, value);
  /** stage, the start of the line, what continuing it does. */
  const MOVES = [
    [0, "Very well. Is there anything else I can do for you?", (player) => {
      if (accepted.delete(player) && state.advance(player, 0, STAGE.STARTED)) player.sendMessage(questStartMessage(player, "Ratcatchers"));
    }],
    [STAGE.STARTED, "Sound fair?", move(STAGE.STARTED, STAGE.SISTERS_TASK)],
    [STAGE.SISTERS_TASK, "Where do I find this... Jimmy?", move(STAGE.SISTERS_TASK, STAGE.RATS_CAUGHT)],
    [STAGE.RATS_CAUGHT, "Off I go then...", move(STAGE.RATS_CAUGHT, STAGE.JIMMY_TASK)],
    [STAGE.MANOR_CLEARED, "Where do I find this... Hooknosed Jack?", move(STAGE.MANOR_CLEARED, STAGE.JIMMY_TOLD)],
    [STAGE.JIMMY_TOLD, "Okay, can do.", move(STAGE.JIMMY_TOLD, STAGE.JACK_TASK)],
    [STAGE.HOLES_POISONED, "Oh no...", mark(57)],
    [STAGE.HOLES_POISONED, "Can I help? I feel somewhat responsible...", move(STAGE.HOLES_POISONED, STAGE.POX_POISONED)],
    [STAGE.POX_POISONED, "Great! How can I help?", mark(65)],
    [STAGE.POX_POISONED, "I need a Bucket of Milk", move(STAGE.POX_POISONED, STAGE.HAS_ANTIPOISON)],
    [STAGE.HAS_ANTIPOISON, "I hope not, because someone's got to get rid of it", move(STAGE.HAS_ANTIPOISON, STAGE.JACK_TOLD)],
    [STAGE.KING_RAT_KILLED, "Just you look after it.", move(STAGE.KING_RAT_KILLED, STAGE.JACK_TOLD_2)],
    [STAGE.JACK_TOLD_2, "Just take a simple pot", move(STAGE.JACK_TOLD_2, STAGE.JOE_TASK)],
    [STAGE.RATS_SMOKED, "Look for 'The Face' in Port Sarim", move(STAGE.RATS_SMOKED, STAGE.JOE_TOLD)],
    [STAGE.JOE_TOLD, "Deadly!", move(STAGE.JOE_TOLD, STAGE.FELKRASH_TASK)],
    [STAGE.FELKRASH_TASK, "You'd better not!", move(STAGE.FELKRASH_TASK, STAGE.STORY_HEARD)],
    [STAGE.STORY_HEARD, "It's not that difficult. Here, take these.", buyTools],
    [STAGE.STORY_HEARD, "Well, play the music that's on the sheet", (player) => { if (ownsTools(player)) state.advance(player, STAGE.STORY_HEARD, STAGE.HAS_CHARM); }],
  ];

  function giveDirections(player) {
    if (!owned(player, I.DIRECTIONS)) giveReward(player, I.DIRECTIONS, 1);
  }
  function giveTools(player) {
    for (const id of [I.SNAKE_CHARM, I.MUSIC_SCROLL]) if (!owned(player, id)) giveReward(player, id, 1);
  }

  const priceFor = (player) => (cats.wearsCharos(player) ? CHARMED_PRICE : PRICE);
  /** Ours: no source has the line for a player without the money. */
  const tooPoor = (cost) => `You need ${cost} coins to pay the snake charmer.`;

  /** The offer each way to the deal ends on, and his answer: a player who cannot pay gets no "Deal!". */
  const OFFERS = { Stop: "Deal!", "(Charm) How about I give you 50 coins?": "Yes... that sounds fair..." };
  const SALE = "learning-to-charm-animals-using-a-coin-on-the-snake-charmer-s-money-pot";
  function unpaidOffer(player, option) {
    const cost = priceFor(player);
    if (!OFFERS[option] || state.stage(player) !== STAGE.STORY_HEARD || ownsTools(player) || held(player, I.COINS, cost)) return null;
    const steps = talk.chosen(SALE, option);
    const deal = steps.findIndex((step) => talk.words(step) === OFFERS[option]);
    if (deal < 0) return null;
    return [...steps.slice(0, deal), talk.run((who) => who.sendMessage(tooPoor(cost)))];
  }

  /** The deal: nothing already owned is sold again, and nothing is paid for nothing. */
  function buyTools(player) {
    if (state.stage(player) !== STAGE.STORY_HEARD) return;
    const cost = priceFor(player);
    soldTo.set(player, owned(player, I.SNAKE_CHARM));
    if (!ownsTools(player)) {
      if (!held(player, I.COINS, cost)) return player.sendMessage(tooPoor(cost));
      player.getInventory().deleteNumber(I.COINS, cost);
      giveTools(player);
    }
    state.setStage(player, STAGE.HAS_CHARM);
  }

  function handleLine(event) {
    const { player, npcId, step } = event;
    if (!player || typeof event.text !== "string") return;
    const stage = state.stage(player);
    const quest = event.playing?.page === PAGE;
    if (GERTRUDE.has(npcId) && event.playing?.page === "Gertrude") gertrudeLine(event, stage);
    if (quest && cats.isSpeaker({ getName: () => step?.speaker })) {
      const cat = warehouse.fighter(player);
      event.speakerId = cat?.getId?.() ?? cats.headId(player);
    }
    if (quest && CHARMERS.has(npcId)) charmerLine(event);
    if (quest && event.text.includes("[amount] more of 'em")) event.text = event.text.replace("[amount]", String(RATS_TO_CATCH - state.ratsCaught(player)));
    if (SISTERS.has(npcId)) sisterLine(event, stage);
    if (npcId === N.SMOKIN_JOE && event.text === "No, not really.") event.before = () => animate(event.npc, SHRUG_SEQ);
    if (quest && event.text.startsWith("Here you go, don't lose this one.")) after(event, giveDirections);
    if (quest && event.text.startsWith("There you go. Now if you don't mind, I'm busy performing.")) after(event, giveTools);
    const found = MOVES.find(([from, start]) => from === stage && event.text.startsWith(start));
    // Read again as it is continued: the lines of a conversation are built before the stage they move from.
    const later = MOVES.filter(([, start]) => event.text.startsWith(start));
    if (found || later.length) after(event, (who) => { for (const [from, , run] of later) if (state.stage(who) === from) return run(who); });
  }

  function after(event, run) {
    const before = event.after;
    event.after = () => { before?.(); run(event.player); };
  }

  /** The rat pole is offered again only to a player without one (1003250 tick 952 goes straight on to Jimmy). */
  function sisterLine(event, stage) {
    const again = event.playing?.variant === "grimesquit-phingspet-talking-to-the-sisters-again";
    const REPLACED = ["Can I have another rat pole please?", "Here you go.", "Stick the ratsies your cat splats on it!", "Er... will do.", "Anything else?"];
    if (again && REPLACED.includes(event.text) && hasPole(event.player)) event.skip = true;
    else if (event.text === "Here you go." && stage > STAGE.SISTERS_TASK) after(event, (player) => { if (!hasPole(player)) giveReward(player, EMPTY_POLE, 1); });
  }

  /** Her own page asks after ratcatchers she may not have mentioned yet, or whom the player has yet to meet (Transcript:Ratcatchers). */
  const SENT_TO_SEWERS = {
    "Did you ever get to talk to those ratcatchers I told you about?": "Oh yes, before I forget I think there are some people you should meet.",
    "Yes, they were... interesting...": "The two ladies you said I could find in Varrock's sewers? Yes, you told me about them.",
    "Well, my dear. Is there anything I can do for you?":
      "Oh good. You can go and see them in the sewers whenever you're not too busy. Now, is there anything else I can do for you?",
  };
  function gertrudeLine(event, stage) {
    const line = SENT_TO_SEWERS[event.text];
    if (!line || stage > STAGE.STARTED) return;
    if (stage === STAGE.STARTED) event.text = line;
    // Before Ratcatchers live asks only this (rsprox.com e0026b105b1d48278e5baae56c8e26da tick 3936, ratcatch_var unset).
    else if (event.text.startsWith("Well, my dear.")) event.text = "Is there anything I can do for you?";
    else event.skip = true;
  }

  function charmerLine(event) {
    const { player } = event;
    if (event.text.includes("[amount]")) {
      const asked = player.getInventory().getAmount(I.COINS) + 1;
      event.text = event.text.replace("[amount]", asked.toLocaleString("en-US"));
    }
  }

  // ---- boxes, hand-outs and travel ----

  const HANDED = {
    VYB0Uo: (player) => { if (!hasPole(player)) giveReward(player, EMPTY_POLE, 1); },
    "9yRU1Y": giveDirections,
    kbru9o: (player, event) => animate(event.npc, CacheDefinitions.getSeqId(CAST_SEQ)),
    YtwZ2O: mixPoison, DenKMw: mixPoison,
    MJKZu1: mixCure,
    RCYv7q: (player, event) => {
      // The vial and progress 75 change together at the handover box (1003249, tick 3865).
      if (handedOver(player)) {
        event.steps = [talk.run(() => {})];
        return;
      }
      if (state.stage(player) !== STAGE.HAS_ANTIPOISON || !held(player, I.CAT_ANTIPOISON)) {
        event.end = true;
        return;
      }
      player.getInventory().deleteNumber(I.CAT_ANTIPOISON, 1);
      state.mark(player, 75);
    },
  };

  function mixPoison(player) {
    if (!holdsAll(player, poisonParts)) return;
    for (const id of poisonParts) player.getInventory().deleteNumber(id, 1);
    player.getInventory().adds(I.RAT_POISON, 1);
  }

  function mixCure(player) {
    if (!hasCure(player)) return;
    if (held(player, I.BUCKET_OF_MILK)) player.getInventory().deleteNumber(I.BUCKET_OF_MILK, 1);
    else api.emitCustomEvent("bottomless-milk:spend", { player, type: I.BUCKET_OF_MILK, spent: false });
    for (const id of cureParts) player.getInventory().deleteNumber(id, 1);
    player.getInventory().adds(I.CAT_ANTIPOISON, 1);
    player.setAttribute(ATTRIBUTE.CURED, 1);
  }

  function handleAction(event) {
    const { player, stepId, text } = event;
    if (!player || typeof stepId !== "string") return;
    if (KIT[stepId] && !event.handled) {
      event.handled = true;
      for (const id of KIT[stepId]) if (!held(player, id)) giveReward(player, id, 1);
      return;
    }
    if (event.playing?.page !== PAGE && !ownSteps.has(stepId)) {
      if (/^You are handed the rat pits manual/.test(text ?? "")) handManual(event);
      return ownPageAction(event);
    }
    if (stepId === "3XEhOl") {
      event.handled = event.end = true;
      return talkMaySetOff(event) && mansion.arrive(player);
    }
    if (stepId === "WT1aT-") {
      const id = beer(player);
      if (id !== undefined) player.getInventory().deleteNumber(id, 1);
      event.handled = true;
      return;
    }
    if (event.kind !== "message") return;
    event.box = { statement: true };
    if (/^You are handed the rat pits manual/.test(text ?? "")) return handManual(event);
    if (HANDED[stepId]) HANDED[stepId](player, event);
    else if (stepId === "3-zmem") api.emitCustomEvent("pets:train-wily-cat", { player, trained: false });
  }

  function handManual(event) {
    event.box = { items: [MANUAL], zoom: MANUAL_ZOOM };
    if (!owned(event.player, MANUAL)) giveReward(event.player, MANUAL, 1);
  }

  /** What the charmer's own page hands over (1003250 tick 6893). */
  const KIT = { Y3IL4b: [I.SNAKE_BASKET], YJYlWt: [I.SNAKE_CHARM], wXgto_: [I.SNAKE_CHARM, I.SNAKE_BASKET], RUEg7H: [I.MUSIC_SCROLL] };
  function feudUnderWay(player) {
    const request = { player, key: "the_feud", started: null };
    api.emitCustomEvent("quest:is-started", request);
    return request.started === true && !cats.questComplete(player, "the_feud");
  }

  /** The snake charmer's trance is a message box (1003249 tick 5527); after the quest Felkrash trains on her own page. */
  function ownPageAction(event) {
    const { player, stepId } = event;
    if (stepId === "gIPxjQ") event.box = { statement: true };
    if (stepId === "_ltgrJ" && state.stage(player) >= STAGE.COMPLETE) api.emitCustomEvent("pets:train-wily-cat", { player, trained: false });
  }

  // ---- menus ----

  function shapeMenu(notice) {
    const { player, options } = notice;
    if (!player || !Array.isArray(options)) return;
    const stage = state.stage(player);
    if (stage <= 0 || stage >= STAGE.COMPLETE || !options.some((option) => option?.text === "Grimesquit and Phingspet")) return;
    notice.options = options.filter((option) => stage >= (KNOWN_FROM[option?.text] ?? 0));
  }

  /** The Apothecary's own menu leads to the quest's talk; the charmer's first question is his own page's (The Feud). */
  function handleChoice(choice) {
    const { player, npcId, option } = choice;
    if (!player) return;
    const stage = state.stage(player);
    if (npcId === N.APOTHECARY && option === APOTHECARY_TOPIC && (stage === STAGE.POX_POISONED || stage === STAGE.HAS_ANTIPOISON)) {
      choice.steps = apothecarySteps(player, stage);
    } else if (CHARMERS.has(npcId) && choice.playing?.page === PAGE && option.startsWith("Wow, a snake charmer!")) {
      const [, menu] = talk.pageSteps(CHARMER_PAGE, COIN_TALK);
      choice.steps = menu?.options?.find((entry) => entry.text === option)?.steps;
    } else if (CHARMERS.has(npcId) && choice.playing?.page === PAGE) {
      const steps = unpaidOffer(player, option);
      if (steps) choice.steps = steps;
    }
  }

  const APOTHECARY = "hooknosed-jack-to-the-apothecary";
  const topicOf = (variant) => talk.variant(variant)[1].options[1].steps[0].options[1].steps;

  function apothecarySteps(player, stage) {
    if (stage === STAGE.POX_POISONED) return topicOf(APOTHECARY);
    const mixing = topicOf(APOTHECARY).find((step) => step.id === "PU8SsX").steps;
    const missing = topicOf(`${APOTHECARY}-talking-to-the-apothecary-again-without-all-the-ingredients`);
    if (held(player, I.CAT_ANTIPOISON) || player.getAttribute(ATTRIBUTE.CURED)) {
      return topicOf(`${APOTHECARY}-talking-to-the-apothecary-after-he-has-given-the-player-cat-antipoison`).map((step) => again(step, player, mixing, missing));
    }
    return hasCure(player) ? mixing : missing;
  }

  /** "Could you make me another": the list he reads out is the other variant's, and with everything in hand he mixes. */
  function again(step, player, mixing, missing) {
    if (step.id !== "BjUxQ6") return step;
    const [ask, sure, sorry, short] = step.steps;
    if (hasCure(player)) return { ...step, steps: [ask, sure, ...mixing] };
    return { ...step, steps: [ask, sure, sorry, ...missing, ...short.steps.filter((line) => line.type !== "action")] };
  }

  // ---- starts ----

  function startHook({ player, npcId, hook }) {
    if (GERTRUDE.has(npcId) && hook === "quest:ratcatchers:start" && state.stage(player) === 0) accepted.add(player);
  }

  function greetGertrude(event) {
    const { player, npcId, npc } = event;
    if (!GERTRUDE.has(npcId) || !player || event.handled || state.stage(player) !== 0) return;
    if (event.definition?.getActions?.()?.[event.clickType - 1] !== "Talk-to") return;
    if (!cats.questComplete(player, "gertrudes_cat") || !cats.questComplete(player, "ictlharins_little_helper")) return;
    const dwarf = { player, key: "giant_dwarf", started: null };
    api.emitCustomEvent("quest:is-started", dwarf);
    if (dwarf.started !== true) return;
    const tail = { player, key: "a_tail_of_two_cats", stage: null };
    api.emitCustomEvent("quest:get-stage", tail);
    if (tail.stage === 3 || tail.stage === 4) return;
    accepted.delete(player);
    event.handled = true;
    talk.talk(player, npcId, "talking-to-gertrude", undefined, npc);
  }

  /** The last conversation: she trains, names and only then is it done. */
  function meetFelkrash(event) {
    const { player, npc, npcId } = event;
    if (npcId !== N.FELKRASH || !player || event.handled || state.stage(player) !== STAGE.RATS_CHARMED) return;
    if (event.definition?.getActions?.()?.[event.clickType - 1] !== "Talk-to") return;
    event.handled = true;
    const finish = (who) => { if (state.stage(who) === STAGE.RATS_CHARMED) state.quest().complete(who); };
    talk.talk(player, npcId, "back-to-port-sarim-returning-to-felkrash", (steps) => steps.flatMap((step) => {
      if (step.id === "LHwBkP") return [];
      if (step.id === "xdcQte") return [{ ...step, steps: [step.steps[0], talk.run(finish), { type: "end" }] }];
      if (step.id !== "FUEPJO") return [step];
      const [grown, name, rename, thanks, sorry] = step.steps;
      return [{ ...step, steps: [grown, name, rename, talk.run((who) => naming.open({ player: who, npc, npcId, finish: (given) => {
        if (!given) return finish(who);
        talk.play(who, npcId, [thanks, { ...sorry, player: sorry.player.replace("[Cat name]", given.trim()) }, talk.run(finish)], npc);
      } })), { type: "end" }] }];
    }), npc);
  }

  /** A coin in the bowl gets the charmer's attention, whatever comes of it. */
  function payCharmer(event) {
    const { player, itemId, objectId } = event;
    if (objectId !== MONEY_BOWL || itemId !== I.COINS || !player) return;
    const stage = state.stage(player);
    const about = stage >= STAGE.STORY_HEARD && stage <= STAGE.HAS_CHARM;
    if (event.handled || (!about && feudUnderWay(player))) return;
    event.handled = true;
    player.getInventory().deleteNumber(I.COINS, 1);
    soldTo.delete(player);
    if (!about) {
      talk.play(player, N.ALI_THE_SNAKE_CHARMER, talk.pageSteps(CHARMER_PAGE, COIN_TALK));
      return;
    }
    const part = ownsTools(player) ? "talking-to-the-snake-charmer-again"
      : stage === STAGE.STORY_HEARD ? "using-a-coin-on-the-snake-charmer-s-money-pot" : "reclaiming-the-snake-charm-if-lost";
    talk.talk(player, N.ALI_THE_SNAKE_CHARMER, `learning-to-charm-animals-${part}`);
  }

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", startHook);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:menu", shapeMenu);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onNpcInteraction(greetGertrude);
  api.onNpcInteraction(meetFelkrash);
  api.onItemOnObject(payCharmer);
};
