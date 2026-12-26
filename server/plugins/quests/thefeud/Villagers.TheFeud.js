/**
 * The three pockets of The Feud (recording 243/930113, revision 243): a plain one (t1894), one while the street urchin
 * has the villager's attention (t1955-1979), and one off a villager knocked out with a blackjack (t2285-2297). The
 * Wiki's Villager page: from the first pocket on they can only be picked those ways, and after the quest only by
 * blackjack, which gives the 8 experience itself.
 */
const S = require("./Script.TheFeud");
const { STAGE, VARBIT } = require("./State.TheFeud");

const { END, npcSays, playerSays, run, pick } = S;

const THIEVING_XP = 8;
const POCKET_LEVEL = 30;
/** The Wiki's Rocky page: the pet's base chance a pocket. */
const PET_BASE = 257211;
/** The first pocket has 3 coins (rsprox.com 32902c15, t30716; 31fc40d3, t3036; 92150fad, t1230), and each after it 5. */
const FIRST_POCKET = 3, POCKET = 5;
/**
 * The arrow over the villager, however soon the pocket is picked (rsprox.com 32902c15: t30842 to 30857, picked at 30849).
 * Ours: that he can be picked for as long; the Wiki only says the urchin has to be asked again once the moment has passed.
 */
const ARROW_TICKS = 15;
const CURRENT_HINT_ARROW = 14192;
const VILLAGER_HINT = 7; // rsprox.com 32902c15, t30842
const PICK_TICKS = 3; // the click at t1894, the pocket at t1897
const CAUGHT_SAYS = 2; // t1927
const CAUGHT_THREATENS = 4; // t1929
const CAUGHT_HITS = 5; // t1930
const STUN_TICKS = 9; // Pickpocket.Thieving's own
const STUN_DAMAGE = 2;
const KNOCKED_OUT_TICKS = 12; // t2285 to t2297
const SAPPED_TICKS = 11; // the player's bit goes a tick earlier (t2296)
/** Ours: follows of 9 to over 50 ticks are recorded (243/922339 t4486-4695, 243/923116 t8323-8585), by no rule found. */
const LURE_TICKS = 25;
/** Ours: how near the urchin a villager has to be (t1964: one was 8 tiles off). */
const URCHIN_REACH = 10;
/** As far as Blackjacking.Thieving's onlookers see. */
const ONLOOKER_REACH = 15;
/** The Wiki's knock-out chart, the same for every target: 80/240 out of 256. */
const KNOCK_OUT_CHART = [80, 240];
/**
 * What each kind of villager says on waking: rsprox.com fbaa54ea, t2021 (6139); 9a73aee7, t998 (6140); 32902c15, t31282 and
 * 286705da, t121 (6141). Ours, from those four: that it goes by the kind.
 */
const WAKING_WORDS = Object.freeze(["My head hurts.", "Ow, my poor head.", "Ouch, my head."]);
const URCHIN_LINES = Object.freeze(["Hey you, camel features! Come here.", "???"]);
const VILLAGER_LINES = Object.freeze(["I know your game, guttersnipe.", "You won't fool anyone with that trick again."]);

