/** What is said in a challenge, in the chat box or over someone's head. The words are in the challenge's own data. */
const Common = require("./Common.PeteKayer");

const { data } = Common;

const isOverhead = ([, , where]) => where === "overhead";

/**
 * A talk is lines of [who, text], in the transcript's order: "player", the cache's name of the NPC speaking, or null
 * for a line nobody says. They go in the chat box, and `choice` follows the last one: { options: [[text, chosen]] }. The
 * challenge waits until they are read or clicked away (`listening`). A line marked "overhead" is said over the speaker's
 * head instead: at once if it comes before the others, and once the chat box is closed if it comes after them.
 */
function converse(session, lines, choice = null) {
  const spoken = lines.filter((line) => !isOverhead(line));
  const first = spoken.length > 0 ? lines.indexOf(spoken[0]) : lines.length;
  callOut(session, lines.slice(0, first));
  session.afterwards = lines.slice(first).filter(isOverhead);
  if (spoken.length > 0 || choice) openChatBox(session, spoken, choice);
}

function openChatBox(session, lines, choice) {
  const { CacheDefinitions, DialogueChainBuilder, NpcDialogue, OptionDialogue, PlayerDialogue, StatementDialogue } = Common.core;
  const { player } = session;
  const chain = new DialogueChainBuilder();
  const said = (index, who, text) => {
    if (who === null) return new StatementDialogue(index, text);
    return who === "player" ? new PlayerDialogue(index, text) : new NpcDialogue(index, CacheDefinitions.getNpcId(who), text);
  };
  lines.forEach(([who, text], index) => chain.add(said(index, who, text)));
  if (choice) {
    const executeOption = (option) => {
      player.getPacketSender().sendInterfaceRemoval();
      if (!session.over) choice.options[option - 1]?.[1]();
    };
    chain.add(new OptionDialogue(lines.length, { executeOption }, ...choice.options.map(([text]) => text)));
  }
  session.listening = true;
  player.getDialogueManager().startDialogues(chain);
}

/** Each line over its speaker's head. Two lines of a kind of partner there are two of are said by one each. */
function callOut(session, lines) {
  const silent = [...session.npcs];
  for (const [who, text] of lines) {
    const id = Common.core.CacheDefinitions.getNpcId(who);
    const at = silent.findIndex((npc) => npc.getId() === id);
    if (at >= 0) silent.splice(at, 1)[0].forceChat(text);
  }
}

/** Every tick: what is said once the chat box is closed. */
function closing(session) {
  if (!session.afterwards?.length || listening(session)) return;
  callOut(session, session.afterwards.splice(0));
}

/** Whether the player still has the chat box open; walking off closes it, and that ends the wait as well. */
function listening(session) {
  session.listening = session.listening === true && session.player.getPacketSender().getChatboxGroupId() >= 0;
  return session.listening;
}

/** Asked again, Pete says what there is to do without the greeting or praise it opened with. */
function repeat(session, lines) {
  const [opening, ...rest] = lines;
  const spoken = (rest.length > 0 ? rest : [opening]).filter((line) => !isOverhead(line));
  converse(session, spoken.length > 0 ? spoken : lines);
}

/** What a partner calls out now and then to a player who hasn't stepped up to them. */
function invite(session, partner) {
  if (session.tick % data.invite.everyTicks === 0) partner.forceChat(data.invite.text);
}

module.exports = { closing, converse, listening, repeat, invite };
