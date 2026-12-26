/**
 * Every line, menu and prompt of Recruitment Drive, and the one check they all share.
 *
 * A talk has a chatbox owner of its own (DialogueManager.getOwner, PacketSender.getChatboxOwner). It is over when its box is
 * closed, when another chatbox of any kind takes its place, and when the player is no longer there to go on with it: moved by
 * anything but their own steps, dying, or on the way out with a teleport. Whatever its line, option or box was to do is then
 * not done, and a box that is not the talk's stays as it is and takes its own continue. Looked at on every tick and at every
 * continue. Ours: no public recording continues such a line.
 *
 * Two kinds of talk: the rooms' own (`say`, `ask`, `hold`), and the transcripts of Sir Amik and Sir Tiffy (`listen`,
 * `holdAll`), whose events share `playing` and `startedOn`. What waits for an answer without a chatbox of its own, Ms. Hynn's
 * amount prompt and Sir Ren's lock, is followed in the same way (`awaitAnswer`).
 */
const { died } = require("../../world/Landing");
const RECORDED = require("./data/chatheads.json");

const PAGE = "Recruitment Drive";
const EVENTS = ["line", "menu", "choice", "hook", "action", "condition"].map((name) => `npc-dialogue:${name}`);

/** A line's words without its breaks, as the transcript has it. */
const plain = (text) => String(text).replace(/(\s|<br>)+/g, " ").trim();
/** The recorded lines, by speaker and plain words: { text (with live's breaks), head }. */
const LINES = Object.fromEntries(["player", "npc"].map((speaker) => [speaker,
  new Map(Object.entries(RECORDED[speaker]).map(([text, head]) => [plain(text), { text, head }]))]));

/** The line as live sends it; one no recording shows keeps its words, the default head and the chatbox's own breaks. */
function recorded(speaker, text) {
  return LINES[speaker].get(plain(text)) ?? { text, head: undefined };
}

