/**
 * Whether the player is still where a talk or an act of The Feud left them. Ours, as no public recording cuts one short:
 *
 * - a talk ends when they are taken out of it (moved, teleporting or dead): the line, box or menu still up then goes on to
 *   nothing. It goes by where it began and by the player, never by the NPC, who may have left the world. Another chatbox up
 *   in its place, of whatever kind, ends it too, and is left as it is, and so does a window over it: the bank or another main
 *   modal, a creation menu, or a prompt for an amount or a name;
 * - an act of some ticks (hiding, turning the dial, a pocket) ends the same way, and by default when any box or window has
 *   opened since. One held to its tile (`reach` 0) ends with a walk begun, too. Each says so with the check `act` returns.
 */
const { onTheWay, taken } = require("../../world/Landing");
const { PAGE } = require("./Script.TheFeud");

/** A talk begins while the last step of the walk to it is still being made. */
const TALK_REACH = 3;
const MAIN_MODAL = (161 << 16) | 16; // toplevel_osrs_stretch:mainmodal
const CHAT_MODAL = (162 << 16) | 568; // chatbox:chatmodal
const CREATION_MENU = 270; // skillmulti
const CHAT_MENU = 219; // chatmenu
/** Mount types that take the place of what is open; an overlay leaves it. */
const MODAL_TYPES = new Set([0, 3]);
/** Whether something else has the player: a death, a teleport, or a forced movement not landed yet. */
const swept = (player) => taken(player) || player.getForceMovement?.() != null;
const NAMES = ["line", "menu", "choice", "hook", "action", "condition"].map((name) => `npc-dialogue:${name}`);

