/**
 * A Night at the Theatre. Dialogue: bundled OSRS Wiki transcript; mechanics:
 * https://oldschool.runescape.wiki/w/A_Night_at_the_Theatre/Quick_guide
 * Cache gamevals tobquest (12276 / varp 3055), dump:loc and NPC definitions.
 */
const { landing } = require("../../world/Landing");
const Saws = require("../../items/Saws");

module.exports = function registerANightAtTheTheatre(api) {
  const { Location, Equipment, Skill, NpcIdentifiers: N, ItemIdentifiers: I,
    PrivateArea, Boundary, ObjectManager, GameObject } = api.core;
  const { registerQuest, startTranscript } = require("../QuestRuntime");
  const { createQuestScenes } = require("../QuestScenes");
  const Scenes = createQuestScenes(api, {});
  // Ranis' memories and the final Verzik memory, staged in their Theatre rooms (101/1695 captures);
  // the closing steps below still advance the stages they always did, so an interrupted memory
  // leaves the stage where a closed conversation did and replays from the hand-in.
  const Memories = require("./Scenes.ANightAtTheTheatre")(api);
  const PAGE = "A Night at the Theatre";
  // RSProx 1695 (rev 226.1) and 101 (rev 227): the native stage steps this plugin now also holds.
  const STAGE_GATE_UNLOCKED = 12, STAGE_NOTE_FOUND = 24, STAGE_NOTE_READ = 26, STAGE_ACID_GIVEN = 28, STAGE_BARK_CHOPPED = 46;
  const GATE_SOUNDS = [2419, 69];
  const HEAD_SOUNDS = [[2285, 0], [2285, 20], [2285, 30], [2285, 50], [3308, 70]];
  const NOTE_SOUND = 2582;
  const STONE_SOUND = 2461;
  const STONE_SEQ = 741;
  const BARK_SOUND = 2414;
  const BARK_TICKS = 4; // 1695: swing from 10764, bark at 10768
  const EGG_SAC_SOUNDS = [[2401, 0], [4524, 20]]; // 1695 tick 10224
  const NOTE_INTERFACE = 291;
  const NOTE_FIRST_LINE = 5;
  // Interface 291 lines as captured (1695 tick 9950, 101 tick 24037).
  const NOTE_LINES = [
    "Daer Krand has got me running another errand. He", "heard about this spider nest near the Sisterhood",
    "Sanctuary. He thinks the Sisterhood might have used", "venom from these spiders to make their elixir. I'm not",
    "about to go extracting venom from one of these things,", "but I have found some eggs I can bring back. Problem",
    "is, the damn egg sac is too strong. I've tried all sorts of", "things, but nothing will cut through it. Some sulphuric",
    "acid should do the trick, but I didn't think to bring", "anything like that with me. I guess I'll have to head back",
    "to Daer at the Sanctuary.", "",
  ];
  const SKIP_STATEMENT = "You guide the Mysterious Stranger through the Theatre of Blood<br>and successfully defeat Verzik. As you do, the Mysterious Stranger<br>extracts some of her memories.";
  const MESSAGE_BOX_ITEMS = {
    "uDIzPe": api.core.CacheDefinitions.getObjId("tobquest_eggs"), "T6VA-h": I.RANIS_HEAD, "IU5Rz7": I.SULPHURIC_ACID,
    "DqxBs2": I.STRANGE_SPIDER_EGGS, "iMEbae": I.HESPORI_BARK,
  };
  const FINAL_MEMORY_VARIANT = "the-final-memory-talking-to-the-mysterious-stranger-after-completing-the-theatre-of-blood";
  const BARK_MEMORY_VARIANT = "talking-to-the-mysterious-stranger-after-killing-the-hespori";
  /**
   * The bark conversation's steps from just after `stepId`, for a memory interrupted after
   * that step already ran (stage 48: after the bark hand-in; stage 50: after the fourth
   * memory's closing step). The variants named for those stages jump above with no target
   * step, so talking again there loops the menu and never reaches a memory; replaying the
   * tail of the bark conversation plays the matching memory (and the one after it) instead.
   * The stage actions on those steps are guarded by stage, so nothing is handed in twice.
   */
  function barkMemoryTail(afterStepId) {
    return (raw) => {
      const choice = raw.find(step => step?.type === "choice");
      const steps = choice?.options?.[0]?.steps ?? raw;
      const at = steps.findIndex(step => step.id === afterStepId);
      return at >= 0 ? steps.slice(at + 1) : steps;
    };
  }
  const FINAL_MEMORY_WIRE = {
    "The rule of the vampyres is over... The rule of the nylocas has begun...": 82,
    "No. For now, we must wait. But once again, you have my thanks. My disciple will ensure you are suitably rewarded. Know that you are now a friend of Sugadinti.": 84,
  };
  const STRANGER_PAGE = "Mysterious Stranger";
  // The wiki's separate "So about that memory..." conversation, played after the
  // head hand-in; it carries the line that ends the first-memory leg.
  const FIRST_MEMORY_VARIANT = "talking-to-the-mysterious-stranger-after-getting-ranis-head-after-finishing-the-first-memory-cutscene";
  // The Mysterious Stranger's teleport crystal shop (escape crystals).
  const MYSTERIOUS_STRANGER_SHOP = 1240;
  const LAMPS_ATTRIBUTE = "night-at-the-theatre:lamps-used";
  const NOTE_ATTRIBUTE = "night-at-the-theatre:note-read";
  const ACID_ATTRIBUTE = "night-at-the-theatre:acid-given";
  const HEAD_ATTRIBUTE = "night-at-the-theatre:head-removed";
  const GATE_ATTRIBUTE = "night-at-the-theatre:crypt-unlocked";
  const EGGS_OPENED_ATTRIBUTE = "night-at-the-theatre:egg-sac-opened";
  // The native stage (82 or 84) the final memory's talk got to while the durable one waits at 78 or 79; 0 before 82.
  const FINAL_MEMORY_ATTRIBUTE = "night-at-the-theatre:final-memory";
  const FINAL_MEMORY_SEEN_VARIANT = "the-final-memory-talking-to-the-mysterious-stranger-after-finishing-the-first-memory-cutscene";
  const LAMP = I.ANTIQUE_LAMP_23;
  // Sibling varbits on varp 3055. Capture 101 (fresh) sets given_acid when Daer
  // Krand hands over the acid (tick 24272) and done_tob when the Theatre run
  // finishes (tick 27338); capture 1695 (veteran) already holds done_tob on
  // login. The quest stage itself is re-sent by QuestRuntime, but these two are
  // not, so the bootstrap has to publish them for the client transforms.
  const VARBIT_TOB_DONE = 12972;
  const VARBIT_GIVEN_ACID = 12974;
  const CRYPT_ENTRANCE = 42523;
  const SPIDER_CAVE_ENTRANCE = 42594;
  const CRYPT_EXIT = 42524;
  const CRYPT_GATE = 42529;
  const COFFIN = 30243;
  const EMPTY_COFFIN = 42532;
  const EGG_SAC = 33111;
  const ACID_EGG_SAC = 42601;
  const OPEN_EGG_SAC = 42603;
  const SEARCHABLE_SKELETON = 42605;
  const WILD_HESPORI = 42591;
  const DEAD_HESPORI = 42592;
  const SKELETON = 33112;
  const HESPORI = 31952;
  const STEPPING_STONE = 42588;
  const ESCAPE_STONE = 42589;
  const CRYPT_VYRES = [N.VYREWATCH_76, N.VYREWATCH_77, N.VYREWATCH_78, N.VYREWATCH_79];
  const combatSkills = [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.RANGED, Skill.MAGIC, Skill.HITPOINTS];
  const stage = player => quest.getStage(player);
  const held = (player, id) => player.getInventory().contains(id);
  const equipped = (player, id) => player.getEquipment().getItems().some(item => item?.getId() === id);
  const value = (player, key) => Number(player.getAttribute(key)) || 0;
  function advance(player, next) { if (stage(player) < next) quest.setStage(player, next); }
  function give(player, id) {
    if (held(player, id)) return true;
    if (!player.getInventory().getFreeSlots()) { player.sendMessage("You need a free inventory space."); return false; }
    player.getInventory().adds(id, 1);
    return true;
  }
  function play(player, npcId, variant) { return startTranscript(api, player, npcId, PAGE, variant); }
  /** A chain of chatbox entries, each a factory of its index. */
  function chat(player, ...entries) {
    const builder = new api.core.DialogueChainBuilder();
    entries.forEach((entry, index) => builder.add(entry(index)));
    player.getDialogueManager().startDialogues(builder);
  }
  const says = text => index => new api.core.PlayerDialogue(index, text);
  const statement = text => index => new api.core.StatementDialogue(index, text);
  const itemBox = (itemId, text) => index => new api.core.ItemStatementDialogue(index, itemId, text);
  const then = action => index => new api.core.ActionDialogue(index, { execute: action }, true);
  function later(player, ticks, action) {
    api.core.TaskManager.submit(new api.core.CountdownTask(player, ticks, () => { if (player.isRegistered?.() !== false) action(); }));
  }
  function sounds(player, list) { list.forEach(([id, delay]) => player.getPacketSender().sendSound(id, 1, delay)); }
  function requirement(player) {
    const request = { player, key: "taste_of_hope", complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete;
  }
  function hasRaidCompletion(player) {
    const request = { player, complete: false };
    api.emitCustomEvent("tob:has-completion", request);
    return request.complete;
  }
  function claimLamps(player) {
    // The lamps banked in any tab count: getBank() with no tab is the first one only, so lamps in another tab were
    // handed out again. The search tab holds copies, so it is left out.
    const banks = player.getBanks?.();
    const banked = banks
      ? banks.reduce((sum, bank, tab) => (bank && tab !== api.core.Bank.BANK_SEARCH_TAB_INDEX ? sum + bank.getAmount(LAMP) : sum), 0)
      : player.getBank().getAmount(LAMP);
    let claimed = value(player, LAMPS_ATTRIBUTE) + player.getInventory().getAmount(LAMP) + banked;
    while (claimed < 4 && player.getInventory().getFreeSlots()) {
      player.getInventory().adds(LAMP, 1);
      claimed++;
    }
    if (claimed < 4) player.sendMessage("Make room and speak to the Mysterious Stranger to collect your remaining lamps.");
  }
  /** Nothing reads where the final memory's talk got to once the quest is done, and a reset starts the memory over. */
  function clearFinalMemory(player) { player.setAttribute(FINAL_MEMORY_ATTRIBUTE, 0); }
  function reward(player) {
    clearFinalMemory(player);
    claimLamps(player);
  }
  const quest = registerQuest(api, {
    key: "a_night_at_the_theatre", name: PAGE, varpId: 3055, varbitId: 12276,
    startedValue: 1, completionValue: 80, questPoints: 2,
    // Cache DB row 104 column 19 completes at varbit 12276 >= 86. The plugin's
    // durable completion stage is 80; send every completed save as the native
    // threshold so existing stage-80 saves stay complete after this mapping.
    // The client stores this quest's progress on the native even grid
    // (0, 2, ..., 86); an odd durable stage is a value OSRS never sends, so it rounds up to the next native one.
    // Between the eggs and the bark the durable stages lag the native ones (1695): the eggs handed over are 32, the second
    // memory's end 34 (durable 32), the third's 36 (33), and 38 is being told to get the bark (35).
    // Native 14 is the head taken off and 16 the head handed over (1695). The latter is the durable 14; the former goes by the attribute.
    varbitValue(stage, player) {
      if (stage >= 80) return 86;
      if (stage >= 78 && value(player, FINAL_MEMORY_ATTRIBUTE)) return value(player, FINAL_MEMORY_ATTRIBUTE);
      if (stage >= 10 && stage < 14 && value(player, HEAD_ATTRIBUTE)) return 14;
      if (stage === 14) return 16;
      if (stage >= 32 && stage < 40) return stage === 32 ? 34 : stage < 35 ? 36 : 38;
      return stage % 2 ? stage + 1 : stage;
    },
    otherRewards: ["4 Antique Lamps"], // rsprox 226/1695 tick 11112; leagues-v rsprox 227/101 tick 27498 shows the same
    onReward: reward,
    onReset: clearFinalMemory,
    buildJournal(player) {
      const s = stage(player);
      if (!s) return ["Speak to the Mysterious Stranger at Ver Sinhaza.", "I must complete A Taste of Hope."];
      if (s < 14) return ["Recover Ranis' head from the crypt north-east of the Theatre.", "Kill a Vyrewatch for a crypt key. Bring a saw and an Ivandis or Blisterwood flail."];
      if (s < 22) return ["Speak to the Mysterious Stranger and finish viewing Ranis' first memory."];
      if (s < 30) return ["Find the egg sac in the nest north of Darkmeyer.", "Read the skeleton's sticky note and ask Daer Krand in the Sisterhood Sanctuary for sulphuric acid."];
      if (s < 35) return ["Bring the strange spider eggs to the Mysterious Stranger and view Ranis' memories."];
      if (s < 44) return ["Ask the Nature Spirit about a wild hespori.", "Cross the stepping stone to the island east of the grotto. Bring an axe and combat gear."];
      if (s < 48) return ["Chop the defeated hespori and bring its bark to the Mysterious Stranger."];
      if (s < 56) return ["Finish viewing Ranis' final memories with the Mysterious Stranger."];
      if (s < 78) return ["Complete the Theatre of Blood with the Mysterious Stranger.", "Enter the Theatre at Ver Sinhaza. Leaving the raid resets its challenges."];
      if (s < 80 && value(player, FINAL_MEMORY_ATTRIBUTE)) return ["I have seen the memory from Verzik's lair.", "Speak to the Mysterious Stranger about what happened to her."];
      if (s < 80) return ["Return to the Mysterious Stranger to view Verzik's memory."];
      return ["I have completed A Night at the Theatre.", "The Mysterious Stranger can replace my unused antique lamps."];
    },
  });

  function talkStranger({ player, npcId, npc }) {
    // There are other Mysterious Strangers (e.g. Draynor); only claim Ver Sinhaza.
    const loc = npc?.getLocation();
    if (loc && (loc.getX() < 3650 || loc.getX() > 3690 || loc.getY() < 3190 || loc.getY() > 3240)) return false;
    const s = stage(player);
    // Its Wiki heading says "first memory cutscene", but it stands under the final memory and starts from its end.
    if (s >= 78 && s < 80 && value(player, FINAL_MEMORY_ATTRIBUTE)) { play(player, npcId, FINAL_MEMORY_SEEN_VARIANT); return true; }
    if (s >= 80) {
      claimLamps(player);
      // Keep the post-quest Stranger conversation available: it includes the
      // canonical crystal shop option. claimLamps is idempotent after all four
      // lamps have been used or banked.
      if (startTranscript(api, player, npcId, STRANGER_PAGE, "after-a-night-at-the-theatre")) return true;
      player.sendMessage("Sugadinti is grateful for your help.");
      return true;
    }
    if (!s && !requirement(player)) { startTranscript(api, player, npcId, STRANGER_PAGE, "initial-dialogue"); return true; }
    let variant, select;
    if (!s) variant = hasRaidCompletion(player) ? "starting-off-if-the-player-has-cleared-the-theatre-at-least-once" : "starting-off-if-the-player-hasn-t-cleared-the-theatre-before";
    else if (s < 14) variant = held(player, I.RANIS_HEAD) ? "talking-to-the-mysterious-stranger-after-getting-ranis-head" : "starting-off-talking-to-the-mysterious-stranger-after-being-told-to-get-ranis-head";
    else if (s < 20) variant = "talking-to-the-mysterious-stranger-after-getting-ranis-head-after-giving-the-mysterious-stranger-ranis-head";
    else if (s < 22) variant = "talking-to-the-mysterious-stranger-after-getting-ranis-head-after-finishing-the-first-memory-cutscene";
    else if (s < 31) variant = s === 30 ? "talking-to-the-mysterious-stranger-after-getting-the-eggs" : "talking-to-the-mysterious-stranger-after-getting-ranis-head-after-being-told-to-explore-the-nest";
    else if (s < 32) variant = "talking-to-the-mysterious-stranger-after-getting-the-eggs-after-giving-the-mysterious-stranger-the-eggs";
    else if (s < 33) variant = "talking-to-the-mysterious-stranger-after-getting-the-eggs-after-the-second-memory-cutscene";
    else if (s < 35) variant = "talking-to-the-mysterious-stranger-after-getting-the-eggs-after-the-third-memory-cutscene";
    else if (s < 48) variant = held(player, I.HESPORI_BARK) ? BARK_MEMORY_VARIANT : "talking-to-the-mysterious-stranger-after-getting-the-eggs-after-being-told-to-retrieve-hespori-bark";
    else if (s < 50) { variant = BARK_MEMORY_VARIANT; select = barkMemoryTail("iMEbae"); }
    else if (s < 52) { variant = BARK_MEMORY_VARIANT; select = barkMemoryTail("MyJYx0"); }
    else if (s < 56) variant = "talking-to-the-mysterious-stranger-after-killing-the-hespori-after-the-fifth-memory-cutscene";
    else if (s < 78) variant = "talking-to-the-mysterious-stranger-after-killing-the-hespori-after-being-told-to-complete-the-theatre-of-blood";
    else variant = "the-final-memory-talking-to-the-mysterious-stranger-after-completing-the-theatre-of-blood";
    if (select) startTranscript(api, player, npcId, PAGE, variant, select);
    else play(player, npcId, variant);
    return true;
  }
  function talkNature({ player, npcId }) {
    if (stage(player) < 35 || stage(player) >= 48) return false;
    if (!equipped(player, I.GHOSTSPEAK_AMULET) && ![I.MORYTANIA_LEGS_2, I.MORYTANIA_LEGS_3, I.MORYTANIA_LEGS_4].some(id => equipped(player, id))) {
      player.sendMessage("You need to wear a ghostspeak amulet or Morytania legs 2 or better.");
      return true;
    }
    play(player, npcId, stage(player) < 40 ? "the-hespori-bark-talking-to-the-nature-spirit" : "the-hespori-bark-talking-to-the-nature-spirit-again");
    return true;
  }
  function talkDaer({ player, npcId }) {
    if (stage(player) < 22 || stage(player) >= 30) return false;
    if (!value(player, NOTE_ATTRIBUTE) && stage(player) < STAGE_NOTE_READ) { player.sendMessage("Daer Krand is busy. Perhaps you should read the sticky note from the nest first."); return true; }
    play(player, npcId, value(player, ACID_ATTRIBUTE) ? "the-strange-spider-eggs-talking-to-daer-krand-talking-to-daer-krand-again-after-getting-the-sulphuric-acid" : "the-strange-spider-eggs-talking-to-daer-krand");
    return true;
  }
  function startQuest({ player, hook }) {
    if (hook === "quest:a-night-at-the-theatre:start" && !stage(player) && requirement(player)) quest.setStage(player, 10);
  }
  function line(event) {
    const { player, text, npcId } = event;
    Memories.onLine(player, text);
    const name = api.core.NpcDefinition.forId(npcId)?.getName?.();
    if (name !== "Mysterious Stranger" && name !== "Nature Spirit") return;
    const s = stage(player);
    // The hand-in conversation and the "So about that memory..." conversation
    // share this line, so only the stage-20 conversation may open the nest leg.
    if (s >= 20 && s < 22 && text === "My associates would prefer I remain here."
      && questVariant(event) === FIRST_MEMORY_VARIANT) event.after = () => advance(player, 22);
    if (s >= 33 && s < 35 && text === "Perfect. I will await your return.") event.after = () => advance(player, 35);
    if (s >= 35 && s < 40 && text === "For you my friend, it is no problem at all.") event.after = () => advance(player, 40);
    // The fifth-memory bark conversation ends on the notice board line, which is the
    // stage-52 line of "after-killing-the-hespori"; the "Don't forget you can use the
    // notice board..." line belongs to the stage-56+ variant and is never heard here.
    if (s >= 52 && s < 56 && text === "You can still take other people in as well of course. Just use the notice board to set up a party and find suitable allies. Once you're ready, I will join you in the Theatre.") event.after = () => advance(player, 56);
    // 1695 ticks 11048-11049 and 11105-11106: continuing past the memory's last line sends tobquest 82, and
    // past the Master's thanks 84 (86 follows on completion, tick 11112). The durable stage stays 78/79 until
    // completion; the attribute keeps where the talk got to, so the next one starts after the memory.
    if (s >= 78 && s < 80 && FINAL_MEMORY_WIRE[text]) event.after = () => {
      player.setAttribute(FINAL_MEMORY_ATTRIBUTE, FINAL_MEMORY_WIRE[text]);
      quest.setStage(player, s); // sends it
    };
  }
  function questVariant(event) {
    const entry = (event.pages ?? []).find(page => String(page?.page ?? "").replace(/^Transcript:/, "") === PAGE);
    return entry?.variants?.[0];
  }
  function action(event) {
    const { player, stepId, npcId } = event;
    const name = api.core.NpcDefinition.forId(npcId)?.getName?.();
    if (name !== "Mysterious Stranger" && name !== "Daer Krand") return;
    const s = stage(player);
    Memories.start(event);
    Memories.mid(event);
    Memories.end(event);
    if (event.kind === "message" && MESSAGE_BOX_ITEMS[stepId]) event.box = { items: [MESSAGE_BOX_ITEMS[stepId]] };
    if (stepId === "T6VA-h" && s < 14 && held(player, I.RANIS_HEAD)) { player.getInventory().deleteNumber(I.RANIS_HEAD, 1); advance(player, 14); }
    if (stepId === "evA_XO" && s === 14) advance(player, 20);
    if (stepId === "7jQW6q") {
      // "Can I get those teleport crystals you mentioned?" opens the Stranger's
      // shop. This conversation closes with the chatbox, and closing the chatbox
      // also closes the shop interface, so the shop opens one tick later.
      event.handled = true;
      event.end = true;
      const { TaskManager, CountdownTask, ShopManager } = api.core;
      TaskManager.submit(new CountdownTask(player, 1, () => ShopManager.open(player, MYSTERIOUS_STRANGER_SHOP)));
    }
    if (stepId === "DqxBs2" && s === 30 && held(player, I.STRANGE_SPIDER_EGGS)) { player.getInventory().deleteNumber(I.STRANGE_SPIDER_EGGS, 1); advance(player, 31); }
    if (stepId === "0vgPPw" && s === 31) advance(player, 32);
    if (stepId === "Jb3C2v" && s === 32) advance(player, 33);
    if (["IU5Rz7", "Qs0rAF", "5e1Ac5"].includes(stepId) && s >= 22 && s < 30 && give(player, I.SULPHURIC_ACID)) {
      player.setAttribute(ACID_ATTRIBUTE, 1); player.getPacketSender().sendVarbit(VARBIT_GIVEN_ACID, 1);
      // 1695 tick 10168: the acid hand-over is native stage 28.
      advance(player, STAGE_ACID_GIVEN);
    }
    if (stepId === "iMEbae" && s >= 44 && s < 48 && held(player, I.HESPORI_BARK)) { player.getInventory().deleteNumber(I.HESPORI_BARK, 1); advance(player, 48); }
    if (stepId === "MyJYx0" && s === 48) advance(player, 50);
    if (stepId === "BZhXee" && s === 50) advance(player, 52);
    if (stepId === "dUYNsb" && s >= 78 && s < 80) quest.complete(player);
  }
  function condition({ player, stepId, pages }) {
    const names = (pages ?? []).map(entry => String(entry.page ?? "").replace(/^Transcript:/, ""));
    // The Stranger's Sinhaza shroud conditions are answered by the Theatre of Blood's Stats unit.
    if (!names.includes(PAGE)) return;
    const conditions = {
      "YudDDA": !held(player, I.RANIS_HEAD), "tv61D-": !held(player, I.STRANGE_SPIDER_EGGS), "UuYs_j": !held(player, I.HESPORI_BARK),
      "ULZ-yE": !player.getInventory().getFreeSlots(), "GK3KT6": !player.getInventory().getFreeSlots(), "RPwP26": !player.getInventory().getFreeSlots(),
      "11lery": !!player.getInventory().getFreeSlots(), "KZDbMD": !!player.getInventory().getFreeSlots(), "RLqDip": held(player, I.SULPHURIC_ACID),
      "IYw4qN": hasRaidCompletion(player), "2wfGJX": !hasRaidCompletion(player), "68FhqQ": hasRaidCompletion(player), "5RKmz0": false, "RwZBOo": true,
      "4d363P": false, "BwlWuy": true, "tGIC8d": hasRaidCompletion(player), "tmwAkb": !hasRaidCompletion(player), "feGjHi": hasRaidCompletion(player),
    };
    return conditions[stepId];
  }
  function cryptEntry({ player, objectId }) {
    if (objectId !== CRYPT_ENTRANCE) return false;
    if (stage(player) < 10) { player.sendMessage("The crypt is closed to you."); return true; }
    player.moveTo(new Location(3680, 9649, 0));
    return true;
  }
  function cryptExit({ player, objectId }) {
    if (objectId !== CRYPT_EXIT) return false;
    player.moveTo(new Location(3682, 3230, 0)); return true;
  }
  function cryptGate({ player, objectId }) {
    if (objectId !== CRYPT_GATE) return false;
    if (!value(player, GATE_ATTRIBUTE)) {
      if (!held(player, I.CRYPT_KEY)) { player.sendMessage("The gate is locked."); return true; }
      // 1695 tick 9733: the key goes, "You unlock the gate.", sounds 2419 and 69, native stage 12.
      player.getInventory().deleteNumber(I.CRYPT_KEY, 1); player.setAttribute(GATE_ATTRIBUTE, 1);
      player.sendMessage("You unlock the gate.");
      sounds(player, GATE_SOUNDS.map(id => [id, 0]));
      advance(player, STAGE_GATE_UNLOCKED);
    }
    player.moveTo(new Location(3680, player.getLocation().getY() > 9635 ? 9634 : 9636, 0));
    return true;
  }
  function coffin({ player, objectId }) {
    if (![COFFIN, EMPTY_COFFIN].includes(objectId)) return false;
    if (stage(player) < 10 || stage(player) >= 14 || removingHead.has(player)) return true;
    // Transcript variants "entering-ranis-crypt-*"; the first removal as captured (1695 ticks 9742-9755).
    if (held(player, I.RANIS_HEAD)) { chat(player, statement("You search the coffin and find the headless body of Ranis Drakan. Lovely.")); return true; }
    if (!player.getInventory().getFreeSlots()) { chat(player, statement("You search the coffin and find the head of Ranis Drakan, but you don't have enough room to take it.")); return true; }
    if (value(player, HEAD_ATTRIBUTE)) {
      player.getInventory().adds(I.RANIS_HEAD, 1);
      chat(player, itemBox(I.RANIS_HEAD, "You search the coffin and find the head of Ranis Drakan."));
      return true;
    }
    if (!Saws.holdsSaw(api.core, player)) { player.sendMessage("You need a saw to remove Ranis' head."); return true; }
    chat(player, says("Well this is probably one of the more disgusting things I've ever done. Here goes nothing..."), then(() => removeHead(player)));
    return true;
  }
  /** Players whose head removal is playing: a repeat Search in those six ticks does nothing. */
  const removingHead = new WeakSet();
  function removeHead(player) {
    if (removingHead.has(player)) return;
    removingHead.add(player);
    api.core.StatementDialogue.send(player, "You get to work on removing Ranis' head.", false);
    Scenes.fade(player, true);
    const queue = player.getMovementQueue?.();
    queue?.reset().setBlockMovement(true);
    // Release only this hold: a death or teleport may take its own in between.
    const hold = queue?.getBlockMovementGeneration?.();
    later(player, 2, () => sounds(player, HEAD_SOUNDS));
    later(player, 5, () => {
      if (!held(player, I.RANIS_HEAD)) player.getInventory().adds(I.RANIS_HEAD, 1);
      // Native stage 14 here; this plugin's durable 14 already means "handed over", so saves keep it.
      player.setAttribute(HEAD_ATTRIBUTE, 1);
      quest.setStage(player, stage(player)); // sends that 14
    });
    later(player, 6, () => {
      removingHead.delete(player);
      Scenes.fade(player, false);
      if (queue && queue.getBlockMovementGeneration?.() === hold) queue.setBlockMovement(false);
      chat(player, itemBox(I.RANIS_HEAD, "You successfully remove the head of Ranis Drakan."),
        says("Hey there Ranis. Didn't expect to see you again. How are you doing?"),
        statement("Ranis doesn't reply."),
        says("Well I think I might be at my lowest point in life right now. I really need to find a hobby or something."));
    });
  }
  function skeleton({ player, objectId }) {
    if (![SKELETON, SEARCHABLE_SKELETON].includes(objectId)) return false;
    if (stage(player) < 22 || stage(player) >= 30 || held(player, I.STICKY_NOTE)) return true;
    // Transcript "the-strange-spider-eggs-searching-the-skeleton"; 1695 tick 9947: sound 2582, the item box, stage 24.
    if (!player.getInventory().getFreeSlots()) { chat(player, statement("You search the skeleton and find a sticky note, but you don't have enough room to take it.")); return true; }
    player.getInventory().adds(I.STICKY_NOTE, 1);
    player.getPacketSender().sendSound(NOTE_SOUND, 1, 0);
    advance(player, STAGE_NOTE_FOUND);
    chat(player, itemBox(I.STICKY_NOTE, "You search the skeleton and find a sticky note."));
    return true;
  }
  function eggSac({ player, objectId }) {
    if (![EGG_SAC, ACID_EGG_SAC, OPEN_EGG_SAC].includes(objectId)) return false;
    if (stage(player) < 22 || stage(player) > 30) return true;
    if (held(player, I.STRANGE_SPIDER_EGGS)) { player.sendMessage("You already have some strange spider eggs."); return true; }
    if (value(player, EGGS_OPENED_ATTRIBUTE)) {
      // Transcript "the-strange-spider-eggs-taking-the-egg-sac-again-after-losing-the-eggs".
      if (!player.getInventory().getFreeSlots()) { chat(player, statement("You search the egg sac and find some strange spider eggs, but you don't have enough room to take them.")); return true; }
      player.getInventory().adds(I.STRANGE_SPIDER_EGGS, 1);
      chat(player, statement("You search the egg sac and find some strange spider eggs."));
      return true;
    }
    if (!held(player, I.SULPHURIC_ACID)) { player.sendMessage("You try to rip open the egg sac, but it's too strong."); return true; }
    // 1695 tick 10224: the acid becomes the eggs in its slot, one game message, stage 30.
    player.getInventory().deleteNumber(I.SULPHURIC_ACID, 1);
    player.getInventory().adds(I.STRANGE_SPIDER_EGGS, 1);
    player.setAttribute(EGGS_OPENED_ATTRIBUTE, 1); advance(player, 30);
    player.sendMessage("You use the acid to melt through the egg sac.<br>You take some strange spider eggs from within the egg sac.");
    sounds(player, EGG_SAC_SOUNDS);
    return true;
  }
  function acidOnSac(event) {
    if (event.itemId !== I.SULPHURIC_ACID) return false;
    return eggSac(event);
  }
  class QuestHesporiArea extends PrivateArea {
    constructor() { super([new Boundary(3499, 3520, 3345, 3370, 0)]); }
    isMulti() { return true; }
    /** The fight's own track while it lasts (Hespori.Farming.js), the swamp's otherwise. */
    getMusicTrack(player) {
      const event = { player, trackId: null };
      api.emitCustomEvent("hespori:quest-music", event);
      return event.trackId;
    }
    process(mobile) { if (mobile.isPlayer?.()) api.emitCustomEvent("hespori:quest-process", { player: mobile.getAsPlayer() }); }
    postLeave(mobile, logout) {
      if (mobile.isPlayer?.()) api.emitCustomEvent("hespori:quest-leave", { player: mobile.getAsPlayer() });
      super.postLeave(mobile, logout);
    }
    canAttack(attacker, target) {
      const event = { attacker, target, allow: null };
      api.emitCustomEvent("hespori:quest-can-attack", event);
      return event.allow;
    }
  }
  function routeToStone(event) {
    if (![STEPPING_STONE, ESCAPE_STONE].includes(event.objectId)) return;
    if (event.object.getLocation().getX() !== 3499 || event.object.getLocation().getY() !== 3355) return;
    event.destination = { x: event.player.getLocation().getX() > 3499 ? 3501 : 3497, y: 3355, z: 0 };
  }
  function crossing({ player, objectId }) {
    if (![STEPPING_STONE, ESCAPE_STONE].includes(objectId)) return false;
    if (objectId === ESCAPE_STONE || player.getLocation().getX() > 3499) {
      player.getArea()?.leave(player, false); player.moveTo(new Location(3497, 3355, 0));
    } else {
      // 1695 ticks 10588-10592: the message, two 2-tile hops two ticks apart (seq 741, sound 2461), then the landing line.
      const area = new QuestHesporiArea();
      area.enter(player);
      ObjectManager.register(new GameObject(ESCAPE_STONE, new Location(3499, 3355, 0), 22, 0, area), true);
      player.sendMessage("You attempt to cross using the stepping stone...");
      hop(player, 3499);
      later(player, 2, () => hop(player, 3501));
      later(player, 4, () => {
        // The hops cross the swamp's area, which takes the player back: they land in the hespori's.
        if (player.getArea() !== area) area.enter(player);
        player.sendMessage("You successfully make it to the other side.");
      });
    }
    return true;
  }
  function hop(player, x) {
    const { ForceMovementTask, ForceMovement, TaskManager } = api.core;
    const start = player.getLocation().clone();
    TaskManager.submit(landing(new ForceMovementTask(player, 2, new ForceMovement(start, new Location(x - start.getX(), 0, 0), 15, 45, 1, STONE_SEQ)), player));
    player.getPacketSender().sendSound(STONE_SOUND, 1, 15);
  }
  /** Players whose bark swing is playing: a repeat Chop in those ticks starts nothing. */
  const choppingBark = new WeakSet();
  function chopBark(player, axe, object) {
    // 1695 ticks 10763-10768: the axe swings from the tick after the click; the bark, its
    // sound and item box come four ticks into the swing, which then stops.
    if (choppingBark.has(player)) return;
    choppingBark.add(player);
    const at = player.getLocation().clone?.() ?? player.getLocation();
    const target = object?.getLocation?.();
    if (target) player.setPositionToFace?.(target);
    player.performAnimation(new api.core.Animation(axe.animationId));
    later(player, BARK_TICKS, () => {
      choppingBark.delete(player);
      // Walking away (or a teleport) ends the swing without bark, as live woodcutting does.
      if (!player.getLocation().equals?.(at)) return;
      player.performAnimation(new api.core.Animation(-1));
      if (stage(player) < 44 || stage(player) >= 48 || held(player, I.HESPORI_BARK)) return;
      if (!player.getInventory().getFreeSlots()) { player.sendMessage("Your inventory is too full to do that."); return; }
      player.getInventory().adds(I.HESPORI_BARK, 1);
      player.getPacketSender().sendSound(BARK_SOUND, 1, 0);
      advance(player, STAGE_BARK_CHOPPED);
      chat(player, itemBox(I.HESPORI_BARK, "You chop some bark from the hespori."));
    });
  }
  function chop({ player, objectId, object }) {
    if (![HESPORI, WILD_HESPORI, DEAD_HESPORI].includes(objectId)) return false;
    if (stage(player) < 40 || stage(player) >= 48) return true;
    const request = { player, axe: null }; api.emitCustomEvent("woodcutting:axe", request);
    // Transcript "the-hespori-bark-chopping-the-hespori"; 1695 ticks 10599 and 10768.
    if (!request.axe) { player.sendMessage("To chop the hespori, you'll need an axe that you have the Woodcutting level to use."); return true; }
    if (stage(player) >= 44) {
      if (held(player, I.HESPORI_BARK)) { player.sendMessage("You already have some hespori bark."); return true; }
      if (!player.getInventory().getFreeSlots()) { player.sendMessage("Your inventory is too full to do that."); return true; }
      chopBark(player, request.axe, object);
      return true;
    }
    if (!(player.getArea() instanceof QuestHesporiArea)) { player.sendMessage("Cross the stepping stone to reach the hespori."); return true; }
    if (stage(player) < 41) player.sendMessage("The hespori doesn't take kindly to your attempt to harvest it.");
    advance(player, 41);
    api.emitCustomEvent("hespori:quest-challenge", { player, area: player.getArea(), location: { x: 3506, y: 3356 } });
    return true;
  }
  function hesporiDefeated({ player }) { if (stage(player) === 41) advance(player, 44); }
  function npcDeath({ killer: player, npc, npcId, location }) {
    if (!player || stage(player) < 10 || stage(player) >= 14 || location.x < 3660 || location.x > 3700 || location.y < 9600 || location.y > 9660) return;
    // 1695 tick 9718: the key is an untradeable drop on the vyrewatch's tile, picked up at 9720.
    if (!CRYPT_VYRES.includes(npcId) || held(player, I.CRYPT_KEY) || value(player, GATE_ATTRIBUTE)) return;
    api.core.ItemOnGroundManager.registerLocation(player, new api.core.Item(I.CRYPT_KEY, 1), new Location(location.x, location.y, location.z ?? 0), npc?.getPrivateArea?.());
    // Its "<col=ef1020>Untradeable drop: Crypt key</col>" follows on the same tick: the loot
    // notification (ValueWarnings), which the drop table never hears for this scripted drop.
    api.emitCustomEvent("drops:received", { player, source: PAGE, drops: [{ itemId: I.CRYPT_KEY, amount: 1 }] });
  }
  function itemAction(event) {
    const { player, itemId, option } = event;
    if (itemId === I.STICKY_NOTE && String(option).toLowerCase() === "read") {
      event.handled = true; player.setAttribute(NOTE_ATTRIBUTE, 1);
      // 1695 tick 9950: Read opens interface 291 with the assistant's note and sets native stage 26.
      const sender = player.getPacketSender();
      NOTE_LINES.forEach((text, index) => sender.sendString(text, (NOTE_INTERFACE << 16) | (NOTE_FIRST_LINE + index)));
      sender.sendInterface(NOTE_INTERFACE);
      if (stage(player) >= STAGE_NOTE_FOUND) advance(player, STAGE_NOTE_READ);
    }
    if (itemId !== LAMP || String(option).toLowerCase() !== "rub" || !quest.isComplete(player)) return;
    event.handled = true;
    lampMenu(player, 0);
  }
  // 1695 ticks 11121-11128: Rub opens a two-page chat menu, then a mesbox with the award.
  const LAMP_PAGES = [[["Attack.", Skill.ATTACK, "Attack"], ["Strength.", Skill.STRENGTH, "Strength"], ["Defence.", Skill.DEFENCE, "Defence"]],
    [["Ranged.", Skill.RANGED, "Ranged"], ["Magic.", Skill.MAGIC, "Magic"], ["Hitpoints.", Skill.HITPOINTS, "Hitpoints"]]];
  function lampMenu(player, page) {
    const pairs = LAMP_PAGES[page].flatMap(([label, skill, name]) => [label, () => rubLamp(player, skill, name)]);
    pairs.push(page ? "Previous options..." : "More options...", () => lampMenu(player, page ? 0 : 1));
    api.sendMultiChatboxPrompt(player, "Choose the skill you wish to gain XP in.", ...pairs);
  }
  function rubLamp(player, skill, name) {
    if (!held(player, LAMP) || value(player, LAMPS_ATTRIBUTE) >= 4 || !combatSkills.includes(skill)) return;
    const manager = player.getSkillManager();
    // Wiki: the lamps need level 50 in the chosen skill. The refusal's wording is not captured.
    if ((manager.getMaxLevel?.(skill) ?? 99) < 50) { chat(player, statement(`You need at least level 50 ${name} to gain experience from this lamp.`)); return; }
    const before = manager.getExperience(skill);
    manager.addExperience(skill, 20000, true);
    if (manager.getExperience(skill) === before) return;
    player.getInventory().deleteNumber(LAMP, 1); player.setAttribute(LAMPS_ATTRIBUTE, value(player, LAMPS_ATTRIBUTE) + 1);
    chat(player, statement(`<col=0000ff>Your wish has been granted!</col><br>You have been awarded 20,000 ${name} experience!`));
  }
  function reclaimLamps(event) {
    if (!quest.isComplete(event.player)) return;
    claimLamps(event.player); event.handled = true;
  }
  function raidCompleted({ player }) {
    if (stage(player) >= 52 && stage(player) < 78) advance(player, 78);
    player.getPacketSender().sendVarbit(VARBIT_TOB_DONE, 1);
  }
  function raidSkip(event) {
    const { player, option, npcId } = event;
    if (api.core.NpcDefinition.forId(npcId)?.getName?.() !== "Mysterious Stranger") return;
    if (!(stage(player) >= 52 && stage(player) < 56 && option === "Yes." && hasRaidCompletion(player))) return;
    // 1695 ticks 10954-10961: the skip goes straight on, the "You guide..." box then the final
    // conversation from "Did you manage to get any useful memories from Verzik?".
    event.end = true;
    // 1695 tick 10957: the skip sets tobquest 12276 straight to 80 (82, 84 and 86 follow at ticks 11049,
    // 11106 and 11112, sent by line() and completion). Durable 79 is sent as native 80; durable 78 stays the
    // real raid-completion stage.
    advance(player, 79);
    // 1695 ticks 10954 and 10958: script 948 dims to alpha 200 with the box, then back in four ticks later.
    Scenes.fade(player, true, 50, 200);
    later(player, 4, () => Scenes.fade(player, false, 50, 200));
    chat(player, statement(SKIP_STATEMENT), then(() => startTranscript(api, player, npcId, PAGE, FINAL_MEMORY_VARIANT, finalMemorySteps)));
  }
  function finalMemorySteps(raw) {
    const choice = raw.find(step => step?.type === "choice");
    return choice?.options?.[0]?.steps ?? raw;
  }
  function sendAuxVarbits(player) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_GIVEN_ACID, value(player, ACID_ATTRIBUTE));
    sender.sendVarbit(VARBIT_TOB_DONE, hasRaidCompletion(player) ? 1 : 0);
  }
  function handleBootstrap({ player }) { sendAuxVarbits(player); }
  // 101 tick 24002 and 1695 tick 9914: entering the spider cave after the first memory is native stage 22,
  // so the nest leg opens without the optional "So about that memory..." conversation.
  function caveEntered({ player, objectId }) {
    if (objectId === SPIDER_CAVE_ENTRANCE && stage(player) >= 20 && stage(player) < 22) advance(player, 22);
  }
  // The hespori's nest across the stepping stone; the swamp around it is open ground.
  function login({ player }) {
    if (player.getLocation().getX() >= 3501 && player.getLocation().getX() <= 3513 && player.getLocation().getY() >= 3350 && player.getLocation().getY() <= 3364) player.moveTo(new Location(3497, 3355, 0));
  }
  for (const key of [LAMPS_ATTRIBUTE, NOTE_ATTRIBUTE, ACID_ATTRIBUTE, HEAD_ATTRIBUTE, GATE_ATTRIBUTE, EGGS_OPENED_ATTRIBUTE]) api.persistAttribute(key);
  api.persistAttribute(FINAL_MEMORY_ATTRIBUTE, 0);
  api.onNpcInteraction("Mysterious Stranger", { "Talk-to": talkStranger });
  api.onNpcInteraction("Nature Spirit", { "Talk-to": talkNature });
  api.onNpcInteraction("Daer Krand", { "Talk-to": talkDaer });
  api.onObjectInteraction("Staircase", { "Climb-down": cryptEntry });
  api.onObjectInteraction("Door", { Exit: cryptExit });
  api.onObjectInteraction("Gate", { Open: cryptGate });
  api.onObjectInteraction("Coffin", { Search: coffin });
  api.onObjectInteraction("Skeleton", { Search: skeleton });
  api.onObjectInteraction("Egg Sac", { Open: eggSac, Search: eggSac });
  api.onItemOnObject("Sulphuric acid", "Egg Sac", acidOnSac, { noted: false });
  api.onObjectRoute(routeToStone);
  api.onObjectInteraction("Stepping stone", { Cross: crossing, Escape: crossing });
  api.onObjectInteraction("Hespori", { Chop: chop });
  api.onItemAction(itemAction);
  api.onNpcDeath(npcDeath);
  api.onNpcDialogueCondition(condition);
  api.onCustomEvent("npc-dialogue:hook", startQuest);
  api.onCustomEvent("npc-dialogue:line", line);
  api.onCustomEvent("npc-dialogue:action", action);
  api.onCustomEvent("npc-dialogue:choice", raidSkip);
  api.onCustomEvent("hespori:quest-defeated", hesporiDefeated);
  api.onCustomEvent("tob:completed", raidCompleted);
  api.onCustomEvent("night-at-the-theatre:claim-lamps", reclaimLamps);
  api.onCustomEvent("player:bootstrap-complete", handleBootstrap);
  api.onCustomEvent("loc-teleports:arrived", caveEntered);
  api.onPlayerLogin(login);
};
