const Common = require('./Common.Leviathan');
const { Encounter } = require('./Encounter.Leviathan');
const { own } = require('./Fight.Leviathan');

/**
 * Desert Treasure II's Leviathan. The quest owns the lair, the boss that lies in it (12215) and what
 * the kill does; the fight is this plugin's, with the quest's own numbers (rsprox 1703, ticks
 * 8357-8607: docs/leviathan-normal-evidence.md, "The quest's fight"). It gives no record, time or
 * Combat Achievement.
 * - "leviathan:quest-enter" { player, area, boss }: the boss lies in the lair.
 * - "leviathan:quest-fight" { area }: the brain holds have fallen away and the fight begins.
 */
const encounters = new WeakMap();

class QuestEncounter extends Encounter {
  constructor(player, area, boss) {
    super(player, area);
    this.quest = true;
    this.restingBoss = boss;
    this.spawnTails();
    const { hitpoints, hudTicks } = Common.data.questFight;
    Common.later(hudTicks, () => {
      if (this.ended || this.fight?.over) return;
      Common.api.emitCustomEvent('boss-hud:show', { player, npcId: boss.getId(), current: boss.getHitpoints(), maximum: hitpoints });
    });
  }
  end() {
    if (this.ended) return;
    this.ended = true;
    this.fight?.stop();
    this.tails = [];
    this.player.setNpcViewDistance(this.previousNpcViewDistance);
    Common.api.emitCustomEvent('boss-hud:hide', { player: this.player, npcId: this.restingBoss.getId(), fade: false, afterTicks: 0 });
  }
}

function enter({ player, area, boss }) {
  encounters.get(area)?.end();
  encounters.set(area, new QuestEncounter(player, area, boss));
}
function begin({ area }) { encounters.get(area)?.start(); }
/** However the player goes (the rowboat, a teleport, a death, a logout), the lair closes behind them. */
function closing({ area }) { encounters.get(area)?.end(); }
function died({ npc }) {
  const fight = own(npc);
  if (!fight?.quest || !fight.over) return;
  Common.later(Common.data.rubbleCrumbleTicks, () => { if (!fight.session.ended) fight.hazards.crumble(); });
  // The empty health bar fades out four ticks after the kill and is cleared four later (rsprox 1703, 8606, 8610, 8614).
  Common.later(Common.data.questFight.hudHideTicks, () => {
    if (!fight.session.ended) Common.api.emitCustomEvent('boss-hud:hide', { player: fight.player, npcId: npc.getId() });
  });
}
function attach(api) {
  api.onCustomEvent('leviathan:quest-enter', enter);
  api.onCustomEvent('leviathan:quest-fight', begin);
  api.onCustomEvent('private-area:closing', closing);
  api.onNpcDeath(died);
}
module.exports = { attach, encounterOf: area => encounters.get(area) ?? null };
