/**
 * Death Plateau (members).
 *
 * The words come from the "Death Plateau" transcript page; this plugin supplies
 * the variant selector for Denulth, Eohric, Harold, Saba, Tenzing, Dunstan and
 * the castle archers (all indexed), the start, the prose-condition answers,
 * the item hand-outs keyed off transcript message ids, and the final map +
 * combination hand-in that completes the quest.
 *
 * Stages (saved): 10 started, 20 spoken to Eohric, 30 met Harold, 40 learned his weakness,
 * 50 given ale, 55 IOU, 60 read combination, 65 equipment room unlocked,
 * 70 Saba, 72 climbing boots, 73 met Dunstan, 75 spiked boots, 77 map, 78 scouted,
 * 80 complete. Varp 314 (death_equiproom) only ever takes 0, 10, 20, 30, 40, 50, 55, 60, 70
 * and 80 live (rsprox local 1001800 and 1001683, whole quest): every saved stage from 65
 * (the balls placed) to 78 is sent as 70, so the client and Quest Helper see live's value.
 *
 * shortcut: the optional Transcendent archer detour is not wired.
 */
module.exports = function registerDeathPlateauQuest(api) {
  const { Skill, Item, Location, Boundary, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers, CacheDefinitions } = api.core;
  const { registerQuest, refreshQuestList, getRegisteredQuests, startTranscript, questStartMessage } = require("../QuestRuntime");
  const { journalLines } = require("../deathplateau/Journal.DeathPlateau");

  const DENULTH_NPC_IDS = new Set([NpcIdentifiers.DENULTH, NpcIdentifiers.DENULTH_2]);
  const EOHRIC_NPC_ID = NpcIdentifiers.EOHRIC;
  const HAROLD_NPC_ID = NpcIdentifiers.HAROLD;
  const SABA_NPC_ID = NpcIdentifiers.SABA;
  const TENZING_NPC_ID = NpcIdentifiers.TENZING;
  const DUNSTAN_NPC_ID = NpcIdentifiers.DUNSTAN;
  const ARCHER_NPC_IDS = new Set([
    NpcIdentifiers.ARCHER_3,
    NpcIdentifiers.ARCHER_4,
    NpcIdentifiers.ARCHER_5,
  ]);

  const VARP_DEATH_PLATEAU = 314;
  const STAGE_STARTED = 10;
  const STAGE_EOHRIC = 20;
  const STAGE_HAROLD = 30;
  const STAGE_WEAKNESS = 40;
  const STAGE_ALE = 50;
  const STAGE_IOU = 55;
  const STAGE_COMBINATION = 60;
  const STAGE_ROOM = 65;
  const STAGE_SABA = 70;
  const STAGE_CLIMBING_BOOTS = 72;
  const STAGE_DUNSTAN = 73;
  const STAGE_BOOTS = 75;
  const STAGE_MAP = 77;
  const STAGE_SCOUTED = 78;
  const STAGE_COMPLETE = 80;
  /** Live's varp value from the balls placed until the quest is done (see the header). */
  const WIRE_EQUIPMENT_ROOM = 70;
  const wireStage = (stage) => (stage >= STAGE_ROOM && stage < STAGE_COMPLETE ? WIRE_EQUIPMENT_ROOM : stage);

  const BREAD_ITEM_ID = ItemIdentifiers.BREAD;
  const TROUT_ITEM_ID = ItemIdentifiers.TROUT;
  const IRON_BAR_ITEM_ID = ItemIdentifiers.IRON_BAR;
  const ASGARNIAN_ALE_ITEM_ID = ItemIdentifiers.ASGARNIAN_ALE;
  const BLURBERRY_SPECIAL_ITEM_ID = ItemIdentifiers.BLURBERRY_SPECIAL;
  const PREMADE_BLURBERRY_ITEM_ID = ItemIdentifiers.PREMADE_BLURB_SP;
  const DRUNK_ATTRIBUTE = "death-plateau:harold-drunk";
  const GAMBLE_BANK_ATTRIBUTE = "death-plateau:harold-coins";
  const GAMBLE_IOU_ATTRIBUTE = "death-plateau:harold-owes-iou";
  const CERTIFICATE_DELIVERED_ATTRIBUTE = "death-plateau:certificate-delivered";
  const CERTIFICATE_ISSUED_ATTRIBUTE = "death-plateau:certificate-issued";
  const PUZZLE_ATTRIBUTE = "death-plateau:stone-balls";
  const MAP_RECEIVED_ATTRIBUTE = "death-plateau:map-received";
  const MAP_DELIVERED_ATTRIBUTE = "death-plateau:map-delivered";
  const COMBINATION_DELIVERED_ATTRIBUTE = "death-plateau:combination-delivered";
  const EQUIPMENT_DOOR_ID = ObjectIdentifiers.LARGE_DOOR_23;
  const MECHANISM_IDS = new Set([ObjectIdentifiers.STONE_MECHANISM, ObjectIdentifiers.STONE_MECHANISM_2]);
  // Cache 241 ball colours; Wiki's arrangement on the cache's six mechanism tiles.
  const BALL_IDS = [ItemIdentifiers.STONE_BALL, ItemIdentifiers.STONE_BALL_2, ItemIdentifiers.STONE_BALL_3, ItemIdentifiers.STONE_BALL_4, ItemIdentifiers.STONE_BALL_5];
  const BALL_SOLUTION = new Map([
    ["2894,3563", BALL_IDS[0]], ["2894,3562", BALL_IDS[1]],
    ["2895,3562", BALL_IDS[2]], ["2895,3563", BALL_IDS[3]], ["2895,3564", BALL_IDS[4]],
  ]);
  const PUZZLE_BOUNDS = new Boundary(2893, 2896, 3561, 3565, 0);
  // Wiki: continue east past the second goat. Quest Helper marks the endpoint at 2865,3609.
  const SCOUT_BOUNDS = new Boundary(2864, 2870, 3608, 3612, 0);
  const SCOUTED_MESSAGES = ["You can see that there are no trolls on the secret path.", "You should go and speak to Denulth."];
  const UNLOCK_SOUND = 1473; // unlock_and_move
  const COMBINATION_ITEM_ID = ItemIdentifiers.COMBINATION;
  const COMBINATION_SCROLL = "messagescroll_handwriting";
  const COMBINATION_LINES = [
    "Red is North of Blue. Yellow is South of Purple.",
    "Green is North of Purple. Blue is West of",
    "Yellow. Purple is East of Red.",
  ];
  const IOU_ITEM_ID = ItemIdentifiers.IOU;
  const SECRET_WAY_MAP_ITEM_ID = ItemIdentifiers.SECRET_WAY_MAP;
  const CLIMBING_BOOTS_ITEM_ID = ItemIdentifiers.CLIMBING_BOOTS;
  const SPIKED_BOOTS_ITEM_ID = ItemIdentifiers.SPIKED_BOOTS;
  const CERTIFICATE_ITEM_ID = ItemIdentifiers.CERTIFICATE_2;
  const COINS_ITEM_ID = ItemIdentifiers.COINS;
  const HAROLD_DOOR_ID = ObjectIdentifiers.DOOR_115;
  // RSProx 3252 (castle) and 3247 (inn): these stairs change floors without a climb animation.
  const STAIRS = new Map([
    [ObjectIdentifiers.STAIRS_23, { from: [2897, 3566, 0], to: [2897, 3569, 1] }],
    [ObjectIdentifiers.STAIRS_22, { from: [2897, 3567, 1], to: [2897, 3565, 0] }],
    [ObjectIdentifiers.STAIRCASE_79, { from: [2914, 3539, 0], to: [2914, 3542, 1] }],
    [ObjectIdentifiers.STAIRCASE_82, { from: [2914, 3540, 1], to: [2914, 3538, 0] }],
  ]);
  const CLIMBING_BOOTS_PRICE = 12;
  const BUY_CLIMBING_BOOTS_IDS = new Set(["FgkYXO", "7mwtJo"]);

  const COMPLETE_ACTION_IDS = new Set(["-0mf7N", "IRymYG"]);

  /** Transcript message ids that hand the player a key item (the dump repeats each line). */
  const GIVE_IOU_IDS = new Set(["4p9H2-", "MBm6Sz", "mhKulF", "wAz_jn", "23tpMt", "mUS50D"]);
  // Each hand-out acts on its item box (the first of a box/chat pair), so the item arrives with the box.
  const GIVE_MAP_IDS = new Set(["yDYvE0", "U16B4S", "MtULDz", "TgL2Wy"]);
  // A lost pair's replacement; the first pair comes with the player's own line (AGREE_TO_ERRANDS).
  const GIVE_CLIMBING_BOOTS_IDS = new Set(["gUxInm"]);
  // From "You give Dunstan an iron bar and the climbing boots." on: live swaps them on that box's tick (rsprox local 1001800 tick 25101).
  const GIVE_SPIKED_BOOTS_IDS = new Set(["kH8gZk", "V1M373", "AuWfYt", "MKP0WU", "1TFYaK", "WryBLk"]);
  const GIVE_CERTIFICATE_IDS = new Set(["KZG0PG", "VuuQKK"]);

  /** Hand-over lines that consume what the transcript says the player gives. */
  const READ_IOU_STEP_ID = "abx6jE";
  const GIVE_DENULTH_MAP_STEP_ID = "sdE5c5";
  const GIVE_DENULTH_COMBINATION_STEP_ID = "liaDgz";
  const GIVE_ALE_STEP_IDS = new Set(["_ELP6x", "7gOtrA", "apqfHp"]); // apqfHp: the after-quest drink
  const GIVE_BLURBERRY_STEP_ID = "VZS4Rq";
  const GIVE_CERTIFICATE_STEP_ID = "jmuuX8";

  const GAMBLE_IOU_MINIMUM = 60;
  const GAMBLE_MAXIMUM = 1000;
  // Wiki quick guide: a 101-coin win immediately bankrupts Harold.
  const HAROLD_STARTING_COINS = 100;
  const GAMBLING_INTERFACE = "Gambling";
  const GAMBLE_GROUP = CacheDefinitions.getInterfaceId("death_dice");
  const GAMBLE_FINISH_VARIANT = "finding-the-combination-finishing-a-gamble";
  const gambles = new WeakMap();
  const HAROLD_PILE_VARP = 261; // if1
  const PLAYER_PILE_VARP = 262; // if2
  /** Coins' stack models (2, 3, 4, 5, 25, 100, 250, 1000, 10000): 101 coins is pile 7, as live sends it. */
  const COIN_PILE_THRESHOLDS = [2, 3, 4, 5, 25, 100, 250, 1000, 10000];
  const DICE_TICKS = 3;
  const DICE_SOUND = 1475; // dice_shake
  const MAINMODAL_OPEN_SCRIPT = 2524; // toplevel_mainmodal_open
  // Jingles: "Bad Roll" 93 (rsprox local 1001800 tick 24375); "Lucky Win" 94 (Wiki: Lucky Win (Death Plateau), cacheid).
  const LOSE_JINGLE = 93;
  const WIN_JINGLE = 94;
  // A tie: rsprox.com 105a3ef2f012432689795ce221c7ac21 tick 10151, with no jingle.
  const RESULT_TEXT = { win: "You win!", lose: "You lose!", draw: "No winner!" };
  const TENZING_SUPPLY_AMOUNT = 10;

  const COMPLETION_JINGLE = 152;

  let quest;

  const held = (player, itemId, amount = 1) =>
    player.getInventory().getAmount(itemId) >= amount;
  const hasBoots = (player) =>
    held(player, CLIMBING_BOOTS_ITEM_ID) || held(player, SPIKED_BOOTS_ITEM_ID);
  const hasMap = (player) => held(player, SECRET_WAY_MAP_ITEM_ID);
  const hasCombination = (player) => held(player, COMBINATION_ITEM_ID);
  const hasCertificate = (player) => held(player, CERTIFICATE_ITEM_ID);

  function giveIou(player) {
    const itemId = quest.getStage(player) >= STAGE_COMBINATION ? COMBINATION_ITEM_ID : IOU_ITEM_ID;
    if (!held(player, itemId)) player.getInventory().adds(itemId, 1);
    if (quest.getStage(player) < STAGE_IOU) quest.setStage(player, STAGE_IOU);
    if (held(player, itemId)) player.setAttribute(GAMBLE_IOU_ATTRIBUTE, false);
  }

  const gambleComponent = name => CacheDefinitions.getComponentId(`death_dice:death_gamble_${name}`);
  const gambleBank = player => player.getAttribute(GAMBLE_BANK_ATTRIBUTE) ?? HAROLD_STARTING_COINS;
  const canGamble = player => quest.getStage(player) >= STAGE_ALE && quest.getStage(player) < STAGE_IOU;
  const atGamble = (player, gamble) => {
    const location = player.getLocation();
    return location.x === gamble.x && location.y === gamble.y && location.z === gamble.z;
  };

  function enterWager(player) {
    player.getPacketSender().sendInterfaceRemoval();
    const gamble = { phase: "input", ...player.getLocation() };
    gambles.set(player, gamble);
    const input = { acceptsZero: true, acceptsNegative: true, execute(amount) {
      if (gambles.get(player) !== gamble || gamble.phase !== "input" || player.getEnteredAmountAction() !== input || !canGamble(player) || !atGamble(player, gamble)) return;
      if (!Number.isSafeInteger(amount) || amount < 0) amount = 0;
      gamble.amount = amount;
      gamble.phase = "offer";
      const variant = player.getAttribute(DRUNK_ATTRIBUTE) === true
        ? "finding-the-combination-talking-to-harold-after-giving-him-a-blurberry-special"
        : "finding-the-combination-talking-to-harold-after-learning-his-weakness";
      // Resume the canonical validation and pre-roll lines after the amount prompt.
      startTranscript(api, player, HAROLD_NPC_ID, "Death Plateau", variant, steps => {
        const branch = steps.find(step => step.type === "choice")?.options.find(option => option.text === "Would you like to gamble?")?.steps ?? [];
        return branch.slice(branch.findIndex(step => step.type === "input") + 1);
      });
    } };
    player.setEnteredAmountAction(input);
    player.getPacketSender().sendEnterAmountPrompt("Enter amount:");
  }

  function openGamble(player) {
    const gamble = gambles.get(player);
    if (!gamble || gamble.phase !== "offer" || !canGamble(player) || !atGamble(player, gamble)) return;
    const amount = gamble.amount;
    if (amount < 1 || amount > GAMBLE_MAXIMUM || !held(player, COINS_ITEM_ID, amount)) return;
    player.getPacketSender().sendInterfaceRemoval();
    gamble.phase = "harold";
    gamble.bank = gambleBank(player);
    gamble.drunk = player.getAttribute(DRUNK_ATTRIBUTE) === true;
    gamble.harold = [rollDie(), rollDie()];
    // Harold's warning: leaving after his first roll forfeits the stake.
    player.getInventory().deleteNumber(COINS_ITEM_ID, amount);
    player.setAttribute(GAMBLE_BANK_ATTRIBUTE, gamble.bank + amount);
    // rsprox local 1001800 ticks 24357-24366 (and 1001683): both coin piles by varps if1/if2, the four dice idle,
    // Roll and Continue hidden, the names and stakes, then Harold's dice a die every 3 ticks with dice_shake,
    // and Roll 3 ticks after his second.
    const sender = player.getPacketSender();
    sender.sendConfig(HAROLD_PILE_VARP, coinPile(amount));
    sender.sendConfig(PLAYER_PILE_VARP, coinPile(amount));
    sender.sendString("Harold rolls...", gambleComponent("result"));
    for (const dice of ["harold_dice1", "harold_dice2", "player_dice1", "player_dice2"]) {
      sender.sendInterfaceAnimation(gambleComponent(dice), CacheDefinitions.getSeqId("dice_idle"));
    }
    sender.sendInterfaceDisplayState(gambleComponent("roll"), true);
    sender.sendInterfaceDisplayState(gambleComponent("continue"), true);
    sender.sendString(player.getDisplayName(), gambleComponent("playername"));
    sender.sendString(String(amount), gambleComponent("harold_stake"));
    sender.sendString(String(amount), gambleComponent("player_stake"));
    sender.sendInterfaceScript(MAINMODAL_OPEN_SCRIPT, [-1, -1]);
    sender.sendInterface(GAMBLE_GROUP);
    rollDice(player, gamble, "harold", gamble.harold, () => {
      gamble.phase = "roll";
      sender.sendInterfaceDisplayState(gambleComponent("roll"), false);
      sender.sendString("Your roll...", gambleComponent("result"));
    });
  }

  /** One side's two dice, DICE_TICKS apart with dice_shake, then `done` DICE_TICKS after the second. */
  function rollDice(player, gamble, side, dice, done) {
    const { TaskManager, CountdownTask } = api.core;
    const sender = player.getPacketSender();
    const still = () => gambles.get(player) === gamble && player.getInterfaceId() === GAMBLE_GROUP;
    const throwDie = (die) => {
      sender.sendInterfaceAnimation(gambleComponent(`${side}_dice${die}`), CacheDefinitions.getSeqId(`dice_roll_${dice[die - 1]}`));
      sender.sendSound(DICE_SOUND, 1, 0);
    };
    const at = (ticks, action) => TaskManager.submit(new CountdownTask(player, ticks, () => { if (still()) action(); }));
    // Harold throws his first die DICE_TICKS after the interface opens; the player's lands on the Roll click.
    const first = side === "harold" ? DICE_TICKS : 0;
    if (first) at(first, () => throwDie(1));
    else throwDie(1);
    at(first + DICE_TICKS, () => throwDie(2));
    at(first + DICE_TICKS * 2, done);
  }

  /** The coin pile model the dice interface shows for a stake: if1/if2 pick death_gamble_*_gold1-10. */
  function coinPile(amount) {
    return 1 + COIN_PILE_THRESHOLDS.filter((threshold) => amount >= threshold).length;
  }

  const rollDie = () => Math.floor(Math.random() * 6) + 1;

  function gambleClick(event) {
    const { player, buttonId } = event;
    if ((buttonId >>> 16) !== GAMBLE_GROUP) return;
    const roll = buttonId === gambleComponent("roll_button");
    const next = buttonId === gambleComponent("continue_button");
    if (!roll && !next) return;
    event.handled = true;
    const gamble = gambles.get(player);
    if (!gamble || player.getInterfaceId() !== GAMBLE_GROUP || !canGamble(player) || !atGamble(player, gamble)) return;
    if (roll && gamble.phase === "roll") {
      gamble.phase = "player";
      const dice = [rollDie(), rollDie()];
      const total = dice[0] + dice[1], opponent = gamble.harold[0] + gamble.harold[1];
      // shortcut: the one recorded tie is a drunk Harold's, who pays anyway; refund a sober one until verified.
      gamble.draw = !gamble.drunk && total === opponent;
      gamble.won = gamble.drunk || total > opponent;
      gamble.outOfMoney = gamble.won && gamble.amount > gamble.bank && gamble.amount >= GAMBLE_IOU_MINIMUM;
      if (gamble.won || gamble.draw) {
        const winnings = gamble.won ? Math.min(gamble.amount, gamble.bank) : 0;
        player.getInventory().forceAdd(player, new Item(COINS_ITEM_ID, gamble.amount + winnings));
        player.setAttribute(GAMBLE_BANK_ATTRIBUTE, gamble.bank - winnings);
      }
      if (gamble.outOfMoney) player.setAttribute(GAMBLE_IOU_ATTRIBUTE, true);
      const sender = player.getPacketSender();
      sender.sendInterfaceDisplayState(gambleComponent("roll"), true);
      // Ticks 24369-24375: the player's dice as Harold's, then Continue with the dice's own verdict and its jingle.
      // A drunk Harold still pays out on "You lose!" (both recordings, 101 coins): he can't count.
      const shown = total > opponent ? "win" : total < opponent ? "lose" : "draw";
      rollDice(player, gamble, "player", dice, () => {
        gamble.phase = "result";
        sender.sendInterfaceDisplayState(gambleComponent("continue"), false);
        sender.sendString(RESULT_TEXT[shown], gambleComponent("result"));
        if (shown !== "draw") sender.sendJingle(shown === "win" ? WIN_JINGLE : LOSE_JINGLE);
      });
    } else if (next && gamble.phase === "result") {
      gamble.phase = "outro";
      player.getPacketSender().sendInterfaceRemoval();
      if (!gamble.draw) startTranscript(api, player, HAROLD_NPC_ID, "Death Plateau", GAMBLE_FINISH_VARIANT);
    }
  }

  function closeGamble({ player, interfaceId }) {
    if (interfaceId !== GAMBLE_GROUP) return;
    if (gambles.get(player)?.phase !== "outro") gambles.delete(player);
  }

  function forgetGamble({ player }) {
    gambles.delete(player);
  }

  const mapReceived = player => player.getAttribute(MAP_RECEIVED_ATTRIBUTE) === true || quest.getStage(player) >= STAGE_MAP || hasMap(player);
  const readyToFinish = player => quest.getStage(player) >= STAGE_SCOUTED &&
    (hasMap(player) || player.getAttribute(MAP_DELIVERED_ATTRIBUTE) === true) &&
    (hasCombination(player) || player.getAttribute(COMBINATION_DELIVERED_ATTRIBUTE) === true);

  function buildJournal(player, questHandle) {
    return journalLines({
      stage: questHandle.getStage(player),
      haroldDrunk: player.getAttribute(DRUNK_ATTRIBUTE) === true,
      certificate: hasCertificate(player),
      certificateDelivered: player.getAttribute(CERTIFICATE_DELIVERED_ATTRIBUTE) === true,
      mapReceived: mapReceived(player),
    });
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.ATTACK, 3000);
  }

  /** Denulth, Tenzing and Dunstan also front Troll Stronghold once Death Plateau is done. */
  function trollStrongholdActive(player) {
    const trollStronghold = getRegisteredQuests().find((entry) => entry.key === "troll_stronghold");
    return Boolean(trollStronghold && trollStronghold.isStarted(player) && !trollStronghold.isComplete(player));
  }

  function sharedWithTrollStronghold(npcId) {
    return DENULTH_NPC_IDS.has(npcId) || npcId === TENZING_NPC_ID || npcId === DUNSTAN_NPC_ID;
  }

  /** Troll Romance also owns Tenzing once it starts; its flower dialogue must not be masked here. */
  function trollRomanceActive(player) {
    const trollRomance = getRegisteredQuests().find((entry) => entry.key === "troll_romance");
    return Boolean(trollRomance && trollRomance.isStarted(player) && !trollRomance.isComplete(player));
  }

  /** Which transcript variant each speaker plays, by quest stage. */
  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (npcId === TENZING_NPC_ID && trollRomanceActive(player)) return null;
    if (npcId === TENZING_NPC_ID && quest.isComplete(player) && !trollStrongholdActive(player)) {
      return { page: "Tenzing", variant: "after-death-plateau" };
    }
    if (sharedWithTrollStronghold(npcId) && (quest.isComplete(player) || trollStrongholdActive(player))) {
      return null;
    }
    if (DENULTH_NPC_IDS.has(npcId)) {
      if (stage === 0) return "getting-started-talking-to-denulth";
      if (stage < STAGE_ROOM) return "getting-started-talking-to-denulth-again";
      if (stage >= STAGE_SCOUTED) {
        return "finishing-up-talking-to-denulth-after-opening-the-equipment-room-and-exploring-the-path";
      }
      if (stage >= STAGE_DUNSTAN && stage < STAGE_BOOTS && !hasCertificate(player)
        && player.getAttribute(CERTIFICATE_DELIVERED_ATTRIBUTE) !== true) {
        return player.getAttribute(CERTIFICATE_ISSUED_ATTRIBUTE) === true
          ? "new-route-up-death-plateau-talking-to-denulth-after-losing-the-certificate"
          : "new-route-up-death-plateau-talking-to-denulth-after-talking-to-dunstan";
      }
      return "new-route-up-death-plateau-talking-to-denulth-after-opening-the-equipment-room";
    }
    if (npcId === EOHRIC_NPC_ID) {
      if (stage >= STAGE_ROOM) {
        return "finding-the-combination-talking-to-eohric-after-opening-the-equipment-room";
      }
      if (stage >= STAGE_WEAKNESS) return "finding-the-combination-talking-to-eohric-again-after-learning-harold-s-weakness";
      if (stage >= STAGE_HAROLD) return "finding-the-combination-talking-to-eohric-after-talking-to-harold";
      if (stage >= STAGE_EOHRIC) return "finding-the-combination-talking-to-eohric-talking-to-eohric-again";
      return "finding-the-combination-talking-to-eohric";
    }
    if (npcId === HAROLD_NPC_ID) {
      // After the quest Harold is just the Burthorpe inn's dice player: buy him his ale and he burps.
      if (quest.isComplete(player)) {
        return { page: "Harold", variant: "standard-dialogue-after-death-plateau" };
      }
      if (stage >= STAGE_ALE && stage < STAGE_COMBINATION && !held(player, IOU_ITEM_ID) && !hasCombination(player) && player.getAttribute(GAMBLE_IOU_ATTRIBUTE) === true) {
        gambles.set(player, { phase: "outro", won: true, outOfMoney: true, drunk: player.getAttribute(DRUNK_ATTRIBUTE) === true });
        return GAMBLE_FINISH_VARIANT;
      }
      if (stage >= STAGE_IOU) {
        if (!hasCombination(player) && !held(player, IOU_ITEM_ID)) return "finding-the-combination-talking-to-harold-after-losing-the-iou";
        return player.getAttribute(DRUNK_ATTRIBUTE) === true
          ? "finding-the-combination-talking-to-harold-while-still-holding-the-iou-if-harold-is-drunk"
          : "finding-the-combination-talking-to-harold-while-still-holding-the-iou-if-harold-is-not-drunk";
      }
      // His first two talks offer the drink too: drunk before his ale, he is still asked about the guard duty, or the quest stops there.
      if (stage >= STAGE_ALE && player.getAttribute(DRUNK_ATTRIBUTE) === true) return "finding-the-combination-talking-to-harold-after-giving-him-a-blurberry-special";
      if (stage >= STAGE_ALE) return "finding-the-combination-talking-to-harold-after-giving-him-an-asgarnian-ale";
      if (stage >= STAGE_WEAKNESS) return "finding-the-combination-talking-to-harold-after-learning-his-weakness";
      if (stage >= STAGE_HAROLD) return "finding-the-combination-talking-to-harold-again";
      return "finding-the-combination-talking-to-harold";
    }
    if (npcId === SABA_NPC_ID) {
      // Once Death Plateau is done Saba asks after the trolls; once Troll Stronghold has begun, he berates the player instead.
      if (quest.isComplete(player)) {
        const trollStronghold = getRegisteredQuests().find((entry) => entry.key === "troll_stronghold");
        return trollStronghold?.isStarted(player)
          ? { page: "Saba", variant: "standard-dialogue-after-starting-troll-stronghold" }
          : { page: "Saba", variant: "standard-dialogue-after-death-plateau" };
      }
      if (stage === STAGE_ROOM) quest.setStage(player, STAGE_SABA);
      if (stage >= STAGE_SABA) return "new-route-up-death-plateau-talking-to-saba-after-getting-the-map";
      if (stage >= STAGE_ROOM) return "new-route-up-death-plateau-talking-to-saba";
      return "new-route-up-death-plateau-talking-to-saba-before-visiting-tenzing";
    }
    if (npcId === TENZING_NPC_ID) {
      if (mapReceived(player) && !hasMap(player)) return "new-route-up-death-plateau-talking-to-tenzing-after-losing-the-map";
      if (stage >= STAGE_SCOUTED) return "finishing-up-talking-to-tenzing-after-scouting-the-path";
      if (hasMap(player)) return "new-route-up-death-plateau-talking-to-tenzing-while-holding-the-map";
      if (stage >= STAGE_SABA) {
        if (!hasBoots(player)) {
          return stage >= STAGE_CLIMBING_BOOTS
            ? "new-route-up-death-plateau-talking-to-tenzing-without-climbing-or-spiked-boots"
            : "new-route-up-death-plateau-talking-to-tenzing";
        }
        return "new-route-up-death-plateau-talking-to-tenzing-while-holding-climbing-or-spiked-boots";
      }
      return "new-route-up-death-plateau-talking-to-tenzing-before-fixing-the-boots";
    }
    if (npcId === DUNSTAN_NPC_ID) {
      if (stage >= STAGE_BOOTS) {
        return held(player, SPIKED_BOOTS_ITEM_ID)
          ? "new-route-up-death-plateau-talking-to-dunstan-after-getting-the-spiked-boots"
          : "new-route-up-death-plateau-talking-to-dunstan-before-getting-the-spiked-boots";
      }
      if (stage >= STAGE_DUNSTAN) {
        if (player.getAttribute(CERTIFICATE_DELIVERED_ATTRIBUTE) === true) return "new-route-up-death-plateau-talking-to-dunstan-before-getting-the-spiked-boots";
        if (hasCertificate(player)) return "new-route-up-death-plateau-talking-to-dunstan-while-holding-the-certificate";
        return "new-route-up-death-plateau-talking-to-dunstan-again";
      }
      if (stage >= STAGE_CLIMBING_BOOTS) quest.setStage(player, STAGE_DUNSTAN);
      return "new-route-up-death-plateau-talking-to-dunstan";
    }
    if (ARCHER_NPC_IDS.has(npcId)) {
      return "finding-the-combination-talking-to-archer-upstairs-in-the-equipment-room";
    }
    // After the quest Breoca and Ceolburg give their relieved random talks instead of the troll-panic set
    // (Transcript:Breoca / Transcript:Ceolburg, "standard-dialogue-after-completing-death-plateau").
    if (quest.isComplete(player) && npcId === NpcIdentifiers.BREOCA) {
      return { page: "Breoca", variant: "standard-dialogue-after-completing-death-plateau" };
    }
    if (quest.isComplete(player) && npcId === NpcIdentifiers.CEOLBURG) {
      return { page: "Ceolburg", variant: "standard-dialogue-after-completing-death-plateau" };
    }
    // The other Burthorpe townsfolk have the same relieved random set after the quest.
    if (quest.isComplete(player) && npcId === NpcIdentifiers.HILD_2) {
      return { page: "Hild", variant: "standard-dialogue-after-completing-death-plateau" };
    }
    if (quest.isComplete(player) && npcId === NpcIdentifiers.HYGD) {
      return { page: "Hygd", variant: "standard-dialogue-after-completing-death-plateau" };
    }
    if (quest.isComplete(player) && npcId === NpcIdentifiers.OCGA) {
      return { page: "Ocga", variant: "standard-dialogue-after-completing-death-plateau" };
    }
    if (quest.isComplete(player) && npcId === NpcIdentifiers.PENDA) {
      return { page: "Penda", variant: "standard-dialogue-after-completing-death-plateau" };
    }
    return null;
  }

  /** Answer the page's prose conditions. */
  function answerCondition({ player, npcId, text }) {
    const value = String(text).toLowerCase();
    if (npcId === TENZING_NPC_ID && quest.isComplete(player)) {
      if (value.includes("does not have enough coins") || value.includes("does not have enough money")) return !held(player, COINS_ITEM_ID, CLIMBING_BOOTS_PRICE);
      if (value.includes("has enough coins") || value.includes("has 12 gp")) return held(player, COINS_ITEM_ID, CLIMBING_BOOTS_PRICE);
    }
    // Same shared speakers as selectVariant: once Troll Stronghold owns them, its conditions are not ours.
    if (sharedWithTrollStronghold(npcId) && (quest.isComplete(player) || trollStrongholdActive(player))) {
      return null;
    }
    const has = (itemId, amount = 1) => held(player, itemId, amount);
    const gamble = gambles.get(player);
    if (npcId === HAROLD_NPC_ID) {
      if (value === "if harold is not drunk and harold wins:") return !!gamble && !gamble.drunk && !gamble.won;
      if (value === "if harold is not drunk and the player wins:") return !!gamble && !gamble.drunk && gamble.won;
      if (value === "if harold still has money:") return !!gamble && !gamble.outOfMoney;
      if (value === "if harold is out of money:") return !!gamble?.outOfMoney;
      if (value.includes("if the player enters 0")) return gamble?.amount === 0;
      if (value.includes("if the player enters more than they are holding")) return gamble?.amount > player.getInventory().getAmount(COINS_ITEM_ID);
      if (value.includes("if the player enters more than 1000")) return gamble?.amount > GAMBLE_MAXIMUM;
    }
    if (value === "if harold is drunk:") return player.getAttribute(DRUNK_ATTRIBUTE) === true;
    if (value === "if harold is not drunk:") return player.getAttribute(DRUNK_ATTRIBUTE) !== true;
    if (value.includes("does not have an asgarnian ale") || value.includes("doesn't have an asgarnian ale")) return !has(ASGARNIAN_ALE_ITEM_ID);
    if (value.includes("has an asgarnian ale")) return has(ASGARNIAN_ALE_ITEM_ID);
    if (value.includes("does not have a blurberry special")) return !has(BLURBERRY_SPECIAL_ITEM_ID) && !has(PREMADE_BLURBERRY_ITEM_ID);
    if (value.includes("has not yet read the iou")) return quest.getStage(player) < STAGE_COMBINATION;
    if (value.includes("has read the iou")) return quest.getStage(player) >= STAGE_COMBINATION;
    if (value.includes("has the boots and an iron bar")) return hasBoots(player) && has(IRON_BAR_ITEM_ID);
    if (value.includes("neither climbing boots nor iron bar"))
      return !hasBoots(player) && !has(IRON_BAR_ITEM_ID);
    if (value.includes("does not have the climbing boots")) return !hasBoots(player);
    if (value.includes("does not have an iron bar")) return !has(IRON_BAR_ITEM_ID);
    if (value.includes("missing spiked boots, bread, and trout"))
      return !has(SPIKED_BOOTS_ITEM_ID) && !has(BREAD_ITEM_ID, TENZING_SUPPLY_AMOUNT) && !has(TROUT_ITEM_ID, TENZING_SUPPLY_AMOUNT);
    if (value.includes("missing spiked boots and bread"))
      return !has(SPIKED_BOOTS_ITEM_ID) && !has(BREAD_ITEM_ID, TENZING_SUPPLY_AMOUNT);
    if (value.includes("missing spiked boots and trout"))
      return !has(SPIKED_BOOTS_ITEM_ID) && !has(TROUT_ITEM_ID, TENZING_SUPPLY_AMOUNT);
    if (value.includes("missing bread and trout"))
      return !has(BREAD_ITEM_ID, TENZING_SUPPLY_AMOUNT) && !has(TROUT_ITEM_ID, TENZING_SUPPLY_AMOUNT);
    if (value.includes("missing spiked boots")) return !has(SPIKED_BOOTS_ITEM_ID);
    if (value.includes("missing bread")) return !has(BREAD_ITEM_ID, TENZING_SUPPLY_AMOUNT);
    if (value.includes("missing trout")) return !has(TROUT_ITEM_ID, TENZING_SUPPLY_AMOUNT);
    if (value.includes("doesn't have the map")) return !hasMap(player) && player.getAttribute(MAP_DELIVERED_ATTRIBUTE) !== true;
    if (value.includes("has the map")) return hasMap(player) || player.getAttribute(MAP_DELIVERED_ATTRIBUTE) === true;
    if (value.includes("doesn't have the combination")) return !hasCombination(player) && player.getAttribute(COMBINATION_DELIVERED_ATTRIBUTE) !== true;
    if (value.includes("has the combination")) return hasCombination(player) || player.getAttribute(COMBINATION_DELIVERED_ATTRIBUTE) === true;
    if (value.startsWith("if the player has not turned in all the items"))
      return !readyToFinish(player);
    if (value.startsWith("if the player has turned in all the items"))
      return readyToFinish(player);
    return null;
  }

  /**
   * The lines live moves varp 314 on, by speaker (five rsprox.com recordings, docs/quests/death-plateau/README.md;
   * 617bcca175814499a883d0959ff2959c ticks 2233, 2291, 2380 and 2438). A talk that ends before its line changes nothing.
   */
  const STAGE_LINES = [
    { npcIds: DENULTH_NPC_IDS, line: "Well citizen, the Prince is fond of puzzles.", from: 0, to: STAGE_STARTED },
    { npcIds: new Set([EOHRIC_NPC_ID]), line: "Harold is staying at the Toad and Chicken.", from: STAGE_STARTED, to: STAGE_EOHRIC },
    { npcIds: new Set([HAROLD_NPC_ID]), line: "I don't want to talk about it!", from: STAGE_EOHRIC, to: STAGE_HAROLD },
    { npcIds: new Set([EOHRIC_NPC_ID]), line: "Hmm. Harold has got in trouble a few times", from: STAGE_HAROLD, to: STAGE_WEAKNESS },
  ];
  /** The player's line that brings Tenzing's boots; his box comes two lines later (617bcca1 ticks 2945-2952). */
  const AGREE_TO_ERRANDS = "OK, I'll get those for you.";

  /** The line event arrives as the conversation is built; `before` runs as the line comes up. */
  function advanceOnLine(request) {
    if (request.playing?.page !== PAGE) return;
    const { player, npcId } = request;
    const text = String(request.text ?? "");
    const stageLine = STAGE_LINES.find(({ npcIds, line }) => npcIds.has(npcId) && text.startsWith(line));
    if (stageLine) {
      request.before = () => {
        if (quest.getStage(player) !== stageLine.from) return;
        quest.setStage(player, stageLine.to);
        if (stageLine.to === STAGE_STARTED) player.sendMessage(questStartMessage(player, PAGE));
      };
    } else if (npcId === TENZING_NPC_ID && request.step?.player === AGREE_TO_ERRANDS) {
      request.before = () => {
        if (quest.getStage(player) === STAGE_SABA) giveClimbingBoots(player);
      };
    }
  }

  /**
   * With a full pack the boots go to the floor: OSRS Wiki, Transcript:Death Plateau, "Drops to floor with no inventory
   * space." on Tenzing's replacement pair. No public recording has a full pack; the first pair does the same (inferred).
   */
  function giveClimbingBoots(player) {
    if (!hasBoots(player)) player.getInventory().forceAdd(player, new Item(CLIMBING_BOOTS_ITEM_ID, 1));
    if (quest.getStage(player) < STAGE_CLIMBING_BOOTS) quest.setStage(player, STAGE_CLIMBING_BOOTS);
  }

  /**
   * The transcript's message steps as live shows them (rsprox local 1001800, the whole quest): every hand-over is
   * an item box (objectbox 193, objectbox_double 11) and the knocks and Harold's drunken count a message box
   * (229), the Wiki's {{tbox}}. The chat line ({{mes}}) goes out with the box, so its twin step right after is
   * not sent again. Live also sends the line to chat for the singles marked `chat` (ticks 25023, 25089, 25206,
   * 24809); "some of your winnings" is the box alone (tick 24394).
   */
  function boxes() {
    const I = ItemIdentifiers;
    const box = (items, chat = true, also = []) => ({ items, chat, also });
    const statement = (chat) => ({ statement: true, chat, also: [] });
    return new Map([
      ["V7kRZ2", statement(false)], ["iNb2x7", statement(false)], ["fFxxw6", statement(false)],
      ["_ELP6x", box([I.ASGARNIAN_ALE])], ["7gOtrA", box([I.ASGARNIAN_ALE])], ["apqfHp", box([I.ASGARNIAN_ALE])],
      ["VZS4Rq", box([I.BLURBERRY_SPECIAL])],
      ["yRPY5M", box([I.COINS])], ["cDHDvP", box([I.COINS])], ["11H3eu", box([I.COINS])],
      ["3zkB8U", box([I.COINS], false)], ["qkdQJ5", box([I.COINS], false)],
      ["4p9H2-", box([I.IOU])], ["mhKulF", box([I.IOU])], ["mUS50D", box([I.IOU])],
      ["23tpMt", box([I.COMBINATION])],
      ["Xi5--z", statement(true)],
      ["abx6jE", box([I.COMBINATION])],
      ["aZ5-DY", box([I.CLIMBING_BOOTS])], ["gUxInm", box([I.CLIMBING_BOOTS])],
      ["KZG0PG", box([I.CERTIFICATE_2])], ["VuuQKK", box([I.CERTIFICATE_2])], ["jmuuX8", box([I.CERTIFICATE_2])],
      // Live sends both chat lines of these two-box hand-overs with the first box (ticks 25101, 25206).
      ["kH8gZk", box([I.IRON_BAR, I.CLIMBING_BOOTS], true, [SPIKED_BOOTS_LINE])], ["V1M373", box([I.IRON_BAR, I.CLIMBING_BOOTS], true, [SPIKED_BOOTS_LINE])],
      ["AuWfYt", box([I.SPIKED_BOOTS], false)], ["1TFYaK", box([I.SPIKED_BOOTS], false)],
      ["_ZbFCb", box([I.SPIKED_BOOTS], true, [SUPPLIES_LINE])], ["JM8S8J", box([I.TROUT, I.BREAD], false)],
      ["yDYvE0", box([I.SECRET_WAY_MAP])], ["U16B4S", box([I.SECRET_WAY_MAP])],
      ["sdE5c5", box([I.SECRET_WAY_MAP])], ["Q2Uby4", box([I.SECRET_WAY_MAP])],
      ["liaDgz", box([I.COMBINATION])],
    ]);
  }
  /** The {{mes}} twin of each box above: already sent with the box. */
  const BOX_TWIN_IDS = new Set(["w48gvR", "MCFkmH", "UxKTZP", "SCpELj", "QDcqJB", "MBm6Sz", "wAz_jn", "stq6Oo",
    "hYvfps", "FG69_B", "KY-HIs", "lDkvvH", "MKP0WU", "WryBLk", "MtULDz", "TgL2Wy", "7xljsT", "xJt9eP", "M5RtpC"]);
  let BOXES;
  const SPIKED_BOOTS_LINE = "Dunstan has given you the spiked boots.";
  const SUPPLIES_LINE = "You give Tenzing the loaves of bread and the cooked trout.";

  const PAGE = "Death Plateau";
  const WEAKNESS_VARIANT = "finding-the-combination-talking-to-harold-after-learning-his-weakness";
  const EAT_ANIMATION = 829; // human_eat
  const STUNNED_GRAPHIC = 80; // stunned
  const STUNNED_HEIGHT = 124;
  /**
   * Harold drinks once the player continues past the hand-over box, then speaks (ticks after that continue).
   * Ale, rsprox local 1001800 ticks 24266-24271: human_eat at +2, "Arrh. That hit the spot!" at +5. Blurberry,
   * ticks 24311-24321: human_eat at +1, his overhead "Wow!" at +4, the stunned spotanim at height 124 at +7,
   * "Now THAT hit the spot!" at +10. Keyed by the twin step that follows each box.
   */
  const DRINK_SCENES = new Map([
    ["w48gvR", { eat: 2, resume: 5 }],
    ["MCFkmH", { eat: 1, wow: 4, stunned: 7, resume: 10 }],
  ]);

  /** The steps that follow step `id` in its own list, wherever it is nested. */
  function stepsAfter(steps, id) {
    if (!Array.isArray(steps)) return null;
    const index = steps.findIndex((step) => step?.id === id);
    if (index >= 0) return steps.slice(index + 1);
    for (const step of steps) {
      const found = stepsAfter(step?.steps, id)
        ?? (step?.options ?? []).reduce((hit, option) => hit ?? stepsAfter(option.steps, id), null);
      if (found) return found;
    }
    return null;
  }

  /** Holds the conversation while Harold drinks, then plays the rest of the branch (see DRINK_SCENES). */
  function drinkScene(request, scene) {
    const { player, npc } = request;
    const { DialogueChainBuilder, ActionDialogue, TaskManager, CountdownTask, Animation, Graphic } = api.core;
    const manager = player.getDialogueManager();
    const waiting = new ActionDialogue(0, { execute: () => {} }, true);
    // The box closes on its continue, as live (ticks 24267, 24311); the idle entry holds the chain meanwhile.
    const sender = player.getPacketSender();
    const open = sender.getChatboxGroupId?.() ?? -1;
    if (open >= 0) sender.closeInterface(open);
    manager.startDialogues(new DialogueChainBuilder().add(waiting));
    const still = () => manager.getCurrent?.() === waiting;
    const at = (ticks, action) => TaskManager.submit(new CountdownTask(player, ticks, () => { if (still()) action(); }));
    if (npc) {
      at(scene.eat, () => npc.performAnimation(new Animation(EAT_ANIMATION)));
      if (scene.wow) at(scene.wow, () => npc.forceChat("Wow!"));
      if (scene.stunned) at(scene.stunned, () => npc.performGraphic(Graphic.atHeight(STUNNED_GRAPHIC, STUNNED_HEIGHT)));
    }
    at(scene.resume, () => startTranscript(api, player, HAROLD_NPC_ID, PAGE, WEAKNESS_VARIANT,
      (steps) => (stepsAfter(steps, request.stepId) ?? []).filter((step) => step.presentation !== "overhead"), npc));
  }

  /** How the page's message steps show (see boxes), and Harold's drinks. */
  function presentMessage(request) {
    if (request.kind !== "message" || request.end || request.handled) return;
    if (!request.pages?.some(({ page }) => page === PAGE)) return;
    BOXES ??= boxes();
    const shown = BOXES.get(request.stepId);
    if (shown) {
      request.box = shown.statement ? { statement: true } : { items: shown.items };
      if (shown.chat) [request.text, ...shown.also].forEach((line) => request.player.sendMessage(String(line ?? "")));
      return;
    }
    if (!BOX_TWIN_IDS.has(request.stepId)) return;
    request.handled = true;
    const scene = DRINK_SCENES.get(request.stepId);
    if (scene && request.npcId === HAROLD_NPC_ID) drinkScene(request, scene);
  }

  function handleAction(request) {
    handleQuestAction(request);
    presentMessage(request);
  }

  /** Lines: the stage changes, and Tenzing letting the player in. */
  function handleLine(request) {
    advanceOnLine(request);
    letInAtTenzingsDoor(request);
  }

  /** Transcript message hand-outs and the final hand-in. */
  function handleQuestAction(request) {
    const { player, npcId, stepId, step, action, target, kind } = request;

    if (npcId === HAROLD_NPC_ID && step?.type === "input") {
      request.handled = request.end = true;
      if (canGamble(player)) enterWager(player);
      return;
    }
    if (npcId === HAROLD_NPC_ID && action === "open_interface" && target === GAMBLING_INTERFACE) {
      request.handled = request.end = true;
      openGamble(player);
      return;
    }
    if (DENULTH_NPC_IDS.has(npcId) && COMPLETE_ACTION_IDS.has(stepId)) {
      if (readyToFinish(player)) {
        player.getInventory().deleteNumber(SECRET_WAY_MAP_ITEM_ID, 1);
        player.getInventory().deleteNumber(COMBINATION_ITEM_ID, 1);
        player.getInventory().deleteNumber(IOU_ITEM_ID, 1);
        quest.complete(player);
      }
      return;
    }
    // Only message events consume and hand out items.
    if (kind !== "message") return;
    if (npcId === HAROLD_NPC_ID && stepId === READ_IOU_STEP_ID && held(player, IOU_ITEM_ID)) {
      player.getInventory().deleteNumber(IOU_ITEM_ID, 1);
      if (!hasCombination(player)) player.getInventory().adds(COMBINATION_ITEM_ID, 1);
      if (quest.getStage(player) < STAGE_COMBINATION) quest.setStage(player, STAGE_COMBINATION);
      return;
    }
    if (stepId === GIVE_DENULTH_MAP_STEP_ID && DENULTH_NPC_IDS.has(npcId) && quest.getStage(player) >= STAGE_SCOUTED && hasMap(player)) {
      player.getInventory().deleteNumber(SECRET_WAY_MAP_ITEM_ID, 1);
      player.setAttribute(MAP_DELIVERED_ATTRIBUTE, true);
    }
    if (stepId === GIVE_DENULTH_COMBINATION_STEP_ID && DENULTH_NPC_IDS.has(npcId) && quest.getStage(player) >= STAGE_SCOUTED && hasCombination(player)) {
      player.getInventory().deleteNumber(COMBINATION_ITEM_ID, 1);
      player.setAttribute(COMBINATION_DELIVERED_ATTRIBUTE, true);
    }
    if (npcId === TENZING_NPC_ID && BUY_CLIMBING_BOOTS_IDS.has(stepId)) {
      const inventory = player.getInventory();
      const coins = inventory.getAmount(COINS_ITEM_ID);
      if (!quest.isComplete(player) || coins < CLIMBING_BOOTS_PRICE) {
        request.handled = request.end = true;
        return;
      }
      if (inventory.isFull() && coins > CLIMBING_BOOTS_PRICE) {
        inventory.full();
        request.handled = request.end = true;
        return;
      }
      inventory.deleteNumber(COINS_ITEM_ID, CLIMBING_BOOTS_PRICE);
      inventory.adds(CLIMBING_BOOTS_ITEM_ID, 1);
      return;
    }
    if (GIVE_ALE_STEP_IDS.has(stepId)) {
      player.getInventory().deleteNumber(ASGARNIAN_ALE_ITEM_ID, 1);
      if (quest.getStage(player) < STAGE_ALE) quest.setStage(player, STAGE_ALE);
      return;
    }
    if (stepId === GIVE_BLURBERRY_STEP_ID) {
      player.getInventory().deleteNumber(held(player, BLURBERRY_SPECIAL_ITEM_ID) ? BLURBERRY_SPECIAL_ITEM_ID : PREMADE_BLURBERRY_ITEM_ID, 1);
      player.setAttribute(DRUNK_ATTRIBUTE, true);
      return;
    }
    if (stepId === GIVE_CERTIFICATE_STEP_ID) {
      player.getInventory().deleteNumber(CERTIFICATE_ITEM_ID, 1);
      player.setAttribute(CERTIFICATE_DELIVERED_ATTRIBUTE, true);
      return;
    }
    if (GIVE_IOU_IDS.has(stepId)) {
      giveIou(player);
      return;
    }
    if (GIVE_CLIMBING_BOOTS_IDS.has(stepId)) {
      giveClimbingBoots(player);
      return;
    }
    if (npcId === TENZING_NPC_ID && GIVE_MAP_IDS.has(stepId)) {
      if (!mapReceived(player)) {
        if (!held(player, SPIKED_BOOTS_ITEM_ID) || !held(player, BREAD_ITEM_ID, TENZING_SUPPLY_AMOUNT) || !held(player, TROUT_ITEM_ID, TENZING_SUPPLY_AMOUNT)) {
          request.handled = request.end = true;
          return;
        }
        // Exchange together so closing the dialogue cannot strand the quest without boots.
        player.getInventory().deleteNumber(SPIKED_BOOTS_ITEM_ID, 1);
        player.getInventory().deleteNumber(BREAD_ITEM_ID, TENZING_SUPPLY_AMOUNT);
        player.getInventory().deleteNumber(TROUT_ITEM_ID, TENZING_SUPPLY_AMOUNT);
      }
      player.setAttribute(MAP_RECEIVED_ATTRIBUTE, true);
      if (!hasMap(player)) player.getInventory().adds(SECRET_WAY_MAP_ITEM_ID, 1);
      if (quest.getStage(player) < STAGE_MAP) quest.setStage(player, STAGE_MAP);
      return;
    }
    if (npcId === DUNSTAN_NPC_ID && GIVE_SPIKED_BOOTS_IDS.has(stepId)) {
      if (!held(player, SPIKED_BOOTS_ITEM_ID)) {
        if (!held(player, CLIMBING_BOOTS_ITEM_ID) || !held(player, IRON_BAR_ITEM_ID)) {
          request.handled = request.end = true;
          return;
        }
        player.getInventory().deleteNumber(IRON_BAR_ITEM_ID, 1);
        // In place (setId keeps the boots' meta: preset climbing boots make preset spiked boots).
        const converted = player.getInventory().getItems?.().find((item) => item?.getId() === CLIMBING_BOOTS_ITEM_ID);
        if (converted) converted.setId(SPIKED_BOOTS_ITEM_ID);
        else { player.getInventory().deleteNumber(CLIMBING_BOOTS_ITEM_ID, 1); player.getInventory().adds(SPIKED_BOOTS_ITEM_ID, 1); }
        player.getInventory().refreshItems?.();
      }
      if (quest.getStage(player) < STAGE_BOOTS) quest.setStage(player, STAGE_BOOTS);
      return;
    }
    if (GIVE_CERTIFICATE_IDS.has(stepId)) {
      if (!hasCertificate(player) && player.getAttribute(CERTIFICATE_DELIVERED_ATTRIBUTE) !== true) {
        player.getInventory().adds(CERTIFICATE_ITEM_ID, 1);
        if (hasCertificate(player)) player.setAttribute(CERTIFICATE_ISSUED_ATTRIBUTE, true);
        else request.handled = true;
      }
    }
  }

  function readIou(event) {
    if (event.itemId !== IOU_ITEM_ID || !held(event.player, IOU_ITEM_ID)) return false;
    return startTranscript(api, event.player, HAROLD_NPC_ID, "Death Plateau", "finding-the-combination-reading-the-iou");
  }

  function readCombination({ player, itemId }) {
    if (itemId !== COMBINATION_ITEM_ID || !hasCombination(player)) return false;
    const sender = player.getPacketSender();
    sender.sendInterface(CacheDefinitions.getInterfaceId(COMBINATION_SCROLL));
    // The handwritten note centers its three lines in the middle of the parchment.
    COMBINATION_LINES.forEach((line, index) => {
      sender.sendString(line, CacheDefinitions.getComponentId(`${COMBINATION_SCROLL}:messagescroll${index + 5}_hw`));
    });
    return true;
  }

  function useDrinkOnHarold(event) {
    if (event.npcId !== HAROLD_NPC_ID || ![ASGARNIAN_ALE_ITEM_ID, BLURBERRY_SPECIAL_ITEM_ID, PREMADE_BLURBERRY_ITEM_ID].includes(event.itemId)) return;
    const stage = quest.getStage(event.player);
    if (stage < STAGE_WEAKNESS || stage >= STAGE_IOU || !held(event.player, event.itemId)) return;
    if (event.itemId === ASGARNIAN_ALE_ITEM_ID && stage >= STAGE_ALE) return;
    if (event.itemId !== ASGARNIAN_ALE_ITEM_ID && stage < STAGE_ALE) return;
    const variant = "finding-the-combination-talking-to-harold-after-learning-his-weakness";
    const select = event.itemId === ASGARNIAN_ALE_ITEM_ID ? undefined : steps => steps
      .filter(step => step.type === "choice")
      .flatMap(step => step.options.find(option => option.text === "Can I buy you a drink?")?.steps ?? []);
    event.handled = startTranscript(api, event.player, HAROLD_NPC_ID, "Death Plateau", variant, select, event.target ?? null);
  }

  function mechanismKey(location) {
    const tile = new Location(location.x, location.y, location.z);
    return location.x >= 2894 && location.x <= 2895 && location.y >= 3562 && location.y <= 3564 && PUZZLE_BOUNDS.inside(tile)
      ? `${location.x},${location.y}` : null;
  }

  function syncPuzzle(player) {
    const manager = api.getItemOnGroundManager();
    for (const [key, itemId] of Object.entries(player.getAttribute(PUZZLE_ATTRIBUTE) ?? {})) {
      const [x, y] = key.split(",").map(Number);
      const tile = new Location(x, y, 0);
      if (!manager.getGroundItem(player.getUsername(), itemId, tile, player.getPrivateArea())) manager.registerNonGlobals(player, new Item(itemId, 1), tile);
    }
  }

  function placeBall(event) {
    if (!MECHANISM_IDS.has(event.objectId) || !BALL_IDS.includes(event.itemId)) return;
    const key = mechanismKey(event.location);
    if (!key || !held(event.player, event.itemId)) return;
    event.handled = true;
    const { player } = event;
    const inventory = player.getInventory();
    const balls = { ...(player.getAttribute(PUZZLE_ATTRIBUTE) ?? {}) };
    const previous = balls[key];
    const manager = api.getItemOnGroundManager();
    const tile = new Location(event.location.x, event.location.y, 0);
    if (previous) {
      const ground = manager.getGroundItem(player.getUsername(), previous, tile, player.getPrivateArea());
      if (ground) manager.deregister(ground);
    }
    inventory.deleteNumber(event.itemId, 1);
    if (previous) inventory.adds(previous, 1);
    balls[key] = event.itemId;
    player.setAttribute(PUZZLE_ATTRIBUTE, balls);
    syncPuzzle(player);
    if (quest.getStage(player) === STAGE_COMBINATION && Object.keys(balls).length === BALL_SOLUTION.size && [...BALL_SOLUTION].every(([position, id]) => balls[position] === id)) {
      // rsprox local 1001800 tick 24537: on the tick the fifth ball lands, the message, varp 314 60->70
      // and unlock_and_move (1473).
      player.sendMessage("The equipment room door has unlocked.");
      quest.setStage(player, STAGE_ROOM);
      player.getPacketSender().sendSound(UNLOCK_SOUND, 1, 0);
    }
  }

  function takePlacedBall(event) {
    const key = mechanismKey(event.location);
    const balls = { ...(event.player.getAttribute(PUZZLE_ATTRIBUTE) ?? {}) };
    if (!key || balls[key] !== event.groundItemId || event.groundItem.getOwner() !== event.player.getUsername()) return;
    event.handled = true;
    const inventory = event.player.getInventory();
    if (inventory.isFull()) { inventory.full(); return; }
    delete balls[key];
    event.player.setAttribute(PUZZLE_ATTRIBUTE, balls);
    inventory.adds(event.groundItemId, 1);
    api.getItemOnGroundManager().deregister(event.groundItem);
  }

  function createPuzzleArea() {
    class PuzzleArea extends api.core.Area {
      process(mobile) {
        if (mobile.isPlayer()) syncPuzzle(mobile.getAsPlayer());
      }
    }
    return new PuzzleArea([PUZZLE_BOUNDS]);
  }

  function scoutPath(player) {
    if (quest.getStage(player) < STAGE_BOOTS || quest.getStage(player) >= STAGE_SCOUTED || !hasMap(player) || !SCOUT_BOUNDS.inside(player.getLocation())) return;
    quest.setStage(player, STAGE_SCOUTED);
    // rsprox local 1001800 tick 25337: these two lines reach chat with the player's own line.
    SCOUTED_MESSAGES.forEach((message) => player.sendMessage(message));
    startTranscript(api, player, TENZING_NPC_ID, "Death Plateau", "new-route-up-death-plateau-walking-far-enough-up-the-death-plateau-trail");
  }

  /**
   * Live tells the player on the tick after the step in, while they run on: five rsprox.com recordings, among them
   * 617bcca175814499a883d0959ff2959c (in on tick 3521, told on 3522). The area sees them on the step's own tick first.
   * A dying player is told nothing (ours; no public recording has a death there).
   */
  function createScoutArea() {
    const inside = new WeakSet();
    class ScoutArea extends api.core.Area {
      postLeave(mobile) { inside.delete(mobile); }
      process(mobile) {
        if (!mobile.isPlayer()) return;
        const player = mobile.getAsPlayer();
        if (!inside.has(mobile)) inside.add(mobile);
        else if (!player.isDyingReturn?.()) scoutPath(player);
      }
    }
    return new ScoutArea([SCOUT_BOUNDS]);
  }

  function guardFinalReport({ player }) {
    if (quest.isComplete(player) || quest.getStage(player) < STAGE_BOOTS || quest.getStage(player) >= STAGE_SCOUTED || !mapReceived(player)) return false;
    player.sendMessage("I should follow Tenzing's secret path north and east and check it is safe before reporting to Denulth.");
    return true;
  }

  const CHATHEADS = require("../data/death-plateau-chatheads.json");
  const HAROLD_COME_IN = "Come in!";
  const HAROLD_DOOR_TILE = { x: 2906, y: 3543, z: 1 };
  const KNOCK_SOUND = 1735; // knock_knock
  const TENZING_DOOR_ID = ObjectIdentifiers.DOOR_113; // death_sherpa_door
  /** The door's east edge: a player at this x or beyond is outside. */
  const TENZING_DOOR_CROSS_X = 2823;
  const TENZING_COME_IN = "Oh...OK. You'd better come in then.";
  const tenzingsDoor = new WeakMap();

  function guardQuestDoors(request) {
    if (request.objectId === EQUIPMENT_DOOR_ID && quest.getStage(request.player) < STAGE_ROOM) {
      request.player.sendMessage("The equipment room door is locked. I should read the combination and arrange the stone balls.");
      request.handled = true;
      return;
    }
    if (request.objectId === TENZING_DOOR_ID) {
      knockOnTenzingsDoor(request);
      return;
    }
    if (request.objectId !== HAROLD_DOOR_ID) return;
    const { player } = request;
    const { DialogueChainBuilder, StatementDialogue, NpcDialogue, PlayerDialogue, ActionDialogue, EndDialogue } = api.core;
    if (quest.getStage(player) < STAGE_EOHRIC) {
      // Transcript:Death_Plateau "Trying to enter Harold's room before talking to Eohric": the player's line.
      player.getDialogueManager().startDialogues(new DialogueChainBuilder()
        .add(new PlayerDialogue(0, "I'd better not go into someone's bedroom without a reason!")).add(new EndDialogue(1)));
      request.handled = true;
      return;
    }
    // Leaving the room (233/03247.txt:5755) is no knock: the door's pass-through opens it.
    if (player.getLocation().getY() < HAROLD_DOOR_TILE.y) return;
    // "Entering Harold's room": the knock box (with synth 1735), "Harold: Come in!", then in (233/03247.txt:4659-4744).
    request.handled = true;
    const { object } = request;
    player.getPacketSender().sendSound(KNOCK_SOUND, 1, 0);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new StatementDialogue(0, "You knock on the door."))
      .add(new NpcDialogue(1, HAROLD_NPC_ID, HAROLD_COME_IN, undefined, CHATHEADS.Harold[HAROLD_COME_IN]))
      .add(new ActionDialogue(2, { execute: () => api.emitCustomEvent("door:open", { player, object, handled: false }) })));
  }

  /**
   * Tenzing's front door from outside, before he has given the player his boots: the knock box (with
   * synth 1735) and his reply; after Saba he lets the player in, and the door opens on the last line's
   * continue (rsprox local 1001800 ticks 24722-24737). Once they have met, or leaving, it just opens
   * (tick 25196). Before Saba the Wiki's "No milk today!" ends it with the door shut.
   */
  function knockOnTenzingsDoor(request) {
    const { player, object } = request;
    if (player.getLocation().getX() < TENZING_DOOR_CROSS_X || quest.getStage(player) >= STAGE_CLIMBING_BOOTS) return;
    request.handled = true;
    const comeIn = quest.getStage(player) >= STAGE_SABA;
    if (comeIn) tenzingsDoor.set(player, object);
    else tenzingsDoor.delete(player);
    player.getPacketSender().sendSound(KNOCK_SOUND, 1, 0);
    startTranscript(api, player, TENZING_NPC_ID, "Death Plateau", comeIn
      ? "new-route-up-death-plateau-opening-tenzing-s-door-after-talking-to-saba"
      : "new-route-up-death-plateau-opening-tenzing-s-door-before-talking-to-saba");
  }

  /** Tenzing's "You'd better come in then." opens his door once the player continues past it. */
  function letInAtTenzingsDoor(request) {
    if (request.npcId !== TENZING_NPC_ID || request.text !== TENZING_COME_IN) return;
    const object = tenzingsDoor.get(request.player);
    if (!object) return;
    const { player } = request;
    request.after = () => {
      if (tenzingsDoor.get(player) !== object) return;
      tenzingsDoor.delete(player);
      api.emitCustomEvent("door:open", { player, object, handled: false });
    };
  }

  function walkQuestStairs(request) {
    const stairs = STAIRS.get(request.objectId);
    const location = request.object?.getLocation();
    if (request.handled || !stairs || !location?.equals(new Location(...stairs.from))) return;
    request.handled = true;
    const direction = stairs.to[2] > stairs.from[2] ? "ladders:climbUp" : "ladders:climbDown";
    api.emitCustomEvent(direction, {
      player: request.player, object: request.object, destination: new Location(...stairs.to), animate: false,
    });
  }

  /**
   * Live's chat animation for the line, by speaker and words: five rsprox.com recordings, which agree on every line
   * they share, and two of rsprox.net's (docs/quests/death-plateau/README.md). A line repeated in a talk none of
   * them shows gets the same one there (inferred). Only on this quest's page: Denulth, Tenzing and Dunstan speak on
   * others too.
   */
  function setChatHead(event) {
    const { playing, step, definition } = event;
    if (playing?.page !== PAGE) return;
    const head = typeof step.player === "string"
      ? CHATHEADS.player[step.player]
      : CHATHEADS[step.speaker ?? definition?.getName?.()]?.[step.npc ?? step.text];
    if (head !== undefined) event.expression = head;
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
  }

  quest = registerQuest(api, {
    key: "death_plateau",
    name: "Death Plateau",
    varpId: VARP_DEATH_PLATEAU,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    varpValue: wireStage,
    questPoints: 1,
    xpRewards: [{ skillId: Skill.ATTACK.getIndex(), amount: 3000, label: "Attack" }],
    rewardItemId: ItemIdentifiers.STEEL_CLAWS,
    // The scroll's words, claws and jingle as five rsprox.com recordings send them (617bcca175814499a883d0959ff2959c tick 3592).
    rewardItemLabel: "Some Steel Claws",
    otherRewards: ["Ability to make Claws"],
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: COMPLETION_JINGLE,
    completionJingleLengthMs: 6325,
    buildJournal,
    journalAsSent: true,
    onReward: grantReward,
  });

  api.persistAttribute(DRUNK_ATTRIBUTE);
  api.persistAttribute(GAMBLE_BANK_ATTRIBUTE, HAROLD_STARTING_COINS);
  api.persistAttribute(GAMBLE_IOU_ATTRIBUTE, false);
  api.persistAttribute(CERTIFICATE_DELIVERED_ATTRIBUTE);
  api.persistAttribute(CERTIFICATE_ISSUED_ATTRIBUTE, false);
  api.persistAttribute(PUZZLE_ATTRIBUTE);
  api.persistAttribute(MAP_RECEIVED_ATTRIBUTE);
  api.persistAttribute(MAP_DELIVERED_ATTRIBUTE);
  api.persistAttribute(COMBINATION_DELIVERED_ATTRIBUTE);
  api.registerArea(createPuzzleArea());
  api.registerArea(createScoutArea());
  api.onItemAction("Iou", { Read: readIou });
  api.onItemAction("Combination", { Read: readCombination });
  api.onItemOnNpc(useDrinkOnHarold, { noted: false });
  api.onItemOnObject("Stone ball", "Stone Mechanism", placeBall, { noted: false });
  api.onGroundItemPickup(takePlacedBall);
  api.onNpcInteraction("Denulth", { "Talk-to": guardFinalReport });
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onInterfaceActionClick(gambleClick);
  api.onCustomEvent("interface:closed", closeGamble);
  api.onCustomEvent("door:toggle", guardQuestDoors);
  api.onCustomEvent("ladders:climb", walkQuestStairs);
  api.onPlayerLogin(handleLogin);
  api.onCustomEvent("npc-dialogue:line", setChatHead);
  api.onPlayerLogout(forgetGamble);
  api.onPlayerDisconnect(forgetGamble);
};
