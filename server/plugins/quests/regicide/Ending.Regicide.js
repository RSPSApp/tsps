/**
 * Regicide: the King's Messenger, Arianwyn on the way back and the two letters.
 *
 * - Arianwyn (stage 13): she appears three tiles behind the player on the road west into Ardougne's castle
 *   (t4686: the player running west at (2588,3297), she at (2591,3297)), walks up beside them and speaks four
 *   ticks after she appeared (t4690). Once her last line is continued she walks east and goes eight tiles on
 *   (t4773-t4781).
 * - Iorwerth's message and the King's message open kings_letter_v2 (463) when read, as Arianwyn's reading
 *   shows Iorwerth's (t4723).
 *
 * Wiki only (not capture-verified): the King's Messenger after Underground Pass (Transcript:Regicide,
 * "Message from the King": he finds the player and hands over the King's message); the two messages' words
 * (Transcript:Iorwerth's message rev 15371632, Transcript:King's message rev 14232786).
 *
 * Wiki (King's Messenger, citing Mod Ash): he comes 4-12 minutes after login once the player is eligible; the same
 * delay is used here after Underground Pass's scroll is closed. Ours (no capture, no Wiki): he walks up and speaks
 * himself (his cache definition has no Talk-to), waiting while another chat is open, and comes again
 * MESSENGER_RETRY ticks after his chat is closed before the letter is handed over; Arianwyn's trigger area
 * (the road from Ardougne's market to the castle, x 2580-2600, y 3290-3305); the King's message's layout in
 * the letter (its signature in red, as the Wiki colours it).
 */
const MESSENGER = 3439;
const MESSENGER_FROM = 3;
const MESSENGER_SPEAKS = 4;
const MESSENGER_RETRY = 50;
/** 4-12 minutes, in ticks. */
const MESSENGER_DELAY = Object.freeze({ MIN: 400, MAX: 1200 });
const messengerDelay = () => MESSENGER_DELAY.MIN + Math.floor(Math.random() * (MESSENGER_DELAY.MAX - MESSENGER_DELAY.MIN + 1));
const ROAD = Object.freeze({ minX: 2580, maxX: 2600, minY: 3290, maxY: 3305, levels: [0] });
const ARIANWYN_BEHIND = 3;
const ARIANWYN_SPEAKS = 4;
const ARIANWYN_LEAVES = 8;
const LETTER = Object.freeze({ INTERFACE: 463, TEXT: 1, SIGNATURE: 2 });
const KINGS_MESSAGE = Object.freeze({
  text: (name) => `Squire ${name}.<br><br>You are needed to serve the Kingdom of Kandarin. The Well of Voyage has been reopened. We must discuss your next commission.`,
  signature: "<col=ff0000>His Majesty, King Lathas</col>",
});