module.exports = function createStay(api) {
  const { core } = api;
  const { Task, TaskManager } = core;
  /** A talk (the `playing` its events share, or its `startedOn` where they have none) -> { stayed, prompts, owner, cancel, watched, ended }. */
  const talks = new WeakMap();
  /** Player -> the talk `begin` is starting for them; and the one it started last. */
  const starting = new WeakMap(), latest = new WeakMap();

  /** From now on, whether the player is alive, not leaving, moved by nothing and within `reach` tiles of `tile`, in the same copy of the map. */
  function stays(player, reach, tile = player.getLocation()) {
    const moved = onTheWay(player);
    const from = tile.clone();
    const area = player.getPrivateArea?.() ?? null;
    return () => {
      const at = player.getLocation();
      return player.isRegistered?.() !== false && moved() && !swept(player) && (player.getPrivateArea?.() ?? null) === area
        && at.getZ() === from.getZ() && Math.max(Math.abs(at.getX() - from.getX()), Math.abs(at.getY() - from.getY())) <= reach;
    };
  }

  /** The check for an act begun now: `reach` and `tile` as in `stays`, and (`boxes: false` leaves it out) no box or window opened since. */
  function act(player, { reach = 0, tile, boxes = true } = {}) {
    const near = stays(player, reach, tile);
    const stayed = () => near() && (reach > 0 || player.getMovementQueue().size() === 0);
    const sender = player.getPacketSender();
    const opens = sender.getInterruptibleInterfaceOpens();
    return () => stayed() && (!boxes || (sender.getInterruptibleInterfaceOpens() === opens && !sender.hasModalInterface()));
  }

  const ours = ({ playing }) => playing?.page === PAGE;

  /** The answers an amount and a name prompt are waiting to give. */
  const promptsOf = (player) => [player.getEnteredAmountAction?.() ?? null, player.getEnteredSyntaxAction?.() ?? null];
  const newTalk = (player) => ({ stayed: stays(player, TALK_REACH), prompts: promptsOf(player), owner: undefined, cancel: undefined, watched: false, ended: false });

  function talkOf({ player, playing, startedOn }) {
    const key = playing ?? startedOn;
    let talk = talks.get(key);
    if (!talk) talks.set(key, talk = starting.get(player) ?? newTalk(player));
    return talk;
  }

  /** Whether a chatbox that is not the talk's is up; a talk with no owner yet can't tell. */
  function displaced(player, talk) {
    const sender = player.getPacketSender();
    return talk.owner !== undefined && sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== talk.owner;
  }

  /** Whether a prompt has opened since the talk began. */
  const prompted = (player, talk) => promptsOf(player).some((action, n) => action !== null && action !== talk.prompts[n]);

  /** Whether the talk may not go on: also in the very tick something came over it, before `watch` has seen it. */
  const lost = (player, talk) => talk.ended || !talk.stayed() || displaced(player, talk) || prompted(player, talk);

  /** Whether the chatbox has the talk's own box or menu up. */
  const boxUp = (player, talk) => talk.owner !== undefined && player.getPacketSender().getChatboxGroupId() >= 0
    && player.getPacketSender().getChatboxOwner() === talk.owner;

  /**
   * Ends the talk and closes its own chatbox; whatever else is open stays. The playback's `cancel` also stops it for good: after
   * a last box it would otherwise go on to its end, which closes every window.
   */
  function close(player, talk) {
    talk.ended = true;
    if (talk.cancel) return void talk.cancel();
    const dialogues = player.getDialogueManager();
    talk.owner ??= dialogues.getOwner(); // still being started
    if (talk.owner === undefined) return;
    if (dialogues.getOwner() === talk.owner) dialogues.reset();
    player.getPacketSender().closeChatboxFor(talk.owner);
  }

  /** On every tick from its first box on: a talk its player has left, or whose chat another box has taken, is over. */
  function watch(player, talk) {
    const dialogues = player.getDialogueManager();
    talk.owner ??= dialogues.getOwner();
    if (talk.owner === undefined || talk.watched) return;
    talk.watched = true;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        const on = dialogues.getOwner() === talk.owner || boxUp(player, talk);
        if (on && lost(player, talk)) return close(player, talk), this.stop();
        if (!on || player.isRegistered?.() === false) this.stop();
      }
      stop() { talk.watched = false; super.stop(); }
    })());
  }

  function over(event) {
    if (!event.player || !ours(event) || !lost(event.player, talkOf(event))) return false;
    event.handled = true;
    event.end = true;
    return true;
  }

  /** After the units' own handlers: the same check when a line comes up, and when a line or box is continued. */
  function hold(event, name) {
    if (!event.player || !ours(event)) return;
    const { player, before, after } = event;
    const talk = talkOf(event);
    const line = name === "npc-dialogue:line";
    if (over(event) && !line) return void close(player, talk);
    const checked = (then) => () => {
      if (lost(player, talk)) return close(player, talk);
      watch(player, talk);
      return then?.();
    };
    if (line) event.before = checked(before);
    else if (name === "npc-dialogue:menu" || name === "npc-dialogue:action") watch(player, talk);
    if (line || event.kind === "message") event.after = checked(after);
  }

  /** Plays a talk with NpcDialogues' named playback, which has an owner of its own and can be cancelled. */
  function begin(request) {
    const { player } = request, talk = newTalk(player), outer = starting.get(player);
    starting.set(player, talk);
    latest.set(player, talk);
    api.emitCustomEvent("npc-dialogue:start", Object.assign(request, { exact: true, handled: false }));
    if (outer) starting.set(player, outer);
    else starting.delete(player);
    if (!request.handled) return false;
    talk.cancel = request.cancel;
    watch(player, talk);
    return true;
  }

  /** "interface:opened": a window over the talk ends it on the spot, and stays. */
  function windowOpened({ player, groupId, targetUid, type }) {
    const talk = latest.get(player);
    if (!talk || talk.ended || !MODAL_TYPES.has(type)) return;
    if (targetUid === MAIN_MODAL) return void close(player, talk);
    if (targetUid !== CHAT_MODAL || groupId !== CREATION_MENU) return;
    // It is where the talk's box was, which the sender still takes to be there: closing the box takes both away, so the menu
    // is sent again.
    const over = boxUp(player, talk), menu = player.getCreationMenu();
    close(player, talk);
    if (over) player.getPacketSender().sendCreationMenu(menu);
  }

  /**
   * "player:input": a click on the talk's box or menu once the talk is lost goes to nothing, and so does any other box's
   * Continue in that same tick. A click on a menu, or on a dialogue that has taken the talk's place, is theirs.
   */
  function answered(input) {
    const { player, packet } = input;
    if (packet?.type !== "dialogue_continue") return;
    const talk = latest.get(player), dialogues = player.getDialogueManager(), sender = player.getPacketSender();
    if (!talk) return;
    const alone = () => !dialogues.isActive() && sender.getChatboxGroupId() !== CHAT_MENU;
    if (talk.ended) {
      if (talk.clicked === core.World.getProcessCycle() && alone()) input.handled = true;
      return;
    }
    const mine = boxUp(player, talk);
    if (!mine && !talk.watched || !lost(player, talk)) return;
    close(player, talk);
    talk.clicked = core.World.getProcessCycle();
    input.handled = mine || alone();
  }

  /** For a pause in the talk of `event`: whether it is still held open for its player. */
  function going(event) {
    const { player } = event;
    const talk = talkOf(event);
    const dialogues = player.getDialogueManager();
    const owner = dialogues.getOwner();
    talk.owner ??= owner;
    return () => dialogues.isActive() && dialogues.getOwner() === owner && !lost(player, talk);
  }

  return {
    act,
    begin,
    swept,
    going,
    /** The quest's way to a dialogue event: silent for a talk that is over. */
    listen: (name, handler) => api.onCustomEvent(name, (event) => { if (!over(event)) handler(event); }),
    /** Registered once, after every handler of the quest. */
    holdAll() {
      for (const name of NAMES) api.onCustomEvent(name, (event) => hold(event, name));
      api.onCustomEvent("interface:opened", windowOpened);
      api.onCustomEvent("player:input", answered);
    },
  };
};
