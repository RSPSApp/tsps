/**
 * Monk's Friend (members).
 *
 * Brother Omad (4244) and Brother Cedric (4245) are both indexed on the
 * "Monk's Friend" transcript page, so every talk and hand-over is driven by the
 * dump; this plugin answers its two prose conditions, selects the variant by
 * stage and changes the stage at the line where live does (LINE_EFFECTS).
 *
 * Stages (varp 30): 10 started, 20 blanket returned, 30 looking for Cedric,
 * 40 finding water, 50 given water, 60 fixing cart, 70 cart fixed, 80 complete.
 *
 * The stone circle's ladder is canonical object 16680 (LADDER_192), the
 * "Ladder" Quest Helper uses for the circle. The cache does not place it on the
 * map, so the circle is an Area that spawns it on entry ("A ladder
 * mysteriously appears.") and removes it later, once nobody is in it. Because
 * 16680 is used by many dungeon entrances, the click handler is scoped to the
 * circle tile.
 *
 * RSProx 105422, 105626, 105691 and 106076 (four full live runs) fix the
 * hand-overs and the ending: every hand-over is an item box (objbox 193 with
 * the item), never a game message; the "8 Law Runes" box is only a box, the
 * runes arrive with varp 30 = 80 at completion; and the party is not a cutscene
 * but up to twelve overheads three ticks apart with the dance (seq 818), Omad, the
 * player and a monk in turn, with party balloons over the monastery yard.
 */
