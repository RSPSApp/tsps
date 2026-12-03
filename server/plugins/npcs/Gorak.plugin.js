/**
 * Goraks have no table in the drop dump. The Wiki's "Gorak gem drop table": Big bones always and a
 * roll on the shared gem drop table every kill. ponytail: the fuller first-kill table and the claws
 * after Fairytale II are not rolled. "gorak:gem-dropped" { player } when the roll gave something.
 */
const GORAKS = [1834, 3141];
const BIG_BONES = 532;

let api;

function drop({ player, npcId, drops }) {
  if (!GORAKS.includes(npcId)) return;
  drops.push({ itemId: BIG_BONES, amount: 1 });
  const before = drops.length;
  api.emitCustomEvent("npc-drops:roll-shared", { player, table: "gem", drops });
  if (player && drops.length > before) api.emitCustomEvent("gorak:gem-dropped", { player });
}

module.exports = {
  name: "Gorak",
  description: "Gives Goraks their bones and gem drop table roll.",
  register(pluginApi) {
    api = pluginApi;
    api.onCustomEvent("npc-drops:add", drop);
  },
};
