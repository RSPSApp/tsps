/** Rank crowns take precedence over account-mode icons. Both login and live rank changes
 * resolve appearance from the rank catalog; permission levels never choose custom crowns. */
const path = require("node:path");
const Assets = require("../tools/cache-editor/Assets.CacheEditor.cjs");
const ROOT = path.resolve(__dirname, "../..");
const STAFF_ICONS = new Map([[1, 0], [2, 1], [3, 1], [4, 1]]);

function crownsFor(api, player) {
  if (api.core.PlayerRanks && player.getRankId) {
    const crown = api.core.PlayerRanks.resolve(player.getRankId()).crown;
    if (crown) return [crown.kind === "sprite" ? Assets.crownFrame(api.core.PlayerRanks.all(), crown.id) : crown.id];
    return [];
  }
  const icon = STAFF_ICONS.get(player.getRights?.().getId?.());
  return icon === undefined ? [] : [icon];
}

function pushIcons(api, player) {
  if (typeof api.core.encodePluginMessage !== "function") return;
  try {
    player.getSession?.()?.sendClientPacket?.(
      api.core.encodePluginMessage("account:chat-icons", {
        chatIcons: [...(player.getChatIcons?.() ?? [])],
      }),
    );
  } catch {
    // Disconnected and bot sessions have no live client to refresh.
  }
}

function applyChatIcons(api, { player }, pushLive = false) {
  const crowns = crownsFor(api, player);
  if (crowns.length) player.setChatIcons(crowns);
  else {
    const request = { player, icon: null };
    api.emitCustomEvent("account:chat-icon", request);
    player.setChatIcons(Number.isInteger(request.icon) ? [request.icon] : []);
  }
  if (pushLive) pushIcons(api, player);
}

function login(api, customModIcons, event) {
  if (api.core.PlayerRanks && event.player.getSession?.()) {
    event.player.getPacketSender().sendContentData("server", [{ key: "customModIcons", rows: customModIcons }]);
  }
  applyChatIcons(api, event);
}

/** Validate before attaching hooks, so a broken catalog cannot leave a half-working plugin. */
function crownData(api) {
  if (!api.core.PlayerRanks) return [];
  const rows = Assets.customModIcons(ROOT, api.core.PlayerRanks.all());
  if (api.core.encodeContentData("server", [{ key: "customModIcons", rows }]).length > 65535) throw new Error("Rank crown sprites exceed the client transport budget");
  return rows;
}

function refresh(api, event) { applyChatIcons(api, event, true); }

module.exports = {
  name: "StaffCrowns",
  description: "Shows rank crowns or account-mode icons before player names.",
  register(api) {
    api.onPlayerLogin(login.bind(null, api, crownData(api)));
    api.onCustomEvent("account:refresh-chat-icons", refresh.bind(null, api));
  },
};
