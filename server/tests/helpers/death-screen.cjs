// What the Items Kept on Death screen sends as it opens from the Worn Equipment tab (clientscript 972's arguments).
const OPEN = (387 << 16) | 5;

module.exports = function openDeathScreen(PM, player) {
  // A player the test never ticked is still "just placed", which holds the click for that one tick (WornItemsDelay.js).
  player.setNeedsPlacement?.(false);
  const own = Object.getOwnPropertyDescriptor(player, "getPacketSender");
  const real = player.getPacketSender();
  let args = null;
  const sender = new Proxy(real, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== "function") return value;
      return (...sent) => {
        if (key === "sendInterfaceScript" && sent[0] === 972) args = sent[1];
        const result = value.apply(target, sent);
        return result === real ? sender : result;
      };
    },
  });
  Object.defineProperty(player, "getPacketSender", { configurable: true, value: () => sender });
  try {
    PM.emitInterfaceActionClick({ player, buttonId: OPEN, interfaceId: OPEN, groupId: 387, childId: 5, action: 1, opId: 1, slot: -1, itemId: -1, handled: false });
  } finally {
    if (own) Object.defineProperty(player, "getPacketSender", own);
    else delete player.getPacketSender;
  }
  if (!args) throw new Error("the screen was not sent");
  return { message: args[4], kept: args.slice(6, 10).filter((id) => id > 0) };
};
