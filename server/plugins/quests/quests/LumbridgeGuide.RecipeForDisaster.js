/**
 * Recipe for Disaster: Freeing the Lumbridge Guide. Wizard Traiborn's three enchantment quizzes,
 * the enchanted ingredients, the Cake of Guidance mix and its baking, as the live recording plays
 * them (RSProx RFD-LumbridgeGuide; ticks below are that capture's). Wiki:
 * https://oldschool.runescape.wiki/w/Recipe_for_Disaster/Freeing_the_Lumbridge_Guide
 *
 * Progress (quest file): guide state bits 1 egg, 2 milk and 4 flour enchanted (1894, 1898, 1897), 8 the
 * ingredients handed out (1899, hundred_guide_itemonce). The quiz itself keeps its count and its last two
 * picks between talks, as live does (1900-1903): a quiz broken off goes on where it stopped.
 */

/**
 * The egg quiz's people (npc, its animation, the five names, the right one). The spotanim is 583 for the
 * 3450/3451 poses and 585 for 3452, with the next id as the projectile (ticks 640-1373). Hetty's and
 * Gronigen's answers are the Wiki's; every other answer was played in the recording.
 */
const PEOPLE = [
  [1182, 3451, ["Unferth", "Dondakan", "Rantz", "Sir Amik Varze", "Brother Kojo"], 0],
  [1183, 3452, ["Lady Servil", "Larrissa", "Gertrude", "Caroline", "Almera"], 2],
  [1184, 3450, ["King Bolren", "King Roald", "King Arthur", "King Lathas", "King Percival"], 3],
  [1185, 3451, ["Pirate Pete", "Captain Braindeath", "Captain Izzy No-Beard", "Bill Teach", "Redbeard Frank"], 0],
  [1186, 3451, ["Ilfeen", "Eluned", "Larrissa", "Caroline", "Islwyn"], 4],
  [1187, 3452, ["Kardia", "Winelda", "Hetty", "Nora T. Hag", "Trufitus Shakaya"], 2],
  [1188, 3452, ["Lucien", "Father Aereck", "Father Reen", "Observatory Professor Gronigen", "Commander Veldaban"], 3],
  [1189, 3450, ["Ali Morrisane", "Brother Omad", "Elkoy", "Hamal the Chieftain", "Ug"], 0],
  [1190, 3452, ["Treus Dayth", "Gravingas", "Melina", "Velorina", "Droalak"], 3],
  [1191, 3452, ["Jorral", "Reldo", "Edmond", "Lucien", "Ceril Carnillean"], 1],
].map(([npc, anim, names, answer]) => ({ npc, q: npc - 1181, anim, names, answer, spot: anim === 3452 ? 585 : 583 }));

/**
 * The milk quiz (id, question, options, right option). Ids 1-8 are the recording's hundred_guide_q
 * values where it showed them; the questions it played keep its wording and options. The rest are
 * the Wiki's list with our own options (no recording of them).
 */
const QUESTIONS = [
  [1, "What is the defence level requirement to wear a Mystic Hat?", ["30", "40", "20"], 2],
  [2, "Which tower is closest to the Crafting Guild?", ["Dark Wizards'", "Wizards'", "Sorcerer's'", "Slayer"], 0],
  [3, "What doesn't lie between Morytania and Asgarnia?", ["Draynor Manor", "The Cooks Guild", "The Champions Guild", "Keep Le Faye", "Digsite"], 3],
  [4, "How much gp does it take to bribe a guard at the toll gate to Al Kharid prior to earning their trust?", ["10", "12", "8", "5", "3"], 0],
  [5, "I can hear howling in one direction and buzzing in the other - where am I?", ["Catherby", "Ice Mountain", "Hemenster"], 0],
  [6, "A gold ring is to 5, as a holy symbol is to...", ["16", "19", "23"], 0],
  [8, "A glass vial is to 33, as a glass orb is to...", ["44", "46", "50"], 1],
  // Wiki only: wording from its list, options ours.
  [7, "What is the combat level of the goblins near Lumbridge?", ["1", "2", "5"], 1],
  [9, "If I'm going to need glass, first I will need...", ["Sand, bucket, soda ash, glassblowing pipe", "Clay, bucket, ashes, chisel", "Sand, pot, seaweed, knife"], 0],
  [10, "I'm in a bar west of Pollnivneach. Where am I?", ["Bandit Camp", "Bedabin Camp", "Nardah"], 0],
  [11, "Take the number of fire runes required to cast Fire Strike, and multiply by the number of air runes used to cast Wind Strike before adding the number of earth runes used to cast Earth Wave. What do you get?", ["8", "10", "12"], 1],
  [12, "The River Salve runs from...", ["North to south", "South to north", "East to west"], 0],
  [13, "What ingredients are used in a cake?", ["Flour, eggs, milk", "Flour, potatoes, water", "Eggs, chocolate, milk"], 0],
  [14, "What is the nearest guild to the Fishing Platform (as the seagull flies)?", ["Legends'", "Fishing", "Cooks'"], 0],
].map(([id, text, options, answer]) => ({ id, text, options, answer }));

