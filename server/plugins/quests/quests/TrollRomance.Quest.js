/**
 * Troll Romance (members).
 *
 * The words come from the "Troll Romance" transcript page; this plugin picks the variant
 * for Ug, Aga, Arrg, Tenzing and Dunstan, moves the quest on, makes and waxes the sled and
 * gives the reward. The mountain, flowers and sled ride are in
 * trollromance/Mountain.TrollRomance.js and the fight in trollromance/Arrg.TrollRomance.js.
 *
 * Stages are varp 385 as the recorded playthrough sends it (rsprox local capture 106000):
 * 5 started, 10 Aga told, 15 Tenzing told, 20 Dunstan agreed, 22 sled made, 25 sled waxed,
 * 30 Trollweiss picked, 35 given to Ug, 40 Arrg defeated, 45 complete. Each is set at the
 * point in the conversation or action where the capture sends it. Chatheads are the
 * capture's too.
 *
 * Requirements (OSRS Wiki): Troll Stronghold and 28 Agility. Rewards (capture and Wiki):
 * 2 quest points, 8,000 Agility XP, 4,000 Strength XP, 1 uncut diamond, 2 uncut rubies and
 * 4 uncut emeralds. The sled made along the way is kept.
 *
 * Not captured, so not done: the slide that ends in the rocks (the Wiki gives no chance for
 * it), and Arrg's occasional hits through protection prayers (no odds known).
 */
const attachMountain = require("../trollromance/Mountain.TrollRomance");
const attachArrgFight = require("../trollromance/Arrg.TrollRomance");

