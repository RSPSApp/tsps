const { taken } = require("../../world/Landing");
const MODAL_TYPES = new Set([0, 3]);

module.exports = function createTalks() {
  const serial = (player) => player.getTeleportSerial?.();
  /** Dead, gone, teleporting from the cast on, or being carried by a forced movement that has not landed. */
  const leaving = (player) => taken(player) || player.isRegistered?.() === false || player.getForceMovement?.() != null;

  /** The answers an amount or a text prompt is waiting to give. */
  const promptsOf = (player) => [player.getEnteredAmountAction?.() ?? null, player.getEnteredSyntaxAction?.() ?? null];

  /** Whether a window is up that was not when `prompts` were read: a main interface, a creation menu in the chatbox's place, or a prompt. */
  function covered(player, prompts) {
    const sender = player.getPacketSender(), chatbox = sender.getChatboxGroupId();
    return player.getInterfaceId() > 0 || promptsOf(player).some((action, index) => action !== null && action !== prompts[index])
      || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== chatbox && MODAL_TYPES.has(type));
  }

  /** What the player is in the middle of, for something that shows ticks later: whether nothing has taken them, moved them or been opened since. */
  function waiting(player) {
    const from = serial(player), prompts = promptsOf(player);
    return () => !leaving(player) && serial(player) === from && player.getPacketSender().getChatboxGroupId() < 0 && !covered(player, prompts);
  }

  return { waiting };
};
