/** What is said in a challenge, in the chat box or over someone's head. The words are in the challenge's own data. */
const Common = require("./Common.PeteKayer");

const { data } = Common;

/**
 * Lines in the chat box, each [who, text]: "player", or the cache's name of the NPC speaking. `choice` follows the last
 * one: { options: [[text, chosen]] }. The challenge waits until they are read or clicked away (`listening`).
 */
function converse(session, lines, choice = null) {
  const { CacheDefinitions, DialogueChainBuilder, NpcDialogue, OptionDialogue, PlayerDialogue } = Common.core;
  const { player } = session;
  const chain = new DialogueChainBuilder();
  lines.forEach(([who, text], index) => chain.add(who === "player"
    ? new PlayerDialogue(index, text)
    : new NpcDialogue(index, CacheDefinitions.getNpcId(who), text)));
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

/** Whether the player still has the chat box open; walking off closes it, and that ends the wait as well. */
function listening(session) {
  session.listening = session.listening === true && session.player.getPacketSender().getChatboxGroupId() >= 0;
  return session.listening;
}

/** Asked again, Pete says what there is to do without the greeting or praise it opened with. */
function repeat(session, lines) {
  converse(session, lines.length > 1 ? lines.slice(1) : lines);
}

/** What a partner calls out now and then to a player who hasn't stepped up to them. */
function invite(session, partner) {
  if (session.tick % data.invite.everyTicks === 0) partner.forceChat(data.invite.text);
}

module.exports = { converse, listening, repeat, invite };
