/**
 * Rag and Bone Man I and II: the Odd Old Man's and Fortunato's conversations. The words, menus and chat animations are
 * the two rev 243 recordings' (docs/quests/rag-and-bone-man-i); the November 2026 update rewrote nearly all of them and
 * the Wiki's transcripts (npc-dialogues.json) are still the old ones. They are played by the shared transcript runner.
 * What a conversation does happens where live does it:
 *
 * - Quest I starts on Yes. (I t314), is briefed as "Bye!" shows (t329) and ends as "...Many thanks for your help!" is
 *   continued (t1451). Closing its scroll goes straight on to his offer of quest II (t1455).
 * - Quest II starts on Yes. only, as the sack's mumble is continued (II t349), and ends after "...Enjoy!" (t5697).
 * - Bones are handed in by talking or by using a polished one on him, which skips to the item box (II t5392): the first
 *   two by slot, or the one. He then says whether more, one or none are left.
 * - After quest II he replaces a lost helm or bonesack and shows the menu again (II t5730-t5767).
 *
 * - Below 40 Slayer or 20 Defence (Wiki) a box warns before quest II's question (rsprox 243/923124 t1630, 243/970714
 *   t1794, at 15 and 23 Slayer); it doesn't stop the start.
 *
 * Ours, where neither recording went:
 * - A quest I start left before "Bye!", or saved before varp 714 = 2 was sent, moves to 2 on the next talk.
 * - "Could you remind me how to polish bones?" is answered with the recorded words he uses for unpolished bones.
 * - Quest I's partial hand-in uses quest II's recorded lines, and its hints leave out bones already in (the Wiki's
 *   transcript lists only what is owed).
 * - "[man/woman]" is the Wiki's; the recorded player was a man.
 * - Rag and Bone Man III isn't implemented, so everyone gets the recorded refusal of a player without its requirements.
 * - Fortunato before quest I and after it keeps the Wiki's transcript.
 * - A talk ends for a player taken out of it or with a window opened over it, and quest II's offer after the scroll then doesn't come (Hold.RagAndBoneMan).
 */
const { ATTRIBUTE, VARBIT } = require("./Common.RagAndBoneMan");
const { PAGE, finish, goesOn, serialOf, start, startPage, stillHere } = require("./Hold.RagAndBoneMan");

const SACK_HEAD = 1266; // talking_sack
const WINE_SHOP = 1383; // shops.json "Wine Shop."
const FORTUNATO_PAGE = "Fortunato";
/** Stalls.Thieving's recent thefts: his answer to a wine thief is that plugin's, which comes after this one. */
const THEFTS = "thieving:stall-thefts";
const START_SECOND = "Start the Rag and Bone Man II quest?";
const SKILL_WARNING = "Before starting this quest, be aware that one or more of your skill levels are lower than what is required to fully complete it.";
const POLISH = "ust grab a pot, add some vinegar, stick the bones in, then boil them on a fire or range. I get my vinegar from a Wine Merchant in Draynor called Fortunato.";

/** His hints in the order he gives them (I t353-t357), by the list's names. */
const HINTS = [
  ["Goblin", "I hear there are plenty of goblins around Lumbridge if that helps at all."],
  ["Bear", "Apparently some bears can be found south east of Varrock, or over by the Legends' Guild."],
  ["Big Frog", "Lumbridge Swamp should have some big frogs."],
  ["Ram", "You should be able to find a ram wherever you can find sheep. I'm sure a farm somewhere will have some."],
  ["Unicorn", "For unicorns, I'm sure I remember seeing one south east of Varrock before."],
  ["Monkey", "Monkeys like to live in jungles. There should be plenty of them on Karamja."],
  ["Giant Rat", "Giant rats seem to like sewers. I'm sure the Varrock Sewers will have plenty."],
  ["Giant Bat", "Giant bats aren't too common, but apparently some can be found south of Seers' Village."],
];

