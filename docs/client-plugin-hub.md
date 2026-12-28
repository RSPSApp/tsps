# Client plugin hub

The hub starts with twelve installed plugins. Gameframe 317, Ground Markers, NPC Indicators and Clue Scroll
start enabled. 117 HD, Menu Entry Swapper, GPU, Tile Indicators, Ground Items, Anti-Drag, Entity Hider
and Idle Notifier start disabled. Gameframe 317 only draws when the desktop layout
requests it, including a host selection of `317-fixed` or `317-resizable`. Mobile stays
on the standard gameframe.

Installation alone does not download a default plugin's implementation. An enabled
plugin loads at startup. Opening settings can also load a disabled plugin's code.
117 HD requires a reload on first enable to initialise the graphics pipelines.

The hub reads `rl.config.pluginHub.*` first, then falls back to a saved switch under
`rl.config.runelite.*`. An old on or off switch keeps the plugin installed with that
state. New choices write only to the hub. Removing a plugin stores `removed` so
neither an earlier switch nor a default can restore it on refresh.

The two tabs at the top of **Configuration** are **All plugins** (core and installed)
and **Plugin hub** (the full catalogue). Select **…** in an empty search box to
fill it with a category. **All plugins** suggests categories in your current list.
**Plugin hub** suggests categories across the catalogue. Edit the text or clear it
with **×**. Select **Install** in the hub, then enable the plugin in **All plugins**. The hub
lists installed plugins first. Its question mark opens the plugin documentation and
the cog opens settings. **Remove** stops a plugin and preserves its settings.

**Isometric Camera** changes the view while logged in and restores perspective when
disabled. It retains the `pluginHub.isometriccamera` preference and `isometriccamera` settings.

**Optimal Quest Guide** opens its panel on manual enable. Its existing
`pluginHub.guideplugin` preference and `optimal-quest-guide` settings are preserved.
An existing enabled preference downloads the guide at startup. Disabled profiles
download none of its implementation, panel or quest data.

## Optional activity plugins

These plugins work from the client scene, cache and game messages. They require no
additional service. Their individual READMEs describe supported settings and limits.

