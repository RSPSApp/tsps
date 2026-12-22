/**
 * Death to the Dorgeshuun's first half: Mistag's favour, the two sets of robes, and showing Zanik round Lumbridge
 * until she tells the story of her mark (Scenes in Tears.DeathToTheDorgeshuun).
 *
 * Captured: a stop counts as its conversation reaches the line that settles it, not as it starts; stepping out of
 * the castle for the first time plays the sun's scene; the goblins are met by walking near them.
 */
const { PAGE, STAGE, BIT, TOUR_BITS } = require("./Script.DeathToTheDorgeshuun");

const LUMBRIDGE = { minX: 3190, maxX: 3270, minY: 3185, maxY: 3265 };
/** Ours, from the stops' own spread (the mill in the north to the swamp's chapel): past it Zanik speaks up. */
const TOUR_LIMITS = { minX: 3130, maxX: 3275, minY: 3135, maxY: 3320 };
const CASTLE = { minX: 3201, maxX: 3216, minY: 3205, maxY: 3233 };
const GOBLINS = { minX: 3236, maxX: 3264, minY: 3228, maxY: 3262 };
const UNDERGROUND_Y = 6400;
const TOUR_EDGE_WARNED_VARBIT = 2266;
const BOW = 6000;
const SPEAR_BLOCK = 6008; // dorgesh_goblin_spear_block
const SUN_JINGLE = 103;
const HAM_ENTRANCE = { landing: [3149, 9652, 0] };

const inside = (player, { minX, maxX, minY, maxY }) => {
  const at = player.getLocation();
  return at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY;
};
const underground = (player) => player.getLocation().getY() >= UNDERGROUND_Y;

/** The line of a tour conversation that settles its stop. */
const STOP_LINES = [
  ["Maybe when I return I can convince them", BIT.DUKE],
  ["Stop talking about me like I'm not here!", BIT.COMMON],
  ["Thousands of years ago the gods made our ancestors", BIT.AERECK],
  ["Thank you!", BIT.SHOP],
  ["Oh. I see.", BIT.GOBLIN],
];
const WAITING_LINES = [
  "All right. I'll wait for you in the castle cellar",
  "I'll wait for you back in the castle then",
  "All right. I'll wait for you back in Lumbridge castle cellar",
  "Do it quickly, [player name]! We've got to stop Sigmund",
];
/** Which alternatives of "Talking to Zanik" fit: before and after each stop, in the transcript's order. */
const CHATTER = [[0, 1, BIT.DUKE], [2, 3, BIT.COMMON], [4, 5, BIT.SHOP], [6, 7, BIT.GOBLIN], [8, 9, BIT.AERECK]];
const CHATTER_UNDERGROUND = 10;