module.exports = function createVillagers(api, ids, state, script, scenes, stay) {
  const { core } = api;
  const { NPC, SEQ, SOUND, SPOTANIM } = ids;
  /** npc -> the player who knocked it out. */
  const unconscious = new Map();
  const pocketing = new WeakSet();
  /** player -> the villager the urchin has for them, and until when: { villager, until }. */
  const distracted = new WeakMap();
  let random = Math.random;

  const isVillager = (npc, player) => NPC.VILLAGERS.has(npc.getContentId?.(player) ?? npc.getId());
  const alive = (npc) => npc?.isRegistered?.() !== false;
  const spam = (player, text) => player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, text);
  const animate = (actor, id, delay = 0) => actor.performAnimation(new core.Animation(id, delay));
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSound(id, 1, delay);
  /** As far as a walk may take the player from an attempt still under way, and from the villager as it ends. */
  const REACH = 3;
  const near = (player, npc) => player.getLocation().isWithinDistance(npc.getLocation(), REACH);
  const isUnconscious = (npc) => unconscious.has(npc);
  /** feud_closest_villager: which of the three villagers it is (rsprox.com 32902c15, t30839: 1; 286705da, t36: 2). */
  const kindOf = (npc) => Math.max(1, NPC.VILLAGER_KINDS.indexOf(npc.getId()) + 1);

  function nearestVillager(player, from, reach) {
    let nearest = null, best = reach + 1;
    for (const npc of api.getWorld().getNpcs()) {
      if (!npc || !isVillager(npc, player) || isUnconscious(npc)) continue;
      const at = npc.getLocation();
      if (at.getZ() !== from.getZ()) continue;
      const distance = Math.max(Math.abs(at.getX() - from.getX()), Math.abs(at.getY() - from.getY()));
      if (distance < best) [nearest, best] = [npc, distance];
    }
    return nearest;
  }

  // ------------------------------------------------------------------------------------------- Pickpocketing

  const now = () => core.World.getProcessCycle();
  const skilled = (player) => player.getSkillManager().getCurrentLevel(core.Skill.THIEVING) >= POCKET_LEVEL;
  const payout = (stage, out) => !out && stage === STAGE.POCKET_JOB ? FIRST_POCKET : POCKET;
  const room = (player, amount) => player.getInventory().getAddableAmount(new core.Item(ids.ITEM.COINS, amount)) === amount;
  /** The Wiki's quest page: only the villager the urchin has distracted, and only while it lasts. */
  const isDistracted = (player, npc) => distracted.get(player)?.villager === npc && now() < distracted.get(player).until;

  function pickpocket(event) {
    const { player, npc } = event;
    if (!isVillager(npc, player)) return false;
    event.handled = true;
    if (pocketing.has(player)) return;
    if (player.getTimers().has(core.TimerKey.STUN)) return spam(player, "You're stunned!");
    if (!skilled(player)) {
      return script.alone(player, event.npcId, [S.statement(`You need level ${POCKET_LEVEL} thieving to pick the villager's pocket.`)]);
    }
    const stage = state.getStage(player);
    // The Wiki's quest page: it always fails until the Operator asks for it; after that pocket it needs a trick.
    const out = isUnconscious(npc);
    if (!room(player, payout(stage, out))) return player.getInventory().full();
    player.setPositionToFace(npc.getLocation());
    pocketing.add(player);
    const there = stay.act(player, { reach: REACH, boxes: false });
    if (out && stage > STAGE.KNOCKED_OUT && stage < STAGE.COMPLETE) { // one pocket is all the Operator asked for (rsprox.com 286705da, t116)
      return void scenes.later(player, 1, () => {
        pocketing.delete(player);
        if (there()) player.sendMessage("You fail to pick the villager's pocket.");
      });
    }
    const works = out || stage === STAGE.POCKET_JOB || (stage === STAGE.DISTRACTED && isDistracted(player, npc));
    if (works) {
      const steps = player.getMovementQueue();
      steps.reset();
      steps.setBlockMovement(true); // held from t1895 to t1897
      // Onto the villager's tile, in all three pockets (rsprox.com 32902c15, t30714, t30847 and t31276; 286705da, t43 and t113).
      scenes.later(player, 1, () => {
        steps.setBlockMovement(false);
        if (there()) steps.reset().addSteps(npc.getLocation());
      });
      scenes.later(player, 2, () => { if (there()) steps.setBlockMovement(true); });
      scenes.later(player, PICK_TICKS, () => {
        steps.setBlockMovement(false);
        if (there() && near(player, npc)) picked(player, npc, out);
      });
    }
    else caught(player, npc, there);
    scenes.later(player, works ? PICK_TICKS : CAUGHT_HITS, () => pocketing.delete(player));
  }

  function picked(player, npc, out) {
    if (!alive(npc)) return;
    // Both as they are now: a boost can have run out since the click, and the last slot been filled.
    if (!skilled(player)) return void player.sendMessage(`You need level ${POCKET_LEVEL} thieving to pick the villager's pocket.`);
    const amount = payout(state.getStage(player), out);
    if (!room(player, amount)) return void player.getInventory().full();
    animate(player, out ? SEQ.PICKPOCKET_UNCONSCIOUS : SEQ.PICKPOCKET);
    sound(player, SOUND.PICK);
    player.sendMessage("You pick the villager's pocket.");
    player.getInventory().adds(ids.ITEM.COINS, amount);
    if (!out) player.getSkillManager().addExperiences(core.Skill.THIEVING, THIEVING_XP);
    api.emitCustomEvent("pets:skilling-roll", { player, skill: core.Skill.THIEVING, petBase: PET_BASE, handled: false });
    if (out) return void state.advance(player, STAGE.KNOCKED_OUT, STAGE.POCKET_THREE);
    if (!state.advance(player, STAGE.DISTRACTED, STAGE.POCKET_TWO)) state.advance(player, STAGE.POCKET_JOB, STAGE.POCKET_ONE);
  }

  /** t1925-1931. */
  function caught(player, npc, there) {
    scenes.later(player, CAUGHT_SAYS, () => {
      if (!there()) return;
      player.sendMessage("You fail to pick the villager's pocket.");
      npc.forceChat("I know your tricks, thief.");
    });
    scenes.later(player, CAUGHT_THREATENS, () => there() && npc.forceChat("You won't get my purse."));
    scenes.later(player, CAUGHT_HITS, () => {
      if (!alive(npc) || !there() || !near(player, npc)) return;
      npc.setPositionToFace(player.getLocation());
      animate(npc, SEQ.VILLAGER_PUNCH);
      animate(player, SEQ.PLAYER_STUNNED);
      sound(player, SOUND.STUNNED);
      sound(player, SOUND.PUNCH, 20);
      core.CombatFactory.stunTicks(player, STUN_TICKS, true, { graphic: new core.Graphic(SPOTANIM.STUN, 0, 124), message: false });
      spam(player, "You've been stunned!");
      player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(STUN_DAMAGE, core.HitMask.RED)]);
    });
  }

  // ------------------------------------------------------------------------------------------- The distraction

  /** Stage 7 (t1942-1964), and 8 again when the moment has passed (the Wiki). */
  function distraction(event) {
    const steps = script.variant("picking-another-pocket-talking-to-a-street-urchin");
    const urchin = event.npc;
    return [run((player) => state.set(player, "urchinAgain", 1)), ...steps.slice(0, steps.findIndex((step) => step.type === "condition")),
      pick((player) => {
        const villager = nearestVillager(player, urchin.getLocation(), URCHIN_REACH);
        if (!villager) return [npcSays("Listen, you're crazy. I can't see anyone to distract."), END];
        state.set(player, "closestVillager", kindOf(villager));
        return [npcSays("Okay, I see them. Here I go!"), run((who) => {
          if (!state.advance(who, STAGE.POCKET_ONE, STAGE.DISTRACTED) && state.getStage(who) !== STAGE.DISTRACTED) return;
          const moment = { villager, until: now() + ARROW_TICKS };
          distracted.set(who, moment);
          urchin.forceChat(URCHIN_LINES[0]);
          villager.setPositionToFace(urchin.getLocation());
          villager.forceChat("Excuse me?");
          const sender = who.getPacketSender();
          state.varbit(who, CURRENT_HINT_ARROW, VILLAGER_HINT);
          sender.sendEntityHint(villager);
          const generation = sender.getHintArrowGeneration();
          scenes.later(who, ARROW_TICKS, () => {
            if (distracted.get(who) !== moment) return; // asked again meanwhile: the arrow is the new one's
            distracted.delete(who);
            if (sender.getHintArrowGeneration() !== generation) return;
            sender.clearHintArrow();
            state.varbit(who, CURRENT_HINT_ARROW, 0);
          });
        })];
      })];
  }

  /** After the second pocket they have heard about it (t2070-2084). */
  function distractionAgain(event) {
    const urchin = event.npc;
    return [
      playerSays("Hey there!"), npcSays("Hi! Do you want to go rob some more people? I could do with some more money."),
      playerSays("Okay, let's do it again."),
      S.wait((player, resume, talk) => {
        const villager = nearestVillager(player, urchin.getLocation(), URCHIN_REACH);
        if (!villager) return resume();
        state.set(player, "closestVillager", kindOf(villager));
        state.set(player, "urchinAgain", 0);
        const exchange = (at) => { urchin.forceChat(URCHIN_LINES[at]); villager.forceChat(VILLAGER_LINES[at]); };
        exchange(0);
        const going = stay.going(talk);
        scenes.later(player, 2, () => {
          if (!going()) return;
          exchange(1);
          resume();
        });
      }),
      pick((player) => (!state.get(player, "urchinAgain") && state.get(player, "closestVillager")
        ? [playerSays("I think I need to try a different tactic. Sorry, kid!"), npcSays("Well do you need any information then?"), hooks.urchinAgain()]
        : [npcSays("There doesn't seem to be anyone around to rob at the moment. Perhaps we can try again later."), END])),
    ];
  }

  // -------------------------------------------------------------------------------------------- The blackjack

  const wieldsBlackjack = (player) => {
    const id = player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.getId?.() ?? -1;
    return id > 0 && /blackjack/i.test(core.ItemDefinition.forId(id)?.getName?.() ?? "");
  };

  /** Lure and Knock-Out both want the stage and the weapon; the words are Blackjacking.Thieving's. */
  function ready(event) {
    const { player, npc } = event;
    if (!isVillager(npc, player)) return false;
    event.handled = true;
    if (state.getStage(player) < STAGE.POCKET_TWO) {
      player.sendMessage("You need to learn how to use a blackjack during The Feud first.");
      return false;
    }
    if (!wieldsBlackjack(player)) {
      player.sendMessage("You need to equip a blackjack to do this.");
      return false;
    }
    return true;
  }

  function lure(event) {
    if (!ready(event)) return event.handled === true;
    const { npc } = event;
    if (isUnconscious(npc)) return void event.player.sendMessage("I can't do that. They're unconscious.");
    script.play(event, [...script.variant("pickpocketing-part-three-luring-a-villager"), run((player) => {
      state.advance(player, STAGE.POCKET_TWO, STAGE.LURED);
      npc.setFollowing(player);
      core.TaskManager.submit(new core.CountdownTask(npc, LURE_TICKS, () => { if (npc.getFollowing() === player) npc.setFollowing(null); }));
    })]);
  }

  function onlooker(player, victim) {
    const here = player.getLocation();
    for (const other of api.getWorld().getNpcs()) {
      if (!other || other === victim || isUnconscious(other)) continue;
      const id = other.getId();
      if (!isVillager(other, player) && id !== NPC.THUG && !NPC.TOWN_BANDITS.has(id)) continue;
      const there = other.getLocation();
      if (there.getZ() !== here.getZ() || !there.isWithinDistance(here, ONLOOKER_REACH)) continue;
      if (core.RegionManager.canProjectileAttackBounds(here, there, 1, 1, other.getSize(), other.getSize(), null)) return other;
    }
    return null;
  }

  function knockOut(event) {
    if (!ready(event)) return event.handled === true;
    const { player, npc } = event;
    if (isUnconscious(npc)) return void player.sendMessage("I can't do that. They're unconscious.");
    if (!skilled(player)) return void player.sendMessage(`You need a Thieving level of at least ${POCKET_LEVEL} to do this.`); // Blackjacking.Thieving's words
    if (onlooker(player, npc)) return void player.sendMessage("Perhaps I shouldn't do this just yet. I think someone will see me.");
    npc.setFollowing(null);
    npc.getMovementQueue().reset();
    animate(player, SEQ.KNOCK_OUT);
    const [low, high] = KNOCK_OUT_CHART;
    const level = player.getSkillManager().getCurrentLevel(core.Skill.THIEVING);
    if (random() * 256 >= 1 + Math.floor((low * (99 - level) + high * (level - 1)) / 98 + 0.5)) {
      return void spam(player, "Your blow only glances off the villager's head.");
    }
    sound(player, SOUND.KNOCK_OUT);
    animate(npc, SEQ.UNCONSCIOUS, 30);
    unconscious.set(npc, player);
    npc.getMovementQueue().setBlockMovement(true);
    state.varbit(player, VARBIT.SAPPED, 1);
    const there = stay.act(player, { reach: REACH, boxes: false });
    scenes.later(player, 1, () => {
      if (!there()) return;
      player.sendMessage("You smack the villager over the head and render them unconscious.");
      npc.forceChat("Zzzzzz");
      player.getSkillManager().addExperiences(core.Skill.THIEVING, THIEVING_XP);
      state.advance(player, STAGE.POCKET_TWO, STAGE.KNOCKED_OUT);
    });
    scenes.later(player, SAPPED_TICKS, () => state.varbit(player, VARBIT.SAPPED, 0));
    core.TaskManager.submit(new core.CountdownTask(npc, KNOCKED_OUT_TICKS, () => wake(npc)));
  }

  function wake(npc) {
    if (!unconscious.delete(npc)) return;
    npc.getMovementQueue().setBlockMovement(false);
    animate(npc, SEQ.WAKE);
    npc.forceChat(WAKING_WORDS[kindOf(npc) - 1]);
  }

  const hooks = { urchinAgain: null };
  return { hooks, pickpocket, lure, knockOut, distraction, distractionAgain, isUnconscious, isVillager, nearestVillager, onlooker,
    _test: { setRandom: (fn) => { random = fn ?? Math.random; } } };
};
