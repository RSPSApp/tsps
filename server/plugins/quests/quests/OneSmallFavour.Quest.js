/**
 * One Small Favour (members), as the revision 243 capture plays it (OneSmallFavour.bin; ticks in the units).
 *
 * Varp 416 holds live's stage values (5 to 285, State.OneSmallFavour.js) and varp 417 the lights, the vane parts, the
 * gems bought and the lamps used. The words are the "One Small Favour" transcript page, aligned with the capture in
 * osrsreboxed-db; the units supply what happens around them:
 *   Dialogue  which section each NPC plays, its conditions, the stage each pick, line and box moves to
 *   Lights    the Feldip landing lights and the switch scene
 *   Petra     the sculpture scene, the animate rock scroll, the Slagilith and Petra
 *   Vane      the Seers' weather vane and its parts
 *   Gang      Hammerspike's men
 *   Rewards   Guthix rest, the airtight pot, the finish, the lamps, the quest's world spawns and ground items
 * Saves from before the live stages are moved to them once, at login (State.migrate).
 * See docs/quests/one-small-favour/README.md.
 */
module.exports = function registerOneSmallFavourQuest(api) {
  const { registerQuest, loadTranscripts } = require("../QuestRuntime");
  const { createQuestScenes } = require("../QuestScenes");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const { createHolds, createTalks, closeOwn } = require("../onesmallfavour/Talk.OneSmallFavour");
  const State = require("../onesmallfavour/State.OneSmallFavour");
  const { buildJournal } = require("../onesmallfavour/Journal.OneSmallFavour");
  const createIds = require("../onesmallfavour/Ids.OneSmallFavour");
  const { DialogueChainBuilder, ActionDialogue, StatementDialogue, ItemStatementDialogue, DoubleItemStatementDialogue,
    PlayerDialogue } = api.core;

  const PAGE = "One Small Favour";
  const CHATSHOCK = 571; // chatshock1 (t5451)
  const { NPC, ITEM, LOC } = createIds(api.core);
  const Scenes = createQuestScenes(api);
  let quest;
  const has = (player, id, count = 1) => player.getInventory().getAmount(id) >= count;
  const amount = (player, id) => player.getInventory().getAmount(id);
  /** Whether a quest item is still the player's anywhere, so that nobody hands out a second for one banked or dropped. */
  const owns = (player, id) => has(player, id)
    || ownsAnywhere(api, player, id, { ground: Boolean(api.getItemOnGroundManager?.()?.ownedBy) }); // a test's stub has no floor
  /**
   * How many of an item the player still has anywhere `ownsAnywhere` looks: carried, banked (not the search tab's copies), in their
   * grave or at Death's Office, with an item retrieval service, or on the ground as their own.
   */
  function ownedCount(player, id) {
    const stored = { player, grave: null, office: [] }, kept = { player, items: [] };
    api.emitCustomEvent("gravestones:state", stored);
    api.emitCustomEvent("item-retrieval:items", kept);
    const sum = (list, of) => (list ?? []).reduce((total, entry) => total + (Number(of(entry)) || 0), 0);
    return amount(player, id)
      + sum(player.getBanks?.().filter((_, tab) => tab !== api.core.Bank?.BANK_SEARCH_TAB_INDEX), (bank) => bank?.getAmount?.(id))
      + sum([...(stored.grave?.items ?? []), ...(stored.office ?? [])], (entry) => (entry?.id === id ? entry.amount : 0))
      + sum(kept.items, (entry) => (entry?.itemId === id ? entry.amount : 0))
      + sum(api.getItemOnGroundManager?.()?.ownedBy?.(player.getUsername()), (ground) => (ground.getItem().getId() === id ? ground.getItem().getAmount() : 0));
  }
  /** The quest's lamps (4447, given by no other content) the player still owns. */
  const lampsOwned = (player) => ownedCount(player, ITEM.ANTIQUE_LAMP);
  const state = State.createState(api, () => quest, { lampsOwned });
  /**
   * Every hand-out goes through here: what does not fit lands on the floor under the player (forceAdd, as the lamps
   * at the finish), so a full inventory never loses an item that was paid for or given. Ours: no capture or Wiki line
   * says how live hands out to a full inventory.
   */
  const add = (player, id, count = 1) => {
    const inventory = player.getInventory();
    if (typeof inventory.forceAdd === "function") return inventory.forceAdd(player, new api.core.Item(id, count));
    return inventory.adds(id, count);
  };
  function take(player, id, count = 1) {
    if (count <= 0) return true;
    if (!has(player, id, count)) return false;
    player.getInventory().deleteNumber(id, count);
    return true;
  }

  /**
   * Boxes shown outside a conversation, one after another: `{ text, items?, then? }`, `then` once it is continued. A player
   * moved away while one is open, or with something else over it, gets no more of them (Talk.OneSmallFavour.js).
   */
  function boxes(player, list) {
    const owner = {}, dialogues = player.getDialogueManager();
    const hold = osf.holds.begin(player, { owner, ended: () => closeOwn(player, owner), live: () => dialogues.getOwner() === owner });
    showBox(hold, list, 0);
  }

  function showBox(hold, list, index) {
    const { player, owner } = hold, entry = list[index];
    if (!entry) {
      osf.holds.finish(hold);
      return closeOwn(player, owner);
    }
    const [first, second] = entry.items ?? [];
    const shown = first === undefined ? new StatementDialogue(0, entry.text)
      : second === undefined ? new ItemStatementDialogue(0, first, entry.text)
        : new DoubleItemStatementDialogue(0, first, second, entry.text);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(shown).add(new ActionDialogue(1, { execute: () => {
      if (osf.holds.lost(hold)) return osf.holds.end(hold);
      entry.then?.();
      showBox(hold, list, index + 1);
    } })), owner);
  }

  /** A player line the player cannot continue (the first cast's shocked lines, t5451-5452), said overhead as well. */
  function held(player, text) {
    player.forceChat(text);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, {
      execute: () => new PlayerDialogue(0, text, CHATSHOCK).sendHeld(player),
    }, true)));
  }

  /**
   * Runs `fn` once the player's conversation has closed, however it closed (continued to its end, walked away, another
   * interface): a scene's clean-up that its last line's continue would otherwise do. Ours; gives up after 200 ticks.
   */
  function whenChatCloses(player, fn, waited = 0) {
    Scenes.later(player, 2, () => {
      const open = player.getDialogueManager().getCurrent?.() || (player.getPacketSender().getChatboxGroupId?.() ?? -1) >= 0;
      if (open && waited < 200) return whenChatCloses(player, fn, waited + 2);
      fn();
    });
  }

  /** `chain("onLine", fn)`: several units listen on one hook; for item-on-object the first to handle it wins. */
  function chain(name, fn) {
    const previous = osf[name];
    osf[name] = previous ? (...args) => previous(...args) || fn(...args) : fn;
  }

  let optionIndex = null;
  /**
   * The page's option object, to tell an NPC's own option (no steps, or a reference) from the quest's: by step id, or,
   * for the options the dump leaves without one (the NPC's everyday options round the quest's: "Chat about Gliders",
   * "Hmm, I'm interested in a boat trip."), by its text in the section being played and then in the page's branches.
   */
  function optionNamed(text, stepId, playing) {
    if (stepId == null) return optionInSection(text, playing?.variant);
    if (!optionIndex) {
      optionIndex = new Map();
      const record = loadTranscripts(api)?.[PAGE] ?? {};
      const visit = (steps) => {
        for (const step of steps ?? []) {
          for (const option of step?.options ?? []) {
            if (option.id) optionIndex.set(option.id, option);
            visit(option.steps);
          }
        }
      };
      for (const steps of Object.values(record.variants ?? {})) visit(steps);
      for (const steps of Object.values(record.branches ?? {})) visit(steps);
    }
    const option = optionIndex.get(stepId);
    return option && option.text === text ? option : null;
  }

  /**
   * An option left without an id. One with the same text and steps elsewhere on the page wins: the menu repeated after
   * an answer (Johanhus) plays the answer above, which the dialogue engine finds by text.
   */
  function optionInSection(text, variant) {
    const record = loadTranscripts(api)?.[PAGE] ?? {};
    const matches = [];
    const visit = (steps) => {
      for (const step of steps ?? []) {
        for (const option of step?.options ?? []) {
          if (option.text === text) matches.push(option);
          visit(option.steps);
        }
        if (Array.isArray(step?.steps)) visit(step.steps);
      }
    };
    if (variant) visit(record.variants?.[variant]);
    for (const steps of Object.values(record.variants ?? {})) visit(steps);
    for (const steps of Object.values(record.branches ?? {})) visit(steps);
    return matches.find((option) => option.steps?.length) ?? matches[0] ?? null;
  }

  function isReferenceBranch(branch) {
    const steps = loadTranscripts(api)?.[PAGE]?.branches?.[branch];
    return Array.isArray(steps) && steps.length === 1 && steps[0]?.type === "reference";
  }

  const osf = {
    NAME: PAGE, PAGE, STAGE: State.STAGE, BIT: State.BIT, LIGHTS: State.LIGHTS, NPC, ITEM, LOC,
    state, has, owns, ownedCount, add, take, amount, lampsOwned, boxes, held, chain, optionNamed, isReferenceBranch, whenChatCloses,
    later: (player, ticks, fn) => Scenes.later(player, ticks, fn),
    markCurrentSave: (player) => player.setAttribute(State.SAVE_VERSION_ATTRIBUTE, State.SAVE_VERSION),
    get quest() { return quest; },
  };

  /**
   * Every talk, box, scene and tick's work of the quest ends for a player moved away from it, dead or teleporting, and when
   * something else comes up in its place: what is still open goes on to nothing.
   */
  osf.holds = createHolds(api);
  osf.talks = createTalks(api, PAGE, osf.holds);
  require("../onesmallfavour/Dialogue.OneSmallFavour")(api, osf);
  require("../onesmallfavour/Lights.OneSmallFavour")(api, osf);
  require("../onesmallfavour/Petra.OneSmallFavour")(api, osf);
  require("../onesmallfavour/Vane.OneSmallFavour")(api, osf);
  require("../onesmallfavour/Gang.OneSmallFavour")(api, osf);
  require("../onesmallfavour/Rewards.OneSmallFavour")(api, osf);
  require("../onesmallfavour/Heads.OneSmallFavour")(api, osf);
  osf.talks.holdAll(); // last, after every unit's own listener

  function handleItemOnObject(event) {
    if (event.handled) return;
    osf.onItemOnObject?.(event);
  }

  function handleLogin({ player }) {
    state.migrate(player);
    state.sync(player);
    osf.onLogin?.(player);
  }

  function handleLogout({ player }) {
    osf.onLogout?.(player);
  }

  /** A stage reached without playing it (::quest, a quest pack) carries varp 417's bits with it. */
  function handleStageChanged({ player, key, stage }) {
    if (key !== quest.key) return;
    const implied = state.impliedMulti(stage, state.multi(player));
    if (implied !== state.multi(player)) state.setMulti(player, implied);
  }

  api.persistAttribute(State.MULTI_ATTRIBUTE, 0);
  api.persistAttribute(State.SAVE_VERSION_ATTRIBUTE, 0);
  // Read once by the migration, then cleared.
  for (const key of Object.values(state.LEGACY)) api.persistAttribute(key);

  quest = registerQuest(api, {
    combatNpcIds: () => [NPC.SLAGILITH],
    key: "one_small_favour",
    name: PAGE,
    varpId: State.VARP_STAGE,
    startedValue: State.STAGE.STARTED,
    // The cache row's end state, 285 once both lamps are used (t8529): the Wiki has the quest green in the list, and King's
    // Ransom and Swan Song open, only then. The scroll, the points and "you've completed a quest" come at 280 (t8486):
    // Rewards.reward completes and then puts the stage back to 280.
    completionValue: State.STAGE.COMPLETE,
    questPoints: 2,
    rewardItemId: ITEM.ANTIQUE_LAMP,
    scrollItemId: ITEM.RED_MAHOGANY_LOG,
    scrollItemZoom: 400, // c5626bac t2837
    scrollItemPosition: [78, 128],
    completionJingleId: 154,
    rewardText: ["2 Quest Points", "2 Antique Lamps", "A Steel Key Ring", "Access to the", "Feldip Hills Glider"],
    buildJournal: (player, handle) => buildJournal(handle.getStage(player)),
    journalAsSent: true,
    onReward: (player) => osf.grantReward(player),
  });

  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
};
