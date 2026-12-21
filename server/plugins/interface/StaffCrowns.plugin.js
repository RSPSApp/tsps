/** The rank crown replaces the base account icon. Plugins can append account badges. */
const path = require("node:path");
const Assets = require("../tools/cache-editor/Assets.CacheEditor.cjs");
const ROOT = path.resolve(__dirname, "../..");
const STAFF_ICONS = new Map([[1, 0], [2, 1], [3, 1], [4, 1]]);
const FIRST_CUSTOM_FRAME = 128;
const MAX_FRAME = 255;
const MAX_ICON_SIZE = 32;
const CONTENT_BUDGET = 65535;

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

function iconDataset(rows) {
  return [{ key: "customModIcons", rows }];
}

function applyChatIcons(api, icons, player) {
  const crowns = crownsFor(api, player);
  const request = { player, icon: null, badges: [] };
  api.emitCustomEvent("account:chat-icon", request);
  const available = (frame) => Number.isInteger(frame) && frame >= 0 &&
    (frame < FIRST_CUSTOM_FRAME || icons.extensionFrames.has(frame));
  const primary = crowns.length ? crowns : available(request.icon) ? [request.icon] : [];
  player.setChatIcons([...new Set([...primary, ...request.badges.filter(available)])]);
}

function login(api, catalog, { player }) {
  const icons = resolveIcons(api, catalog);
  if ((api.core.PlayerRanks || icons.rows.length) && player.getSession?.()) {
    player.getPacketSender().sendContentData("server", iconDataset(icons.rows));
  }
  applyChatIcons(api, icons, player);
}

/** Validate before attaching hooks, so a broken catalog cannot leave a half-working plugin. */
function crownData(api) {
  if (!api.core.PlayerRanks) return [];
  const rows = Assets.customModIcons(ROOT, api.core.PlayerRanks.all());
  if (api.core.encodeContentData("server", iconDataset(rows)).length > CONTENT_BUDGET) {
    throw new Error("Rank crown sprites exceed the client transport budget");
  }
  return rows;
}

function validRow({ frame, width, height, rgba }) {
  if (!Number.isInteger(frame) || frame < FIRST_CUSTOM_FRAME || frame > MAX_FRAME ||
    !Number.isInteger(width) || width < 1 || width > MAX_ICON_SIZE ||
    !Number.isInteger(height) || height < 1 || height > MAX_ICON_SIZE ||
    typeof rgba !== "string") return false;
  const byteLength = width * height * 4;
  if (rgba.length !== Math.ceil(byteLength / 3) * 4) return false;
  const pixels = Buffer.from(rgba, "base64");
  return pixels.length === byteLength && pixels.toString("base64") === rgba;
}

function fits(api, rows) {
  try {
    return api.core.encodeContentData("server", iconDataset(rows)).length <= CONTENT_BUDGET;
  } catch {
    // The packet encoder also rejects lengths that cannot fit on the wire.
    return false;
  }
}

function resolveIcons(api, catalog) {
  if (catalog.icons) return catalog.icons;
  // This is a world catalog. Collect it once after all enabled plugins have registered.
  const request = { rows: [] };
  api.emitCustomEvent("account:custom-chat-icons", request);
  const rows = [...catalog.crowns];
  const occupied = new Set(rows.map(({ frame }) => frame));
  const extensionFrames = new Set();
  for (const row of request.rows) {
    if (!row || !validRow(row) || occupied.has(row.frame)) continue;
    const { frame, width, height, rgba } = row;
    const next = { frame, width, height, rgba };
    if (!fits(api, [...rows, next])) continue;
    rows.push(next);
    occupied.add(frame);
    extensionFrames.add(frame);
  }
  catalog.icons = { rows, extensionFrames };
  return catalog.icons;
}

function refresh(api, catalog, { player }) {
  applyChatIcons(api, resolveIcons(api, catalog), player);
  pushIcons(api, player);
}

module.exports = {
  name: "StaffCrowns",
  description: "Shows rank crowns or account-mode icons before player names.",
  register(api) {
    const catalog = { crowns: crownData(api), icons: null };
    api.onPlayerLogin(login.bind(null, api, catalog));
    api.onCustomEvent("account:refresh-chat-icons", refresh.bind(null, api, catalog));
  },
};