module.exports = function registerTrollRomanceQuest(api) {
  const { giveReward, questStartMessage, registerQuest, refreshQuestList } = require("../QuestRuntime");
  const {
    Animation,
    Equipment,
    Item,
    ItemIdentifiers,
    NpcIdentifiers,
    Skill,
    Sound,
    Sounds,
  } = api.core;

  const UG_NPC_IDS = new Set([NpcIdentifiers.UG, NpcIdentifiers.UG_2]); // 640, 644
  const AGA_NPC_ID = NpcIdentifiers.AGA; // 641
  const ARRG_NPC_IDS = new Set([NpcIdentifiers.ARRG, NpcIdentifiers.ARRG_2]); // 642, 643
  const TENZING_NPC_ID = NpcIdentifiers.TENZING; // 4094
  const DUNSTAN_NPC_ID = NpcIdentifiers.DUNSTAN; // 4105

  const SLED_ITEM_ID = ItemIdentifiers.SLED; // 4083
  const WAXED_SLED_ITEM_ID = ItemIdentifiers.SLED_2; // 4084
  const WAX_ITEM_ID = ItemIdentifiers.WAX; // 4085
  const TROLLWEISS_ITEM_ID = ItemIdentifiers.TROLLWEISS; // 4086
  const BUCKET_OF_WAX_ITEM_ID = ItemIdentifiers.BUCKET_OF_WAX; // 30
  const CAKE_TIN_ITEM_ID = ItemIdentifiers.CAKE_TIN; // 1887
  const SWAMP_TAR_ITEM_ID = ItemIdentifiers.SWAMP_TAR; // 1939
  const MAPLE_LOGS_ITEM_ID = ItemIdentifiers.MAPLE_LOGS; // 1517
  const YEW_LOGS_ITEM_ID = ItemIdentifiers.YEW_LOGS; // 1515
  const IRON_BAR_ITEM_ID = ItemIdentifiers.IRON_BAR; // 2351
  const ROPE_ITEM_ID = ItemIdentifiers.ROPE; // 954
  const UNCUT_DIAMOND_ITEM_ID = ItemIdentifiers.UNCUT_DIAMOND; // 1617
  const UNCUT_RUBY_ITEM_ID = ItemIdentifiers.UNCUT_RUBY; // 1619
  const UNCUT_EMERALD_ITEM_ID = ItemIdentifiers.UNCUT_EMERALD; // 1621

  const VARP_TROLL_LOVE = 385;

  const STAGE_STARTED = 5;
  const STAGE_AGA_TOLD = 10;
  const STAGE_TENZING_TOLD = 15;
  const STAGE_DUNSTAN_AGREED = 20;
  const STAGE_SLED = 22;
  const STAGE_SLED_WAXED = 25;
  const STAGE_FLOWER = 30;
  const STAGE_FLOWER_GIVEN = 35;
  const STAGE_ARRG_DEFEATED = 40;
  const STAGE_COMPLETE = 45;

  const PAGE = "Troll Romance";
  const START_HOOK = "quest:troll-romance:start";
  /** Quest pages' quest=no options (the generic Tenzing page's menu) are stubs in the dump. */
  const TENZING_SHARED_OPTIONS = new Set([
    "Can I buy some Climbing boots?",
    "What does a Sherpa do?",
    "How did you find out about the secret way?",
    "Nothing, thanks!",
  ]);
  /** Players currently in Tenzing's Trollweiss variant, whose shared options replay the generic page. */
  const tenzingFlowerPlayers = new WeakSet();
  /** The lines the "Yes." options play after a start. */
  const ACCEPTANCE_LINES = [
    "Don't worry now, I'll see what I can do.",
    "You help Ug? You nice, maybe Ug not eat you!",
    "Errrr... thanks... I think?",
    "I will go and talk to Aga.",
  ];
  /** Dunstan's transcript message that shows the finished sled. */
  const SLED_HANDED_OVER_MESSAGE_ID = "-LrN_g";
  /** Ug's "Congratulations! Quest complete!" transcript action. */
  const COMPLETE_ACTION_ID = "ri6lci";

  /** The lines whose end (or showing) moves the quest on, as the capture's varp does. */
  const AGA_TOLD_LINE = "He very strong, if he love Aga he will get Trollweiss.";
  const TENZING_TOLD_LINE = "Why don't you ask Dunstan. He's always helped me with my spiked boots.";
  const DUNSTAN_AGREED_LINE = "I should have my designs ready by the time you have brought me all the materials.";
  const SLED_GIVEN_LINE = "Maybe if you mix some wax with a bit of swamp tar it will achieve the desired effect. "
    + "You'll also need something to store the wax in... like a cake tin.";
  const FLOWER_GIVEN_LINE = "I suppose I am a bit of a legend. Ok I'll do it!";
  /** Dunstan's post-quest offer, which the Wiki only follows for a player short of materials. */
  const ANOTHER_SLED_LINE = "Yeah sure, have you got the maple or yew logs, an iron bar and some rope?";
  const HAVE_MATERIALS_LINE = "Yes, I have all the materials for the sled.";
  const ELSE_OPTION = "Talk about something else.";
  const WAX_QUESTIONS = new Set(["Where can I get wax from?", "Where can I get swamp tar from?", "What else do I need?"]);
  const FAREWELL_OPTION = "See you!";

  const AGILITY_REQUIREMENT = 28;
  const WAXING_ANIMATION_ID = 1470;
  const WAXING_SOUND_ID = 1871;
  const QUEST_COMPLETE_JINGLE_ID = 152;

  /** Live's animation for a line the player only thinks: the head keeps still. */
  const STILL_HEAD = -1;

  /** Chathead animations by spoken line, from the capture. */
  const CHATHEADS = new Map(Object.entries({
    "Arrrghhh, die man-thing!": 614,
    "Ahhh, it no use, I too sad!": 610,
    "Awww, you poor troll. What seems to be the problem?": 588,
    "I love Aga, she so beautiful, she smell so nice, like rotting dead ice wolf!": 611,
    "But Arrg that... arrrrrg! He together with Aga and he much stronger than Ug. He rip Ug apart!": 615,
    "Who is Aga?": 588,
    "She most beautiful troll in world.": 567,
    "Ug want to marry Aga, but she with Arrg!": 614,
    "Don't worry now, I'll see what I can do.": 588,
    "You help Ug? You nice, maybe Ug not eat you!": 567,
    "Errrr... thanks... I think?": 589,
    "I will go and talk to Aga.": 588,
    "What you want, man-thing?": 614,
    "(I can't believe I am asking a troll about her love life!!)": STILL_HEAD,
    "So... how's your... um... love life?": 588,
    "It ok, I with Arrg, he very strong and mighty but sometimes...": 589,
    "I not know if he love Aga, He say he will show he love by bringing me flower Trollweiss.": 612,
    "It a very rare, beautiful flower, it very special!": 567,
    "It grow somewhere in these mountains.": 567,
    "(Maybe trolls DO have a romantic streak!)": STILL_HEAD,
    "And Arrg said he would get you the flower?": 588,
    [AGA_TOLD_LINE]: 588,
    "Errr... I've got to go.": 588,
    "You talk to Aga yet?": 588,
    "Yes, she said that she really wants a certain flower! Trollweiss, I think she called it.": 589,
    "Oh no! Then Ug no chance, Trollweiss not found in years!": 611,
    "Don't worry I'll find it for you!": 588,
    "You no chance, Ug no chance, need someone who live whole life in mountains. Ug no know anyone like that...": 612,
    "Hang on a sec...": 588,
    "Do you know where I can find Trollweiss?": 588,
    "It has been a long time since someone has asked me about Trollweiss.": 576,
    "In the old days Trollweiss could be found all over the mountains, but recently it has been disappearing!": 611,
    "There is one place, where I am sure it still grows, but it is impossible to get to.": 589,
    "Nothing's impossible, if you put your mind to it!": 614,
    "Ahhh, the youth of today. So sure of their prowess. But who am I to stop you from walking into your doom, if that is what you wish to do!": 590,
    "Spare me with the lectures and tell me where to find this flower!": 589,
    "Well, you will need to enter the domain of the ice trolls! This is an area full of wicked beasts and biting cold. From there you will find a way down a slope to a plateau where the Trollweiss grows.": 591,
    "It used to be easy to get to this plateau, but it is now snowed over and virtually inaccessible. That's global warming for you!": 590,
    "There must be a way to get there.": 588,
    "There is maybe one thing...": 588,
    "Go on.": 588,
    "If you could make some sort of sled, you could probably get down there but I don't know where that would lead you, as you will not be able to go up the mountain again.": 591,
    "What would I need to make such a sled?": 567,
    "Well, I'm no expert. Maybe you should speak to someone who knows more about such technical stuff.": 589,
    "Like who?": 588,
    [TENZING_TOLD_LINE]: 589,
    "Thank you very much for the information.": 567,
    "Hi!": 567,
    "Hi! Did you want something?": 567,
    "I need a sled!!": 567,
    "Haha, very funny! Aren't you a bit old for rolling around in the snow?": 568,
    "Yes.": 567,
    "So why do you need a sled then?": 567,
    "No.": 567,
    "Hahahaha.": 567,
    "No, I actually still like rolling around in the snow.": 588,
    "Well, I guess some of us never grow up!": 567,
    "I need the sled to get to a certain location in the mountains.": 589,
    "Well, since you've helped my family out a couple of times, I'd be glad to build a sled for you.": 568,
    "Let me think...": 554,
    "...": 554,
    "Yeah, that should do it. I will need some yew or maple logs, a bar of iron and some rope.": 569,
    [DUNSTAN_AGREED_LINE]: 589,
    "Have you got all the materials for the sled yet?": 588,
    [HAVE_MATERIALS_LINE]: 567,
    "Well, here's the sled but it will need to be waxed. The wax will need to both protect the sled as well as smoothen it.": 569,
    [SLED_GIVEN_LINE]: 590,
    "Have you got flower yet?": 610,
    "Yes, I've got it right here.": 567,
    "Thanks man-thing. Ug so happy!": 567,
    "But me too scared to give Trollweiss to Aga because Arrg will eat Ug for breakfast.": 611,
    "What? So I have to get rid of Arrg as well? After all this trouble I should be the one getting the girl...": 615,
    "Then again maybe not.": 596,
    "You no touch Aga. Ug kill you.": 614,
    "Ok, I'll tell Arrg you said that. Shall I tell him to meet you here?": 589,
    "No, no, no, wait! Ug just joke, oh great man-legend. Ug puny, you strong.": 597,
    [FLOWER_GIVEN_LINE]: 568,
    "Whaaaaaaaat?": 614,
    "Ehh, Excuse me... Mr. Troll, sir,": 596,
    "I am here to kill you!": 614,
    "Very good, Arrg was getting hungry.": 567,
    "But not in front of the lady, let's take it outside.": 614,
    "You defeat Arrg yet?": 588,
    "Yes, he has been defeated.": 588,
    "You very strong and nice. Take pretty rocks as thanks.": 597,
    "Thanks, Ug. So, now you can go and speak to Aga!": 588,
    "I too scared.": 596,
    "Has anyone ever told you that you are a useless troll? My grandmother has more guts than you and she doesn't even have her teeth anymore!": 590,
    "Whaaat? Man-thing want to die? Ug no scared of you or your grandmother! Ug show you. Ug go to Aga now.": 616,
  }));

  /** Players whose quest-start refusal must drop Ug's acceptance lines. */
  const refusingStartByPlayer = new WeakSet();

  let quest;
  let arrgFight;

  const held = (player, itemId, amount = 1) =>
    player.getInventory().getAmount(itemId) >= amount;
  const agilityLevel = (player) => player.getSkillManager().getCurrentLevel(Skill.AGILITY);
  const wearing = (player, itemId) =>
    player.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId?.() === itemId;

  function hasMaterials(player) {
    const logs = held(player, MAPLE_LOGS_ITEM_ID) || held(player, YEW_LOGS_ITEM_ID);
    return logs && held(player, IRON_BAR_ITEM_ID) && held(player, ROPE_ITEM_ID);
  }

  function hasSled(player) {
    return held(player, SLED_ITEM_ID) || held(player, WAXED_SLED_ITEM_ID) || wearing(player, WAXED_SLED_ITEM_ID);
  }

  function trollStrongholdComplete(player) {
    const request = { player, key: "troll_stronghold", complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I helped Ug win the heart of Aga.</str>",
        "<str>I fetched Trollweiss from Trollweiss Mountain.</str>",
        "<str>I defeated Arrg in the Troll arena.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_ARRG_DEFEATED) {
      return ["I have defeated Arrg.", "I should tell <col=800000>Ug</col> the good news."];
    }
    if (stage >= STAGE_FLOWER_GIVEN) {
      return ["Ug has the Trollweiss.", "I must defeat <col=800000>Arrg</col>."];
    }
    if (stage >= STAGE_FLOWER) {
      return ["I picked the Trollweiss.", "I should give it to <col=800000>Ug</col> in the Troll Stronghold."];
    }
    if (stage >= STAGE_SLED_WAXED) {
      return [
        "My sled is waxed.",
        "I should sled down the slope on Trollweiss Mountain and pick the flowers.",
      ];
    }
    if (stage >= STAGE_SLED) {
      return [
        "Dunstan made me a sled.",
        "It needs waxing: with a cake tin, use swamp tar on a bucket of wax, then the wax on the sled.",
      ];
    }
    if (stage >= STAGE_DUNSTAN_AGREED) {
      return [
        "Dunstan will make me a sled for a maple or yew log, an iron bar and some rope.",
      ];
    }
    if (stage >= STAGE_TENZING_TOLD) {
      return ["Tenzing told me a sled is the only way down.", "I should ask <col=800000>Dunstan</col> in Burthorpe to make one."];
    }
    if (stage >= STAGE_AGA_TOLD) {
      return [
        "Aga wants a Trollweiss flower.",
        "Someone who has lived in the mountains might know where it grows - Tenzing the sherpa.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return ["Ug is in love with Aga.", "I should talk to <col=800000>Aga</col> north of Ug."];
    }
    return [
      "I can start this quest by talking to <col=800000>Ug</col> in the Troll Stronghold.",
      "It requires completion of Troll Stronghold and 28 Agility.",
    ];
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.AGILITY, 8000);
    player.getSkillManager().addExperiences(Skill.STRENGTH, 4000);
    giveReward(player, UNCUT_DIAMOND_ITEM_ID, 1);
    giveReward(player, UNCUT_RUBY_ITEM_ID, 2);
    giveReward(player, UNCUT_EMERALD_ITEM_ID, 4);
  }

  // ==========================================================================
  // Dialogue variants
  // ==========================================================================

  /** Which transcript variant each speaker plays, by quest stage. */
  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (UG_NPC_IDS.has(npcId)) {
      if (stage >= STAGE_COMPLETE) return { page: "Ug", variant: "after-troll-romance" };
      if (stage >= STAGE_ARRG_DEFEATED) return "returning-to-ug-talking-to-ug-after-defeating-arrg";
      if (stage >= STAGE_FLOWER_GIVEN) return "returning-to-ug-talking-to-ug-before-defeating-argg";
      if (stage >= STAGE_FLOWER && held(player, TROLLWEISS_ITEM_ID)) return "returning-to-ug-talking-to-ug";
      if (stage >= STAGE_TENZING_TOLD) return "finding-the-flowers-talking-to-ug";
      if (stage >= STAGE_AGA_TOLD) return "getting-started-returning-to-ug";
      if (stage >= STAGE_STARTED) return "getting-started-talking-to-ug-again";
      return "getting-started-talking-to-ug";
    }
    if (npcId === AGA_NPC_ID) {
      if (stage >= STAGE_COMPLETE) return { page: "Aga", variant: "after-troll-romance" };
      if (stage >= STAGE_AGA_TOLD) return "getting-started-talking-to-aga-again";
      if (stage >= STAGE_STARTED) return "getting-started-talking-to-aga";
      return null;
    }
    if (ARRG_NPC_IDS.has(npcId)) {
      if (stage >= STAGE_COMPLETE) return { page: "Arrg", variant: "after-troll-romance" };
      if (stage >= STAGE_ARRG_DEFEATED) return "returning-to-ug-talking-to-arrg-after-defeating-him";
      if (stage >= STAGE_FLOWER_GIVEN) return "returning-to-ug-challenging-argg";
      if (stage >= STAGE_STARTED) return "getting-started-talking-to-arrg";
      return null;
    }
    if (npcId === TENZING_NPC_ID) {
      if (stage >= STAGE_AGA_TOLD && stage < STAGE_TENZING_TOLD) {
        tenzingFlowerPlayers.add(player);
        return "finding-the-flowers-talking-to-tenzing";
      }
      tenzingFlowerPlayers.delete(player);
      // Once Troll Romance owns Tenzing, keep Troll Stronghold's stale variant away.
      if (stage >= STAGE_STARTED) return { page: "Tenzing", variant: "after-death-plateau" };
      return null;
    }
    if (npcId === DUNSTAN_NPC_ID) {
      if (stage >= STAGE_COMPLETE) return { page: "Dunstan", variant: "standard-dialogue" };
      if (stage === STAGE_TENZING_TOLD) return "finding-the-flowers-talking-to-dunstan";
      if (stage >= STAGE_DUNSTAN_AGREED) {
        if (hasSled(player)) return "finding-the-flowers-talking-to-dunstan-again-before-waxing-the-sled";
        if (hasMaterials(player)) return "finding-the-flowers-talking-to-dunstan-with-materials";
        return "finding-the-flowers-talking-to-dunstan-again-without-materials";
      }
      if (stage >= STAGE_STARTED) return { page: "Dunstan", variant: "standard-dialogue" };
      return null;
    }
    return null;
  }

  /** Dunstan's page conditions once the player is on this quest. */
  function answerCondition({ player, npcId, text }) {
    if (npcId !== DUNSTAN_NPC_ID || !quest.isStarted(player)) return null;
    const value = String(text).toLowerCase();
    if (value.startsWith("if the player doesn't have all of the required items")) return !hasMaterials(player);
    // Troll Stronghold is behind anyone on this quest.
    if (value === "after death plateau:") return false;
    if (value === "after troll stronghold:") return true;
    return null;
  }

  /**
   * Dunstan's wax questions: the one just answered drops off the menu, and "See you!" joins
   * it after the first answer (the capture's and Wiki's menus).
   */
  function handleMenu(notice) {
    if (notice.npcId !== DUNSTAN_NPC_ID || !notice.options?.some((option) => WAX_QUESTIONS.has(option.text))) return;
    const again = notice.via === "other";
    notice.options = notice.options.filter((option) => {
      if (option.text === FAREWELL_OPTION) return again || !option.condition;
      return !(again && option.text === notice.chosen);
    });
  }

  /** The steps of the option with this text, searching nested menus. */
  function findOption(steps, text) {
    for (const step of steps ?? []) {
      for (const option of step.options ?? []) {
        if (option.text === text) return option.steps ?? [];
        const nested = findOption(option.steps, text);
        if (nested) return nested;
      }
      const nested = findOption(step.steps, text);
      if (nested) return nested;
    }
    return null;
  }

  /** A copy of `steps` with each "shows initial options" jump replaced by `menu`'s steps. */
  function withInitialMenu(steps, menu) {
    return steps.flatMap((step) => {
      if (step.type === "jump" && /^initial/i.test(step.reference ?? "")) return menu;
      const copy = { ...step };
      if (Array.isArray(step.steps)) copy.steps = withInitialMenu(step.steps, menu);
      if (Array.isArray(step.options)) {
        copy.options = step.options.map((o) => (Array.isArray(o.steps) ? { ...o, steps: withInitialMenu(o.steps, menu) } : o));
      }
      return [copy];
    });
  }

  /**
   * The Trollweiss variant keeps the generic Tenzing menu's quest=no options, but
   * the dump leaves their bodies empty. Play the matching branch from Tenzing's
   * own page instead of dropping the choice. That branch's "Was there anything else?"
   * jump to the initial options shows the Trollweiss menu the player picked from
   * (the live menu, rsprox_transcripts/242/911982.txt), not the generic page's.
   */
  function handleTenzingSharedChoice(event) {
    const { player, npc, npcId, option } = event;
    if (npcId !== TENZING_NPC_ID || !tenzingFlowerPlayers.has(player) || !TENZING_SHARED_OPTIONS.has(option)) return;
    // Only while the Trollweiss menu is Tenzing's: past "What would I need to make such a sled?" it is the generic one.
    const stage = quest.getStage(player);
    if (stage < STAGE_AGA_TOLD || stage >= STAGE_TENZING_TOLD) {
      tenzingFlowerPlayers.delete(player);
      return;
    }
    event.end = true;
    let flowerMenu = null;
    api.emitCustomEvent("npc-dialogue:start", {
      player, npc, npcId, exact: true, handled: false,
      variant: "finding-the-flowers-talking-to-tenzing",
      // Only read the menu: an empty selection starts nothing.
      select: (steps) => { flowerMenu = steps; return []; },
    });
    if (!flowerMenu) tenzingFlowerPlayers.delete(player);
    api.emitCustomEvent("npc-dialogue:start", {
      player, npc, npcId, exact: true, handled: false,
      variant: { page: "Tenzing", variant: "after-death-plateau" },
      select: (steps) => {
        const body = findOption(steps, option);
        return body && flowerMenu ? withInitialMenu(body, flowerMenu) : body;
      },
    });
  }

  /** The quest variants leave "Talk about something else." empty: it is Dunstan's usual menu. */
  function handleDunstanElse(event) {
    const { player, npc, npcId, option, playing } = event;
    if (npcId !== DUNSTAN_NPC_ID || option !== ELSE_OPTION || playing?.page !== PAGE) return;
    event.end = true;
    api.emitCustomEvent("npc-dialogue:start", {
      player, npc, npcId, exact: true, handled: false,
      variant: { page: "Dunstan", variant: "standard-dialogue" },
      select: (steps) => findOption(steps, ELSE_OPTION),
    });
  }

  /** Post-quest, with the materials in hand, Dunstan builds the new sled. */
  function buildAnotherSled(player, npc) {
    api.emitCustomEvent("npc-dialogue:start", {
      player, npc, npcId: DUNSTAN_NPC_ID, exact: true, handled: false,
      variant: "finding-the-flowers-talking-to-dunstan-with-materials",
      select: (steps) => {
        const body = findOption(steps, "Talk about a quest.") ?? [];
        return body.slice(Math.max(0, body.findIndex((step) => step.player === HAVE_MATERIALS_LINE)));
      },
    });
  }

  function handleStartHook({ player, npcId, hook }) {
    if (!UG_NPC_IDS.has(npcId) || hook !== START_HOOK) return;
    if (quest.getStage(player) !== 0) return;
    if (!trollStrongholdComplete(player)) {
      refusingStartByPlayer.add(player);
      player.sendMessage("You must complete Troll Stronghold before you can help Ug.");
      return;
    }
    if (agilityLevel(player) < AGILITY_REQUIREMENT) {
      refusingStartByPlayer.add(player);
      player.sendMessage(
        `You need an Agility level of at least ${AGILITY_REQUIREMENT} to start this quest.`
      );
      return;
    }
    quest.setStage(player, STAGE_STARTED);
    player.sendMessage(questStartMessage(player, quest.name));
  }

  const isQuestSpeaker = (npcId) => UG_NPC_IDS.has(npcId) || npcId === AGA_NPC_ID || ARRG_NPC_IDS.has(npcId)
    || npcId === TENZING_NPC_ID || npcId === DUNSTAN_NPC_ID;

  /** Sets `next` if the player is at the stage before it. */
  function advance(player, from, next) {
    if (quest.getStage(player) === from) quest.setStage(player, next);
  }

  function handOverFlower(player) {
    if (quest.getStage(player) !== STAGE_FLOWER || !held(player, TROLLWEISS_ITEM_ID)) return;
    player.getInventory().deleteNumber(TROLLWEISS_ITEM_ID, 1);
    quest.setStage(player, STAGE_FLOWER_GIVEN);
  }

  /** The materials go and the sled comes as Dunstan finishes explaining the wax. */
  function handOverSled(player) {
    if (!hasMaterials(player)) return;
    const logs = held(player, MAPLE_LOGS_ITEM_ID) ? MAPLE_LOGS_ITEM_ID : YEW_LOGS_ITEM_ID;
    player.getInventory().deleteNumber(logs, 1);
    player.getInventory().deleteNumber(IRON_BAR_ITEM_ID, 1);
    player.getInventory().deleteNumber(ROPE_ITEM_ID, 1);
    player.getInventory().adds(SLED_ITEM_ID, 1);
    advance(player, STAGE_DUNSTAN_AGREED, STAGE_SLED);
  }

  /** Chatheads, stage changes and hand-ins that happen on particular lines. */
  function handleLine(request) {
    const { player, npc, npcId, text } = request;
    if (!player || typeof text !== "string" || !isQuestSpeaker(npcId)) return;
    if (UG_NPC_IDS.has(npcId) && refusingStartByPlayer.has(player)) {
      const index = ACCEPTANCE_LINES.indexOf(text);
      if (index !== -1) {
        request.skip = true;
        if (index === ACCEPTANCE_LINES.length - 1) refusingStartByPlayer.delete(player);
        return;
      }
    }
    if (npcId === DUNSTAN_NPC_ID && text === ANOTHER_SLED_LINE) {
      if (quest.isComplete(player) && hasMaterials(player)) request.after = () => buildAnotherSled(player, npc);
      return;
    }
    if (request.playing?.page !== PAGE) return;
    const chathead = CHATHEADS.get(text);
    if (chathead !== undefined) request.expression = chathead;
    if (npcId === AGA_NPC_ID && text === AGA_TOLD_LINE) {
      request.after = () => advance(player, STAGE_STARTED, STAGE_AGA_TOLD);
    } else if (npcId === TENZING_NPC_ID && text === TENZING_TOLD_LINE) {
      request.before = () => advance(player, STAGE_AGA_TOLD, STAGE_TENZING_TOLD);
    } else if (npcId === DUNSTAN_NPC_ID && text === DUNSTAN_AGREED_LINE) {
      request.after = () => advance(player, STAGE_TENZING_TOLD, STAGE_DUNSTAN_AGREED);
    } else if (npcId === DUNSTAN_NPC_ID && text === SLED_GIVEN_LINE) {
      request.after = () => handOverSled(player);
    } else if (UG_NPC_IDS.has(npcId) && text === FLOWER_GIVEN_LINE) {
      request.after = () => handOverFlower(player);
    }
  }

  function handleAction(event) {
    const { player, npcId, stepId, action } = event;
    if (!player) return;
    if (stepId === COMPLETE_ACTION_ID) {
      event.handled = true;
      event.end = true;
      if (quest.getStage(player) >= STAGE_ARRG_DEFEATED && !quest.isComplete(player)) {
        quest.complete(player);
      }
      return;
    }
    if (event.kind === "message" && stepId === SLED_HANDED_OVER_MESSAGE_ID) {
      event.box = { items: [SLED_ITEM_ID] };
      return;
    }
    if (action === "teleport" && ARRG_NPC_IDS.has(npcId)) {
      event.handled = true;
      if (quest.getStage(player) === STAGE_FLOWER_GIVEN) arrgFight.start(player);
    }
  }

  // ==========================================================================
  // Wax
  // ==========================================================================

  /** Swamp tar on a bucket of wax, with a cake tin to hold it; the wax then goes on the sled. */
  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = (a, b) =>
      (usedItemId === a && usedWithItemId === b) || (usedItemId === b && usedWithItemId === a);
    if (pair(SWAMP_TAR_ITEM_ID, BUCKET_OF_WAX_ITEM_ID)) {
      if (!quest.isStarted(player)) return;
      event.handled = true;
      if (!held(player, CAKE_TIN_ITEM_ID)) {
        player.sendMessage("You need a cake tin to store the wax in.");
        return;
      }
      player.getInventory().deleteNumber(SWAMP_TAR_ITEM_ID, 1);
      player.getInventory().deleteNumber(BUCKET_OF_WAX_ITEM_ID, 1);
      player.getInventory().deleteNumber(CAKE_TIN_ITEM_ID, 1);
      player.getInventory().adds(WAX_ITEM_ID, 1);
      player.sendMessage("You make some sled wax.");
      return;
    }
    if (!pair(WAX_ITEM_ID, SLED_ITEM_ID)) return;
    event.handled = true;
    const waxFirst = usedItemId === WAX_ITEM_ID;
    const inventory = player.getInventory();
    // The tin the wax was in comes back where the wax was.
    inventory.setItem(waxFirst ? event.usedItemSlot : event.usedWithItemSlot, new Item(CAKE_TIN_ITEM_ID, 1));
    inventory.setItem(waxFirst ? event.usedWithItemSlot : event.usedItemSlot, new Item(WAXED_SLED_ITEM_ID, 1));
    inventory.refreshItems();
    player.performAnimation(new Animation(WAXING_ANIMATION_ID));
    Sounds.sendSound(player, new Sound(WAXING_SOUND_ID, 1, 0, 0));
    player.sendMessage("You wax the sled. You're now ready to go.");
    advance(player, STAGE_SLED, STAGE_SLED_WAXED);
  }

  /** Using Trollweiss on Aga is always refused. */
  function handleItemOnNpc(event) {
    const npcId = event.npcId ?? event.target?.getId?.();
    if (event.itemId !== TROLLWEISS_ITEM_ID || npcId !== AGA_NPC_ID) return;
    event.handled = true;
    event.player.sendMessage("That's probably not a good idea...");
  }

  function defeatArrg(player) {
    advance(player, STAGE_FLOWER_GIVEN, STAGE_ARRG_DEFEATED);
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
  }

  quest = registerQuest(api, {
    combatNpcIds: () => [NpcIdentifiers.ARRG_2],
    key: "troll_romance",
    name: PAGE,
    varpId: VARP_TROLL_LOVE,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.AGILITY.getIndex(), amount: 8000, label: "Agility" },
      { skillId: Skill.STRENGTH.getIndex(), amount: 4000, label: "Strength" },
    ],
    rewardText: ["2 Quest Points", "8,000 Agility XP", "4,000 Strength XP", "7 Uncut Gems"],
    scrollItemId: TROLLWEISS_ITEM_ID,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: QUEST_COMPLETE_JINGLE_ID,
    completionJingleLengthMs: 6325,
    buildJournal,
    onReward: grantReward,
  });

  arrgFight = attachArrgFight(api, { onDefeated: defeatArrg });
  attachMountain(api, { quest, slopeStage: STAGE_SLED_WAXED, flowerStage: STAGE_FLOWER });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:menu", handleMenu);
  api.onCustomEvent("npc-dialogue:choice", handleTenzingSharedChoice);
  api.onCustomEvent("npc-dialogue:choice", handleDunstanElse);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onItemOnItem(handleItemOnItem);
  api.onItemOnNpc(handleItemOnNpc);
  api.onPlayerLogin(handleLogin);
};
