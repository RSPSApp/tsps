/**
 * Tai Bwo Wannai Trio (members; Jungle Potion, 15 Agility, 30 Cooking, 5 Fishing), aligned with two whole
 * runs of the quest on live: RSProx captures local 1001562 (revision 241) and 75 (revision 227), with
 * JunglePotion (revision 242.1) for Timfraku before and after Jungle Potion. Ticks cited in the unit files
 * are those recordings'; the facts are collected in docs/quests/tai-bwo-wannai-trio/README.md.
 *
 * The words come from the "Tai Bwo Wannai Trio" transcript page (npc-dialogues.json, osrsreboxed-db, with
 * the captures' corrections there); the unit files pick the variants, answer the prose conditions and do
 * what the captures show between the lines:
 *   Timfraku   the start (with Jungle Potion's gates), the welcome-backs, the reward and completion;
 *   Lubufu     the bait, the apprenticeship and the Karambwan vessel;
 *   Tiadeche   the vessel, his first catch and the crafting manual (native varp 321);
 *   Tinsay     his three requests and the manual;
 *   Tamayu     the potion, the spears, the Shaikahan hunts and the monkey skin;
 *   Crafting   the vessel, the burnt and marinated jogre bones, the spears and the sandwich;
 *   Village    the tribal statue and the bamboo hut doors;
 *   Talk       the guard every talk goes through: one that has lost its player is over.
 * The stages are the native tbwt_main varp (320); State.TaiBwoWannaiTrio.js lists them.
 */
const { settleAtShutdown } = require("../QuestShutdown");
const createState = require("../taibwowannaitrio/State.TaiBwoWannaiTrio");
const { buildJournal } = require("../taibwowannaitrio/Journal.TaiBwoWannaiTrio");

/** The jingle, the model's zoom and its place on the scroll: fbeb42e0 t8101, ec55f06b t2986, f4b5faa8 t3179. */
const COMPLETION_JINGLE = 153;

module.exports = function registerTaiBwoWannaiTrioQuest(api) {
  const { registerQuest, refreshQuestList } = require("../QuestRuntime");
  const t = createState(api);
  const { KEY, STAGE } = t;

  /**
   * The brothers' "I will meet you in the village..." lines: the stage moves on as the last son's is continued.
   * Tinsay's starts "Very well." (local 1001562 t7725), so the match is not anchored.
   */
  function line(event) {
    t.applyPause(event);
    // Wiki-export artefact: a couple of lines end in stray "}}" braces.
    if (typeof event.text === "string" && event.text.endsWith("}}")) event.text = event.text.replace(/\}+$/, "");
    if (t.isPage(event) && event.player && /I will meet you in the village once you have helped my brothers/.test(String(event.text))) {
      const before = event.after;
      event.after = () => {
        before?.();
        t.updateBrothers(event.player);
      };
    }
  }

  function logout({ player }) {
    if (!player) return;
    t.lastUsedItem.delete(player);
    t.flushPending(player);
    // Logged out at Timfraku's coin box (stage 5, coins given): complete it now, quest points and all, before
    // the save.
    finishPendingReward(player);
  }

  /**
   * A stage 5 from Timfraku's coin box (REWARD_PENDING): the coins are paid, the completion isn't. It is finished
   * through complete() (the quest points, quest:completed) exactly once, without the scroll; the coins aren't
   * paid again (they come with the box, not with the completion).
   */
  function finishPendingReward(player) {
    if (t.stage(player) !== STAGE.REWARDED || t.quest.isComplete(player)) return;
    if (t.state(player, KEY.REWARD_PENDING) !== 1) return;
    t.quest.complete(player, { scroll: false });
    t.setState(player, KEY.REWARD_PENDING, 0);
  }

  /**
   * A save taken at the coin box (an online save, then a stop without the logout hook) is finished here. Older
   * saves used 5 for completion, quest points paid: those, without the marker, only move to the native 6, as
   * before. Tiadeche's varp is sent from his saved progress.
   */
  function login({ player }) {
    if (!player) return;
    finishPendingReward(player);
    if (t.stage(player) === STAGE.REWARDED && !t.quest.isComplete(player)) t.quest.setStage(player, STAGE.COMPLETE);
    t.sendTiadecheVarp(player);
    refreshQuestList(player);
  }

  for (const key of Object.values(KEY)) api.persistAttribute(key, 0);

  t.quest = registerQuest(api, {
    key: "tai_bwo_wannai_trio",
    name: "Tai Bwo Wannai Trio",
    varpId: t.VARP,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    questPoints: 2,
    xpRewards: [],
    scrollItemId: t.ITEM.RAW_KARAMBWAN,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: COMPLETION_JINGLE,
    completionJingleLengthMs: 9955,
    // The scroll as live shows it (local 1001562 tick 8101, 75 tick 5054): the brothers' XP, which they
    // hand out after the quest; the 2,000 coins came with Timfraku's box and aren't listed.
    otherRewards: ["5,000 Fishing XP", "5,000 Cooking XP", "2,500 Attack XP", "2,500 Strength XP"],
    buildJournal: (player) => buildJournal(t, player),
    journalAsSent: true,
  });

  /**
   * "fishing:unlocked" (Fishing.plugin.js): the vessel works from Lubufu's apprenticeship on (Wiki, the quest page:
   * "You can now catch raw karambwan"). A complete quest counts too, for one completed without his talk.
   */
  function answerFishingUnlock(request) {
    if (!request?.player || request.unlock !== "karambwan_vessel") return;
    request.allowed = t.state(request.player, KEY.LUBUFU) >= t.LUBUFU.APPRENTICE || t.quest.isComplete(request.player);
  }

  t.onTalk("npc-dialogue:line", line);
  api.onCustomEvent("fishing:unlocked", answerFishingUnlock);
  api.onPlayerLogout(logout);
  settleAtShutdown(api, t.flushPending);
  api.onPlayerLogin(login);
  t.units = {
    Timfraku: require("../taibwowannaitrio/Timfraku.TaiBwoWannaiTrio")(api, t),
    Lubufu: require("../taibwowannaitrio/Lubufu.TaiBwoWannaiTrio")(api, t),
    Tiadeche: require("../taibwowannaitrio/Tiadeche.TaiBwoWannaiTrio")(api, t),
    Tinsay: require("../taibwowannaitrio/Tinsay.TaiBwoWannaiTrio")(api, t),
    Tamayu: require("../taibwowannaitrio/Tamayu.TaiBwoWannaiTrio")(api, t),
    Crafting: require("../taibwowannaitrio/Crafting.TaiBwoWannaiTrio")(api, t),
    Village: require("../taibwowannaitrio/Village.TaiBwoWannaiTrio")(api, t),
  };
  // Last, so it sees each line with the words the units leave it.
  require("../taibwowannaitrio/Heads.TaiBwoWannaiTrio")(api, t);
  t.talks.holdAll();
  // The tests reach the units' helpers through the registered quest.
  t.quest.state = t;
};
