# Client plugin hub

Open **Configuration → Plugin hub** and select **Install** on a plugin card.
Turn it on in Configuration. **All plugins** shows bundled and installed plugins.
**Installed** shows only plugins added from the hub. **Remove** stops the plugin
and removes it from the list while preserving its settings.

**Isometric Camera** changes the view while logged in and restores perspective when
disabled. It retains the `runelite.isometriccamera` preference and `isometriccamera` settings.

**Optimal Quest Guide** opens its panel on manual enable. Its existing
`runelite.guideplugin` preference and `optimal-quest-guide` settings are preserved.
An existing enabled preference downloads the guide at startup. Disabled profiles
download none of its implementation, panel or quest data.

## Packaging and lifecycle

The source and assets come from [tsps-client-plugins](https://github.com/RSPSApp/tsps-client-plugins).
TSPS vendors the reviewed revision in `client/game/plugins/hub-revision.txt`.
The client builds offline from this snapshot. `client/runelite/client/plugins/hub.ts` contains small
listings with descriptors, settings schemas and literal dynamic imports. Keep plugin
implementation imports out of `CORE_PLUGINS` and other eager modules. Webpack produces
content-hashed chunks (for example `plugin-optimal-quest-guide.<hash>.chunk.js`), and
each client build's runtime references its own chunk hashes. The normal client release
packages those chunks with the rest of that release; there is no separate plugin upgrade
or runtime URL supplied by a catalogue.

`PluginManager` downloads on install or when restoring an enabled plugin. On enable it constructs the implementation with the
existing injector, starts it, then registers its events. Engine hooks attach when the
implementation becomes available. Disabling during a download prevents construction
and startup. Disabling a running plugin unregisters events and calls its shutdown.
Re-enabling reuses the downloaded module and instance; browsers cannot unload evaluated
JavaScript from memory. Plugin shutdown must remove its panels, timers and listeners.
Download and startup failures appear in the list with a **Retry** button.

## Updating the reviewed snapshot

In a clean TSPS checkout, fetch the reviewed commit using the repository's approved Git
credentials. Use the full SHA in place of REVISION. Review the diff before committing.

```sh
git fetch https://github.com/RSPSApp/tsps-client-plugins.git REVISION
git restore --source=FETCH_HEAD -- client/game/plugins/isometric client/tests/isometric-camera-plugin.test.ts client/game/plugins/optimalquestguide client/public/optimalquestguide client/tests/optimal-quest-guide-filter.test.ts
git show FETCH_HEAD:catalogue.json > client/game/plugins/hub-catalogue.json
git rev-parse FETCH_HEAD > client/game/plugins/hub-revision.txt
```

Extend the explicit paths for newly reviewed plugins. Add their lazy imports in
`hub.ts`. Only the client release determines which code can execute.

## Relationship to the public hub

The current [RSPSApp/tsps-plugins catalogue](https://github.com/RSPSApp/tsps-plugins)
and [public Plugin Hub](https://rsps.app/plugins/) distribute server plugin ZIPs.
Client contributions go through pull requests in the client plugin repository.
The website does not yet display them. If that catalogue gains client entries, discovery metadata can point to
reviewed listings here; catalogue data must never choose an arbitrary script URL or
send a server ZIP to the browser loader.

## Verification

Run `yarn --cwd client test plugin-hub isometric-camera-plugin runelite-plugin-manager optimal-quest-guide runelite-client-toolbar`,
`yarn --cwd client typecheck` and `yarn --cwd client build`.

In a muted browser, remove the guide and reload. The resource inventory must contain
no `plugin-optimal-quest-guide` script. Install it from **Plugin hub** and check that the script downloads.
Enable it in **Installed** and check that its sidebar button and quest panel appear. Disable it: its sidebar button
and panel disappear. The guide regression test additionally posts game ticks and config
changes after disabling and checks that its view does not change. Loader tests cover
cancelled downloads, rapid toggles, retry, injection and restored preferences.

For release packaging, confirm `asset-manifest.json` lists
`plugin-optimal-quest-guide.<hash>.chunk.js` outside `entrypoints`, and that the guide's
panel text is in that chunk rather than any initial script.
