/**
 * Enakhra's Lament: the two boneguards, as rsprox.com 545344dee44043a1aa9cb3153306871d (4101-4278) and
 * 7471478c65284343bc2a59e9b52ddf2f (5087-5372) show them. Ticks below count from the click or the cast.
 *
 * The first falls to Crumble Undead: it dies a tick after the cast, and five ticks later its bones are on the floor and
 * its spirit gives its thanks. What is left of it is climbed over. The second strikes three times while it talks to a
 * player whose Protect from Melee is up, and is freed three ticks after its last words.
 *
 * The player is held through each. One who logs out, dies, is moved away or gets another chat leaves things as they were:
 * the spell can be cast, or the talk had, again. Once the spirit has spoken it is free, and the player too when its line
 * closes. One who climbs is on the other side from the start.
 * Ours: the way back north over the bones.
 */
const { holdSceneClicks } = require("../QuestScenes");
const { died } = require("../../world/Landing.js");
const { chatUp, createSceneChat } = require("./SceneChat.EnakhrasLament");

const BONEGUARD = 3570;
const SPIRIT = { name: "Freed Spirit", head: 590, text: "Thank you, kind adventurer... Now I am free from my imprisonment, I no longer need these bones - take them, please, and bury what you can." };
const SIGH = "The spirit disappears with a soft sigh.";
const SMALL_DEATH = { animation: 3076, glow: 529, sound: 319 };
const LARGE_DEATH = { animation: 3077, glow: 534, sound: 316 };
const BLOW = { animation: 3075, sound: 315 };
const BLOCKED = 12; // the cache's blocked hitsplat
const CLIMB = { animation: 1252, animationDelay: 30, sound: 1953, soundDelay: 70, start: 20, end: 174, ticks: 6 };
const FACING_NORTH = 1024, FACING_SOUTH = 2; // client orientations; a raw 0 is sent as north
/** The second boneguard's lines that come with a blow, by their first words. */
const BLOWS = ["If you value your life", "You should not be here!", "I am impressed"];
/** And the ones that set a varbit (4138 and 4176; 5169 and 5220). */
const HEARD = [["Leave this place", "enakh_player_seen_larger_boneguard"], ["Enakhra keeps me trapped", "enakh_player_helps_akthanakos"]];

