/**
 * King's Ransom: Anna's trial, in the player's own copy of the courtroom (recording local 1003265, ticks 1273-1897).
 *
 * The witnesses' words are data/court.json. An argument that lands sets its proof varbit and the jury says so: four
 * ticks on the judge hammers, two later he calls for order and the questions come back. Three good arguments and the
 * thread make the verdict. A repeated argument has no answer. Leaving by the gate drops the trial, as the judge warns.
 *
 * Ours: the gardener was never called in the recording and the Wiki has no court lines for him, so he only answers for
 * the thread, with the defence's own lines; and the thread cannot be asked about once it is lost.
 */
const DATA = require("./data/court.json");
const { STAGE, VARBIT } = require("./State.KingsRansom");
const { CUT, GLIDE } = require("./Scenes.KingsRansom");
const { says, playerSays, menu, run, pick, wait, statement, box, linesOf, END } = require("./Script.KingsRansom");

const SCENE = "kings-ransom-court";
const MUSIC = 382; // Lore and Order
const COPY = { sourceChunk: [226, 532], size: [3, 4] };
const BOUNDS = [[1808, 1831, 4256, 4287, 0]];
const DESK = [1821, 4271, 0];
const STAND = [1821, 4275, 0];
const EXIT = [2737, 3471, 0];
/** The player's box has no way out, so the court is used from the desk. */
const REACH = 15;
const JUDGE_LOC = { id: 25956, x: 1819, y: 4275, face: 0, ready: 6898, hammer: 6899, sound: 3822 };
const GATE_LOC = 26042;
/** The jury's four groups: loc, tile and their resting, nodding and head-shaking seqs. */
const JURY = [
  { loc: "THE_JURY", x: 1815, y: 4270, ready: 6900, good: 6904, bad: 6908 },
  { loc: "THE_JURY_2", x: 1814, y: 4270, ready: 6901, good: 6905, bad: 6909 },
  { loc: "THE_JURY_3", x: 1815, y: 4272, ready: 6902, good: 6906, bad: 6910 },
  { loc: "THE_JURY_4", x: 1814, y: 4272, ready: 6903, good: 6907, bad: 6911 },
];
const REMARKS = {
  handyman: "I have my doubts about their innocence.", cook: "I have my doubts about their innocence.",
  dog_handler: "Why, that's a very good argument.", maid: "Why, that's a very good argument.",
  butler: "You know, I think that's true.", thread: "Hmmm...yes, that seems logical.",
};
/** kr_court_witness's values, and what the defence calls each. */
const WITNESSES = [
  { key: "handyman", option: "Handyman" }, { key: "dog_handler", option: "Dog handler" }, { key: "butler", option: "Butler" },
  { key: "cook", option: "Cook" }, { key: "maid", option: "Maid" }, { key: "gardener", option: "Gardener" },
];
const QUESTIONS = [
  ["dagger", "Ask about the dagger"], ["thread", "Ask about the thread"], ["poison", "Ask about the poison"],
  ["night", "Ask about the night of the murder"],
];
const PROOFS = [3911, 3912, 3913, 3914, 3915, 3916];
const GOOD_NEEDED = 3;
const BALLOONS = [
  [115, 1821, 4265, 1], [122, 1817, 4267, 3], [118, 1819, 4267, 3], [118, 1819, 4269, 1], [117, 1823, 4265, 1],
  [121, 1823, 4267, 1], [118, 1824, 4272, 1], [120, 1824, 4274, 3], [118, 1825, 4272, 3], [121, 1818, 4276, 2],
  [120, 1809, 4266, 0], [116, 1814, 4265, 1], [116, 1810, 4256, 1], [119, 1815, 4257, 3], [122, 1819, 4262, 1],
  [122, 1820, 4262, 3], [120, 1829, 4281, 0], [121, 1831, 4281, 3], [117, 1826, 4280, 2], [118, 1825, 4281, 3],
];
const NOT_GUILTY_JINGLE = 272;
/** [ticks after the copy opens, camera, look, rates]. */
const OPENING = [
  [1, [1819, 4258, 500], [1819, 4271, 300], CUT], [5, [1819, 4264, 500], [1819, 4271, 300], GLIDE],
  [7, [1819, 4266, 500], [1816, 4271, 300], GLIDE], [9, [1819, 4267, 500], [1819, 4271, 300], GLIDE],
  [11, [1819, 4267, 500], [1822, 4274, 300], GLIDE],
];
const VIEW = {
  judge: [[1818, 4271, 375], [1823, 4286, 300], GLIDE],
  prosecutor: [[1819, 4267, 300], [1816, 4273, 300], GLIDE],
  defence: [[1819, 4267, 300], [1826, 4280, 300], GLIDE],
  stand: [[1822, 4272, 325], [1818, 4285, 300], { rate: 100, rate2: 100 }],
  jury: [[1819, 4271, 400], [1815, 4271, 300], { rate: 20, rate2: 20 }],
  hammer: [[1818, 4273, 325], [1822, 4278, 300], CUT],
};

