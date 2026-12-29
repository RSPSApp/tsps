/** Tapoyauik's route, icon puzzle and quest Amoxliatl; RSProx 1695 / OSRS Wiki. */
const CameraShake = require("../../interface/CameraShake.plugin");
const { died, staying } = require("../../world/Landing");

module.exports = function ruins(shared) {
  const { api, S, NPC, Scenes, play, after, advance, held, stage, stopFollowing, heldStatement } = shared;
  const { Animation, Graphic, HitDamage, HitMask, Location, Skill, TimerKey } = api.core;
  const ObstacleRunner = require('../../skills/agility/ObstacleRunner.Agility');
  const STATE_ATTRIBUTE = 'the-heart-of-darkness:ruins';
  const PICKAXE = 1265, BARREL = 54517, ROCKS = 54501, DOOR = 55355, CHAIN = 55375, CHAIN_TOP = 54527;
  // Mining the blockage (RSProx 1695 ticks 4228-4236, main game; RSProx 1140 ticks 7106-7114 agrees): the swing with its
  // line as the player gets there; eight ticks on the second line, the swing stopped, the rocks' tile turned to the empty
  // MINED_LOC and sound 3600 (1695 t4236, 1140 t7114). The wait ends for a player who has left the tile, teleported, died
  // or lost the pickaxe by then.
  const MINE_ANIMATION = 625, MINE_TICKS = 8, MINED_SOUND = 3600, MINED_LOC = 29733, ROCKS_TILE = [1689, 9633, 2];
  const MINE_START = 'You swing your pickaxe at the rocks...', MINE_DONE = '...and successfully mine them away.';
  const LEVERS = [55365, 55366, 55367, 55368], MURALS = [55361, 55362, 55363, 55364];
  const URNS = [55356, 55357, 55358, 55359], ICONS = [29885, 29888, 29887, 29886];
  /** vmq3_ruins_<element>_urn_empty, in URNS order; shown for EMPTY_URN_TICKS after the icon is taken (RSProx 1140 ticks 7410-7507). */
  const EMPTY_URNS = [54480, 54483, 54486, 54489], EMPTY_URN_TICKS = 49;
  const URN_SOUND = 5581, URN_XP = 5; // RSProx 1695 ticks 4616, 4676, 4683 (Thieving XP and sound with the box)
  const STATUES = [54459, 54465, 54471, 54477], ELEMENTS = ['fire', 'water', 'air', 'earth'];
  const STATUE_VARBITS = [11124, 11127, 11125, 11126];
  // vmq3_ruin_statue_1_check to _4_check: which statue was touched first to fourth, in STATUES order below (1695 ticks 4720-4737).
  const TOUCHED_VARBITS = [11161, 11162, 11163, 11164], TOUCHED_VALUES = [2, 3, 4, 1];
  const STATUE_TILES = [[1605,9627,2],[1608,9624,3],[1608,9638,2],[1605,9635,3]];
  const PLATFORM = 54539, PLATFORM_LEDGE = 54538, HIGH_LEDGE = 54531, LOW_LEDGE = 54541, ICY_LEDGES = [54533,54534];
  const PLATFORM_TILES = [[1698,9655],[1696,9655],[1694,9655],[1694,9657],[1694,9659],[1692,9659]];
  const CHAT_SHOCK = 572;
  const NUMBER_WORDS = ['Zema', 'Oma', 'Yeya', 'Naui'];
  /**
   * Each mural's riddle names its own element: the same words sit on the same mural in RSProx 1695 (ticks 4589-4663)
   * and 1140 (ticks 7392-7441); only the number word before them differs. That word is the element's place in the
   * player's random touch order (Zema 1 ... Naui 4, Wiki walkthrough), so every order reads out from the four murals.
   */
  const RIDDLES = [
    'You may well perish from the warmth you so desire.', 'Your hands must be cleansed or they will freeze in the darkness.',
    'You dare to catch a chill from the song without words.', 'You face a future of sorrow in the deep underground.',
  ];
  // The touches, as RSProx 1695 ticks 4719-4746 and 1140 ticks 7492-7523 record them.
  const TOUCH_ANIMATION = 543, GLOW_SOUND = 9740, SHAKE_SOUND = 9739, WAVE_SOUND = 9708, DOOR_UNLOCK = 11560, GLOWING = 3, SPENT = 1;
  const GLOW_MESSAGE = 'You touch the statue and it begins to glow with power.';
  const SHAKE_MESSAGE = 'The room shakes as the statues unleash their power on the locked door.';
  const OPENED_STEP = '1Ycq9h'; // the transcript's "The room shakes ..." that opens V.OPEN, a box with its continue
  /** Each statue's surge at the frozen door, in STATUES order: [projectile, from, to] (1695 tick 4740, 1140 tick 7517). */
  const SURGES = [[1465, [1605, 9628], [1601, 9631]], [1459, [1608, 9625], [1601, 9631]], [1456, [1608, 9638], [1601, 9632]], [1462, [1605, 9635], [1601, 9632]]];
  const DOOR_TILE = [1601, 9630, 0], DOOR_FACE = 3;
  const CHAIN_ANIMATION = 832, CHAIN_SOUND = 9763;
  const FROST_NAGUA_ACTOR = api.core.NpcIdentifiers.FROST_NAGUA;
  const FROST_NAGUA = api.core.NpcIdentifiers.FROST_NAGUA_3;
  const FROST_CRAB = api.core.NpcIdentifiers.FROST_CRAB_2;
  const NAGUAS = [api.core.NpcIdentifiers.FROST_NAGUA_2, FROST_NAGUA];
  const CRAB_TILES = [[1718,9607],[1708,9610],[1709,9604],[1722,9611],[1707,9604],[1716,9616]];
  const V = {
    ENTER: 'initiation-entering-tapoyauik', VULCAN: 'initiation-talking-to-forebearer-vulcan',
    ROCKS: 'initiation-after-clearing-the-rocks', ITZLA: 'initiation-talking-to-prince-itzla-by-the-frozen-door',
    AGAIN: 'initiation-talking-to-prince-itzla-again', OPEN: 'initiation-after-opening-the-door',
    BOSS: 'heart-of-the-ruins', BANISH: 'heart-of-the-ruins-after-defeating-amoxliatl',
  };
  const hostiles = new Map(), mining = new WeakSet(), touching = new WeakMap();
  const SPEARS = [1682, 1684, 1686, 1688, 1690].flatMap(x => [9602, 9604].map(y => [54503, x, y, 2, 1]));
  const TRAPS = [
    ...SPEARS,
    ...[[1714, 9615, 1, 0], [1712, 9615, 1, 1], [1713, 9615, 1, 0], [1714, 9614, 1, 2], [1712, 9614, 1, 1], [1713, 9614, 1, 0], [1714, 9616, 1, 3], [1712, 9616, 1, 3], [1713, 9616, 1, 0], [1720, 9615, 1, 0], [1721, 9615, 1, 1], [1720, 9616, 1, 0], [1721, 9616, 1, 1], [1711, 9656, 1, 1], [1711, 9657, 1, 3], [1712, 9656, 1, 3], [1712, 9657, 1, 0], [1669, 9654, 0, 0], [1670, 9654, 0, 0], [1669, 9655, 0, 3], [1670, 9655, 0, 1]].map(([x, y, z, face]) => [54504, x, y, z, face]),
  ];
  function state(player) {
    let value = player.getAttribute(STATE_ATTRIBUTE);
    if (!value || typeof value !== 'object') {
      const order = [0, 1, 2, 3];
      for (let i = 3; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      value = { order, intact: Math.floor(Math.random() * 4), repaired: 0, levers: 0, touches: [] };
      player.setAttribute(STATE_ATTRIBUTE, value);
    }
    return value;
  }
  function change(player, values) {
    player.setAttribute(STATE_ATTRIBUTE, { ...state(player), ...values });
    syncVarbits(player);
  }
  function syncVarbits(player) {
    if (stage(player) < S.RUINS) return;
    const data = state(player), sender = player.getPacketSender();
    LEVERS.forEach((_, i) => sender.sendVarbit(11136 + i, (data.levers >> i) & 1));
    // A touched statue glows until the fourth touch; once their power has gone into the door they hold their icons again.
    STATUES.forEach((_, i) => sender.sendVarbit(STATUE_VARBITS[i], stage(player) >= S.DOOR_OPEN ? SPENT : allRepaired(player) ? (data.touches.includes(i) ? GLOWING : 2) : (data.repaired & (1 << i)) || data.intact === i ? 1 : 0));
    TOUCHED_VARBITS.forEach((varbit, n) => sender.sendVarbit(varbit, stage(player) < S.DOOR_OPEN && n in data.touches ? TOUCHED_VALUES[data.touches[n]] : 0));
    sender.sendVarbit(11174, data.shortcut ? 1 : 0);
    sender.sendVarbit(11181, data.stepping ? 1 : 0);
  }
  const allRepaired = player => (state(player).repaired | (1 << state(player).intact)) === 15;
  function box(player, text, items = []) { play(player, NPC.ITZLA, V.AGAIN, () => [{ type: 'message', id: 'hod-ruins-box', text, items }]); }

  function enter(player) {
    if (stage(player) < S.BELOW || stage(player) >= S.BANISHED) return;
    player.moveTo(new Location(1693, 9633, 2));
    openRuins(player);
    if (stage(player) === S.BELOW) {
      advance(player, S.RUINS);
      play(player, NPC.ITZLA, V.ENTER);
    }
  }

  function openRuins(player) {
    const scene = Scenes.open(player, 'ruins', [0, 1, 2].map(z => [1595, 1730, 9595, 9670, z]), {
      multi: true, canTeleport: () => true,
      npcAggression: (target, npc) => [...NAGUAS, FROST_CRAB].includes(npc.getId()),
      process: mobile => processTraps(player, scene, mobile),
    });
    scene.trapTick = 0;
    if (stage(player) < S.MINED) {
      Scenes.loc(scene, { id: ROCKS, x: 1689, y: 9633, z: 2 });
      Scenes.actor(scene, 13726, [1690, 9633, 2]);
      Scenes.actor(scene, NPC.ITZLA_ROBED, [1694, 9633, 2]);
    } else {
      STATUE_TILES.forEach(([x, y, face], i) => Scenes.loc(scene, { id: STATUES[i], x, y, face, type: 11 }));
      scene.traps = TRAPS.map(([id, x, y, z, face]) => Scenes.loc(scene, { id, x, y, z, face }));
      Scenes.actor(scene, NPC.ITZLA_ROBED, [1606, 9631]);
      for (const y of [9614, 9619]) Scenes.actor(scene, FROST_NAGUA, [1671, y, 2]);
      for (const [x, y] of CRAB_TILES) Scenes.actor(scene, FROST_CRAB, [x, y, 1]);
      for (const z of [0, 1, 2]) for (const npc of api.core.World.getNpcsNear(new Location(1660, 9633, z), 80)) {
        if (npc.getOwner?.() || !NAGUAS.includes(npc.getId())) continue;
        const at = npc.getLocation();
        Scenes.actor(scene, FROST_NAGUA, [at.getX(), at.getY(), at.getZ()]);
      }
    }
    return scene;
  }

  function processTraps(player, scene, mobile) {
    if (mobile !== player || stage(player) < S.CHASM || !scene.traps) return;
    const phase = scene.trapTick++ % 5;
    // shortcut: a five-tick cycle follows the capture; synchronise its initial phase with a newer capture.
    if (phase === 0) for (const trap of scene.traps) {
      if (trap.getLocation().isViewableFrom(player.getLocation())) player.getPacketSender().sendObjectAnimation(trap, new Animation(11562));
    }
    if (phase !== 2) return;
    const at = player.getLocation();
    if (!scene.traps.some(trap => trap.getLocation().equals(at))) return;
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(6 + Math.floor(Math.random() * 7), HitMask.RED)]);
    player.getTimers().register(TimerKey.STUN, 2);
  }

  function resume(player) {
    if (stage(player) === S.BANISHED && player.getAttribute(STATE_ATTRIBUTE)?.banishTalk) { banishTalk(player); return; }
    const at = player.getLocation();
    if (stage(player) < S.RUINS || stage(player) >= S.BANISHED || at.getX() < 1595 || at.getX() > 1730 || at.getY() < 9595 || at.getY() > 9670 || Scenes.get(player)) return;
    if (stage(player) === S.MINED) { naguaScene(player); return; }
    openRuins(player);
  }

  function selectVariant({ player, npcId }) {
    if (npcId === 13726 && stage(player) === S.RUINS) return V.VULCAN;
    if (npcId === NPC.ITZLA && stage(player) >= S.CHASM && stage(player) < S.AMOXLIATL) return state(player).metItzla ? V.AGAIN : V.ITZLA;
    return null;
  }
  function answerCondition() { return null; }

  const BARREL_LINE = 'How are you with a pickaxe, iknami? I must confess, my own skills with one are rather poor.';

  function barrel({ player, objectId, definition }) {
    if ((objectId ?? definition?.id) !== BARREL || stage(player) < S.RUINS) return false;
    if (held(player, PICKAXE)) { box(player, 'You search the barrel, but find nothing of interest.'); return true; }
    // RSProx 1695 (t57930) and 1140 (t177388): Itzla remarks on the pickaxe first, then the
    // take (or the full-pack refusal) box; a later click in 1140 goes straight to the box.
    // The pickaxe arrives with the box (1695: in the pack at t4222, with the take box), not at
    // the click, and the remark is only spent once the box is reached (barrelAction below):
    // closing the remark with Escape keeps both the pickaxe and the remark for the next click.
    const first = !state(player).barrelRemarked;
    const full = player.getInventory().getFreeSlots() < 1;
    const boxStep = full
      ? { type: 'message', id: 'hod-barrel-full', text: "You don't have enough room to take a pickaxe." }
      : { type: 'message', id: 'hod-barrel-take', text: 'You take a pickaxe from the barrel.', items: [PICKAXE] };
    play(player, NPC.ITZLA, V.AGAIN, () => [...(first ? [{ type: 'line', speaker: 'Prince Itzla Arkan', text: BARREL_LINE }] : []), boxStep]);
    return true;
  }

  /** The barrel box reached: spend the remark, and hand over the pickaxe with the take box. */
  function barrelAction({ player, stepId }) {
    if (!player || (stepId !== 'hod-barrel-take' && stepId !== 'hod-barrel-full')) return;
    change(player, { barrelRemarked: true });
    if (stepId === 'hod-barrel-take' && !held(player, PICKAXE)) player.getInventory().adds(PICKAXE, 1);
  }

  function bestPickaxe(player) {
    const request = { player, pickaxe: null };
    api.emitCustomEvent('mining:best-pickaxe', request);
    return request.pickaxe;
  }

  function rocks({ player, objectId, definition }) {
    if ((objectId ?? definition?.id) !== ROCKS || stage(player) !== S.RUINS) return false;
    if (mining.has(player)) return true;
    if (!bestPickaxe(player)) { player.sendMessage('You need a pickaxe to mine these rocks.'); return true; }
    if (player.getSkillManager().getMaxLevel(Skill.MINING) < 55) return true;
    const there = staying(player), at = player.getLocation().clone();
    mining.add(player); player.performAnimation(new Animation(MINE_ANIMATION)); player.sendMessage(MINE_START);
    Scenes.later(player, MINE_TICKS, () => {
      mining.delete(player);
      if (stage(player) !== S.RUINS || !player.isRegistered() || !there() || !player.getLocation().equals(at) || !bestPickaxe(player)) return;
      player.sendMessage(MINE_DONE);
      player.performAnimation(new Animation(-1));
      const sender = player.getPacketSender();
      sender.sendObject(new api.core.GameObject(MINED_LOC, new Location(...ROCKS_TILE), 10, 0, Scenes.get(player)?.area ?? null));
      sender.sendSound(MINED_SOUND, 0, 0);
      advance(player, S.MINED); stopFollowing(player);
      naguaScene(player);
    });
    return true;
  }

  function naguaScene(player) {
    Scenes.fade(player, true); Scenes.hold(player); Scenes.controls(player, true, true);
    Scenes.later(player, 2, () => {
        const scene = Scenes.open(player, 'nagua', [[1660, 1710, 9600, 9660, 2]]);
        Scenes.controls(player, true, true);
        player.moveTo(new Location(1686, 9634, 2));
        scene.itzla = Scenes.actor(scene, NPC.ITZLA_CULTIST_ACTOR, [1686, 9635, 2]);
        scene.vulcan = Scenes.actor(scene, 13727, [1682, 9634, 2]);
        scene.acolytes = [Scenes.actor(scene, 13724, [1680, 9633, 2]), Scenes.actor(scene, 13725, [1680, 9635, 2])];
        Scenes.camera(player, [1687, 9630, 800], [1681, 9635, 500]);
        Scenes.fade(player, false);
        Scenes.later(scene, 4, () => play(player, 13726, V.ROCKS));
    });
  }

  function handleAction(event) {
    const { player, stepId } = event;
    if (stepId === 'hod-ruins-box') { event.handled = true; event.box = event.step.items.length ? { items: event.step.items } : { statement: true }; return; }
    if (stepId === OPENED_STEP) { event.handled = true; event.box = { statement: true }; return; }
    const scene = Scenes.get(player);
    if (scene?.name === 'nagua') {
      if (stepId === 'viWDPg') { event.handled = true; CameraShake.send(player.getPacketSender(), "atmospheric", 0, 2, 0, 0); }
      if (stepId === 'ncfvjP') {
        event.handled = true; player.getPacketSender().sendCameraReset();
        scene.naguas = [Scenes.actor(scene, FROST_NAGUA_ACTOR, [1676, 9634, 2]), Scenes.actor(scene, FROST_NAGUA_ACTOR, [1680, 9636, 2])];
      }
      if (stepId === 'NekRFe') {
        event.handled = true; event.end = true;
        Scenes.hold(player);
        scene.vulcan?.performAnimation(new Animation(836));
        scene.itzla?.moveTo(new Location(1672, 9635, 2));
        for (const npc of scene.acolytes) npc?.getMovementQueue().addSteps(new Location(1692, 9633, 2));
        player.getPacketSender().sendCameraMoveArc(1680, 9636, 1685, 9640, 1000, 270, 'ease_in_out_sine', true);
        Scenes.later(scene, 9, () => { advance(player, S.CHASM); play(player, NPC.ITZLA, V.ROCKS, after('NekRFe')); });
      }
    }
    if (scene?.name === 'amoxliatl-intro') {
      if (stepId === '3CMDwz') event.handled = true;
      if (stepId === 'rWqmdD') {
        event.handled = true; event.end = true;
        scene.itzla?.performGraphic(new Graphic(111));
        Scenes.removeActor(scene, scene.itzla);
        scene.cultists = [Scenes.actor(scene, NPC.METZLI_ACTOR, [1368, 4510]), Scenes.actor(scene, NPC.ENNIUS_ACTOR, [1368, 4512]), Scenes.actor(scene, NPC.FURIA_ACTOR, [1368, 4508])];
        player.getPacketSender().sendCameraLookAt(1368, 4510, 820, { cycles: 120, easing: 'ease_out_sine' });
        Scenes.later(scene, 9, () => play(player, 13686, V.BOSS, after(stepId)));
      }
      if (stepId === '66Qnu2') {
        event.handled = true; event.end = true;
        for (const npc of scene.cultists ?? []) { npc?.performGraphic(new Graphic(111)); Scenes.removeActor(scene, npc); }
        Scenes.later(scene, 6, () => play(player, 13686, V.BOSS, after(stepId)));
      }
    }
  }

  function handleLine(event) {
    const { player, text } = event;
    if (text === 'Than I shall meet you up ahead. Good luck!' || text === 'Then I shall meet you up ahead. Good luck!') {
      event.after = () => { if (Scenes.get(player)?.name === 'nagua') { Scenes.end(player, false); player.moveTo(new Location(1686, 9634, 2)); openRuins(player); } };
    }
    if (text === 'There you are! I was starting to worry you\'d got lost.') event.before = () => change(player, { metItzla: 1 });
    if (text === "I'd better get to Fortis and let them know what happened!") {
      event.expression = CHAT_SHOCK; // both recordings
      event.before = () => { if (state(player).banishTalk) change(player, { banishTalk: 0 }); };
    }
    if (text === 'After them? No. You will not be going anywhere...') event.after = () => beginFight(player);
  }

  function lever({ player, objectId, definition }) {
    const index = LEVERS.indexOf(objectId ?? definition?.id);
    if (index < 0 || stage(player) < S.CHASM || stage(player) >= S.BANISHED) return false;
    player.performAnimation(new Animation(798));
    const bits = state(player).levers | (1 << index);
    change(player, { levers: bits });
    if (bits === 15) advance(player, S.LEVERS);
    box(player, bits === 15 ? 'You pull the lever and a rumbling sound echoes through the cavern...' : 'You pull the lever.'); return true;
  }

  function mural({ player, definition, objectId }) {
    const index = MURALS.indexOf(objectId ?? definition?.id);
    if (index < 0 || stage(player) < S.CHASM) return false;
    box(player, `Some words are carved into the wall:<br>'<col=0000b2>${NUMBER_WORDS[state(player).order.indexOf(index)]} - ${RIDDLES[index]}'</col>`); return true;
  }

  function urn({ player, definition, objectId, object }) {
    const id = objectId ?? definition?.id, index = URNS.indexOf(id);
    if ((index < 0 && id !== 55360) || stage(player) < S.LEVERS || stage(player) >= S.AMOXLIATL) return false;
    if (index < 0 || index === state(player).intact) {
      const at = player.getLocation();
      const npc = Scenes.get(player) ? Scenes.actor(Scenes.get(player), FROST_NAGUA, [at.getX() + 1, at.getY(), at.getZ()]) : null;
      if (npc) { npc.__skipDefaultRespawn = true; (hostiles.get(player) ?? hostiles.set(player, new Set()).get(player)).add(npc); npc.getCombat().attack(player); }
      return true;
    }
    if (held(player, ICONS[index]) || (state(player).repaired & (1 << index))) { box(player, 'You search the urn, but find nothing of interest.'); return true; }
    if (player.getInventory().getFreeSlots() < 1) { player.sendMessage('You need some free inventory space.'); return true; }
    player.getInventory().adds(ICONS[index], 1); player.getPacketSender().sendSound(URN_SOUND, 255, 0);
    player.getSkillManager().addExperiences(Skill.THIEVING, URN_XP); box(player, 'You find an icon inside the urn.', [ICONS[index]]);
    if (object) showEmptyUrn(player, object, index);
    return true;
  }
  /** RSProx 1140: the urn turns to its empty version for the finder, and back 49 ticks later (fire 7452-7501, water 7458-7507). */
  function showEmptyUrn(player, object, index) {
    const urnAs = (id) => new api.core.GameObject(id, object.getLocation(), object.getType(), object.getFace(), object.getPrivateArea?.() ?? null);
    player.getPacketSender().sendObject(urnAs(EMPTY_URNS[index]));
    Scenes.later(player, EMPTY_URN_TICKS, () => { if (player.isRegistered()) player.getPacketSender().sendObject(urnAs(URNS[index])); });
  }

  function statueIndex(event) {
    const id = event.objectId ?? event.definition?.id ?? event.object?.getId();
    for (let i = 0; i < STATUES.length; i++) if (id >= STATUES[i] && id <= STATUES[i] + 5) return i;
    return -1;
  }
  function placeIcon(event) {
    const { player, itemId } = event, index = statueIndex(event);
    if (index < 0 || ICONS[index] !== itemId || stage(player) !== S.LEVERS || !held(player, itemId)) return false;
    if (state(player).intact === index || (state(player).repaired & (1 << index))) return false;
    player.getInventory().deleteNumber(itemId, 1); change(player, { repaired: state(player).repaired | (1 << index) });
    box(player, 'You place the icon on the statue.', [itemId]); event.handled = true; return true;
  }
  /**
   * Touch: the hand goes up and a tick on the statue glows. A fourth touch in the murals' order unleashes them instead: a
   * box with no continue and a shake, the surges three ticks on, the door's unlock three after, the stage two after that
   * and the box again with its continue (then Itzla) a tick later. Ours: a wrong fourth touch hurts on that tick (the
   * Wiki's falling rocks; no recording has one) and the glows go out.
   */
  function statue(event) {
    const { player } = event, index = statueIndex(event);
    if (index < 0 || stage(player) < S.LEVERS || stage(player) >= S.AMOXLIATL) return false;
    const data = state(player);
    if (!allRepaired(player)) {
      if (!(data.repaired & (1 << index)) && data.intact !== index && held(player, ICONS[index])) {
        api.sendMultiChatboxPrompt(player, 'Place an icon on the statue?', 'Yes.', () => placeIcon({ ...event, itemId: ICONS[index] }), 'No.', () => player.getPacketSender().sendInterfaceRemoval());
      } else box(player, `The statue has ${index === 1 ? 'a water' : 'a ' + ELEMENTS[index]} symbol at the base. ${data.intact === index || (data.repaired & (1 << index)) ? "It's holding some sort of icon." : "It looks like it's meant to be holding something."}`);
      return true;
    }
    if (stage(player) >= S.DOOR_OPEN) return true;
    const owner = Scenes.get(player) ?? player;
    if (touching.get(player)?.owner === owner) return true;
    const attempt = { owner }, touches = [...data.touches, index];
    const solved = touches.length === 4 && touches.every((value, i) => value === data.order[i]);
    // Kept at once, and a fourth touch clears them, so a logout part way leaves no touch half counted.
    player.setAttribute(STATE_ATTRIBUTE, { ...data, touches: touches.length < 4 ? touches : [] });
    touching.set(player, attempt);
    player.performAnimation(new Animation(TOUCH_ANIMATION));
    const later = (ticks, run) => Scenes.later(player, ticks, () => {
      if (touching.get(player) !== attempt) return;
      if ((Scenes.get(player) ?? player) === owner && !died(player)) { run(); return; }
      touching.delete(player); syncVarbits(player);
    });
    const sender = player.getPacketSender();
    later(1, () => {
      if (!solved) {
        touching.delete(player); syncVarbits(player);
        if (touches.length < 4) { player.sendMessage(GLOW_MESSAGE); sender.sendSound(GLOW_SOUND, 255, 0); }
        else player.getCombat().getHitQueue().addPendingDamage([new HitDamage(10, HitMask.RED)]);
        return;
      }
      cleanupHostiles(player);
      sender.sendVarbit(STATUE_VARBITS[index], GLOWING);
      TOUCHED_VARBITS.forEach((varbit, n) => sender.sendVarbit(varbit, TOUCHED_VALUES[touches[n]]));
      heldStatement(player, SHAKE_MESSAGE);
      sender.sendSound(GLOW_SOUND, 255, 0); shake(player, 4); sender.sendSound(SHAKE_SOUND, 255, 0);
      later(3, () => {
        for (const varbit of TOUCHED_VARBITS) sender.sendVarbit(varbit, 0);
        for (const varbit of STATUE_VARBITS) sender.sendVarbit(varbit, SPENT);
        for (const [id, [fx, fy], [tx, ty]] of SURGES) sender.sendProjectile(new Location(fx, fy, 0), new Location(tx, ty, 0), 0, 90, id, 75, 45, null, 0, 20, 0);
        sender.sendSound(WAVE_SOUND, 255, 90);
      });
      later(6, () => {
        sender.sendObjectAnimation(new api.core.GameObject(DOOR, new Location(...DOOR_TILE), 10, DOOR_FACE, null), new Animation(DOOR_UNLOCK));
        shake(player, 2);
      });
      later(8, () => { advance(player, 66); advance(player, S.DOOR_OPEN); shake(player, 1); });
      later(9, () => { touching.delete(player); sender.sendCameraReset(); play(player, NPC.ITZLA, V.OPEN); });
    });
    return true;
  }
  const shake = (player, random) => { for (const axis of [0, 1, 2]) CameraShake.send(player.getPacketSender(), "atmospheric", axis, random, 0, 0); };

  function platformRoute(event) {
    if (![PLATFORM_LEDGE, PLATFORM].includes(event.objectId) || stage(event.player) < S.CHASM || Scenes.get(event.player)?.name !== 'ruins') return;
    const at = event.object.getLocation(), from = event.sourceLocation;
    const index = PLATFORM_TILES.findIndex(([x, y]) => x === at.getX() && y === at.getY());
    if (index < 0 || at.getZ() !== 1) return;
    const neighbours = [PLATFORM_TILES[index - 1], PLATFORM_TILES[index + 1]].filter(Boolean);
    neighbours.sort((a, b) => Math.abs(a[0] - from.x) + Math.abs(a[1] - from.y) - Math.abs(b[0] - from.x) - Math.abs(b[1] - from.y));
    event.destination = { x: neighbours[0][0], y: neighbours[0][1], z: 1 };
  }

  function obstacle(event) {
    const { player, object } = event, id = event.objectId ?? event.definition?.id, at = object?.getLocation();
    if (stage(player) < S.CHASM || !at) return false;
    let steps;
    if (id === HIGH_LEDGE) steps = [{ anim: 827 }, { wait: 1 }, { tele: [1704, 9607, 1] }];
    else if (id === LOW_LEDGE) steps = [{ anim: 827 }, { wait: 1 }, { tele: [1683, 9659, 0] }];
    else if (ICY_LEDGES.includes(id)) {
      const north = player.getLocation().getY() < 9636;
      steps = [{ anim: 753 }, { move: [1714, north ? 9642 : 9632, 1], anim: 759, ticks: 10 }];
    } else if (id === PLATFORM_LEDGE || id === PLATFORM) {
      if (id === PLATFORM) change(player, { stepping: 1 });
      steps = [{ move: [at.getX(), at.getY(), 1], anim: 741, ticks: 2 }];
      if (id === PLATFORM_LEDGE) steps.push({ run: () => change(player, { stepping: 0 }) });
    } else if (id === CHAIN || id === CHAIN_TOP) {
      if (id === CHAIN && !state(player).shortcut) {
        // RSProx 1695 tick 4568: the shortcut's varbit, the pull and its sound, and the box, all as the player gets there.
        change(player, { shortcut: 1 });
        player.performAnimation(new Animation(CHAIN_ANIMATION));
        player.getPacketSender().sendSound(CHAIN_SOUND, 255, 20);
        box(player, 'You pull on the chain and hear a gate opening above. You should be able to use this to get back to the top of the ruins now.');
        return true;
      }
      change(player, { shortcut: 1 });
      steps = [{ anim: 828 }, { wait: 2 }, { tele: [1670, 9632, player.getLocation().getZ() === 0 ? 2 : 0] }];
    } else return false;
    ObstacleRunner.run({ player, object }, steps); return true;
  }

  function frozenDoor({ player, objectId, definition }) {
    if ((objectId ?? definition?.id) !== DOOR || stage(player) < S.LEVERS || stage(player) >= S.BANISHED) return false;
    if (stage(player) < S.DOOR_OPEN) { box(player, 'The door seems to be frozen shut. There must be some way to open it.'); return true; }
    if (stage(player) >= S.FIGHT) { beginFight(player); return true; }
    Scenes.fade(player, true); Scenes.controls(player, true, true); Scenes.hold(player);
    Scenes.later(player, 2, () => {
      if (died(player)) { Scenes.fade(player, false); Scenes.controls(player, false); return; }
      advance(player, S.AMOXLIATL);
      const scene = Scenes.open(player, 'amoxliatl-intro', [[1344, 1407, 4480, 4543, 0]]);
      Scenes.controls(player, true, true);
      player.moveTo(new Location(1375, 4510, 0));
      Scenes.actor(scene, 13686, [1362, 4510]);
      scene.itzla = Scenes.actor(scene, NPC.ITZLA_CULTIST_ACTOR, [1374, 4511]);
      Scenes.camera(player, [1363, 4499, 1105], [1366, 4513, 820]); Scenes.fade(player, false);
      Scenes.later(scene, 10, () => play(player, 13686, V.BOSS));
    }); return true;
  }
  function beginFight(player) {
    if (stage(player) !== S.AMOXLIATL && stage(player) !== S.FIGHT) return;
    const request = { player, handled: false };
    Scenes.end(player, false);
    advance(player, S.FIGHT);
    api.emitCustomEvent('amoxliatl:quest-fight', request);
    if (!request.handled) { player.moveTo(new Location(1602, 9631, 0)); player.sendMessage('The guardian is unavailable. Please try again.'); }
  }
  /**
   * Her 0 HP tick: the quest moves on there, as captured, so a logout before the teleport keeps the win. The banishment's
   * talk is still to come: `banishTalk` in the saved state until its last line is shown, so a login plays it if it wasn't.
   */
  function won({ player }) {
    if (stage(player) !== S.FIGHT) return;
    change(player, { banishTalk: 1 });
    advance(player, S.BANISHED);
  }
  function banishTalk(player) {
    play(player, 13686, V.BANISH, steps => steps.filter(step => step.type !== 'action' && step.presentation !== 'overhead'));
  }
  function defeated({ player }) {
    won({ player });
    if (stage(player) !== S.BANISHED) return;
    // A player dying since the 0 HP tick keeps the won fight but is not moved and gets no talk now: the respawn is the
    // ordinary one, and `banishTalk` in the saved state plays the talk at the next login.
    if (died(player)) return;
    player.moveTo(new Location(1615, 3211, 0));
    // Her "Zema ami miki!" and the teleport were the chamber's (Amoxliatl's questEnd); as captured,
    // the banishment line comes a tick after the player lands.
    Scenes.later(player, 1, () => { if (!died(player)) banishTalk(player); });
  }
  function cleanupHostiles(player) {
    for (const npc of hostiles.get(player) ?? []) if (npc.isRegistered()) api.removeNpc(npc);
    hostiles.delete(player);
  }
  function logout(player) {
    mining.delete(player); touching.delete(player); cleanupHostiles(player);
    const at = player.getLocation();
    if (stage(player) < S.BANISHED && at.getX() >= 1344 && at.getX() <= 1407 && at.getY() >= 4480 && at.getY() <= 4543) player.moveTo(new Location(1602, 9631, 0));
  }
  function register() {
    api.persistAttribute(STATE_ATTRIBUTE);
    api.onObjectInteraction('Barrel', { 'Take-pickaxe': barrel });
    api.onCustomEvent('npc-dialogue:action', barrelAction);
    api.onObjectInteraction('Rocks', { Mine: rocks });
    api.onObjectInteraction('Lever', { Pull: lever });
    api.onObjectInteraction('Markings', { Inspect: mural });
    api.onObjectInteraction('Urn', { Search: urn });
    api.onObjectInteraction('Statue', { Inspect: statue, Touch: statue });
    api.onObjectInteraction('Broken statue', { Inspect: statue });
    api.onItemOnObject(placeIcon);
    api.onObjectInteraction('Ledge', { 'Climb-down': obstacle, 'Jump-to': obstacle });
    api.onObjectInteraction('Icy ledge', { 'Slide-along': obstacle });
    api.onObjectRoute(platformRoute);
    api.onObjectInteraction('Frozen platform', { 'Jump-to': obstacle });
    api.onObjectInteraction('Chain', { Pull: obstacle, 'Climb-up': obstacle, 'Climb-down': obstacle });
    api.onObjectInteraction('Frozen door', { Inspect: frozenDoor });
    api.onObjectInteraction('Door', { 'Pass-through': frozenDoor });
    api.onCustomEvent('amoxliatl:quest-won', won);
    api.onCustomEvent('amoxliatl:quest-defeated', defeated);
  }
  return { register, enter, resume, syncVarbits, selectVariant, answerCondition, handleLine, handleAction, logout, reset: player => player.setAttribute(STATE_ATTRIBUTE, null) };
};
