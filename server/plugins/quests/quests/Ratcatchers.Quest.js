/**
 * Ratcatchers (varp 607, `ratcatch_var` varbit 1404): the quest's entry; each part is a unit in ../ratcatchers.
 *
 * Built from the user's two revision 243 recordings of the whole quest (local 1003249 and 1003250), Transcript:Ratcatchers
 * and the Wiki's quest page. docs/quests/ratcatchers/README.md lists what is recorded, what is the Wiki's and what is ours.
 *
 * State        stages, saved progress, varbits          Mansion      the way in, the guards' rounds, being caught
 * Dialogue     who says what, and what it moves on      Warehouse    the rat holes and the King Rat
 * Chase        the rats a cat catches, the rat pole     Smoke        smoking out the red-axe rats
 * Journal      the quest log                            Flute        the snake charm and the pier
 * Show         a scene's lock and closed tabs           Cats         the player's cats
 * CatNaming    Felkrash's naming window                 Items, Idle  the manual, the pole; Smokin' Joe's cough
 */
const createState = require("../ratcatchers/State.Ratcatchers");
const { VARP, VARBIT, STAGE } = createState;

const THIEVING_XP = 4500;

module.exports = function register(api) {
  const { ObjectIdentifiers, NpcIdentifiers, Skill } = api.core;
  const { registerQuest, refreshQuestList, startTranscript } = require("../QuestRuntime");
  const { createQuestScenes } = require("../QuestScenes");

  const state = createState(api);
  const cats = require("../ratcatchers/Cats.Ratcatchers")(api);
  const talk = require("../ratcatchers/Script.Ratcatchers")(api);
  const Scenes = createQuestScenes(api, { recoveryAttribute: "quest.ratcatchers.scene-return" });

  const quest = registerQuest(api, {
    key: "ratcatchers",
    name: "Ratcatchers",
    varpId: VARP,
    varbitId: VARBIT.STAGE,
    varbitValue: state.wire,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    questPoints: 2,
    xpRewards: [{ skillId: Skill.THIEVING.getIndex(), amount: THIEVING_XP, label: "Thieving" }],
    scrollItemId: 6779, // vc_rat_pole_6
    otherRewards: ["Access to the Rat Pits"],
    journalAsSent: true,
    buildJournal: require("../ratcatchers/Journal.Ratcatchers")(state),
    onReward: (player) => player.getSkillManager().addExperiences(Skill.THIEVING, THIEVING_XP),
  });
  state.attach(quest);

  const show = require("../ratcatchers/Show.Ratcatchers")(api, { Scenes });
  const parts = { state, talk, cats, Scenes, show };
  const mansion = require("../ratcatchers/Mansion.Ratcatchers")(api, parts);
  require("../ratcatchers/Chase.Ratcatchers")(api, { ...parts, inMansion: require("../ratcatchers/Mansion.Ratcatchers").inMansion });
  const warehouse = require("../ratcatchers/Warehouse.Ratcatchers")(api, parts);
  require("../ratcatchers/Smoke.Ratcatchers")(api, parts);
  require("../ratcatchers/Flute.Ratcatchers")(api, parts);
  const naming = require("../ratcatchers/CatNaming.Ratcatchers")(api, { quest, felkrashId: NpcIdentifiers.FELKRASH, understandsCats: cats.understands });
  require("../ratcatchers/Dialogue.Ratcatchers")(api, { ...parts, mansion, warehouse, naming });
  require("../ratcatchers/Items.Ratcatchers")(api);
  require("../ratcatchers/Idle.Ratcatchers")(api);

  /**
   * The Rat Pits entrances this quest opens: the stage each opens at, and who turns the player away before it.
   * The Face's line is on the Wiki as historical dialogue; it gives no current one.
   */
  const RAT_PIT_ENTRANCES = [
    { id: ObjectIdentifiers.MANHOLE_5, x: 3018, y: 3232, opensAt: STAGE.JOE_TOLD, npcId: NpcIdentifiers.THE_FACE, page: "The Face",
      refusal: "historical-dialogue-attempting-to-enter-the-manhole-before-smokin-joe-tells-the-player-about-the-face-in-ratcatchers" },
    { id: ObjectIdentifiers.MANHOLE_5, x: 3267, y: 3400, opensAt: STAGE.JACK_TOLD_2, npcId: NpcIdentifiers.HOOKNOSED_JACK, page: "Hooknosed Jack",
      refusal: "standard-dialogue-attempting-to-enter-the-rat-pits" },
    { id: ObjectIdentifiers.LADDER_135, x: 2561, y: 3320, opensAt: STAGE.JIMMY_TOLD, npcId: NpcIdentifiers.JIMMY_DAZZLER, page: "Jimmy Dazzler",
      refusal: "standard-dialogue-trying-to-go-down-the-nearby-ladder-into-the-rat-pits" },
    { id: ObjectIdentifiers.STAIRS_43, x: 2914, y: 10188, opensAt: STAGE.JOE_TOLD, npcId: NpcIdentifiers.THE_BEAST, page: "The Beast",
      refusal: "attempting-to-enter-the-keldagrim-ratpits-before-getting-permission" },
  ];

  /** Ladders' "ladders:climb" claim. */
  function guardRatPitEntrances(request) {
    const { player, object, objectId } = request;
    const at = object?.getLocation?.();
    if (!player || !at) return;
    const entrance = RAT_PIT_ENTRANCES.find((entry) => entry.id === objectId && at.getX() === entry.x && at.getY() === entry.y && at.getZ() === 0);
    if (!entrance || state.stage(player) >= entrance.opensAt) return;
    request.handled = true;
    startTranscript(api, player, entrance.npcId, entrance.page, entrance.refusal);
  }

  api.onCustomEvent("ladders:climb", guardRatPitEntrances);
  api.onCustomEvent("player:bootstrap-complete", ({ player }) => {
    if (player && state.stage(player) > 0) state.syncTask(player);
  });
  api.onPlayerLogin(({ player }) => refreshQuestList(player));
};