module.exports = function createTalks(api) {
  const { ActionDialogue, CountdownTask, DialogueChainBuilder, Flag, NpcDialogue, PlayerDialogue, StatementDialogue, Task, TaskManager } = api.core;
  /** The chatbox owners of the rooms' talks. */
  const owners = new WeakSet();
  /** Player -> the rooms' talk that is up. */
  const current = new WeakMap();
  /** Player -> the owner of the rooms' latest talk, up or over. */
  const latest = new WeakMap();
  /** A transcript talk's chatbox owner -> the talk. */
  const scripts = new WeakMap();
  /** A transcript talk's `playing` or `startedOn` -> { serial, owner }. */
  const transcripts = new WeakMap();
  /** Player -> how many of their moves the quest itself made (`carry`). */
  const carried = new WeakMap();

  /** Where something else has put the player so far: the quest's own moves don't count. */
  function mark(player) {
    return (player.getTeleportSerial?.() ?? 0) - (carried.get(player) ?? 0);
  }

  /** Runs `move`, a move of the player that is the quest's own. */
  function carry(player, move) {
    const before = mark(player);
    move();
    carried.set(player, (carried.get(player) ?? 0) + mark(player) - before);
  }

  /** A player who is dead, dying or gone. */
  function gone(player) {
    return died(player) || (player.getHitpoints?.() ?? 1) <= 0 || player.isRegistered?.() === false;
  }

  /** Something else is moving the player, or has on this tick: they are taken away before they land. */
  function forced(player) {
    return player.getForceMovement?.() != null || player.getUpdateFlag?.().flagged(Flag.FORCED_MOVEMENT) === true;
  }

  /**
   * Runs `look` on every tick from the next one until it returns false. One task throughout, so it comes before any that is
   * submitted later: a forced move that starts after it is seen before the task that ends the move.
   */
  function everyTick(look) {
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, {}, false); }
      execute() {
        let on = false;
        try { on = look() !== false; } finally { if (!on) this.stop(); }
      }
    })());
  }

  function lost(player, serial) {
    return gone(player) || player.isTeleportingReturn?.() === true || forced(player) || mark(player) !== serial;
  }

  function named(player, text) {
    return String(text).replace(/\[player name\]/gi, player.getDisplayName?.() ?? player.getUsername());
  }

  // ---- the rooms' talks ------------------------------------------------------------------------

  /** Whether a chatbox that is not the talk's is up. */
  function displaced(player, owner) {
    const sender = player.getPacketSender();
    return sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== owner;
  }

  /** Whether the chat is free for a line that comes by itself: none is up but the rooms' own. */
  function free(player) {
    const sender = player.getPacketSender();
    if (sender.getChatboxGroupId() >= 0) return owners.has(sender.getChatboxOwner());
    return player.getDialogueManager().isActive() !== true || owners.has(player.getDialogueManager().getOwner());
  }

  /** Closes the talk's own chat and dialogue, and nothing that has come in their place. */
  function close(player, owner) {
    const dialogues = player.getDialogueManager();
    player.getPacketSender().closeChatboxFor(owner);
    if (dialogues.getOwner() === owner) dialogues.reset();
  }

  function end(player, talk, then) {
    if (talk.over) return;
    talk.over = true;
    if (current.get(player) === talk) current.delete(player);
    close(player, talk.owner);
    then?.();
  }

  /** A new talk in place of the last one, which goes without a word. */
  function open(player, onGone) {
    const last = current.get(player);
    if (last) last.over = true;
    const talk = { owner: {}, serial: mark(player), over: false, onGone };
    owners.add(talk.owner);
    current.set(player, talk);
    latest.set(player, talk.owner);
    return talk;
  }

  /** Looks at the talk's chat on every tick until it is over. Not the player's own task: a teleport would sweep that away. */
  function watch(player, talk) {
    everyTick(() => {
      if (talk.over) return false;
      const own = player.getPacketSender().getChatboxOwner() === talk.owner;
      if (!own || displaced(player, talk.owner) || lost(player, talk.serial)) end(player, talk, talk.onGone);
      return !talk.over;
    });
  }

  /** The check before each line and at the end; a talk that fails it is over. */
  function goesOn(player, talk) {
    if (talk.over) return false;
    if (!lost(player, talk.serial) && !displaced(player, talk.owner)) return true;
    end(player, talk, talk.onGone);
    return false;
  }

  function entryDialogue(player, entry, index) {
    if (entry.statement !== undefined) return new StatementDialogue(index, named(player, entry.statement));
    const { text, head } = entry.player !== undefined ? recorded("player", entry.player) : recorded("npc", entry.text);
    if (entry.player !== undefined) return new PlayerDialogue(index, named(player, text), head);
    return new NpcDialogue(index, entry.npc, named(player, text), undefined, head);
  }

  /**
   * Lines with a continue: [{ npc, text } | { player: text } | { statement: text }], then `then` once the last is
   * continued. `onGone` runs instead once the talk is over any other way. An entry's `onShow` runs as its line opens.
   */
  function say(player, entries, then, onGone) {
    const talk = open(player, onGone);
    const chain = new DialogueChainBuilder();
    let index = 0;
    entries.forEach((entry, line) => {
      if (line > 0 || typeof entry.onShow === "function") {
        chain.add(new ActionDialogue(index++, { execute: () => {
          if (line > 0 && !goesOn(player, talk)) return;
          entry.onShow?.();
          player.getDialogueManager().advance();
        } }));
      }
      chain.add(entryDialogue(player, entry, index++));
    });
    chain.add(new ActionDialogue(index, { execute: () => {
      if (goesOn(player, talk)) end(player, talk, then);
    } }));
    player.getDialogueManager().startDialogues(chain, talk.owner);
    watch(player, talk);
  }

  /** A menu: label, pick, label, pick, ... A pick does nothing once the talk is over. */
  function ask(player, title, ...pairs) {
    const talk = open(player);
    const guarded = pairs.map((entry) => (typeof entry !== "function" ? entry : () => {
      if (talk.over) return;
      const stale = lost(player, talk.serial);
      end(player, talk, stale ? undefined : entry);
    }));
    player.getPacketSender().withChatboxOwner(talk.owner, () => api.sendMultiChatboxPrompt(player, title, ...guarded));
    watch(player, talk);
  }

  /**
   * Follows something of the quest's that waits for the player's answer without a chatbox of its own: an amount prompt, a window.
   * It is over for good once `isUp` says it is gone, another box, window or prompt has opened since (also one that has closed
   * again), or the player is lost. `close(replaced)` then takes it down if it is still up, and must leave what has come in its
   * place alone. Looked at on every tick, and by the caller as an answer comes: `goesOn`, and `end` once it is answered.
   */
  function awaitAnswer(player, isUp, close) {
    const sender = player.getPacketSender(), serial = mark(player), opens = sender.getInterruptibleInterfaceOpens();
    let over = false;
    const end = () => {
      if (over) return;
      over = true;
      if (isUp()) close(sender.getInterruptibleInterfaceOpens() !== opens);
    };
    const goesOn = () => {
      if (!over && (!isUp() || sender.getInterruptibleInterfaceOpens() !== opens || lost(player, serial))) end();
      return !over;
    };
    everyTick(goesOn);
    return { goesOn, end };
  }

  /** The count prompt "Enter amount:". `then` gets the answer unless the prompt is over first. Returns the way to end it. */
  function askAmount(player, title, then) {
    const sender = player.getPacketSender();
    let prompt;
    const action = { acceptsZero: true, execute: (amount) => {
      if (!prompt.goesOn()) return;
      player.setEnteredAmountAction(null);
      prompt.end();
      then(Number(amount));
    } };
    player.setEnteredAmountAction(action);
    sender.sendEnterAmountPrompt(title);
    prompt = awaitAnswer(player, () => player.getEnteredAmountAction() === action, (replaced) => {
      if (replaced) player.setEnteredAmountAction(null);
      else sender.abortInputPrompt();
    });
    return prompt.end;
  }

  /**
   * One line of an NPC with its continue held back (live's timed lines), up until `release` or the next talk; `onGone` runs once
   * it is over any other way. The player's clicks wait meanwhile (`holding`), until `letGo`. Returns its owner.
   */
  function hold(player, npcId, text, onGone) {
    const talk = open(player, onGone);
    talk.held = true;
    // No dialogue under it: a box opened over it would lose its continue to that.
    player.getDialogueManager().reset();
    player.getPacketSender().withChatboxOwner(talk.owner, () => entryDialogue(player, { npc: npcId, text }, 0).sendHeld(player));
    watch(player, talk);
    return talk.owner;
  }

  /** Whether a held line is on screen that the player's clicks may not close. */
  function holding(player) {
    const talk = current.get(player);
    return talk?.held === true && player.getPacketSender().getChatboxOwner() === talk.owner && !lost(player, talk.serial);
  }

  /** The held line stays up, but a click may close it from now on. */
  function letGo(player) {
    const talk = current.get(player);
    if (talk) talk.held = false;
  }

  /** Closes the rooms' talk that is up, if one is. */
  function release(player) {
    const talk = current.get(player);
    if (talk) end(player, talk);
  }

  /** The owner of the rooms' latest talk, whether it is still up or not. */
  function latestOwner(player) {
    return latest.get(player);
  }

  /**
   * Runs `then` once the quest's own talk of `owner` is no longer up. It is over once its player is taken away or another box is
   * up over it, and only it is closed then.
   */
  function afterChat(player, owner, then) {
    const sender = player.getPacketSender(), dialogues = player.getDialogueManager(), serial = mark(player);
    const look = () => TaskManager.submit(new CountdownTask({}, 1, () => {
      if (player.isRegistered?.() === false) return;
      const up = owner !== undefined && (sender.getChatboxOwner() === owner || dialogues.getOwner() === owner);
      if (up && !lost(player, serial) && !displaced(player, owner)) return look();
      if (owner !== undefined) close(player, owner);
      then();
    }));
    look();
  }

  /**
   * Any continue, before the dialogue itself hears it. A box over one of the quest's talks answers for itself: the talk under it
   * is over there and then, so that the continue is not taken for the talk's and lost.
   */
  function beforeContinue({ player }) {
    const talk = current.get(player);
    if (talk && displaced(player, talk.owner)) end(player, talk, talk.onGone);
    const script = scripts.get(player.getDialogueManager().getOwner());
    if (script && displaced(player, script.owner)) drop(player, script);
    return false;
  }

  // ---- the transcripts of Sir Amik and Sir Tiffy --------------------------------------------------

  /** The talk of a dialogue event, noted with the player's moves so far as its first event comes: that is as it starts. */
  function transcriptOf({ player, playing, startedOn }) {
    const talk = transcripts.get(playing) ?? transcripts.get(startedOn) ?? { serial: mark(player), page: playing?.page };
    for (const key of [playing, startedOn]) if (key) transcripts.set(key, talk);
    return talk;
  }

  const ours = (talk) => talk.page === PAGE;
  const stale = (player, talk) => lost(player, talk.serial) || (talk.owner !== undefined && displaced(player, talk.owner));

  function drop(player, talk) {
    if (talk.owner !== undefined) close(player, talk.owner);
    else player.getDialogueManager().reset();
  }

  /** From the talk's first line on, a look at its chat on every tick until it is over. */
  function watchScript(player, talk) {
    if (talk.owner === undefined) return;
    scripts.set(talk.owner, talk);
    everyTick(() => {
      const up = player.getDialogueManager().getOwner() === talk.owner || player.getPacketSender().getChatboxOwner() === talk.owner;
      if (!up) return false;
      if (!stale(player, talk)) return true;
      drop(player, talk);
      return false;
    });
  }

  /** Whether this event belongs to a talk of the quest that is over; it is ended there. */
  function over(event) {
    if (!event.player) return false;
    const talk = transcriptOf(event);
    if (!ours(talk) || !stale(event.player, talk)) return false;
    event.handled = true;
    event.end = true;
    return true;
  }

  /** Closes the talk of a dialogue event: nothing more of it plays. */
  function finish(event) {
    drop(event.player, transcriptOf(event));
  }

  /** The transcripts' lines with live's breaks and heads. */
  function animate(event) {
    if (event.playing?.page !== PAGE || !event.step) return;
    const { step } = event, words = step.player ?? step.npc ?? step.text;
    // Another quest's handler may have filled in the player's name already (A Kingdom Divided's does, on every page).
    const same = plain(event.text) === plain(named(event.player, words));
    const { text, head } = recorded(typeof step.player === "string" ? "player" : "npc", same ? words : event.text);
    if (head === undefined) return;
    event.expression = head;
    event.boxes = [text];
  }

  /** A line's event comes a few lines early, so its check waits until the line shows and again until it is continued. */
  function guard(event, name) {
    if (!event.player) return;
    const { player } = event, talk = transcriptOf(event);
    if (!ours(talk)) return;
    if (name !== "npc-dialogue:line") {
      if (stale(player, talk)) drop(player, talk);
      return;
    }
    const checked = (then) => () => {
      // Its first line may still have an older box under it, which it takes the place of.
      const first = talk.owner === undefined;
      if (first) talk.owner = player.getDialogueManager().getOwner();
      if (first ? lost(player, talk.serial) : stale(player, talk)) return drop(player, talk);
      if (first) watchScript(player, talk);
      return then?.();
    };
    event.before = checked(event.before);
    event.after = checked(event.after);
  }

  return {
    PAGE, named, mark, carry, gone, forced, lost, free, everyTick, say, ask, askAmount, awaitAnswer, hold, holding, letGo, release, latestOwner, afterChat, finish,
    /** The quest's way to a dialogue event: silent for a talk that is over. */
    listen(name, handler) {
      api.onCustomEvent(name, (event) => {
        if (!over(event)) handler(event);
      });
    },
    /** Registered once, after the quest's own. */
    holdAll() {
      api.onCustomEvent("npc-dialogue:line", animate);
      for (const name of EVENTS) api.onCustomEvent(name, (event) => guard(event, name));
      api.onInterfaceActionClick(beforeContinue);
    },
  };
};
