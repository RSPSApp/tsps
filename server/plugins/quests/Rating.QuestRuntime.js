/**
 * The box beside a quest's completion scroll that asks to rate the quest from 0 to 5 (interface 983, quest_rating).
 *
 * All 73 recordings of a finished quest's scroll that rsprox.com has on revision 243, of 56 quests and miniquests, open it
 * on the scroll's tick, with the quest's name and varp 6239 set to its row in the cache's quest table (Client of Kourend:
 * 580bbfa57c3c4f9ab8a3d97b3b2c87d4 tick 17271). The scroll of a Recipe for Disaster rescue, no quest of its own, doesn't
 * (6b502198734e43458c1b37e78a9d117d tick 1840). The box and the scroll close together, by either's Close button
 * (ec0ac4a8dcc448f7881f9295ec3c5f49 tick 5024) or by walking away.
 *
 * "Don't ask me this again" is All Settings' "Show quest rating prompts" (505). The client redraws the tick itself.
 * A number closes both too: the cache's client script does it (3738). Ours: the server keeps no rating.
 */
const { questMetadata } = require("./QuestList.QuestRuntime");

const RATING_GROUP = 983;
const uid = (child) => (RATING_GROUP << 16) | child;
const TITLE = uid(2);
const RATINGS = [5, 6, 7, 8, 9, 10].map(uid); // 0 to 5
const DONT_ASK = uid(11);
/** The numbers and Close: QuestRuntime.js closes the scroll with the box. */
const RATING_BUTTONS = [uid(14), ...RATINGS];
const CURRENT_QUEST_VARP = 6239; // quest_rating_current_quest
/** The settings.json row, and its varbit: 1 is off. */
const SETTING = { id: 505, varbit: 16774 };

const isOff = (player) => player.getPacketSender().getVarbit?.(SETTING.varbit) === 1;

/** Opens the box for the quest whose scroll was just opened, unless the player turned it off; whether it did. */
function openRating(player, quest, cache) {
  const row = questMetadata(quest, cache);
  if (!row || isOff(player)) return false;
  const packets = player.getPacketSender();
  packets.sendConfig(CURRENT_QUEST_VARP, row.rowId);
  packets.sendChatboxInterface(RATING_GROUP);
  packets.sendString(row.displayname[0], TITLE);
  return true;
}

function toggleSetting(api, { player }) {
  if (player.getPacketSender().getChatboxGroupId() !== RATING_GROUP) return;
  api.emitCustomEvent("settings:set", { player, settingId: SETTING.id, value: isOff(player) ? 0 : 1 });
}

function registerRating(api) {
  api.onInterfaceActionButton([DONT_ASK], toggleSetting.bind(null, api));
}

module.exports = { openRating, registerRating, RATING_BUTTONS, RATING_GROUP };
