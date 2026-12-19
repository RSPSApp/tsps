/**
 * Zanik as the player's follower: an NPC only they see, in the follower slot pets use (varp 447 the NPC, 448 the
 * item it would be: 8887 in her own clothes, 8888 in H.A.M. robes), or waiting in the castle cellar (varbit 2264).
 *
 * Captured: she follows up and down ladders and is put beside a player who has got away from her (recording 1002637:
 * fourteen times, from three to eight tiles behind, never further); a teleport leaves her behind ("You leave Zanik
 * behind.") and she goes back to the cellar. A pet can't be put down while she follows, and none may be out when she
 * joins (the Wiki's "You should pick up your pet thingy"). The worn tab's Call follower brings her from afar and
 * answers "Your follower is already close enough." near (1002637 ticks 3130 and 3354).
 */
const { STAGE, BIT } = require("./Script.DeathToTheDorgeshuun");

const FOLLOWER_NPC_VARP = 447;
const FOLLOWER_ITEM_VARP = 448;
const ZANIK_IN_CELLAR_VARBIT = 2264;
const CURRENT_PET_ATTRIBUTE = "pets:current";
/** Beyond this, or on another floor, she is put back beside the player (the furthest recorded, above). */
const LEASH = 8;
const CLOSE_DISTANCE = 4;
const MESSAGE = {
  LEFT_BEHIND: "You leave Zanik behind.",
  ALREADY: "You already have a follower.",
  CLOSE: "Your follower is already close enough.",
};