/** `onSpiritFreed(player)`, `onWon(player)` (the third blow) and `onAkthanakosFreed(player)` move the quest on. */
function createBoneguards(api, { onSpiritFreed, onWon, onAkthanakosFreed }) {
  const {
    ActionDialogue, Animation, CountdownTask, DialogueChainBuilder, ForceMovement, Graphic, Location, NpcDialogue, TaskManager,
  } = api.core;
  const playing = new Map();
  const varbit = (player, name, value) => player.getPacketSender().sendVarbit(api.core.CacheDefinitions.getVarbitId(name), value);

  /** `seen`: played to its end; otherwise what it has started stops. */
  function end(player, seen = false) {
    const state = playing.get(player);
    if (!state) return;
    playing.delete(player);
    TaskManager.cancelTasks(state);
    state.chat.close();
    if (seen !== true) {
      state.npc?.performAnimation(new Animation(-1));
      if (state.movement && !died(player)) player.performAnimation(new Animation(-1));
    }
    if (state.movement && player.getForceMovement() === state.movement) player.setForceMovement(null);
    // A death lets go of the player itself, at the respawn.
    player.getMovementQueue().reset().setBlockMovement(died(player));
    varbit(player, "busy", 0);
  }

  const leftBehind = (player, state) => died(player) || !player.getLocation().equals(state.at)
    || state.chat.replaced() || (state.spoken && !state.chat.up());

  /** The next tick and those after it, until something ends it: a player who died or was moved away is let go at once. */
  function wait(player, state, tick) {
    TaskManager.submit(new CountdownTask(state, 1, () => {
      if (playing.get(player) !== state) return;
      if (leftBehind(player, state)) return end(player);
      if (tick === 1) varbit(player, "busy", 1);
      state.steps.get(tick)?.(state);
      if (playing.get(player) === state) wait(player, state, tick + 1);
    }));
  }

  /** Holds the player and runs each [tick, step]; the last one ends it, or leaves its last line (`state.spoken`) to. */
  function play(player, steps) {
    if (playing.has(player) || died(player)) return null;
    const state = { at: player.getLocation().clone(), movement: null, npc: null, chat: createSceneChat(player), spoken: false, steps: new Map(steps) };
    playing.set(player, state);
    player.getMovementQueue().reset().setBlockMovement(true);
    wait(player, state, 1);
    return state;
  }

  function show(player, npc, { animation, glow, sound }) {
    npc.performAnimation(new Animation(animation));
    if (glow !== undefined) npc.performGraphic(new Graphic(glow));
    player.getPacketSender().sendSound(sound, 1, 0);
  }

  /** Crumble Undead has struck it. */
  function crumble(player, npc) {
    play(player, [
      [1, (state) => {
        state.npc = npc;
        show(player, npc, SMALL_DEATH);
      }],
      [6, (state) => {
        state.npc = null; // it has gone
        onSpiritFreed(player);
        player.sendMessage(SIGH);
        state.spoken = true;
        state.chat.start(new DialogueChainBuilder()
          .add(new NpcDialogue(0, BONEGUARD, SPIRIT.text, SPIRIT.name, SPIRIT.head))
          .add(new ActionDialogue(1, { execute: () => end(player, true) })));
      }],
    ]);
  }

  function climbOver({ player, npc }) {
    if (chatUp(player)) return; // it has opened on the way here
    const at = player.getLocation();
    const south = at.getY() > npc.getLocation().getY();
    // The tile beyond the bones, from beside them too (7471478c, 5104: from 3103,9309 to 3104,9306).
    const bones = npc.getLocation();
    const to = new Location(bones.getX(), bones.getY() + (south ? -1 : 1), at.getZ());
    const state = play(player, [[CLIMB.ticks, () => end(player, true)]]);
    if (!state) return;
    // They are on the other side with the click; what the client shows is the glide there (545344de 4124, 7471478c 5104).
    player.moveTo(to);
    state.at = to;
    state.movement = new ForceMovement(at.clone(), new Location(to.getX() - at.getX(), to.getY() - at.getY()), CLIMB.start, CLIMB.end,
      south ? FACING_SOUTH : FACING_NORTH, -1);
    player.setForceMovement(state.movement);
    player.performAnimation(new Animation(CLIMB.animation, CLIMB.animationDelay));
    player.getPacketSender().sendSound(CLIMB.sound, 1, CLIMB.soundDelay);
  }

  /** Before one of the second boneguard's lines: the blow that comes with it, blocked by the prayer. */
  function strikeWith({ player, npc, text }) {
    const blow = BLOWS.findIndex((words) => text.startsWith(words)) + 1;
    if (!blow || !npc) return;
    show(player, npc, BLOW);
    player.showHitsplat(0, { mine: BLOCKED, others: BLOCKED });
    varbit(player, "enakh_akthanakos_hits_dodged", blow);
    if (blow === BLOWS.length) onWon(player);
  }

  function heard({ player, text }) {
    for (const [words, name] of HEARD) if (text.startsWith(words)) varbit(player, name, 1);
  }

  /** Its last words are continued. */
  function freeAkthanakos(player, npc) {
    const state = play(player, [[3, () => {
      onAkthanakosFreed(player);
      end(player, true);
    }]]);
    if (!state) return;
    state.npc = npc;
    show(player, npc, LARGE_DEATH);
  }

  holdSceneClicks(api, (player) => playing.has(player), end);
  api.onCustomEvent("player:death-held", ({ player }) => end(player));

  return { crumble, climbOver, strikeWith, heard, freeAkthanakos, isBusy: (player) => playing.has(player), loggedOut: end };
}

module.exports = { createBoneguards };
