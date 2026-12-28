/**
 * Skippy and the Mogres (miniquest, members).
 *
 * Wiki: https://oldschool.runescape.wiki/w/Skippy_and_the_Mogres
 *       https://oldschool.runescape.wiki/w/Transcript:Skippy_and_the_Mogres
 *       https://oldschool.runescape.wiki/w/Skippy (the before/after variants)
 * Captured (rsprox 468, 3299, 101150, 105705; docs/skippy.md): the whole miniquest three times,
 * the post-quest talk, the forlorn boot, and Skippy's own patrol.
 *
 * The cache's quest row for the miniquest is 135 ("Skippy and the Mogres", type 1,
 * 0 quest points) and completes at 3. Its progress is varbit 1344 `skippy_state`
 * (varp 597, bits 0-2); the spawned `multi_skippy` (npc 3230) transforms on that
 * varbit to drunk 2587, damp 2588, hungover 2589 and sober 2590, so the stage is
 * also what the client draws:
 *
 *   stage 0  drunk, shouting at the sea
 *   stage 1  a bucket of water has been thrown over him (quest starts)
 *   stage 2  he has drunk the nettle tea and has a hangover
 *   stage 3  he has drunk the hangover cure; miniquest complete
 *
 * Live sends no start message, completion message, jingle or scroll for it (all three captured
 * playthroughs), only the varbit.
 *
 * Talking to Skippy with the next item in the pack hands it over; using the item on him starts at
 * the hand-over line. The before and after conversations come from the generated "Skippy"
 * transcript; the rest is only on the miniquest transcript page, so it is spelled out here.
 *
 * The reward (Wiki: "The ability to slay mogres at 32 Slayer") is the Slayer task:
 * `slayer-masters.json` gated the Mogres task on this key once it existed.
 *
 * Nettle tea is made by the Cooking skill (skills/cooking/NettleTea.Cooking.js and cooking.json),
 * the hangover cure by PlagueCity.Quest.js, which owns that recipe.
 *
 * Not captured:
 * - How far "He seems to be moving too fast" reaches: live took the water at 2 and 4 tiles and
 *   refused it at 6 and 7, so SOBER_REACH is 5.
 * - Using the bucket on him (rather than Sober-Up), and Sober-Up while damp or hungover (no wiki
 *   line either, so the option is swallowed there rather than guessed).
 * - The Talk-to replies before the tea or cure is held, and the cure recipe for a player who has
 *   not learned it in Plague City: wording from the wiki, default expressions.
 * - The "learned in Plague City" branch is keyed on Plague City's hangover-cure stage; a player
 *   who learned it another way is told the recipe again.
 */
