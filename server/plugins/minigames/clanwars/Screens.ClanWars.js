/** Clan Wars setup, final agreement and portal entry share two groups. A group alone
 * cannot identify the offer a captain or a team member actually clicked. */
const C = require("./Common.ClanWars");
const { gone } = require("../../world/ScopedTalks");

const main = () => C.uid("toplevel_osrs_stretch:mainmodal");

// Windows are not asked about here: player.busy() knows which of them block play.
function available(player) {
  return C.inLobby(player) && !gone(player) && !player.isLeavingWorld?.()
    && player.getDisconnectSource() == null && !player.isLocked() && !player.isNeedsPlacement()
    && !player.getMovementQueue().isMovementBlocked() && player.getStatus() === C.core.PlayerStatus.NONE;
}

// A Challenge can be answered after a walk, and after a look at another window.
// Only what moves or holds the player ends it. The tile and the windows must
// only stay as they were once the panel is open (intact).
function uninterrupted(player) {
  const serial = player.getTeleportSerial();
  const casts = player.getTeleportStarts();
  const forced = player.getForceMovementGeneration();
  const blocks = player.getMovementQueue().getBlockMovementGeneration();
  return () => serial === player.getTeleportSerial() && casts === player.getTeleportStarts()
    && forced === player.getForceMovementGeneration() && blocks === player.getMovementQueue().getBlockMovementGeneration();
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
    writes: sender.getBusyWrites(),
  };
}

function owns(screen) {
  const { player, id, mount, opens } = screen;
  return player.getInterfaceId() === id && player.getInterfaceOpens() === opens
    && (player.getPacketSender().getSubInterfaceAt(main()) ?? null) === mount;
}

function intact(screen) {
  const { player, tile, windows, writes } = screen;
  const sender = player.getPacketSender();
  return owns(screen) && available(player) && tile.equals(player.getLocation())
    && screen.uninterrupted() && windows === sender.getInterruptibleInterfaceOpens() && writes === sender.getBusyWrites();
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
