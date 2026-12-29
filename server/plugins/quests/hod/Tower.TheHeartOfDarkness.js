/** The four Tower of Ascension trials: RSProx 1695 and the OSRS Wiki walkthrough. */
module.exports = function tower(shared) {
  const { api, PAGE, S, Scenes, play, after, locate, variantSteps, advance, held, stage, stopFollowing } = shared;
  const { Animation, CombatMethod, CombatType, Graphic, HitDamage, HitMask, Location, NPC, PathFinder, PendingHit, PrayerHandler, Skill } = api.core;
  const ObstacleRunner = require('../../skills/agility/ObstacleRunner.Agility');
  const { crossingFor } = require('../../objects/WallDoor.Doors');
  const { holdSceneClicks } = require('../QuestScenes');
  const STATE_ATTRIBUTE = 'the-heart-of-darkness:tower';
  const JANUS = 13766, ITZLA = 13770, ITZLA_FIGHTER = 13771, ITZLA_READY = 13772, ITZLA_OPPONENT = 13784, ITZLA_DOWN = 13785;
  const STRONG_BRAWLERS = [13775, 13776];
  // The second trial's sixteen stand at their posts from the start and step out wave by wave, in this order; [id, x, y, facing]
  // (RSProx 1140 ticks 6431 to 6656). Half of them go for the player, half for the prince.
  const BRAWLERS = [
    [[13773, 1641, 3227, [1641, 3226]], [13774, 1642, 3226, [1642, 3225]], [13774, 1640, 3227, [1640, 3226]], [13773, 1639, 3226, [1639, 3225]]],
    [[13773, 1646, 3221, [1645, 3221]], [13775, 1645, 3220, [1644, 3220]], [13776, 1646, 3222, [1645, 3222]], [13774, 1645, 3223, [1644, 3223]]],
    [[13777, 1642, 3217, [1642, 3218]], [13776, 1641, 3216, [1641, 3217]], [13773, 1640, 3216, [1640, 3217]], [13778, 1639, 3217, [1639, 3218]]],
    [[13775, 1637, 3217, [1638, 3218]], [13778, 1636, 3218, [1637, 3219]], [13777, 1636, 3225, [1637, 3224]], [13776, 1637, 3226, [1638, 3225]]],
  ];
  const SHOUTS = ['Brawlers attack!', "Don't go so easy on them this time, brawlers!", 'Conjurers, aid your brawlers!', "Let's see if you can handle this!"];
  const HIT = 11553, TAKE_KNEE = 11554, STAND = 11555;
  const ATTACK_ONLY = 0b00010, TALK_ONLY = 0b00001, HEAL_ONLY = 0b00100;
  const ASCENDED = [13767, 13768, 13769], ACOLYTES = [13780, 13781, 13782, 13783];
  const NAMES = ['Tenoch', 'Silia', 'Adrius', 'Eleuia'];
  const KEY = 29877, BOOK = 29878, POEM = 29879, SCRAPS = [29880, 29881, 29882], NOTE = 29883, BANDAGE = 29884;
  const GATE = 55354, BOOK_CHEST = 54372, LETTER_CHEST = 54376, DIRECTION_CHEST = 54374, MEDICAL_BOX = 54378, STAIRS = [54370, 54371];
  const LETTER_INTERFACE = 809, DIRECTION_INTERFACE = 810, PAPER_INTERFACE = 808;
  // Pick-lock on the locked gate (RSProx 1695 ticks 3274-3277): the try with its sound as the player gets there, the
  // failure three ticks on.
  const PICK_ANIMATION = 10095, PICK_SOUND = 2407, PICK_FAIL_SOUND = 2402;
  const MAIN_MODAL = (161 << 16) | 16;
  const WORDS = [['Chua', 'Moki', 'Lini', 'Kualt'], ['Chaki', 'Koma', 'Ueai', 'Huka'], ['Iknil', 'Kemo', 'Ami', 'Ikam']];
  const DIRECTIONS = ['Makt', 'Takam', 'Uitt', 'Silam'], COMPASS = ['North', 'East', 'South', 'West'];
  /** What the first trial keeps, all of it cleared as the second begins (RSProx 1695 tick 3442). */
  const FIRST_TRIAL_DONE = { gate: 0, lettersOpen: 0, directionsOpen: 0, readPoem: 0, translated: 0 };
  const PREFIX = 'descending-into-the-tower-of-ascension-';
  const V = {
    FIRST: PREFIX + 'first-trial', KEY: PREFIX + 'first-trial-pickpocketing-a-cultist',
    BOOK: PREFIX + 'first-trial-unlocking-the-south-west-gate-and-chest',
    HINT: PREFIX + 'first-trial-talking-to-prince-itzla-arkan-before-receiving-the-poem',
    TRANSLATE: PREFIX + 'first-trial-talking-to-prince-itzla-arkan-after-reading-the-poem',
    NOTE: PREFIX + 'first-trial-talking-to-prince-itzla-arkan-with-the-completed-note',
    PHRASE: PREFIX + 'first-trial-talking-to-forebearer-janus-with-the-completed-note',
    ASCENDED: PREFIX + 'first-trial-talking-to-an-emissary-ascended-before-completing-the-first-trial',
    ASCENDED_DONE: PREFIX + 'talking-to-an-emissary-ascended-after-completing-the-first-trial',
    AFTER_FIRST: PREFIX + 'talking-to-forebearer-janus-after-completing-the-first-trial',
    SECOND: PREFIX + 'second-trial-talking-to-forebearer-janus',
    SECOND_ITZLA: PREFIX + 'second-trial-talking-to-itzla-before-beginning-the-fight',
    SECOND_DONE: PREFIX + 'second-trial-after-the-fight',
    SECOND_ITZLA_DONE: PREFIX + 'second-trial-after-the-fight-talking-to-itzla',
    THIRD: PREFIX + 'third-trial', THIRD_PLAN: PREFIX + 'third-trial-strategizing-with-prince-itzla', THIRD_ITZLA: PREFIX + 'third-trial-talking-to-prince-itzla-again',
    CHOOSE: PREFIX + 'third-trial-choosing-the-traitor',
    THIRD_DONE: PREFIX + 'third-trial-talking-to-prince-itzla-arkan-after-the-execution',
    FOURTH: PREFIX + 'fourth-trial', YIELDED: PREFIX + 'speaking-to-forebearer-janus-after-defeating-prince-itzla',
  };
  const pick = values => values[Math.floor(Math.random() * values.length)];
  const active = player => Scenes.get(player)?.name === 'tower' ? Scenes.get(player) : null;
  // Leaving the tower clears the opponent but keeps the journal on TRIAL_4.
  const duelStage = value => value === S.TRAITOR || value === S.TRIAL_4;
  const locks = new WeakMap(), picking = new WeakMap();
  /** Where every way out of the tower lands: the trial exit's tile in the lobby. */
  const LOBBY = new Location(1637, 3221, 0);

  function state(player) {
    let value = player.getAttribute(STATE_ATTRIBUTE);
    if (!value || typeof value !== 'object') {
      value = { letters: pick(['DAWN', 'RALO', 'RANI']), directions: Array.from({ length: 4 }, () => Math.floor(Math.random() * 4)), phrase: WORDS.map(pick), traitor: Math.floor(Math.random() * 4) };
      player.setAttribute(STATE_ATTRIBUTE, value);
    }
    return value;
  }

  function change(player, values) {
    player.setAttribute(STATE_ATTRIBUTE, { ...state(player), ...values });
    syncVarbits(player);
  }

  function syncVarbits(player) {
    if (stage(player) < S.TRIALS_EXPLAINED) return;
    const data = state(player), sender = player.getPacketSender();
    for (const [id, value] of [[11133, data.failed2], [11134, data.consulted], [11135, data.failed3], [11140, data.failures],
      [11165, data.gate], [11166, data.lettersOpen], [11167, data.directionsOpen], [11168, data.attempts], [11170, data.readPoem], [11171, data.translated]]) sender.sendVarbit(id, Number(value) || 0);
  }

  function box(player, text, items = []) {
    play(player, JANUS, V.FIRST, () => [{ type: 'message', text, id: 'hod-tower-box', items }]);
  }

  function give(player, ids, text) {
    const missing = ids.filter(id => !held(player, id) && !(SCRAPS.includes(id) && held(player, NOTE)));
    if (!missing.length) { box(player, 'You open the chest, but there is nothing of interest inside.'); return; }
    if (player.getInventory().getFreeSlots() < missing.length) { box(player, text.replace(/\.$/, ", but you don't have enough room to take them."), ids); return; }
    for (const id of missing) player.getInventory().adds(id, 1);
    box(player, text, ids);
  }

  function selectVariant({ player, npcId }) {
    const scene = active(player);
    if (!scene) return null;
    const current = stage(player);
    if (npcId === JANUS) {
      if (current === S.TRIAL_1) return held(player, NOTE) ? V.PHRASE : V.FIRST;
      if (current === S.PASSPHRASE) return V.AFTER_FIRST;
      if (current === S.TRIAL_2) return V.SECOND;
      if (current === S.SURVIVED) return V.THIRD;
      if (current === S.TRIAL_3) return PREFIX + 'third-trial-talking-to-janus-during-the-trial';
      if (duelStage(current) && !scene.duel) return V.FOURTH;
      if (current >= S.YIELDED) return V.YIELDED;
    }
    if ([ITZLA, ITZLA_FIGHTER, ITZLA_READY].includes(npcId)) {
      if (current === S.TRIAL_1) return held(player, NOTE) ? V.NOTE : state(player).readPoem ? V.TRANSLATE : V.HINT;
      if (current === S.TRIAL_2) return V.SECOND_ITZLA;
      if (current === S.SURVIVED) return V.SECOND_ITZLA_DONE;
      if (current === S.TRIAL_3) return state(player).consulted ? V.THIRD_ITZLA : V.THIRD_PLAN;
      if (current === S.TRAITOR) return V.THIRD_DONE;
    }
    if (ASCENDED.includes(npcId)) return current < S.PASSPHRASE ? V.ASCENDED : V.ASCENDED_DONE;
    const index = ACOLYTES.indexOf(npcId);
    return index >= 0 ? PREFIX + 'third-trial-questioning-' + NAMES[index].toLowerCase() : null;
  }

  const traitorConditions = {
    DFyb_t: [0, false], rgz6SK: [0, false], eXupGb: [0, true], '-Kj4rx': [0, true],
    LX4ceH: [1, false], W981Jm: [1, false], 'rTbiB-': [1, true], eHBR0T: [1, true],
    gA4fIP: [2, false], V9XCM3: [2, false], xfk_Av: [2, true], JQsjvj: [2, true],
    ahMG0V: [3, false], Rp_XWa: [3, false], BoafeO: [3, true], 'F-P-z3': [3, true],
  };
  function answerCondition({ player, stepId }) {
    if (!active(player)) return null;
    const data = state(player);
    if (traitorConditions[stepId]) { const [index, yes] = traitorConditions[stepId]; return (data.traitor === index) === yes; }
    switch (stepId) {
      case 'axmZBm': return false;
      case 'HrF8WL': return !held(player, NOTE) && !SCRAPS.some(id => held(player, id));
      case 'fiET8W': return SCRAPS.some(id => held(player, id)) && !held(player, NOTE);
      case 'pI4GD8': return !held(player, KEY) && !data.gate;
      case 'EgeN2l': return (held(player, KEY) || data.gate) && !held(player, BOOK);
      case 'vl7lj7': return held(player, BOOK) && !held(player, POEM);
      case 'sWx0Gp': return !held(player, BANDAGE);
      case 'QK5TP0': return held(player, BANDAGE);
      case '428YHT': return stage(player) >= S.SURVIVED;
      case '4c5cRY': return data.accused !== data.traitor;
      case 'LdzHnw': return data.accused === data.traitor;
      default: return null;
    }
  }

  function transition(player, value, next, variant, transform = null) {
    Scenes.fade(player, true);
    Scenes.hold(player);
    Scenes.controls(player, true);
    Scenes.later(active(player) ?? player, 2, () => {
      Scenes.end(player, false);
      advance(player, value);
      if (value === S.TRIAL_2) change(player, FIRST_TRIAL_DONE);
      const remove = value >= S.TRIAL_3 ? [BANDAGE] : value === S.TRIAL_2 ? [KEY, BOOK, POEM, NOTE, ...SCRAPS] : [];
      for (const id of remove) if (held(player, id)) player.getInventory().deleteNumber(id, player.getInventory().getAmount(id));
      const plane = value < S.TRIAL_2 ? 1 : 2;
      const scene = Scenes.open(player, 'tower', [[1632, 1649, 3214, 3229, plane]], {
        multi: true, npcAggression: () => false,
        canAttack: (attacker, target) => {
          // A brawler at his post, before his turn or beaten, is no target.
          if (target?.__hodPost && !Scenes.get(player)?.fighters?.has(target)) return false;
          return target?.__questSceneOwner === player || attacker?.__questSceneOwner === player ? null : false;
        },
      });
      player.moveTo(new Location(1637, 3221, plane));
      scene.janus = Scenes.actor(scene, JANUS, [1644, 3225, plane], [1642, 3223]);
      scene.itzla = value === S.TRIAL_2 ? Scenes.actor(scene, ITZLA_FIGHTER, [1640, 3221, plane], [1641, 3222]) : Scenes.actor(scene, ITZLA, [1638, 3220, plane], [1637, 3221]);
      scene.wave = -1;
      if (value < S.TRIAL_2) for (const [index, id] of ASCENDED.entries()) Scenes.actor(scene, id, [1637 + index * 3, 3225, plane]);
      if (value === S.TRIAL_3) scene.acolytes = ACOLYTES.map((id, i) => Scenes.actor(scene, id, [1637 + i * 2, 3223, plane], [1640, 3221]));
      if (value === S.TRIAL_2) {
        scene.itzla?.setNpcTransformationId(ITZLA_READY);
        scene.itzla?.setEnabledOps(TALK_ONLY);
        scene.brawlers = BRAWLERS.map(wave => wave.map(([id, x, y, facing]) => {
          const npc = Scenes.actor(scene, id, [x, y, plane], facing);
          if (!npc) return null;
          npc.__hodPost = { at: [x, y, plane], facing };
          return npc.setEnabledOps(0);
        }));
        scene.bandages = new Map();
        for (const tile of [[1645, 3218], [1645, 3219], [1645, 3224]]) Scenes.loc(scene, { id: MEDICAL_BOX, x: tile[0], y: tile[1], z: plane });
      }
      // Entering the fourth trial (RSProx 1140 ticks 6764-6767, 1695 tick 3848): the duel's speakers stand
      // where the capture puts them, and the camera holds on them for Janus's lines.
      if (duelStage(value)) {
        scene.fourthTrial = true;
        scene.fourthWaiting = true;
        player.moveTo(new Location(1639, 3222, plane));
        scene.janus?.moveTo(new Location(1640, 3225, plane));
        if (scene.janus) Scenes.face(scene.janus, [1640, 3224]);
        scene.itzla?.setNpcTransformationId(ITZLA_READY);
        scene.itzla?.moveTo(new Location(1642, 3222, plane));
        scene.itzla?.setEnabledOps(0);
        if (scene.itzla) Scenes.face(scene.itzla, [1640, 3222]);
      }
      if (duelStage(value)) {
        Scenes.controls(player, true, true);
        Scenes.camera(player, [1640, 3215, 500], [1640, 3224, 20]);
      } else Scenes.controls(player, false);
      Scenes.fade(player, false);
      Scenes.later(scene, 2, () => { Scenes.closeFade(player); if (variant) play(player, next, variant, transform); });
    });
  }

  function afterFirst(steps) {
    const correct = locate(variantSteps(V.PHRASE), 'QtU6YH').list.find(step => step.id === 'QtU6YH');
    return [steps[0], correct.steps.find(step => step.type === 'choice')];
  }

  function climb(player) {
    stopFollowing(player);
    const current = stage(player);
    if (current <= S.TRIAL_1) transition(player, S.TRIAL_1, JANUS, V.FIRST, steps => steps.slice(0, 1));
    else if (current <= S.TRIAL_2) transition(player, current, JANUS, current === S.PASSPHRASE ? V.AFTER_FIRST : V.SECOND, current === S.PASSPHRASE ? afterFirst : null);
    else if (current <= S.TRIAL_3) transition(player, current, JANUS, current === S.SURVIVED ? V.SECOND_DONE : V.THIRD);
    else transition(player, current, JANUS, V.FOURTH);
  }

  /** The transcript nests every later word under only the last option; build all 64 paths. */
  function phraseMenu(player, index = 0, chosen = []) {
    return { type: 'choice', options: WORDS[index].map(word => ({ text: word + '.', steps: index < 2 ? [phraseMenu(player, index + 1, [...chosen, word])] : [{ type: 'action', id: 'hod-phrase', words: [...chosen, word] }] })) };
  }

  /**
   * The prince's translations. The transcript puts his answers under each word, but what follows one only under the first
   * answer to "Silam."; so each word gets its own answer here and then the same menu. RSProx 1140 (tick 6314) and 1695
   * (tick 3371): the menu has the poem's words, each once, and the first one asked, whichever it is, makes him recognise
   * the language.
   */
  function translations(player, another = false) {
    return steps => {
      const data = state(player), menu = steps.find(step => step.type === 'choice');
      const option = start => menu.options.find(({ text }) => text.startsWith(start));
      const answers = word => option(word).steps.find(step => step.type === 'random').options.map(answer => answer.steps.filter(step => step.type === 'line'));
      const recognises = answer => answer[0].text.startsWith('Ah, I recognise this language.');
      const more = locate(menu.options.flatMap(({ steps: nested }) => nested), 'vIkUES').list.find(step => step.type === 'choice').options[0];
      const next = { type: 'choice', options: [{ ...more, steps: [...more.steps, { type: 'action', id: 'hod-translate' }] }, option("Thanks! I'm done")] };
      const answer = direction => data.translated
        ? pick(answers(DIRECTIONS[direction]).filter(lines => !recognises(lines)))
        : answers('Silam').find(recognises).map(line => ({ ...line, text: line.text.replace("'West'", `'${COMPASS[direction]}'`) }));
      const words = { type: 'choice', options: [...new Set(data.directions)].map(direction => {
        const text = DIRECTIONS[direction] + '.';
        return { text, steps: [{ player: text }, ...answer(direction), next] };
      }) };
      if (another) return [words];
      return [steps[0], data.translated ? { ...steps[1], text: "I'll give it a go." } : steps[1], words];
    };
  }

  function talk({ player, npcId, npc }) {
    if (!active(player)) return false;
    const variant = selectVariant({ player, npcId });
    if (!variant) return false;
    if (npcId === JANUS && stage(player) === S.TRIAL_1) {
      play(player, JANUS, V.PHRASE, steps => {
        const menu = steps.find(step => step.type === 'choice');
        return [steps[0], { ...menu, options: menu.options.map(option => option.text !== 'About that passphrase...' ? option : {
          ...option, steps: [{ player: 'About that passphrase...' }, { type: 'line', speaker: 'Forebearer Janus', text: 'Do you have it yet?' },
            ...(held(player, NOTE) || SCRAPS.some(id => held(player, id)) ? [{ player: 'I think so!' }, phraseMenu(player)] : [{ player: "Not quite yet, but I'll have it in no time." }, { type: 'line', speaker: 'Forebearer Janus', text: 'We shall see.' }])],
        }) }];
      }, npc);
    } else play(player, npcId, variant, variant === V.TRANSLATE ? translations(player) : npcId === JANUS && stage(player) === S.PASSPHRASE ? afterFirst : null, npc);
    return true;
  }

  function pickpocket({ player, npcId }) {
    if (!active(player) || stage(player) !== S.TRIAL_1 || !ASCENDED.includes(npcId)) return false;
    if (held(player, KEY) || state(player).gate) box(player, "There doesn't seem to be anything of value in their pocket.");
    else if (player.getInventory().getFreeSlots() > 0) {
      player.performAnimation(new Animation(881));
      Scenes.later(active(player), 1, () => { give(player, [KEY], "You pull a key out of the cultist's pocket."); player.getSkillManager().addExperiences(Skill.THIEVING, 10); });
    } else player.sendMessage('You need some free inventory space.');
    return true;
  }

  function unlockGate(event) {
    const { player } = event;
    if (!active(player) || event.itemId !== KEY || (event.objectId ?? event.object?.getId?.()) !== GATE || stage(player) !== S.TRIAL_1) return false;
    event.handled = true;
    if (!held(player, KEY)) return true;
    player.getInventory().deleteNumber(KEY, 1);
    change(player, { gate: 1 });
    box(player, 'You use the key to unlock the gate.', [KEY]);
    return true;
  }

  function gate(event) {
    const { player, object } = event;
    if (!active(player) || (event.objectId ?? object?.getId?.()) !== GATE) return false;
    event.handled = true;
    if (!state(player).gate) { player.sendMessage('The gate is locked.'); return true; }
    const crossing = crossingFor(object, player.getLocation());
    ObstacleRunner.run({ player, object }, [{ run: () => player.getPacketSender().sendObject(new api.core.GameObject(38848, object.getLocation(), object.getType(), object.getFace(), active(player).area)) },
      { walk: [crossing.approach, crossing.destination].map(({ x, y }) => [x, y]) }, { run: () => player.getPacketSender().sendObject(object) }]);
    return true;
  }

  /** Ours: the failure is only told to a player still on the tile they tried from, in the same trial. */
  function pickLock(event) {
    const { player } = event, scene = active(player);
    if (!scene || (event.objectId ?? event.object?.getId?.()) !== GATE || stage(player) !== S.TRIAL_1 || state(player).gate) return false;
    const attempt = {}, from = player.getLocation().clone();
    picking.set(player, attempt);
    player.performAnimation(new Animation(PICK_ANIMATION));
    player.sendMessage('The lock looks too challenging to pick, but you attempt to do so all the same...');
    player.getPacketSender().sendSound(PICK_SOUND, 255, 5);
    Scenes.later(scene, 3, () => {
      if (picking.get(player) !== attempt) return;
      picking.delete(player);
      if (active(player) !== scene || !player.getLocation().equals(from) || state(player).gate) return;
      player.sendMessage('Unsurprisingly, you fail to pick the lock on the gate.');
      player.getPacketSender().sendSound(PICK_FAIL_SOUND, 255, 0);
    });
    return true;
  }

  function chest(event) {
    const { player } = event, id = event.objectId ?? event.definition?.id;
    if (!active(player) || stage(player) !== S.TRIAL_1 || ![BOOK_CHEST, LETTER_CHEST, DIRECTION_CHEST].includes(id)) return false;
    if (id === BOOK_CHEST) {
      if (!state(player).gate) return true;
      give(player, [BOOK, SCRAPS[0]], 'You open the chest and find a book and a scrap of paper inside.');
    } else {
      const letters = id === LETTER_CHEST, data = state(player);
      if (data[letters ? 'lettersOpen' : 'directionsOpen']) {
        give(player, letters ? [POEM, SCRAPS[1]] : [SCRAPS[2]], letters ? 'You open the chest and find a poem and a scrap of paper inside.' : 'You open the chest and find a scrap of paper inside.');
        return true;
      }
      const group = letters ? LETTER_INTERFACE : DIRECTION_INTERFACE;
      locks.set(player, group);
      player.setInterfaceId(group);
      const sender = player.getPacketSender();
      sender.sendSubInterface(MAIN_MODAL, group, 0);
      if (letters) sender.sendInterfaceScript(6963, [(group << 16) | 1, (group << 16) | 4, 4, 3783, 1]);
      else sender.sendInterfaceScript(1799, [4949]);
      player.setEnteredAmountAction({ execute: value => {
        if (locks.get(player) !== group || !active(player) || stage(player) !== S.TRIAL_1 || player.getInterfaceId() !== group) return;
        locks.delete(player);
        sender.sendInterfaceRemoval();
        let correct;
        if (letters) {
          const wheels = [3698, 3699, 3700, 3701].map(row => api.core.CacheDefinitions.getDbRow(row)?.columns.get(0) ?? []);
          const code = data.letters.split('').map((letter, index) => wheels[index].indexOf(letter)).join('') + '00';
          correct = Number.isInteger(value) && value === Number(code);
        } else {
          const code = data.directions.reduce((sum, direction, i) => sum + direction * 4 ** i, 0) * 10 + 4;
          correct = Number.isInteger(value) && value === code;
        }
        if (!correct) { box(player, "That didn't seem to work."); return; }
        change(player, { [letters ? 'lettersOpen' : 'directionsOpen']: 1 });
        give(player, letters ? [POEM, SCRAPS[1]] : [SCRAPS[2]], letters ? 'You unlock the chest and find a poem and a scrap of paper inside.' : 'You unlock the chest and find a scrap of paper inside.');
      } });
    }
    return true;
  }

  function read({ player, itemId }) {
    if (![BOOK, POEM, NOTE, ...SCRAPS].includes(itemId) || !held(player, itemId)) return false;
    const data = state(player), sender = player.getPacketSender();
    if (SCRAPS.includes(itemId)) {
      if (SCRAPS.every(id => held(player, id))) { for (const id of SCRAPS) player.getInventory().deleteNumber(id, 1); player.getInventory().adds(NOTE, 1); box(player, 'You combine the scraps of paper together.', [NOTE]); }
      else box(player, "The paper seems to be part of a larger note that has been ripped up. There are some letters on the paper, but without the other pieces, you can't work out what it's meant to say.", [itemId]);
    } else if (itemId === NOTE) paper(player, '', [data.phrase.join(' - ')], 11);
    else if (itemId === POEM) {
      change(player, { readPoem: 1 });
      paper(player, '<col=faf9f6>Twilight</col>', data.directions.map((dir, i) => `<col=faf9f6>${DIRECTIONS[dir]}</col>, ${["the dawn whispers light's embrace.", "twilight's hues paint the sky's face.", 'echoes tales of ancient lore.', 'where dreams soar evermore.'][i]}`));
    } else {
      const word = data.letters;
      require('../QuestRuntime').openBook(player, 'The Recruit', [{
        44: 'I arrived at the tower,',
        45: `<col=FAF9F6>${word[0] === 'D' ? 'Disconcerted' : 'Restless'}</col> and full of nerves.`,
        46: 'As I prepared for the trials', 47: 'that <col=FAF9F6>Awaited</col>, I asked myself',
        48: 'if I had what it took to join', 49: 'the Emissaries?',
        51: 'The tower was cold and',
        52: word[2] === 'W' ? 'dark, isolated from the rest' : 'dark, with no sign of natural',
        53: word[2] === 'W' ? 'of the <col=FAF9F6>World</col>. Entering' : `<col=FAF9F6>${word[2] === 'L' ? 'Light' : 'Nature'}</col> anywhere. Entering`,
        54: 'through the shadow-filled', 55: 'gates, I hoped that all my',
        56: `${word[3] === 'N' ? '<col=FAF9F6>New</col>' : 'new'} research would be`, 57: 'enough.',
        60: 'I prayed that I would be able',
        61: `to ${word[3] === 'O' ? '<col=FAF9F6>Obey</col>' : 'obey'} their beliefs and`,
        62: `${word[3] === 'I' ? '<col=FAF9F6>Invoke</col>' : 'deliver'} the Final Dawn.`,
      }]);
    }
    return true;
  }

  /** The scroll, its lines two apart from `from` (RSProx 1140: a poem's from line 6, the completed note on line 7). */
  function paper(player, title, lines, from = 10) {
    const sender = player.getPacketSender();
    for (let i = 5; i <= 18; i++) sender.sendString('', (PAPER_INTERFACE << 16) | i);
    sender.sendString(title, (PAPER_INTERFACE << 16) | 7);
    lines.forEach((line, i) => sender.sendString(line, (PAPER_INTERFACE << 16) | (from + i * 2)));
    player.setInterfaceId(PAPER_INTERFACE); sender.sendSubInterface(MAIN_MODAL, PAPER_INTERFACE, 0);
  }

  function handleLine(event) {
    const { player, text } = event;
    if (!active(player)) return;
    const trigger = (line, value, run, when = 'after') => {
      if (text !== line) return;
      const previous = event[when];
      event[when] = () => { previous?.(); if (stage(player) === value) run(); };
    };
    if (text === 'Welcome to your next trial. Here, there is one simple goal...') trigger(text, S.PASSPHRASE, () => transition(player, S.TRIAL_2, JANUS, V.PHRASE, () => [
      { type: 'line', speaker: 'Forebearer Janus', text: 'Survive.' },
      { type: 'line', speaker: 'Forebearer Janus', text: 'Speak to me when you are ready to start.' },
    ]));
    // RSProx 1140: varbit 11171 is set as the first word put to the prince is continued.
    if (DIRECTIONS.includes(text.replace(/\.$/, ''))) trigger(text, S.TRIAL_1, () => change(player, { translated: 1 }));
    trigger('Then let the trial commence.', S.TRIAL_2, () => startWaves(player));
    if (text.startsWith('Welcome to your third trial.')) {
      trigger(text, S.SURVIVED, () => transition(player, S.TRIAL_3, JANUS, V.THIRD, steps => steps.find(step => step.type === 'choice').options.find(option => option.text === 'Yes.').steps.slice(2)));
    }
    // Varbit 11134 stays at 1 from this talk on (RSProx 1053 and 1161, at login); that its last line sets it is inferred.
    trigger("Fair enough. I guess I'd better get questioning.", S.TRIAL_3, () => change(player, { consulted: 1 }));
    if (text === 'Ready yourselves! May the best warrior win!') {
      const current = stage(player);
      if (duelStage(current)) trigger(text, current, () => startDuel(player));
    }
    if (text.startsWith('You and your companion will fit in nicely here.')) trigger(text, S.YIELDED, () => leave(player));
  }

  function handleAction(event) {
    const { player, stepId, step } = event;
    if (stepId === 'hod-tower-box') { event.handled = true; event.box = step?.items?.length ? { items: step.items } : { statement: true }; return; }
    if (!active(player)) return;
    if (stepId === 'hod-translate') {
      event.handled = true; event.end = true;
      play(player, ITZLA, V.TRANSLATE, translations(player, true), active(player).itzla);
      return;
    }
    if (stepId === 'hod-phrase') {
      event.handled = true; event.end = true;
      if (!step?.words?.every((word, i) => word === state(player).phrase[i])) {
        change(player, { attempts: Math.min(7, (state(player).attempts || 0) + 1) });
        play(player, JANUS, V.PHRASE, () => [{ player: (step?.words ?? []).join(' ') + '.' }, { type: 'line', speaker: 'Forebearer Janus', text: "No, that's not quite right." }]);
      } else {
        advance(player, S.PASSPHRASE);
        play(player, JANUS, V.PHRASE, steps => locate(steps, 'QtU6YH')?.list.find(value => value.id === 'QtU6YH')?.steps ?? []);
      }
    }
    if (stepId === '7ZcbBM' || stepId === '38TuFO') {
      event.handled = true;
      const scene = active(player), data = state(player), npc = scene.acolytes?.[data.accused];
      scene.janus?.performAnimation(new Animation(9144)); npc?.performGraphic(new Graphic(131));
      if (data.accused === data.traitor) {
        advance(player, S.TRAITOR);
        Scenes.later(scene, 2, () => Scenes.removeActor(scene, npc));
      } else {
        change(player, { failed3: 1, failures: Math.min(3, (data.failures || 0) + 1), traitor: Math.floor(Math.random() * 4) });
      }
    }
  }

  function choose({ player, npcId }) {
    const scene = active(player), index = ACOLYTES.indexOf(npcId);
    if (!scene || index < 0 || stage(player) !== S.TRIAL_3) return false;
    change(player, { accused: index });
    play(player, JANUS, V.CHOOSE, steps => JSON.parse(JSON.stringify(steps).replaceAll("[member's name]", NAMES[index])));
    return true;
  }

  function wave(player, index) {
    const scene = active(player);
    if (!scene || stage(player) !== S.TRIAL_2) return;
    scene.wave = index;
    scene.pending = [];
    scene.fighters = new Set();
    if (index === 4) {
      advance(player, S.SURVIVED);
      scene.itzla?.getCombat().reset();
      scene.itzla?.setNpcTransformationId(ITZLA_READY);
      scene.itzla?.setEnabledOps(TALK_ONLY);
      // Those on their knees stand up; whoever is still on his way back only walks there (RSProx 1695 ticks 3708 to 3713).
      Scenes.later(scene, 3, () => { for (const npc of scene.brawlers?.flat() ?? []) if (npc?.__hodKneels) npc.performAnimation(new Animation(STAND)); });
      play(player, JANUS, V.SECOND_DONE);
      return;
    }
    scene.janus.forceChat(SHOUTS[index]);
    scene.pending = (scene.brawlers?.[index] ?? []).filter(Boolean).map((npc, i) => ({ npc, target: i % 2 === 0 ? player : scene.itzla }));
    Scenes.later(scene, index === 0 ? 5 : 8, () => {
      if (active(player) !== scene) return;
      if (index === 0) {
        scene.itzla.setNpcTransformationId(ITZLA_FIGHTER);
        scene.itzla.setEnabledOps(HEAL_ONLY);
      }
      const count = index === 3 ? 4 : 2;
      for (let i = 0; i < count; i++) reinforce(scene);
    });
  }

  /**
   * A beaten brawler walks back to his post, and takes a knee there unless the trial is already won. It is a routed walk,
   * round the arena's walls, with the straight steps mostly before the diagonal ones as recorded (RSProx 1695 ticks 3510 and
   * 3612). The longest way back is 11 steps; whoever isn't there after 12 ticks kneels where he is, so the trial never hangs.
   */
  function toPost(scene, npc, ticks = 12) {
    const { at: [x, y], facing } = npc.__hodPost, { __hodTrial } = npc;
    if (__hodTrial !== scene) return;
    const tile = npc.getLocation();
    if (ticks > 0 && (tile.getX() !== x || tile.getY() !== y)) {
      if (!npc.getMovementQueue().isMovings()) {
        const post = Scenes.tileFor(npc, npc.__hodPost.at);
        PathFinder.calculateWalkRoute(npc, post.getX(), post.getY());
      }
      Scenes.later(scene, 1, () => toPost(scene, npc, ticks - 1));
      return;
    }
    Scenes.face(npc, facing);
    if (stage(scene.owner) !== S.TRIAL_2) return;
    npc.__hodKneels = true;
    npc.performAnimation(new Animation(TAKE_KNEE));
  }

  function reinforce(scene) {
    const next = scene.pending.shift();
    if (!next) return;
    const { npc } = next;
    npc.__hodTrial = scene;
    npc.setEnabledOps(ATTACK_ONLY);
    scene.fighters.add(npc);
    npc.getCombat().attack(next.target);
    if (next.target === scene.itzla) scene.itzla.getCombat().attack(npc);
  }

  function startWaves(player) {
    const scene = active(player);
    if (!scene || scene.wave >= 0) return;
    scene.itzla.__hodCompanion = scene;
    change(player, { failed2: 0 });
    wave(player, 0);
  }

  /** After the second trial both options refuse with live's box (RSProx 1695 ticks 3728-3729, stage 38). */
  const NO_NEED = 'You no longer have any need for these bandages.';

  function medical({ player, object }, amount = 1) {
    const scene = active(player);
    if (!scene || object?.getId() !== MEDICAL_BOX) return false;
    if (stage(player) === S.SURVIVED) { box(player, NO_NEED); return true; }
    if (stage(player) !== S.TRIAL_2) return false;
    const location = object.getLocation(), key = `${location.getX()},${location.getY()}`, remaining = scene.bandages.get(key) ?? 5;
    if (remaining === 0) { box(player, 'The box is empty.'); return true; }
    if (player.getInventory().getFreeSlots() < 1) { player.sendMessage('You need some free inventory space.'); return true; }
    const take = Math.min(remaining, player.getInventory().getFreeSlots(), amount);
    if (!Number.isInteger(take) || take <= 0) return true;
    player.getInventory().adds(BANDAGE, take); scene.bandages.set(key, remaining - take);
    box(player, 'You take some bandages from the box.', [BANDAGE]); return true;
  }

  function medicalMany(event) {
    if (!active(event.player) || event.objectId !== MEDICAL_BOX) return false;
    if (stage(event.player) === S.SURVIVED) { box(event.player, NO_NEED); return true; }
    if (stage(event.player) !== S.TRIAL_2) return false;
    event.player.setEnteredAmountAction({ execute: amount => medical(event, amount) });
    event.player.getPacketSender().sendEnterAmountPrompt('How many bandages would you like?');
    return true;
  }

  function healPlayer({ player, itemId }) {
    if (itemId !== BANDAGE || !active(player) || ![S.TRIAL_2, S.SURVIVED].includes(stage(player)) || !held(player, BANDAGE)) return false;
    player.getInventory().deleteNumber(BANDAGE, 1); player.heal(12); return true;
  }

  function bandage(event) {
    const { player, itemId = BANDAGE } = event;
    const npc = event.target ?? event.npc;
    const scene = active(player);
    if (!scene || scene.itzla !== npc || itemId !== BANDAGE) return false;
    event.handled = true;
    // RSProx 1695 tick 3523: Heal with none to hand.
    if (!held(player, BANDAGE)) { player.sendMessage('You need some bandages in order to heal Itzla.'); return true; }
    player.getInventory().deleteNumber(BANDAGE, 1); npc.heal(18); return true;
  }

  function beforeDeath(event) {
    const npc = event.npc, scene = npc?.__hodTrial ?? npc?.__hodCompanion ?? npc?.__hodDuel;
    if (!scene || active(scene.owner) !== scene) return;
    event.preventDeath = true;
    if (npc.__hodDefeated) return;
    npc.__hodDefeated = true;
    npc.getCombat().reset();
    if (npc.__hodTrial) {
      // Beaten, he passes the prince and the other brawlers on his way back (RSProx 1695 tick 3633, 1140 tick 6465).
      npc.setFlag(NPC.WALK_THROUGH_ENTITIES_FLAG, true);
      scene.fighters.delete(npc);
      npc.setEnabledOps(0);
      npc.performAnimation(new Animation(HIT));
      for (const fighter of [scene.owner, scene.itzla]) if (fighter?.getCombat().getTarget() === npc) fighter.getCombat().reset();
      Scenes.later(scene, 2, () => toPost(scene, npc));
      if (scene.pending.length) reinforce(scene);
      else if (!scene.fighters.size) wave(scene.owner, scene.wave + 1);
    } else if (npc.__hodCompanion) {
      change(scene.owner, { failed2: 1 });
      scene.owner.sendMessage('Itzla is knocked out, causing you to fail the trial.');
      leave(scene.owner);
    } else {
      scene.owner.getCombat().reset();
      npc.forceChat('I yield!'); npc.performAnimation(new Animation(11558)); npc.setNpcTransformationId(ITZLA_DOWN);
      advance(scene.owner, S.YIELDED);
      Scenes.later(scene, 2, () => play(scene.owner, JANUS, V.YIELDED));
    }
  }

  class BrawlerCombat extends CombatMethod {
    type() { return CombatType.MELEE; }
    attackSpeed() { return 5; }
    attackDistance() { return 1; }
    start(npc) { if (!npc.__hodDefeated) npc.performAnimation(new Animation(388)); }
    hits(npc, target) {
      const scene = npc.__hodTrial;
      if (!scene || npc.__hodDefeated) return [];
      npc.__hodSwings = (npc.__hodSwings || 0) + 1;
      if (npc.__hodSwings % 3) return [new PendingHit(npc, target, this, 0)];
      const at = npc.getLocation();
      npc.performAnimation(new Animation(11556));
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        if (!dx && !dy) continue;
        const tile = new Location(at.getX() + dx, at.getY() + dy, at.getZ());
        scene.owner.getPacketSender().sendGraphic(new Graphic(1446), tile).sendGraphic(new Graphic(92, 0, 88), tile);
      }
      if (target === scene.itzla) scene.itzla.getMovementQueue().addSteps(new Location(at.getX() + 2, at.getY(), at.getZ()));
      Scenes.later(scene, 3, () => {
        if (npc.__hodDefeated) return;
        for (const victim of [scene.owner, scene.itzla]) {
          if (!victim?.isRegistered() || victim.getLocation().getDistance(at) > 1) continue;
          // shortcut: the Wiki does not give the slam's max hit; use the normal max until captured.
          victim.getCombat().getHitQueue().addPendingDamage([new HitDamage(8, HitMask.RED).markAttack()]);
        }
      });
      return [];
    }
  }

  class ItzlaCombat extends CombatMethod {
    type() { return CombatType.MELEE; }
    attackSpeed() { return 4; }
    attackDistance() { return 1; }
    start(npc, target) { npc.performAnimation(new Animation(390)); }
    hits(npc, target) {
      const scene = npc.__hodDuel;
      if (!scene || npc.__hodDefeated) return [];
      npc.__hodAttacks = (npc.__hodAttacks || 0) + 1;
      if (npc.__hodAttacks % 4 !== 0) return [new PendingHit(npc, target, this, 1, 0)];
      if (npc.__hodAttacks % 8 === 0) {
        npc.forceChat('Prayers? What prayers?'); PrayerHandler.deactivatePrayers(target);
      } else {
        npc.forceChat('You might want to dodge this!');
        const from = npc.getLocation(), to = target.getLocation(), dx = Math.sign(to.getX() - from.getX()), dy = Math.sign(to.getY() - from.getY());
        Scenes.later(scene, 2, () => {
          if (npc.__hodDefeated) return;
          npc.performAnimation(new Animation(1872)); npc.performGraphic(new Graphic(347));
          const at = target.getLocation();
          if ((at.getX() - from.getX()) * dx + (at.getY() - from.getY()) * dy > 0 && at.getDistance(from) <= 3) target.getCombat().getHitQueue().addPendingDamage([new HitDamage(20, HitMask.RED).markAttack()]);
        });
      }
      return [];
    }
  }

  /**
   * "Goodbye." at the fourth trial's opening talk ends it without the duel: give the player their
   * controls, camera and tabs back, as the duel's fade does, or they stand held facing Janus.
   */
  function releaseFourthTrial(player) {
    const scene = active(player);
    if (!scene?.fourthWaiting || scene.duel) return;
    scene.fourthWaiting = false;
    Scenes.controls(player, false);
    player.getPacketSender().sendCameraReset();
  }

  function handleMenu(notice) {
    if (active(notice.player)?.fourthWaiting) notice.onGoodbye = () => releaseFourthTrial(notice.player);
  }

  // Escape at the opening menu closes it without picking "Goodbye.", so the release above never
  // runs there; without it the player stays held under the scene camera and a later Talk-to can
  // never walk to Janus to start the duel. Closing the menu ends the opening talk the same way.
  function releaseOnMenuClose({ player }) {
    const scene = active(player);
    if (scene?.fourthWaiting && !scene.duel && api.core.MultiChatboxPrompt?.getPending?.(player)) releaseFourthTrial(player);
  }

  function startDuel(player) {
    const scene = active(player);
    if (!scene || scene.duel) return;
    scene.fourthWaiting = false;
    advance(player, S.TRIAL_4);
    const begin = () => {
      Scenes.removeActor(scene, scene.itzla);
      scene.duel = Scenes.actor(scene, ITZLA_OPPONENT, [1642, 3222, 2], [1640, 3222]);
      scene.duel.__hodDuel = scene;
      scene.duel.getCombat().attack(player);
    };
    // After the captured lines the screen fades, the camera and cutscene state come back, and Itzla is
    // replaced by his fighting form behind the fade (RSProx 1140 ticks 6779-6781).
    if (scene.fourthTrial) {
      Scenes.fade(player, true);
      Scenes.later(scene, 2, () => {
        if (active(player) !== scene) return;
        scene.janus?.moveTo(new Location(1640, 3227, 2));
        begin();
        Scenes.controls(player, false);
        player.getPacketSender().sendCameraReset();
        Scenes.fade(player, false);
      });
      return;
    }
    begin();
  }

  function protectSpecial({ target, attacker, combatType, damage }) {
    if (!target?.__hodDuel || !attacker?.isSpecialActivated?.()) return;
    const prayer = combatType === CombatType.MAGIC ? PrayerHandler.PROTECT_FROM_MAGIC : combatType === CombatType.RANGED ? PrayerHandler.PROTECT_FROM_MISSILES : PrayerHandler.PROTECT_FROM_MELEE;
    PrayerHandler.activatePrayerPrayerId(target, prayer);
    damage.setDamage(0);
    Scenes.later(target.__hodDuel, 1, () => PrayerHandler.deactivatePrayers(target));
  }

  function leave(player) {
    locks.delete(player); picking.delete(player);
    Scenes.end(player, false);
    player.moveTo(LOBBY.clone());
    player.getPacketSender().sendInterfaceRemoval();
  }

  function stairs(event) {
    const { player, objectId } = event;
    if (!STAIRS.includes(objectId)) return false;
    event.handled = true;
    // Outside a trial (a player already left on the static upper floors, issue 6267) the
    // stairs still lead out to the lobby tile the trial exit uses.
    if (!active(player)) { stopFollowing(player); player.moveTo(LOBBY.clone()); return true; }
    leave(player); return true;
  }

  function logout(player) {
    locks.delete(player); picking.delete(player);
    if (player.getLocation().getX() >= 1632 && player.getLocation().getX() <= 1649 && player.getLocation().getY() >= 3214 && player.getLocation().getY() <= 3229 && player.getLocation().getZ() > 0) player.moveTo(LOBBY.clone());
  }

  function register() {
    api.persistAttribute(STATE_ATTRIBUTE);
    api.onNpcsInteraction(['Forebearer Janus', 'Prince Itzla Arkan', 'Emissary Ascended', ...NAMES], { 'Talk-to': talk, Pickpocket: pickpocket, Choose: choose, Heal: bandage });
    api.onCustomEvent('npc-dialogue:menu', handleMenu);
    // The fourth trial's opening talk goes on only from its lines until the duel, so no click
    // may close one and leave the player held under the scene camera.
    holdSceneClicks(api, (player) => { const scene = active(player); return !!scene?.fourthWaiting && !scene.duel && !api.core.MultiChatboxPrompt?.getPending?.(player); });
    api.onCustomEvent('interface:close', releaseOnMenuClose);
    api.onObjectInteraction('Chest', { Open: chest });
    api.onObjectInteraction('Gate', { 'Pick-lock': pickLock });
    api.onObjectInteraction('Medical box', { 'Take-from': medical, 'Take-many': medicalMany });
    api.onCustomEvent('ladders:climb', stairs);
    api.onObjectInteraction('Staircase', { Exit: stairs, 'Quick-exit': stairs });
    api.onCustomEvent('door:toggle', gate);
    api.onItemOnObject(unlockGate);
    api.onItemOnNpc(bandage);
    api.onItemAction('Book', { Read: read });
    api.onItemAction('Poem', { Read: read });
    api.onItemAction('Scrap of paper', { Inspect: read });
    api.onItemAction('Completed note', { Read: read });
    api.onItemAction('Bandages', { Heal: healPlayer });
    api.onNpcBeforeDeath(beforeDeath);
    api.onCombatHitDamage(protectSpecial);
    api.registerNpcCombatMethodProvider(ITZLA_OPPONENT, ItzlaCombat);
    api.registerNpcCombatMethodProvider(STRONG_BRAWLERS, BrawlerCombat);
  }
  return { register, syncVarbits, selectVariant, answerCondition, handleLine, handleAction, climb, logout, reset: player => player.setAttribute(STATE_ATTRIBUTE, null), inTrial: player => !!active(player) };
};
