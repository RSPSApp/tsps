/**
 * Mobile hotkeys (osm_hotkeys, 892): five assignable buttons on the left of the mobile gameframe.
 * The cache draws and edits them. Login sends the packed varps the scripts read; the client
 * transmits those varps when a script writes a varbit, and this plugin saves them.
 *
 * Live desktop login still sends the same varps (guest-352 tick 0: VarpSmall 3053=2; VarpLarge
 * 4504=56725590, 4505=354715094, 4506=19170776, 4507=405073990). Those packed values are the
 * defaults until a player changes them. Desktop never mounts 892.
 *
 * Packed bits (cache varbits):
 * - 4504: osm_hotkey_0-4 (11534-11538), loadout viewed (11539)
 * - 4505-4507: loadouts 1-3 (11540-11554); 4507 also accordion lock (11555) and tap-to-drop (16111)
 * - 3053: Friend Login/Logout (12274), hide hotkeys (11557), left-side panels (11558), empty slots (11559)
 *
 * Cache script 7413 handles Show/Hide, loadout swap and lock in the client. Customise (op 2)
 * returns without opening anything; 892:16 transmits op 2, so the server opens hotkey_settings_new
 * (891) and runs hotkey_settings_new_init (2095). 891 has no cache onLoad. Assignment drags
 * (5246) write varbits in the client. Left-side panels follow varbit 11558: layout scripts 916
 * and 7418 call 919. Portrait left-handed layout is a different client path.
 *
 * No mobile capture of 892/601/891 was found. Customise opens 891. Some drag-assigns write a
 * removable slot. Clear slot, Make active and Clear loadout still do nothing. Controls >
 * Hotkey settings and long-press expand are Wiki paths whose cache opener is still unproven.
 */
const VARPS_ATTRIBUTE = "hotkeys:varps";
const HOTKEY_VARPS = [3053, 4504, 4505, 4506, 4507];
/** Live login defaults from guest-352 tick 0, packed as the cache varbits read them. */
const DEFAULT_VARPS = {
  3053: 2,
  4504: 56725590,
  4505: 354715094,
  4506: 19170776,
  4507: 405073990,
};
const MASTER_TOGGLE = "osm_hotkeys:master_toggle";
const HOTKEY_SETTINGS = "hotkey_settings_new";
const HOTKEY_SETTINGS_INIT = 2095;
const CUSTOMISE_OP = 2;

let cache;
let mobileAttribute;
let masterToggleId;
let hotkeySettingsId;

function attachCore(api) {
  cache = api.core.CacheDefinitions;
  mobileAttribute = api.core.MOBILE_CLIENT_ATTRIBUTE;
  masterToggleId = cache.getComponentId(MASTER_TOGGLE);
  hotkeySettingsId = cache.getInterfaceId(HOTKEY_SETTINGS);
  if (masterToggleId == null) throw new Error(`Hotkeys: the cache has no component ${MASTER_TOGGLE}`);
  if (hotkeySettingsId == null) throw new Error(`Hotkeys: the cache has no interface ${HOTKEY_SETTINGS}`);
}

function savedVarps(player) {
  const saved = player.getAttribute(VARPS_ATTRIBUTE);
  return saved && typeof saved === "object" ? saved : {};
}

function restoreHotkeys({ player }) {
  const saved = savedVarps(player);
  const sender = player.getPacketSender();
  for (const varp of HOTKEY_VARPS) {
    const value = Number.isInteger(saved[varp]) ? saved[varp] : DEFAULT_VARPS[varp];
    sender.sendConfig(varp, value);
  }
}

function saveTransmittedHotkeys(transmission) {
  const { player, varpId, value } = transmission;
  if (!player || !HOTKEY_VARPS.includes(varpId) || !Number.isInteger(value)) return;
  player.getPacketSender().noteClientVarp(varpId, value);
  player.setAttribute(VARPS_ATTRIBUTE, { ...savedVarps(player), [varpId]: value });
}

function clickCustomise(event) {
  if (event.handled || event.buttonId !== masterToggleId) return;
  if ((event.opId ?? event.action) !== CUSTOMISE_OP) return;
  if (event.player.getAttribute(mobileAttribute) !== true) return;
  event.handled = true;
  const sender = event.player.getPacketSender();
  sender.sendInterface(hotkeySettingsId);
  sender.sendClientScript(HOTKEY_SETTINGS_INIT);
}

module.exports = {
  name: "Hotkeys",
  description: "Mobile hotkey bar assignments, loadouts and Hotkey Settings varps, saved from the varps the cache scripts write. Customise opens Hotkey Settings; Clear slot, Make active and Clear loadout are still unfinished.",
  VARPS_ATTRIBUTE,
  HOTKEY_VARPS,
  DEFAULT_VARPS,
  restoreHotkeys,
  saveTransmittedHotkeys,
  clickCustomise,
  register(api) {
    attachCore(api);
    api.persistAttribute(VARPS_ATTRIBUTE, null);
    api.onPlayerLogin(restoreHotkeys);
    api.onCustomEvent("player:bootstrap-complete", restoreHotkeys);
    api.onCustomEvent("player:varp-transmit", saveTransmittedHotkeys);
    api.onInterfaceActionClick(clickCustomise);
  },
};
