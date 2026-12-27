/**
 * Secrets of the North (members).
 *
 * Played as live plays it in rsprox capture 1694 (rev 226, one full playthrough), with the words of
 * the "Secrets of the North" transcript page, ids from the cache and the OSRS Wiki for what the
 * capture doesn't show. The stage is varbit 14722 `sotn` with live's values (Stages unit), so the
 * cache's own multi-NPCs and multi-locs follow the quest.
 *
 * Units: Mansion (start, crime scene, family, hidden room, final report), Trail (barman, search
 * points, Evelot), Hideout (Hazeel Cult, Weiss), Ghorrock (cave, cutscene, dungeon puzzles),
 * Assassin (his fight), Creature (the Strange Creature, Jhallan, the finale), Shared (what they all
 * use). The creature's fight itself is the Phantom Muspah's (bosses/phantommuspah).
 *
 * Not in the capture, so from the Wiki or ours: the unmet-requirement line, a wrong brazier order,
 * the optional notes' contents and containers, the assassin's attack choice and bomb timing, and
 * Evelot's drain amounts.
 */
const createShared = require("./Shared.SecretsOfTheNorth");
const createMansion = require("./Mansion.SecretsOfTheNorth");
const createTrail = require("./Trail.SecretsOfTheNorth");
const createHideout = require("./Hideout.SecretsOfTheNorth");
const createGhorrock = require("./Ghorrock.SecretsOfTheNorth");
const createAssassin = require("./Assassin.SecretsOfTheNorth");
const createCreature = require("./Creature.SecretsOfTheNorth");
const { STAGE, DUNGEON, ATTRIBUTE, OLD_STAGES, oldDungeonFlags } = require("./Stages.SecretsOfTheNorth");

const KEY = "secrets_of_the_north";
const NAME = "Secrets of the North";
const SCENES = Object.freeze({ GHORROCK: "sotn-ghorrock", LAIR: "sotn-lair" });
const COMPLETION_JINGLE = 153;
const REWARD_MODEL = 27609;
const COMPLETION_VARBIT = 14722;
const QUEST_VARP = 3742;

const HELPED_CULT_ATTRIBUTE = "quest.hazeel_cult.side";
const SIDE_HELPED = 1;