function register(api, common, talk) {
  const { getRegisteredQuests } = require("../QuestRuntime");
  const { STAGE, NPC, ITEM } = common;
  const { Location } = api.core;
  const stage = (player) => common.stage(player);

  // ---- letters --------------------------------------------------------------------------------
  function letter(player, text, signature) {
    const sender = player.getPacketSender();
    sender.sendString(text, (LETTER.INTERFACE << 16) | LETTER.TEXT);
    sender.sendString(signature, (LETTER.INTERFACE << 16) | LETTER.SIGNATURE);
    sender.sendInterface(LETTER.INTERFACE);
  }
  function itemAction(event) {
    const { player, itemId } = event;
    if (!player || (itemId !== ITEM.IORWERTHS_MESSAGE && itemId !== ITEM.KINGS_MESSAGE)) return;
    const option = String(event.option ?? "").toLowerCase();
    if (option && option !== "read") return;
    if (!option && event.clickType !== 1) return;
    event.handled = true;
    if (itemId === ITEM.IORWERTHS_MESSAGE) letter(player, talk.LETTER.text, talk.LETTER.signature);
    else letter(player, KINGS_MESSAGE.text(player.getUsername?.() ?? ""), KINGS_MESSAGE.signature);
  }

  // A scene can outlive its opening line (Escape, reading a letter, a retry).
  // Only the actor that began this watch may end the encounter.
  function watchActor(player, actors, npc, remove) {
    const serial = player.getTeleportSerial();
    const present = () => serial === player.getTeleportSerial() && common.present(player, npc);
    const watch = () => {
      if (actors.get(player) !== npc) return;
      if (!present()) {
        common.guard.retire(player, [npc]);
        return remove({ player });
      }
      common.later(player, 1, watch);
    };
    common.later(player, 1, watch);
    return present;
  }

  // ---- the King's Messenger -------------------------------------------------------------------
  const messengers = new Map();
  const undergroundPassDone = (player) => getRegisteredQuests().find((entry) => entry.key === "underground_pass")?.isComplete?.(player) === true;
  function sendMessenger(player) {
    if (!player || messengers.has(player)) return;
    if (stage(player) !== STAGE.NOT_STARTED || !undergroundPassDone(player)) return;
    // Wiki (Regicide, Changes, 8 December 2016): he no longer comes to some places. Which ones isn't listed; ours
    // are instances, the Wilderness and combat, checked again every MESSENGER_RETRY ticks until the player is clear.
    if (player.getPrivateArea?.() || (player.getWildernessLevel?.() ?? 0) > 0 || player.getCombat?.()?.getAttacker?.() != null) {
      common.later(player, MESSENGER_RETRY, () => sendMessenger(player));
      return;
    }
    const at = player.getLocation();
    const npc = api.spawnNpc({ id: MESSENGER, x: at.getX() + MESSENGER_FROM, y: at.getY(), z: at.getZ(), wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc) return;
    messengers.set(player, npc);
    const present = watchActor(player, messengers, npc, () => {
      removeMessenger({ player });
      common.later(player, MESSENGER_RETRY, () => sendMessenger(player));
    });
    // He has no Talk-to (the cache gives him no ops): he walks up and speaks himself.
    common.walkNpc(npc, [at.getX() + 1, at.getY()]);
    common.later(player, MESSENGER_SPEAKS, () => {
      if (messengers.get(player) !== npc || !present() || stage(player) !== STAGE.NOT_STARTED) return;
      if (!common.guard.clear(player)) {
        // Busy with something else: he waits and tries again.
        common.later(player, MESSENGER_SPEAKS, () => {
          if (messengers.get(player) !== npc) return;
          removeMessenger({ player });
          sendMessenger(player);
        });
        return;
      }
      npc.setPositionToFace?.(player.getLocation());
      talk.play(player, MESSENGER, talk.V.MESSENGER, npc);
      watchMessenger(player, npc);
    });
  }
  /** His chat closed (walked off, another interface) before the letter: he goes, and comes back a little later. */
  function watchMessenger(player, npc) {
    common.later(player, 2, () => {
      if (messengers.get(player) !== npc || stage(player) !== STAGE.NOT_STARTED) return;
      if (common.guard.talking(player)) return watchMessenger(player, npc);
      removeMessenger({ player });
      common.later(player, MESSENGER_RETRY, () => sendMessenger(player));
    });
  }
  function removeMessenger({ player }) {
    const npc = messengers.get(player);
    if (npc?.isRegistered()) api.removeNpc(npc);
    messengers.delete(player);
  }

  // ---- Arianwyn -------------------------------------------------------------------------------
  const arianwyns = new Map();
  const onRoad = (location) => location.getZ() === 0 && location.getX() >= ROAD.minX && location.getX() <= ROAD.maxX
    && location.getY() >= ROAD.minY && location.getY() <= ROAD.maxY;
  function meetArianwyn({ player }) {
    if (!player || stage(player) !== STAGE.SCROLL || arianwyns.has(player)) return;
    // Wiki (Regicide, Trivia): with the message dropped on the way to the castle she doesn't come.
    if (!common.has(player, ITEM.IORWERTHS_MESSAGE)) return;
    const at = player.getLocation();
    const npc = api.spawnNpc({ id: NPC.ARIANWYN, x: at.getX() + ARIANWYN_BEHIND, y: at.getY(), z: at.getZ(), wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc) return;
    arianwyns.set(player, npc);
    const present = watchActor(player, arianwyns, npc, removeArianwyn);
    // t4685-t4690: the player stops where the road check caught them and is held (busy) until she speaks.
    player.getMovementQueue().reset();
    common.run(player, [{ wait: ARIANWYN_SPEAKS }], { busyVarbit: true });
    // t4687-t4688: south-west, then west, beside the player.
    common.walkNpc(npc, [at.getX() + 2, at.getY() - 1], [at.getX() + 1, at.getY() - 1]);
    const speak = () => {
      if (arianwyns.get(player) !== npc) return;
      if (stage(player) !== STAGE.SCROLL || !present() || !onRoad(player.getLocation())
          || !common.has(player, ITEM.IORWERTHS_MESSAGE)) return removeArianwyn({ player });
      if (common.guard.talking(player)) return;
      if (!common.guard.clear(player)) return common.later(player, 1, speak);
      npc.setPositionToFace?.(player.getLocation());
      talk.play(player, NPC.ARIANWYN, talk.V.ARIANWYN, npc);
    };
    common.later(player, ARIANWYN_SPEAKS, speak);
  }
  /** Her chat over (t4772): east along the road from the next tick (t4773), gone at t4781. */
  const leaving = new WeakSet();
  function arianwynDone({ player }) {
    const npc = arianwyns.get(player);
    if (!npc || leaving.has(npc)) return;
    leaving.add(npc);
    const at = npc.getLocation();
    common.walkNpc(npc, [at.getX() + ARIANWYN_LEAVES, at.getY()]);
    common.later(player, ARIANWYN_LEAVES, () => { if (arianwyns.get(player) === npc) removeArianwyn({ player }); });
  }
  function removeArianwyn({ player }) {
    const npc = arianwyns.get(player);
    if (npc?.isRegistered()) api.removeNpc(npc);
    arianwyns.delete(player);
  }

  api.onItemAction(itemAction);
  api.onZoneEnter(ROAD, meetArianwyn);
  // A chat closed early leaves her standing for Talk-to (Talk resumes it); leaving the road (and the few tiles
  // round it where she can stand) ends the scene, so coming back starts it again. Ours: live's answer to an early close is not recorded.
  const AROUND_ROAD = { minX: ROAD.minX - 6, maxX: ROAD.maxX + 6, minY: ROAD.minY - 6, maxY: ROAD.maxY + 6, levels: ROAD.levels };
  api.onZoneExit(AROUND_ROAD, ({ player }) => { if (stage(player) === STAGE.SCROLL) removeArianwyn({ player }); });
  // The message picked up again on the road (a pickup is handled before the item lands, so a tick on).
  api.onGroundItemPickup(({ player, groundItem, groundItemId }) => {
    if ((groundItemId ?? groundItem?.getItem?.()?.getId?.()) !== ITEM.IORWERTHS_MESSAGE || stage(player) !== STAGE.SCROLL) return;
    common.later(player, 1, () => { if (onRoad(player.getLocation())) meetArianwyn({ player }); });
  });
  // Every login starts this long wait, so a logout stops it: left to run, it keeps the Player who left in memory until it ends.
  const waits = new WeakMap();
  function awaitMessenger({ player }) {
    const wait = common.later(player, messengerDelay(), () => sendMessenger(player));
    waits.set(player, [...(waits.get(player) ?? []), wait]);
  }
  api.onPlayerLogin(awaitMessenger);
  api.onCustomEvent("quest:completed-scroll-closed", awaitMessenger);
  api.onPlayerLogout((event) => { waits.get(event.player)?.forEach((wait) => wait.stop()); removeMessenger(event); removeArianwyn(event); });
  api.onCustomEvent("regicide:message-delivered", removeMessenger);
  api.onCustomEvent("regicide:arianwyn-done", arianwynDone);

  return { sendMessenger, meetArianwyn, letter, ROAD, KINGS_MESSAGE };
}

module.exports = { register, ROAD, KINGS_MESSAGE };
