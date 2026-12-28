// Lady Table's room (room 2): the twelve statues, one missing, then brought back in the dark.
//
// rsprox capture RecruitmentDrive.bin (revision 242.1), ticks 625-710, 1848-1977, 2718-2781,
// 2879-2940, 3512-3589 (times from the tick her first line shows, 2 ticks after arriving):
//   - rd_room_order (658) and rd_templock_2 (667) take the layout (12 and 7 in the captures); the
//     twelve rd_statue_multi locs (7290-7301) read 658, one of them showing nothing.
//   - Her four lines show at +0, +5, +10 and +15, none with a continue, and close at +18.
//   - At +38 "We will now dim the lights ..." with the fade out; at +43 658 goes back to 0 (every
//     statue shows) with "Please touch the statue you think has been added."; the fade in at +46.
//   - Touching the statue that was missing passes (rd_room2_complete 660, the observer's line);
//     any other fails.
//   - A talk once the statues are back: "What am I supposed to be doing again?" and her two
//     answers; after passing: "Very well done, [player name]. We might make a Temple Knight of you
//     yet." (tick 1924).
//   - The Wiki: talking to her holds the room change until the conversation is closed.
module.exports = function createTableRoom(api, course, ids) {
  const ROOM = 2;
  const NPC = ids.LADY_TABLE;
  const LAYOUT_VARBIT = 658; // rd_room_order
  const LAYOUT_COPY_VARBIT = 667; // rd_templock_2
  const FIRST_STATUE = 7290;
  const STATUES = 12;
  const V_ENTER = "the-tests-lady-table-entering-the-room";
  const V_AFTER = "the-tests-lady-table-after-waiting-10-seconds";
  const V_TALK = "the-tests-lady-table-talking-to-lady-table-after-the-statues-have-shuffled";
  const AFTER_PASS = "Very well done, [player name]. We might make a Temple Knight of you yet.";
  const LINE_GAP = 5;
  const CLOSE_AT = 18;
  const DIM_AT = 38;
  const REVEAL_AT = 43;
  const FADE_IN_AT = 46;

  /** Player -> { answer, revealed, dark, clock, held, steps } for the room: `clock` counts the show's ticks, `held` owns its line. */
  const attempts = new WeakMap();

  function layoutAnswer(layout) {
    const statues = Array.from({ length: STATUES }, (_, i) => api.core.CacheDefinitions.getObject(FIRST_STATUE + i).transforms);
    const visible = statues.map((variants) => variants[layout < variants.length - 1 ? layout : variants.length - 1]);
    return statues.map((variants) => variants[0]).find((id) => !visible.includes(id));
  }

  function enter(player) {
    const layout = 1 + Math.floor((ids.random ?? Math.random)() * STATUES);
    const attempt = { answer: layoutAnswer(layout), revealed: false, dark: false, clock: 0, held: null, steps: [] };
    attempts.set(player, attempt);
    player.getPacketSender().sendVarbit(LAYOUT_VARBIT, layout).sendVarbit(LAYOUT_COPY_VARBIT, layout);
    const [dimLine, touchLine] = course.lines(course.variant(V_AFTER));
    const line = (text) => () => { attempt.held = course.talks.hold(player, NPC, text); };
    attempt.steps = [
      ...course.lines(course.variant(V_ENTER)).map(({ text }, index) => ({ at: index * LINE_GAP, run: line(text) })),
      { at: CLOSE_AT, run: () => course.talks.release(player) },
      { at: DIM_AT, run: () => {
        line(dimLine.text)();
        attempt.dark = true;
        course.fade(player, true);
      } },
      { at: REVEAL_AT, run: () => {
        attempt.revealed = true;
        player.getPacketSender().sendVarbit(LAYOUT_VARBIT, 0);
        line(touchLine.text)();
      } },
      { at: FADE_IN_AT, run: () => {
        attempt.dark = false;
        course.fade(player, false);
        course.talks.afterChat(player, attempt.held, () => {
          if (attempts.get(player) === attempt && !attempt.dark) course.closeFade(player);
        });
      } },
      // A click on the fade in's own tick still does nothing; from the next on it closes the line (rsprox.com
      // e20a6aa58be74c75b22794ea12089252 t4642-4643).
      { at: FADE_IN_AT + 1, run: () => course.talks.letGo(player) },
    ];
    show(player, attempt);
  }

  /**
   * One tick of the show. A step that is due waits while any chatbox but the show's own line is up: a talk with her (the Wiki)
   * or, ours, anything else.
   */
  function show(player, attempt) {
    if (attempts.get(player) !== attempt || !course.inRoom(player, ROOM)) return;
    const [step] = attempt.steps;
    if (attempt.clock < step.at) attempt.clock++;
    if (attempt.clock >= step.at && ownChat(player, attempt)) {
      attempt.steps.shift();
      step.run();
    }
    if (attempt.steps.length) course.laterInside(player, 1, () => show(player, attempt));
  }

  /** Whether nothing is up but the show's own held line. */
  function ownChat(player, attempt) {
    const sender = player.getPacketSender();
    return sender.getChatboxGroupId() < 0 || sender.getChatboxOwner() === attempt.held;
  }

  function clear(player) {
    if (attempts.get(player)?.dark) course.closeFade(player);
    attempts.delete(player);
  }

  function touch(event) {
    const { player, objectId, definition } = event;
    if (objectId < FIRST_STATUE || objectId >= FIRST_STATUE + STATUES) return false;
    if (!course.inRoom(player, ROOM)) return false;
    const attempt = attempts.get(player);
    if (!attempt?.revealed || course.isPassed(player, ROOM)) return true;
    if (definition?.id === attempt.answer) {
      course.sayPassed(player, NPC, course.passRoom(player, ROOM));
      return true;
    }
    course.fail(player, [{ npc: NPC, text: course.failLine() }]);
    return true;
  }

  function talk(event) {
    const { player } = event;
    const attempt = attempts.get(player);
    if (!course.inRoom(player, ROOM) || !attempt) return course.refuse(event);
    if (course.isPassed(player, ROOM)) {
      course.say(player, [{ npc: NPC, text: AFTER_PASS }]);
      return true;
    }
    const talkLines = course.lines(course.variant(V_TALK));
    course.say(player, talkLines.map((line) => (line.player ? { player: line.player } : { npc: NPC, text: line.text })));
    return true;
  }

  course.defineRoom(ROOM, { enter, clear });
  api.onObjectInteraction("Statue", { Touch: touch });
  api.onNpcInteraction("Lady Table", { "Talk-to": talk });

  return { layoutAnswer };
};
