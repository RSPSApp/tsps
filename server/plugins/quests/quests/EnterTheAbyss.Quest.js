/**
 * Enter the Abyss (miniquest).
 *
 * Speech, chathead animations, boxes, messages and the order of each state change follow
 * six full playthroughs in the local rsprox captures 105527, 105707, 105718, 105910,
 * 105968 and 106125 (Oct-Nov 2026, revisions 241-242). The OSRS Wiki's
 * Transcript:Enter the Abyss supplies the branches none of them took.
 *
 * Varp 492:
 *   0  speak to the Mage of Zamorak in the Wilderness north of Edgeville
 *   1  meet him at the Chaos Temple in south-east Varrock
 *   2  carry the scrying orb into the Rune Essence Mine from three different wizards,
 *      then bring it back (the third reading charges the orb; the stage stays 2)
 *   3  the orb is handed in; the rewards are still to come
 *   4  complete (cache quest DB row 43, column 19)
 * Both mages are cache multi-NPCs on this varp: the Chaos Temple one (3229) is hidden
 * at 0 and the Wilderness one (3228) gains Teleport at 4.
 *
 * The five teleports it records are cache varbits rcu_essencespot_* (2314-2318),
 * which live in varp 491 (abyssal_warp), separate from the miniquest varp; completing
 * also sets rcu_abyssal_warning (626) there. The orb is SCRYING_ORB_2 (5519) empty and
 * SCRYING_ORB (5518) charged; the rewards are 1,000 Runecraft experience, ABYSSAL_BOOK
 * (5520) and SMALL_POUCH (5509). As a miniquest it has no jingle, scroll or
 * "Congratulations" line.
 *
 * The Rune Essence teleports themselves belong to plugins/skills/Runecrafting:
 * its travel emits "teleport:landed" with where the player cast from, which is
 * how a reading is attributed to Aubury, Sedridor, Cromperty, Brimstail or
 * Distentor. The same plugin gates the Abyss teleport on this miniquest.
 */
