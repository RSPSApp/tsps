/**
 * Zanik between the dig and the Goblin Village: a follower (varp 447) from the last artefact to the generals' hut, and
 * back at the dig (slice_zanik_at_dig) whenever she is sent away or left behind (rsprox recording AnotherSliceOfHAM.bin,
 * rev 243.1, private: docs/quests/another-slice-of-ham/README.md; bracketed ticks are its).
 *
 * Wiki: teleporting leaves her behind, she returns to the railway, and another follower has to be dismissed first.
 * Ours: how far the player may jump before it counts as a teleport.
 */
const FOLLOWER_ID = 5147; // slice_zanik_follower
const DIG_ID = 5184;
const VARP_FOLLOWER = 447;
const NO_FOLLOWER = 65535;
const VARBIT_AT_DIG = 3557; // slice_zanik_at_dig
const FOLLOWING_ATTRIBUTE = "quest.another_slice_of_ham.zanik-following";
/** Further than this from her and she is brought along (a staircase, the doorway). */
const LEASH = 12;
/** Further than this in one tick and the player has teleported away from her. */
const LEFT_BEHIND = 15;
const VILLAGE = { minX: 2935, maxX: 2980, minY: 3480, maxY: 3530 };
const ABOVE_GROUND_Y = 4000;

const RETURN_ACTION_TEXT = "Zanik returns to the railway";
const FOLLOW_ACTION_TEXT = "Zanik starts following the player.";
const LEAVING_VARIANT = "talking-to-oldak-leaving-goblin-village";

const BREAK_ANIM = 6064;
const ZANIK_BREAK_ANIM = 6084;
const BREAK_SPOTANIM = 1034;
const BREAK_DELAY = 22;
const BREAK_SOUND = 3496; // dorg_artifact_teleport
const FALL_ANIM = 3640;
const FALL_SOUND = 3579; // slice_human_fall
const OLDAK_CALL = "Ah! I was wrong about it all along!";
const VILLAGE_TILE = [2960, 3502, 0];

