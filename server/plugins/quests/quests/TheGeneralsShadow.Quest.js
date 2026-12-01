/**
 * The General's Shadow (miniquest, members).
 *
 * Wiki: https://oldschool.runescape.wiki/w/The_General%27s_Shadow
 *       https://oldschool.runescape.wiki/w/Transcript:The_General%27s_Shadow
 *
 * The ghost of General Khazard, in the woods south of Rellekka, takes on a player who walks the
 * Shadow Realm (all six ghostly robes, a ghostspeak amulet and a ring of visibility): a note from
 * the Sin Seer, a message for four shadow scouts and their answer back, then a severed leg as the
 * "key" to a reward that is really Bouncer's ghost (Bouncer.TheGeneralsShadow.js).
 *
 * Cache: quest row `miniquest_generalsshadow` (59). Progress is varp 976 `shadow_maj`: varbit 3330
 * `shadow_maj_main` (5 started, 10 note handed in, 15 message given, 20 scouts' answer, 25 leg,
 * 30 complete), 3331-3334 one bit a scout, 3335 `shadow_maj_seer` (1 has the note, 2 handed in),
 * 3336 `shadow_maj_seer_choice` (2 bribe; 1 taken for plead). Khazard (6129) shows through bit 14,
 * the scouts (6130-6133) through `shadow_realm_visibility`; RingOfVisibility.plugin.js sets both.
 * Every stage, bit and its tick is from rsprox 1694 (rev 226), the only local capture.
 *
 * Words are the imported "The General's Shadow" and "Ghost (The General's Shadow)" transcripts.
 *
 * Not recorded or written anywhere, so ours: the line for an unmet requirement, a scout before the
 * message or one asked again while others are still missing, and the crack before the leg is given.
 */
