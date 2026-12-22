/**
 * Secrets of the North's Strange Creature (normal-world recording
 * 226/1694 ticks 7956-8260): the Phantom Muspah's
 * fight (its forms, spikes, clouds, shockwave, prayer shield and corruption) with the creature's
 * own ids and numbers (data `strangeCreature`), played in the quest's private copy of the lair.
 *
 * The quest asks for it with "phantom-muspah:strange-creature":
 * `{ player, area, onDefeated(npc) }`, `area` being its templated copy of the lair's map square.
 * The request gets `npc` and `stop()`. The creature never dies: the hit that would kill it ends
 * the fight and `onDefeated` takes it from there (live turns it into Jhallan).
 */
const Common = require("./Common.PhantomMuspah");
const Fight = require("./Fight.PhantomMuspah");
const Corruption = require("./Corruption.PhantomMuspah");

/** `over` on top of `base`: objects merge, everything else (arrays, nulls) replaces. */
function merge(base, over) {
  if (!over || typeof over !== "object" || Array.isArray(over)) return over;
  const out = { ...base };
  for (const [key, value] of Object.entries(over)) out[key] = merge(base?.[key], value);
  return out;
}

const creatureData = () => merge(Common.data, Common.data.strangeCreature);

class Encounter {
  constructor({ player, area, onDefeated }) {
    this.player = player;
    this.area = area;
    this.onDefeated = onDefeated;
    this.data = creatureData();
    /** Loot.PhantomMuspah: no kill count, loot or respawn. */
    this.quest = true;
    this.fight = null;
    this.ended = false;
    this.overlayOpen = false;
  }

  tile([x, y, z = 0]) {
    return this.area.sourceTile(x, y, z);
  }

  lairTile(location) {
    const source = this.area.toSource(location);
    return [source.getX(), source.getY(), source.getZ()];
  }

  spawnMuspah() {}

  /** The killing blow, with the shield dealt with: the creature stays and the quest takes over. */
  beforeDeath(event, fight) {
    if (fight !== this.fight || this.ended) return false;
    event.preventDeath = true;
    const npc = event.npc;
    npc.setHitpoints(1);
    npc.setUntargetable(true);
    npc.getMovementQueue().reset().setBlockMovement(true);
    npc.getCombat().reset();
    npc.setMobileInteraction(null);
    this.player.getCombat().reset();
    fight.fell();
    fight.spikes.clear();
    fight.stopped = true;
    fight.events = [];
    fight.hideHud();
    this.clearEffects();
    this.onDefeated?.(npc);
    return true;
  }

  clearEffects() {
    Corruption.cure(this.player);
    Common.closeOverlay(this.player);
    this.player.getPacketSender().sendCameraReset();
  }

  /** The player left (died, teleported, escaped or logged out): everything goes. */
  end() {
    if (this.ended) return;
    this.ended = true;
    const fight = this.fight;
    this.fight = null;
    if (!fight) return;
    if (!fight.stopped) {
      fight.spikes.clear();
      fight.stop();
    } else if (fight.muspah?.isRegistered?.()) {
      Common.api.removeNpc(fight.muspah);
    }
    if (this.player.isRegistered?.()) this.clearEffects();
  }
}

function startStrangeCreature(request) {
  if (!request?.player || !request.area) return;
  const encounter = new Encounter(request);
  Fight.start(encounter);
  request.handled = true;
  request.npc = encounter.fight?.muspah ?? null;
  request.stop = () => encounter.end();
}

function attachStrangeCreature(api) {
  api.onCustomEvent("phantom-muspah:strange-creature", startStrangeCreature);
}

module.exports = { attachStrangeCreature, creatureData, Encounter };