/** `hooks`: stage(player), STAGE. */
module.exports = function createSliceZanik(api, stage, hooks) {
  const { Animation, Graphic, Location } = api.core;
  const { startTranscript } = require("../QuestRuntime");
  const { onTheWay } = require("../../world/Landing");
  const { STAGE } = hooks;
  const PAGE = "Another Slice of H.A.M.";
  const npcs = new Map();
  /** player -> the tile they stood on last tick, or null when the next jump is her own way of travelling. */
  const lastTiles = new Map();

  function wanted(player) {
    const at = hooks.stage(player);
    return player.getAttribute(FOLLOWING_ATTRIBUTE) === true && at >= STAGE.ARTEFACTS && at <= STAGE.VILLAGE;
  }

  /** At the dig from the start of the quest until the attack, except while she is out with the player. */
  function syncDig(player) {
    const at = hooks.stage(player);
    const there = at >= STAGE.STARTED && at <= STAGE.VILLAGE && !wanted(player);
    player.getPacketSender().sendVarbit(VARBIT_AT_DIG, there ? 1 : 0);
  }

  function slot(player) {
    const value = player.getPacketSender().getVarp(VARP_FOLLOWER) | 0;
    return { id: value >>> 16, index: value & 65535 };
  }

  function slotTaken(player) {
    const { id } = slot(player);
    return id !== 0 && id !== NO_FOLLOWER && id !== FOLLOWER_ID;
  }

  function syncSlot(player) {
    if (slotTaken(player)) return;
    const npc = npcs.get(player);
    const { id, index } = slot(player);
    const value = npc?.isRegistered() ? FOLLOWER_ID : 0;
    if (value !== id && (value || id === FOLLOWER_ID)) player.getPacketSender().sendConfig(VARP_FOLLOWER, (value << 16) | index);
  }

  function despawn(player) {
    const npc = npcs.get(player);
    npcs.delete(player);
    if (npc) {
      npc.setFollowing(null);
      api.removeNpc(npc);
    }
    syncSlot(player);
  }

  function follow(player) {
    if (slotTaken(player)) {
      player.sendMessage("You already have a follower.");
      syncDig(player);
      return false;
    }
    player.setAttribute(FOLLOWING_ATTRIBUTE, true);
    syncDig(player);
    bring(player);
    return true;
  }

  /** Back to the dig, out of the player's company. */
  function sendAway(player) {
    player.setAttribute(FOLLOWING_ATTRIBUTE, false);
    despawn(player);
    syncDig(player);
  }

  function isFollowing(player) {
    return wanted(player) && npcs.get(player)?.isRegistered() === true;
  }

  /** To the player's side, wherever that is now; the jump there is not a teleport away from her. */
  function bring(player) {
    lastTiles.delete(player);
    if (!wanted(player) || player.getPrivateArea?.()) return;
    const at = player.getLocation();
    let npc = npcs.get(player);
    if (!npc?.isRegistered()) {
      npc = api.spawnNpc({ id: FOLLOWER_ID, x: at.getX(), y: at.getY(), z: at.getZ(), wanderRadius: 0, owner: player, ownerOnly: true });
      if (!npc) return;
      npcs.set(player, npc);
    } else if (npc.getLocation().getZ() !== at.getZ() || npc.getLocation().getDistance(at) > LEASH) {
      npc.moveTo(at.clone());
    }
    npc.setFollowing(player);
    npc.setMobileInteraction(player);
    syncSlot(player);
  }

  function inVillage(tile) {
    return tile.getX() >= VILLAGE.minX && tile.getX() <= VILLAGE.maxX && tile.getY() >= VILLAGE.minY && tile.getY() <= VILLAGE.maxY;
  }

  function process(player) {
    if (!wanted(player)) {
      if (npcs.has(player)) despawn(player);
      lastTiles.delete(player);
      return;
    }
    if (player.getPrivateArea?.()) {
      lastTiles.delete(player);
      if (npcs.has(player)) despawn(player);
      return;
    }
    const at = player.getLocation();
    const last = lastTiles.get(player);
    if (last && Math.max(Math.abs(last.getX() - at.getX()), Math.abs(last.getY() - at.getY())) > LEFT_BEHIND) return sendAway(player);
    if (slotTaken(player)) return sendAway(player);
    if (last && inVillage(last) && !inVillage(at) && at.getY() < ABOVE_GROUND_Y) {
      sendAway(player);
      startTranscript(api, player, FOLLOWER_ID, PAGE, LEAVING_VARIANT);
      return;
    }
    const npc = npcs.get(player);
    const here = npc?.getLocation();
    if (!npc?.isRegistered() || npc.getFollowing() !== player || here.getZ() !== at.getZ() || here.getDistance(at) > LEASH) bring(player);
    lastTiles.set(player, at.clone());
  }

  function talk(player, npc, npcId) {
    const at = hooks.stage(player);
    const play = (variant) => startTranscript(api, player, npcId, PAGE, variant, undefined, npc) || undefined;
    if (npcId === DIG_ID) {
      if (at < STAGE.STARTED || at > STAGE.VILLAGE) return false;
      if (at < STAGE.ARTEFACTS) return play("the-archaeological-dig-talking-to-zanik");
      if (at === STAGE.ARTEFACTS) return play("the-goblin-scribe-talking-to-zanik-picking-up-zanik-from-the-railway");
      if (at === STAGE.SCRIBE) return play("the-goblin-scribe-talking-to-zanik-picking-up-zanik-from-the-railway-2");
      return play("talking-to-oldak-getting-zanik-from-the-railway");
    }
    if (npcId !== FOLLOWER_ID || npcs.get(player) !== npc) return false;
    if (at === STAGE.ARTEFACTS) return play("the-goblin-scribe-talking-to-zanik");
    if (at === STAGE.SCRIBE) return play("the-goblin-scribe-talking-to-zanik-2");
    return play(inVillage(player.getLocation()) ? "talking-to-oldak-talking-with-zanik-in-goblin-village" : "talking-to-oldak-talking-to-zanik-in-dorgesh-kaa");
  }

  /** The called branches carry no step ids, so the two moves go by their words. */
  function handleAction(event) {
    const { player, text } = event;
    if (event.pages?.[0]?.page !== PAGE) return;
    if (text === RETURN_ACTION_TEXT) sendAway(player);
    else if (text === FOLLOW_ACTION_TEXT) follow(player);
  }

  /**
   * Both break their spheres [1193] and come out in the Goblin Village [1205], the view back seven ticks after that.
   * The travel runs on its own clock, so a closed chat cannot strand the player half way.
   */
  function travel(player, oldak, arrived) {
    const sender = player.getPacketSender();
    const { Scenes } = stage;
    const between = onTheWay(player);
    let landed = false;
    Scenes.controls(player, true, false);
    for (const [mobile, anim] of [[player, BREAK_ANIM], [npcs.get(player), ZANIK_BREAK_ANIM]]) {
      mobile?.performGraphic(Graphic.delayed(BREAK_SPOTANIM, BREAK_DELAY, 0));
      mobile?.performAnimation(new Animation(anim, mobile === player ? BREAK_DELAY : 0));
    }
    sender.sendSoundEffect(BREAK_SOUND, 1, BREAK_DELAY, 255);
    Scenes.later(player, 3, () => { if (oldak?.isRegistered?.()) oldak.forceChat(OLDAK_CALL); });
    Scenes.later(player, 9, () => { if (between()) Scenes.fade(player, true); });
    Scenes.later(player, 12, () => {
      if (!between()) return;
      landed = true;
      lastTiles.delete(player);
      player.moveTo(new Location(...VILLAGE_TILE));
      bring(player);
    });
    Scenes.later(player, 19, () => {
      Scenes.fade(player, false);
      Scenes.controls(player, false, false);
      if (landed) arrived();
    });
  }

  /** The player's own landing, after Zanik's [1231]. */
  function fall(player) {
    player.performAnimation(new Animation(FALL_ANIM));
    player.getPacketSender().sendSoundEffect(FALL_SOUND, 1, 0, 255);
  }

  function forget(player) {
    const npc = npcs.get(player);
    npcs.delete(player);
    lastTiles.delete(player);
    if (npc) api.removeNpc(npc);
  }

  api.persistAttribute(FOLLOWING_ATTRIBUTE, false);
  api.onCustomEvent("npc-dialogue:action", handleAction);

  return { FOLLOWER_ID, DIG_ID, follow, isFollowing, bring, sendAway, process, talk, travel, fall, forget, syncDig, despawn };
};