module.exports = function registerEnterTheAbyssQuest(api) {
  const {
    ActionDialogue,
    DialogueChainBuilder,
    DoubleItemStatementDialogue,
    Item,
    ItemIdentifiers: Items,
    ItemStatementDialogue,
    NpcIdentifiers: Npcs,
    Skill,
    StatementDialogue,
  } = api.core;
  const { openBook, registerQuest, startDialogue, startTranscript } = require("../QuestRuntime");
  const abyssalBook = require("../data/abyssal-book");

  const VARP_ABYSSAL_MINQUEST = 492;
  const STAGE_NOT_STARTED = 0;
  const STAGE_MEET_IN_VARROCK = 1;
  const STAGE_COLLECTING = 2;
  const STAGE_HANDED_IN = 3;
  const STAGE_COMPLETE = 4;

  const ORB_EMPTY = Items.SCRYING_ORB_2; // 5519
  const ORB_FULL = Items.SCRYING_ORB; // 5518
  const ABYSSAL_BOOK = Items.ABYSSAL_BOOK; // 5520
  const SMALL_POUCH = Items.SMALL_POUCH; // 5509
  const RUNECRAFT_XP = 1000;
  const VARBIT_ABYSS_WARNING = 626; // rcu_abyssal_warning, set on completion

  const READINGS_ATTRIBUTE = "enter-the-abyss:readings";
  const OFFER_MADE_ATTRIBUTE = "enter-the-abyss:offer-made";
  const PENDING_REWARDS_ATTRIBUTE = "enter-the-abyss:pending-rewards";
  const HANDED_IN_ATTRIBUTE = "enter-the-abyss:orb-handed-in";

  const MAGE_PAGE = "Mage of Zamorak";
  const WILDERNESS_VARIANT = "standard-dialogue-wilderness";
  const AFTER_VARIANT = "standard-dialogue-after-completing-enter-the-abyss";
  const SELL_OPTION = "Let's see what you're selling.";
  const ABYSS_TOPICS = ["Can you tell me more about the Abyss?", "Can you tell me more about your group?"];
  const NOTHING_OPTION = "Nothing. I'm just looking around.";
  const BE_OFF_OPTION = "I'd better be off.";
  const ORB_HANDED_OVER = "The Mage of Zamorak hands you an orb.";

  // The cache's quest row is "Enter the Abyss"; Rune Mysteries is quest 125.
  const RUNE_MYSTERIES_KEY = "rune_mysteries";

  // Cache NPCs: 2580/2581 and the spawned 3228 are the Wilderness mage;
  // 2582 and the spawned 3229 are the Chaos Temple mage. 7425 is the unrelated
  // Mage of Zamorak at the Ourania Cave and must not be claimed.
  const WILDERNESS_MAGE_IDS = new Set([
    Npcs.MAGE_OF_ZAMORAK, // 2580
    Npcs.MAGE_OF_ZAMORAK_2, // 2581
    3228,
  ]);
  const VARROCK_MAGE_IDS = new Set([
    Npcs.MAGE_OF_ZAMORAK_3, // 2582
    3229,
  ]);
  // Temple of the Eye spawns its own private 2580 at the chapel; the same cache
  // id as the Wilderness mage, so the tiles distinguish the two.
  const WILDERNESS_MAGE_TILE = { x: 3106, y: 3558 };
  const CHAPEL_MAGE_TILE = { x: 3260, y: 3383 };
  const MAGE_TILE_RADIUS = 8;

  // Varbit ids are the cache's rcu_essencespot_* bits (varp 491).
  const ESSENCE_SPOTS = [
    { key: "wizardstower", varbit: 2314, x: 3103, y: 9571, label: "Archmage Sedridor" },
    { key: "aubury", varbit: 2315, x: 3253, y: 3402, label: "Aubury" },
    { key: "cromperty", varbit: 2316, x: 2683, y: 3326, label: "Wizard Cromperty" },
    { key: "brimstail", varbit: 2317, x: 2409, y: 9817, label: "Brimstail" },
    { key: "wizardsguild", varbit: 2318, x: 2594, y: 3089, label: "Wizard Distentor" },
  ];
  const ESSENCE_MINE = { x: 2913, y: 4832 };
  const SOURCE_RADIUS = 8;
  const DESTINATION_RADIUS = 4;

  let quest;

  const inventory = (player) => player.getInventory();
  const has = (player, itemId) => inventory(player).getAmount(itemId) > 0;
  const banked = (player, itemId) => {
    const banks = player.getBanks?.() ?? (player.getBank ? [player.getBank()] : []);
    return banks.some((bank) => Number(bank?.getAmount?.(itemId) ?? 0) > 0);
  };
  const owns = (player, itemId) => has(player, itemId) || banked(player, itemId);

  function questComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function coord(location) {
    if (!location) return null;
    const x = typeof location.getX === "function" ? location.getX() : location.x;
    const y = typeof location.getY === "function" ? location.getY() : location.y;
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  }

  function near(location, point, radius) {
    const at = coord(location);
    return at !== null && Math.abs(at.x - point.x) <= radius && Math.abs(at.y - point.y) <= radius;
  }

  /** `varrock` or `wilderness` for a Mage of Zamorak, by where the NPC stands. */
  function mageKind(event) {
    const at = event?.npc?.getLocation?.() ?? event?.player?.getLocation?.() ?? null;
    if (near(at, CHAPEL_MAGE_TILE, MAGE_TILE_RADIUS)) return "varrock";
    if (near(at, WILDERNESS_MAGE_TILE, MAGE_TILE_RADIUS)) return "wilderness";
    if (VARROCK_MAGE_IDS.has(event?.npcId)) return "varrock";
    if (WILDERNESS_MAGE_IDS.has(event?.npcId)) return "wilderness";
    return null;
  }

  function readings(player) {
    const value = player.getAttribute(READINGS_ATTRIBUTE);
    if (!Array.isArray(value)) return [];
    return ESSENCE_SPOTS.filter((spot) => value.includes(spot.key)).map((spot) => spot.key);
  }

  /** A worn Saradomin or Guthix item stops both mages talking (Wiki). */
  function wornGodItem(player) {
    const items = player.getEquipment?.()?.getItems?.() ?? [];
    for (const item of items) {
      const id = item?.getId?.() ?? -1;
      if (!(id > 0)) continue;
      const name = String(api.core.ItemDefinition?.forId(id)?.getName?.() ?? "");
      if (/saradomin/i.test(name) || /^holy book$/i.test(name) || /^staff of light$/i.test(name)) {
        return "saradomin";
      }
      if (/guthix/i.test(name) || /^book of balance$/i.test(name)) return "guthix";
    }
    return null;
  }

  function showStatement(player, text) {
    player.getDialogueManager().startDialogues(
      new DialogueChainBuilder().add(new StatementDialogue(0, text))
    );
  }

  function showItemStatement(player, itemId, text) {
    player.getDialogueManager().startDialogues(
      new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text))
    );
  }

  function itemName(itemId) {
    return String(api.core.ItemDefinition?.forId(itemId)?.getName?.() ?? "item").toLowerCase();
  }

  function givePendingRewards(player) {
    const pending = Array.isArray(player.getAttribute(PENDING_REWARDS_ATTRIBUTE))
      ? player.getAttribute(PENDING_REWARDS_ATTRIBUTE)
      : [];
    const remaining = [];
    const given = [];
    for (const itemId of pending) {
      if (itemId !== ABYSSAL_BOOK && itemId !== SMALL_POUCH) continue;
      if (inventory(player).getFreeSlots() > 0) {
        inventory(player).adds(itemId, 1);
        given.push(itemId);
      } else {
        remaining.push(itemId);
      }
    }
    player.setAttribute(PENDING_REWARDS_ATTRIBUTE, remaining);
    return { given, remaining };
  }

  function reward(player) {
    player.getSkillManager().addExperiences(Skill.RUNECRAFTING, RUNECRAFT_XP);
    const pending = [];
    for (const itemId of [ABYSSAL_BOOK, SMALL_POUCH]) {
      if (inventory(player).getFreeSlots() > 0) inventory(player).adds(itemId, 1);
      else pending.push(itemId);
    }
    if (pending.length > 0) {
      player.setAttribute(PENDING_REWARDS_ATTRIBUTE, pending);
      player.sendMessage("You do not have enough inventory space for all of the Mage's rewards.");
      player.sendMessage("Speak to the Mage of Zamorak again when you have some free space.");
    }
    player.getPacketSender().sendVarbit(VARBIT_ABYSS_WARNING, 1);
  }

  /** An item box whose Continue goes on to `then`. */
  function showBox(player, box, then) {
    player.getDialogueManager().startDialogues(
      new DialogueChainBuilder().add(box).add(new ActionDialogue(1, { execute: then }))
    );
  }

  /** Turns the carried empty orb into the charged one, in the same slot. */
  function chargeOrb(player) {
    const items = inventory(player).getItems();
    const slot = items.findIndex((item) => item?.getId?.() === ORB_EMPTY);
    if (slot < 0) return false;
    inventory(player).setItem(slot, new Item(ORB_FULL, 1));
    return true;
  }

  function recordReading(player, spot) {
    const current = readings(player);
    if (current.includes(spot.key)) return;
    const next = [...current, spot.key];
    player.setAttribute(READINGS_ATTRIBUTE, next);
    player.getPacketSender().sendVarbit(spot.varbit, 1);
    if (next.length >= 3) {
      player.sendMessage("Your scrying orb has absorbed enough teleportation information.");
      chargeOrb(player);
    }
  }

  function acceptOffer(player) {
    if (owns(player, ORB_EMPTY) || owns(player, ORB_FULL)) {
      if (quest.getStage(player) < STAGE_COLLECTING) quest.setStage(player, STAGE_COLLECTING);
      return;
    }
    if (inventory(player).getFreeSlots() < 1) {
      showStatement(player, "The Mage of Zamorak tries to hand you an orb, but you don't have enough room to take it.");
      return;
    }
    inventory(player).adds(ORB_EMPTY, 1);
    if (quest.getStage(player) < STAGE_COLLECTING) quest.setStage(player, STAGE_COLLECTING);
    showItemStatement(player, ORB_EMPTY, ORB_HANDED_OVER);
  }

  function replaceOrb(player) {
    const itemId = readingCount(player) >= 3 ? ORB_FULL : ORB_EMPTY;
    if (inventory(player).getFreeSlots() < 1) {
      showStatement(player, "You don't have enough room to take another orb.");
      return;
    }
    inventory(player).adds(itemId, 1);
    showItemStatement(player, itemId, ORB_HANDED_OVER);
  }

  function readingCount(player) {
    return readings(player).length;
  }

  // --------------------------------------------------------------------------
  // Dialogue
  // --------------------------------------------------------------------------

  // A line and the chathead animation the captures send with it.
  const npc = (expression, line) => ({ npc: [line], expression });
  const you = (expression, line) => ({ player: [line], expression });

  const GREETING = "You again. Have you managed to use that scrying orb to obtain the information I need?";
  const NOT_YET =
    "You must carry it with you and teleport to the Rune Essence Mine from three different locations. Return to me once you have done so.";

  const ACCEPT_DEAL = [
    npc(589, "Good. Now, all I need from you is the spell that will teleport me to the Rune Essence Mine."),
    you(575, "Err... I don't actually know the spell."),
    npc(575, "What? Then how do you get there."),
    you(589, "Oh, well the people who do know the spell just teleport me there directly."),
    npc(589, "Hmm... I see. That makes this slightly more complex, but no matter. You can still help us."),
    you(554, "How?"),
    npc(590, "I'll give you a scrying orb with a standard cypher spell cast upon it. The orb will absorb mystical energies that it is exposed to."),
    npc(591, "If you teleport to the Rune Essence Mine from three different locations, the orb will absorb the energies of the spell and allow us to reverse-engineer the magic behind it."),
    npc(555, "Do you know of three different people who can teleport you there?"),
    you(575, "Maybe?"),
    npc(589, "Well if not, I'm sure one of those fools in the Order of Wizards can tell you. Now, here's the orb."),
    { exec: (player) => acceptOffer(player) },
  ];

  /** The agreement's follow-up menu, as the transcript and Quest Helper list "Deal." */
  const DEAL_CHOICES = {
    options: [
      { text: "Deal.", expression: 588, next: ACCEPT_DEAL },
      { text: "No deal.", next: [{ npc: ["Fine. I will find another way."] }] },
      { text: "I need to think about it.", next: [{ npc: ["I will be here once you have decided."] }] },
    ],
  };

  const AGREEMENT = [
    { exec: (player) => player.setAttribute(OFFER_MADE_ATTRIBUTE, 1) },
    npc(577, "Alright, if you help us access the Rune Essence Mine, we will share our runecrafting secrets with you in return."),
    DEAL_CHOICES,
  ];

  const STEAL_THEIR_SECRETS = {
    text: "I did it so that I could then steal their secrets.",
    next: [{ npc: ["You did? Perhaps I underestimated you."] }, ...AGREEMENT],
  };
  const PET_RAT = {
    text: "Sorry, I just remembered that I have to take my pet rat for a walk.",
    next: [{ npc: ["What?"] }, { player: ["Yup! Got to go!"] }],
  };

  /** What the mage wants; his question and the answers depend on how the player got here. */
  const offer = (question, answers) => [
    npc(616, "Until recently, our runecrafting secrets allowed us to produce runes at a far superior rate compared to the inept Order of Wizards, but something has changed."),
    npc(615, "From what we can gather, they've somehow rediscovered how to access the lost Rune Essence Mine."),
    you(568, "Ah, well I know all about that. I was actually the one to help them do it!"),
    npc(614, question),
    you(575, "Err..."),
    { options: answers },
  ];

  const OFFER_FOR_A_PRICE = offer("You did what? You helped the Order of Wizards?", [
    { text: "Yes, but I can still help you as well.", expression: 588, next: [
      npc(616, "So you're a mercenary with no allegiance? Not the type I like working with, but if you have knowledge of the Rune Essence Mine, I seemingly have little choice."),
      ...AGREEMENT,
    ] },
    STEAL_THEIR_SECRETS,
    PET_RAT,
  ]);

  const OFFER_TO_A_ZAMORAKIAN = offer("You did what? You helped the Order of Wizards? I thought you claimed to be a servant of Zamorak?", [
    STEAL_THEIR_SECRETS,
    { text: "Okay, fine. I don't really serve Zamorak.", next: [
      { npc: ["Then give me one good reason why I shouldn't have you teleported into the depths of a volcano!"] },
      {
        options: [
          { text: "Because I can still help you.", next: [
            { npc: ["You would help both sides for your own gain? I suppose as a Zamorakian, I can respect that, even if I don't like it."] },
            ...AGREEMENT,
          ] },
          { text: "Alright, I'll leave. Just don't go teleporting me anywhere.", next: [
            { npc: ["Be glad that I am merciful! Now go!"] },
          ] },
        ],
      },
    ] },
    PET_RAT,
  ]);

  const REQUEST_SHARE = [
    npc(578, "Why would I? You are not a member of our institute. How do I know you won't just go and share all of our secrets with those Saradominist fools in the Order of Wizards."),
    {
      options: [
        { text: "Maybe I could make it worth your while?", expression: 554, next: [
          npc(554, "How? What do you have to offer?"),
          you(554, "Well what is it you want?"),
          ...OFFER_FOR_A_PRICE,
        ] },
        { text: "But I'm a loyal servant of Zamorak as well!", next: [
          { npc: ["Even if you speak the truth, it takes more than just being a follower of Zamorak to gain the secrets of the institute. You would need to offer something in return."] },
          { player: ["Like what?"] },
          ...OFFER_TO_A_ZAMORAKIAN,
        ] },
        { text: "You're right. I'm a faithful follower of Saradomin.", next: [
          { npc: ["Then you have no place here! Leave, before I make you!"] },
        ] },
        { text: "Actually, I'm not interested.", next: [
          { npc: ["Then you should be gone, for I am very busy."] },
        ] },
      ],
    },
  ];

  const RUNE_EXPLANATION = [
    npc(575, "Well we craft them of course."),
    you(554, "We?"),
    npc(616, "My associates and I. Despite the best attempts of the Saradominists, there's still more of us around than they'd like."),
    you(555, "I can't imagine they like you crafting runes much. Do they not try and stop you?"),
    npc(606, "Ha! I'm sure they'd love to, but we have methods of runecrafting that they can only dream of!"),
    you(554, "Care to share?"),
    ...REQUEST_SHARE,
  ];

  const VARROCK_INTRO = [
    npc(590, "Ah, you again. The Wilderness is hardly the appropriate place for a conversation now, is it? What was it you wanted?"),
    you(575, "Err... I didn't really want anything."),
    npc(575, "So why did you approach me?"),
    you(575, "I was just wondering what you were doing."),
    npc(575, "I was conducting business."),
    you(575, "What business?"),
    npc(575, "I sell runes."),
    you(575, "In the Wilderness? Why?"),
    npc(617, "Well I can't go doing it in the middle of Varrock, can I? In case you hadn't noticed, I'm a servant of Zamorak. The Saradominists have made sure that people like me are not welcome in these parts."),
    {
      options: [
        { text: "Where do you get your runes from?", expression: 554, next: RUNE_EXPLANATION },
        { text: "Interesting. Thanks for the information." },
      ],
    },
  ];

  const SHORT_OFFER = [
    {
      npc: ["You again. Have you considered my offer? If you help us access the Rune Essence Mine, we will share our runecrafting secrets with you in return."],
    },
    DEAL_CHOICES,
  ];

  const handInSteps = (npcId) => [
    npc(555, GREETING),
    you(588, "Here you go."),
    { exec: (player) => handInOrb(player, npcId) },
  ];

  /** What follows the hand-in box; broken off, it starts again from here. */
  const debriefSteps = (npcId) => [
    npc(588, "Right, let's take a look at this orb..."),
    npc(568, "Yes, this will do nicely. Once again, the Zamorak Magical Institute has overcome the Order of Wizards!"),
    npc(568, "You have done well. Now, time for us to uphold our end of the bargin."),
    npc(591, "The reason we are able to craft so many runes is because we do not visit the runic altars in the traditional way. Instead, we have found a way to teleport to them directly."),
    you(554, "How?"),
    npc(591, "Via another plane known as the Abyss. It is a complex place that cannot be easily explained, but I will share our research notes with you so you may better understand it."),
    you(554, "So can I use the Abyss?"),
    npc(591, "Yes. Visit me in the Wilderness whenever you wish to be teleported there. Just be careful, for it is a dangerous place. Still, I'm sure you'll agree that the risk is worth the reward."),
    you(554, "How is it dangerous?"),
    npc(590, "There are creatures there that will hunt and attack any visitors on sight. The magic we use for teleporting there can also be a bit... unstable."),
    you(554, "What do you mean?"),
    npc(592, "Just don't expect to be using any prayers in there."),
    npc(589, "Anyway, you may also have this pouch as well. I'm sure you will find it useful. Now, we're done here."),
    { exec: (player) => finishQuest(player, npcId) },
  ];

  function handInOrb(player, npcId) {
    if (!has(player, ORB_FULL)) {
      player.getPacketSender().sendInterfaceRemoval();
      return;
    }
    inventory(player).deleteNumber(ORB_FULL, 1);
    player.setAttribute(HANDED_IN_ATTRIBUTE, 1);
    quest.setStage(player, STAGE_HANDED_IN);
    showBox(
      player,
      new ItemStatementDialogue(0, ORB_FULL, "You hand the orb to the Mage of Zamorak."),
      () => startDialogue(api, player, { npcId }, debriefSteps(npcId))
    );
  }

  function finishQuest(player, npcId) {
    // A miniquest: no jingle, scroll or "Congratulations" line.
    if (!quest.complete(player, { scroll: false, announce: false })) return;
    const pending = player.getAttribute(PENDING_REWARDS_ATTRIBUTE);
    if (Array.isArray(pending) && pending.length > 0) {
      offerTopics(player, npcId);
      return;
    }
    showBox(
      player,
      new DoubleItemStatementDialogue(0, ABYSSAL_BOOK, SMALL_POUCH, "The Mage of Zamorak hands you a book and a pouch."),
      () => offerTopics(player, npcId)
    );
  }

  /** The menu after the rewards: his two topics, and "I'd better be off." */
  function offerTopics(player, npcId) {
    startTranscript(api, player, npcId, MAGE_PAGE, AFTER_VARIANT, (steps) => {
      const menu = steps.find((step) => step.type === "choice");
      if (!menu) return null;
      const topics = menu.options.filter((option) => ABYSS_TOPICS.includes(option.text));
      const leave = { text: BE_OFF_OPTION, steps: [{ player: BE_OFF_OPTION }] };
      return [{ ...menu, options: [...topics, leave] }];
    });
  }

  /** "Now, did you want something else?" offers the other topic and "No thanks." */
  function offerOtherTopics(menu) {
    if (menu.via !== "other") return;
    if (!ABYSS_TOPICS.every((topic) => menu.options.some((option) => option.text === topic))) return;
    const noThanks = { text: "No thanks.", steps: [{ player: "No thanks." }, { npc: "Very well." }] };
    const dropped = [menu.chosen, NOTHING_OPTION, BE_OFF_OPTION];
    menu.options = [...menu.options.filter((option) => !dropped.includes(option.text)), noThanks];
  }

  /** The rune shop, as the Wilderness page's own option opens it. */
  function openRuneShop(player, npcId, target) {
    const selling = (steps) =>
      steps.find((step) => step.type === "choice")?.options.find((option) => option.text === SELL_OPTION)?.steps;
    startTranscript(api, player, npcId, MAGE_PAGE, WILDERNESS_VARIANT, selling, target);
  }

  /** Before the miniquest is done the Wilderness mage offers his runes, not the Abyss. */
  const wildernessSteps = (line, expression, npcId, target) => [
    { npc: [line], expression },
    {
      options: [
        { text: SELL_OPTION, echo: false, next: [{ exec: (player) => openRuneShop(player, npcId, target) }] },
        { text: "Alright, I'll go." },
      ],
    },
  ];

  function talkWildernessMage(player, npcId, target) {
    const god = wornGodItem(player);
    if (god === "saradomin") {
      startDialogue(api, player, { npcId }, [{ npc: ["I don't speak to Saradominist filth."] }]);
      return true;
    }
    if (god === "guthix") {
      startDialogue(api, player, { npcId }, [{ npc: ["Pathetic Guthixian... Don't bother me."] }]);
      return true;
    }
    const stage = quest.getStage(player);
    if (stage === STAGE_NOT_STARTED) {
      if (!questComplete(player, RUNE_MYSTERIES_KEY)) return false;
      if (quest.getStage(player) === STAGE_NOT_STARTED) quest.setStage(player, STAGE_MEET_IN_VARROCK);
      startDialogue(api, player, { npcId }, wildernessSteps(
        "If you want to talk, this isn't the place for it. Meet me in Varrock's Chaos Temple, by the rune shop. Unless you're here to buy something?",
        590, npcId, target
      ));
      return true;
    }
    if (stage < STAGE_COMPLETE) {
      startDialogue(api, player, { npcId }, wildernessSteps(
        "I already told you to meet me in Varrock's Chaos Temple, by the rune shop. Unless you're here to buy something?",
        undefined, npcId, target
      ));
      return true;
    }
    // After the miniquest the generic Wilderness page owns the shop and Abyss teleport.
    return false;
  }

  function talkVarrockMage(player, npcId) {
    const god = wornGodItem(player);
    if (god) {
      startDialogue(api, player, { npcId }, [
        { npc: ["How dare you wear such disrespectful attire in this holy place? Remove those immediately if you wish to speak to me."] },
      ]);
      return true;
    }

    migrateReadyStage(player);
    const stage = quest.getStage(player);
    if (stage === STAGE_NOT_STARTED) {
      startDialogue(api, player, { npcId }, [
        { npc: ["Ah, you again. What do you want?"] },
        { player: ["Nothing. I'm just looking around."] },
        { npc: ["Very well."] },
      ]);
      return true;
    }

    if (stage === STAGE_MEET_IN_VARROCK) {
      if (!questComplete(player, RUNE_MYSTERIES_KEY)) {
        startDialogue(api, player, { npcId }, [
          { npc: ["Ah, you again. What do you want?"] },
          { player: ["Nothing. I'm just looking around."] },
          { npc: ["Very well."] },
        ]);
        return true;
      }
      if (player.getAttribute(OFFER_MADE_ATTRIBUTE)) {
        startDialogue(api, player, { npcId }, SHORT_OFFER);
      } else {
        startDialogue(api, player, { npcId }, VARROCK_INTRO);
      }
      return true;
    }

    if (stage === STAGE_COLLECTING) {
      if (has(player, ORB_EMPTY) && readingCount(player) >= 3) chargeOrb(player);
      if (has(player, ORB_FULL)) {
        startDialogue(api, player, { npcId }, handInSteps(npcId));
        return true;
      }
      if (has(player, ORB_EMPTY)) {
        startDialogue(api, player, { npcId }, [
          npc(555, GREETING),
          { player: ["Not yet."] },
          { npc: [NOT_YET] },
        ]);
        return true;
      }
      if (banked(player, ORB_FULL) || banked(player, ORB_EMPTY)) {
        startDialogue(api, player, { npcId }, [
          npc(555, GREETING),
          { player: [banked(player, ORB_FULL) ? "Yes, but it's in my bank." : "It's in my bank."] },
          { npc: ["Well it is of no use there. Bring it to me."] },
        ]);
        return true;
      }
      startDialogue(api, player, { npcId }, [
        npc(555, GREETING),
        { player: ["I lost it. Could I have another?"] },
        { npc: ["Fool! Take this, and don't lose it this time!"] },
        { exec: (who) => replaceOrb(who) },
      ]);
      return true;
    }

    if (stage === STAGE_HANDED_IN) {
      startDialogue(api, player, { npcId }, debriefSteps(npcId));
      return true;
    }

    // Completed: quietly hand over any reward the player had no room for.
    const pending = player.getAttribute(PENDING_REWARDS_ATTRIBUTE);
    if (Array.isArray(pending) && pending.length > 0) {
      startDialogue(api, player, { npcId }, [
        { npc: ["Ah, you again. I believe I still have something for you."] },
        {
          exec: (who) => {
            const { given, remaining } = givePendingRewards(who);
            for (const itemId of given) who.sendMessage(`The Mage of Zamorak hands you the ${itemName(itemId)}.`);
            if (remaining.length > 0) who.sendMessage("You still don't have enough room for the rest. Come back when you do.");
          },
        },
      ]);
      return true;
    }
    return false;
  }

  function talkToMage(event) {
    const { player, npcId } = event;
    const kind = mageKind(event);
    if (kind === "wilderness") return talkWildernessMage(player, npcId, event.npc);
    if (kind === "varrock") return talkVarrockMage(player, npcId);
    return false;
  }

  // The generic picker takes the first "standard" variant for every Mage of
  // Zamorak, which is the Wilderness page. The Chaos Temple mage needs the
  // post-miniquest branch once there is nothing left for this plugin to say.
  function selectVariant({ npcId, player, npc }) {
    if (quest.isComplete(player) && mageKind({ npcId, player, npc }) === "varrock") {
      return { page: MAGE_PAGE, variant: AFTER_VARIANT };
    }
    return null;
  }

  function handleTeleportLanded(event) {
    const { player } = event;
    if (!player || player.isPlayerBot?.() || event.fromInstance) return;
    if (quest.getStage(player) !== STAGE_COLLECTING) return;
    if (!inventory(player).contains(ORB_EMPTY)) return;
    if (!near(event.to, ESSENCE_MINE, DESTINATION_RADIUS)) return;
    const spot = ESSENCE_SPOTS.find((candidate) => near(event.from, candidate, SOURCE_RADIUS));
    if (!spot) return;
    recordReading(player, spot);
  }

  /** Saves from before the hand-in had its own stage used 3 for a charged orb still to be returned. */
  function migrateReadyStage(player) {
    if (quest.getStage(player) === STAGE_HANDED_IN && !player.getAttribute(HANDED_IN_ATTRIBUTE)) {
      quest.setStage(player, STAGE_COLLECTING);
    }
  }

  function restoreReadings({ player }) {
    migrateReadyStage(player);
    const known = new Set(readings(player));
    for (const spot of ESSENCE_SPOTS) {
      player.getPacketSender().sendVarbit(spot.varbit, known.has(spot.key) ? 1 : 0);
    }
    player.getPacketSender().sendVarbit(VARBIT_ABYSS_WARNING, quest.isComplete(player) ? 1 : 0);
    if (quest.getStage(player) === STAGE_COLLECTING && readingCount(player) >= 3) chargeOrb(player);
  }

  /** ::quest reset: the next run starts with no readings, offer or owed rewards. */
  function resetProgress(player) {
    player.setAttribute(READINGS_ATTRIBUTE, []);
    player.setAttribute(OFFER_MADE_ATTRIBUTE, 0);
    player.setAttribute(PENDING_REWARDS_ATTRIBUTE, []);
    player.setAttribute(HANDED_IN_ATTRIBUTE, 0);
    for (const spot of ESSENCE_SPOTS) player.getPacketSender().sendVarbit(spot.varbit, 0);
    player.getPacketSender().sendVarbit(VARBIT_ABYSS_WARNING, 0);
  }

  function readAbyssalBook(event) {
    if (event.itemId !== ABYSSAL_BOOK && event.itemId !== Items.ABYSSAL_BOOK_2) return false;
    openBook(event.player, abyssalBook.title, abyssalBook.pages);
    return true;
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I helped the Zamorak Magical Institute access the</str>",
        "<str>Rune Essence Mine.</str>",
        "<str>In return, I can now enter the Abyss.</str>",
        "",
        "<col=ff0000>MINIQUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_HANDED_IN) {
      return [
        "<str>I gave the charged scrying orb to the Mage of Zamorak.</str>",
        "",
        "I should speak to the <col=800000>Mage of Zamorak</col> in",
        "south-east <col=800000>Varrock</col> again.",
      ];
    }
    if (stage >= STAGE_COLLECTING && readingCount(player) >= 3) {
      return [
        "<str>I have filled the scrying orb with the magic of three</str>",
        "<str>different teleports.</str>",
        "",
        "I should return the <col=800000>scrying orb</col> to the",
        "<col=800000>Mage of Zamorak</col> in south-east <col=800000>Varrock</col>.",
      ];
    }
    if (stage >= STAGE_COLLECTING) {
      const taken = readingCount(player);
      return [
        `I have taken the scrying orb to ${taken} of the three`,
        "locations the Mage of Zamorak needs.",
        "",
        "I should carry it to the <col=800000>Rune Essence Mine</col>",
        "from three different wizards, then return it to the",
        "<col=800000>Mage of Zamorak</col> in south-east <col=800000>Varrock</col>.",
      ];
    }
    if (stage >= STAGE_MEET_IN_VARROCK) {
      return [
        "<str>The Mage of Zamorak asked me to meet him at the</str>",
        "<str>Chaos Temple in south-east Varrock.</str>",
      ];
    }
    return [
      "I can start this miniquest by speaking to the",
      "<col=800000>Mage of Zamorak</col> in the <col=800000>Wilderness</col>",
      "north of <col=800000>Edgeville</col>.",
      "",
      "I must have completed <col=800000>Rune Mysteries</col>.",
    ];
  }

  api.persistAttribute(READINGS_ATTRIBUTE, []);
  api.persistAttribute(OFFER_MADE_ATTRIBUTE, 0);
  api.persistAttribute(PENDING_REWARDS_ATTRIBUTE, []);
  api.persistAttribute(HANDED_IN_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    key: "enter_the_abyss",
    name: "Enter the Abyss",
    varpId: VARP_ABYSSAL_MINQUEST,
    startedValue: STAGE_MEET_IN_VARROCK,
    completionValue: STAGE_COMPLETE,
    questPoints: 0,
    xpRewards: [{ skillId: Skill.RUNECRAFTING.getIndex(), amount: RUNECRAFT_XP, label: "Runecraft" }],
    scrollItemId: SMALL_POUCH,
    otherRewards: ["Abyssal book", "Small pouch", "Ability to enter the Abyss"],
    buildJournal,
    onReward: reward,
  });
  quest.onReset = resetProgress;

  api.onNpcInteraction("Mage of Zamorak", { "Talk-to": talkToMage });
  api.onNpcDialogueVariant(selectVariant);
  api.onCustomEvent("npc-dialogue:menu", offerOtherTopics);
  api.onCustomEvent("teleport:landed", handleTeleportLanded);
  api.onPlayerLogin(restoreReadings);
  api.onItemAction("Abyssal book", { Read: readAbyssalBook });
};
