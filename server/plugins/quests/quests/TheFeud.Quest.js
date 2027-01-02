/**
 * The Feud (members): registration, saved state and hooks. The quest itself is in plugins/quests/thefeud/:
 *
 * - Ids: the cache's NPCs, items, locs, seqs, sounds and interfaces;
 * - State: live's stage values (varbit 334, 0-28) and side varbits, the saved attributes and the one-time move of a
 *   save from the plugin's old stage numbering;
 * - Journal (with data/journal.json): the quest journal's pages as live writes them;
 * - Script: how a conversation is put together from the Wiki's transcript pages; Talk: every conversation;
 * - Villagers: the three pockets, the urchin's distraction and the blackjack; House: the stake-out, the mayor's
 *   house and its safe; Poison: the charmer's kit, the snakes and the drink; Flute: the snake charm's interface;
 * - Fights: the two gang leaders, the Tough Guy and the bandit champion.
 *
 * The camel dung is UgthankiDung's, the front door's leaves are Doors'. Sources: the user's RSProx recording of the
 * whole quest (243/930113, revision 243), and the OSRS Wiki's quest, item, monster and transcript pages for what it
 * did not do. docs/quests/the-feud/README.md has the facts and what is still ours.
 */
const { registerQuest, giveReward } = require("../QuestRuntime");
const { ownsAnywhere } = require("../OwnedItems.Quests");
const { createQuestScenes } = require("../QuestScenes");
const createIds = require("../thefeud/Ids.TheFeud");
const { createState, STAGE, VARP_STAGE, VARBIT, FIELDS, LEGACY, SAVE_VERSION_ATTRIBUTE } = require("../thefeud/State.TheFeud");
const { buildJournal } = require("../thefeud/Journal.TheFeud");
const createStay = require("../thefeud/Stay.TheFeud");
const createScript = require("../thefeud/Script.TheFeud");
const createTalk = require("../thefeud/Talk.TheFeud");
const createVillagers = require("../thefeud/Villagers.TheFeud");
const createHouse = require("../thefeud/House.TheFeud");
const createPoison = require("../thefeud/Poison.TheFeud");
const createFlute = require("../thefeud/Flute.TheFeud");
const createFights = require("../thefeud/Fights.TheFeud");

const KEY = "the_feud";
const DRINKS_TICKS = 30;
const THIEVING_XP = 15000;
const COINS = 500;
/** The town's bandits: the two multis of the capture and the forms they take. */
const TOWN_BANDIT_IDS = new Set([734, 735, 736, 737, 1975, 1976]);