function createFollower(api, ctx) {
  const { ItemIdentifiers, Location, NpcIdentifiers } = api.core;
  const FOLLOWER = { id: NpcIdentifiers.ZANIK_7, item: ItemIdentifiers.ZANIK_2 };
  const HAM_FOLLOWER = { id: NpcIdentifiers.ZANIK_8, item: ItemIdentifiers.ZANIK_HAM_ };
  const SHOWDOWN = { id: NpcIdentifiers.ZANIK_10, item: ItemIdentifiers.ZANIK_SHOWDOWN_ };
  const OWN_IDS = new Set([FOLLOWER.id, HAM_FOLLOWER.id, SHOWDOWN.id]);
  const npcs = new Map();

  /** Where Zanik is for this player: "cellar", "follow", "scene" (the quest is showing her itself) or "none". */
  function place(player) {
    const stage = ctx.stage(player);
    if (stage < STAGE.STARTED || stage >= STAGE.COMPLETE) return "none";
    const playing = ctx.stagehand?.get(player);
    if (playing && !playing.withFollower) return "scene";
    if (stage === STAGE.STARTED) return "cellar";
    if (stage >= STAGE.CAUGHT && stage < STAGE.REVIVED) return "none";
    if (ctx.hasBit(player, BIT.CRATE)) return "none";
    // She has stayed in the mill cellar with Sigmund.
    if (stage >= STAGE.MILL || ctx.hasBit(player, BIT.IN_MILL)) return "none";
    return ctx.hasBit(player, BIT.WAITING) ? "cellar" : "follow";
  }

  const form = (player) => {
    const stage = ctx.stage(player);
    return stage >= STAGE.TOUR_DONE && stage < STAGE.CAUGHT ? HAM_FOLLOWER : FOLLOWER;
  };

  function ownsSlot(player) {
    const current = player.getPacketSender().getVarp(FOLLOWER_NPC_VARP) | 0;
    const id = current >>> 16;
    return current === 0 || current === -1 || id === 0 || id === 65535 || OWN_IDS.has(id);
  }

  function sendSlot(player, npc, item) {
    const sender = player.getPacketSender();
    if (!ownsSlot(player)) return;
    const index = npc?.isRegistered?.() ? npc.getIndex?.() ?? npc.index ?? -1 : -1;
    const value = index > 0 ? (npc.getContentId(player) << 16) | index : -1;
    if ((sender.getVarp(FOLLOWER_NPC_VARP) | 0) === value) return;
    // Nothing of hers in the slot, and nothing to put there.
    if (value === -1 && !OWN_IDS.has((sender.getVarp(FOLLOWER_NPC_VARP) | 0) >>> 16)) return;
    sender.sendConfig(FOLLOWER_NPC_VARP, value);
    sender.sendConfig(FOLLOWER_ITEM_VARP, value === -1 ? -1 : item);
  }

  function despawn(player) {
    const npc = npcs.get(player);
    if (npc) {
      npcs.delete(player);
      npc.setFollowing(null);
      api.removeNpc(npc);
    }
    sendSlot(player, null);
  }

  function beside(player) {
    const at = player.getLocation();
    const region = api.core.RegionManager;
    const area = player.getPrivateArea?.() ?? null;
    const open = (player.outterTiles?.() ?? []).filter((tile) => {
      try {
        return !region.blocked(tile, area) && region.canMovestart(tile, at, 1, 1, area);
      } catch {
        return false;
      }
    });
    return open[0] ?? new Location(at.getX(), at.getY(), at.getZ());
  }

  /** `prefer` (x, y, z) when she can stand there beside the player, or else the first free tile round them. */
  function besideTile(player, [x, y, z]) {
    const tile = new Location(x, y, z);
    const region = api.core.RegionManager;
    const area = player.getPrivateArea?.() ?? null;
    try {
      if (!region.blocked(tile, area) && region.canMovestart(tile, player.getLocation(), 1, 1, area)) return tile;
    } catch {
      // Off the loaded map: fall through to any tile round the player.
    }
    return beside(player);
  }

  /** Puts her at the player's side, or on `tile`. */
  function summon(player, tile) {
    const { id, item } = form(player);
    let npc = npcs.get(player);
    const at = tile ?? beside(player);
    if (!npc?.isRegistered()) {
      npc = api.spawnNpc({ id, x: at.getX(), y: at.getY(), z: at.getZ(), wanderRadius: 0, owner: player, ownerOnly: true });
      if (!npc) return null;
      npcs.set(player, npc);
    } else {
      npc.moveTo(at);
    }
    npc.setNpcTransformationId(id);
    npc.setFollowing(player);
    npc.setMobileInteraction(player);
    sendSlot(player, npc, item);
    return npc;
  }

  /** In the store room and the mill cellar the scene's own Zanik is the follower the client shows. */
  function sceneCompanion(player) {
    const playing = ctx.stagehand.get(player);
    const zanik = playing && !playing.hold ? playing.cast.zanik : null;
    return zanik?.isRegistered?.() ? zanik : null;
  }

  /** Brings the world in line with where Zanik should be. Runs every tick for a player on the quest. */
  function sync(player) {
    const where = place(player);
    if (where !== "follow") {
      const companion = where === "scene" ? sceneCompanion(player) : null;
      if (companion && !npcs.has(player)) {
        sendSlot(player, companion, [FOLLOWER, HAM_FOLLOWER, SHOWDOWN].find(({ id }) => id === companion.getContentId(player))?.item ?? -1);
      } else {
        despawn(player);
      }
      return;
    }
    const npc = npcs.get(player);
    const area = player.getPrivateArea?.() ?? null;
    // Not into an instance (or out of one): another activity's copy is no place for her.
    if (area && !npc) return;
    if (npc?.isRegistered() && typeof npc.getPrivateArea === "function" && npc.getPrivateArea() !== area) return;
    if (!ownsSlot(player)) {
      if (npc?.getFollowing() === player) npc.setFollowing(null);
      return;
    }
    if (!npc?.isRegistered()) {
      summon(player);
      return;
    }
    const at = player.getLocation(), here = npc.getLocation();
    const far = here.getZ() !== at.getZ() || Math.max(Math.abs(here.getX() - at.getX()), Math.abs(here.getY() - at.getY())) > LEASH;
    if (far || npc.getFollowing() !== player) summon(player);
    else {
      const { id, item } = form(player);
      if (npc.getContentId(player) !== id) npc.setNpcTransformationId(id);
      sendSlot(player, npc, item);
    }
  }

  function syncCellar(player) {
    player.getPacketSender().sendVarbit(ZANIK_IN_CELLAR_VARBIT, place(player) === "cellar" ? 1 : 0);
  }

  function setWaiting(player, waiting) {
    ctx.setBit(player, BIT.WAITING, waiting);
    syncCellar(player);
    sync(player);
  }

  /** `teleport:landed`: she doesn't come along. */
  function teleported({ player, fromInstance }) {
    const left = npcs.has(player) || fromInstance === true;
    if (!left && !ctx.hasBit(player, BIT.CRATE)) return;
    ctx.mill?.dropCrate(player);
    if (place(player) !== "follow") return;
    player.sendMessage(MESSAGE.LEFT_BEHIND);
    setWaiting(player, true);
  }

  /** `pets:can-drop`: with Zanik following (or carried) there is no room for a pet. */
  function refusePet(event) {
    if (event.message || !event.player) return;
    if (ctx.hasBit(event.player, BIT.CRATE)) event.message = ctx.PET_WITH_CRATE;
    else if (npcs.has(event.player)) event.message = MESSAGE.ALREADY;
  }

  /** `follower:call` (the worn tab's Call follower, from Pets): Zanik comes as a pet would. */
  function call(request) {
    const { player } = request;
    if (request.handled || !player || !npcs.get(player)?.isRegistered?.()) return;
    request.handled = true;
    if (player.getLocation().isWithinDistance(npcs.get(player).getLocation(), CLOSE_DISTANCE)) player.sendMessage(MESSAGE.CLOSE);
    else summon(player);
  }

  /** `movement:follow-blocked`: held behind a wall or someone, she is put beside the player. */
  function blocked({ entity, following }) {
    if (!following?.isPlayer?.() || npcs.get(following) !== entity || place(following) !== "follow") return;
    summon(following);
  }

  return {
    place, sync, syncCellar, setWaiting, despawn, summon, besideTile, teleported, refusePet, call, blocked,
    npc: (player) => npcs.get(player) ?? null,
    isFollowing: (player) => npcs.get(player)?.isRegistered() === true && npcs.get(player).getFollowing() === player,
    hasPet: (player) => player.getAttribute?.(CURRENT_PET_ATTRIBUTE)?.isRegistered?.() === true,
    itemOf: (player) => form(player).item,
    formId: (player) => form(player).id,
  };
}

module.exports = { createFollower };
