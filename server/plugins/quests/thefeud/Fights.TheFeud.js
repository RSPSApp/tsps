/**
 * The two gang leaders and the fighters they send (recording 243/930113, revision 243: t4547-4672 and t5012-5092). Each
 * fighter is the player's own: gone on logout, or after the Wiki's five minutes, and sent again by its leader.
 */
const { STAGE, VARBIT } = require("./State.TheFeud");
const S = require("./Script.TheFeud");

const { END, npcSays, run, pick, playerSays, before, from } = S;

/** The gangs' multis and the form whose values they fight with (each multi's forms have the same ones). */
const GANG_FORMS = Object.freeze({ 6138: 3550, 1975: 735, 1976: 737 });
const STAYS_TICKS = 500; // the Wiki's Tough Guy page: five minutes
const TELEPORTS_TICKS = 4; // from his last words at t4658
const LEFT_TICKS = 7;
/** Ours: how far from the end of a fight its words still reach the player. */
const AROUND = 15;
const AFTERWARDS_TICKS = 10; // the player's lines at t4668

module.exports = function createFights(api, ids, state, script, scenes, stay) {
  const { core } = api;
  const { NPC, ITEM, SEQ, SPOTANIM, SOUND } = ids;
  /** player -> the fighter sent for them. */
  const fighters = new Map();

  /** Whether the player's fighter is still about; one who left the world some other way than by their kill can be sent again. */
  function fighting(player) {
    const npc = fighters.get(player);
    if (npc && !npc.isRegistered()) dismiss(player);
    return fighters.has(player);
  }

  const npcWithId = (id) => [...api.getWorld().getNpcs()].find((npc) => npc?.getId?.() === id) ?? null;

  /** A tile within two of the player that they could walk straight to; the six fighters recorded came up one or two away. */
  function near(player) {
    const at = player.getLocation(), [x, y, z] = [at.getX(), at.getY(), at.getZ()], steps = [-2, -1, 0, 1, 2];
    const free = steps.flatMap((dx) => steps.map((dy) => [x + dx, y + dy]))
      .filter(([toX, toY]) => (toX !== x || toY !== y) && core.RegionManager.canMove(x, y, toX, toY, z, 1, 1, null));
    const [toX, toY] = free[Math.floor(Math.random() * free.length)] ?? [x, y];
    return { x: toX, y: toY, z };
  }

  function send(player, id, words) {
    dismiss(player);
    const npc = api.spawnNpc({ id, ...near(player), wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc) return;
    npc.setPositionToFace(player.getLocation());
    fighters.set(player, npc);
    npc.forceChat(words);
    player.getPacketSender().clearHintArrow();
    player.getPacketSender().sendEntityHint(npc);
    scenes.later(player, 2, () => {
      if (fighters.get(player) === npc && npc.isRegistered() && npc.getHitpoints() > 0) npc.getCombat().attack(player);
    });
    core.TaskManager.submit(new core.CountdownTask(npc, STAYS_TICKS, () => { if (fighters.get(player) === npc) dismiss(player); }));
  }

  function dismiss(player) {
    const npc = fighters.get(player);
    if (!npc) return;
    fighters.delete(player);
    player.getPacketSender().clearHintArrow();
    if (npc.isRegistered() && !npc.isDyingFunction?.()) api.removeNpc(npc);
  }

  // ---------------------------------------------------------------------------------------- The Menaphites

  function sendToughGuy(player) {
    if (state.getStage(player) !== STAGE.REPORTED) return;
    npcWithId(NPC.MENAPHITE_LEADER)?.forceChat("Guards!");
    send(player, NPC.TOUGH_GUY, "Grr!");
  }

  function cursedSands(player) {
    const request = { player, key: "beneath_cursed_sands", complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function menaphiteLeader(event) {
    const { player } = event;
    if (state.getStage(player) !== STAGE.REPORTED) return false;
    if (state.get(player, "menaBoss")) {
      event.handled = true;
      if (!fighting(player)) sendToughGuy(player);
      return true;
    }
    const steps = script.variant("meeting-the-leader-talking-to-the-menaphite-leader");
    const threat = "Fool! You'll never get to me.";
    return script.play(event, [
      ...before(steps, threat).filter((step) => step.type !== "condition"),
      pick((who) => S.branchOf(steps, cursedSands(who) ? "_DkAxL" : "qu_Dx2").filter((step) => step.type !== "jump")),
      run((who) => state.set(who, "menaBoss", 1)),
      npcSays("Fool! You'll never get to me. Guards protect me."),
      run(sendToughGuy),
    ]);
  }

  /** Another box or window up, or a prompt for an amount or a name. */
  const busy = (player) => player.getPacketSender().hasModalInterface() || player.getPacketSender().hasInputPrompt();

  /** The leader's exit is a second NPC on the same tile (6137), shown by its own varbit while he goes. */
  function toughGuyDied(player) {
    if (!state.advance(player, STAGE.REPORTED, STAGE.TOUGH_GUY_DEAD)) return;
    const near = stay.act(player, { reach: AROUND, boxes: false });
    const leaving = npcWithId(NPC.MENAPHITE_LEADER_LEAVING);
    state.varbit(player, VARBIT.BOSS_VIS2, 1);
    leaving?.forceChat("You haven't seen the last of me!");
    scenes.later(player, TELEPORTS_TICKS, () => {
      leaving?.performGraphic(new core.Graphic(SPOTANIM.TELEPORT, 0, 92));
      leaving?.performAnimation(new core.Animation(SEQ.TELEPORT));
      player.getPacketSender().sendSound(SOUND.TELEPORT, 1, 0);
    });
    scenes.later(player, LEFT_TICKS, () => state.varbit(player, VARBIT.BOSS_VIS2, 0));
    // Only words: whoever has gone, or has another box up by then (a level gained in the fight), goes without them.
    scenes.later(player, AFTERWARDS_TICKS, () => {
      if (!near() || busy(player)) return;
      script.alone(player, NPC.OPERATOR, from(script.variant("meeting-the-leader-after-defeating-the-tough-guy"), "No doubt I haven't seen"));
    });
  }

  // ------------------------------------------------------------------------------------------ The bandits

  const sendChampion = (player) => {
    if (state.getStage(player) === STAGE.TOUGH_GUY_DEAD) send(player, NPC.BANDIT_CHAMPION, "Grrr");
  };

  function banditLeader(event) {
    const { player } = event;
    const stage = state.getStage(player);
    if (stage === STAGE.CHAMPION_DEAD) {
      return script.play(event, [...before(script.variant("finishing-up-talking-to-the-bandit-leader"), "I'll go talk to a villager now"),
        playerSays("I'll go talk to a villager now, just to prove you wrong. Now get out of here before I really get angry with you!")]); // t5104
    }
    if (stage !== STAGE.TOUGH_GUY_DEAD) return false;
    if (state.get(player, "banditBoss")) {
      event.handled = true;
      if (fighting(player)) return true;
      event.npc?.forceChat("Ali, come here!");
      sendChampion(player);
      return true;
    }
    const steps = script.variant("running-the-bandits-out-of-town-talking-to-the-bandit-leader");
    return script.play(event, [...before(steps, "Start packing your bags!"), run((who) => state.set(who, "banditBoss", 1)),
      playerSays("Start packing your bags!"), run(sendChampion), END]);
  }

  function championDied(player, at) {
    if (!state.advance(player, STAGE.TOUGH_GUY_DEAD, STAGE.CHAMPION_DEAD)) return;
    const npc = npcWithId(NPC.BANDIT_LEADER);
    if (stay.swept(player) || !player.getLocation().isWithinDistance(at, AROUND)) return; // killed by a hit that landed after they left
    if (busy(player)) return; // as after the Tough Guy
    script.play({ player, npc, npcId: npc?.getContentId?.(player) ?? NPC.BANDIT_LEADER },
      script.variant("running-the-bandits-out-of-town-upon-defeating-the-bandit-champion"));
  }

  function died(event) {
    const { npc, npcId } = event;
    if (npcId !== NPC.TOUGH_GUY && npcId !== NPC.BANDIT_CHAMPION) return;
    for (const [player, fighter] of fighters) {
      if (fighter !== npc) continue;
      fighters.delete(player);
      player.getPacketSender().clearHintArrow();
      if (npcId === NPC.TOUGH_GUY) toughGuyDied(player);
      else championDied(player, npc.getLocation());
    }
  }

  /** The Wiki: the champion drops an adamant scimitar only to somebody already carrying a willow blackjack. */
  function drops({ player, npcId, context }) {
    if (npcId !== NPC.BANDIT_CHAMPION || !context?.handledItemIds) return;
    const carried = player.getInventory().getAmount(ITEM.WILLOW_BLACKJACK) > 0;
    context.handledItemIds.add(carried ? ITEM.WILLOW_BLACKJACK : ITEM.ADAMANT_SCIMITAR);
  }

  /** The town's thugs and bandits are multis with no combat values of their own: they fight as the form they show. */
  function armGangs() {
    for (const npc of api.getWorld().getNpcs()) {
      const form = GANG_FORMS[npc?.getId?.()];
      if (form) arm(npc, form);
    }
  }
  function arm(npc, form = GANG_FORMS[npc.getId()]) {
    const shown = core.NpcDefinition.forId(form);
    npc.setCombatOverride({ stats: shown.getStats(), maxHit: shown.getMaxHit(), attackSpeed: shown.getAttackSpeed() });
  }

  function register() {
    // A respawn is a new NPC, without the values given to the one that died.
    api.onCustomEvent("npc:added", ({ npc }) => { if (GANG_FORMS[npc?.getId?.()]) arm(npc); });
    api.onServerStartup(armGangs);
    api.onNpcInteraction("Menaphite Leader", { "Talk-to": menaphiteLeader });
    api.onNpcInteraction("Bandit Leader", { "Talk-to": banditLeader });
    api.onNpcDeath(died);
    api.onCustomEvent("npc-drops:context", drops);
    api.onPlayerLogout(({ player }) => dismiss(player));
  }

  return { register, menaphiteLeader, banditLeader, died, drops, dismiss, fighters, arm };
};
