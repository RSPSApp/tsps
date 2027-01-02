/**
 * Cold War's conversations: every Talk-to and Larry's Tuxedo-time and Travel, as the user's revision 243.1 capture
 * (ColdWar.bin) plays them, with the words from the Wiki's "Cold War" and "Larry" transcript pages.
 *
 * A conversation is a page variant cut and patched by a select function: `run` steps do the quest's work between
 * lines and `wait` steps hold the chat while a scene plays. Lines and menus only the capture has (no transcript
 * variant holds them) are written here as steps, with their tick. Where the Wiki and the capture differ, the capture
 * wins and the comment says so.
 */
const { startTranscript, questStartMessage } = require("../QuestRuntime");
const { STAGE, ATTRIBUTE } = require("./State.ColdWar");
const { talkMaySetOff } = require("../../world/LastClick");

const PAGE = "Cold War";
const LARRY_PAGE = "Larry";
const RUN_ID = "cold-war:run";

const say = (speaker, text) => ({ type: "line", speaker, text });
const npcSays = (text) => ({ npc: text });
const playerSays = (text) => ({ player: text });
const menu = (prompt, options) => ({ type: "choice", ...(prompt ? { prompt } : {}), options });
const END = { type: "end" };
/** Penguin chat heads: peng_chat_quizzical, peng_chat_sad. */
const HEAD = Object.freeze({ QUIZZICAL: 5662, SAD: 5665 });
const run = (fn) => ({ type: "action", id: RUN_ID, text: "", run: fn });
/** Larry's boat or teleport, on the last click of his talk (LastClick.js). */
const trip = (fn) => ({ type: "action", id: RUN_ID, text: "", trip: fn });
const wait = (fn) => ({ type: "action", id: RUN_ID, text: "", wait: fn });

/** The steps up to (and with) the top-level step `id`. */
function upTo(steps, id) {
  const index = steps.findIndex((step) => step?.id === id);
  return index < 0 ? steps : steps.slice(0, index + 1);
}

/** The nested steps of condition `id`, searched through every branch. */
function branch(steps, id) {
  if (!Array.isArray(steps)) return null;
  for (const step of steps) {
    if (!step || typeof step !== "object") continue;
    if (step.id === id && step.type === "condition") return step.steps ?? [];
    const nested = branch(step.steps, id);
    if (nested) return nested;
    for (const option of step.options ?? []) {
      const found = branch(option.steps, id);
      if (found) return found;
    }
  }
  return null;
}

/** The steps from the first line whose words start with `text`. */
function from(steps, text) {
  const index = steps.findIndex((step) => String(step?.text ?? step?.player ?? step?.npc ?? "").startsWith(text));
  return index < 0 ? steps : steps.slice(index);
}

/**
 * After "That's crazy!" the player asks "What do you think we should do now?" and the Wiki's page stops there, with no end
 * mark: Larry's answer stands only under the other option. Both options get it, or the first could never move the quest on.
 */
function bothHearThePlan(steps) {
  return steps.map((step) => {
    if (step?.type !== "choice") return step;
    const plan = from(step.options.at(-1).steps, "We need to get closer to the penguins.");
    return { ...step, options: step.options.map((option) => option.steps.includes(plan[0]) ? option : { ...option, steps: [...option.steps, ...plan] }) };
  });
}

/** Deep map over steps (and option and condition bodies). */
function mapSteps(steps, fn) {
  return (steps ?? []).flatMap((step) => {
    if (!step || typeof step !== "object") return [step];
    const copy = { ...step };
    if (Array.isArray(copy.steps)) copy.steps = mapSteps(copy.steps, fn);
    if (Array.isArray(copy.options)) copy.options = copy.options.map((option) => ({ ...option, steps: mapSteps(option.steps, fn) }));
    const out = fn(copy);
    return out === undefined ? [copy] : out;
  });
}

/** `steps`, its first step a menu, with `options` at the top of that menu. */
const withOptions = (options, [first, ...rest]) => [{ ...first, options: [...options, ...first.options] }, ...rest];

const textOf = (step) => String(step?.text ?? step?.player ?? step?.npc ?? "");

