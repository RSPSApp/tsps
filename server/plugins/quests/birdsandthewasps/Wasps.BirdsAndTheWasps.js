/**
 * The Birds and the Wasps: catching the swarms on Bea's farm. Three swarms of wasps (multinpcs 16475-16477) and three
 * of killer wasps (16478, 16876, 16877) wander the farm; each takes the form its own varbit gives it for the player
 * looking (16841-16846: 0 nothing, 1 a swarm with Catch, 2 furious with Spray). The wasps' are set to 1 by Bea's
 * first cutscene, the killer wasps' by her third (Scenes).
 *
 * As the user's capture TheBirdsAndTheWasps (local 1002658, rev 243) has it (909-989, 1021, 2082-2084):
 * - Catch walks to the swarm and follows it; every tick the player is next to it they throw the net (seq 6606), and a
 *   throw that catches (CATCH_LOW) gets one sting and 1.5 Hunter XP (killer wasps 2.5, Wiki); the second throw after the
 *   swarm stops is doubled (two stings, both XP drops), once a stop (11 of 57 still throws: 934, 939 ... 2065; Wiki
 *   "catch it twice when the swarm stops moving"); a swarm already still when Catch starts never doubles
 *   (2086-2088). The swarm's sound: flySound().
 * - After a while the swarm is enraged: its varbit goes to 2, swarm_buzz_2 (12856), the game's mesbox line and a
 *   message box "The wasps become enraged with you!", and catching stops (observed after 1 to 37 catches). The
 *   enraging throw still catches one sting, and can be the first throw of a Catch (1035, 1045).
 * - Spray (or insect repellent used on the swarm) calms it: the varbit back to 1, tbcu_repellant (1277), the line and
 *   an item box with the repellent, which is kept.
 * - The 50th sting while Bea is waiting for them sets baw_wasps_caught_notification and the player says "Looks like
 *   I've caught enough. I'd best let Bea know.".
 *
 * Wiki (Transcript:The Birds and the Wasps, "Hunting the wasps"; Swarm of wasps): the refusals without a net, without
 * a hat and with a full inventory, and with no repellent to spray; killer wasps need 12 Hunter and both a bee hunter's
 * or beekeeper's hat. Ours: the enrage chance (1 in 16 a catch, a mean near the capture's), what a sting costs a
 * player without a hat (nothing beyond the line), and the level refusal's wording.
 */

const SWARM_APPEAR = 818;
const SWARM_ATTACK = 819;
/** Throws from one swarm sound to the next at the least (rsprox.com 40b873ba: 11 at t2866-2877, 10 at t2888 kept quiet). */
const FLY_SOUND_THROWS = 11;
const ENRAGE_SOUND = 12856;
const SPRAY_SOUND = 1277;
const NET_THROW = 6606;
const ENRAGE_CHANCE = 16;
/**
 * CATCH_LOW = 127 fits one sample at Hunter 1 (50 catches in 100 throws, rsprox.com 40b873ba t2845-2987).
 * Rates at levels 2-99 (CATCH_HIGH = 255) and all killer wasp rates are guesses. The other capture caught
 * on all 114 throws at an unknown level.
 */
const CATCH_LOW = 127;
const CATCH_HIGH = 255;