module.exports = function registerTheFeudQuest(api) {
  const { core } = api;
  const ids = createIds(core);
  const { ITEM, NPC } = ids;
  let quest;
  const state = createState(api, () => quest);
  const scenes = createQuestScenes(api);
  const stay = createStay(api);
  const script = createScript(api, stay);
  const villagers = createVillagers(api, ids, state, script, scenes, stay);
  const talk = createTalk(api, ids, state, script, {
    complete: (player) => { if (state.getStage(player) === STAGE.MAYOR_TOLD) quest.complete(player); },
    isPollnivneachBandit: (event) => TOWN_BANDIT_IDS.has(event.npc?.getId?.() ?? event.npcId) || TOWN_BANDIT_IDS.has(event.npcId),
    isUnconscious: villagers.isUnconscious,
    distraction: villagers.distraction,
    distractionAgain: villagers.distractionAgain,
  });
  villagers.hooks.urchinAgain = talk.urchinAgain;
  const house = createHouse(api, ids, state, script, scenes, stay);
  const poison = createPoison(api, ids, state, script, scenes, stay);
  const flute = createFlute(api, ids, scenes);
  const fights = createFights(api, ids, state, script, scenes, stay);

  function journal(player, handle) {
    const facts = { fullBasket: player.getInventory().getAmount(ITEM.BASKET_FULL) > 0 ? 1 : 0 };
    for (const field of Object.keys(FIELDS)) facts[field] = state.get(player, field);
    return buildJournal(handle.getStage(player), facts);
  }

  const owns = (player, id) => ownsAnywhere(api, player, id);

  /** Ali pays during the talk (t5840); a completion that skipped it (a quest pack) pays here, with the scroll's items. */
  function reward(player) {
    player.getSkillManager().addExperiences(core.Skill.THIEVING, THIEVING_XP);
    if (state.get(player, "aliMoney")) return;
    state.set(player, "aliMoney", 1);
    giveReward(player, ITEM.COINS, COINS);
    for (const id of [ITEM.OAK_BLACKJACK, ITEM.DESERT_DISGUISE]) if (!owns(player, id)) giveReward(player, id, 1);
  }

  /** A stage set from outside this plugin (::quest, a quest pack, completion): the side varbits it implies. */
  function stageChanged(event) {
    if (event.key !== KEY || !event.player || state.setting()) return;
    fights.dismiss(event.player);
    state.implied(event.player, event.stage);
    state.sync(event.player);
  }

  function login({ player }) {
    state.migrate(player);
    state.sync(player);
  }

  /** Headpiece and beard: the disguise takes the place of the one used on, and nothing is said (rsprox.com 32902c15, t29927). */
  function makeDisguise(event) {
    const { player } = event;
    const used = [event.usedItemId, event.usedWithItemId];
    if (!used.includes(ITEM.HEADPIECE) || !used.includes(ITEM.FAKE_BEARD)) return false;
    event.handled = true;
    const inventory = player.getInventory();
    if (inventory.getAmount(ITEM.HEADPIECE) < 1 || inventory.getAmount(ITEM.FAKE_BEARD) < 1) return true;
    inventory.setItem(event.usedItemSlot, new core.Item(-1, 0)).setItem(event.usedWithItemSlot, new core.Item(ITEM.DESERT_DISGUISE, 1)).refreshItems();
    return true;
  }

  function itemOnNpc(event) {
    const id = (event.npc ?? event.target)?.getId?.() ?? event.npcId;
    event.npc ??= event.target;
    if (id === NPC.DRUNKEN_ALI) return talk.itemOnDrunkenAli(event);
    return poison.fluteOnSnake(event);
  }

  function petCamel(event) {
    const id = event.npc?.getId?.() ?? event.npcId;
    if (id !== NPC.CAMEL_1 && id !== NPC.CAMEL_2) return false;
    event.handled = true;
    const packets = event.player.getPacketSender();
    packets.sendSound(ids.SOUND.CAMEL_SPIT, 1, 0);
    scenes.later(event.player, 2, () => packets.sendSound(ids.SOUND.CAMEL_GROAN, 1, 0));
    script.alone(event.player, event.npcId, [{ player: id === NPC.CAMEL_1
      ? "I'm not going to pet that nasty creature! I might get fleas... or worse!"
      : "That beast would probably bite my fingers off if I tried to pet it." }]);
    return true;
  }

  /**
   * Drunken Ali drinks on his own: on multiples of 30 ticks from one another, about every other time (recording
   * 243/930113, sequence delay 8; the beers handed to him have 5).
   */
  function drunkenAliDrinks() {
    let ali = null;
    core.TaskManager.submit(new (class DrunkenAliTask extends core.Task {
      execute() {
        if (!ali?.isRegistered?.()) ali = [...api.getWorld().getNpcs()].find((npc) => npc?.getId?.() === NPC.DRUNKEN_ALI) ?? null;
        if (ali && Math.random() < 0.5) ali.performAnimation(new core.Animation(ids.SEQ.DRINK, 8));
      }
    })(DRINKS_TICKS));
  }

  /** "ugthanki-dung:sauce-poured": the journal's next line (t4319). */
  function saucePoured({ player }) {
    if (quest.isStarted(player) && !quest.isComplete(player)) state.set(player, "usedSauce", 1);
  }

  // Pollnivneach residents whose dump pages have a first and a subsequent talk
  // (Transcript:Cassim, Transcript:Ali the Tea Seller): after his first talk each
  // strikes up the subsequent one, and Cassim's tea topic waits until the player
  // has spoken to Ali (the dump's condition on that topic in both of his variants).
  const ALI_TEA_SELLER_NPC_ID = 12102; // Ali the Tea Seller, south Pollnivneach
  const CASSIM_NPC_ID = 12104; // Cassim, east Pollnivneach
  const MORGIANA_NPC_ID = 12103; // Morgiana, by the tea shop: her tea topic waits for Ali too
  const CASSIM_HEARD_ATTRIBUTE = "the-feud:cassim-heard";
  const TEA_SELLER_HEARD_ATTRIBUTE = "the-feud:ali-tea-seller-heard";
  const MORGIANA_HEARD_ATTRIBUTE = "the-feud:morgiana-heard";
  const MORGIANA_GREETING = "... Yes?"; // live counts her as met here (oasis_knight_met, rsprox 3168 tick 3963)
  const CASSIM_GREETING = "Greetings! I'm Cassim. Welcome to my home.";
  const TEA_SELLER_GREETING = "Welcome! I'm Ali, and this is my tea shop! Is there anything I can do for you today?";

  function cassimAliVariant({ player, npcId }) {
    if (npcId === CASSIM_NPC_ID) return player.getAttribute(CASSIM_HEARD_ATTRIBUTE) ? "standard-dialogue-subsequent-dialogue" : null;
    if (npcId === ALI_TEA_SELLER_NPC_ID) return player.getAttribute(TEA_SELLER_HEARD_ATTRIBUTE) ? "standard-dialogue-subsequent-dialogue" : null;
    if (npcId === MORGIANA_NPC_ID) return player.getAttribute(MORGIANA_HEARD_ATTRIBUTE) ? "standard-dialogue-subsequent-dialogue" : null;
    return null;
  }

  function cassimAliCondition({ player, npcId, text }) {
    if ((npcId !== CASSIM_NPC_ID && npcId !== MORGIANA_NPC_ID) || text !== "After talking to Ali the Tea Seller:") return null;
    return !!player.getAttribute(TEA_SELLER_HEARD_ATTRIBUTE);
  }

  // The line event fires while the chain is built, with the player's opening
  // "Hello." still on screen: setting the marker there would skip the first
  // conversation for a player who saved at that point. `before` runs only when
  // the chain reaches the greeting itself, so an interrupted talk keeps its
  // first-talk flag unset.
  function cassimAliHeard(event) {
    if (event.npcId === CASSIM_NPC_ID && event.text === CASSIM_GREETING) {
      event.before = () => event.player.setAttribute(CASSIM_HEARD_ATTRIBUTE, 1);
    } else if (event.npcId === ALI_TEA_SELLER_NPC_ID && event.text === TEA_SELLER_GREETING) {
      event.before = () => event.player.setAttribute(TEA_SELLER_HEARD_ATTRIBUTE, 1);
    } else if (event.npcId === MORGIANA_NPC_ID && event.text === MORGIANA_GREETING) {
      event.before = () => event.player.setAttribute(MORGIANA_HEARD_ATTRIBUTE, 1);
    }
  }

  for (const { attribute } of Object.values(FIELDS)) api.persistAttribute(attribute, 0);
  for (const key of Object.values(LEGACY)) api.persistAttribute(key);
  api.persistAttribute(SAVE_VERSION_ATTRIBUTE, 0);
  api.persistAttribute(CASSIM_HEARD_ATTRIBUTE, 0);
  api.persistAttribute(TEA_SELLER_HEARD_ATTRIBUTE, 0);
  api.persistAttribute(MORGIANA_HEARD_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    key: KEY,
    name: "The Feud",
    varpId: VARP_STAGE,
    varbitId: VARBIT.STAGE,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    questPoints: 1,
    xpRewards: [{ skillId: core.Skill.THIEVING.getIndex(), amount: THIEVING_XP, label: "Thieving" }],
    scrollItemId: ITEM.OAK_BLACKJACK,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: ids.JINGLE.COMPLETE, // rsprox.com 32902c15, t33468
    completionJingleLengthMs: 6325,
    otherRewards: ["An Oak Blackjack", "A Desert Disguise"],
    buildJournal: journal,
    onReward: reward,
  });

  api.onServerStartup(drunkenAliDrinks);
  stay.listen("npc-dialogue:action", script.handleAction);
  stay.listen("npc-dialogue:line", script.handleLine);
  stay.holdAll();
  api.onCustomEvent("quest:stage-changed", stageChanged);
  api.onCustomEvent("ugthanki-dung:sauce-poured", saucePoured);
  api.onNpcDialogueVariant(cassimAliVariant);
  api.onNpcDialogueCondition(cassimAliCondition);
  api.onCustomEvent("npc-dialogue:line", cassimAliHeard);
  api.onNpcInteraction("Ali Morrisane", { "Talk-to": talk.aliMorrisane });
  api.onNpcsInteraction(["Drunken Ali", "Jalal the Drunk"], { "Talk-to": talk.drunkenAli });
  api.onNpcsInteraction(["Ali the Barman", "Ali The barman", "Faisal the Barman"], { "Talk-to": talk.barman });
  api.onNpcsInteraction(["Ali the Kebab seller", "Isma'il The Kebab Seller"], { "Talk-to": talk.kebabSeller });
  api.onNpcsInteraction(["Ali the Camel Man", "Sami the Camel Man"], { "Talk-to": talk.camelMan });
  api.onNpcsInteraction(["Ali the Mayor", "Hakeem the Mayor"], { "Talk-to": talk.mayor });
  api.onNpcsInteraction(["Ali the Hag", "Alisha the Hag"], { "Talk-to": talk.hag });
  api.onNpcsInteraction(["Ali the Snake Charmer", "Badir the Snake Charmer"], { "Talk-to": poison.charmer });
  api.onNpcsInteraction(["Ali the Operator", "Rashid the Operator"], { "Talk-to": talk.operator });
  api.onNpcsInteraction(["Ali the Camel", "Jasim the Camel", "Ibil the Camel"], { Pet: petCamel });
  api.onNpcInteraction("Street urchin", { "Talk-to": talk.urchin });
  api.onNpcInteraction("Menaphite Thug", { "Talk-to": talk.thug });
  api.onNpcInteraction("Bandit", { "Talk-to": talk.bandit });
  api.onNpcInteraction("Cowardly Bandit", { "Talk-to": talk.cowardlyBandit });
  api.onNpcInteraction("Rug Merchant", { "Talk-to": talk.rugMerchant });
  api.onNpcInteraction("Villager", { "Talk-to": talk.villager, Pickpocket: villagers.pickpocket, Lure: villagers.lure, "Knock-Out": villagers.knockOut });
  api.onItemOnNpc(itemOnNpc);
  api.onItemOnItem(makeDisguise);
  api.onItemOnObject("Coins", "Money Pot", poison.coinOnBowl, { noted: false });
  api.onItemOnObject(poison.itemOnTable, { noted: false });
  api.onObjectInteraction("Table", { "Take-beer": poison.takeBeer });
  house.register();
  poison.register();
  flute.register();
  fights.register();
  api.onPlayerLogin(login);
  api.onCustomEvent("player:bootstrap-complete", ({ player }) => state.sync(player));
};