function createTour(api, ctx) {
  const { NpcIdentifiers: N } = api.core;
  const { script, stagehand, follower } = ctx;
  const S = script;
  /** player -> the one-time prompts already given since they came into their place. */
  const offered = new WeakMap();

  const touring = (player) => ctx.stage(player) === STAGE.TOURING;
  const tourDone = (player) => (ctx.bits(player) & TOUR_BITS) === TOUR_BITS;

  /** Runs `prompt` once each time the player comes to where `here` holds; a refused one (false) is offered again. */
  function once(player, key, here, prompt) {
    let seen = offered.get(player);
    if (!seen) offered.set(player, seen = new Set());
    if (!here) seen.delete(key);
    else if (!seen.has(key) && prompt() !== false) seen.add(key);
  }

  // --- Mistag, Kazgar, and Zanik in the castle cellar

  function talkMistag({ player, npcId, npc }) {
    const stage = ctx.stage(player);
    if (stage === 0 ? !ctx.hasQuest(player, "the_lost_tribe") : stage !== STAGE.STARTED) {
      if (!touring(player) || !follower.isFollowing(player)) return false;
      return S.talk(player, npcId, "a-tour-of-lumbridge-mistag", undefined, npc);
    }
    return S.talk(player, npcId, "out-of-the-dark-talking-to-mistag", undefined, npc);
  }

  function talkKazgar({ player, npcId, npc }) {
    if (!follower.isFollowing(player)) return false;
    const stage = ctx.stage(player);
    if (stage >= STAGE.TOURING && stage < STAGE.CAUGHT) return S.talk(player, npcId, "a-tour-of-lumbridge-kazgar", undefined, npc);
    if (stage === STAGE.REVIVED) return S.talk(player, npcId, "showdown-with-sigmund-talking-to-kazgar", undefined, npc);
    return false;
  }

  const petLine = () => S.pick("out-of-the-dark-talking-to-zanik-with-two-sets-of-ham-robes", "You should pick up your pet");

  /** Zanik in the castle cellar: before her robes, or waiting there to be fetched. */
  function talkCellar(player, npcId, npc) {
    const stage = ctx.stage(player);
    if (stage === STAGE.STARTED) {
      if (!ctx.hasBit(player, BIT.MET_ZANIK)) {
        S.talk(player, npcId, "out-of-the-dark-talking-to-zanik", undefined, npc);
        ctx.setBit(player, BIT.MET_ZANIK);
        return true;
      }
      return S.talk(player, npcId, ctx.hasTwoRobeSets(player)
        ? "out-of-the-dark-talking-to-zanik-with-two-sets-of-ham-robes"
        : "out-of-the-dark-talking-to-zanik-without-two-sets-of-ham-robes", undefined, npc);
    }
    if (follower.place(player) !== "cellar") return false;
    if (follower.hasPet(player)) return S.play(player, npcId, [petLine()], npc);
    if (stage === STAGE.REVIVED) return S.talk(player, npcId, "showdown-with-sigmund-talking-to-zanik-after-dismissing-her", undefined, npc);
    return S.talk(player, npcId, stage === STAGE.TOURING
      ? "out-of-the-dark-talking-to-zanik-after-dismissing-her"
      : "ham-infiltrators-talking-to-zanik-while-in-disguise-talking-to-zanik-in-the-lumbridge-cellar", undefined, npc);
  }

  /** Zanik while she follows on the tour. */
  const OK_OPTION = "1_aV0e";
  /** Players who have asked Zanik something in this first conversation. */
  const askedHer = new WeakSet();

  function talkOnTour(player, npcId, npc) {
    let name = "a-tour-of-lumbridge-talking-to-zanik";
    if (!ctx.hasBit(player, BIT.SUN)) {
      name = underground(player)
        ? "out-of-the-dark-talking-to-zanik-after-giving-her-the-disguise"
        : "a-tour-of-lumbridge-talking-to-zanik-in-the-kitchen";
    }
    return S.talk(player, npcId, name, name === "a-tour-of-lumbridge-talking-to-zanik" ? () => tourTalk() : undefined, npc);
  }

  /**
   * The tour's talk, with the replies the page gives its first and last options only on the earlier talk (its "Follow
   * me!" is a jump to that one's). The menu is the recording's (930057: "I need to do something else for a bit.", "Have
   * you seen enough of Lumbridge yet?", "Will you tell me about the mark on your forehead?", "Follow me!").
   */
  function tourTalk() {
    const shared = "out-of-the-dark-talking-to-zanik-after-giving-her-the-disguise";
    const follow = "Follow me!";
    return S.variant("a-tour-of-lumbridge-talking-to-zanik").map((step) => (step.type !== "choice" ? step : {
      ...step,
      options: [S.option(shared, "I need to do something else for a bit."),
        ...step.options.slice(1).filter((option) => option.text !== follow), S.option(shared, follow)],
    }));
  }

  /** "OK" is offered once she has been asked something. */
  function chosen({ player, stepId, option }) {
    if (option?.startsWith("Yes, I'm ")) askedHer.delete(player);
    else if (ctx.stage(player) === STAGE.STARTED && stepId !== OK_OPTION) askedHer.add(player);
  }

  function chatter(draw) {
    if (!touring(draw.player) || draw.options.length !== CHATTER_UNDERGROUND + 1) return;
    if (!draw.options[CHATTER_UNDERGROUND].steps?.[0]?.text?.startsWith("What are we doing down here?")) return;
    if (underground(draw.player)) {
      draw.index = CHATTER_UNDERGROUND;
      return;
    }
    const [before, after, bit] = CHATTER[Math.floor(Math.random() * CHATTER.length)];
    draw.index = ctx.hasBit(draw.player, bit) ? after : before;
  }

  // --- The stops

  /** A stop that counts towards the tour, with what is said on a second visit. */
  function stop(bit, name, again) {
    return ({ player, npcId, npc }) => {
      if (!touring(player) || !follower.isFollowing(player)) return false;
      if (!ctx.hasBit(player, bit)) return S.talk(player, npcId, name, undefined, npc);
      if (!again) return false;
      return typeof again === "string" ? S.talk(player, npcId, again, undefined, npc) : S.play(player, npcId, again(), npc);
    };
  }

  const talkDuke = stop(BIT.DUKE, "a-tour-of-lumbridge-duke-horacio", "a-tour-of-lumbridge-duke-horacio-talking-to-duke-horacio-a-second-time");
  const talkCommoner = stop(BIT.COMMON, "a-tour-of-lumbridge-talking-to-a-man-or-woman-around-lumbridge",
    "a-tour-of-lumbridge-talking-to-a-man-or-woman-around-lumbridge-talking-to-a-man-or-woman-again");
  const talkAereck = stop(BIT.AERECK, "a-tour-of-lumbridge-father-aereck");
  const shopStop = stop(BIT.SHOP, "a-tour-of-lumbridge-shop-keeper-assistant",
    "a-tour-of-lumbridge-shop-keeper-assistant-talking-to-the-shop-keeper-or-assistant-again");
  const LUMBRIDGE_SHOP = new Set([N.SHOP_KEEPER, N.SHOP_ASSISTANT]);
  const talkShop = (event) => LUMBRIDGE_SHOP.has(event.npcId) && shopStop(event);

  function meetGoblins(player) {
    if (S.chatOpen(player)) return false;
    return S.talk(player, N.GOBLIN_30, "a-tour-of-lumbridge-walking-near-the-goblins-in-the-forest");
  }

  function talkGoblin({ player }) {
    if (!touring(player) || ctx.hasBit(player, BIT.GOBLIN) || !follower.isFollowing(player)) return false;
    return S.talk(player, N.GOBLIN_30, "a-tour-of-lumbridge-walking-near-the-goblins-in-the-forest");
  }

  // The Wiki records these conversations, but does not establish whether they
  // repeat or when an optional visit is recorded. No tour progress is awarded.
  const OPTIONAL = {
    [N.MILLIE_MILLER]: "a-tour-of-lumbridge-millie-miller",
    [N.FATHER_URHNEY]: "a-tour-of-lumbridge-father-urhney",
    [N.GEE]: "a-tour-of-lumbridge-gee-or-donie",
    [N.DONIE]: "a-tour-of-lumbridge-gee-or-donie",
    [N.FRED_THE_FARMER]: "a-tour-of-lumbridge-fred-the-farmer",
    [N.CANDLE_SELLER]: "a-tour-of-lumbridge-candle-seller",
    [N.BORDER_GUARD]: "a-tour-of-lumbridge-border-guard",
    [N.BORDER_GUARD_2]: "a-tour-of-lumbridge-border-guard",
    [N.BOB_15]: "a-tour-of-lumbridge-bob",
    [N.HANS]: "a-tour-of-lumbridge-hans",
  };

  function talkOptional(event) {
    const { player, npc, npcId } = event;
    if (TUTORS[npcId]) return talkTutor(event);
    const name = OPTIONAL[npcId];
    if (!name || !touring(player) || !follower.isFollowing(player)) return false;
    const request = { player, npc, npcId, variant: { page: PAGE, variant: name }, select: (steps) => S.answered(name, steps), exact: true, handled: false };
    api.emitCustomEvent("npc-dialogue:start", request);
    return request.handled === true;
  }

  /**
   * Lumbridge's tutors, the Cook and the Lumbridge Guide. Zanik's part of the conversation is the page's, up to the
   * NPC's menu; then the NPC's own talk carries on from their menu, as the recording's does (930057: each one's menu is
   * their ordinary one, Captain Harlan's not the page's). The page leaves most of those menus' options without an answer
   * (the Cook's, the Guide's and the tutors'), and the NPC's own page has them (Feoras's, Finlay's and Monlum's
   * pages are their own since the Wiki renamed them; the tour's copies of those menus now carry the same answers).
   * An own talk with no menu plays whole.
   */
  const firstLines = (name) => {
    const steps = S.variant(name);
    const menu = steps.findIndex((step) => step.type === "choice");
    return menu < 0 ? steps : steps.slice(0, menu);
  };
  const TUTORS = {
    [N.CADMUS]: "a-tour-of-lumbridge-cadmus",
    [N.WILFRED]: "a-tour-of-lumbridge-woodsman-tutor",
    [N.CAPTAIN_HARLAN]: "a-tour-of-lumbridge-captain-harlan",
    [N.FEORAS]: "a-tour-of-lumbridge-feoras",
    [N.MONLUM]: "a-tour-of-lumbridge-monlum",
    [N.FINLAY]: "a-tour-of-lumbridge-finlay",
    [N.COOK_7]: "a-tour-of-lumbridge-cook",
    [N.LUMBRIDGE_GUIDE]: "a-tour-of-lumbridge-lumbridge-guide",
  };

  /** Captain Harlan's talk is Mudfoot's Big Adventure's, not his transcript's: his own menu comes from there. */
  function harlanMenu(player) {
    const request = { player, handled: false };
    api.emitCustomEvent("captain-harlan:menu", request);
    return request.handled === true;
  }

  const loadOwn = (page, name) => require("../QuestRuntime").loadTranscripts(api)?.[page]?.variants?.[name];
  /** The option `text` with its answer, anywhere in `steps` (inside conditions and menus too). */
  const findOption = (steps, text) => {
    for (const step of steps ?? []) {
      if (!step || typeof step !== "object") continue;
      if (step.type === undefined && step.text === text && step.steps?.length) return step;
      const inside = findOption(step.steps, text) ?? findOption(step.options, text);
      if (inside) return inside;
    }
    return null;
  };
  const questIs = (player, key, ask) => {
    const request = { player, key, complete: false, started: false };
    api.emitCustomEvent(`quest:is-${ask}`, request);
    return request[ask === "complete" ? "complete" : "started"] === true;
  };

  /**
   * The Cook after Cook's Assistant, before Recipe for Disaster: recording 930057 (cookquest 2) shows the page's own
   * menu after "Hope the adventuring is going well, my friend." with "Do you have any other quests for me?" first
   * (Do you have any other quests for me? | Could you give me some cooking advice? | Can I use your range? |
   * I'd best be off.), where his own page's after-Cook's-Assistant menu is older ("I am getting strong and mighty.").
   * The page's first option ("Can we talk about what happened in the dining room?") is Recipe for Disaster's; the
   * quests one takes its answer from his own page. Other states hand over to his own page as before.
   */
  function cookMenu(player) {
    if (!questIs(player, "cooks_assistant", "complete") || questIs(player, "recipe_for_disaster", "started")) return null;
    const steps = S.variant(TUTORS[N.COOK_7]);
    const at = steps.findIndex((step) => step.type === "choice");
    if (at < 0) return null;
    const own = loadOwn("Cook (Lumbridge)", "standard-dialogue-after-cook-s-assistant");
    const quests = own && findOption(own, "Do you have any other quests for me?");
    if (!quests) return null;
    const [, ...rest] = steps[at].options;
    return [...steps.slice(0, at), { ...steps[at], options: [quests, ...rest] }];
  }

  function talkTutor({ player, npc, npcId }) {
    const name = TUTORS[npcId];
    if (!name || !touring(player) || !follower.isFollowing(player)) return false;
    const cook = npcId === N.COOK_7 ? cookMenu(player) : null;
    if (cook) return S.play(player, npcId, cook, npc);
    return S.play(player, npcId, [...firstLines(name), S.run(() => (npcId === N.CAPTAIN_HARLAN && harlanMenu(player)) || api.emitCustomEvent("npc-dialogue:start", {
      player, npc, npcId, handled: false,
      select: (own) => {
        const menu = own.findIndex((step) => step.type === "choice");
        return menu > 0 ? own.slice(menu) : own;
      },
    }))], npc);
  }

  // --- Walking about with her

  /**
   * Her first sight of the sky, where the player stands as they leave the castle. Captured (recording 1002637,
   * ticks 598-641): on the real map, with no tabs or minimap hidden; the follower herself is put beside the player
   * (south of them there), and she raises her spear at "the giant light".
   */
  function seeSun(player) {
    if (S.chatOpen(player)) return false;
    const zanik = follower.npc(player);
    if (!zanik?.isRegistered?.()) return false;
    const at = player.getLocation();
    const [x, y, z] = [at.getX(), at.getY(), at.getZ()];
    const state = stagehand.begin(player, "sun", { withFollower: true });
    stagehand.Scenes.hold(player);
    stagehand.at(player, state, 1, () => {
      zanik.moveTo(follower.besideTile(player, [x, y - 1, z]));
      zanik.setPositionToFace(new api.core.Location(x + 9, y - 6, z));
      stagehand.Scenes.camera(player, [x + 9, y - 6, 700], [x, y, 300]);
      stagehand.jingle(player, SUN_JINGLE);
      stagehand.at(player, state, 1, () => player.getPacketSender().sendCameraMoveTo(x + 9, y - 6, 3000, { rate: 2, rate2: 2 }));
      const name = "a-tour-of-lumbridge-walking-outside-the-castle";
      const light = S.pick(name, "What's that?");
      const steps = S.variant(name).filter((step) => step.type !== "action")
        .flatMap((step) => (step === light ? [S.run(() => stagehand.anim(follower.npc(player), SPEAR_BLOCK)), step] : [step]));
      stagehand.speak(player, state, N.ZANIK_7, steps, () => {
        ctx.setBit(player, BIT.SUN);
        stagehand.free(player, state);
      });
    });
    return true;
  }

  function warnEdge(player) {
    if (S.chatOpen(player)) return false;
    player.getPacketSender().sendVarbit(TOUR_EDGE_WARNED_VARBIT, 1);
    return S.talk(player, N.ZANIK_7, "a-tour-of-lumbridge-walking-too-far-from-lumbridge");
  }

  function tick(player) {
    if (!touring(player) || !follower.isFollowing(player)) return;
    const below = underground(player);
    const ground = !below && player.getLocation().getZ() === 0;
    if (!ctx.hasBit(player, BIT.SUN)) {
      once(player, "sun", ground && !inside(player, CASTLE), () => seeSun(player));
      return;
    }
    if (!ctx.hasBit(player, BIT.GOBLIN)) once(player, "goblins", ground && inside(player, GOBLINS), () => meetGoblins(player));
    once(player, "edge", !below && !inside(player, TOUR_LIMITS), () => warnEdge(player));
  }

  /** The way into the H.A.M. base: not on the tour, and not again once Sigmund's plan is known. */
  function enterBase(event) {
    const { player } = event;
    if (!follower.isFollowing(player)) return;
    const stage = ctx.stage(player);
    const name = stage === STAGE.TOURING ? "a-tour-of-lumbridge-trying-to-enter-the-h-a-m-hideout"
      : stage === STAGE.REVIVED ? "showdown-with-sigmund-attempting-to-go-back-into-ham-hideout" : null;
    if (!name) return;
    event.handled = true;
    player.setPositionToFace(event.object.getLocation());
    S.talk(player, N.ZANIK_7, name);
  }

  /** Dorgesh-Kaan's doors on the tour: the guard turns the player away and Zanik is sorry. */
  function enterCity(event) {
    const { player } = event;
    if (!touring(player) || !follower.isFollowing(player)) return;
    event.handled = true;
    S.talk(player, N.CAVE_GOBLIN_GUARD, "a-tour-of-lumbridge-trying-to-enter-dorgesh-kaan");
  }

  // --- The transcript's own steps

  function handleLine(request) {
    const { player, step } = request;
    const words = String(step?.text ?? step?.player ?? "");
    const stage = ctx.stage(player);
    if (!S.onPage(request) || stage < STAGE.STARTED || stage >= STAGE.COMPLETE) return;
    const after = (fn) => {
      const previous = request.after;
      request.after = () => { previous?.(); fn(); };
    };
    if (words.startsWith("Pleased to meet you! I'm Zanik")) request.before = () => stagehand.anim(request.npc, BOW);
    if (stage === STAGE.TOURING && step.speaker !== undefined) {
      const bit = STOP_LINES.find(([start]) => words.startsWith(start))?.[1];
      if (bit && !ctx.hasBit(player, bit)) after(() => { if (touring(player)) ctx.setBit(player, bit); });
    }
    if (WAITING_LINES.some((start) => words.startsWith(start))) {
      after(() => {
        if (follower.place(player) !== "follow") return;
        follower.setWaiting(player, true);
        // "I'm going down anyway.": and down they go.
        if (words.startsWith("I'll wait for you back in the castle")) player.moveTo(new api.core.Location(...HAM_ENTRANCE.landing));
      });
    }
    if (words === "Well then, let's go!" || (words === "Let's go!" && step.player && follower.place(player) === "cellar")) {
      after(() => { if (follower.place(player) === "cellar" && !follower.hasPet(player)) follower.setWaiting(player, false); });
    }
  }

  function answer({ player, stepId }) {
    switch (stepId) {
      case OK_OPTION: return askedHer.has(player);
      case "dfr_eE": return follower.hasPet(player);
      case "acrUHA": return touring(player) && !ctx.hasBit(player, BIT.DUKE);
      case "of4ilR": return touring(player) && !ctx.hasBit(player, BIT.COMMON);
      case "W1gmIl": return touring(player) && !ctx.hasBit(player, BIT.AERECK);
      case "Lvkxg7": return touring(player) && !ctx.hasBit(player, BIT.GOBLIN);
      case "wLb5wd": return touring(player) && !ctx.hasBit(player, BIT.SHOP);
      case "1Ciw7b": return touring(player) && tourDone(player);
      case "du988I": return !tourDone(player);
      // Asked for once the tour is over, in Lumbridge: the same story as "Yes please!" (captured), from its action SVg6XS.
      case "0-vhLZ": return tourDone(player) && inside(player, LUMBRIDGE);
      case "ZTNSpz": return tourDone(player) && !inside(player, LUMBRIDGE);
      // Zanik has been outside once she has seen the sun.
      case "69kRZh": case "gheykV": return ctx.hasBit(player, BIT.SUN);
      case "py1QOp": return !ctx.hasBit(player, BIT.SUN);
      case "krNkz6": return !ctx.hasQuest(player, "prince_ali_rescue");
      case "e_g1tj": return ctx.hasQuest(player, "prince_ali_rescue");
      default: return null;
    }
  }

  /**
   * Father Aereck's menu as live draws it (930057): again without the option just picked, and "How did the godwars
   * end?" in place of "What happened in the wars?" right after the wars, until something else is asked.
   */
  const WARS = "What happened in the wars?", GODWARS = "How did the godwars end?";
  function menu(notice) {
    const options = notice.options ?? notice.step?.options;
    if (!options?.some((option) => option.id === "8bBkLB")) return;
    const ended = notice.chosen === WARS || notice.chosen === GODWARS;
    notice.options = options.filter((option) => option.text !== (ended ? WARS : GODWARS));
    if (typeof notice.chosen === "string") notice.leaveOut = notice.chosen;
  }

  function handleAction(event) {
    const { player, stepId } = event;
    if (stepId === "ottYm8") {
      event.handled = true;
      if (ctx.stage(player) !== STAGE.STARTED || !ctx.hasTwoRobeSets(player)) return;
      ctx.takeOneRobeSet(player);
      ctx.advance(player, STAGE.TOURING);
      follower.sync(player);
    } else if (stepId === "ls2RSW" || stepId === "SVg6XS") {
      event.handled = true;
      event.end = true;
      ctx.tears.mark(player);
    }
  }

  return {
    talkMistag, talkKazgar, talkCellar, talkOnTour, chatter, chosen, talkDuke, talkCommoner, talkAereck, talkShop, talkGoblin,
    talkOptional, talkTutor, tick, once, enterBase, enterCity, handleLine, answer, handleAction, menu, seeSun,
    inLumbridge: (player) => inside(player, LUMBRIDGE),
  };
}

module.exports = { createTour, inside, underground };
