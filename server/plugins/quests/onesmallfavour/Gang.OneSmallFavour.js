/**
 * Hammerspike's gang (stage 210 to 225). From the capture (t7110-7224): after Hammerspike changes his mind the chat
 * closes; talking to him again plays "My men are going to deal with you!", and on its continue he calls
 * "Attack!" (overhead, and "Hammerspike : Attack!" in the chat) and the three gang members (1354-1356) shout
 * "Rahhhhh!" and attack. Each gang member killed moves the stage on by five: 215, 220, 225.
 */
module.exports = function attachGang(api, osf) {
  const { STAGE, NPC, state } = osf;
  const { World } = api.core;

  const CALL_RANGE = 12; // the gang stands within a few tiles of Hammerspike in his cellar
  const KILL_STAGES = [STAGE.GANG, STAGE.GANG_ONE, STAGE.GANG_TWO, STAGE.GANG_THREE];

  function near(npc, location, range) {
    const at = npc.getLocation();
    return at.getZ() === location.getZ() && Math.abs(at.getX() - location.getX()) <= range && Math.abs(at.getY() - location.getY()) <= range;
  }

  function callGang(player, hammerspike) {
    const centre = hammerspike?.getLocation?.() ?? player.getLocation();
    player.sendMessage("Hammerspike : Attack!");
    hammerspike?.forceChat?.("Attack!");
    for (const npc of World.getNpcs()) {
      if (!npc || !NPC.GANG.has(npc.getId?.()) || npc.getHitpoints?.() <= 0 || !near(npc, centre, CALL_RANGE)) continue;
      npc.forceChat("Rahhhhh!");
      npc.getCombat().attack(player);
    }
  }

  /** t2807: the nearest gang member laughs overhead as Hammerspike sends the player to Sanfew. */
  function gangLaugh(player, hammerspike) {
    const centre = hammerspike?.getLocation?.() ?? player.getLocation();
    let nearest = null;
    let best = CALL_RANGE + 1;
    for (const npc of World.getNpcs()) {
      if (!npc || !NPC.GANG.has(npc.getId?.()) || npc.getHitpoints?.() <= 0 || !near(npc, centre, CALL_RANGE)) continue;
      const at = npc.getLocation();
      const distance = Math.max(Math.abs(at.getX() - centre.getX()), Math.abs(at.getY() - centre.getY()));
      if (distance < best) { nearest = npc; best = distance; }
    }
    nearest?.forceChat("Ha ha ha ha! Good one boss, I can't believe he fell for that!");
  }

  function onAction(event) {
    if (event.stepId !== "arZXz9") return;
    const { player } = event;
    event.handled = true;
    const stage = state.getStage(player);
    if (stage < STAGE.GANG || stage >= STAGE.GANG_THREE) return;
    callGang(player, event.npc ?? null);
  }

  /** The members (1354-1356) this player has killed for the quest: each counts once, so a respawn adds nothing. */
  const KILLED = "one-small-favour:gang-killed";
  api.persistAttribute(KILLED, []);

  function onNpcDeath(event) {
    const player = event?.killer?.isPlayer?.() ? event.killer : null;
    const id = event?.npc?.getId?.();
    if (!player || !NPC.GANG.has(id)) return;
    const stage = state.getStage(player);
    const index = KILL_STAGES.indexOf(stage);
    if (index < 0 || index >= KILL_STAGES.length - 1) return;
    const killed = stage === STAGE.GANG ? [] : (player.getAttribute(KILLED) ?? []);
    if (killed.includes(id)) return;
    player.setAttribute(KILLED, [...killed, id]);
    state.advance(player, stage, KILL_STAGES[index + 1]);
  }

  api.onNpcDeath(onNpcDeath);
  osf.chain("onAction", onAction);
  Object.assign(osf, { callGang, gangLaugh });
};
