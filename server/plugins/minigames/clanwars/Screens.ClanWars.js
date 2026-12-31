/** Clan Wars setup, final agreement and portal entry share two groups. A group alone
 * cannot identify the offer a captain or a team member actually clicked. */
const C = require("./Common.ClanWars");
const { gone } = require("../../world/ScopedTalks");

const main = () => C.uid("toplevel_osrs_stretch:mainmodal");

function available(player) {
  const sender = player.getPacketSender();
  return C.inLobby(player) && !gone(player) && !player.isLeavingWorld?.()
    && player.getDisconnectSource() == null && !player.isLocked() && !player.isNeedsPlacement()
    && !player.getMovementQueue().isMovementBlocked() && player.getStatus() === C.core.PlayerStatus.NONE
    && !sender.isBusyModal() && !player.getEnteredAmountAction() && !player.getEnteredSyntaxAction()
    && !player.getDialogueManager().isActive() && sender.getChatboxGroupId() < 0;
}

// A Challenge can be answered after a walk. Capture interruptions separately
// from the tile, which must only stay fixed once the panel is open.
function uninterrupted(player) {
  const sender = player.getPacketSender();
  const serial = player.getTeleportSerial();
  const casts = player.getTeleportStarts();
  const forced = player.getForceMovementGeneration();
  const blocks = player.getMovementQueue().getBlockMovementGeneration();
  const opens = player.getInterfaceOpens();
  const writes = sender.getBusyWrites();
  return () => serial === player.getTeleportSerial() && casts === player.getTeleportStarts()
    && forced === player.getForceMovementGeneration() && blocks === player.getMovementQueue().getBlockMovementGeneration()
    && opens === player.getInterfaceOpens() && writes === sender.getBusyWrites();
}

function open(player, id) {
  const sender = player.getPacketSender();
  sender.sendInterface(id);
  const mounted = sender.getSubInterfaceAt(main());
  // Logical windows can exist without a rendered component.
  return {
    player, id, mount: mounted?.groupId === id ? mounted : null,
    tile: player.getLocation().clone(), uninterrupted: uninterrupted(player),
    opens: player.getInterfaceOpens(), windows: sender.getInterruptibleInterfaceOpens(),
  };
}

function owns(screen) {
  const { player, id, mount, opens } = screen;
  return player.getInterfaceId() === id && player.getInterfaceOpens() === opens
    && (player.getPacketSender().getSubInterfaceAt(main()) ?? null) === mount;
}

function intact(screen) {
  const { player, tile, windows } = screen;
  return owns(screen) && available(player) && tile.equals(player.getLocation())
    && screen.uninterrupted() && windows === player.getPacketSender().getInterruptibleInterfaceOpens();
}

function consistent({ buttonId, widgetId, groupId, childId }) {
  const packed = buttonId ?? widgetId;
  return packed == null || ((groupId == null || groupId === (packed >>> 16))
    && (childId == null || childId === (packed & 0xffff)));
}

function clicked(screen, event) {
  return event.clickedMount === undefined || event.clickedMount === screen.mount;
}

// A full interface removal would also dismiss a newer prompt, chat or overlay.
function close(screen) {
  if (!screen) return;
  const { player, mount, id, opens } = screen;
  const sender = player.getPacketSender();
  const current = sender.getSubInterfaceAt(main());
  if (mount) sender.closeSubInterfaceMount(mount);
  if (player.getInterfaceId() === id && player.getInterfaceOpens() === opens
      && (!current || current === mount || current.groupId !== id)) player.setInterfaceId(-1);
}

// Play replaces the root. Reissue only the owned panel and keep the original
// movement, busy and teleport checkpoints. A replacement dialogue wins.
function redraw(screen, paint) {
  const { player, id } = screen;
  const sender = player.getPacketSender();
  sender.sendInterface(id);
  screen.mount = sender.getSubInterfaceAt(main()) ?? null;
  screen.windows = sender.getInterruptibleInterfaceOpens();
  paint();
}

module.exports = { available, uninterrupted, open, intact, consistent, clicked, close, redraw };
