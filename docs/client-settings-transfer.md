# Exporting and importing client settings

Plugin and client options under `rl.config.*` live in the browser's `localStorage`, which is
scoped to one page origin. Opening the same world at `localhost`, `127.0.0.1`, a LAN or
Tailscale address, the Android app or the desktop wrapper is a different origin with a different
store, so settings appear to reset.

The client can move those settings between origins and devices as a JSON file:

1. Open the plugin hub and choose **RSPS.app → Import / export settings** (the link under the
   client settings row).
2. **Prepare export**, then **Copy** or **Download**. The text area also allows copying by hand.
3. On the other origin/device, log out, open the same view, paste the text or **Load file**,
   then **Import**. Import is available on the login screen and reloads the client. Export
   remains available while playing.

This is the manual alternative to an account-wide sync: nothing is uploaded, and the user
chooses when the file moves.

## What the file contains

- Every stored `rl.config.<group>.<key>` value: plugin options, plugin on/off keys and the
  client's own settings.
- It includes display and quality settings (`gpu`, `hd`, `performance`, camera, layout) and may
  include personal plugin text such as notes. Treat the file like a settings backup and do not
  share it.
- It includes Menu Entry Swapper's swaps from `osrs.plugin.menu_swapper.v1` under `stores`;
  that plugin keeps its live data outside `rl.config.*`.
- It excludes the local `migrated.*` flags (they record one-shot migrations), `rsprofile.*`
  account-tracking keys inside each plugin group (for example `xpTracker.rsprofile.alice.state`
  and `runenergy.rsprofile.alice.ringOfEnduranceCharges`), and `secret` config
  items (for example an API token), which stay in the browser that owns them.

The JSON shape is:

```json
{
  "format": "tsps-client-settings",
  "version": 1,
  "exportedAt": "2026-12-01T12:00:00.000Z",
  "entries": [
    { "group": "xpglobes", "key": "Orb size", "value": "55" },
    { "group": "runelite", "key": "xpglobesplugin", "value": "true" }
  ],
  "stores": [
    { "key": "osrs.plugin.menu_swapper.v1", "value": "{\"swaps\":{}}" }
  ]
}
```

Import is a merge: every value in the file replaces the matching local value through
`ConfigManager.setConfiguration`, then the client reloads. Import is refused while logged in,
connecting or reconnecting, before any settings are written. The reload is deliberate: Inventory
Setups, Loot Tracker, tile packs and Menu Entry Swapper parse their data once in their
constructors, so a running plugin would otherwise save its stale in-memory copy over the
imported data. Local settings the file does not mention stay as they are. If storage is full,
the importer restores everything it had written and reports that nothing was imported. It
refuses malformed files, unknown versions, more than 4096 entries, values over 1 MiB and files
over 4 MiB.

## Relationship to the game's own settings

Native game settings already follow the character: audio varps (`PlayerSave.audioSettings`),
the native All Settings values (`settings:values`), native keybinds (`keybind_<varbit>`), the
gameframe layout and the native XP drops setup are saved in the player save and restored at
login. This transfer only covers the RuneLite-shaped `rl.config.*` layer, which previously had
no save path. It does not duplicate or replace the native settings.

## Tests

- `client/tests/config-transfer.test.ts`: export/import round-trip, dotted key names, merge
  behaviour, `migrated.*`/`rsprofile.*`/`secret` exclusion, Menu Entry Swapper's store,
  `ConfigChanged`, empty files, a full-storage rollback and every validation limit.
- `client/tests/settings-transfer-view.test.ts`: the view prepares an export, imports it over
  changed local settings and triggers the reload; live, loading and reconnecting states block
  writes, including a state change while confirming.