// Steps for the transcript runner. `after` runs as the line is continued, `run` in its place; `run` may return steps.
const man = (text, expression, after) => ({ type: "line", speaker: "Odd Old Man", text, expression, after });
/** The sack has no face to move: every line of its own is sent with head animation -1 (2b821256 t435-t536, ffc01236 t5465). */
const sack = (text = "Mumblemumble.", after = undefined) => ({ type: "line", speaker: "Sack", text, expression: -1, after });
const fortunato = (text, expression, after) => ({ type: "line", speaker: "Fortunato", text, expression, after });
const me = (text, expression = 588) => ({ player: text, expression });
const menu = (options, prompt = "Select an option") => ({ type: "choice", prompt, options });
const option = (text, ...steps) => ({ text, steps });
/** Fortunato's shop, which ends the talk. */
const OPEN_SHOP = { type: "action", text: "", opensShop: true };
/** Marks the steps this quest made: other quests put steps with a `run` of their own in the same dialogue events. */
const OWN_STEP = "ragandboneman";
const run = (action) => ({ type: "action", text: "", run: action, owner: OWN_STEP });
const box = (text, ...items) => ({ type: "message", text, box: items.length ? { items } : { statement: true } });

function createTalk(api, common) {
  const { CountdownTask, ItemIdentifiers, NpcIdentifiers, ShopManager, Skill, TaskManager } = api.core;
  const { questStartMessage } = require("../QuestRuntime");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const { first, second, flag, setFlag } = common;
  const ODD_OLD_MAN = NpcIdentifiers.ODD_OLD_MAN_2; // 16895, the named form of the spawned multinpc 1259
  const ODD_OLD_MEN = new Set([NpcIdentifiers.ODD_OLD_MAN, ODD_OLD_MAN]);
  const HELM = ItemIdentifiers.RAM_SKULL_HELM;
  const BONESACK = ItemIdentifiers.BONESACK;
  /**
   * Players who just finished quest I by handing in the last bone, with their teleports so far: closing the scroll goes on
   * to quest II, unless something has moved them since or a window is open.
   */
  const offering = new WeakMap();

  function play(player, npc, npcId, steps) {
    start(api, { player, npc, npcId }, steps);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Quest I
  // ---------------------------------------------------------------------------

  const SORTING = "Sorting, yes, sorting these bones out ready for the museum. While I do that, could you bring me the ones I'm missing?";

  function startFirst(player) {
    if (first.stage(player) !== 0) return;
    // A reset by the test commands leaves the old progress behind.
    player.setAttribute(first.attribute, 0);
    player.setAttribute(ATTRIBUTE.BRIEFED, 0);
    first.quest.setStage(player, 1);
    player.sendMessage(questStartMessage(player, first.quest.name));
  }

  function briefed(player) {
    if (flag(player, ATTRIBUTE.BRIEFED)) return;
    setFlag(player, ATTRIBUTE.BRIEFED);
    common.sendStageI(player);
  }

  const HELP = [
    man("Er...", 592), sack(),
    man("Yes, there is something you could do for me. I'm going to be busy... er...", 568), sack("Mumble."), man(SORTING, 556),
    menu([
      option("Yes.",
        run(startFirst),
        me("Yes. I'll give you a hand."), man("You will? Excellent!", 567), sack("Snicker."),
        me("Where do you need me to dig?", 554), man("Dig?", 554), sack(),
        man("Oh, you must have got the wrong end of the stick. I'm not actually collecting bones from ancient creatures... I'm using fresher bones... to replace the ones that got damaged.", 591),
        me("Damaged? What do you mean?", 575), man("Er...", 592), sack("Mumblemumblemumble. Mumblemumble."), me("...", 13953),
        sack("Mumblemumble. Mumblemumblemumble. Mumble."),
        man("I see I haven't been clear. My aim is to recreate the skeletons of ancient creatures using fresh bones from the creatures you'll find out in the world today.", 590),
        man("I did have all the bones I needed, but I'm now missing some due to them getting damaged. I need you to replace them for me. Does that clear things up?", 590),
        me("Well, it makes some sense I suppose...", 575),
        man("Great! I'll need bones from a goblin, a bear, a big frog, a ram, a unicorn, a monkey, a giant rat and a giant bat. If you can get me them, I can then get on with the... displays.", 570),
        me("So you just want me to bring you these bones and that will be that?", 555),
        man("Oh, no. You'll want them nice and sparkling white first. Grab a pot, add some vinegar, stick the bones in, then boil them on a fire or range. I get my vinegar from a Wine Merchant in Draynor called Fortunato.", 591),
        me("Fair enough. In that case, I'll be back later."),
        run(briefed),
        man("Bye!", 588)),
      option("No.",
        me("No."),
        man("Oh... I see. Well, never mind me young man, I'll just stagger over here under my massive burden, and continue my thankless task... unaided and alone...", 612),
        me("Wow, trying to guilt trip much?", 575)),
    ], "Start the Rag and Bone Man I quest?"),
  ];

  const LUCK = option("Well, good luck with that.",
    me("Well, good luck with that!", 567),
    man("Thanks, stranger! What a polite young [man/woman] you are... Anyway, back to work!", 568));
  const OFFER_HELP = option("Anything I can do to help?",
    run((player) => setFlag(player, ATTRIBUTE.SPOKEN, VARBIT.SPOKEN)), me("Anything I can do to help?", 554), ...HELP);
  const MUMBLING = option("Where is that mumbling coming from?",
    me("Where is that mumbling coming from?", 554), man("Er...", 592), sack(),
    man("Mumbling? I don't know what you mean. Now, I have enough problems of my own without dealing with a delusional adventurer.", 556),
    menu([OFFER_HELP, LUCK]));

  function beforeFirst(player) {
    const spoken = flag(player, ATTRIBUTE.SPOKEN);
    const leave = option("No. I'm good.", me("No. I'm good."));
    if (spoken) {
      return [
        man("Oh, hello again. Can I help you with something?", 554),
        menu([option("Do you still need some help with those bones?", me("Do you still need some help with those bones?", 567), ...HELP), leave]),
      ];
    }
    return [
      man("Oh, hello there. Can I help you with something?", 554),
      menu([option("Who are you, and what are all these bones doing here?",
        me("Who are you, and what are all these bones doing here?", 554), man("Er...", 592), sack(),
        man("I'm an archaeologist. I work with the museum.", 588), me("An archaeologist?", 554), man("Yes.", 592),
        me("Well that explains the bones... sort of... but what are you doing all the way out here?", 589), man("Er...", 592),
        sack("Mumblemumble. Mumblemumblemumble."),
        man("I'm collecting bones for the museum. They have asked me to rig up some displays of Second and Third Age creatures so that people can come and... well, look at them.", 591),
        man("I need to get all the bones I need into the right order before I begin, but I've run into a bit of a snag.", 589),
        me("What sort of a snag?", 554),
        man("Well, I seem to have discovered that I am a few bones short.", 589),
        menu([OFFER_HELP, MUMBLING, LUCK])), leave]),
    ];
  }

  // ---------------------------------------------------------------------------
  // The bones, in either quest
  // ---------------------------------------------------------------------------

  const finishFirst = () => [
    man("I think that's the last of them! The museum will be thrilled to know I've completed the collection.", 568),
    me("Well, I'm just glad I could help. I can't wait to see the displays once they are finished.", 589),
    man("Oh, yes, the displays! Yes, I'm sure they'll be great. Many thanks for your help!", 568, (player) => {
      if (first.active(player) && first.owed(player).length === 0 && first.quest.complete(player)) offering.set(player, serialOf(player));
    }),
  ];
  const finishSecond = () => [
    man("I think that's the last of them! In fact... I think I now have every bone I was searching for! You've finally completed my collection!", 569),
    me("Well, I'm glad to have furthered the cause of the museum. I just hope everyone will enjoy the finished displays.", 590),
    man("Yes... I think everyone will get a chance to enjoy my work...", 568),
    man("Hahahahahahahahahaha!", 605), man("Bwahahahahahahahahahahahahaha!", 605), man("Mwuhahahahahahahahahahahahahahahaha!", 605),
    sack("Ahem!"), man("Sorry.", 592), me("...", 13976),
    man("Anyway, I have a couple of fun things here I can give to you as thanks. Enjoy!", 589, (player) => {
      if (second.active(player) && second.owed(player).length === 0) second.quest.complete(player);
    }),
  ];

  /** What he says once the bones are his. */
  function afterHandIn(player, collection) {
    const left = collection.owed(player).length;
    if (left === 0) {
      if (collection === first) common.sendStageI(player);
      return collection === first ? finishFirst() : finishSecond();
    }
    return [man(`Many thanks! Come see me again once you have ${left === 1 ? "the last one" : "some more"}.`, 568)];
  }

  function handIn(player, collection) {
    const [one, two] = collection.handIn(player).map((bone) => bone.polished);
    if (one === undefined) return [];
    return [
      two === undefined ? box("You give a bone to the Odd Old Man.", one) : box("You give some bones to the Odd Old Man.", one, two),
      run((continued) => afterHandIn(continued, collection)),
    ];
  }

  function hints(player) {
    const owed = new Set(first.owed(player).map((bone) => bone.label));
    return [
      me("Do you know where I can find the bones I need?", 554), man("Oh, er...", 575), sack(),
      ...HINTS.filter(([label]) => owed.has(label)).map(([, text]) => man(text, 589)),
    ];
  }

  function haveYouGotAny(player, collection) {
    if (collection.owed(player).length === 0) return afterHandIn(player, collection); // cut short after the hand-in
    if (collection.ready(player).length > 0) {
      return [me("Yes, I have some here."), man("Great! Let me take a look at them.", 567), run((now) => handIn(now, collection))];
    }
    if (collection.unpolished(player)) {
      return [me("Yes, I have some here, but they need cleaning."), man(`Well, j${POLISH}`, 569), me("Okay, thanks.")];
    }
    const thanks = me("Okay, thanks.");
    return [
      me("Not at the moment."), sack(),
      man(`Well, I've left a list of all the ones I need just on the wall there. Do check it if you need a reminder of which ones ${collection === first ? "we're missing" : "you still need to fetch"}.`, 569),
      man(`Oh, and remember to clean them first. J${POLISH}`, 569),
      ...(collection === first
        ? [menu([option("Do you know where I can find the bones I need?", ...hints(player)), option("Okay, thanks.", thanks)])]
        : [thanks]),
    ];
  }

  const during = (collection, greeting, leave) => [
    greeting,
    menu([
      option("So about these bones I need to collect...", me("So about these bones I need to collect...", 554),
        man("Ah, yes! Have you got any for me?", 567), run((player) => haveYouGotAny(player, collection))),
      option(leave, me(leave)),
    ]),
  ];

  // ---------------------------------------------------------------------------
  // Quest II
  // ---------------------------------------------------------------------------

  const AGAIN = man("Oh, hello again.", 588);
  const BE_OFF = "I'd best be off.";

  function startSecond(player) {
    if (second.stage(player) !== 0 || !first.complete(player)) return;
    player.setAttribute(second.attribute, 0);
    player.setAttribute(ATTRIBUTE.CHECKED_LIST, 0);
    second.quest.setStage(player, 1);
    player.sendMessage(questStartMessage(player, second.quest.name));
  }

  /** Only quest II's own menu warns, with a box first, once a talk; that box's continue comes back here. */
  function dialogueMenu(event) {
    if (!goesOn(event)) {
      event.handled = true;
      return;
    }
    if (event.playing?.page !== PAGE || event.prompt !== START_SECOND) return;
    const skills = event.player.getSkillManager();
    if (skills.getMaxLevel(Skill.SLAYER) < 40 || skills.getMaxLevel(Skill.DEFENCE) < 20) event.warning = SKILL_WARNING;
  }

  const MORE_BONES = [
    me("What is it?", 575),
    man("Well, while I'm sure I do have all the bones I need now, I do wonder if... well, maybe it might be good to have a few more...", 577),
    me("You want more bones?", 554), man("Er...", 592), sack("Mumble."),
    man("Yes, I suppose so. Would you be open to fetching some more for me?", 568),
    menu([
      option("Yes.",
        me("I suppose I can do that. What do you need?", 575), sack("Mumblemumble.", startSecond),
        man("Wonderful! The full list is just on the wall there. Don't forget to get them nicely polished first. Good luck!", 568),
        menu([
          option("Could you remind me how to polish bones?",
            me("Could you remind me how to polish bones?", 554), man(`Well, j${POLISH}`, 569), me("Okay, thanks.")),
          option("I'd best get to it.", me("I'd best get to it.")),
        ])),
      option("No.",
        me("Sorry, but I think one set of bones was enough for me.", 575),
        man("Oh, okay. That is a big shame, but you know where I am if you change your mind.", 611)),
    ], START_SECOND),
  ];
  const AFTER_FIRST_SCROLL = [
    man("Hmm... You know, while you were out collecting bones, I did do another review of the ones I already had here, and I did notice something...", 577),
    ...MORE_BONES,
  ];
  const BEFORE_SECOND = [
    AGAIN,
    menu([
      option("So how are those displays coming along?",
        me("So how are those displays coming along?"), man("Oh... Er...", 592), sack(),
        man("Yes, they're coming along nicely. However, upon doing another review of the bones I have here, I did notice something...", 569),
        ...MORE_BONES),
      option(BE_OFF, me(BE_OFF)),
    ]),
  ];

  // ---------------------------------------------------------------------------
  // After quest II
  // ---------------------------------------------------------------------------

  const DISPLAYS = option("I'm guessing those displays are about done now?",
    me("I'm guessing those displays are about done now?"), man("Displays? Well... Er...", 592), sack(),
    man("Yes, they're pretty much ready! However...", 567), me("...", 1182), me("No...", 1182), me("No, no, no, no, no...", 1182),
    man("Well, I just wonder... what if we had even more bones!", 567), me("More? This is outrageous!", 13956), sack(),
    man("Oh, now that I think about it some more, I think I do have enough actually. Forget I said anything.", 576),
    me("Thank goodness...", 575),
    box("You do not meet all of the requirements to start the Rag and Bone Man III quest."));

  function replacement(itemId, called, name) {
    const text = `I think I lost that ${called} you gave me.`;
    return option(text, me(text, 575),
      man("Oh, well... I do have many more. I suppose it wouldn't be a problem to give you another.", 576),
      run((player) => {
        if (ownsAnywhere(api, player, itemId)) return [];
        require("../QuestRuntime").giveReward(player, itemId, 1);
        return [box(`The Odd Old Man gives you another ${name}.`, itemId)];
      }),
      me("Thanks!", 567), run((player) => [afterSecondMenu(player)]));
  }

  function afterSecondMenu(player) {
    const options = [DISPLAYS];
    if (!ownsAnywhere(api, player, HELM)) options.push(replacement(HELM, "helmet", "ram skull helm"));
    if (!ownsAnywhere(api, player, BONESACK)) options.push(replacement(BONESACK, "sack", "bonesack"));
    return menu([...options, option(BE_OFF, me(BE_OFF))]);
  }

  // ---------------------------------------------------------------------------
  // Who talks when
  // ---------------------------------------------------------------------------

  function oddOldManSteps(player) {
    if (!first.complete(player)) {
      if (first.active(player)) briefed(player);
      return first.active(player)
        ? during(first, man("Oh, hello again. Can I help you with something?", 554), "No. I'm good.")
        : beforeFirst(player);
    }
    if (second.complete(player)) return [AGAIN, afterSecondMenu(player)];
    return second.active(player) ? during(second, AGAIN, BE_OFF) : BEFORE_SECOND;
  }

  /** Bone Voyage has him from the plan being agreed (9) to its end (11), until the lucky charm is handed over. */
  function boneVoyageHasHim(player) {
    const request = { player, key: "bone_voyage", stage: null };
    api.emitCustomEvent("quest:get-stage", request);
    const stage = Number(request.stage) || 0;
    return stage >= 9 && stage < 11 && (Number(player.getAttribute("quest.bone_voyage.charm")) || 0) < 2;
  }

  function talkToOddOldMan({ player, npc }) {
    if (boneVoyageHasHim(player)) return startPage(api, { player, npc, npcId: ODD_OLD_MAN });
    return play(player, npc, ODD_OLD_MAN, oddOldManSteps(player));
  }

  /** Bone Voyage's menu ends in "Talk about something else.", which its transcript leaves empty. */
  function dialogueChoice(event) {
    if (!goesOn(event)) {
      event.end = true;
      return;
    }
    if (!ODD_OLD_MEN.has(event.npcId) || event.option !== "Talk about something else.") return;
    event.end = true;
    play(event.player, event.npc, ODD_OLD_MAN, oddOldManSteps(event.player));
  }

  function itemOnNpc(event) {
    if (!ODD_OLD_MEN.has(event.npcId)) return;
    const { player } = event;
    const bone = common.byPolished.get(event.item?.getId?.());
    const collection = bone?.collection;
    if (!collection?.active(player) || collection.handed(player, bone)) return;
    event.handled = true;
    play(player, event.target, ODD_OLD_MAN, handIn(player, collection));
  }

  function scrollClosed({ player, key }) {
    if (key !== first.quest?.key || !offering.has(player)) return;
    const serial = offering.get(player);
    offering.delete(player);
    if (!stillHere(player, serial) || player.hasBlockingInterface() || player.getPacketSender().hasInputPrompt()) return;
    if (second.stage(player) === 0) play(player, null, ODD_OLD_MAN, AFTER_FIRST_SCROLL);
  }

  function openWineShop(event) {
    if (!finish(event)) return;
    const { player } = event, serial = serialOf(player);
    TaskManager.submit(new CountdownTask(player, 1, () => {
      const up = player.getPacketSender().getChatboxGroupId() >= 0;
      if (player.isRegistered() && !up && stillHere(player, serial)) ShopManager.open(player, WINE_SHOP, true);
    }));
  }

  function talkToFortunato({ player, npc, npcId }) {
    if (!first.active(player)) return player.getAttribute(THEFTS)?.wine ? false : startPage(api, { player, npc, npcId });
    return play(player, npc, npcId, flag(player, ATTRIBUTE.WINE) ? [
      fortunato("Ah! Good afternoon to you. I take it you have come for a vinegar refill?", 568),
      menu([
        option("Yes please.", me("Yes please."), OPEN_SHOP),
        option("Not today.", me("Not today."), fortunato("Well, just remember I have some in stock for you when you want it.", 589)),
      ]),
    ] : [
      fortunato("Can I help you at all?", 588), me("Have you got any vinegar?", 554),
      fortunato("Vinegar? Vinegar! The very idea! My wines are the finest in the district!", 615),
      me("Sorry! I was told to come and speak with a wine merchant about getting some vinegar. I must have the wrong person.", 577),
      fortunato("Wait... Did he send you?", 554),
      me("If by 'he' you mean the old man with the sack of bones, then yes.", 576),
      run((now) => setFlag(now, ATTRIBUTE.WINE, VARBIT.WINE)),
      fortunato("Aaaah... say no more, friend. I have some in specially.", 567),
    ]);
  }

  /** The after-quest page keeps the Wiki's words (its shop step ends as the runner's own do). */
  function fortunatoVariant({ npcId, player }) {
    if (npcId !== NpcIdentifiers.FORTUNATO || !first.complete(player)) return null;
    return "standard-dialogue-after-rag-and-bone-man-i";
  }

  function dialogueLine(event) {
    const { step, player } = event;
    const page = goesOn(event) ? event.playing?.page : null; // the talk's first line also names it
    if (page === PAGE || page === FORTUNATO_PAGE) {
      const after = page === PAGE ? step?.after : event.after;
      event.after = () => {
        if (goesOn(event)) after?.(player);
      };
    }
    if (step?.speaker === "Sack" && ODD_OLD_MEN.has(event.npcId)) event.speakerId = SACK_HEAD;
  }

  /** The Wiki pages' "Wine Shop. opens." steps, before and after quest I. */
  const WIKI_SHOP_STEPS = new Set(["QsclKe", "CeVOhV"]);
  function dialogueAction(event) {
    const { step, player } = event;
    if (step?.opensShop || (event.npcId === NpcIdentifiers.FORTUNATO && WIKI_SHOP_STEPS.has(event.stepId))) {
      event.handled = true;
      openWineShop(event);
    } else if (event.kind === "message") {
      if (event.playing?.page !== PAGE) return;
      if (step?.box) event.box = step.box;
      event.after = () => void goesOn(event);
    } else if (step?.owner === OWN_STEP && typeof step.run === "function") {
      event.handled = true;
      if (!goesOn(event)) return;
      const steps = step.run(player);
      if (Array.isArray(steps)) event.steps = steps;
    }
  }

  return { dialogueAction, dialogueChoice, dialogueLine, dialogueMenu, fortunatoVariant, itemOnNpc, scrollClosed, talkToFortunato, talkToOddOldMan };
}

module.exports = { createTalk };