module.exports = function registerTheGeneralsShadowQuest(api) {
  const { ItemIdentifiers: I, Equipment, Skill } = api.core;
  const { registerQuest, startTranscript, loadTranscripts, giveReward } = require("../QuestRuntime");
  const { createBouncerFight } = require("../generalsshadow/Bouncer.TheGeneralsShadow");

  const PAGE = "The General's Shadow";
  const GHOST_PAGE = "Ghost (The General's Shadow)";
  const VARP = 976;
  const VARBIT_MAIN = 3330;
  const VARBIT_FIRST_SCOUT = 3331;
  const VARBIT_SEER = 3335;
  const VARBIT_SEER_CHOICE = 3336;
  const STAGE = { STARTED: 5, NOTE_IN: 10, MESSAGE: 15, ANSWER: 20, LEG: 25, COMPLETE: 30 };
  const SEER = { NOTE: 1, HANDED_IN: 2 };
  const CHOICE = { PLEAD: 1, BRIBE: 2 };

  const SCOUTS_ATTRIBUTE = "generals-shadow:scouts";
  const SEER_ATTRIBUTE = "generals-shadow:seer";
  const SEER_CHOICE_ATTRIBUTE = "generals-shadow:seer-choice";
  const ALL_SCOUTS = 0b1111;

  const SIN_SEER_FEE = 40;
  const SLAYER_XP = 2000;

  /** Spawned ids: the nameless multis the world holds (SOTN spawns its own Khazard, 3510). */
  const KHAZARD_SPAWN = 6129;
  const SIN_SEER = 3515;
  const GHOST = 3516;
  const KHAZARD = 3510;

  /** In shadow_maj_scout1-4 order. `ask` is the player's line after which the scout counts as found. */
  const SCOUTS = [
    { spawn: 6130, variant: "the-four-scouts-scout-east-of-tai-bwo-wannai", ask: "So, how's your mission going?" },
    { spawn: 6131, variant: "the-four-scouts-scout-south-of-the-tree-gnome-stronghold",
      ask: "Discovered anything interesting on your travels?" },
    { spawn: 6132, variant: "the-four-scouts-scout-near-falador", ask: "So how's your mission going. Enjoying the Draynor woods?" },
    { spawn: 6133, variant: "the-four-scouts-scout-at-the-shantay-pass",
      ask: "So what have you discovered on your travels through the desert?" },
  ];
  const SCOUT_BY_SPAWN = new Map(SCOUTS.map((scout, index) => [scout.spawn, index]));

  const ROBES = [I.GHOSTLY_HOOD, I.GHOSTLY_CLOAK, I.GHOSTLY_ROBE, I.GHOSTLY_ROBE_2, I.GHOSTLY_GLOVES, I.GHOSTLY_BOOTS];
  const GHOSTSPEAK = new Set([I.GHOSTSPEAK_AMULET, I.GHOSTSPEAK_AMULET_2]);
  const MORYTANIA_LEGS_2_UP = new Set([I.MORYTANIA_LEGS_2, I.MORYTANIA_LEGS_3, I.MORYTANIA_LEGS_4]);

  const LINE = {
    START: "Go and see her, return with her report and I will see if I have use for you. You will be well rewarded.",
    BRIBE: "He'll know it's a lie. But I do need the cash, so I'll do it. Gimme 40 gold coins and you'll be as trustworthy as a newborn.",
    PLEAD: "Fine, give me 40 gold coins and I'll take a look at your sins.",
    NOTE_READ: "The note says you have committed many sins and atrocities in your life. I'm impressed; I will use you.",
    BRIEFING: "It has been a long time since I have left my home in the south. I have lost track of what is going on in the world, but now it is imperative that I know.",
    TRUST_ME: "You can trust me to do it, sir!",
    ANSWER: "I have nothing to rip, but the message is 'We of the blood are still loyal. Pavlov is the messenger.'",
    NOTE_AGAIN: "Here ya go. Take more care of it this time.",
    SWORD_AGAIN: "Ah, so that is why you return. I can assist you in that and give you another.",
  };
  const MESSAGE = {
    NOTE: "You receive a note from the Sin Seer.",
    LEG: "The General hands you a severed leg.",
    BAD_FEELING: "You have a bad feeling about crawling into the next cavern.",
    OPAQUE: "They object to your opaque clothes.",
  };

  const NOTE = I.SIN_SEERS_NOTE;
  const LEG = I.SEVERED_LEG;
  const SWORD = I.SHADOW_SWORD;

  let quest;
  let fight;

  const stageOf = (player) => quest.getStage(player);
  const scoutsOf = (player) => Number(player.getAttribute(SCOUTS_ATTRIBUTE)) || 0;
  const seerOf = (player) => Number(player.getAttribute(SEER_ATTRIBUTE)) || 0;
  const worn = (player, slot) => Number(player.getEquipment().get(slot)?.getId?.());
  const wearsRobes = (player) => ROBES.every((id) => player.getEquipment().contains(id));
  const wearsGhostspeak = (player) => GHOSTSPEAK.has(worn(player, Equipment.AMULET_SLOT));
  const carries = (player, id) => player.getInventory().contains(id);
  const owns = (player, id) => carries(player, id) || player.getEquipment().contains(id)
    || player.getBanks?.().some((bank) => bank?.contains?.(id)) === true;

  function completed(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function meetsRequirements(player) {
    return completed(player, "fight_arena") && completed(player, "curse_of_the_empty_lord");
  }

  function sendNativeState(player) {
    const sender = player.getPacketSender();
    const found = scoutsOf(player);
    SCOUTS.forEach((_, index) => sender.sendVarbit(VARBIT_FIRST_SCOUT + index, (found >> index) & 1));
    sender.sendVarbit(VARBIT_SEER, seerOf(player));
    sender.sendVarbit(VARBIT_SEER_CHOICE, Number(player.getAttribute(SEER_CHOICE_ATTRIBUTE)) || 0);
  }

  function setSeer(player, value) {
    player.setAttribute(SEER_ATTRIBUTE, value);
    sendNativeState(player);
  }

  function foundScout(player, index) {
    if (stageOf(player) !== STAGE.MESSAGE) return;
    player.setAttribute(SCOUTS_ATTRIBUTE, scoutsOf(player) | (1 << index));
    sendNativeState(player);
  }

  function advance(player, from, to) {
    if (stageOf(player) === from) quest.setStage(player, to);
  }

  function play(player, npc, npcId, variant, select, page = PAGE) {
    return startTranscript(api, player, npcId, page, variant, select, npc);
  }

  /** The steps from the first one `matches`, or all of them. */
  const from = (matches) => (steps) => steps.slice(Math.max(0, steps.findIndex(matches)));

  function talkToKhazard({ player, npc, npcId }) {
    if (npc.getId() !== KHAZARD_SPAWN) return false;
    const stage = stageOf(player);
    // The opening variant's own two checks turn away a player without the amulet or the robes.
    if (!wearsGhostspeak(player) || !wearsRobes(player)) return play(player, npc, npcId, "starting-the-miniquest");
    if (stage >= STAGE.COMPLETE) return play(player, npc, npcId, "talking-to-khazard-after-killing-bouncer-s-ghost");
    if (stage >= STAGE.LEG) return play(player, npc, npcId, "talking-to-khazard-again");
    if (stage >= STAGE.ANSWER) return play(player, npc, npcId, "talking-to-khazard-after-finding-all-of-the-scouts");
    if (stage >= STAGE.MESSAGE) return play(player, npc, npcId, "returning-to-khazard-speaking-to-khazard-again");
    if (stage >= STAGE.NOTE_IN) {
      return play(player, npc, npcId, "returning-to-khazard", from((step) => step.text === LINE.BRIEFING));
    }
    if (stage >= STAGE.STARTED) {
      return play(player, npc, npcId, seerOf(player) === SEER.NOTE
        ? "returning-to-khazard" : "starting-the-miniquest-talking-to-khazard-again");
    }
    if (!meetsRequirements(player)) {
      player.sendMessage("You need to have completed Fight Arena and Curse of the Empty Lord first.");
      return true;
    }
    return play(player, npc, npcId, "starting-the-miniquest");
  }

  /** Her own line outside the miniquest ("Augh! Your sins!") is the default dialogue's. */
  function talkToSinSeer({ player, npc, npcId }) {
    if (stageOf(player) !== STAGE.STARTED) return false;
    if (seerOf(player) !== SEER.NOTE) return play(player, npc, npcId, "talking-to-sin-seer");
    return play(player, npc, npcId, "talking-to-sin-seer-talking-to-the-sin-seer-after-getting-the-note", noteMenu);
  }

  /**
   * The page writes "I lost the note.", its two conditions and "Yes, I should get to that." at one
   * bullet depth, so the export holds two one-option menus. They are one menu.
   */
  function noteMenu(steps) {
    const [lost, stay] = steps.filter((step) => step.type === "choice").map((step) => step.options[0]);
    const replies = steps.filter((step) => step.type === "condition");
    if (!lost || !stay || replies.length === 0) return steps;
    return [
      ...steps.slice(0, steps.findIndex((step) => step.type === "choice")),
      { type: "choice", options: [
        { text: lost.text, steps: [{ player: lost.text }, ...replies] },
        { text: stay.text, steps: [{ player: stay.text }] },
      ] },
    ];
  }

  function talkToScout(event) {
    const { player, npc, npcId } = event;
    const index = SCOUT_BY_SPAWN.get(npc.getId());
    if (index === undefined) return false;
    if (!wearsGhostspeak(player)) {
      return play(player, npc, npcId, "dialogue-without-a-ghostspeak-amulet-equipped", undefined, GHOST_PAGE);
    }
    const unready = "the-four-scouts-talking-to-a-scout-without-ghostly-robes";
    if (!wearsRobes(player)) return play(player, npc, npcId, unready);
    const stage = stageOf(player);
    if (stage >= STAGE.COMPLETE) {
      return play(player, npc, npcId, "talking-to-khazard-after-killing-bouncer-s-ghost-talking-to-a-scout-after-killing-bouncer-s-ghost");
    }
    if (stage >= STAGE.LEG) {
      return play(player, npc, npcId, "talking-to-khazard-again-talking-to-a-scout-after-receiving-the-severed-leg");
    }
    if (stage >= STAGE.ANSWER) return play(player, npc, npcId, "the-four-scouts-talking-to-a-scout-again");
    // Before there is a message to bring, a scout has only the first of its brush-offs.
    if (stage < STAGE.MESSAGE) {
      return play(player, npc, npcId, unready, (steps) => {
        const random = steps.find((step) => step.type === "random");
        return random?.options?.[0]?.steps ?? steps;
      });
    }
    return talkToWantedScout(event, index);
  }

  /** While the message is out: a new scout, one already told, or the last one's answer. */
  function talkToWantedScout({ player, npc, npcId }, index) {
    const found = scoutsOf(player);
    if (found === ALL_SCOUTS) return play(player, npc, npcId, "the-four-scouts-when-the-last-scout-is-found", spoken);
    const directions = (step) => /other scouts/i.test(step.player ?? "");
    const { variant } = SCOUTS[index];
    if (found & (1 << index)) return play(player, npc, npcId, variant, from(directions));
    if ((found | (1 << index)) !== ALL_SCOUTS) return play(player, npc, npcId, variant);
    // The last scout: no directions to anyone else, and the message to take back instead.
    return play(player, npc, npcId, variant, (steps) => {
      const end = steps.findIndex(directions);
      const last = spoken(loadTranscripts(api)[PAGE].variants["the-four-scouts-when-the-last-scout-is-found"]);
      return [...(end < 0 ? steps : steps.slice(0, end)), ...last];
    });
  }

  /** The "carried on from whatever the last scout was" note is not something anyone says. */
  const spoken = (steps) => steps.filter((step) => step.type !== "action");

  function talkToGhost({ player, npc, npcId }) {
    if (npc.getId() !== GHOST) return false;
    const heard = wearsGhostspeak(player) || MORYTANIA_LEGS_2_UP.has(worn(player, Equipment.LEG_SLOT));
    return play(player, npc, npcId, heard ? "dialogue-with-a-ghostspeak-amulet-equipped"
      : "dialogue-without-a-ghostspeak-amulet-equipped", undefined, GHOST_PAGE);
  }

  const ourPage = (pages) => pages?.[0]?.page === PAGE || pages?.[0]?.page === GHOST_PAGE;

  /** The transcripts' prose conditions. */
  const CONDITIONS = {
    "If the player is not wearing a ghostspeak amulet:": (p) => !wearsGhostspeak(p),
    "If the player is not wearing all six pieces of the ghostly robes:": (p) => !wearsRobes(p),
    "If the player is not carrying the Sin Seer's note:": (p) => !carries(p, NOTE),
    "If the player has not found any scouts:": (p) => scoutsOf(p) === 0,
    "If the player has found at least one but not all scouts:": (p) => scoutsOf(p) !== 0,
    "If the scout in Karamja has not been found:": (p) => !(scoutsOf(p) & 1),
    "If the scout near the Gnome Stronghold has not been found:": (p) => !(scoutsOf(p) & 2),
    "If the scout near Falador has not been found:": (p) => !(scoutsOf(p) & 4),
    "If the scout near the Shantay pass has not been found:": (p) => !(scoutsOf(p) & 8),
    "If the player's inventory is full:": (p) => p.getInventory().getFreeSlots() === 0,
    "If The Hand in the Sand has been completed:": (p) => completed(p, "hand_in_the_sand"),
    "If The Hand in the Sand hasn't been completed:": (p) => !completed(p, "hand_in_the_sand"),
    "If the player is already carrying a severed leg:": (p) => carries(p, LEG),
    "If the player does not have 40 coins:": (p) => p.getInventory().getAmount(I.COINS) < SIN_SEER_FEE,
    "If the player has the note:": (p) => carries(p, NOTE),
    "If the player does not have the note:": (p) => !carries(p, NOTE),
    "If the player has a Shadow Sword:": (p) => owns(p, SWORD),
    "If the player has lost their Shadow Sword:": (p) => !owns(p, SWORD),
    "If the player has not completed Song of the Elves:": (p) => !completed(p, "song_of_the_elves"),
    "If the player has completed Song of the Elves:": (p) => completed(p, "song_of_the_elves"),
    "If the player sided with Hazeel in Hazeel Cult:": (p) => completed(p, "hazeel_cult") && sidedWithHazeel(p),
    "If the player sided with Ceril in Hazeel Cult:": (p) => completed(p, "hazeel_cult") && !sidedWithHazeel(p),
    "If The Grand Tree has been completed:": (p) => completed(p, "grand_tree"),
    "If Vampyre Slayer hasn't been completed:": (p) => !completed(p, "vampyre_slayer"),
    "If Vampyre Slayer has been completed:": (p) => completed(p, "vampyre_slayer"),
    "If Jungle Potion has been completed:": (p) => completed(p, "jungle_potion"),
    "If Shilo Village has been completed:": (p) => completed(p, "shilo_village"),
    "If Desert Treasure I has been completed:": (p) => completed(p, "desert_treasure_i"),
    "If Enakhra's Lament has been completed:": (p) => completed(p, "enakhras_lament"),
  };

  /** Hazeel Cult's saved side: 1 is Hazeel's. */
  const sidedWithHazeel = (player) => Number(player.getAttribute("quest.hazeel_cult.side")) === 1;

  /** Only in the miniquest's own two pages: other quests word the same conditions. */
  function answerCondition({ player, pages, text }) {
    if (!ourPage(pages)) return null;
    const condition = CONDITIONS[String(text ?? "")];
    return condition ? condition(player) : null;
  }


  /** Progress and hand-overs that happen as a line is reached. */
  function onLine(event) {
    const { player, npc, pages, text } = event;
    if (!ourPage(pages)) return;
    const line = String(text ?? "").trim();
    if (line.startsWith("I've found [one/two/three]")) {
      const count = SCOUTS.filter((_, index) => scoutsOf(player) & (1 << index)).length;
      event.text = line.replace("[one/two/three]", ["", "one", "two", "three"][count] ?? "three");
      return;
    }
    const scout = SCOUT_BY_SPAWN.get(npc?.getId?.());
    if (scout !== undefined && line === SCOUTS[scout].ask) return foundScout(player, scout);
    if (line === LINE.START && stageOf(player) === 0) quest.setStage(player, STAGE.STARTED);
    else if (line === LINE.BRIBE) setChoice(player, CHOICE.BRIBE);
    else if (line === LINE.PLEAD) setChoice(player, CHOICE.PLEAD);
    else if (line === LINE.NOTE_READ) handInNote(player);
    else if (line === LINE.BRIEFING) advance(player, STAGE.STARTED, STAGE.NOTE_IN);
    else if (line === LINE.TRUST_ME) event.after = () => advance(player, STAGE.NOTE_IN, STAGE.MESSAGE);
    else if (line === LINE.ANSWER) advance(player, STAGE.MESSAGE, STAGE.ANSWER);
    else if (line === LINE.NOTE_AGAIN && !carries(player, NOTE)) giveReward(player, NOTE);
    else if (line === LINE.SWORD_AGAIN && !owns(player, SWORD)) giveReward(player, SWORD);
  }

  function setChoice(player, choice) {
    player.setAttribute(SEER_CHOICE_ATTRIBUTE, choice);
    sendNativeState(player);
  }

  function handInNote(player) {
    if (stageOf(player) !== STAGE.STARTED || !carries(player, NOTE)) return;
    player.getInventory().deleteNumber(NOTE, 1);
    setSeer(player, SEER.HANDED_IN);
  }

  function onAction(event) {
    fight.answerAction(event);
    if (event.handled || !ourPage(event.pages)) return;
    const { player } = event;
    const text = String(event.text ?? "").trim();
    if (event.kind === "message") return onMessage(event, text);
    // "receive Severed leg": the message before it has already handed it over.
    if (event.action === "receive") event.handled = true;
  }

  function onMessage(event, text) {
    const { player } = event;
    if (text === MESSAGE.BAD_FEELING || text === MESSAGE.OPAQUE) {
      event.box = { statement: true };
    } else if (text === MESSAGE.NOTE) {
      buyNote(player);
      event.box = { items: [NOTE] };
    } else if (text === MESSAGE.LEG) {
      giveLeg(player);
      event.box = { items: [LEG] };
    }
  }

  /** The fee and the note change hands together. */
  function buyNote(player) {
    const inventory = player.getInventory();
    if (stageOf(player) !== STAGE.STARTED || inventory.getAmount(I.COINS) < SIN_SEER_FEE) return;
    inventory.deleteNumber(I.COINS, SIN_SEER_FEE);
    giveReward(player, NOTE);
    setSeer(player, SEER.NOTE);
  }

  function giveLeg(player) {
    if (stageOf(player) < STAGE.ANSWER || carries(player, LEG)) return;
    giveReward(player, LEG);
    advance(player, STAGE.ANSWER, STAGE.LEG);
  }

  function completeMiniquest(player) {
    if (stageOf(player) !== STAGE.LEG) return false;
    // Live shows its own box and jingle (the fight's), not the completion scroll.
    return quest.complete(player, { scroll: false, announce: false });
  }

  function reward(player) {
    giveReward(player, SWORD);
    player.getSkillManager().addExperiences(Skill.SLAYER, SLAYER_XP);
  }

  /** Wiki: the sword is always lost on a death that does not protect it, and never lands on the ground. */
  function swordLostOnDeath(event) {
    if (event.kept || event.shouldDropItems === false || event.item?.getId?.() !== SWORD) return;
    event.handled = true;
  }

  function syncOnLogin({ player }) {
    sendNativeState(player);
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage === 0) {
      return [
        "I can start this miniquest by talking to the ghost of <col=800000>General Khazard</col>",
        "in the woods south of <col=800000>Rellekka</col>, wearing all of the ghostly robes,",
        "a ring of visibility and a ghostspeak amulet.",
      ];
    }
    const lines = [];
    const done = (threshold, text) => { if (stage >= threshold) lines.push(`<str>${text}</str>`); };
    done(STAGE.NOTE_IN, "I brought General Khazard the Sin Seer's verdict.");
    done(STAGE.ANSWER, "I delivered his message to his four scouts.");
    done(STAGE.LEG, "I took their answer back and he gave me the key to my reward.");
    done(STAGE.COMPLETE, "The key was bait for Bouncer's ghost. I put him to rest.");
    if (stage >= STAGE.COMPLETE) return [...lines, "", "<col=ff0000>MINIQUEST COMPLETE!</col>"];
    if (stage >= STAGE.LEG) lines.push("My reward is in a cave near where the <col=800000>fishermen</col> gather.");
    else if (stage >= STAGE.ANSWER) lines.push("I should report back to <col=800000>General Khazard</col>.");
    else if (stage >= STAGE.NOTE_IN) lines.push("I need to find Khazard's <col=800000>four scouts</col> and give them his message.");
    else if (seerOf(player) === SEER.NOTE) lines.push("I should take the Sin Seer's note to <col=800000>General Khazard</col>.");
    else lines.push("I need the <col=800000>Sin Seer</col> in Seers' Village to vouch for me.");
    return lines;
  }

  quest = registerQuest(api, {
    key: "the_generals_shadow",
    name: "The General's Shadow",
    varpId: VARP,
    varbitId: VARBIT_MAIN,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    questPoints: 0,
    otherRewards: ["The Shadow Sword", "2,000 Slayer XP"],
    onReward: reward,
    buildJournal,
  });

  fight = createBouncerFight(api, {
    quest,
    stages: { leg: STAGE.LEG, complete: STAGE.COMPLETE },
    legId: LEG,
    swordId: SWORD,
    complete: completeMiniquest,
  });

  api.persistAttribute(SCOUTS_ATTRIBUTE, 0);
  api.persistAttribute(SEER_ATTRIBUTE, 0);
  api.persistAttribute(SEER_CHOICE_ATTRIBUTE, 0);
  api.onNpcInteraction("General Khazard", { "Talk-to": talkToKhazard });
  api.onNpcInteraction("Sin Seer", { "Talk-to": talkToSinSeer });
  api.onNpcInteraction("Scout", { "Talk-to": talkToScout });
  api.onNpcInteraction("Ghost", { "Talk-To": talkToGhost });
  api.onObjectInteraction("Crack", { Enter: fight.enterCrack });
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", onLine);
  api.onCustomEvent("npc-dialogue:action", onAction);
  api.onCustomEvent("player:bootstrap-complete", syncOnLogin);
  api.onPlayerDeathItemDrop(swordLostOnDeath);
  api.onPrayerDisabled(fight.blockPrayer);
  api.onNpcHitModify(fight.bouncerHit);
  api.onNpcBeforeDeath(fight.bouncerBeforeDeath);
  api.onCombatHitPrepare(fight.bouncerAttacks);
};