function createWasps(api, common, guard) {
  const { Animation, ChatType, ItemStatementDialogue, PlayerDialogue, StatementDialogue, Task, TaskManager } = api.core;
  const { STAGE, NPC, ITEM, VARBITS, Skill } = common;
  const Hunter = require("../../skills/hunter/Context.Hunter");
  const sessions = new Map();
  /** The world tick of each player's last net throw. */
  const thrown = new WeakMap();

  /** The swarms: spawn id -> [its state varbit, its catchable form, its furious form, sting, XP, level]. */
  const SWARMS = new Map([
    ...NPC.WASP_SPAWNS.map((id, i) => [id, { varbit: VARBITS.WASP[i], calm: NPC.WASP, furious: NPC.WASP_FURIOUS, sting: ITEM.STING, xp: 1.5, level: 1 }]),
    ...NPC.KILLER_SPAWNS.map((id, i) => [id, { varbit: VARBITS.KILLER[i], calm: NPC.KILLER, furious: NPC.KILLER_FURIOUS, sting: ITEM.KILLER_STING, xp: 2.5, level: 12 }]),
  ]);
  const swarmOf = (npc) => SWARMS.get(npc?.getId?.());
  const formFor = (npc, player) => (typeof npc.getContentId === "function" ? npc.getContentId(player) : npc.getId());

  const spam = (player, text) => player.getPacketSender().sendTypedMessage(ChatType.GAME, text);
  /** The box writes its own line in the chat, once (rsprox.com 40b873ba t2851, t2856). */
  const box = (player, text, itemId = null) => guard.showBox(player,
    itemId === null ? new StatementDialogue(0, text) : new ItemStatementDialogue(0, itemId, text));

  const chebyshev = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));
  const roomFor = (player, itemId) => player.getInventory().getFreeSlots() > 0 || player.getInventory().getAmount(itemId) > 0;

  function stop(player) {
    const session = sessions.get(player);
    if (!session) return;
    sessions.delete(player);
    session.task.stop();
  }

  /** The refusals, in the transcript's order, each a message box (its {{tbox}}); true when the player may catch. */
  function ready(player, swarm) {
    if (!common.wieldsNet(player)) return box(player, "You need to be holding an insect net to catch these wasps."), false;
    if (!common.wearsHat(player)) return box(player, "The wasps sting you in the face. Some sort of protective hat is probably in order."), false;
    if (common.level(player, Skill.HUNTER) < swarm.level) {
      return spam(player, `You need a Hunter level of at least ${swarm.level} to catch these wasps.`), false;
    }
    if (!roomFor(player, swarm.sting)) return box(player, "You need more inventory space to catch these wasps."), false;
    return true;
  }

  function enrage(player, swarm) {
    common.setVar(player, swarm.varbit, 2);
    player.getPacketSender().sendSound(ENRAGE_SOUND, 1, 0);
    const text = "The wasps become enraged with you!";
    // A chat or a window the player has opened over the catching stays: the line alone, then.
    if (guard.free(player)) box(player, text);
    else player.getPacketSender().sendTypedMessage(ChatType.MESBOX, text);
  }

  /** The 50th sting, while Bea waits for them (989). */
  function noticeFifty(player) {
    if (common.stage(player) !== STAGE.WASPS || common.getVar(player, VARBITS.WASPS_CAUGHT) > 0) return false;
    // A chat or a window already open stays: the next sting tells them.
    if (player.getInventory().getAmount(ITEM.STING) < 50 || !guard.free(player)) return false;
    common.setVar(player, VARBITS.WASPS_CAUGHT, 1);
    guard.showBox(player, new PlayerDialogue(0, "Looks like I've caught enough. I'd best let Bea know.", 588));
    return true;
  }

  /** Whether this throw catches. */
  const caught = (player, swarm) => Hunter.chance(player, { npc: swarm.calm, level: swarm.level, low: CATCH_LOW, high: CATCH_HIGH });

  /**
   * The swarm's sound, either of the two: with a Catch's first sting (rsprox.com 40b873ba t2847, t2866, t2982), then with
   * the first one FLY_SOUND_THROWS throws or more after the last sound (t2877, t2889 ... t2941), moving or still.
   */
  function flySound(player, session) {
    if (session.count > 0 && session.sinceSound < FLY_SOUND_THROWS) return;
    player.getPacketSender().sendSound(Math.random() < 0.5 ? SWARM_APPEAR : SWARM_ATTACK, 1, 0);
    session.sinceSound = 0;
  }

  function catchOnce(player, session) {
    const { swarm } = session;
    session.count++;
    player.getInventory().adds(swarm.sting, 1);
    player.getSkillManager().addExperiences(Skill.HUNTER, swarm.xp);
  }

  function tick(player, session) {
    const { npc, swarm } = session;
    if (!npc.isRegistered?.() || !player.isRegistered?.() || formFor(npc, player) !== swarm.calm) return stop(player);
    // Killed, teleporting or moved away: no net is thrown on the way, nor where they land.
    if (!guard.free(player) || player.getTeleportSerial() !== session.serial
      || player.getPacketSender().getInterruptibleInterfaceOpens() !== session.opens) return stop(player);
    // A walk click or another interaction drops the swarm, as for Catching.Hunter's retries.
    if (player.getInteractingMobile?.() !== npc) return stop(player);
    const here = npc.getLocation();
    const moved = session.last ? !session.last.equals(here) : true;
    if (session.last && moved) session.sawMove = true;
    session.still = moved ? 0 : session.still + 1;
    session.last = here.clone();
    player.setPositionToFace(here);
    if (chebyshev(player.getLocation(), here) > 1) {
      api.core.PathFinder.calculateWalkRoute(player, here.getX(), here.getY());
      return;
    }
    if (!ready(player, swarm)) return stop(player);
    // One throw a tick, however often Catch is clicked: live never throws twice in a tick (114 throws, 909-2084).
    const cycle = api.core.World.getProcessCycle();
    if (thrown.get(player) === cycle) return;
    thrown.set(player, cycle);
    player.performAnimation(new Animation(NET_THROW));
    session.sinceSound++;
    if (!caught(player, swarm)) return;
    // An enraging throw still catches its one sting, and may be the first throw (1021, 1035, 1045, 1059, 2075:
    // a sting and its XP, swarm_buzz_2 only).
    if (Math.floor(Math.random() * ENRAGE_CHANCE) === 0) {
      catchOnce(player, session);
      stop(player);
      return enrage(player, swarm);
    }
    flySound(player, session);
    catchOnce(player, session);
    // The second throw after a swarm this Catch saw moving stops is doubled, once a stop (934, 939, ... 2065); a swarm
    // still from the start never doubles (2086-2088).
    if (session.sawMove && session.still === 2 && roomFor(player, swarm.sting)) catchOnce(player, session);
    if (noticeFifty(player)) stop(player);
  }

  /** Catch on a calm swarm. */
  function start(player, npc, swarm) {
    stop(player);
    if (!ready(player, swarm)) return;
    const session = { npc, swarm, opens: player.getPacketSender().getInterruptibleInterfaceOpens(),
      serial: player.getTeleportSerial(), count: 0, sinceSound: 0, last: null, sawMove: false, still: 0, task: null };
    // Not keyed to the player: the interaction that started it resets the player's keyed tasks once its handler
    // returns. tick() ends it when the player's interaction leaves the swarm.
    player.setMobileInteraction?.(npc);
    session.task = new (class extends Task {
      execute() {
        if (sessions.get(player) !== session) return this.stop();
        tick(player, session);
      }
    })(1, session, true);
    sessions.set(player, session);
    TaskManager.submit(session.task);
  }

  function spray(player, npc, swarm) {
    if (formFor(npc, player) !== swarm.furious) return false;
    if (!player.getInventory().contains(ITEM.REPELLENT)) {
      box(player, "You need to have some insect repellent to spray these wasps.");
      return true;
    }
    stop(player);
    common.setVar(player, swarm.varbit, 1);
    player.setPositionToFace(npc.getLocation());
    player.getPacketSender().sendSound(SPRAY_SOUND, 1, 0);
    box(player, "You calm the wasps down a bit by spraying them with insect repellent.", ITEM.REPELLENT);
    return true;
  }

  function npcInteraction(event) {
    const { player, npc } = event;
    const swarm = swarmOf(npc);
    if (!swarm || event.clickType !== 1) return;
    const form = formFor(npc, player);
    if (form === swarm.calm) {
      event.handled = true;
      start(player, npc, swarm);
    } else if (form === swarm.furious) {
      event.handled = true;
      spray(player, npc, swarm);
    }
  }

  function itemOnNpc(event) {
    const npc = event.target ?? event.npc;
    const swarm = swarmOf(npc);
    if (!swarm || event.itemId !== ITEM.REPELLENT) return;
    event.handled = true;
    // On a calm swarm the repellent does nothing and says nothing, and a running Catch goes on (t984-988).
    spray(event.player, npc, swarm);
  }

  function loggedOut({ player }) { stop(player); }

  return { npcInteraction, itemOnNpc, loggedOut, isCatching: (player) => sessions.has(player), SWARMS, ENRAGE_CHANCE };
}

module.exports = { createWasps };
