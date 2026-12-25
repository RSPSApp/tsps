/**
 * Duke's combat training after Monkey Madness II: two sessions of 50,000 experience in a combat
 * skill of the player's choice.
 *
 * Words: OSRS Wiki, Transcript:Duke (monkey) (oldid 15123081). The menu's title and rows are the
 * picture on Duke (monkey) (oldid 15199872), drawn by the client's shared list menu (group 187).
 * Monkey Madness II (oldid 15430632): "You cannot be trained if you have not yet been trained by
 * Daero after completing Monkey Madness I."
 *
 * Gaps: the training was not checked against a recording, so the length of the black screen is ours, the "combat-related
 * sound effects" are left out (the Wiki does not name them), and the line for a player Daero has not
 * trained is ours. Nothing says the same skill can't be picked twice, so it can.
 */
const { createQuestScenes } = require("../QuestScenes");

const SESSIONS = 2;
const EXPERIENCE = 50000;
const SESSIONS_ATTRIBUTE = "quest.monkey_madness_ii.duke-sessions";
const DAERO_TRAINED_STAGE = 10; // Monkey Madness I (mm_main) once Daero's training is done
const BLACK_TICKS = 5;

const MENU_GROUP = 187;
const MENU_ROWS = (MENU_GROUP << 16) | 3;
const MENU_SCRIPT = 217;
const RESET_SCRIPT = 2524;
const MENU_TITLE = "Duke's combat training";

const FIRST_OFFER = "King Awowogei has ordered me to offer you some advanced combat training. You can have two training sessions with me, so please choose the kind of training you'd like for your first session.";
const SECOND_OFFER = "I can offer you one more combat training session. What kind of training would you like?";
const CONCLUDED = "This concludes the advanced combat training. I must return to my duties now - King Awowogei has put me in charge of the guard to replace Kruk.";
const FINISHED = "Please excuse me; I have much to oversee now that King Awowogei has put me in charge of the guard to replace Kruk.";

module.exports = function attachTraining(api, { isComplete, experienceWithheld }) {
  const {
    ActionDialogue, CountdownTask, DialogueChainBuilder, EndDialogue, NpcDialogue, NpcIdentifiers, OptionDialogue,
    PlayerDialogue, Skill, StatementDialogue, TaskManager,
  } = api.core;
  const DUKE = NpcIdentifiers.DUKE_2; // 7176, what the spawned 7177 becomes once the quest is complete
  const DUKE_IDS = new Set([DUKE, 7177]);
  const { fade } = createQuestScenes(api);
  const ROWS = [
    ["Attack", Skill.ATTACK], ["Strength", Skill.STRENGTH], ["Defence", Skill.DEFENCE],
    ["Hitpoints", Skill.HITPOINTS], ["Magic", Skill.MAGIC], ["Ranging", Skill.RANGED], ["(Cancel)", null],
  ];
  const menus = new WeakSet(); // players with Duke's menu open
  const training = new WeakSet(); // players behind the black screen

  const sessions = (player) => Number(player.getAttribute(SESSIONS_ATTRIBUTE)) || 0;
  const npc = (text) => (index) => new NpcDialogue(index, DUKE, text);
  const says = (text) => (index) => new PlayerDialogue(index, text);
  const then = (execute) => (index) => new ActionDialogue(index, { execute });
  const end = (index) => new EndDialogue(index);

  function talk(player, ...steps) {
    const chain = new DialogueChainBuilder();
    steps.forEach((step, index) => chain.add(step(index)));
    player.getDialogueManager().startDialogues(chain);
  }

  function daeroTrained(player) {
    const request = { player, key: "monkey_madness_i", stage: null };
    api.emitCustomEvent("quest:get-stage", request);
    return request.stage === null || request.stage >= DAERO_TRAINED_STAGE;
  }

  function openMenu(player) {
    const sender = player.getPacketSender();
    sender.sendInterfaceRemoval();
    sender.sendClientScript(RESET_SCRIPT, -1, -1).sendInterface(MENU_GROUP);
    sender.sendClientScript(MENU_SCRIPT, MENU_TITLE, ROWS.map(([label]) => label).join("|"), 1);
    sender.sendInterfaceFlagsRange(MENU_ROWS, 0, ROWS.length - 1, 1);
    menus.add(player);
  }

  function selectRow(event) {
    const { player } = event;
    if (event.buttonId !== MENU_ROWS || !menus.has(player)) return;
    const row = ROWS[event.slot ?? event.action];
    if (!row) return;
    event.handled = true;
    menus.delete(player);
    player.getPacketSender().sendInterfaceRemoval();
    const [label, skill] = row;
    if (!skill) {
      talk(player, says("No thanks."), npc("As you wish. Speak to me again if you change your mind."), end);
      return;
    }
    talk(player, (index) => new OptionDialogue(index, {
      executeOption: (option) => {
        if (Number(option) === 1) {
          talk(player, (at) => new StatementDialogue(at, "Duke teaches you some advanced techniques..."),
            then(() => train(player, skill)));
        } else talk(player, npc("Speak to me again if you change your mind."), end);
      },
    }, "Yes", "No").setTitle(`Receive 50,000 XP in ${label}?`));
  }

  function train(player, skill) {
    player.getPacketSender().sendInterfaceRemoval();
    const done = sessions(player);
    if (done >= SESSIONS || training.has(player)) return;
    player.setAttribute(SESSIONS_ATTRIBUTE, done + 1);
    if (!experienceWithheld(player)) player.getSkillManager().addExperiences(skill, EXPERIENCE);
    training.add(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    fade(player, true);
    // Its own key: a player-wide cancel must not leave the player held.
    TaskManager.submit(new CountdownTask({}, BLACK_TICKS, () => {
      training.delete(player);
      player.getMovementQueue().setBlockMovement(false);
      if (player.isRegistered?.() === false) return;
      fade(player, false);
      if (done + 1 >= SESSIONS) talk(player, npc(CONCLUDED), end);
      else talk(player, says("... wow, that was tiring!"), npc("Exercise is good for you."), npc(SECOND_OFFER), then(() => openMenu(player)));
    }));
  }

  /** Talk-to Duke; false leaves him to the ordinary dialogue before the quest is complete. */
  function handleTalk(event) {
    const { player } = event;
    if (!DUKE_IDS.has(event.npcId) || !isComplete(player)) return false;
    event.handled = true;
    if (training.has(player)) return true;
    const done = sessions(player);
    if (done >= SESSIONS) talk(player, npc(FINISHED), end);
    else if (!daeroTrained(player)) player.sendMessage("Duke can't train you until Daero has trained you in the Grand Tree.");
    else talk(player, npc(done === 0 ? FIRST_OFFER : SECOND_OFFER), then(() => openMenu(player)));
    return true;
  }

  api.persistAttribute(SESSIONS_ATTRIBUTE, 0);
  api.onInterfaceActionClick(selectRow);
  // The list menu is shared (teleports, rings): a closed one must not keep claiming clicks.
  api.onCustomEvent("interface:closed", ({ player, interfaceId }) => {
    if (interfaceId === MENU_GROUP) menus.delete(player);
  });
  /** "monkey-madness-ii:duke-trained" { player, complete }: whether both sessions are done (the heavy ballista). */
  api.onCustomEvent("monkey-madness-ii:duke-trained", (request) => {
    request.complete = sessions(request.player) >= SESSIONS;
  });

  api.onCustomEvent("monkey-madness-ii:duke-trained-setup", ({ player }) => {
    player.setAttribute(SESSIONS_ATTRIBUTE, SESSIONS);
  });

  return { handleTalk };
};