| Plugin | What players get | Limits |
| --- | --- | --- |
| [Sailing](https://github.com/RSPSApp/tsps-client-plugins/tree/main/plugins/sailing) | Navigation, trim prompts, rapids, chart markers and menu options | The chart shows starting locations. Weather and duck solvers are not included. |
| [Guardians of the Rift](https://github.com/RSPSApp/tsps-client-plugins/tree/main/plugins/guardiansoftherift) | Altar, energy and portal timers, highlights and alerts | Portal timing arrives when the portal opens. |
| [Tombs of Amascut](https://github.com/RSPSApp/tsps-client-plugins/tree/main/plugins/toa) | Apmeken, Kephri and Akkha aids, Quick Proceed and raid timing | Shadow health comes from visible bars. Puzzle solvers are not included. |
| [The Gauntlet](https://github.com/RSPSApp/tsps-client-plugins/tree/main/plugins/gauntlet) | Preparation timer, resource count, minimap markers and NPC outlines | A timer needs the run-start event. |
| [Zulrah](https://github.com/RSPSApp/tsps-client-plugins/tree/main/plugins/zulrah) | Rotation tracking, next phase and prayer prompts | Forecasts need the opening phase. No manual route diagrams. |
| [Mahogany Homes](https://github.com/RSPSApp/tsps-client-plugins/tree/main/plugins/mahoganyhomes) | Assignment, furniture, remaining materials and hand-in guidance | The work list arrives near the house. After a restart, request a reminder. |
| [Tempoross](https://github.com/RSPSApp/tsps-client-plugins/tree/main/plugins/tempoross) | Encounter panel, wave warnings, hazard and double-spot highlights | First sighting can be later than spawn, so timings are estimates. |
| [Easy Giants' Foundry](https://github.com/RSPSApp/tsps-client-plugins/tree/main/plugins/giantsfoundry) | Mould recommendations, alloy, heat and machine guidance | Remaining action counts depend on cooling and bonuses. |
| [Mastering Mixology](https://github.com/RSPSApp/tsps-client-plugins/tree/main/plugins/masteringmixology) | Recipes, lever and station highlights, digweed and quick-action cues | Inventory updates omit finished potion processing modifiers. |
| [Wilderness Player Alarm](https://github.com/RSPSApp/tsps-client-plugins/tree/main/plugins/wildernessplayeralarm) | Range-based flash and notifications with social filters | Only visible players can trigger alerts. |

## Packaging and lifecycle

GitHub Actions checks and packages [tsps-client-plugins](https://github.com/RSPSApp/tsps-client-plugins).
Successful builds on main publish to GitHub Releases and the same repository's
`packages-v1` branch. The browser reads the [signed catalogue](https://raw.githubusercontent.com/RSPSApp/tsps-client-plugins/packages-v1/release.json)
from the raw GitHub mirror because direct release downloads lack browser CORS support.

On refresh the client checks the catalogue signature against `releaseKey.json`, validates
dependencies and pins the page to one build commit. It verifies each module's SHA-256
before executing it, including cache hits. Cache Storage keys use the signed SHA-256,
so identical packages survive new releases. The client removes obsolete hashes when
it reads a new catalogue. Runtime assets still use the selected build URL. Local
previews bypass this cache. If browser storage is unavailable, downloads use the
normal HTTP cache. Plugins run with the client's privileges, so review contributions
as client code and keep the signing key restricted to trusted publishing jobs.
Dependencies can load alongside plugins, including Bank Tags for Clue Scroll.
Plugin-only updates appear on refresh once GitHub caches update. New host APIs need
a client release with an updated `releaseApi.js`.

The client keeps the last valid signed catalogue in Cache Storage, once the enabled plugins
of that release have loaded; until then the previous one and its packages stay. If the catalogue is
unreachable, invalid or incompatible, the client checks the saved copy's signature and
uses it, so plugins it has already downloaded start without a connection. Installing a
plugin that was never downloaded, icons and remote plugin assets still need one. With no
saved copy the client starts with core features only and preserves saved preferences.
Reload to try the catalogue again.
A failed module download can be retried in Configuration. The client includes the
host API and shared renderer, input and worker support. It has no local plugin catalogue,
implementation packages or alternate download path.

`PluginManager` downloads on install or when restoring an enabled plugin. On enable it constructs the implementation with the
existing injector, starts it, then registers its events. Engine hooks attach when the
implementation becomes available. Disabling during a download prevents construction
and startup. Disabling a running plugin unregisters events and calls its shutdown.
Re-enabling reuses the downloaded module and instance; browsers cannot unload evaluated
JavaScript from memory. Plugin shutdown must remove its panels, timers and listeners.
Download and startup failures appear in the list with a **Retry** button.

## Local preview

Run `yarn start` in the TSPS checkout. From the plugin repository, run
`node scripts/preview.mjs ../tsps/client` with the path to that checkout's client.
Open the printed localhost URL with `?plugin-preview`. Re-run the preview command
after edits and refresh. Confirm requests for `/plugin-preview/catalogue.json` and
the edited module in the browser network panel. Preview shares local preferences
and only accepts unsigned builds in development on loopback.

## Relationship to the public hub

The current [RSPSApp/tsps-plugins catalogue](https://github.com/RSPSApp/tsps-plugins)
and [public Plugin Hub](https://rsps.app/plugins/) distribute server plugin ZIPs.
Client contributions go through pull requests in the client plugin repository.
The website does not yet display them. If that catalogue gains client entries, discovery metadata can point to
reviewed listings here; catalogue data must never choose an arbitrary script URL or
send a server ZIP to the browser loader.

## Verification

Run `yarn --cwd client test plugin-hub runelite-plugin-manager runelite-client-toolbar`,
`yarn --cwd client typecheck` and `yarn --cwd client build`. The production manifest must
contain no `plugin-*.chunk.js` entries or plugin asset directories. Block
`raw.githubusercontent.com` and reload: installed plugins start from the saved copy. Clear the
site's data and reload again to check the unavailable message and core-only startup.

Test plugin implementations in the [hub repository](https://github.com/RSPSApp/tsps-client-plugins/blob/main/CONTRIBUTING.md).
To verify downloads in a browser, open Configuration, install Optimal Quest Guide
and look for `optimal-quest-guide.mjs` in the network panel. Enable the plugin and
check that its panel appears. Remove it and reload to check that it stays removed.