module.exports = function registerMonksFriendQuest(api) {
  const { Skill, Item, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers, Location, Boundary, GameObject, Animation } = api.core;
  const { registerQuest } = require("../QuestRuntime");

  const PAGE = "Monk's Friend";

  const BROTHER_OMAD_NPC_ID = NpcIdentifiers.BROTHER_OMAD;
  const BROTHER_CEDRIC_NPC_ID = NpcIdentifiers.BROTHER_CEDRIC;

  const VARP_MONKS_FRIEND = 30;
  const STAGE_STARTED = 10;
  const STAGE_RETURNED_BLANKET = 20;
  const STAGE_LOOKING_FOR_CEDRIC = 30;
  const STAGE_FINDING_WATER = 40;
  const STAGE_GIVEN_WATER = 50;
  const STAGE_FIXING_CART = 60;
  const STAGE_FIXED_CART = 70;
  const STAGE_COMPLETE = 80;

  const CHILDS_BLANKET_ITEM_ID = ItemIdentifiers.CHILDS_BLANKET;
  const JUG_OF_WATER_ITEM_ID = ItemIdentifiers.JUG_OF_WATER;
  const LOGS_ITEM_ID = ItemIdentifiers.LOGS;
  const PLANK_ITEM_ID = ItemIdentifiers.PLANK;
  const LAW_RUNE_ITEM_ID = ItemIdentifiers.LAW_RUNE;

  const HIDDEN_LADDER_LOC_ID = ObjectIdentifiers.LADDER_192;
  /** The ordinary cellar ladder (ladder_from_cellar), used in many places: only this one is the cave's. */
  const CAVE_LADDER_LOC_ID = ObjectIdentifiers.LADDER_216;
  const CAVE_LADDER_TILE = { x: 2561, y: 9622, z: 0 };

  // Two tiles around the ladder. In 27 crossings (25 public recordings) it comes up from 2563,3222, 2563,3220 and
  // 2560,3224, and not from 2564,3222, 2563,3219 or 2559,3225 (docs/quests/monks-friend/README.md).
  const STONE_CIRCLE_BOUNDS = new Boundary(2559, 2563, 3220, 3224, 0);
  /**
   * Ours, not live's number: no public recording we found shows the removal. rsprox.net 1694 only places it after
   * 169 ticks and by 348.
   */
  const HIDDEN_LADDER_TICKS = 200;
  // rsprox 226/01694.txt:118600: ladder_outside_to_underground (16680) added at (2561, 3222, 0), shape 10, rotation 1.
  const HIDDEN_LADDER_LOCATION = new Location(2561, 3222, 0);
  const HIDDEN_LADDER_TYPE = 10;
  const HIDDEN_LADDER_FACE = 1;
  const LADDER_APPEARS_MESSAGE = "A ladder mysteriously appears.";
  const CAVE_LADDER_DESTINATION = new Location(2561, 9621, 0);
  const CAVE_LADDER_RETURN = new Location(2561, 3221, 0);

  const DANCING_CUTSCENE_ACTION_ID = "KiiD54";
  /**
   * The party as live plays it (RSProx 105422 ticks 984-1020, 105691 2237-2267): the overheads of
   * the transcript's "brother-cedric-dancing-cutscene", each with the dance, three ticks apart from
   * the tick "OK, let's party!" is continued; the quest completes three ticks after the last. Omad and the
   * monk say theirs ("Party!" apart) only if the player sees them; a line left out takes no time, except those
   * marked `true`.
   * So it lasts 36 ticks with every line (29dea326, 35a6a565, 2ffabf3c), 30 without "Yeah!" and "GO!" (0dba39ab,
   * 2eb3dce4), 21 with a pillar in front of Omad (64d3e30e t721-742): docs/quests/monks-friend/README.md. The
   * player is busy throughout (varbit 12393), until the scroll closes. Public rsprox.com recordings show live ignore
   * a balloon (29dea326 t1011), Read journal (29dea326 t989) and Talk-to Omad (35a6a565 t880-904, 64d3e30e t730-740),
   * while a side tab still answers (29dea326 t988). Nobody walks, uses an item or casts: those are inferred.
   */
  const PARTY_LINES = [
    ["omad", "Party!", true], ["player", "Woop!"], ["monk", "Yeah!"],
    ["omad", "Let's boogie!"], ["player", "Oh baby!"], ["monk", "GO!"],
    ["omad", "Get down!"], ["player", "Feel the rhythm!"], ["monk", "Dance!", true],
    ["omad", "Oh my!"], ["player", "Watch me go!"], ["monk", "You go!", true],
  ];
  const PARTY_LINE_TICKS = 3;
  /** The furthest monk to speak is 7 tiles away (2eb3dce4 t2255); one in plain sight at 9 does not (t2249). 8 fits too. */
  const PARTY_SIGHT_TILES = 7;
  /** Omad stands still from the second line to his last, the monk of "Yeah!" from there to "You go!". */
  const FIRST_MONK_LINE = 2;
  const LAST_OMAD_LINE = 9;
  const DANCE_ANIM = 818;
  /** Party balloons (115-122 whole, +8 burst) over the monastery yard, RSProx 105422/105626/105691. */
  const FIRST_BALLOON = 115;
  const BALLOON_COLOURS = 8;
  const POPPED_OFFSET = 8;
  const BALLOON_COUNT = 16; // 16-17 per capture
  const BALLOONS_PER_TICK = 4; // added over four or five ticks, from the tick after "Party!"
  const BALLOON_TICKS = 199; // 105422: added 985-989, removed 1184-1188
  const BURST_ANIM = 794; // human_stamp, 105422 tick 1025
  const BURST_SOUND = 3252; // 105422 tick 1026, radius 12
  const BURST_SOUND_RADIUS = 12;
  // Every tile a balloon landed on in the three captures (de-instanced from their build areas).
  const BALLOON_TILES = [
    [2602, 3209], [2602, 3210], [2603, 3207], [2603, 3208], [2604, 3207], [2604, 3209], [2604, 3211],
    [2605, 3207], [2605, 3209], [2605, 3213], [2605, 3214], [2605, 3215], [2605, 3216], [2605, 3217],
    [2606, 3207], [2606, 3209], [2606, 3210], [2606, 3211], [2606, 3213], [2606, 3214], [2606, 3215],
    [2606, 3217], [2607, 3210], [2607, 3212], [2607, 3213], [2607, 3214], [2607, 3215], [2607, 3216],
    [2608, 3210], [2608, 3211], [2609, 3209], [2609, 3210], [2610, 3210], [2610, 3211],
  ];

  const COMPLETE_ACTION_ID = "QwqMu_";
  const BLANKET_MESSAGE_ID = "bT1LEg";
  const WATER_MESSAGE_ID = "w4kh6u";
  const LOGS_MESSAGE_ID = "nd6lda";
  const PLANK_MESSAGE_ID = "Gil6fA";
  const RUNE_BOX_MESSAGE_ID = "iTAzwR";
  const GULP_LINE = "Gulp... gulp!";
  const DRINK_SOUND = 2401; // liquid

  const PARTY_UNTIL_ATTRIBUTE = "monks-friend:party-until";
  const PARTY_DURATION_MS = 20 * 60 * 1000;
  const ARDOUGNE_MONK_NPC_ID = NpcIdentifiers.MONK_13;
  const RUNE_REWARD_COUNT = 8;
  // Set by the older plugin when it paid the runes at the item box, so that save is not paid twice.
  const RUNE_REWARD_PAID_ATTRIBUTE = "monks-friend:rune-reward-paid";
  const BALLOON_KEY = {};
  const CIRCLE_KEY = {};
  const BUSY_VARBIT = 12393;
  const COMPLETION_SCROLL = 153;
  const QUEST_LIST = (399 << 16) | 7;
  const READ_JOURNAL = 2; // the option's op on a quest list row

  let quest;
  let hiddenLadder = null;
  let hiddenLadderDue = false;
  let hiddenLadderSince = 0;
  /** Party balloons on the ground, by "x,y". */
  const balloons = new Map();
  /** Players whose party overheads are playing. */
  const partying = new Set();
  /** Players busy with their party: the tile they stand on and the world cycle it ends on. */
  const partyHolds = new WeakMap();

  const hasItem = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const hasWood = (player) => hasItem(player, LOGS_ITEM_ID) || hasItem(player, PLANK_ITEM_ID);

  /** The canonical circle ladder 16680 is not on the map; it appears the tick after somebody steps into the ring. */
  function createStoneCircleArea() {
    class StoneCircleArea extends api.core.Area {
      postEnter(mobile) {
        if (!mobile.isPlayer() || hiddenLadder || hiddenLadderDue) return;
        const player = mobile.getAsPlayer();
        hiddenLadderDue = true;
        later(CIRCLE_KEY, 1, () => {
          hiddenLadderDue = false;
          // Whoever stepped in may have logged out since; anybody else still in the ring brings it up instead.
          const witness = isRegistered(player) ? player : this.getPlayers().find(isRegistered);
          if (!witness) return;
          hiddenLadder = new GameObject(
            HIDDEN_LADDER_LOC_ID,
            HIDDEN_LADDER_LOCATION.clone(),
            HIDDEN_LADDER_TYPE,
            HIDDEN_LADDER_FACE,
            null
          );
          hiddenLadderSince = api.core.World.getProcessCycle();
          api.getObjectManager().register(hiddenLadder, true);
          witness.sendMessage(LADDER_APPEARS_MESSAGE);
          later(CIRCLE_KEY, HIDDEN_LADDER_TICKS, () => this.removeLadder());
        });
      }

      postLeave(mobile) {
        if (mobile.isPlayer()) this.removeLadder();
      }

      /** Once it has stood its time and the ring is empty. */
      removeLadder() {
        if (!hiddenLadder || this.getPlayers().length > 0
          || api.core.World.getProcessCycle() - hiddenLadderSince < HIDDEN_LADDER_TICKS) return;
        api.getObjectManager().deregister(hiddenLadder, true);
        hiddenLadder = null;
      }
    }
    return new StoneCircleArea([STONE_CIRCLE_BOUNDS]);
  }

  const BLANKET_RETURNED = [
    "<str>Brother Omad asked me to recover a child's blanket. I found",
    "<str>the secret cave and gave back the blanket.",
    "",
  ];

  /** Each stage as rsprox.com 29dea3267cbf4eecba1aada91edf2acd opens it: ticks 552, 744, 773, 898, 917, 929, 940, 1038. */
  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_FIXED_CART) {
      const helped = [
        ...BLANKET_RETURNED,
        "<str>I found Brother Cedric in the forest south of Ardougne. I",
        "<str>sobered him up and I helped him fix his cart.",
      ];
      if (stage < STAGE_COMPLETE) {
        return [
          ...helped,
          "<col=800000>Brother Cedric <col=000080>said that I should tell <col=800000>Brother Omad<col=000080> that he is",
          "<col=000080>on the way.",
        ];
      }
      return [
        ...helped,
        "",
        "<str>I had a party with the Monks. There were party balloons and we",
        "<str>danced the night away!",
        "",
        "<col=ff0000>QUEST COMPLETE!",
      ];
    }
    if (stage >= STAGE_GIVEN_WATER) {
      return [
        ...BLANKET_RETURNED,
        "<str>I found Brother Cedric in the forest south of Ardougne. I",
        "<str>sobered him up.",
        ...(stage >= STAGE_FIXING_CART ? ["<col=000080>He needs some <col=800000>wood<col=000080> for his cart"] : []),
      ];
    }
    if (stage >= STAGE_FINDING_WATER) {
      return [
        ...BLANKET_RETURNED,
        "<str>I found Brother Cedric in the forest south of Ardougne.",
        "<col=000080>I need to take him a <col=800000>jug of water",
      ];
    }
    if (stage >= STAGE_LOOKING_FOR_CEDRIC) {
      return [
        ...BLANKET_RETURNED,
        "<col=000080>I agreed to find <col=800000>Brother Cedric<col=000080>. He is somewhere in the <col=800000>forest<col=000080>",
        "<col=000080>south of <col=800000>Ardougne",
      ];
    }
    if (stage >= STAGE_RETURNED_BLANKET) return BLANKET_RETURNED;
    if (stage >= STAGE_STARTED) {
      return [
        "<col=800000>Brother Omad<col=000080> asked me to recover a <col=800000>child's blanket<col=000080>. I need to",
        "<col=000080>find a <col=800000>secret cave<col=000080> that is hidden under a <col=800000>ring of stones<col=000080> in the",
        "<col=000080><col=800000>forest<col=000080> south of <col=800000>Ardougne",
      ];
    }
    return [
      "<col=000080>I can start this quest by speaking to",
      "<col=000080><col=800000>Brother Omad<col=000080> at the monastery south of",
      "<col=000080><col=800000>Ardougne<col=000080>.",
      "",
      "<col=000080>There aren't any requirements for this quest.",
    ];
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.WOODCUTTING, 2000);
    // The transcript page titles the party chatter "for 20 minutes"; after that
    // the named Brother Omad page is the source-backed post-quest variant.
    player.setAttribute(PARTY_UNTIL_ATTRIBUTE, Date.now() + PARTY_DURATION_MS);
    // All four captures add the 8 law runes on the completion tick, not at the box.
    if (Number(player.getAttribute(RUNE_REWARD_PAID_ATTRIBUTE)) !== 1) {
      player.getInventory().forceAdd(player, new Item(LAW_RUNE_ITEM_ID, RUNE_REWARD_COUNT));
      player.setAttribute(RUNE_REWARD_PAID_ATTRIBUTE, 1);
    }
  }

  function partyActive(player) {
    const until = Number(player.getAttribute(PARTY_UNTIL_ATTRIBUTE)) || 0;
    return until > Date.now();
  }

  const later = (key, ticks, action) => api.core.TaskManager.submit(new api.core.CountdownTask(key, ticks, action));
  const isRegistered = (actor) => typeof actor?.isRegistered === "function" && actor.isRegistered() === true;

  function removeBalloon(key, balloon) {
    if (balloons.get(key) !== balloon) return;
    balloons.delete(key);
    api.getObjectManager().deregister(balloon.object, true);
  }

  /** The yard's balloons: one set at a time, whoever's party started it. */
  function releaseBalloons() {
    if (balloons.size > 0) return;
    const tiles = [...BALLOON_TILES].sort(() => Math.random() - 0.5).slice(0, BALLOON_COUNT);
    tiles.forEach(([x, y], index) => {
      later(BALLOON_KEY, 1 + Math.floor(index / BALLOONS_PER_TICK), () => {
        const key = `${x},${y}`;
        if (balloons.has(key)) return;
        const colour = Math.floor(Math.random() * BALLOON_COLOURS);
        const object = new GameObject(FIRST_BALLOON + colour, new Location(x, y, 0), 10, Math.floor(Math.random() * 4), null);
        const balloon = { object, popping: false };
        balloons.set(key, balloon);
        api.getObjectManager().register(object, true);
        later(BALLOON_KEY, BALLOON_TICKS, () => { if (!balloon.popping) removeBalloon(key, balloon); });
      });
    });
  }

  /** Burst, as 105422 ticks 1024-1027 show it: the stamp, then the burst loc and sound, then gone. */
  function burstBalloon(player, location) {
    const key = `${location.x},${location.y}`;
    const balloon = balloons.get(key);
    if (!balloon || location.z !== 0) return false;
    if (balloon.popping) return true;
    balloon.popping = true;
    player.performAnimation(new Animation(BURST_ANIM));
    later(BALLOON_KEY, 1, () => {
      if (balloons.get(key) !== balloon) return;
      const whole = balloon.object;
      const popped = new GameObject(whole.getId() + POPPED_OFFSET, whole.getLocation().clone(), whole.getType(), whole.getFace(), null);
      const objects = api.getObjectManager();
      if (typeof objects.replaceInPlace === "function") objects.replaceInPlace(whole, popped);
      else { objects.deregister(whole, true); objects.register(popped, true); }
      balloon.object = popped;
      api.core.Sounds?.playAreaSound?.({
        soundId: BURST_SOUND, x: location.x, y: location.y, level: 0, radius: BURST_SOUND_RADIUS, source: player,
      });
      later(BALLOON_KEY, 1, () => removeBalloon(key, balloon));
    });
    return true;
  }

  /** The nearest monk the player sees. */
  function nearbyMonk(player) {
    const list = player.getLocalNpcs?.();
    const npcs = Array.isArray(list) ? list : list ? [...list.values()] : [];
    const here = player.getLocation();
    return npcs
      .filter((npc) => npc.getId?.() === ARDOUGNE_MONK_NPC_ID && partySees(player, npc))
      .sort((a, b) => here.getDistance(a.getLocation()) - here.getDistance(b.getLocation()))[0];
  }

  /** Whether the player sees this NPC. The line runs from the player: in 35a6a565 t876 it is blocked the other way. */
  function partySees(player, npc) {
    if (!isRegistered(npc)) return false;
    const from = player.getLocation();
    const to = npc.getLocation();
    const distance = Math.max(Math.abs(from.getX() - to.getX()), Math.abs(from.getY() - to.getY()));
    return from.getZ() === to.getZ() && distance <= PARTY_SIGHT_TILES
      && api.core.RegionManager.canProjectileAttackReturn(from, to, 1, player.getPrivateArea());
  }

  /**
   * Keeps a dancer in place until the next line, facing the player's tile and no longer the player, as live
   * (0dba39ab t3703-3704). It ends by itself, so a party cut short leaves nobody stuck.
   */
  function standAtParty(player, npc) {
    if (!isRegistered(npc)) return;
    if (npc.getInteractingMobile() === player) npc.setMobileInteraction(null);
    npc.getMovementQueue().reset();
    npc.getMovementQueue().holdStepsFor(PARTY_LINE_TICKS + 1);
    npc.setPositionToFace(player.getLocation().clone());
  }

  /** "OK, let's party!": the overheads, the balloons, and completion three ticks after the last line. */
  function startParty(player, omad) {
    if (partying.has(player)) return;
    partying.add(player);
    holdAtParty(player);
    releaseBalloons();
    playParty({ player, omad, monk: null }, 0);
  }

  /** Plays the party's next line from `index` on: see PARTY_LINES for the ones left out. */
  function playParty(party, index) {
    const { player, omad } = party;
    while (index < PARTY_LINES.length) {
      if (!isRegistered(player)) break;
      const [who, text, pauses] = PARTY_LINES[index];
      const actor = who === "player" ? player
        : who === "monk" ? nearbyMonk(player)
          : isRegistered(omad) && (index === 0 || partySees(player, omad)) ? omad : null;
      if (actor) {
        actor.forceChat(text);
        actor.performAnimation?.(new Animation(DANCE_ANIM));
      }
      if (index === FIRST_MONK_LINE) party.monk = actor;
      if (index > 0 && index < LAST_OMAD_LINE) standAtParty(player, omad);
      if (party.monk && index < PARTY_LINES.length - 1) standAtParty(player, party.monk);
      index++;
      if (actor || pauses) {
        later(player, PARTY_LINE_TICKS, () => playParty(party, index));
        return;
      }
    }
    endParty(player);
  }

  function endParty(player) {
    partying.delete(player);
    if (!isRegistered(player)) return;
    const atParty = heldAtParty(player);
    if (!quest.isComplete(player) && quest.getStage(player) >= STAGE_FIXED_CART) quest.complete(player);
    if (!atParty) return;
    if (player.getInterfaceId() !== COMPLETION_SCROLL) {
      releaseFromParty(player);
      return;
    }
    // Clicks work again; the busy varbit goes off as the scroll closes, as live (29dea326 t1023).
    partyHolds.delete(player);
    player.getPacketSender().setBusyModal(true);
  }

  function holdAtParty(player) {
    const ends = api.core.World.getProcessCycle() + PARTY_LINES.length * PARTY_LINE_TICKS;
    const hold = { ends, tile: player.getLocation().clone() };
    partyHolds.set(player, hold);
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
    const watch = () => { if (heldAtParty(player)) later(hold, 1, watch); };
    later(hold, 1, watch);
  }

  function releaseFromParty(player) {
    partyHolds.delete(player);
    if (isRegistered(player)) player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
  }

  /** Whether the party still holds the player. A held player cannot walk, so one on another tile has left it. */
  function heldAtParty(player) {
    const hold = partyHolds.get(player);
    if (!hold) return false;
    const there = isRegistered(player) && player.getHitpoints() > 0 && player.getLocation().equals(hold.tile);
    if (there && api.core.World.getProcessCycle() <= hold.ends) return true;
    releaseFromParty(player);
    return false;
  }

  function holdPartyInput(input) {
    if (heldAtParty(input.player)) input.handled = true;
  }

  /** Keyboard movement is no world input. Plugins register in path order, so this runs before FreeMovement (plugins/world). */
  function holdPartyKeyboard({ player, packet }) {
    if (heldAtParty(player)) packet.active = false;
  }

  /** The quest list's Read journal is no world click. */
  function holdPartyJournal(event) {
    const { player, packet } = event;
    if (packet?.widgetId !== QUEST_LIST || (packet.opId ?? packet.buttonNum) !== READ_JOURNAL) return;
    if (heldAtParty(player)) event.handled = true;
  }

  function omadVariant(stage, player) {
    if (stage >= STAGE_COMPLETE) {
      return partyActive(player)
        ? "post-quest-dialogue-for-20-minutes-talking-to-brother-omad"
        : { page: "Brother Omad", variant: "standard-dialogue-post-quest" };
    }
    if (stage >= STAGE_FIXED_CART) return "brother-cedric-talking-to-brother-omad-after-finding-and-helping-brother-cedric";
    if (stage >= STAGE_GIVEN_WATER) return "brother-cedric-talking-to-brother-omad-after-giving-brother-cedric-water";
    if (stage >= STAGE_FINDING_WATER) return "brother-cedric-talking-to-brother-omad-after-finding-brother-cedric";
    if (stage >= STAGE_LOOKING_FOR_CEDRIC) return "brother-cedric-talking-to-brother-omad-before-finding-brother-cedric";
    if (stage >= STAGE_RETURNED_BLANKET) return "brother-cedric-talking-to-brother-omad-again";
    if (stage >= STAGE_STARTED) {
      return hasItem(player, CHILDS_BLANKET_ITEM_ID)
        ? "child-s-blanket-talking-to-brother-omad-after-retrieving-the-blanket"
        : "getting-started-talking-to-brother-omad-before-retrieving-the-blanket";
    }
    return "getting-started-talking-to-brother-omad";
  }

  function cedricVariant(stage, player) {
    // After completion Cedric is on the "Brother Cedric" page, not the quest page.
    if (stage >= STAGE_COMPLETE) return "after-monk-s-friend";
    if (stage >= STAGE_FIXED_CART) return "brother-cedric-talking-to-brother-cedric-again-before-returning";
    if (stage >= STAGE_FIXING_CART) {
      return hasWood(player)
        ? "brother-cedric-talking-to-brother-cedric-while-holding-some-wood"
        : "brother-cedric-talking-to-brother-cedric-before-getting-some-wood";
    }
    if (stage >= STAGE_GIVEN_WATER) {
      return "brother-cedric-talking-to-brother-cedric-after-giving-him-water-before-accepting-to-help-with-the-cart";
    }
    if (stage >= STAGE_FINDING_WATER) {
      return hasItem(player, JUG_OF_WATER_ITEM_ID)
        ? "brother-cedric-talking-to-brother-cedric-with-water"
        : "brother-cedric-talking-to-brother-cedric-before-getting-water";
    }
    if (stage >= STAGE_LOOKING_FOR_CEDRIC) return "brother-cedric-talking-to-brother-cedric";
    return "brother-cedric-talking-to-brother-cedric-before-agreeing-to-find-him";
  }

  function selectVariant({ npcId, player }) {
    if (npcId === BROTHER_OMAD_NPC_ID) return omadVariant(quest.getStage(player), player);
    if (npcId === BROTHER_CEDRIC_NPC_ID) return cedricVariant(quest.getStage(player), player);
    // The Ardougne monastery monks share the party chatter for the same window.
    // After it expires their named page's default standard dialogue is correct.
    if (npcId === ARDOUGNE_MONK_NPC_ID) return monkVariant(quest.getStage(player), player);
    return null;
  }

  function monkVariant(stage, player) {
    if (stage < STAGE_STARTED) {
      return { page: "Monk", variant: "ardougne-monastery-before-monk-s-friend" };
    }
    if (stage >= STAGE_COMPLETE) {
      return partyActive(player)
        ? "post-quest-dialogue-for-20-minutes-talking-to-the-monks"
        : { page: "Monk", variant: "ardougne-monastery-after-monk-s-friend" };
    }
    if (stage >= STAGE_RETURNED_BLANKET) {
      return "child-s-blanket-talking-to-a-monk-after-retrieving-the-blanket";
    }
    // The quest's own monk line while the blanket is still missing. The generic
    // "Monk" page would offer the healing menu, but monks at the Ardougne
    // Monastery do not heal, so the quest line is the correct one here.
    return { page: "Monk's Friend", variant: "getting-started-monk-overhead" };
  }

  /**
   * The wood leg has two sibling conditions ("has logs", "has a plank"). The
   * shared runner plays the first true branch and then keeps the remaining
   * siblings as a tail, so a player carrying both would hand over a log *and*
   * a plank. Logs are the canonical hand-over, so the plank branch is answered
   * false while logs are held and once the cart is repaired.
   */
  function answerCondition({ player, npcId, text }) {
    if (npcId !== BROTHER_OMAD_NPC_ID && npcId !== BROTHER_CEDRIC_NPC_ID) return null;
    const value = String(text).toLowerCase();
    if (value.includes("has logs")) return hasItem(player, LOGS_ITEM_ID);
    if (value.includes("has a plank")) {
      if (hasItem(player, LOGS_ITEM_ID)) return false;
      if (quest.getStage(player) >= STAGE_FIXED_CART) return false;
      return hasItem(player, PLANK_ITEM_ID);
    }
    return null;
  }

  /** Takes the item, if the player still has it, and moves the quest on. */
  function handOver(player, itemId, stage) {
    if (!hasItem(player, itemId)) return false;
    player.getInventory().deleteNumber(itemId, 1);
    quest.setStage(player, stage);
    return true;
  }

  /**
   * Where live moves the quest on: `before` as the line shows, `after` once it is continued. Six public rsprox.com
   * recordings agree on each, e.g. 29dea3267cbf4eecba1aada91edf2acd ticks 542, 742, 771, 895, 926 and 937.
   */
  const LINE_EFFECTS = new Map([
    ["They hide in a secret cave in the forest. It's hidden under a ring of stones. Please, bring back the blanket!",
      { from: 0, before: (player) => quest.setStage(player, STAGE_STARTED) }],
    ["*yawn*..I'm off to bed! Farewell brave traveller!",
      { from: STAGE_STARTED, after: (player) => handOver(player, CHILDS_BLANKET_ITEM_ID, STAGE_RETURNED_BLANKET) }],
    ["Ok, I'll go and find him.",
      { from: STAGE_RETURNED_BLANKET, after: (player) => quest.setStage(player, STAGE_LOOKING_FOR_CEDRIC) }],
    ["Pleashhh, find me a jug of water. Once I'm sober I'll 'elp you take the wine back.",
      { from: STAGE_LOOKING_FOR_CEDRIC, before: (player) => quest.setStage(player, STAGE_FINDING_WATER) }],
    ["Excellent, I just need some wood. Some plain logs, or maybe a basic plank.",
      { from: STAGE_GIVEN_WATER, before: (player) => quest.setStage(player, STAGE_FIXING_CART) }],
    ["Well done! Now I'll fix this cart. You head back to Brother Omad and tell him I'll be there soon.",
      { from: STAGE_FIXING_CART,
        before: (player) => handOver(player, hasItem(player, LOGS_ITEM_ID) ? LOGS_ITEM_ID : PLANK_ITEM_ID, STAGE_FIXED_CART) }],
  ]);

  function handleLine(request) {
    const { player, npcId, text } = request;
    if (npcId !== BROTHER_OMAD_NPC_ID && npcId !== BROTHER_CEDRIC_NPC_ID) return;
    if (npcId === BROTHER_CEDRIC_NPC_ID && text === GULP_LINE) {
      request.skip = true; // said as the water is handed over (drinkWater)
      return;
    }
    const effect = LINE_EFFECTS.get(text);
    if (!effect) return;
    // Lines are queued ahead, so the stage is judged when the line's turn comes.
    for (const when of ["before", "after"]) {
      if (effect[when]) request[when] = () => { if (quest.getStage(player) === effect.from) effect[when](player); };
    }
  }

  /** The water box continued: the jug goes and Cedric gulps, over his next line (29dea326 tick 915, and the other five). */
  function drinkWater(player, cedric) {
    if (quest.getStage(player) !== STAGE_FINDING_WATER || !handOver(player, JUG_OF_WATER_ITEM_ID, STAGE_GIVEN_WATER)) return;
    if (isRegistered(cedric)) cedric.forceChat(GULP_LINE);
    player.getPacketSender().sendSoundEffect(DRINK_SOUND, 1, 0);
  }

  /** The transcript's hand-over messages show their item box; the item goes and the stage changes later (LINE_EFFECTS). */
  function handleAction(event) {
    const { player, npcId, stepId } = event;
    const stage = quest.getStage(player);
    // Only a box: the runes come with completion (grantReward).
    if (npcId === BROTHER_OMAD_NPC_ID && stepId === RUNE_BOX_MESSAGE_ID) {
      event.box = { items: [LAW_RUNE_ITEM_ID] };
      return;
    }
    if (stepId === DANCING_CUTSCENE_ACTION_ID) {
      event.handled = true;
      event.end = true;
      if (stage >= STAGE_FIXED_CART && !quest.isComplete(player)) startParty(player, event.npc);
      return;
    }
    if (stepId === COMPLETE_ACTION_ID) {
      if (!quest.isComplete(player) && stage >= STAGE_FIXED_CART) quest.complete(player);
      event.handled = true;
      event.end = true;
      return;
    }
    if (npcId === BROTHER_OMAD_NPC_ID && stepId === BLANKET_MESSAGE_ID && hasItem(player, CHILDS_BLANKET_ITEM_ID)) {
      event.box = { items: [CHILDS_BLANKET_ITEM_ID] };
      return;
    }
    if (npcId === BROTHER_CEDRIC_NPC_ID && stepId === WATER_MESSAGE_ID && hasItem(player, JUG_OF_WATER_ITEM_ID)) {
      event.box = { items: [JUG_OF_WATER_ITEM_ID] };
      event.after = () => drinkWater(player, event.npc);
      return;
    }
    if (npcId === BROTHER_CEDRIC_NPC_ID && (stepId === LOGS_MESSAGE_ID || stepId === PLANK_MESSAGE_ID)) {
      const itemId = stepId === LOGS_MESSAGE_ID ? LOGS_ITEM_ID : PLANK_ITEM_ID;
      // One hand-over repairs the cart: a repaired cart never takes more wood.
      if (stage >= STAGE_FIXED_CART || !hasItem(player, itemId)) {
        event.handled = true;
        return;
      }
      event.box = { items: [itemId] };
    }
  }

  /**
   * The player's heads for lines other conversations share, which so stay out of chathead-animations.json: six public
   * rsprox.com recordings, e.g. 29dea3267cbf4eecba1aada91edf2acd ticks 536, 749, 909 and 935.
   */
  const SHARED_LINE_HEADS = new Map([
    ["Can I help at all?", 554],
    ["Hello, how are you?", 588],
    ["Are you okay?", 554],
    ["Here you go!", 567],
  ]);

  function setSharedLineHead(request) {
    if (request.npcId !== BROTHER_OMAD_NPC_ID && request.npcId !== BROTHER_CEDRIC_NPC_ID) return;
    if (typeof request.step?.player === "string") request.expression ??= SHARED_LINE_HEADS.get(request.step.player);
  }

  function isCaveLadder(location) {
    return location?.x === CAVE_LADDER_TILE.x && location?.y === CAVE_LADDER_TILE.y && location?.z === CAVE_LADDER_TILE.z;
  }

  function isHiddenLadder(location) {
    return location?.x === HIDDEN_LADDER_LOCATION.getX()
      && location?.y === HIDDEN_LADDER_LOCATION.getY()
      && location?.z === HIDDEN_LADDER_LOCATION.getZ();
  }

  /**
   * The ladders into and out of the thieves' cave, claimed from Ladders, which climbs them. Both ways play its
   * climb-up animation (828): rsprox.com 29dea3267cbf4eecba1aada91edf2acd ticks 579-582 down, 618-621 up.
   */
  function claimLadder(request) {
    const { player, object, objectId } = request;
    const location = object?.getLocation?.();
    if (request.handled || !location) return;
    // 16680 is a common dungeon-entrance ladder; only our spawned circle one counts.
    const destination = objectId === HIDDEN_LADDER_LOC_ID && isHiddenLadder(location) ? CAVE_LADDER_DESTINATION
      : objectId === CAVE_LADDER_LOC_ID && isCaveLadder(location) ? CAVE_LADDER_RETURN
        : null;
    if (!destination) return;
    api.emitCustomEvent("ladders:climbUp", { player, destination });
    request.handled = true;
  }

  function handleBalloonInteraction(event) {
    const { objectId, player } = event;
    if (objectId >= FIRST_BALLOON && objectId < FIRST_BALLOON + BALLOON_COLOURS && event.clickType === 1
      && burstBalloon(player, event.location)) event.handled = true;
  }

  // No fixed starting value (a wall-clock deadline), but it must survive relog.
  api.persistAttribute(PARTY_UNTIL_ATTRIBUTE);
  api.persistAttribute(RUNE_REWARD_PAID_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    key: "monks_friend",
    name: "Monk's Friend",
    varpId: VARP_MONKS_FRIEND,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    xpRewards: [{ skillId: Skill.WOODCUTTING.getIndex(), amount: 2000, label: "Woodcutting" }],
    // Six public rsprox.com recordings, e.g. 29dea3267cbf4eecba1aada91edf2acd tick 1020: the blanket, and these lines.
    scrollItemId: CHILDS_BLANKET_ITEM_ID,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    rewardItemLabel: "8 Law Runes",
    buildJournal,
    journalAsSent: true,
    onReward: grantReward,
  });

  api.onCustomEvent("player:world-input", holdPartyInput);
  api.onCustomEvent("player:movement-input", holdPartyKeyboard);
  api.onCustomEvent("player:widget-action", holdPartyJournal);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onObjectInteraction(handleBalloonInteraction);
  api.onCustomEvent("ladders:climb", claimLadder);
  api.registerArea(createStoneCircleArea());
  api.onCustomEvent("npc-dialogue:line", setSharedLineHead);
};