/** The flour quiz's five item sets (inventories 377-381, shown in group 264), as recorded. */
const SETS = [
  [[2952, 2875, 420, 5763, 1913, 5755, 1611, 1609, 1452, 1448], "Which item began with the letter 'm'?",
    ["Mind Rune", "Mystic Hat", "Mind Talisman", "Mithril Ore", "Maple Logs"], 2],
  [[2402, 7547, 552, 2955, 3844, 333, 351, 1515, 1456, 1513], "Which items were amongst those you were shown?",
    ["Moonlight Mead, Law Rune, Zamorak Prayer Book", "Silverlight, Druid Pouch, Sapphire Amulet", "Cider, Saradomin Prayer Book, Trout",
      "Yew Logs, Pike, Chaos Talisman", "Guthix Prayer Book, Magic Logs, Pike"], 4],
  [[2407, 1811, 7548, 7550, 753, 247, 347, 329, 2126, 7552], "Which of the following items were NOT shown to you?",
    ["Onion Seed", "Trout", "Potato Seed", "Cadavaberries", "Herring"], 1],
  [[7554, 857, 438, 440, 3840, 2126, 7552, 333, 442, 7560], "How many types of rune were there?",
    ["None", "One", "Two", "Three", "Four"], 2],
  [[7558, 851, 861, 7562, 3842, 6018, 5974, 7556, 1511, 1297], "How many weapons were you shown?",
    ["None", "One", "Two", "Three", "Four"], 3],
].map(([items, text, options, answer], index) => ({ group: index + 1, items, text, options, answer }));
function createLumbridgeGuide(api, rfd) {
  const { ItemIdentifiers } = api.core;
  const { createQuestScenes } = require("../QuestScenes");
  const {
    stage, STAGE_OPENING_COMPLETE, hasFlag, has, hasSpace, guideState, setGuideState, guideQuestStage,
    setGuideStage, syncGuideQuestVarbits, TRAIBORN_IDS, QUIZ_ATTRIBUTE, VISION_EXIT_ATTRIBUTE,
  } = rfd;

  const EGG = 1, MILK = 2, FLOUR = 4, ITEMS_GIVEN = 8;
  /** hundred_guide_lastgame (1903): which quiz was played last. */
  const LAST_GAME = { egg: 1, milk: 2, flour: 3 };
  const ENCHANTED = [
    [EGG, ItemIdentifiers.ENCHANTED_EGG], [FLOUR, ItemIdentifiers.ENCHANTED_FLOUR], [MILK, ItemIdentifiers.ENCHANTED_MILK],
  ];
  const OVERLAY_UID = (161 << 16) | 8;
  const SONG_FADES = { fadeOutDelay: 0, fadeOutSpeed: 60, fadeInDelay: 60, fadeInSpeed: 0 };
  const NO_FADES = { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 0 };
  const MASTERMINDLESS = 577;
  /** Tick 1454: the win sting. Live plays track 147 with no fades, then jingle 113. */
  const WIN_SONG = 147, WIN_JINGLE = 113;
  const SYNTH_CORRECT = 1029, SYNTH_VISION = 1030, SYNTH_WRONG = 1031, SYNTH_EGG_CORRECT = 2215;
  const COOKING_RANGE = 114; // cooksquestrange, Lumbridge Castle kitchen (tick 1995)

  // The vision room the egg quiz plays in (ticks 635-640, de-instanced): a 2 x 2 chunk copy.
  const VISION = { sourceChunk: [321, 577], size: [2, 2], bounds: [[2568, 2583, 4616, 4631, 0]],
    at: [2579, 4625, 0], npc: [2580, 4630, 0], camera: [[2574, 4624, 600], [2579, 4627, 150]] };
  const VISION_CAMERA_RATES = { rate: 100, rate2: 100 };

  const SET_INVENTORY = 377;
  const DISPLAY_GROUP = 264;
  const DISPLAY_CONTINUE_CHILD = 24;

  // The vision's exit is saved while it plays; the quest's own login handler restores it (`recover`),
  // so the quest keeps one login hook.
  const Scenes = createQuestScenes(api, { onEnd: visionEnded });
  /** player -> { kind, npcId, overlay, phase }: a quiz being played this session. */
  const active = new WeakMap();

  // ---------------------------------------------------------------- dialogue

  // Chathead animations are the recording's for each line.
  const npc = (text, anim) => ({ npc: text, anim });
  const me = (text, anim) => ({ me: text, anim });
  const box = (text) => ({ box: text });
  const run = (fn) => ({ run: fn });
  const menu = (title, ...options) => ({ menu: options, title });

  /** Plays lines in order. A `run` step acts as the previous line is continued; a menu or a last `run` owns what follows. */
  function play(player, npcId, steps, index = 0) {
    const { ActionDialogue, DialogueChainBuilder, NpcDialogue, PlayerDialogue, StatementDialogue } = api.core;
    while (index < steps.length && steps[index].run) {
      const step = steps[index++];
      if (step.run() === false || index >= steps.length) return;
    }
    const step = steps[index];
    if (!step) {
      player.getPacketSender().sendInterfaceRemoval();
      return;
    }
    if (step.menu) {
      api.sendMultiChatboxPrompt(player, step.title ?? "Select an option", ...step.menu.flatMap(([label, then]) => [label, then]));
      return;
    }
    const line = step.npc !== undefined ? new NpcDialogue(0, npcId, step.npc, undefined, step.anim ?? 588)
      : step.me !== undefined ? new PlayerDialogue(0, step.me, step.anim ?? 588)
        : new StatementDialogue(0, step.box);
    const builder = new DialogueChainBuilder();
    builder.add(line);
    builder.add(new ActionDialogue(1, { execute: () => play(player, npcId, steps, index + 1) }));
    player.getDialogueManager().startDialogues(builder);
  }

  function quiz(player) {
    const value = player.getAttribute(QUIZ_ATTRIBUTE);
    return value && typeof value === "object" ? value : { tot: 0, q1: 0, q2: 0, last: 0 };
  }
  function setQuiz(player, value) {
    player.setAttribute(QUIZ_ATTRIBUTE, { ...quiz(player), ...value });
    syncGuideQuestVarbits(player);
  }
  function resetQuiz(player) { setQuiz(player, { tot: 0, q1: 0, q2: 0 }); }

  function areaSong(player, fades) {
    const track = player.getSession?.()?.getCurrentMusicTrack?.();
    if (Number.isInteger(track) && track >= 0) player.getPacketSender().sendSong?.(track, fades);
  }
  function quizSong(player) {
    api.emitCustomEvent("music:unlock-track", { player, trackId: MASTERMINDLESS });
    player.getPacketSender().sendSong?.(MASTERMINDLESS, SONG_FADES);
  }
  function winSting(player) {
    player.getPacketSender().sendSong?.(WIN_SONG, NO_FADES);
    player.getPacketSender().sendJingle(WIN_JINGLE);
  }

  function openOverlay(player, group) {
    player.getPacketSender().sendSubInterface(OVERLAY_UID, group, 1);
    const state = active.get(player);
    if (state) state.overlay = group;
  }
  function closeOverlay(player) {
    const state = active.get(player);
    if (state?.overlay === undefined || state.overlay === null) return;
    state.overlay = null;
    player.getPacketSender().closeSubInterface(OVERLAY_UID);
  }
  function hide(player, group, component, hidden) {
    player.getPacketSender().sendInterfaceDisplayState((group << 16) | component, hidden);
  }

  function otherIssues(player, npcId) {
    // Traiborn's own conversation from its menu on: the transcript starts with the greeting already shown.
    require("../QuestRuntime").startTranscript(api, player, npcId, "Wizard Traiborn", "standard-dialogue", (steps) => steps.slice(1));
  }

  // ---------------------------------------------------------------- Traiborn

  /** Talk-to Traiborn (`traiborn`, the NPC clicked) while the guide's rescue needs him (guide stage 1-4). */
  function talk(player, npcId, traiborn) {
    const progress = guideQuestStage(player);
    const greeting = npc("Ello young thingummywut.", 575);
    const ask = (steps) => menu("Select an option",
      ["Ask about helping the Lumbridge Guide.", () => play(player, npcId, steps)],
      ["Talk about other issues.", () => otherIssues(player, npcId)]);
    play(player, npcId, [greeting, ask(progress <= 1 ? firstTalk(player)
      : progress === 2 ? ingredientsTalk(player, npcId, traiborn) : progress === 3 ? bakeTalk(player) : bakedTalk(player))]);
  }

  /** Ticks 553-578: the first ask; the second stage comes with the ingredient list (tick 575). */
  function firstTalk(player) {
    return [
      me("Hi. I was wondering if you could help me?", 554),
      npc("You don't look like you have a problem.", 588),
      me("Well I do. I need to make something called a Cake of Guidance, and I was told that you could help me out.", 589),
      npc("Mmmmm. Cake of Guidance. Yummy Yum! Did you know they're imbued with knowledge and information itself? When eaten it will give anyone the guidance they need to get through their day.", 570),
      me("Erm. No I don't think I did. I need to make that cake for the Lumbridge Guide. He's been frozen in time and needs help.", 590),
      npc("Oh dear, it's a strange day when the Lumbridge Guide needs guidance. Don't worry, I shall help you make your chocolate cake.", 590),
      me("Not a chocolate cake - a CAKE OF GUIDANCE.", 554),
      npc("Make up your mind!", 588),
      me("I have. So what do I need to do?", 554),
      npc("You don't know? Deary me. You'll need to enchant three ingredients with your own knowledge. Bring me the basic ingredients and I will help you with the enchantment.", 591),
      me("What are the ingredients?", 554),
      run(() => setGuideStage(player, 2)),
      npc("An eggy peggy, some floury woury and some milky wilky.", 589),
      me("So to the sane world, an egg, flour and milk. No problem, I'll be right back.", 568),
      npc("Have a nice time!", 567),
      me("...Thanks.", 592),
    ];
  }

  function maybeLater(player) {
    return [me("Maybe later.", 588), npc("Okie dokey, watch out for evil cows.", 567), me("Erm, okay.", 588)];
  }

  /** "Brought any ingredients?": the egg first, then milk, then flour (ticks 674-681, 1520-1528, 1640-1648). */
  function ingredientsTalk(player, npcId, traiborn) {
    const state = guideState(player);
    const opening = [me("Hi!", 588), npc("Brought any ingredients?", 554)];
    if (!(state & EGG) && has(player, ItemIdentifiers.EGG)) {
      return [...opening, me("Yes, an egg!", 567), npc("Egg-cellent...", 605),
        me("I can't believe you said that, so I will just pretend you didn't.", 589),
        npc("Boo. Hiss. You're no fun. I will need your help for the enchantment - you must imbue it with knowledge itself. You must complete a quiz to enact the enchantment.", 590),
        menu("Select an option", ["Okay. Let's start!", () => startQuiz(player, npcId, "egg", traiborn)],
          ["Maybe later.", () => play(player, npcId, maybeLater(player))])];
    }
    if (!(state & MILK) && has(player, ItemIdentifiers.BUCKET_OF_MILK)) {
      return [...opening, me("I've got some milk! Can we enchant it?", 567),
        npc("Mmmm milk. By all means, you're going to have to complete a quiz first to bring forth guidance and enact the enchantment.", 590),
        menu("Select an option", ["Okay. I'm ready!", () => startQuiz(player, npcId, "milk", traiborn)],
          ["Maybe later.", () => play(player, npcId, maybeLater(player))])];
    }
    if (!(state & FLOUR) && has(player, ItemIdentifiers.POT_OF_FLOUR)) {
      return [...opening, me("I have obtained a pot of flour!", 567),
        npc("So you want to enchant it now? You'll have to take active part by completing a little quiz to imbue the flour with knowledge and enact the enchantment.", 590),
        menu("Select an option", ["Quiz me!", () => startQuiz(player, npcId, "flour", traiborn)],
          ["Maybe later.", () => play(player, npcId, maybeLater(player))])];
    }
    // Not recorded: the transcript's lines; Traiborn lists only what is still to be enchanted.
    const missing = [[EGG, "An egg."], [FLOUR, "A pot of flour."], [MILK, "A bucket of milk."]]
      .filter(([bit]) => !(state & bit)).map(([, text]) => npc(text, 588));
    return [...opening, me("What do I need again?", 554), npc("I need you to bring me...", 588), ...missing,
      npc("I will then enchant them for you so you can make your Chocolate cake!", 588),
      me("Cake of guidance.", 588), npc("That's what I said.", 588),
      me("I hope you know what you're doing."), npc("Of course. Take care, and don't talk to strangers!", 588)];
  }

  /** Whether an ingredient (or what it went into) is gone: Traiborn hands out another. */
  function lostIngredients(player) {
    if (has(player, ItemIdentifiers.RAW_GUIDE_CAKE) || has(player, ItemIdentifiers.CAKE_OF_GUIDANCE)) return [];
    return ENCHANTED.filter(([, id]) => !has(player, id)).map(([bit]) => bit);
  }

  /**
   * Ticks 1874-1914 and 2147-2158: one exchange for each lost ingredient. Each comes back as its exchange
   * is continued; with only one gone the player thanks him as it arrives (tick 1883).
   */
  function replacementLines(player, lost) {
    const lines = {
      [EGG]: [me("I lost the egg!", 610), npc("That's okay, I have another up my sleeve.", 588),
        me("Strange place to put it.", 610), npc("Is it?", 588), me("Yes!", 614)],
      [FLOUR]: [me("I lost the flour!", 610), npc("Good job I have another to hand then isn't it!", 588)],
      [MILK]: [me("I lost the milk!", 610), npc("What would you do without me? I can give you another...", 589)],
    };
    const steps = [];
    for (const bit of lost) {
      const id = ENCHANTED.find(([value]) => value === bit)[1];
      steps.push(...lines[bit], run(() => giveIngredient(player, id)));
    }
    if (lost.length === 1) steps.push(me("Thank you.", 567));
    return steps;
  }

  function giveIngredient(player, id) {
    if (has(player, id)) return;
    if (!hasSpace(player)) {
      // Ours: the recording always had room.
      player.sendMessage("You need an empty inventory slot for the replacement ingredient.");
      return;
    }
    player.getInventory().adds(id, 1);
    setGuideState(player, guideState(player) | ITEMS_GIVEN);
  }

  /** All three enchanted (guide stage 3): "What should I be doing now?" (tick 1874). */
  function bakeTalk(player) {
    const lost = lostIngredients(player);
    return [me("What should I be doing now?", 554), npc("Sleeping?", 554),
      me("No I mean in regards to making the cake.", 554), npc("Ah, bake it!", 567),
      ...(lost.length ? replacementLines(player, lost) : [me("Thank you.", 567)])];
  }

  /** The cake is baked (guide stage 4). Its lost-cake lines are tick 2147's. */
  function bakedTalk(player) {
    if (has(player, ItemIdentifiers.CAKE_OF_GUIDANCE)) {
      // Not recorded: the transcript's lines.
      return [me("I made the cake. Just need to go use it now! Thanks for your help!", 567), npc("Wah hey! Good work Bill.", 588),
        me("Who's Bill?", 588), npc("Who knows!?", 588)];
    }
    if (has(player, ItemIdentifiers.RAW_GUIDE_CAKE)) return bakeTalk(player);
    const lost = ENCHANTED.filter(([, id]) => !has(player, id)).map(([bit]) => bit);
    return [me("I made the cake... but I lost it.", 610), npc("Oopsy daisy! You'll have to make another one!", 588),
      ...replacementLines(player, lost)];
  }

  // ---------------------------------------------------------------- quizzes

  const INTROS = {
    egg: npc("Okay. You will be presented with some people that you may have come across on your travels - it's up to you to recall their names. Guess three correctly without error and you will succeed in enchanting the egg.", 591),
    milk: npc("Okay. You must answer 3 general questions about our lands correctly without getting one wrong. You have as many chances as you need.", 590),
    flour: npc("For enchanting this item you will be shown a selection of items, when you stop viewing this selection you'll have to answer three questions correctly in a row and then the flour will be enchanted with guidance.", 591),
  };
  const READY = { egg: "Okay. Let's start!", milk: "Okay. I'm ready!", flour: "Quiz me!" };

  /**
   * The player's "Okay. Let's start!" and Traiborn's rules, with the quiz track (ticks 625-626). A retry
   * plays them again too (milk ticks 1537-1539, 1578-1580; flour 1708-1710).
   */
  function startQuiz(player, npcId, kind, traiborn) {
    active.set(player, { kind, npcId, traiborn, overlay: null, phase: "talk" });
    // The count belongs to one quiz: another quiz starts from nothing.
    if (quiz(player).last !== LAST_GAME[kind]) resetQuiz(player);
    setQuiz(player, { last: LAST_GAME[kind] });
    const next = kind === "egg" ? () => eggRound(player) : kind === "milk" ? () => milkQuestion(player) : () => flourDisplay(player);
    play(player, npcId, [me(READY[kind], 588), run(() => quizSong(player)), INTROS[kind], run(next)]);
  }

  /** "Try again?" after a wrong answer (ticks 666, 1536). */
  function tryAgain(player, npcId, kind, traiborn) {
    return menu("Try again?", [READY[kind], () => startQuiz(player, npcId, kind, traiborn)],
      ["No thanks.", () => {
        active.delete(player);
        player.getPacketSender().sendInterfaceRemoval();
        // Tick 669: back to the area's track.
        areaSong(player, SONG_FADES);
      }]);
  }

  function pick(list, key, player) {
    const { q1, q2 } = quiz(player);
    const free = list.filter((entry) => entry[key] !== q1 && entry[key] !== q2);
    return free[Math.floor(Math.random() * free.length)];
  }

  // Egg: a vision of someone, then "Name that person!" (ticks 633-665, 787-826, 1454-1462).

  function eggRound(player) {
    const state = active.get(player);
    if (!state) return false;
    state.phase = "vision";
    const person = pick(PEOPLE, "q", player);
    state.person = person;
    const back = player.getLocation();
    const exit = [back.getX(), back.getY(), back.getZ()];
    state.back = exit;
    player.setAttribute(VISION_EXIT_ATTRIBUTE, exit);
    closeOverlay(player);
    player.getPacketSender().sendInterfaceRemoval();
    Scenes.fade(player, true);
    Scenes.later(player, 2, () => {
      if (active.get(player) !== state) return;
      const scene = Scenes.open(player, "lumbridge-guide-vision", VISION.bounds, {},
        { instance: { sourceChunk: VISION.sourceChunk, size: VISION.size }, at: VISION.at, exit });
      Scenes.controls(player, true);
      // Ticks 636, 792, 822, 855: a tick after arriving the player turns to where the person will stand.
      Scenes.later(scene, 1, () => {
        Scenes.face(player, VISION.npc);
        Scenes.camera(player, ...VISION.camera, VISION_CAMERA_RATES);
      });
      Scenes.later(scene, 4, () => Scenes.fade(player, false));
      Scenes.later(scene, 5, () => showPerson(player, scene, person));
      Scenes.later(scene, 16, () => {
        closeOverlay(player);
        Scenes.fade(player, true);
      });
      Scenes.later(scene, 18, () => {
        state.phase = "talk";
        Scenes.end(player, false);
        player.moveTo(new api.core.Location(...exit));
      });
      // Tick 657: the room again, then the question.
      Scenes.later(player, 22, () => {
        if (active.get(player) !== state) return;
        Scenes.fade(player, false);
        eggOverlay(player);
        faceTraiborn(player, state.traiborn);
        play(player, state.npcId, [npc("Name that person!", 588), run(() => eggAnswers(player, person))]);
      });
    });
    return false;
  }

  /** Ticks 657-658: the player turns to Traiborn with the question, and he to the player on the next tick. */
  function faceTraiborn(player, traiborn) {
    if (!traiborn) return;
    Scenes.face(player, traiborn.getLocation());
    Scenes.later(player, 1, () => {
      if (traiborn.isRegistered() && active.get(player)?.traiborn === traiborn) traiborn.setMobileInteraction(player);
    });
  }

  function showPerson(player, scene, person) {
    const { Animation, Graphic } = api.core;
    const actor = Scenes.actor(scene, person.npc, VISION.npc, VISION.at);
    if (actor) {
      actor.performGraphic(new Graphic(person.spot));
      actor.performAnimation(new Animation(person.anim));
      // Tick 640: the projectile drops a tile from the person, 51 to 124 client cycles.
      const from = Scenes.tileFor(scene, VISION.npc);
      const to = Scenes.tileFor(scene, [VISION.npc[0], VISION.npc[1] - 1, 0]);
      player.getPacketSender().sendProjectile(from, to, 0, 124, person.spot + 1, 41, 37, null, 51, 15, 11);
    }
    player.getPacketSender().sendSound(SYNTH_VISION, 1, 0);
    Scenes.closeFade(player);
    eggOverlay(player);
  }

  /** Overlay 0: its three marks show the people named so far (ticks 640, 796, 826). */
  function eggOverlay(player) {
    openOverlay(player, 0);
    for (const component of [21, 17, 13, 9, 5]) hide(player, 0, component, true);
    for (const component of [21, 17, 13].slice(0, quiz(player).tot)) hide(player, 0, component, false);
  }

  function eggAnswers(player, person) {
    const state = active.get(player);
    if (!state) return false;
    play(player, state.npcId, [menu("Select an option", ...person.names.map((name, index) => [name, () => {
      if (index === person.answer) eggCorrect(player, person);
      else wrong(player, "egg", "Nope, that's not right, you'll have to start again.");
    }]))]);
    return false;
  }

  function eggCorrect(player, person) {
    const state = active.get(player);
    if (!state) return;
    const { tot, q1 } = quiz(player);
    const count = tot + 1;
    const sender = player.getPacketSender();
    if (count < 3) {
      setQuiz(player, { tot: count, [count === 1 ? "q1" : "q2"]: person.q, ...(count === 1 ? {} : { q1 }) });
      sender.sendSound(SYNTH_CORRECT, 1, 0);
      for (const component of [21, 17].slice(0, count)) hide(player, 0, component, false);
      sender.sendSound(SYNTH_EGG_CORRECT, 1, 0);
      play(player, state.npcId, [npc(count === 1 ? "Correct - and now the second character:" : "Correct - and now the third and final character:", 588),
        run(() => eggRound(player))]);
      return;
    }
    // Tick 1454: the third name; the egg goes, the mark shows and the win sting plays.
    if (!enchant(player, "egg")) return;
    sender.sendSound(SYNTH_CORRECT, 1, 0);
    for (const component of [21, 17, 13]) hide(player, 0, component, false);
    sender.sendSound(SYNTH_EGG_CORRECT, 1, 0);
    winSting(player);
    play(player, state.npcId, [npc("Congratulations!", 588),
      run(() => {
        areaSong(player, NO_FADES);
        closeOverlay(player);
      }),
      npc("That's correct.", 588),
      me("That wasn't so bad. Now what?", 588),
      npc("Well, there is the case of the magic words of enchantment - repeat after me:", 589),
      npc("Dandolino Zadribrim!", 588),
      me("Dandy lino zadim!", 588),
      npc("Not quite, but it'll do. I will hold onto the Enchanted Egg for you until you need it.", 589),
      ...allEnchanted(player)]);
  }

  // Milk: three questions about the lands (ticks 1529-1625).

  function milkQuestion(player) {
    const state = active.get(player);
    if (!state) return false;
    const count = quiz(player).tot;
    const question = pick(QUESTIONS, "id", player);
    play(player, state.npcId, [box(`--- Question ${count + 1} ---`),
      run(() => { if (state.overlay !== 3) openOverlay(player, 3); }),
      npc(question.text, question.text.length > 70 ? 555 : 554),
      run(() => {
        hide(player, 3, 3, false);
        play(player, state.npcId, [menu("Select an option", ...question.options.map((option, index) => [option, () => {
          if (index === question.answer) milkCorrect(player, question);
          else wrong(player, "milk", "That's not right. You'll have to start again.");
        }]))]);
        return false;
      })]);
    return false;
  }

  function milkCorrect(player, question) {
    const state = active.get(player);
    if (!state) return;
    const { tot, q1 } = quiz(player);
    const count = tot + 1;
    player.getPacketSender().sendSound(SYNTH_CORRECT, 1, 0);
    hide(player, 3, 3, true);
    const lines = { 1: [15, 11, "Correct! Good job! Two more to go."], 2: [11, 9, "Correct! Well done. One more to go."],
      3: [9, 5, "Correct! Well done. That's all three answered!"] }[count];
    hide(player, 3, lines[0], true);
    hide(player, 3, lines[1], false);
    if (count < 3) {
      setQuiz(player, { tot: count, [count === 1 ? "q1" : "q2"]: question.id, ...(count === 1 ? {} : { q1 }) });
      play(player, state.npcId, [npc(lines[2], 588), run(() => milkQuestion(player))]);
      return;
    }
    play(player, state.npcId, [npc(lines[2], 588),
      // Tick 1608: the milk goes with "That's correct.", the win sting and the area's track.
      run(() => {
        if (!enchant(player, "milk")) return false;
        winSting(player);
        areaSong(player, NO_FADES);
        closeOverlay(player);
      }),
      npc("That's correct.", 588),
      me("Now what?", 554),
      npc("Repeat after me... Skalindom Ralinaplo.", 589),
      me("Skelly domy ralipo!", 588),
      npc("....Close enough. The milk has now been enchanted!", 588),
      me("You're making this up aren't you?", 554),
      npc("How dare you! Now get me the next ingredient! I will hold onto the Enchanted Milk for you until you need it.", 616),
      ...allEnchanted(player)]);
  }

  // Flour: a set of items to remember, then a question on it (ticks 1648-1858).

  function flourDisplay(player) {
    const state = active.get(player);
    if (!state) return false;
    const set = pick(SETS, "group", player);
    state.set = set;
    const sender = player.getPacketSender();
    const inventory = SET_INVENTORY + set.group - 1;
    player.getDialogueManager().reset();
    sender.sendInterfaceRemoval();
    state.phase = "display";
    sender.sendInventory(inventory, set.items.length, set.items.map((id) => ({ id, amount: 1 })), DISPLAY_GROUP);
    sender.sendInterfaceScript(2524, [3355702, 0]);
    sender.sendInterface(DISPLAY_GROUP);
    sender.sendClientScript(3604, inventory);
    sender.sendVarbit(6719, 2);
    return false;
  }

  /** Tick 1700: the set is closed and its question asked. */
  function flourQuestion(player) {
    const state = active.get(player);
    if (state?.phase !== "display") return;
    state.phase = "talk";
    const set = state.set;
    const sender = player.getPacketSender();
    for (let i = 0; i < SETS.length; i++) sender.sendInventoryStopTransmit(SET_INVENTORY + i);
    const count = quiz(player).tot;
    openOverlay(player, 1);
    hide(player, 1, 9, count !== 0);
    if (count === 1) hide(player, 1, 7, false);
    if (count === 2) hide(player, 1, 5, false);
    hide(player, 1, 3, false);
    sender.sendInterfaceRemoval();
    sender.sendVarbit(6719, 0);
    play(player, state.npcId, [npc(set.text, 554), run(() => {
      play(player, state.npcId, [menu("Select an option", ...set.options.map((option, index) => [option, () => {
        if (index === set.answer) flourCorrect(player, set);
        else wrong(player, "flour", "Sorry, that's not right. You'll have to start again.");
      }]))]);
      return false;
    })]);
  }

  function flourCorrect(player, set) {
    const state = active.get(player);
    if (!state) return;
    const { tot, q1 } = quiz(player);
    const count = tot + 1;
    player.getPacketSender().sendSound(SYNTH_CORRECT, 1, 0);
    hide(player, 1, 3, true);
    if (count < 3) {
      setQuiz(player, { tot: count, [count === 1 ? "q1" : "q2"]: set.group, ...(count === 1 ? {} : { q1 }) });
      hide(player, 1, 9, true);
      if (count === 2) hide(player, 1, 7, true);
      hide(player, 1, count === 1 ? 7 : 5, false);
      play(player, state.npcId, [npc(count === 1 ? "That's correct - onto the second set!" : "Correct - and now the third and final set:", 588),
        run(() => flourDisplay(player))]);
      return;
    }
    // Tick 1849: the flour goes and the area's track comes back; no win sting for the flour.
    if (!enchant(player, "flour")) return;
    areaSong(player, SONG_FADES);
    closeOverlay(player);
    play(player, state.npcId, [npc("That's correct.", 588),
      me("And that's it?", 588),
      npc("You have to repeat the magic words of course!", 588),
      me("Oh, of course...", 588),
      npc("Splendidium romelno!", 588),
      me("Spendy dum romeo!", 588),
      npc("We shall make a wizard of you yet. I will hold onto the enchanted flour for you until you need it.", 589),
      ...allEnchanted(player)]);
  }

  /** A wrong answer: the count starts again (ticks 665, 1535). */
  function wrong(player, kind, text) {
    const state = active.get(player);
    if (!state) return;
    resetQuiz(player);
    player.getPacketSender().sendSound(SYNTH_WRONG, 1, 0);
    // Ticks 669, 1535, 1705: back to the area's track.
    areaSong(player, SONG_FADES);
    closeOverlay(player);
    play(player, state.npcId, [npc(text, 588), tryAgain(player, state.npcId, kind, state.traiborn)]);
  }

  /**
   * The third right answer: the ingredient is Traiborn's to keep, and its bit is set. Live always has it
   * in the pack here (tick 1454); without it (dropped mid-quiz) the quiz ends with nothing enchanted.
   * Returns false then, and the caller stops before the reward lines.
   */
  function enchant(player, kind) {
    const raw = { egg: ItemIdentifiers.EGG, milk: ItemIdentifiers.BUCKET_OF_MILK, flour: ItemIdentifiers.POT_OF_FLOUR }[kind];
    if (!has(player, raw)) {
      endQuiz(player);
      player.getPacketSender().sendInterfaceRemoval();
      return false;
    }
    player.getInventory().deleteNumber(raw, 1);
    resetQuiz(player);
    setGuideState(player, guideState(player) | { egg: EGG, milk: MILK, flour: FLOUR }[kind]);
    return true;
  }

  /** The quiz stops without a reward: its overlay goes and the area's track comes back (tick 1711). */
  function endQuiz(player) {
    closeOverlay(player);
    active.delete(player);
    areaSong(player, SONG_FADES);
  }

  /**
   * After the third ingredient (ticks 1856-1858): stage 3 comes with "Thank you.", and with it the three
   * enchanted ingredients and hundred_guide_itemonce.
   */
  function allEnchanted(player) {
    return [run(() => {
      active.delete(player);
      if ((guideState(player) & (EGG | MILK | FLOUR)) !== (EGG | MILK | FLOUR)) {
        player.getPacketSender().sendInterfaceRemoval();
        return false;
      }
      return true;
    }),
    me("So I've enchanted all three ingredients now?", 554),
    npc("Indeed, best you go bake the cake! You can do it the same way as making an ordinary cake.", 589),
    run(() => {
      setGuideStage(player, 3);
      for (const [, id] of ENCHANTED) giveIngredient(player, id);
      setGuideState(player, guideState(player) | ITEMS_GIVEN);
    }),
    me("Thank you.", 567)];
  }

  // ---------------------------------------------------------------- hooks

  function handleTraiborn(event) {
    const { player, npcId } = event;
    if (!TRAIBORN_IDS.has(npcId) || stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 8)) return false;
    if (event.definition?.getActions?.()?.[event.clickType - 1] !== "Talk-to") return false;
    if (guideQuestStage(player) < 1) return false;
    event.handled = true;
    if (Scenes.get(player)) return true;
    closeOverlay(player);
    active.delete(player);
    talk(player, npcId, event.npc);
    return true;
  }

  function handleDisplayButton(event) {
    if (event.groupId !== DISPLAY_GROUP || event.childId !== DISPLAY_CONTINUE_CHILD
      || active.get(event.player)?.phase !== "display") return;
    event.handled = true;
    flourQuestion(event.player);
  }

  /**
   * The item set closed another way than its button (Escape, a drop): the quiz ends and Traiborn has to be
   * asked again (ticks 1711 and 1726; the Wiki's "don't use the ESC key").
   */
  function handleClosed({ player, interfaceId }) {
    const state = player && active.get(player);
    if (!state) return;
    if (interfaceId === DISPLAY_GROUP && state.phase === "display") {
      const sender = player.getPacketSender();
      for (let i = 0; i < SETS.length; i++) sender.sendInventoryStopTransmit(SET_INVENTORY + i);
      sender.sendVarbit(6719, 0);
      // The Wiki: Escape "will reset that portion of the test" (no recording closes it with a count running).
      resetQuiz(player);
      endQuiz(player);
      return;
    }
    // A conversation walked away from mid-quiz: its overlay goes with it.
    if (state.phase !== "talk") return;
    Scenes.later(player, 1, () => {
      if (active.get(player) !== state || state.phase !== "talk" || Scenes.chatOpen(player)) return;
      closeOverlay(player);
      active.delete(player);
    });
  }

  function visionEnded(player, _scene, logout) {
    player.setAttribute(VISION_EXIT_ATTRIBUTE, null);
    if (!logout) return;
    active.delete(player);
  }

  /**
   * Any enchanted ingredient on the cake tin (ticks 1945, 2161): the egg, flour, milk and tin go, then the
   * pot, raw cake and bucket take the first free slots in that order.
   */
  function handleMix(event) {
    const { player, usedItemId, usedWithItemId } = event;
    if (stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 8)) return;
    const ingredients = ENCHANTED.map(([, id]) => id);
    const pair = [usedItemId, usedWithItemId];
    if (!pair.includes(ItemIdentifiers.CAKE_TIN) || !pair.some((id) => ingredients.includes(id))) return;
    event.handled = true;
    if (!ingredients.every((id) => has(player, id))) {
      // Ours: no recording of a partial mix.
      player.sendMessage("Nothing interesting happens.");
      return;
    }
    const inventory = player.getInventory();
    for (const id of [ItemIdentifiers.ENCHANTED_EGG, ItemIdentifiers.ENCHANTED_FLOUR, ItemIdentifiers.ENCHANTED_MILK,
      ItemIdentifiers.CAKE_TIN]) inventory.deleteNumber(id, 1);
    for (const id of [ItemIdentifiers.POT, ItemIdentifiers.RAW_GUIDE_CAKE, ItemIdentifiers.BUCKET]) inventory.adds(id, 1);
    player.sendMessage("You made an uncooked Cake of Guidance mix!");
  }

  /**
   * Cook on the castle range with the raw cake (ticks 1995, 2201): it bakes at once; the raw cake goes, then
   * the cake and the tin take the first free slots. 60 Cooking XP, cooking_success_count up one, and guide
   * stage 4. The Wiki names only this range.
   */
  function bake(player, object) {
    const inventory = player.getInventory();
    const { Animation, Skill } = api.core;
    // The tin needs a slot of its own (ours: no recording of a full pack).
    if (inventory.getFreeSlots() < 1) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    player.performAnimation(new Animation(896));
    player.setPositionToFace?.(object.getLocation());
    inventory.deleteNumber(ItemIdentifiers.RAW_GUIDE_CAKE, 1);
    inventory.adds(ItemIdentifiers.CAKE_OF_GUIDANCE, 1);
    inventory.adds(ItemIdentifiers.CAKE_TIN, 1);
    api.emitCustomEvent("cooking:count", { player, burnt: false });
    player.getPacketSender().sendTypedMessage(105, "You successfully bake a Cake of Guidance.");
    player.getPacketSender().sendSound(2577, 1, 0);
    player.getSkillManager().addExperiences(Skill.COOKING, 60);
    setGuideStage(player, 4);
  }

  function canBake(player, objectId) {
    return objectId === COOKING_RANGE && stage(player) >= STAGE_OPENING_COMPLETE && !hasFlag(player, 8)
      && has(player, ItemIdentifiers.RAW_GUIDE_CAKE);
  }

  function handleRangeOp(event) {
    const { player, object } = event;
    if (!player || !canBake(player, event.objectId)) return;
    if (event.definition?.getActions?.()?.[event.clickType - 1] !== "Cook") return;
    event.handled = true;
    bake(player, object);
  }

  function handleRangeItem(event) {
    if (event.itemId !== ItemIdentifiers.RAW_GUIDE_CAKE || !canBake(event.player, event.objectId)) return;
    event.handled = true;
    bake(event.player, event.object ?? { getLocation: () => event.player.getLocation() });
  }

  /** Aris's lines on Inspect: once agreed, the "again" page; with the cake baked, the cake page (ticks 538, 2023, 2390). */
  function inspectVariant(player, base) {
    const progress = guideQuestStage(player);
    if (progress >= 4) return "finishing-up-inspecting-the-lumbridge-guide-after-baking-the-cake";
    if (progress >= 1) return "starting-out-inspecting-the-lumbridge-guide-again";
    return base;
  }

  /** A player saved inside the vision (the server stopped there) comes back where the quiz began. */
  function recover(player) {
    const exit = player.getAttribute?.(VISION_EXIT_ATTRIBUTE);
    if (!Array.isArray(exit) || Scenes.get(player)) return;
    player.setAttribute(VISION_EXIT_ATTRIBUTE, null);
    player.moveTo(new api.core.Location(...exit));
  }

  return { recover, handleTraiborn, handleDisplayButton, handleClosed, handleMix, handleRangeOp, handleRangeItem, inspectVariant, quiz };
}

module.exports = createLumbridgeGuide;
// The quiz data, for the Quest Helper's answers.
Object.assign(module.exports, { PEOPLE, QUESTIONS, SETS });