module.exports = function createCourt(api, state, script, Scenes) {
  const { Animation, GameObject, NpcIdentifiers: N, ObjectIdentifiers: O, ItemIdentifiers: I } = api.core;
  const THREAD = I.CRIMINALS_THREAD_2;
  const JUDGE = N.COURT_JUDGE;
  const WITNESS = 4338; // kr_court_witness: the servant named by varbit 3907
  /** player -> { scene, witness, good, bad, thread, proofs, jury } while they stand in the court. */
  const trials = new Map();
  const trialOf = (player) => trials.get(player) ?? null;

  const view = (player, name) => Scenes.camera(player, ...VIEW[name]);
  const cameraBack = (player) => player.getPacketSender().sendCameraReset();
  const judge = (text, more) => says("The judge", JUDGE, text, more);
  const prosecutor = (text, more) => says("Prosecutor", N.PROSECUTOR, text, more);
  const hasThread = (player) => player.getInventory().getAmount(THREAD) > 0;

  function animateLoc(player, id, x, y, face, seq) {
    const object = new GameObject(id, Scenes.tileFor(player, [x, y, 0]), 10, face, null);
    player.getPacketSender().sendObjectAnimation(object, new Animation(seq));
  }
  const judgeDoes = (player, seq) => animateLoc(player, JUDGE_LOC.id, JUDGE_LOC.x, JUDGE_LOC.y, JUDGE_LOC.face, seq);
  function hammer(player) {
    judgeDoes(player, JUDGE_LOC.hammer);
    Scenes.sound(player, JUDGE_LOC.sound);
  }
  function juryDoes(player, mood) {
    for (const group of JURY) animateLoc(player, O[group.loc], group.x, group.y, 3, group[mood]);
  }

  function seat(player, value) {
    const trial = trialOf(player);
    trial.witness = value;
    if (trial.stand) Scenes.removeActor(trial.scene, trial.stand);
    trial.stand = null;
    state.varbit(player, VARBIT.WITNESS, value);
    // Live takes the servant off the map between witnesses: a multi NPC the client met as nobody stays unseen (t1343).
    if (value) trial.stand = Scenes.actor(trial.scene, WITNESS, STAND, [1821, 4274]);
  }

  function clearVarbits(player) {
    for (const id of [VARBIT.GOOD, VARBIT.BAD, VARBIT.THREAD, VARBIT.WITNESS, ...PROOFS]) state.varbit(player, id, 0);
  }

  // --- the way in ------------------------------------------------------------------------------------------------------

  function stairs(player) {
    const stage = state.stage(player);
    if (stage !== STAGE.ATTORNEY) {
      script.alone(player, N.GUARD_63, [statement("Court is not in session today.")]);
      return;
    }
    script.alone(player, N.GUARD_63, [statement("Are you sure you are prepared for court?"), menu([
      { text: "Yes, I'm ready.", steps: [run(enter)] },
      { text: "No, I should gather more evidence.", steps: [playerSays("Hmm, I think I'll gather more evidence, first.")] },
    ])]);
  }

  function enter(player) {
    if (state.stage(player) !== STAGE.ATTORNEY || Scenes.held(player)) return;
    Scenes.hold(player);
    Scenes.fade(player, true);
    Scenes.later(player, 3, () => {
      if (!Scenes.alive(player)) return;
      const scene = Scenes.open(player, SCENE, BOUNDS, { musicTrack: MUSIC, allowSummonPet: false, barsFollowers: true },
        { instance: COPY, at: DESK, exit: EXIT });
      Scenes.controls(player, true, true);
      // The court's ops stay on through the trial, and its people are used from the desk, which the map boxes in.
      player.getMovementQueue().setBlockMovement(false);
      player.getPacketSender().sendHideNpcOps(false);
      player.getPacketSender().sendHideObjOps(false);
      Scenes.face(player, STAND);
      clearVarbits(player);
      trials.set(player, { scene, stand: null, witness: 0, good: 0, bad: 0, thread: false, proofs: new Set(),
        jury: Scenes.actor(scene, N.JURY, [1814, 4270, 0]) });
      Scenes.actor(scene, N.ANNA_2, [1822, 4271, 0], [1821, 4272]);
      Scenes.actor(scene, N.PROSECUTOR, [1817, 4271, 0], [1818, 4272]);
      for (const [ticks, at, look, rates] of OPENING) Scenes.later(scene, ticks, () => Scenes.camera(player, at, look, rates));
      Scenes.later(scene, 1, () => Scenes.fade(player, false));
      Scenes.later(scene, 13, () => openSession(player));
    });
  }

  const exhibit = (item, words) => box(item, `The prosecution presents the ${words} as evidence.`);
  const DAGGER = I.CRIMINALS_DAGGER, POT = I.PUNGENT_POT;

  function openSession(player) {
    const lines = linesOf(script.variant("trials-and-tribulations-the-court-is-in-session"));
    const find = (start) => lines.find((step) => (step.text ?? "").startsWith(start)).text;
    script.alone(player, JUDGE, [
      judge("This court is now in session.", { onShow: (who) => view(who, "judge") }),
      wait((who, resume) => {
        hammer(who);
        Scenes.later(trialOf(who).scene, 2, resume);
      }),
      judge(find("This trial is to determine"), { onShow: (who) => judgeDoes(who, JUDGE_LOC.ready) }),
      judge("Is the prosecution ready?"),
      prosecutor("The prosecution is ready, Your Honour.", { onShow: (who) => view(who, "prosecutor") }),
      judge("Is the defence ready?"),
      playerSays("The defence is ready, Your Honour.", { onShow: (who) => view(who, "defence") }),
      judge("Very well. The prosecution may present its case."),
      prosecutor("Thank you, Your Honour.", { onShow: (who) => view(who, "prosecutor") }),
      prosecutor(find("Members of the jury")),
      prosecutor(find("First, the dagger.")), exhibit(DAGGER, "dagger"),
      prosecutor(find("Second, the thread.")), exhibit(THREAD, "thread"),
      prosecutor(find("Last, but certainly")), exhibit(POT, "poison"),
      judge("Thank you, prosecutor.", { onShow: (who) => view(who, "judge") }),
      judge(find("Defence, as this is")), judge(find("You may call for a recess")), judge(find("simply speak to me")),
      judge(find("Your job is to disprove")),
      judge("Who would you like to call as a witness?", { onShow: (who) => { cameraBack(who); Scenes.release(who); } }),
      witnessMenu(),
    ]);
  }

  // --- witnesses --------------------------------------------------------------------------------------------------------

  function witnessMenu(second = false) {
    const page = (second ? WITNESSES.slice(3) : WITNESSES.slice(0, 3)).map((witness) => ({ text: witness.option, steps: [
      playerSays(`The defence calls the Sinclairs' ${witness.option.toLowerCase()}.`),
      run((player) => call(player, WITNESSES.indexOf(witness) + 1)),
    ] }));
    return menu([...page, { text: second ? "Previous page" : "Next page", steps: [pick(() => [witnessMenu(!second)])] }], "Choose your witness:");
  }

  function call(player, value) {
    const trial = trialOf(player);
    if (!trial || state.stage(player) !== STAGE.ATTORNEY) return;
    if (trial.witness) seat(player, 0);
    Scenes.puff(player, STAND);
    view(player, "stand");
    Scenes.later(trial.scene, 1, () => seat(player, value));
    Scenes.later(trial.scene, 2, () => cameraBack(player));
  }

  /** Talk-to on the servant on the stand. */
  function examine(event) {
    const { player } = event;
    const trial = trialOf(player);
    const witness = WITNESSES[(trial?.witness ?? 0) - 1];
    if (!witness || state.stage(player) !== STAGE.ATTORNEY) return;
    const testimony = DATA.witnesses[witness.key];
    const spoken = (list) => list.map(([who, text]) => who === "player" ? playerSays(text) : says(testimony?.name ?? "", event.npcId, text));
    script.play(event, [...spoken(testimony?.intro ?? []), pick((who) => [questions(who, witness.key, spoken)])]);
  }

  function questions(player, key, spoken) {
    const offered = QUESTIONS.filter(([topic]) => topic === "thread" ? hasThread(player) : DATA.witnesses[key]);
    if (!offered.length) return END;
    return menu(offered.map(([topic, text]) => ({ text, steps: [pick((who) => answer(who, key, topic, spoken))] })));
  }

  function answer(player, key, topic, spoken) {
    const trial = trialOf(player);
    if (!trial) return [END];
    const again = pick((who) => [questions(who, key, spoken)]);
    if (topic === "thread") {
      // Everyone's argument has the same start and end; the gardener has nothing of his own between them.
      const lines = DATA.witnesses[key]?.questions.thread.lines
        ?? [DATA.witnesses.maid.questions.thread.lines[0], DATA.witnesses.maid.questions.thread.lines.at(-1)];
      const [question, ...rest] = spoken(lines);
      const steps = [question, box(THREAD, "You show them the thread."), ...rest];
      return trial.thread ? [...steps, END] : [...steps, ...reaction("thread", "good", (who) => {
        trialOf(who).thread = true;
        state.varbit(who, VARBIT.THREAD, 1);
      }), again];
    }
    const { lines, result, varbit } = DATA.witnesses[key].questions[topic];
    if (!result || trial.proofs.has(varbit)) return [...spoken(lines), again];
    return [...spoken(lines), ...reaction(key, result, (who) => {
      const now = trialOf(who);
      now.proofs.add(varbit);
      now[result]++;
      state.varbit(who, varbit, 1);
      state.varbit(who, result === "good" ? VARBIT.GOOD : VARBIT.BAD, now[result]);
    }), again];
  }

  /** The jury's answer to the last line, the hammer, and the verdict when the case is made. */
  function reaction(remark, mood, record) {
    return [
      wait((player, resume) => {
        const { scene, jury } = trialOf(player);
        Scenes.hold(player);
        record(player);
        jury?.forceChat(REMARKS[remark]);
        juryDoes(player, mood);
        view(player, "jury");
        Scenes.later(scene, 4, () => { hammer(player); view(player, "hammer"); });
        Scenes.later(scene, 6, () => { Scenes.release(player); resume(); });
      }),
      judge("Order! ORDER!", { onShow: (player) => {
        judgeDoes(player, JUDGE_LOC.ready);
        juryDoes(player, "ready");
        cameraBack(player);
      } }),
      pick((player) => won(player) ? verdict() : []),
    ];
  }

  const won = (player) => trialOf(player)?.thread === true && trialOf(player).good >= GOOD_NEEDED;

  function verdict() {
    return [
      judge("I believe we've heard enough.", { onShow: (player) => { Scenes.hold(player); seat(player, 0); Scenes.puff(player, STAND); } }),
      judge("Would the jury please pronounce their verdict?"),
      run((player) => view(player, "jury")),
      statement("NOT GUILTY"),
      judge("Very well. Anna Sinclair, you are hereby declared 'not guilty' by a jury of your peers. You are free to go.",
        { onShow: (player) => view(player, "judge") }),
      run(acquit),
      END,
    ];
  }

  function acquit(player) {
    const { scene } = trialOf(player);
    state.advance(player, STAGE.VERDICT);
    player.getInventory().deleteNumber(THREAD, player.getInventory().getAmount(THREAD));
    player.getPacketSender().sendJingle(NOT_GUILTY_JINGLE);
    cameraBack(player);
    for (const [id, x, y, face] of BALLOONS) Scenes.loc(scene, { id, x, y, face });
    Scenes.release(player);
  }

  // --- everybody else in the room --------------------------------------------------------------------------------------

  const afterwards = (event, name) => script.play(event, linesOf(script.variant(`trials-and-tribulations-${name}`)));

  function talkJudge(player) {
    const over = state.stage(player) >= STAGE.VERDICT;
    if (over) {
      const lines = linesOf(script.variant("trials-and-tribulations-talking-to-judge-after-the-case-is-over"));
      script.alone(player, JUDGE, lines.map((step) => step.player ? step : judge(step.text)));
    } else if (won(player)) script.alone(player, JUDGE, verdict()); // the chat was closed on the verdict
    else script.alone(player, JUDGE, [judge("Who would you like to call as a witness?"), witnessMenu()]);
  }

  /** The prosecution's case again, in the recording's second wording (t1358). */
  function repeatCase() {
    return [
      playerSays("Could you please repeat your case? I'd like to go over some of the points."),
      prosecutor("Certainly."),
      prosecutor("Members of the jury, I am going to present you with evidence that decisively proves Anna Sinclair is a murderer."),
      prosecutor("First, the dagger. The dagger was found, stabbed into Lord Sinclair's body. It has the fingerprints of Anna Sinclair all over it."),
      exhibit(DAGGER, "dagger"),
      prosecutor("Second, the thread. This thread was found at the scene of the crime. It matches Anna Sinclair's clothes."),
      exhibit(THREAD, "thread"),
      prosecutor("And last, but certainly not least, the poison that actually killed Lord Sinclair. It was found at the scene of the crime and had been bought by the defendant. Members of the jury, this woman is guilty."),
      exhibit(POT, "poison"),
    ];
  }

  function talk(event) {
    const { player, npc } = event;
    const trial = trialOf(player);
    if (!trial || !trial.scene.actors.includes(npc)) return false;
    event.handled = true;
    const over = state.stage(player) >= STAGE.VERDICT;
    const id = npc.getId();
    if (id === WITNESS) examine(event);
    else if (id === N.ANNA_2) {
      if (over) afterwards(event, "talking-to-anna-after-winning-the-case");
      else script.play(event, [{ npc: "Don't waste time talking to me, defend me!" }]);
    } else if (id === N.PROSECUTOR) {
      if (over) afterwards(event, "talking-to-prosecutor-after-the-case-is-over");
      else script.play(event, repeatCase());
    }
    return true;
  }

  function leave(player) {
    clearVarbits(player);
    Scenes.travel(player, EXIT, { rest: 2, moved: () => {
      Scenes.end(player, false);
      player.moveTo(new api.core.Location(...EXIT));
      Scenes.hold(player);
    } });
  }

  /** Saved in the courtroom when it was not a copy yet: they wake at the top of the stairs. */
  function wake(player) {
    const at = player.getLocation();
    if (!trialOf(player) && !player.getPrivateArea() && BOUNDS.some(([x1, x2, y1, y2, z]) => at.getZ() === z && at.getX() >= x1 && at.getX() <= x2 && at.getY() >= y1 && at.getY() <= y2)) {
      player.moveTo(new api.core.Location(...EXIT));
    }
  }

  function object(event) {
    const { player, objectId } = event;
    if (!trialOf(player) || (objectId !== JUDGE_LOC.id && objectId !== GATE_LOC)) return false;
    const option = event.definition?.getInteractions?.()?.[event.clickType - 1];
    if (objectId === JUDGE_LOC.id && option === "Talk-to") talkJudge(player);
    else if (objectId === GATE_LOC && option === "Exit") leave(player);
    else return false;
    event.handled = true;
    return true;
  }

  function route(event) {
    if (trialOf(event.player) && (event.objectId === JUDGE_LOC.id || event.objectId === GATE_LOC)) event.destination = { ...event.sourceLocation };
  }

  function npcRoute(event) {
    if (!trialOf(event.player)?.scene.actors.includes(event.npc)) return;
    event.range = REACH;
    event.ignoreProjectileClip = true;
  }

  Scenes.onEnd((player, scene, logout) => {
    if (trials.get(player)?.scene !== scene) return;
    trials.delete(player);
    if (!logout) clearVarbits(player);
  });

  return { stairs, wake, enter, talk, object, route, npcRoute, trialOf };
};
Object.assign(module.exports, { BALLOONS, DESK, EXIT });
