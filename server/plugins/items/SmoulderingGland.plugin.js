/**
 * Smouldering gland (https://oldschool.runescape.wiki/w/Smouldering_gland), a Tormented Demon drop with a
 * ground-only "Crush". Crushing it removes it and restores Prayer for 80 ticks, as rsprox 1756 shows
 * (ticks 6897-6978, 8249-8329, 8676-8756, 8941-9021, 9118-9198): the click, "You crush the gland, releasing
 * its unholy blessing.", then +8 Prayer every 4 ticks from the 4th, and "The gland's unholy blessing
 * dissipates." 80 ticks after. Teleporting away ends it (Wiki); logout, death and a second crush do too (ours).
 * The Wiki says 10-15 points; the recording's pulses are 8, which is used. The 10-minute ground timer and the
 * Take refusal are the item drop's, not handled here.
 */
const DURATION = 80;
const PERIOD = 4;
const PULSE = 8;
const effects = new WeakMap();
let api = null;

function end(player, dissipated) {
  const effect = effects.get(player);
  if (!effect) return;
  effects.delete(player);
  effect.stop();
  if (dissipated) player.sendMessage("The gland's unholy blessing dissipates.");
}

function crush(event) {
  const { player, groundItem } = event;
  if (event.handled || groundItem.getItem().getId() !== api.core.ItemIdentifiers.SMOULDERING_GLAND) return;
  event.handled = true;
  if (groundItem.isPendingRemoval?.()) return;
  api.core.ItemOnGroundManager.deregister(groundItem);
  end(player, false);
  player.sendMessage("You crush the gland, releasing its unholy blessing.");
  const { Task, TaskManager, Skill } = api.core;
  let ticks = 0;
  const effect = new (class extends Task {
    constructor() { super(1, player, false); }
    execute() {
      ticks++;
      if (ticks % PERIOD === 0 && ticks < DURATION) {
        const skills = player.getSkillManager();
        skills.increaseCurrentLevel(Skill.PRAYER, PULSE, skills.getMaxLevel(Skill.PRAYER));
      }
      if (ticks >= DURATION) end(player, true);
    }
  })();
  effects.set(player, effect);
  TaskManager.submit(effect);
}

module.exports = {
  name: "SmoulderingGland",
  description: "Crushing a Tormented Demon's smouldering gland from the ground restores Prayer for 80 ticks.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.onGroundItemClick(api.core.ItemIdentifiers.SMOULDERING_GLAND, 3, crush);
    api.onCustomEvent("teleport:landed", ({ player }) => end(player, false));
    api.onPlayerLogout(({ player }) => end(player, false));
    api.onPlayerDeath(({ player }) => end(player, false));
  },
};