module.exports = function registerSkippyAndTheMogresQuest(api) {
  const { ItemIdentifiers: Items, NpcIdentifiers: Npcs, NpcDefinition } = api.core;
  const { registerQuest, startTranscript } = require("../QuestRuntime");

  const VARP_SKIPPY_STATE = 597;
  const VARBIT_SKIPPY_STATE = 1344;
  const STAGE_STARTED = 1;
  const STAGE_HANGOVER = 2;
  const STAGE_COMPLETE = 3;

  /** The chatheads live draws for each form of him. */
  const DRUNK = Npcs.SKIPPY; // 2587
  const DAMP = Npcs.SKIPPY_2; // 2588
  const HUNGOVER = Npcs.SKIPPY_3; // 2589
  const SOBER = Npcs.SKIPPY_4; // 2590
  /** The spawned multinpc, which transforms to the forms above. */
  const MULTI_SKIPPY = 3230;
  const SKIPPY_NPC_IDS = new Set([MULTI_SKIPPY, DRUNK, DAMP, HUNGOVER, SOBER]);
  const SKIPPY_NAME = "Skippy";

  const BUCKET = Items.BUCKET; // 1925
  const BUCKET_OF_WATER = Items.BUCKET_OF_WATER; // 1929
  const NETTLE_TEA = Items.NETTLE_TEA; // 4239
  const HANGOVER_CURE = Items.HANGOVER_CURE; // 1504
  const FORLORN_BOOT = Items.FORLORN_BOOT; // 6663
  const BOTTOMLESS_MILK_BUCKET = Items.BOTTOMLESS_MILK_BUCKET; // 33089

  const PAGE = "Skippy";
  const VARIANT_BEFORE = "before-skippy-and-the-mogres";
  const VARIANT_WITHOUT_BUCKET =
    "before-skippy-and-the-mogres-trying-to-sober-up-skippy-without-a-bucket-of-water";
  const VARIANT_AFTER = "after-skippy-and-the-mogres";
  const VARIANT_AFTER_SOBER_UP =
    "after-skippy-and-the-mogres-when-using-the-right-click-sober-up-option-after-skippy-and-the-mogres";

  const PLAGUE_CITY_KEY = "plague_city";
  const PLAGUE_CITY_HANGOVER_CURE_STAGE = 26; // PlagueCity.Quest.js STAGE_NEED_HANGOVER_CURE

  // This plugin's own transcript steps (not wiki ids; they only drive its state).
  const ACTION_CHECK_REACH = "skippy:check-reach";
  const ACTION_DRINK_TEA = "skippy:drink-tea";
  const MESSAGE_TEA_DRUNK = "skippy:tea-drunk";
  const MESSAGE_CURE_DRUNK = "skippy:cure-drunk";

  const MOVING_MESSAGE =
    "He seems to be moving too fast, try again when he has stumbled to a halt.";
  /** Estimate between the captured throws that landed (4 tiles) and failed (6). */
  const SOBER_REACH = 5;

  // The water, as captured: the player's toss, Skippy's splash and its sound, then he complains.
  const TOSS_ANIMATION = 2771;
  const TOSS_ANIMATION_DELAY = 2;
  const SPLASH_GRAPHIC = 456;
  const SPLASH_GRAPHIC_HEIGHT = 50;
  const SPLASH_GRAPHIC_DELAY = 3;
  const SPLASH_SOUND = 1399;
  const SPLASH_SOUND_DELAY = 30;
  const SPLASH_SOUND_RADIUS = 10;
  const SPLASH_PAUSE_TICKS = 2;

  // His patrol (rsprox 468, 106088 and others): this loop, a pause at each end, and every 31 ticks
  // he stops, turns to the sea and lobs a bottle at it.
  const PATROL = [
    [2974, 3194], [2975, 3194], [2976, 3195], [2976, 3196], [2977, 3195], [2978, 3195],
    [2979, 3195], [2980, 3195], [2981, 3195], [2982, 3195], [2983, 3195], [2984, 3195],
    [2983, 3195], [2982, 3196], [2981, 3196], [2980, 3196], [2979, 3196], [2978, 3196],
    [2977, 3196], [2976, 3196], [2975, 3195], [2975, 3194],
  ];
  /** Ticks he waits on a patrol tile before walking on, by index into PATROL. */
  const PATROL_PAUSES = new Map([[0, 2], [11, 1]]);
  const SPAWN_SEARCH = 12;
  const THROW_PERIOD = 31;
  const THROW_AT = 2;
  const WALK_ON_AT = 5;
  const SEA = { x: 2981, y: 3190 };
  const THROW_ANIMATION = 929; // human_stake2
  const BOTTLE_GRAPHIC = 50; // vial_launch
  const BOTTLE_GRAPHIC_HEIGHT = 96;
  const BOTTLE_PROJECTILE = 49; // vial_travel
  const BOTTLE_LAUNCH_DELAY = 41;
  const BOTTLE_CYCLES_PER_TILE = 5;
  // The packet's heights (163, 146) are four times the server's.
  const BOTTLE_START_HEIGHT = 163 / 4;
  const BOTTLE_END_HEIGHT = 146 / 4;
  const BOTTLE_ANGLE = 15;
  const BOTTLE_PROGRESS = 11;
  const THROW_SOUND = 1401;
  const THROW_SOUND_RADIUS = 5;
  const SMASH_SOUND = 1400;
  const SMASH_SOUND_RADIUS = 10;
  const SHOUTS = [
    "I'll get you, I'll get you all!",
    "Mudskippers, thousands of them!",
    "I've got a bottle with your name on it!",
    "They're coming out of the walls!",
    "The horror...The horror...",
    "Take this!",
  ];
  /** How long the forlorn boot keeps him turned to its giver. */
  const BOOT_THANKS_TICKS = 8;

  /** Captured expressions for the lines that come from the generated transcript. */
  const TRANSCRIPT_EXPRESSIONS = new Map([
    ["Are you all right? You seem a little...incoherent.", 554],
    ["Inc'hearnt? Inc'herant! You...you...with yer fancy book- lernin' words. You'd be more than inc'herant if youd seen...", 616],
    ["(Dramatic pause)", 614],
    ["THEM!", 588],
    ["Hey, Skippy.", 567],
    ["Hey you!", 567],
    ["How do I annoy the Mogres again?", 554],
    ["Go south to Mudskipper Point and lob a Fishing Explosive into the sea. You can grab them from the Slayer masters.", 590],
    ["Thanks! So, what are you going to do now?", 588],
    ["Well, I was planning on continuing my hobby of wandering up and down this bit of coastline, bellowing random threats and throwing bottles.", 569],
    ["And you?", 567],
    ["I was planning on wandering up and down the landscape, bugging people to see if they had mindblowingly dangerous quests for me to undertake.", 569],
    ["Well, good luck with that!", 567],
    ["You too!", 567],
    ["Weirdo...", 592],
    ["Loony...", 592],
    ["Thanks! Now I have two right boots!", 567],
  ]);

  let quest;
  /** The patrolling NPC and where he is in his routine. */
  let patrol = null;

  const inventory = (player) => player.getInventory();
  const has = (player, itemId) => inventory(player).getAmount(itemId) > 0;

  /** Wiki (Bottomless milk bucket): one filled with hangover cure gives Skippy a single use. */
  function bottomlessCure(player, item) {
    const request = { player, item, type: HANGOVER_CURE, holds: false };
    api.emitCustomEvent?.("bottomless-milk:holds", request);
    return request.holds;
  }

  const hasCure = (player) => has(player, HANGOVER_CURE) || bottomlessCure(player);

  /** The chathead for the form the player sees. */
  function headFor(player) {
    return [DRUNK, DAMP, HUNGOVER, SOBER][quest.getStage(player)] ?? SOBER;
  }

  /** Plays raw transcript-format steps through the shared NPC dialogue runtime. */
  function play(player, steps, npc = null) {
    const { startDialogue } = require("../../npcs/NpcDialogues.plugin.js");
    const npcId = headFor(player);
    const definition = NpcDefinition.forId(npcId);
    const event = { player, npcId, npc, definition };
    const context = {
      player,
      npc,
      npcId,
      definition,
      pages: [{ page: PAGE, variants: [VARIANT_BEFORE] }],
    };
    startDialogue(api, event, steps, {}, context);
  }

  function playVariant(player, variant, npc = null) {
    return startTranscript(api, player, headFor(player), PAGE, variant, undefined, npc);
  }

  /** Plague City teaches the cure when Bravek asks for one. */
  function knowsHangoverCureRecipe(player) {
    const request = { player, key: PLAGUE_CITY_KEY, stage: 0 };
    api.emitCustomEvent("quest:get-stage", request);
    return Number(request.stage) >= PLAGUE_CITY_HANGOVER_CURE_STAGE;
  }

  // ---- Transcript sections -------------------------------------------------

  // A line's `expression` is the captured chathead animation; `head` the captured form.
  const you = (player, expression) => ({ player, expression });
  const skippy = (head) => (npc, expression) => ({ npc, head, expression });
  const drunk = skippy(DRUNK);
  const damp = skippy(DAMP);
  const hungover = skippy(HUNGOVER);
  const sober = skippy(SOBER);

  /** "Using a bucket of water on Skippy to sober him up". `toss` throws the water after that line. */
  const waterTalk = (selection) => [
    you("Hey, Skippy!", 567),
    { ...drunk("What?", 554), toss: true, selection },
    damp("Ahhhhhhhhhhgh! That's cold! Are you trying to kill me?", 614),
    you("Nope, just sober you up. Memory coming back yet?", 567),
    damp("No. But I could do with a bowl of tea to warm myself up a bit. Go grab me one and we'll talk.", 615),
    you("Any particular type of tea?", 588),
    damp("Nettle for preference. Just make sure it's hot.", 588),
    damp("And don't throw it at me!", 614),
    you("What's your problem? You're all clean now.", 554),
  ];

  /** Talk-to while he waits for his tea, up to where the player answers him. */
  const DAMP_GREETING = [
    you("Hey, Skippy!", 614),
    damp("Gaah! Don't drench me again!", 588),
    you("Hey! I only did that once! Try not to be such a big baby!", 615),
    damp("So what are you here for then?", 554),
  ];

  /** "Talking to him before obtaining nettle tea". */
  const AFTER_WATER_TALK = [
    ...DAMP_GREETING,
    { player: "No real reason. I just thought I would check up on you is all." },
    { npc: "Well, I'm still wet, still cold and still waiting on that nettle tea.", head: DAMP },
  ];

  /** "Giving Skippy nettle tea" and its hangover-cure recipe branch. */
  function teaTalk(player, selection) {
    return [
      you("I've come to give you your tea.", 588),
      damp("Excellent! I was thinking I was going to freeze out here!", 568),
      { type: "message", text: "Skippy drinks the tea and clutches his forehead in pain.", id: MESSAGE_TEA_DRUNK, selection },
      { type: "action", id: ACTION_DRINK_TEA, selection },
      hungover("Ohhhhh...", 610),
      you("What? What's wrong?", 554),
      hungover("Not so loud...I think I have a hangover...", 610),
      you("Great...Well, I doubt you can remember anything through a hangover. What a waste of nettle tea...", 589),
      hungover("Hey! A little sympathy here?", 614),
      hungover("Owwowwoww... must remember not to shout...", 610),
      hungover("Look, I do know a hangover cure. If you can get me a bucket of the stuff I think I'll be ok.", 611),
      ...teaRecipeSteps(player),
    ];
  }

  /** The recipe asks for Plague City's version once the player has learned it. */
  function teaRecipeSteps(player) {
    if (knowsHangoverCureRecipe(player)) {
      return [
        you("Wait... is this cure a bucket of chocolate milk and snape grass?", 555),
        hungover("Yes! That's the stuff!", 567),
        you("Ahhh. Yes, I've made some of that stuff before. I should be able to get you some, no problem.", 589),
      ];
    }
    const says = (npc) => ({ npc, head: HUNGOVER });
    return [
      { player: "So what is it you need?" },
      says("A bucket of milk with chocolate ground into it, with a handful of snape grass thrown in on top."),
      { player: "What? Run that past me again?" },
      says("Take a bucket of milk, a bar of chocolate and some snape grass."),
      says("Grind the chocolate with a mortar and pestle."),
      says("Add the chocolate powder to the milk, then add the snape grass."),
      says("Then bring it here and I will drink it."),
      says("The end, and we all live happily ever after. Got it?"),
    ];
  }

  /** Talk-to with a hangover, up to "What is it anyway?". */
  const HANGOVER_GREETING = [
    you("Hey, Skippy!", 567),
    hungover("Egad! Don't you know not to shout around a guy with a hangover?", 615),
    hungover("Ahhhhhg...No more shouting for me...", 610),
  ];
  const WHAT_IS_IT = hungover("What is it anyway?", 610);

  /** "Talking to him before obtaining hangover cure". */
  function beforeCureTalk() {
    const says = (npc) => ({ npc, head: HUNGOVER });
    return [
      ...HANGOVER_GREETING,
      WHAT_IS_IT,
      { player: "I just came back to ask you something." },
      says("What?"),
      {
        type: "choice",
        options: [
          {
            text: "How do I make that hangover cure again?",
            steps: [
              { player: "How do I make that hangover cure again?" },
              says("Give me strength...Here's what you do. Pay attention!"),
              says("You take a bucket of milk, a bar of chocolate and some snape grass."),
              says("Grind the chocolate with a pestle and mortar."),
              says("Add the chocolate powder to the milk, then add the snape grass."),
              says("Then bring it here and I will drink it."),
              says("Are you likely to remember that or should I go get some crayons and draw you a picture?"),
              { player: "Hey! I remember it now, ok! See you in a bit." },
            ],
          },
          {
            text: "Why do they call you 'Skippy'?",
            steps: [
              { player: "Why do they call you Skippy?" },
              says("I think it may have something to do with my near- constant raving about mudskippers."),
              says("That or it's something to do with that time with the dress and the field full of daisies..."),
            ],
          },
        ],
      },
    ];
  }

  /** "Bringing him the hangover cure", from the hand-over. */
  const CURE_TALK = [
    you("Well Skippy, you will no doubt be glad to hear that I got you your hangover cure!", 568),
    hungover("Gimme!", 567),
    { type: "message", text: "Skippy chugs the hangover cure... very impressive.", id: MESSAGE_CURE_DRUNK },
    sober("Ahhhhhhhhhhhhhhh...", 567),
    sober("Much better...", 567),
    you("Feeling better?", 554),
    sober("Considerably.", 567),
    you("Then tell me where the mudskippers are!", 554),
    sober("I wish you wouldn't go looking for them. Those vicious killers will tear you apart.", 611),
    sober("It's all becoming clear to me now...", 610),
    sober("I was fishing using a Fishing Explosive...", 610),
    you("A Fishing Explosive?", 554),
    sober("Well, Slayer Masters sell these highly volatile potions for killing underwater creatures.", 589),
    sober("If you don't feel like lobbing a net about all day you can use them to fish with...", 593),
    sober("But this time I was startled by what I thought was a giant mudskipper.", 611),
    sober("What it was, infact, was a...", 610),
    sober("Dramatic Pause...", 588),
    sober("A Mogre!", 596),
    you("What exactly is a Mogre?", 554),
    sober("A Mogre is a type of Ogre that spends most of its time underwater.", 611),
    sober("They hunt giant mudskippers by wearing their skins and swimming close until they can attack them.", 611),
    sober("When I used the Fishing Explosive I scared off all the fish, and so the Mogre got out of the water to express its extreme displeasure.", 612),
    sober("With an iron mace.", 610),
    you("I take it the head injury is responsible for the staggering and yelling?", 555),
    sober("No, no.", 567),
    sober("My addiction to almost-lethal alcohol did that.", 567),
    sober("But if you are set on finding these Mogres just head south from here until you find Mudskipper Point.", 611),
    you("The mudskipper-eating monsters are to be found at Mudskipper point?", 589),
    you("Shock!", 571),
    you("Thanks. I'll be careful.", 588),
  ];

  // ---- State changes -------------------------------------------------------

  /** Ends a conversation whose item or stage is gone. */
  function abandon(player) {
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
  }

  // Talk-to and Sober-up have no selected item. A direct use keeps the clicked
  // item through the dialogue, even when another copy sits in an earlier slot.
  function stillHeld(player, id, selection) {
    if (!selection) return has(player, id);
    const item = inventory(player).get(selection.slot);
    return item === selection.item && item?.getId() === id && item.getAmount() > 0;
  }

  function takeOne(player, id, selection) {
    if (!stillHeld(player, id, selection)) return false;
    if (selection) inventory(player).deleteAtSlot(selection.slot, 1);
    else inventory(player).deleteNumber(id, 1);
    return true;
  }

  /** The water goes over him: the miniquest starts. */
  function throwWater(player, npc, selection) {
    if (quest.getStage(player) !== 0 || !takeOne(player, BUCKET_OF_WATER, selection)) return abandon(player);
    const { Animation, Graphic, Sounds } = api.core;
    inventory(player).adds(BUCKET, 1);
    quest.setStage(player, STAGE_STARTED);
    player.performAnimation(new Animation(TOSS_ANIMATION, TOSS_ANIMATION_DELAY));
    if (!npc) return;
    const at = npc.getLocation();
    player.setPositionToFace(at);
    npc.performGraphic(Graphic.atHeight(SPLASH_GRAPHIC, SPLASH_GRAPHIC_HEIGHT, SPLASH_GRAPHIC_DELAY));
    Sounds.playAreaSound({
      soundId: SPLASH_SOUND, x: at.getX(), y: at.getY(), level: at.getZ(),
      delay: SPLASH_SOUND_DELAY, radius: SPLASH_SOUND_RADIUS, source: npc,
    });
  }

  /** The cure leaves the pack and the miniquest is done, as live does, with nothing but the varbit. */
  function drinkCure(player, selection) {
    if (quest.getStage(player) !== STAGE_HANGOVER) return false;
    if (selection ? selection.item.getId() === BOTTOMLESS_MILK_BUCKET : !has(player, HANGOVER_CURE)) {
      const request = { player, item: selection?.item, type: HANGOVER_CURE, spent: false };
      api.emitCustomEvent("bottomless-milk:spend", request);
      if (!request.spent) return false;
    } else if (!takeOne(player, HANGOVER_CURE, selection)) {
      return false;
    }
    quest.complete(player, { scroll: false, announce: false });
    return true;
  }

  // ---- Interactions --------------------------------------------------------

  function talkToSkippy(event) {
    const { player, npc } = event;
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      playVariant(player, VARIANT_AFTER, npc);
    } else if (stage === STAGE_HANGOVER) {
      const talk = hasCure(player)
        ? [...HANGOVER_GREETING, { ...WHAT_IS_IT, takeCure: true }, ...CURE_TALK]
        : beforeCureTalk();
      play(player, talk, npc);
    } else if (stage === STAGE_STARTED) {
      play(player, has(player, NETTLE_TEA) ? [...DAMP_GREETING, ...teaTalk(player)] : AFTER_WATER_TALK, npc);
    } else {
      playVariant(player, VARIANT_BEFORE, npc);
    }
    return true;
  }

  function handleSoberUp(event) {
    const { player, npc } = event;
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      playVariant(player, VARIANT_AFTER_SOBER_UP, npc);
      return true;
    }
    // The wiki has no Sober-Up wording for the damp or hungover forms.
    if (stage !== 0) return true;
    if (!has(player, BUCKET_OF_WATER)) {
      playVariant(player, VARIANT_WITHOUT_BUCKET, npc);
      return true;
    }
    play(
      player,
      [
        you("Well, I could dump this bucket of water over him. That would sober him up a little...", 589),
        {
          type: "choice",
          options: [
            { text: "Throw the water!", steps: [{ type: "action", id: ACTION_CHECK_REACH }, ...waterTalk()] },
            {
              text: "I think I'll leave it for now.",
              steps: [{ player: "I think I'll leave it for now." }],
            },
          ],
        },
      ],
      npc
    );
    return true;
  }

  function giveBoot(player, npc) {
    inventory(player).deleteNumber(FORLORN_BOOT, 1);
    if (npc && patrol?.npc === npc) {
      npc.setPositionToFace(player.getLocation());
      npc.setMobileInteraction(player);
      patrol.thanking = BOOT_THANKS_TICKS;
      npc.getMovementQueue().reset();
    }
    startTranscript(api, player, headFor(player), PAGE, "when-using-a-forlorn-boot-on-skippy", undefined, npc);
  }

  function handleItemOnSkippy(event) {
    const { player, itemId, npcId, definition, target } = event;
    if (!SKIPPY_NPC_IDS.has(npcId) && definition?.getName?.() !== SKIPPY_NAME) return;
    const stage = quest.getStage(player);
    if (itemId === FORLORN_BOOT) {
      event.handled = true;
      giveBoot(player, target);
      return;
    }
    const selection = { item: event.item, slot: event.slot };
    if (!stillHeld(player, itemId, selection)) return;
    if (itemId === BUCKET_OF_WATER && stage === 0) {
      event.handled = true;
      play(player, waterTalk(selection), target);
      return;
    }
    if (itemId === NETTLE_TEA && stage === STAGE_STARTED) {
      event.handled = true;
      play(player, teaTalk(player, selection), target);
      return;
    }
    if ((itemId === HANGOVER_CURE || (itemId === BOTTOMLESS_MILK_BUCKET && bottomlessCure(player, selection.item))) && stage === STAGE_HANGOVER) {
      event.handled = true;
      if (drinkCure(player, selection)) play(player, CURE_TALK, target);
    }
  }

  function handleDialogueLine(request) {
    const { player, step } = request;
    if (!step || !SKIPPY_NPC_IDS.has(request.npcId)) return;
    if (step.head !== undefined) request.speakerId = step.head;
    const captured = step.expression ?? TRANSCRIPT_EXPRESSIONS.get(request.text);
    if (captured !== undefined) request.expression = captured;
    if (step.toss) {
      request.after = () => throwWater(player, request.npc, step.selection);
      request.pauseTicks = SPLASH_PAUSE_TICKS;
    }
    if (step.takeCure) request.after = () => { if (!drinkCure(player)) abandon(player); };
  }

  /** Live refuses the water once he has wandered too far from where the player stands. */
  function outOfReach(player, npc) {
    if (!npc) return false;
    const from = player.getLocation();
    const to = npc.getLocation();
    return Math.max(Math.abs(from.getX() - to.getX()), Math.abs(from.getY() - to.getY())) > SOBER_REACH;
  }

  function handleDialogueAction(event) {
    const { player, stepId } = event;
    if (stepId === ACTION_CHECK_REACH) {
      if (!outOfReach(player, event.npc)) return;
      const { DialogueChainBuilder, StatementDialogue } = api.core;
      const box = new DialogueChainBuilder();
      box.add(new StatementDialogue(0, MOVING_MESSAGE));
      player.getDialogueManager().startDialogues(box);
      return;
    }
    if (stepId === MESSAGE_TEA_DRUNK) {
      const selection = event.step.selection;
      if (quest.getStage(player) !== STAGE_STARTED || !stillHeld(player, NETTLE_TEA, selection)) {
        event.handled = true;
        event.end = true;
        return;
      }
      event.box = { items: [NETTLE_TEA] };
      return;
    }
    if (stepId === ACTION_DRINK_TEA) {
      if (quest.getStage(player) !== STAGE_STARTED || !takeOne(player, NETTLE_TEA, event.step.selection)) {
        return abandon(player);
      }
      quest.setStage(player, STAGE_HANGOVER);
      return;
    }
    if (stepId === MESSAGE_CURE_DRUNK) event.box = { statement: true };
  }

  // ---- Patrol --------------------------------------------------------------

  function startPatrol(npc) {
    if (npc.getId() !== MULTI_SKIPPY) return;
    const at = npc.getLocation();
    const [x, y] = PATROL[0];
    // Only the Skippy on this beach; one summoned elsewhere stays put.
    if (at.getZ() !== 0 || Math.max(Math.abs(at.getX() - x), Math.abs(at.getY() - y)) > SPAWN_SEARCH) return;
    npc.setScriptedMovement(true);
    npc.setFlag(api.core.NPC.IGNORES_CONVERSATION_FLAG);
    // Live walks him over a player standing on his route (rsprox 3299 tick 17429).
    npc.setFlag(api.core.NPC.WALK_THROUGH_ENTITIES_FLAG);
    patrol = { npc, next: 0, clock: 0, pause: 0, thanking: 0 };
  }

  function handleNpcAdded({ npc }) {
    startPatrol(npc);
  }

  /**
   * One tile along the route. A blocked step is tried again. The waits at the ends start once he
   * arrives and run on while he stands `still` for a throw or the boot.
   */
  function walk(state, still) {
    const { npc } = state;
    const at = npc.getLocation();
    const away = ([x, y]) => Math.max(Math.abs(x - at.getX()), Math.abs(y - at.getY()));
    if (away(PATROL[state.next]) === 0) {
      state.pause = PATROL_PAUSES.get(state.next) ?? 0;
      state.next = (state.next + 1) % PATROL.length;
    }
    if (state.pause > 0) {
      state.pause--;
      return;
    }
    if (still) return;
    if (away(PATROL[state.next]) > 1) {
      // Just spawned, or moved off the route: back onto its west end.
      npc.moveTo(new api.core.Location(PATROL[0][0], PATROL[0][1], 0));
      state.next = 0;
      return;
    }
    const [x, y] = PATROL[state.next];
    npc.getMovementQueue().walkStep(x - at.getX(), y - at.getY());
  }

  function throwBottle(npc) {
    const { Animation, Graphic, Location, Projectile, Sounds } = api.core;
    const at = npc.getLocation();
    const sea = new Location(SEA.x, SEA.y, at.getZ());
    const area = npc.getPrivateArea?.() ?? null;
    npc.forceChat(SHOUTS[Math.floor(Math.random() * SHOUTS.length)]);
    npc.performAnimation(new Animation(THROW_ANIMATION));
    npc.performGraphic(Graphic.atHeight(BOTTLE_GRAPHIC, BOTTLE_GRAPHIC_HEIGHT));
    const tiles = Math.max(Math.abs(at.getX() - SEA.x), Math.abs(at.getY() - SEA.y));
    new Projectile(
      at, sea, null, BOTTLE_PROJECTILE, BOTTLE_LAUNCH_DELAY,
      BOTTLE_LAUNCH_DELAY + BOTTLE_CYCLES_PER_TILE * (tiles + 1),
      BOTTLE_START_HEIGHT, BOTTLE_END_HEIGHT, area,
    ).withAngle(BOTTLE_ANGLE).withProgress(BOTTLE_PROGRESS).sendProjectile();
    Sounds.playAreaSound({
      soundId: THROW_SOUND, x: at.getX(), y: at.getY(), level: at.getZ(), radius: THROW_SOUND_RADIUS, source: npc,
    });
  }

  /** One tick of his routine: patrol, and the bottle every THROW_PERIOD ticks. */
  function patrolTick() {
    const state = patrol;
    if (!state || state.npc.isRegistered?.() === false) return;
    const { npc } = state;
    const phase = state.clock % THROW_PERIOD;
    state.clock++;
    if (phase === 0) {
      npc.getMovementQueue().reset();
      npc.faceTile(new api.core.Location(SEA.x, SEA.y, npc.getLocation().getZ()));
    }
    if (phase === THROW_AT) throwBottle(npc);
    // The bottle smashes where it landed as he walks on.
    if (phase === WALK_ON_AT) {
      api.core.Sounds.playAreaSound({
        soundId: SMASH_SOUND, x: SEA.x, y: SEA.y, level: 0, radius: SMASH_SOUND_RADIUS, source: npc,
      });
    }
    const thanking = state.thanking > 0;
    if (thanking && --state.thanking === 0) {
      npc.setMobileInteraction(null);
      npc.setPositionToFace(null);
    }
    walk(state, thanking || phase < WALK_ON_AT);
  }

  function startRoutine() {
    const { Task, TaskManager, World } = api.core;
    if (!patrol) {
      for (const npc of World.getNpcs()) {
        if (npc) startPatrol(npc);
      }
    }
    TaskManager.submit(new (class extends Task {
      constructor() {
        super(1, "skippy:patrol", false);
      }

      execute() {
        patrolTick();
      }
    })());
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I sobered Skippy up with a bucket of water, a bowl of</str>",
        "<str>nettle tea and a hangover cure.</str>",
        "<str>He told me how to chase mogres out of the water with</str>",
        "<str>fishing explosives.</str>",
        "",
        "<col=ff0000>MINIQUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_HANGOVER) {
      return [
        "<str>I gave Skippy the nettle tea, but now he has a hangover.</str>",
        "I should bring him a <col=800000>hangover cure</col>: a bucket of",
        "milk with <col=800000>chocolate dust</col> and <col=800000>snape grass</col>.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "<str>I threw a bucket of water over Skippy to sober him up.</str>",
        "He wants a bowl of <col=800000>nettle tea</col>. Nettles grow south",
        "of the <col=800000>Draynor Village</col> jail and near the",
        "<col=800000>Edgeville</col> yew trees; boil nettle-water on a range",
        "or fire.",
      ];
    }
    return [
      "I can start this miniquest by talking to",
      "<col=800000>Skippy</col> south-east of <col=800000>Rimmington</col>, near the",
      "shores.",
      "",
      "There aren't any requirements to start this miniquest.",
    ];
  }

  quest = registerQuest(api, {
    key: "skippy_and_the_mogres",
    name: "Skippy and the Mogres",
    varpId: VARP_SKIPPY_STATE,
    varbitId: VARBIT_SKIPPY_STATE,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 0,
    otherRewards: ["The ability to slay mogres at 32 Slayer"],
    buildJournal,
  });

  // The cache gives Skippy's variants the option "Talk-To" (capital T), unlike most NPCs.
  api.onNpcInteraction(SKIPPY_NAME, {
    "Talk-to": talkToSkippy,
    "Talk-To": talkToSkippy,
    "Sober-Up": handleSoberUp,
  });
  api.onItemOnNpc(handleItemOnSkippy);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc:added", handleNpcAdded);
  api.onServerStartup(startRoutine);
};