module.exports = function registerSecretsOfTheNorthQuest(api) {
  const { registerQuest } = require("../QuestRuntime");
  const { Skill, ObjectDefinition } = api.core;
  const ctx = createShared(api);
  const mansion = createMansion(ctx);
  const trail = createTrail(ctx);
  const hideout = createHideout(ctx);
  const ghorrock = ctx.ghorrock = createGhorrock(ctx);
  const assassin = ctx.assassin = createAssassin(ctx);
  const creature = ctx.creature = createCreature(ctx);
  const units = [mansion, trail, hideout, ghorrock, assassin, creature];

  const merged = (key) => Object.assign({}, ...units.map((unit) => unit[key] ?? {}));
  const hooks = merged("hooks");
  const actions = merged("actions");
  // Actions found by their words, where a dialogue export can give the step a new id.
  const sceneActions = merged("sceneActions");
  const itemActions = merged("itemActions");
  const lines = units.flatMap((unit) => unit.lines ?? []);

  ctx.sceneEnds.set(SCENES.GHORROCK, (player) => assassin.leftScene(player));
  ctx.sceneEnds.set(SCENES.LAIR, (player) => creature.leftScene(player));

  // ------------------------------------------------------------------ journal and reward

  function buildJournal(player, quest) {
    const at = quest.getStage(player);
    const struck = (text) => `<str>${text}</str>`;
    if (at >= STAGE.COMPLETE) {
      return [
        struck("I helped Hazeel and Khazard investigate Sir Ceril's murder,"),
        struck("tracked the killer to the Ghorrock Dungeon and uncovered"),
        struck("the plot of a hidden Mahjarrat."),
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    const name = (text) => `<col=800000>${text}</col>`;
    if (at >= STAGE.TELEPORT) return [`I should report back to the ${name("guard")} at the Carnillean Mansion.`];
    if (at >= STAGE.JHALLAN) return [`I should finish things with ${name("Hazeel")} and ${name("Khazard")} in the dungeon.`];
    if (at >= STAGE.CREATURE) return [`A ${name("strange creature")} guards the crevice past the icy gate.`];
    if (at >= STAGE.ICY_GATE) return [`I should go through the ${name("crevice")} beyond the icy gate.`];
    if (at >= STAGE.DUNGEON) return ["I should search the dungeon for the other half of the crest and find", "its locks' answers."];
    if (at >= STAGE.ASSASSIN_DEAD) return [`I should speak to ${name("Hazeel")} in the Ghorrock Dungeon.`];
    if (at >= STAGE.MEET_MINE) return [`I should meet Hazeel and Khazard in the ${name("salt mine")} beneath Weiss.`];
    if (at >= STAGE.QUESTIONS) return [`I should hear ${name("Big Fish")} out.`];
    if (at >= STAGE.HEARD) return [`I should tell ${name("Big Fish")} about the cave-in and the shadow.`];
    if (at >= STAGE.ASK_TROLLS) return [`I should ask ${name("Snowflake")} and ${name("My Arm")} about anything odd.`];
    if (at >= STAGE.GO_NORTH) {
      return [`I should meet ${name("Hazeel")} and ${name("Khazard")} outside the troll settlement`, `of ${name("Weiss")}.`];
    }
    if (at >= STAGE.SCROLL_READ) return [`I should take the ${name("dusty scroll")} to ${name("Hazeel")}.`];
    if (at >= STAGE.SCROLL) return [`I found a ${name("dusty scroll")} in the hidden room. I should inspect it.`];
    if (at >= STAGE.HIDDEN_ROOM) return [`I should search the ${name("chest")} in the hidden room beneath the mansion.`];
    if (at >= STAGE.SHADOW) return [`I should look around the mansion's ${name("kitchen")}.`];
    if (at >= STAGE.FAMILY) return [`I should question the Carnillean family, and ${name("Claus")} in the kitchen.`];
    if (at >= STAGE.INVESTIGATE) {
      return [`${name("Hazeel")} wants the Carnilleans questioned. I should speak to the`, `${name("guard")} at the mansion.`];
    }
    if (at >= STAGE.CULT) return [`${name("Evelot")} delivered the scroll to the cultists south of the city.`];
    if (at >= STAGE.EVELOT_DEFEATED) return [`I should question ${name("Evelot")}.`];
    if (at >= STAGE.TRAIL_DONE) return [`The tracks lead to a ${name("rowboat")} south of the Tower of Life.`];
    if (at >= STAGE.TRAIL) return [`I should look for ${name("Evelot")}'s trail outside the Fight Arena bar.`];
    if (at >= STAGE.BAR) return [`I should ask about ${name("Evelot")} at the ${name("Fight Arena bar")}.`];
    if (at >= STAGE.INSPECTED) return [`I should tell the ${name("guard")} what I found.`];
    if (at >= STAGE.CRIME_SCENE) return ["I should inspect the crime scene: the body, the window, the wall", "and anything behind it."];
    if (at >= STAGE.STARTED) return [`I should follow the ${name("guard")} upstairs.`];
    return [
      `I can start this quest by talking to the ${name("guard")} outside`,
      `the ${name("Carnillean Mansion")} in East Ardougne.`,
      "",
      "I must have completed Making Friends with My Arm, Devious Minds, Hazeel Cult",
      "and The General's Shadow, and have 69 Agility, 64 Thieving and 56 Hunter.",
    ];
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.AGILITY, 60000);
    skills.addExperiences(Skill.THIEVING, 50000);
    skills.addExperiences(Skill.HUNTER, 40000);
  }

  // ------------------------------------------------------------------ saves

  /** Saves from this server's earlier stage values move onto live's. */
  function migrate(player) {
    if (Number(player.getAttribute(ATTRIBUTE.MODEL)) === 2) return;
    player.setAttribute(ATTRIBUTE.MODEL, 2);
    const old = ctx.quest.getStage(player);
    if (old <= 0) return;
    let next = OLD_STAGES[old] ?? old;
    if (old === 12 && player.getAttribute(ATTRIBUTE.OLD_SCROLL_HANDED) === true) next = STAGE.WEISS;
    player.setAttribute(ATTRIBUTE.DUNGEON, oldDungeonFlags(old));
    if (old >= 33 && old < 34) player.setAttribute(ATTRIBUTE.DUNGEON, oldDungeonFlags(old) | DUNGEON.ARDOUGNE_TELEPORT);
    ctx.quest.setStage(player, next);
  }

  function handleLogin({ player }) {
    migrate(player);
    ctx.sync(player);
  }

  function handleQuestCompleted({ player, key }) {
    if (key === "the_generals_shadow") ctx.sync(player);
  }

  function handleLogout({ player }) {
    if (player && ctx.scenes.get(player)) ctx.scenes.end(player, true);
  }

  // ------------------------------------------------------------------ dialogue

  const ours = (event) => !event.pages || event.pages.some((page) => page?.page === ctx.PAGE);

  function handleHook({ player, hook }) {
    hooks[hook]?.(player);
  }

  function handleAction(event) {
    if (ours(event)) (actions[event.stepId] ?? sceneActions[event.text])?.(event);
  }

  /**
   * A line's stage hooks run as the line is shown (the runtime's `before`): it reads a run of lines
   * as it builds the run, so applying them on the event itself moved the stage on lines early.
   */
  function handleLine(event) {
    if (!ours(event)) return;
    const text = String(event.text ?? "");
    const hits = lines.filter(([prefix]) => text.startsWith(prefix));
    if (!hits.length) return;
    const previous = event.before;
    event.before = () => {
      previous?.();
      for (const [, apply] of hits) apply(event.player);
    };
  }

  function answerCondition(event) {
    if (!(event?.pages ?? []).some((page) => page?.page === ctx.PAGE)) return null;
    const text = String(event.text ?? "").toLowerCase();
    const { player } = event;
    const helped = Number(player.getAttribute(HELPED_CULT_ATTRIBUTE)) === SIDE_HELPED;
    if (text.includes("opposed the cult")) return !helped;
    if (text.includes("helped the cult")) return helped;
    if (text.includes("song of the elves has not been completed")) return !ctx.isQuestComplete(player, "song_of_the_elves");
    if (text.includes("song of the elves has been completed")) return ctx.isQuestComplete(player, "song_of_the_elves");
    for (const unit of units) {
      const answer = unit.condition?.(text, player);
      if (answer !== null && answer !== undefined) return answer;
    }
    return null;
  }

  // ------------------------------------------------------------------ clicks

  function talkTo(name) {
    const handlers = units.map((unit) => unit.talk?.[name]).filter(Boolean);
    return (event) => handlers.some((handler) => handler(event) === true);
  }

  /** The clicked loc's own id and the form it shows this player (a multi-loc's). */
  function locIds(event) {
    const definition = event.definition ?? ObjectDefinition.forPlayer?.(event.objectId, event.player) ?? null;
    return [...new Set([event.objectId, definition?.id].filter((id) => id !== undefined))];
  }

  function handleObject(event) {
    if (event.handled || !event.player) return;
    const location = ctx.source(event.player, event.location);
    for (const id of locIds(event)) {
      for (const unit of units) {
        if (unit.object?.(event, id, location) !== true) continue;
        event.handled = true;
        return;
      }
    }
  }

  function handleItemOnObject(event) {
    if (event.handled) return;
    const location = ctx.source(event.player, event.location);
    if (locIds(event).some((id) => ghorrock.itemOnObject(event, id, location))) event.handled = true;
  }

  function handleItemOnItem(event) {
    if (!event.handled && ghorrock.itemOnItem(event)) event.handled = true;
  }

  function handleItemAction(event) {
    const option = String(event.option ?? "").toLowerCase();
    if (event.handled || (option !== "read" && option !== "inspect")) return;
    const handler = itemActions[event.itemId];
    if (!handler) return;
    event.handled = true;
    handler(event);
  }

  // ------------------------------------------------------------------ registration

  for (const key of [ATTRIBUTE.EVIDENCE, ATTRIBUTE.TOLD, ATTRIBUTE.QUESTIONS, ATTRIBUTE.FAMILY, ATTRIBUTE.TRAIL,
    ATTRIBUTE.DUNGEON, ATTRIBUTE.BRAZIERS, ATTRIBUTE.MODEL]) {
    api.persistAttribute(key, 0);
  }
  api.persistAttribute(ATTRIBUTE.OLD_SCROLL_HANDED, false);

  ctx.quest = registerQuest(api, {
    key: KEY,
    name: NAME,
    varpId: QUEST_VARP,
    varbitId: COMPLETION_VARBIT,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    completionJingleId: COMPLETION_JINGLE,
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.AGILITY.getIndex(), amount: 60000, label: "Agility" },
      { skillId: Skill.THIEVING.getIndex(), amount: 50000, label: "Thieving" },
      { skillId: Skill.HUNTER.getIndex(), amount: 40000, label: "Hunter" },
    ],
    scrollItemId: REWARD_MODEL,
    otherRewards: ["Ghorrock Dungeon Access"],
    rewardOrder: ["other", "xp"], // rsprox_transcripts/226/1694.txt tick 120072
    buildJournal,
    onReward: grantReward,
  });

  for (const unit of units) unit.attach?.();
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  const talkNames = new Set(units.flatMap((unit) => Object.keys(unit.talk ?? {})));
  for (const name of talkNames) api.onNpcInteraction(name, { "Talk-to": talkTo(name) });
  api.onObjectInteraction(handleObject);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemOnItem(handleItemOnItem);
  api.onItemAction(handleItemAction);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onPlayerDisconnect(handleLogout);
  api.onCustomEvent("quest:completed", handleQuestCompleted);
};