module.exports = function createTalk(api, ids, state, suit, scenes, quest) {
  const { Equipment, Skill } = api.core;
  const { NPC, ITEM, LOC } = ids;
  const { Scenes } = scenes;
  /** Players who heard a greeting's opening once (the capture's second try starts at "I better try..."). */
  const heardIntro = { zoo: new WeakSet(), sheep: new WeakSet(), kgp: new WeakSet() };

  const stage = (player) => state.getStage(player);
  const has = (player, id, amount = 1) => player.getInventory().getAmount(id) >= amount;
  const give = (player, id, amount = 1) => player.getInventory().adds(id, amount);
  const take = (player, id, amount = 1) => player.getInventory().deleteNumber(id, amount);
  /** Carried, worn or in any bank tab. */
  const owns = (player, id) => api.core.Bank.owns(player, id);
  const npcIdOf = (event) => event.npc?.getId?.() ?? event.npcId;
  const at = (event) => event.npc?.getLocation?.() ?? event.player.getLocation();
  const onIceberg = (location) => location.getZ() === 1 && location.getY() >= 3960 && location.getY() < 4100;

  function questComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /** Plays a variant of the Cold War page (or `page`) cut by `select`. */
  function play(event, variant, select, page = PAGE, npcId = npcIdOf(event)) {
    return startTranscript(api, event.player, npcId, page, variant, select, event.npc ?? null);
  }
  /** Plays steps of our own, under the Cold War page (its speakers and heads). */
  function script(event, steps, npcId = npcIdOf(event)) {
    return play(event, "getting-started-speaking-to-larry-at-ardougne-zoo", () => steps, PAGE, npcId);
  }

  // ------------------------------------------------------------------------------------------------- Larry

  const larryPlace = (event) => {
    const id = npcIdOf(event);
    if (id === NPC.LARRY_FARM) return "farm";
    if (id === NPC.LARRY_RELLEKKA) return "rellekka";
    if (id === NPC.LARRY_ICEBERG || onIceberg(at(event))) return "iceberg";
    return "zoo";
  };

  /** The way to the iceberg from where Larry stands: a teleport from the zoo and Lumbridge, the boat from Rellekka. */
  function toIceberg(event, after) {
    if (larryPlace(event) === "rellekka") scenes.sail(event.player, true, after);
    else scenes.teleport(event.player, scenes.ICEBERG, after);
  }

  const icebergPrompt = (event, prompt, onYes) => menu(prompt, [
    { text: "Yes", steps: [trip((player) => { onYes?.(player); toIceberg(event); })] },
    { text: "No", steps: [playerSays("No.")] },
  ]);

  /** Larry's materials talk (t188-276), the Wiki's "What do I need" checks with our lines for a missing item. */
  function materials(event) {
    const missing = [
      ["RHMS4E", ITEM.OAK_PLANK, 10, "You still need 10 oak planks."],
      ["7OC0wq", ITEM.STEEL_NAILS, 10, "You still need 10 steel nails."],
      ["moBm_9", ITEM.HAMMER, 1, "You still need a hammer."],
    ];
    const check = (player) => missing.find(([, id, amount]) => !has(player, id, amount));
    const ready = [
      npcSays("You have all the materials. Off to the iceberg!"),
      icebergPrompt(event, "Are you ready to go to the iceberg?"),
    ];
    const gate = (lead) => {
      const lack = check(event.player);
      // Ours: the capture only went with everything carried; the Wiki marks these refusals as missing.
      return lack ? [...lead, npcSays(lack[3])] : [...lead, ...ready];
    };
    play(event, "getting-started-getting-materials-to-build-the-hideout", (steps) => mapSteps(steps, (step) => {
      if (step.type !== "choice" || step.options?.[0]?.text !== "Yes, I have all the materials.") return undefined;
      return [{
        ...step,
        options: step.options.map((option) => {
          if (option.text === "Yes, I have all the materials.") return { ...option, steps: gate([playerSays("Yes, I have them with me.")]) };
          if (option.text === "What do I need to get?") return { ...option, steps: gate([playerSays("What do I need to get?")]) };
          return option;
        }),
      }];
    }));
  }

  /** Stage 0 at the zoo (t115-185): the Larry page's start, its menu as live asks it. */
  function start(event) {
    play(event, "standard-dialogue-at-ardougne-zoo-before-cold-war", (steps) => steps.map((step) => {
      if (step?.type !== "choice") return step;
      const yes = (step.options[0].steps ?? []).filter((entry) => entry?.type !== "end" && entry?.id !== "919VsK")
        .map((entry) => (entry.player === "Ok! Okay then. So, what did you need me to do?" ? playerSays("Oh! Okay then. So, what did you need me to do?") : entry));
      return menu("Start the Cold War quest?", [
        { text: "Yes.", steps: [run((player) => {
          state.setStage(player, STAGE.STARTED);
          player.sendMessage(questStartMessage(player, "Cold War"));
        }), ...yes] },
        { text: "No.", steps: [playerSays("I don't think so.")] },
      ]);
    }), LARRY_PAGE);
  }

  /** The observation (t368-433) and its replays (t425-473): `first` sets the stage. */
  function observe(event, variant, first, opening) {
    const { player } = event;
    play(event, variant, (steps) => mapSteps(steps, (step) => {
      if (opening && step.player === "Can we start observing the penguins?") return [playerSays(opening)];
      if (step.type !== "action") return undefined;
      if (step.id === "7rg9i8" || step.id === "w2Aq7F") return [wait((resume) => {
        state.ensureGreeting(player);
        scenes.startObservation(player, resume);
      })];
      if (step.id === "bq2--X" || step.id === "tilZ9Y") return [];
      if (step.id === "oFxpz9" || step.id === "Dm0rev") return [wait((resume) => {
        scenes.endObservation(player, state.ensureGreeting(player), () => {
          if (first) state.advance(player, STAGE.HIDE_BUILT, STAGE.OBSERVED);
          resume();
        });
      }), END];
      return undefined;
    }));
  }

  function observeFromHide(event) {
    const { player } = event;
    if (suit.inSuit(player)) return script(event, [playerSays("I need to get out of this suit first.")], NPC.LARRY_ICEBERG);
    const value = stage(player);
    if (value === STAGE.HIDE_BUILT) return observe(event, "first-trip-to-the-iceberg-with-a-fully-built-hideout", true);
    return observe(event, "first-trip-to-the-iceberg-with-a-fully-built-hideout-interacting-with-the-hideout-again", false);
  }

  /** "Penguin time!" and its refusals (t1163-1213), then the suit. */
  function penguinTime(event, lead = [playerSays("Penguin time!")]) {
    const { player, npc } = event;
    const steps = [...lead];
    if (!suit.hasSuit(player)) steps.push(npcSays("You don't seem to have the suit with you."));
    else if (!suit.handsFree(player)) steps.push(npcSays("You will need your hands free to operate the suit."));
    else if (!suit.capeFree(player)) steps.push(npcSays("You can't wear a cape inside the suit, it might get caught."));
    else steps.push(run(() => suit.putOn(player, npc)));
    return script(event, steps);
  }

  /** Larry's zoo story (t1139-1163) the first time, "Penguin time!" after. */
  function zooStory(event) {
    const { player } = event;
    if (state.suitTold(player)) return penguinTime(event);
    play(event, "testing-the-suit-at-the-zoo-speaking-to-larry-at-ardougne-zoo", (steps) => {
      const lead = steps.slice(0, steps.findIndex((step) => step?.type === "condition"));
      return [...lead, run(() => {
        state.setSuitTold(player, true);
        penguinTime(event, []);
      }), END];
    });
  }

  /** Out of the suit with Larry's spell (t1351-1361). */
  function growBack(event) {
    play(event, "testing-the-suit-at-the-zoo-speaking-to-larry-at-ardougne-zoo-using-larry-s-tuxedo-time-while-in-the-suit",
      (steps) => [...steps.filter((step) => step?.id !== "eFxEgK"), run((player) => suit.takeOff(player, "larry", event.npc))]);
  }

  /** The post-quest menus (t4360, t4510, t4689). */
  function afterQuest(event) {
    const { player } = event;
    const place = larryPlace(event);
    const penguins = { text: "What are we going to do about the penguins?", steps: [
      playerSays("What are we going to do about the penguins?"),
      npcSays("I can't speak right now. I have too much to do. I will contact you when the time is right."),
    ] };
    const book = { text: "I've lost the clockwork book, could I have another?", steps: [
      playerSays("I've lost the clockwork book, could I have another?"),
      npcSays("Well, lucky for you I did make another copy. But be more careful!"),
      run(() => give(player, ITEM.BOOK)),
    ] };
    const options = [];
    if (place === "rellekka") {
      options.push({ text: "I'd like to travel to the iceberg.", steps: [
        npcSays("On the way I'll tell you how I learned to teleport. Well, this one time I got stuck in a wall..."),
        trip(() => scenes.sail(player, true)),
      ] });
    } else {
      options.push(penguins);
      if (place === "iceberg") options.push({ text: "I'd like to travel to Rellekka.", steps: [trip(() => scenes.sail(player, false))] });
    }
    if (place !== "iceberg" && !owns(player, ITEM.BOOK)) options.push(book);
    script(event, [menu(null, options)]);
  }

  /** "I can't talk about that right now." (t351): Larry's Tuxedo-time before the suit. */
  const notNow = (event) => script(event, [npcSays("I can't talk about that right now.")]);

  /** Making Friends with My Arm has the talk at the boat from when My Arm is asked along (its stage 10) to its end. */
  function bringsMyArm(player) {
    const quest = { player, key: "making_friends_with_my_arm", stage: 0, complete: false };
    api.emitCustomEvent("quest:get-stage", quest);
    api.emitCustomEvent("quest:is-complete", quest);
    return quest.stage >= 10 && !quest.complete;
  }

  function talkLarry(event) {
    const { player } = event;
    const value = stage(player);
    const place = larryPlace(event);
    if (scenes.inScene(player)) return true;
    if (suit.inSuit(player)) {
      // t1807: Larry's warning, then his spell.
      play(event, "testing-the-suit-at-the-zoo-speaking-to-larry-at-ardougne-zoo-speaking-to-larry-while-in-the-suit",
        (steps) => [...steps, run(() => suit.takeOff(player, "larry", event.npc))]);
      return true;
    }
    if (value >= STAGE.COMPLETE && place === "rellekka" && bringsMyArm(player)) return false;
    if (value >= STAGE.COMPLETE) return afterQuest(event), true;
    if (value === STAGE.NOT_STARTED) {
      if (place === "rellekka") play(event, "standard-dialogue-at-rellekka-boat-before-cold-war", null, LARRY_PAGE);
      else start(event);
      return true;
    }
    if (place === "iceberg") return talkLarryIceberg(event, value), true;
    if (place === "farm") return talkLarryLumbridge(event, value), true;
    return talkLarryAway(event, value, place), true;
  }

  function talkLarryIceberg(event, value) {
    const { player } = event;
    const hide = state.hide(player);
    if (value < STAGE.HIDE_BUILT) {
      if (hide === 0) return play(event, "first-trip-to-the-iceberg-before-building-the-hideout");
      return play(event, "first-trip-to-the-iceberg-with-hideout-partially-built");
    }
    if (value === STAGE.HIDE_BUILT) {
      return observe(event, "first-trip-to-the-iceberg-with-a-fully-built-hideout", true,
        "Right, well, the bird hide is done. Are we going to start observing?");
    }
    if (value === STAGE.OBSERVED) {
      // t485-508: the plan, and the stage on Larry's last line.
      return play(event, "first-trip-to-the-iceberg-after-observing-the-penguins", (steps) => mapSteps(bothHearThePlan(steps), (step) => {
        if (textOf(step).startsWith("We can't discuss it here")) return [step, run(() => state.advance(player, STAGE.OBSERVED, STAGE.PLAN))];
        return undefined;
      }));
    }
    if (value === STAGE.PLAN) return play(event, "first-trip-to-the-iceberg-after-observing-the-penguins-speaking-to-larry-again-without-leaving");
    if (value === STAGE.BOOK) return suitCheck(event, false);
    if (value === STAGE.SUIT_SHOWN) {
      // t1063-1089: no Yes/No live (the Wiki has one): the stage, then Larry is too tired to teleport.
      return play(event, "planning-the-infiltration-second-iceberg-visit", (steps) => {
        const index = steps.findIndex((step) => step?.type === "choice" && step.options?.[0]?.text === "Yes.");
        return [...steps.slice(0, index), run(() => state.advance(player, STAGE.SUIT_SHOWN, STAGE.ZOO_TEST)),
          npcSays("I'm too tired to teleport again. You'll have to get back to the Zoo on your own.")];
      });
    }
    if (value < STAGE.OUTPOST_KNOWN) {
      // t1091: the Wiki's repeat line, then the capture's.
      return play(event, "planning-the-infiltration-second-iceberg-visit-speaking-to-larry-again-without-leaving", (steps) => [...steps,
        npcSays("I'm too tired to teleport again. You'll have to get back to the Zoo on your own.")]);
    }
    if (value < STAGE.ID_NEEDED) return play(event, "entering-the-outpost-speaking-to-larry");
    if (value < STAGE.ENTRY) return play(event, "entering-the-outpost-asking-larry-about-an-id");
    if (value < STAGE.COURSE_DONE) return script(event, [npcSays("Now you can try and enter the outpost. This is exciting.")]); // ours
    if (value === STAGE.COURSE_DONE) {
      return play(event, "inside-the-outpost-reporting-to-larry-after-finding-about-penguin-training",
        (steps) => [...steps, run(() => state.advance(player, STAGE.COURSE_DONE, STAGE.ARMY_REPORTED))]);
    }
    if (value === STAGE.BARDS) return play(event, "searching-for-the-secret-room-asking-penguins-in-a-room-nearby-about-the-door-asking-larry-about-the-cowbell-and-bongos");
    if (value < STAGE.ICELORD_KILLED) return play(event, "searching-for-the-secret-room-speaking-to-larry-again-before-looking-for-the-war-room");
    // t4255-4322: the dance, and the war plans after Larry's last line.
    return play(event, "finishing-up-after-escaping-the-ice-lords", (steps) => {
      const end = steps.findIndex((step) => step?.type === "end");
      return mapSteps(end < 0 ? steps : steps.slice(0, end), (step) => {
        if (step.id === "LaGhbe") return [run(() => event.npc?.performAnimation?.(new api.core.Animation(ids.SEQ.LARRY_DANCE)))];
        return undefined;
      }).concat([run(() => scenes.warPlans(player, () => finish(player)))]);
    });
  }

  function finish(player) {
    if (quest().isComplete(player)) return;
    state.setKgp(player, 0);
    state.setPongChat(player, false);
    quest().complete(player);
  }

  /** "Do you have the suit?" (t566-1053): the suit shown sets 30 and destroys the hide; the book again. */
  function suitCheck(event, away) {
    const { player } = event;
    play(event, "planning-the-infiltration-making-the-penguin-suit", (steps) => mapSteps(steps, (step) => {
      if (textOf(step).startsWith("That's perfect.")) {
        return [run(() => {
          state.advance(player, STAGE.BOOK, STAGE.SUIT_SHOWN);
          state.setHide(player, 3);
        }), step];
      }
      if (step.type === "choice" && step.prompt === "Do you want to go to the iceberg?") {
        return away ? [icebergPrompt(event, "Do you want to go to the iceberg?")] : [];
      }
      if (step.id === "2YQiy3") return [run(() => give(player, ITEM.BOOK))];
      return undefined;
    }));
  }

  /** Larry at the zoo or Rellekka. */
  function talkLarryAway(event, value, place) {
    const { player } = event;
    const hide = state.hide(player);
    if (value < STAGE.OBSERVED) {
      if (place === "rellekka" && hide >= 1) {
        // t316-342: the capture's lines, then the boat.
        return script(event, [
          npcSays("What did you do, lose your spade? You need to finish the bird hide. Use the boat to get back to the iceberg, post haste!"),
          menu("Do you want to use the boat?", [
            { text: "Yes", steps: [npcSays("On the way I'll tell you the 42 ways penguins can torture you using a feather... "), trip(() => scenes.sail(player, true))] },
            { text: "No", steps: [playerSays("No.")] },
          ]),
        ]);
      }
      return materials(event);
    }
    if (value === STAGE.OBSERVED || value === STAGE.PLAN) {
      // t529-564: the plan, and the book.
      return play(event, "planning-the-infiltration-speaking-to-larry-at-the-zoo-or-relekka", (steps) => mapSteps(steps, (step) => {
        if (step.id === "_0I9uW") return [run(() => {
          state.advance(player, STAGE.OBSERVED, STAGE.BOOK);
          if (!has(player, ITEM.BOOK)) give(player, ITEM.BOOK);
        })];
        return undefined;
      }));
    }
    if (value === STAGE.BOOK) return suitCheck(event, true);
    if (value === STAGE.SUIT_SHOWN) {
      // t1046-1053.
      return script(event, [
        playerSays("I've made the suit."),
        npcSays("Well done. Now let's go to the iceberg and try it out."),
        icebergPrompt(event, "Are you ready to go to the iceberg?"),
      ]);
    }
    if (place === "rellekka") return script(event, [npcSays("I can't talk about that right now.")]); // ours
    if (value === STAGE.ZOO_TEST || value === STAGE.ZOO_GREETED) return zooStory(event);
    if (value === STAGE.ZOO_REPORT) return play(event, "testing-the-suit-at-the-zoo-after-speaking-with-ardougne-zoo-s-penguins");
    return talkLarryLumbridge(event, value, true);
  }

  /** Larry at the Lumbridge farm (and the same words at the zoo where the capture went back). */
  function talkLarryLumbridge(event, value, atZoo = false) {
    const { player } = event;
    if (value === STAGE.ZOO_REPORT) return play(event, "finding-the-outpost-searching-for-the-penguins-at-lumbridge");
    if (value === STAGE.SHEEP_GREETED) {
      if (state.phraseAsked(player)) return play(event, "finding-the-outpost-not-getting-the-phrase-from-the-zoo-penguin");
      // t1680-1712 at the farm, t1724 at the zoo (no teleport line there).
      return play(event, "finding-the-outpost-returning-to-larry-about-a-secret-phrase", (steps) => {
        const lead = steps.slice(0, 3).map((step) => (textOf(step).startsWith("The penguins won't talk")
          ? playerSays("The Lumbridge penguins won't talk to me without some stupid secret phrase. These penguins are crazy!") : step));
        if (atZoo) return lead;
        return [...lead, ...steps.slice(3), menu("Are you ready to go to the Zoo?", [
          { text: "Yes", steps: [trip(() => scenes.teleport(player, scenes.ZOO))] },
          { text: "No", steps: [playerSays("No.")] },
        ])];
      });
    }
    if (value === STAGE.PHRASE) return play(event, "finding-the-outpost-after-obtaining-the-phrase");
    if (value === STAGE.SHEEP_TASK) {
      return script(event, [ // t1966-1977
        playerSays("They want me to investigate Fred the Farmer."),
        npcSays("As a penguin?"),
        playerSays("No, as a human."),
        npcSays("So, you'll be a human, pretending to be a penguin, pretending to be a human."),
        playerSays("Curiouser and curiouser."),
      ]);
    }
    if (value === STAGE.FRED) {
      return script(event, [ // t2223-2231
        playerSays("I talked to Fred the Farmer. I tried to warn him about the penguins, but he wouldn't believe me!"),
        npcSays("Now you know how it feels to be told you're crazy. Go tell the penguins about him."),
      ]);
    }
    if (value === STAGE.OUTPOST_KNOWN) {
      // t2424-2476: the Wiki's stray end before the boat removed, the menu as live asks it.
      return play(event, "finding-the-outpost-after-finding-the-outpost-s-location", (steps) => mapSteps(steps, (step) => {
        if (step.type === "choice") return [icebergPrompt(event, "Are you ready to go to the iceberg?", (who) => state.setKgp(who, 1))];
        return undefined;
      }));
    }
    return notNow(event); // ours: Larry has left the farm
  }

  function tuxedoTime(event) {
    const { player } = event;
    const value = stage(player);
    if (scenes.inScene(player)) return true;
    if (suit.inSuit(player)) return growBack(event), true;
    if (value < STAGE.ZOO_TEST) return notNow(event), true;
    if (larryPlace(event) === "zoo" && (value === STAGE.ZOO_TEST || value === STAGE.ZOO_GREETED) && !state.suitTold(player)) {
      return zooStory(event), true;
    }
    return penguinTime(event), true;
  }

  function travel(event) {
    const { player } = event;
    const value = stage(player);
    const place = larryPlace(event);
    if (value === STAGE.NOT_STARTED) {
      if (place === "rellekka") play(event, "standard-dialogue-at-rellekka-boat-before-cold-war-right-click-travel-option-or-interacting-with-the-boat", null, LARRY_PAGE);
      return true;
    }
    if (suit.inSuit(player)) return script(event, [playerSays("I need to get out of this suit first.")]), true;
    if (place === "iceberg") return scenes.sail(player, false), true; // t301-314
    if (place === "rellekka") return scenes.sail(player, true), true;
    return false;
  }

  // ------------------------------------------------------------------------------------------------- penguins

  /** A greeting (zoo, sheep, guard): the opening, then the emote tab; its branches as the moves come. */
  const GREETINGS = {
    zoo: { variant: "testing-the-suit-at-the-zoo-entering-the-cage-as-a-penguin", action: "gf-bpU", fail: "iWM-mB", first: "UiL_cZ", second: "kVRwUH", success: "zRlJMG", npc: NPC.ZOO_PENGUIN },
    sheep: { variant: "finding-the-outpost-greeting-the-sheep", action: "aLnwgb", fail: "wUChoz", first: "EXCxjt", second: "AqgE_s", success: "zFthiI", npc: NPC.SHEEP },
    kgp: { variant: "entering-the-outpost-in-front-of-the-entrance", action: "yhoAH1", fail: "A3AsaQ", first: "SJBE02", second: "ocmiwc", success: "yOzRyk", npc: NPC.KGP_AGENT },
  };
  const GREETING_STAGES = {
    zoo: [STAGE.ZOO_TEST, STAGE.ZOO_GREETED],
    sheep: [STAGE.ZOO_REPORT, STAGE.SHEEP_GREETED],
    kgp: [STAGE.OUTPOST_KNOWN, STAGE.ID_NEEDED],
  };

  function greet(event, kind, lineSelect) {
    const { player } = event;
    const info = GREETINGS[kind];
    const intro = heardIntro[kind].has(player);
    play(event, info.variant, (steps) => {
      let lead = upTo(steps, info.action).slice(0, -1);
      // A second try: the zoo opens at "I better try and get this greeting right." (t1262), the others at the tab.
      if (intro) lead = kind === "zoo" ? lead.slice(-1) : [];
      return [...lead, run(() => {
        heardIntro[kind].add(player);
        listen(event, kind, lineSelect);
      }), END];
    }, PAGE, info.npc);
  }

  function listen(event, kind, success) {
    const { player } = event;
    const info = GREETINGS[kind];
    const branchOf = (id) => (steps) => branch(steps, id);
    suit.beginGreeting(player, {
      onRight: (progress) => play(event, info.variant, branchOf(progress === 1 ? info.first : info.second), PAGE, info.npc),
      onWrong: () => play(event, info.variant, (steps) => (branch(steps, info.fail) ?? []).filter((step) => step?.type !== "message"), PAGE, info.npc),
      onDone: () => {
        const [fromStage, toStage] = GREETING_STAGES[kind];
        state.advance(player, fromStage, toStage);
        play(event, info.variant, (steps) => success(branch(steps, info.success) ?? []), PAGE, info.npc);
      },
    });
  }

  const human = (event) => play(event, "extras-attempting-to-speak-to-sheep-as-a-human");

  /**
   * The zoo penguin's option for another report while the player carries none (rsprox.com 07d147fd384b410589451d29498965ee
   * t1151; t2129-2133, in the bank there). The answer to one lost for good is ours, worded as
   * in RuneScape's version of the quest: no recording has it.
   */
  function lostReport(player) {
    const value = stage(player);
    if (value < STAGE.ZOO_REPORT || value >= STAGE.DEBRIEFED || has(player, ITEM.REPORT_ZOO)) return [];
    const text = "I lost your mission report. Can I have another?";
    return [{ text, steps: [{ ...playerSays(text), expression: HEAD.SAD }, ...(owns(player, ITEM.REPORT_ZOO)
      ? [{ ...say("Penguin", "You have the report in your bank. How did you get a bank account comrade?"), expression: HEAD.QUIZZICAL }]
      : [say("Penguin", "Do not be so careless again, comrade. What if our reports fell into the wrong hands?"),
        run(() => { if (!has(player, ITEM.REPORT_ZOO)) give(player, ITEM.REPORT_ZOO); })])] }];
  }

  function talkZooPenguin(event) {
    const { player } = event;
    if (npcIdOf(event) !== NPC.ZOO_PENGUIN) return false;
    if (!suit.transformed(player)) return human(event), true;
    const value = stage(player);
    if (value === STAGE.ZOO_TEST || value === STAGE.ZOO_GREETED) {
      const news = (steps) => mapSteps(steps, (step) => {
        if (step.id === "QokytE") return [run(() => {
          if (!has(player, ITEM.REPORT_ZOO)) give(player, ITEM.REPORT_ZOO);
          if (questComplete(player, "between_a_rock")) state.addFlight(player, 1);
          if (questComplete(player, "enlightened_journey")) state.addFlight(player, 2);
          state.advance(player, STAGE.ZOO_GREETED, STAGE.ZOO_REPORT);
        })];
        return undefined;
      });
      if (value === STAGE.ZOO_TEST) greet(event, "zoo", news);
      // Greeted, but broken off before the report: again from "Welcome comrade." (ours).
      else play(event, GREETINGS.zoo.variant, (steps) => news(branch(steps, GREETINGS.zoo.success) ?? []));
      return true;
    }
    const lost = lostReport(player);
    const comrade = say("Penguin", "Yes, comrade?");
    if (value < STAGE.SHEEP_GREETED) {
      // t1325-1347.
      play(event, "finding-the-outpost-asking-the-zoo-penguin-the-phrase", (steps) => {
        const outpost = steps[0].options.find((option) => option.text === "Where is the outpost?");
        return [comrade, menu(null, [
          ...lost,
          { text: "Why do I need to go to Lumbridge?", steps: [
            playerSays("Why do I need to go to Lumbridge?"),
            say("Penguin", "You need check in with the operatives in Lumbridge before you head to the outpost. They might have some news for you to take as well."),
          ] },
          { ...outpost, steps: [playerSays("Where is the outpost?"), ...outpost.steps] },
        ])];
      });
      return true;
    }
    if (value === STAGE.SHEEP_GREETED) {
      // t1749-1795: the phrase.
      state.setPhraseAsked(player, true);
      play(event, "finding-the-outpost-asking-the-zoo-penguin-the-phrase", (steps) => [comrade, ...withOptions(lost, mapSteps(steps, (step) => {
        if (step.text === "Is it Rumpelstiltskin?") return undefined;
        if (step.player === "That was very careless of you, comrade. But it is your problem, not mine.") return [say("Penguin", step.player)];
        if (step.id === "1aFyOj") {
          return [{ ...step, steps: [...step.steps, run(() => state.advance(player, STAGE.SHEEP_GREETED, STAGE.PHRASE)), END] }];
        }
        if (step.id === "nLiz6A") return [run(() => {
          take(player, ITEM.RAW_COD);
          state.advance(player, STAGE.SHEEP_GREETED, STAGE.PHRASE);
        })];
        if (step.type === "choice") {
          return [{ ...step, options: step.options.map((option) => (option.text === "Is it Rumpelstiltskin?"
            ? { ...option, steps: [playerSays("Is it Rumpelstiltskin?"), ...option.steps] }
            : option.text === "Where is the outpost?" ? { ...option, steps: [playerSays("Where is the outpost?"), ...option.steps] } : option)) }];
        }
        return undefined;
      }))]);
      return true;
    }
    const never = playerSays("Never mind.");
    script(event, [comrade, lost.length ? menu(null, [...lost, { text: "Never mind.", steps: [never] }]) : never]); // t1797
    return true;
  }

  /** Outpost penguins (831) in the base, t2756-2909. */
  function talkBasePenguin(event) {
    const location = at(event);
    if (location.getY() < 10000) return false;
    const before = stage(event.player) < STAGE.PHYSICAL;
    const pairs = before ? [
      ["What's through those doors at the end of the hall?", "Sorry, no time. Remember comrade, strength through unity!"],
      ["Hi, could you...", "Don't lose sight of our goal, comrade. Through fight and flight we shall conquer!"],
    ] : [
      ["What's going on here?", "This is just the entrance hall, nothing is going on. All the research goes on deeper in the 'berg."],
      ["I know this great joke. So a penguin walks into a bar...", "What bar? We have a bar? I need a drink!"],
      ["I need to get through those doors at the end of the hall.", "Good luck with that. Only time I saw those guards leave was to try and arrest those bards."],
    ];
    const [line, reply] = pairs[Math.floor(Math.random() * pairs.length)];
    script(event, [playerSays(line), say("Penguin", reply)]);
    return true;
  }

  function talkPenguin(event) {
    const id = npcIdOf(event);
    if (id === NPC.ZOO_PENGUIN) return talkZooPenguin(event);
    return talkBasePenguin(event);
  }

  // ------------------------------------------------------------------------------------------------- Lumbridge

  function inSheepField(location) {
    return location.getX() >= 3175 && location.getX() <= 3215 && location.getY() >= 3250 && location.getY() <= 3290;
  }

  function talkSheep(event) {
    const { player } = event;
    if (npcIdOf(event) !== NPC.SHEEP || !inSheepField(at(event))) return false;
    const value = stage(player);
    // Before Cold War the Thing is Sheep Shearer's sheep (its own page).
    if (value < STAGE.ZOO_REPORT) return false;
    if (!suit.transformed(player)) return human(event), true;
    if (value === STAGE.ZOO_REPORT) return greet(event, "sheep", (steps) => steps), true;
    if (value === STAGE.SHEEP_GREETED) return play(event, "finding-the-outpost-greeting-the-sheep", (steps) => branch(steps, "zFthiI")), true;
    if (value === STAGE.PHRASE) {
      // t1904-1923: the stage before the sheep's last line.
      play(event, "finding-the-outpost-returning-to-the-sheep-with-the-phrase", (steps) => mapSteps(steps, (step) => {
        if (textOf(step).startsWith("No, no, we'll tell you")) return [run(() => state.advance(player, STAGE.PHRASE, STAGE.SHEEP_TASK)), step];
        return undefined;
      }));
      return true;
    }
    if (value === STAGE.SHEEP_TASK) return script(event, [say("Sheep", "No, no, we'll tell you. You just deal with the Farmer.")]), true; // ours
    if (value === STAGE.FRED) {
      // t2282-2310: the answer is what Larry hears (peng_farmer), the outpost before "The password is cabbage."
      play(event, "finding-the-outpost-reporting-back-to-the-sheep", (steps) => mapSteps(steps, (step) => {
        if (step.type === "choice") {
          return [{ ...step, options: step.options.map((option) => ({ ...option,
            steps: [run(() => state.setFarmer(player, option.text.includes("enemy") ? 2 : 1)), ...option.steps] })) }];
        }
        if (step.id === "xyEjEU") return [run(() => { if (!has(player, ITEM.REPORT_LUMBRIDGE)) give(player, ITEM.REPORT_LUMBRIDGE); })];
        if (textOf(step).startsWith("The password is cabbage")) return [run(() => state.advance(player, STAGE.FRED, STAGE.OUTPOST_KNOWN)), step];
        return undefined;
      }));
      return true;
    }
    // t2314-2374: another copy of the report.
    const lost = !owns(player, ITEM.REPORT_LUMBRIDGE) && value < STAGE.DEBRIEFED;
    script(event, [
      say("Sheep", "You again?"),
      playerSays("I lost your mission report. Could I have another copy?"),
      lost ? say("Sheep", "You klutz! Don't lose it this time.") : say("Sheep", "You still have the original one. Go away."),
      ...(lost ? [run(() => give(player, ITEM.REPORT_LUMBRIDGE))] : []),
    ]);
    return true;
  }

  function talkFred(event) {
    const { player } = event;
    if (stage(player) !== STAGE.SHEEP_TASK) return false;
    // t2025-2073: either answer, then the stage.
    play(event, "finding-the-outpost-speaking-with-fred", (steps) => mapSteps(steps, (step) => {
      if (step.type !== "choice" || step.options?.[0]?.text !== "Bully Fred") return undefined;
      return [{ ...step, options: step.options.map((option) => ({ ...option,
        steps: [...option.steps, run(() => state.advance(player, STAGE.SHEEP_TASK, STAGE.FRED))] })) }];
    }));
    return true;
  }

  // ------------------------------------------------------------------------------------------------- the outpost

  function talkEntranceGuard(event) {
    const { player } = event;
    const value = stage(player);
    if (!suit.transformed(player)) return scenes.breach(player), true;
    if (value >= STAGE.ENTRY) return script(event, [playerSays("I don't need to speak to him.")]), true; // t2703
    if (value < STAGE.ID_NEEDED) {
      greet(event, "kgp", (steps) => steps);
      return true;
    }
    // t2680-2701: the ID, and the stage after the last line.
    play(event, "entering-the-outpost-obtaining-entry-permission", (steps) => [...steps, run(() => {
      if (has(player, ITEM.KGP_ID)) state.advance(player, STAGE.ID, STAGE.ENTRY);
    })], PAGE, NPC.KGP_AGENT);
    return true;
  }

  function talkNoodle(event) {
    const { player } = event;
    const value = stage(player);
    if (!suit.transformed(player)) return human(event), true;
    if (value < STAGE.ID_NEEDED) return script(event, [say("Noodle", "The feds are everywhere!")], NPC.NOODLE), true; // t2564
    if (value === STAGE.ID_NEEDED) {
      play(event, "entering-the-outpost-obtaining-an-id-from-the-black-market",
        (steps) => [...steps, run(() => state.advance(player, STAGE.ID_NEEDED, STAGE.NOODLE))], PAGE, NPC.NOODLE);
      return true;
    }
    if (value === STAGE.NOODLE) {
      // t2667-2677: the Wiki's missing line is the capture's.
      play(event, "entering-the-outpost-trading-noodle", (steps) => mapSteps(steps, (step) => {
        if (step.type === "unavailable") return [say("Noodle", "Oi, cheers. 'Ers 'ur stuff, now git outta 'ere.")];
        if (step.id === "s3yToC") return [run(() => { take(player, ITEM.SWAMP_TAR); take(player, ITEM.FEATHER, 5); })];
        if (step.id === "60XoJz") return [run(() => {
          if (!has(player, ITEM.KGP_ID)) give(player, ITEM.KGP_ID);
          if (!has(player, ITEM.REPORT_FAKE)) give(player, ITEM.REPORT_FAKE);
          state.advance(player, STAGE.NOODLE, STAGE.ID);
        })];
        return undefined;
      }), PAGE, NPC.NOODLE);
      return true;
    }
    play(event, "entering-the-outpost-trading-noodle-retrieving-lost-items", (steps) => mapSteps(steps, (step) => {
      if (step.id === "Wz1t4b") return [run(() => { if (!owns(player, ITEM.KGP_ID)) give(player, ITEM.KGP_ID); })];
      if (step.id === "PxWEzj") return [run(() => { if (!owns(player, ITEM.REPORT_FAKE) && value < STAGE.DEBRIEFED) give(player, ITEM.REPORT_FAKE); })];
      return undefined;
    }), PAGE, NPC.NOODLE);
    return true;
  }

  const REPORTS = () => [ITEM.REPORT_ZOO, ITEM.REPORT_LUMBRIDGE, ITEM.REPORT_FAKE];

  function talkBaseGuard(event) {
    const { player } = event;
    const value = stage(player);
    const location = at(event);
    if (location.getY() < 10000) return talkEntranceGuard(event);
    if (npcIdOf(event) === NPC.KGP_BOOTH || location.getY() >= 10400) {
      // t2915: the booth guard; the Wiki's door talk once the war room is the goal.
      if (value >= STAGE.ARMY_REPORTED) return play(event, "searching-for-the-secret-room-talking-to-the-agent-near-the-large-door", null, PAGE, NPC.KGP_AGENT), true;
      script(event, [
        playerSays("So what's your job?"),
        say("KGP Agent", "What do you think, feather-brains? I am the guard for this door. I also arrest those bards, occasionally. They are a public nuisance."),
      ], NPC.KGP_AGENT);
      return true;
    }
    if (value === STAGE.ENTRY || value === STAGE.DEBRIEFED) {
      // t2820-2864. Broken off with the reports handed in: again from "Hmm, these reports are" (ours).
      const left = (steps) => (value === STAGE.ENTRY ? steps : steps.slice(steps.findIndex((step) => step?.id === "HeyQcq") + 1));
      play(event, "inside-the-outpost-debriefing", (steps) => mapSteps(left(steps), (step) => {
        if (textOf(step).startsWith("Peach? But")) return [say("KGP Agent", "Peach?")];
        if (step.id === "HeyQcq") {
          // rsprox.com 07d147fd384b410589451d29498965ee t1846.
          if (!has(player, ITEM.REPORT_ZOO)) return [{ ...say("KGP Agent", "You do not have the Zoo mission report."), expression: HEAD.SAD }, END];
          if (!REPORTS().every((id) => has(player, id))) return [playerSays("Uh, I seem to have misplaced them."), END]; // ours
          return [run(() => {
            for (const id of REPORTS()) take(player, id);
            state.advance(player, STAGE.ENTRY, STAGE.DEBRIEFED);
          })];
        }
        return undefined;
      }).concat([run(() => state.advance(player, STAGE.DEBRIEFED, STAGE.PHYSICAL))]), PAGE, NPC.KGP_AGENT);
      return true;
    }
    if (value >= STAGE.PHYSICAL) {
      script(event, [say("KGP Agent", "You're all done here. Just go complete the Agility course and you'll be free to roam around.")], NPC.KGP_AGENT);
      return true;
    }
    return false;
  }

  function talkKgp(event) {
    const id = npcIdOf(event);
    if (id === NPC.KGP_ENTRANCE) return talkEntranceGuard(event);
    return talkBaseGuard(event);
  }

  /** Ping and Pong speak with whichever was clicked (t3653: Ping says the Wiki's Pong lines). */
  function asClicked(event, steps) {
    const name = npcIdOf(event) === NPC.PING ? "Ping" : "Pong";
    return mapSteps(steps, (step) => (step.type === "line" && (step.speaker === "Ping" || step.speaker === "Pong")
      ? [{ ...step, speaker: name, speaker_ids: [npcIdOf(event)] }] : undefined));
  }

  function talkBards(event) {
    const { player } = event;
    const value = stage(player);
    if (value < STAGE.ARMY_REPORTED) return script(event, [playerSays("They're too busy to talk.")]), true; // t2798
    if (value === STAGE.ARMY_REPORTED) {
      play(event, "searching-for-the-secret-room-asking-penguins-in-a-room-nearby-about-the-door", (steps) => [...asClicked(event, steps), run(() => {
        state.advance(player, STAGE.ARMY_REPORTED, STAGE.BARDS);
        state.setPongChat(player, true);
      })]);
      return true;
    }
    const replay = value >= STAGE.BARDS_PLAYED;
    play(event, "searching-for-the-secret-room-asking-penguins-in-a-room-nearby-about-the-door-the-iceberg-s-history-song", (steps) => {
      const menuStep = asClicked(event, steps.slice(0, 1)).concat(steps.slice(1));
      return mapSteps(menuStep, (step) => {
        if (step.type !== "choice") return undefined;
        return [{ ...step, options: step.options.map((option) => (option.text === "Yes." ? { ...option, steps: song(event, option.steps, replay) } : asOption(event, option))) }];
      });
    });
    return true;
  }
  const asOption = (event, option) => ({ ...option, steps: asClicked(event, option.steps) });

  /** "Yes." (t3837-3915): the checks, the instruments, the scene. */
  function song(event, body, replay) {
    const { player } = event;
    const start = body.findIndex((step) => step?.id === "csSSzj");
    const checks = asClicked(event, body.slice(0, start + 3)).map((step) => (step?.id === "csSSzj" ? { ...step, steps: [...step.steps, END] } : step));
    const rest = body.slice(start + 3);
    const goodJob = asClicked(event, rest.slice(0, 1));
    const tail = mapSteps(rest.slice(1), (step) => {
      if (replay && step.type === "action") return [];
      if (step.id === "sPTOfL") return [run(() => {
        take(player, ITEM.COWBELLS);
        take(player, ITEM.BONGOS);
        state.advance(player, STAGE.BARDS, STAGE.BARDS_PLAYED);
      })];
      if (step.id === "t8caXS") return [wait((resume) => scenes.startBards(player, resume, () => state.guardGone(player)))];
      if (step.id === "0lWcKb") return [run(() => scenes.bardsPlay(player))];
      if (step.id === "3d9zoD") return [wait((resume) => scenes.bardsGuard(player, resume))];
      if (step.type === "line" && step.speaker === "KGP Agent") return [];
      if (step.id === "5tHMGv") return [];
      if (step.id === "imIvkM") return [wait((resume) => scenes.endBards(player, resume))];
      if (textOf(step).startsWith("And a 1 and a 2")) return [run(() => scenes.bardsReady(player)), step];
      return undefined;
    });
    if (replay) return [body[0], ...tail];
    return [...checks, ...goodJob, ...tail];
  }

  function talkInstructor(event) {
    const { player } = event;
    const value = stage(player);
    if (value >= STAGE.COMPLETE) return play(event, "after-cold-war", null, "Agility Instructor"), true;
    if (value < STAGE.PHYSICAL) return false;
    if (value === STAGE.PHYSICAL && hooks.courseState(player) !== 3) {
      script(event, [say("Agility Instructor", "Get going, soldier! The course won't run itself.")], NPC.AGILITY_INSTRUCTOR); // ours
      return true;
    }
    // t3471-3478.
    play(event, "inside-the-outpost-finishing-the-agility-course",
      (steps) => [...steps, run(() => state.advance(player, STAGE.PHYSICAL, STAGE.COURSE_DONE))]);
    return true;
  }

  function talkCommander(event) {
    if (stage(event.player) < STAGE.PHYSICAL) return false;
    play(event, "inside-the-outpost-finishing-the-agility-course-speaking-with-the-army-commander-outside-the-course");
    return true;
  }

  function talkCow(event) {
    const { player } = event;
    if (npcIdOf(event) !== NPC.ZANARIS_COW) return false;
    const value = stage(player);
    if (value < STAGE.BARDS || value >= STAGE.BARDS_PLAYED || has(player, ITEM.COWBELLS)) return false;
    play(event, "extras-stealing-a-cowbell-from-a-dairy-cow-in-zanaris", (steps) => [
      ...steps.filter((step) => step?.type !== "end" && step?.id !== "W_ULie"),
      run(() => {
        give(player, ITEM.COWBELLS);
        player.sendMessage("You take the cow's bell");
      }),
    ]);
    return true;
  }

  /** The suit taken, worn and carried. */
  function confiscate(player) {
    suit.takeOff(player, "silent");
    for (const id of [ITEM.SUIT, ITEM.SUIT_WOUND]) {
      const amount = player.getInventory().getAmount(id);
      if (amount > 0) take(player, id, amount);
    }
  }

  /** In the Icelords' pen (t3479), also by a logout or a crash during the scene, which comes back there. */
  function penned(player) {
    if (stage(player) !== STAGE.BARDS_PLAYED) return;
    confiscate(player);
    player.setAttribute(ATTRIBUTE.ICELORD_KILLS, 0);
    state.advance(player, STAGE.BARDS_PLAYED, STAGE.CAUGHT);
  }

  /** A crash inside Pax's scene: the scene's exit, where QuestScenes recovers the player, at the stage before it. */
  function loggedIn(player) {
    if (scenes.inPen(player)) penned(player);
  }

  /** Pescaling Pax (t3450-3479). */
  function caught(player) {
    player.sendMessage("You are caught.");
    scenes.startCaught(player, () => {
      startTranscript(api, player, NPC.PAX_CUTSCENE, PAGE, "searching-for-the-secret-room-entering-the-secret-room", (steps) => mapSteps(steps, (step) => {
        if (step.id === "ValkHC") return [];
        if (step.id === "8BUDMn") return [run(() => suit.takeOff(player, "silent"))];
        if (step.id === "1Swytg") return [run(() => confiscate(player))];
        if (step.id === "ZjM_S1") return [];
        if (step.id === "rTDnPW") return [wait((resume) => scenes.endCaught(player, resume))];
        return undefined;
      }));
    }, () => penned(player));
  }

  // ------------------------------------------------------------------------------------------------- hooks

  function handleAction(event) {
    if (event.step?.id !== RUN_ID) return;
    event.handled = true;
    if (typeof event.step.run === "function") event.step.run(event.player);
    else if (typeof event.step.trip === "function") {
      if (talkMaySetOff(event)) event.step.trip(event.player);
    }
    else if (typeof event.step.wait === "function") event.wait = event.step.wait;
  }

  /** The Wiki's conditions the plays above leave in. */
  function answerCondition(event) {
    const { player, stepId } = event;
    switch (stepId) {
      case "ckTrSI": {
        const skills = player.getSkillManager();
        return !(skills.getMaxLevel(Skill.HUNTER) >= 10 && skills.getMaxLevel(Skill.AGILITY) >= 30
          && skills.getMaxLevel(Skill.CRAFTING) >= 30 && skills.getMaxLevel(Skill.CONSTRUCTION) >= 34
          && skills.getMaxLevel(Skill.THIEVING) >= 15);
      }
      case "75_MO0": return !suit.hasSuit(player);
      case "jeoYJO": return has(player, ITEM.BOOK);
      case "-AeTOp": case "h9KcXB": return questComplete(player, "between_a_rock");
      case "zi6PiL": case "8PxEDS": return questComplete(player, "enlightened_journey");
      case "1aFyOj": {
        const ring = player.getEquipment().getItems()[Equipment.RING_SLOT]?.getId?.();
        return ring === ITEM.RING_OF_CHAROS || ring === ITEM.RING_OF_CHAROS_A;
      }
      case "MO9fws": return has(player, ITEM.RAW_COD);
      case "ylnoAH": return state.farmer(player) === 2;
      case "0rzTQg": return state.farmer(player) === 1;
      case "V7Cvsk": return !has(player, ITEM.KGP_ID);
      case "PudkDR": return player.getAppearance?.()?.isMale?.() !== false;
      case "5z-QWh": return player.getAppearance?.()?.isMale?.() === false;
      case "uxzR9J": return !has(player, ITEM.SWAMP_TAR) && !has(player, ITEM.FEATHER, 5);
      case "auvLmd": return has(player, ITEM.SWAMP_TAR) && !has(player, ITEM.FEATHER, 5);
      case "FXHaid": return !has(player, ITEM.SWAMP_TAR) && has(player, ITEM.FEATHER, 5);
      case "jdpWO4": return has(player, ITEM.KGP_ID);
      case "7YurS-": return has(player, ITEM.REPORT_FAKE) || stage(player) >= STAGE.DEBRIEFED;
      case "csSSzj": return !has(player, ITEM.COWBELLS) && !has(player, ITEM.BONGOS);
      case "Y-u_aN": return has(player, ITEM.COWBELLS) && !has(player, ITEM.BONGOS);
      case "SvxKW_": return !has(player, ITEM.COWBELLS) && has(player, ITEM.BONGOS);
      case "B-J5lc": case "0BlU-b":
      case "iWM-mB": case "UiL_cZ": case "ghtZ3I": case "kVRwUH": case "hyttwc": case "zRlJMG":
      case "wUChoz": case "EXCxjt": case "onaD4-": case "AqgE_s": case "QDQ2lw": case "zFthiI":
      case "A3AsaQ": case "SJBE02": case "aZzyQz": case "ocmiwc": case "CMMy1v": case "yOzRyk":
        return false;
      default: return null;
    }
  }

  const hooks = { courseState: () => 0 };

  return {
    RUN_ID, talkLarry, tuxedoTime, travel, talkPenguin, talkSheep, talkFred, talkKgp, talkNoodle, talkBards,
    talkInstructor, talkCommander, talkCow, observeFromHide, caught, loggedIn, handleAction, answerCondition, script, play, hooks,
    _test: { upTo, branch, from, mapSteps },
  };
};
