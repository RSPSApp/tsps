/** Clan Wars setup, final agreement and portal entry share two groups. A group alone
 * cannot identify the offer a captain or a team member actually clicked. */
const C = require("./Common.ClanWars");
const { gone } = require("../../world/ScopedTalks");

const main = () => C.uid("toplevel_osrs_stretch:mainmodal");

// Windows are not asked about here: player.busy() knows which of them block play. Nor is a movement
// hold: swinging a bullroarer or reading a dossier keeps the player still without taking them away.
function available(player) {
  return C.inLobby(player) && !gone(player) && !player.isLeavingWorld?.()
    && player.getDisconnectSource() == null && !player.isTeleportingReturn() && !player.isNeedsPlacement()
    && player.getStatus() === C.core.PlayerStatus.NONE;
}

// A Challenge can be answered after a walk, and after a look at another window.
// Only what moves the player ends it. The tile and the panel itself must only
// stay as they were once the panel is open (intact).
function uninterrupted(player) {
  const serial = player.getTeleportSerial();
  const casts = player.getTeleportStarts();
  const forced = player.getForceMovementGeneration();
  return () => serial === player.getTeleportSerial() && casts === player.getTeleportStarts()
    && forced === player.getForceMovementGeneration();
}

function open(player, id) {
  const sender = player.getPacketSender();
  sender.sendInterface(id);
  const mounted = sender.getSubInterfaceAt(main());
  // Logical windows can exist without a rendered component.
  return {
    player, id, mount: mounted?.groupId === id ? mounted : null,
    tile: player.getLocation().clone(), uninterrupted: uninterrupted(player),
    opens: player.getInterfaceOpens(),
  };
}

function owns(screen) {
  const { player, id, mount, opens } = screen;
  return player.getInterfaceId() === id && player.getInterfaceOpens() === opens
    && (player.getPacketSender().getSubInterfaceAt(main()) ?? null) === mount;
}

// A box or a prompt in the chat (a prayer above the player's level, say) leaves the panel standing.
function intact(screen) {
  const { player, tile } = screen;
  return owns(screen) && available(player) && tile.equals(player.getLocation()) && screen.uninterrupted();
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
// movement and teleport checkpoints. A replacement dialogue wins.
function redraw(screen, paint) {
  const { player, id } = screen;
  const sender = player.getPacketSender();
  sender.sendInterface(id);
  screen.mount = sender.getSubInterfaceAt(main()) ?? null;
  paint();
}

module.exports = { available, uninterrupted, open, intact, consistent, clicked, close, redraw };
