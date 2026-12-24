"use strict";

/**
 * Conwenna and Reese, who sing beside Prifddinas' bowls (docs/crystal-singing.md): for half the shards
 * again they sing what the player has the materials for, without the Smithing and Crafting levels (Wiki:
 * Crystal singing). Hearing of the bowl, or asking one of them, puts Sing on both (varbit prif_learnt_crystal_singing).
 *
 * The talks are Transcript:Conwenna and Transcript:Reese; "(Continues with singing dialogue.)" there is
 * the "singing dialogue" part of Conwenna's page, played here by CrystalSinging.plugin.js. rsprox.net 1104
 * (revision 237, Leagues VI, ticks 17627-17647) is Conwenna's whole talk and a song.
 */
const NAMES = ["Conwenna", "Reese"];
/** Their share: on top of a recipe's shards, and of corrupting's price before the weapon's own part. */
const FEE = 0.5;
const ASKED_ATTRIBUTE = "crystal-singing:asked-a-singer";
const SING_VARBIT = "prif_learnt_crystal_singing";
/** The line that puts Sing on them (1104, tick 17634: before the player picks an option). */
const BOWL_LINE = "You might be able to with the help of the crystal bowl";
/** The options that lead to the singing, on either page. */
const ASKS = new Set(["Could you do it for me?", "Yes please."]);

let api = null;
/** open(player, only, singer): CrystalSinging.plugin.js's menu. */
let openMenu = null;

function sendOption(player) {
  if (player.getAttribute(ASKED_ATTRIBUTE) !== true) return;
  player.getPacketSender().sendVarbit(api.core.CacheDefinitions.getVarbitId(SING_VARBIT), 1);
}

const singerOf = (npc, npcId) => {
  const name = api.core.NpcDefinition.forId(npcId)?.getName?.();
  return NAMES.includes(name) ? { name, npcId, npc, fee: FEE } : null;
};

function learn(player) {
  player.setAttribute(ASKED_ATTRIBUTE, true);
  sendOption(player);
}

function onLine(event) {
  if (!String(event.text).startsWith(BOWL_LINE) || !singerOf(event.npc, event.npcId)) return;
  const { before, player } = event;
  event.before = () => {
    before?.();
    learn(player);
  };
}

/** "Could you do it for me?" or "Yes please.": the page stops there, and the singing starts with those words. */
function onChoice(choice) {
  if (!ASKS.has(choice.option) || !choice.pages?.some(({ page }) => NAMES.includes(page))) return;
  const singer = singerOf(choice.npc, choice.npcId);
  if (!singer) return;
  choice.end = true;
  learn(choice.player);
  openMenu(choice.player, null, { ...singer, asked: choice.option });
}

/** The Sing option: straight to what she can sing. */
function onSing({ player, npc }) {
  const singer = singerOf(npc, npc.getContentId?.(player) ?? npc.getId());
  if (!singer) return false;
  openMenu(player, null, singer);
  return true;
}

/** "a crystal helm" (Wiki), "a crystal item" for the eternal teleport crystal (1104); which others have a name of their own is ours. */
function called(name) {
  if (!/^Crystal (helm|body|legs)$/.test(name)) return "a crystal item";
  return `${name === "Crystal legs" ? "some" : "a"} ${name.toLowerCase()}`;
}

const said = (words) => `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;

function bind(pluginApi, open) {
  api = pluginApi;
  openMenu = open;
}

const onLogin = ({ player }) => sendOption(player);

function attach(pluginApi) {
  pluginApi.persistAttribute?.(ASKED_ATTRIBUTE, false);
  pluginApi.onPlayerLogin?.(onLogin);
  pluginApi.onCustomEvent("npc-dialogue:line", onLine);
  pluginApi.onCustomEvent("npc-dialogue:choice", onChoice);
  pluginApi.onNpcsInteraction?.(NAMES, { Sing: onSing });
}

module.exports = { bind, attach, called, said, FEE, NAMES, ASKED_ATTRIBUTE };
