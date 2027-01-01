# Client plugin hub

[Build a plugin](https://github.com/RSPSApp/tsps-plugins#readme) covers the unified manifest, local preview and publishing.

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
| [Sailing](https://github.com/RSPSApp/tsps-plugins/tree/main/plugins/sailing/client) | Navigation, trim prompts, rapids, chart markers and menu options | The chart shows starting locations. Weather and duck solvers are not included. |
| [Guardians of the Rift](https://github.com/RSPSApp/tsps-plugins/tree/main/plugins/guardians-of-the-rift-helper/client) | Altar, energy and portal timers, highlights and alerts | Portal timing arrives when the portal opens. |
| [Tombs of Amascut](https://github.com/RSPSApp/tsps-plugins/tree/main/plugins/tombs-of-amascut/client) | Apmeken, Kephri and Akkha aids, Quick Proceed and raid timing | Shadow health comes from visible bars. Puzzle solvers are not included. |
| [The Gauntlet](https://github.com/RSPSApp/tsps-plugins/tree/main/plugins/the-gauntlet/client) | Preparation timer, resource count, minimap markers and NPC outlines | A timer needs the run-start event. |
| [Zulrah](https://github.com/RSPSApp/tsps-plugins/tree/main/plugins/zulrah-helper/client) | Rotation tracking, next phase and prayer prompts | Forecasts need the opening phase. No manual route diagrams. |
| [Mahogany Homes](https://github.com/RSPSApp/tsps-plugins/tree/main/plugins/mahogany-homes/client) | Assignment, furniture, remaining materials and hand-in guidance | The work list arrives near the house. After a restart, request a reminder. |
| [Tempoross](https://github.com/RSPSApp/tsps-plugins/tree/main/plugins/tempoross/client) | Encounter panel, wave warnings, hazard and double-spot highlights | First sighting can be later than spawn, so timings are estimates. |
| [Easy Giants' Foundry](https://github.com/RSPSApp/tsps-plugins/tree/main/plugins/easy-giantsfoundry/client) | Mould recommendations, alloy, heat and machine guidance | Remaining action counts depend on cooling and bonuses. |
| [Mastering Mixology](https://github.com/RSPSApp/tsps-plugins/tree/main/plugins/mastering-mixology/client) | Recipes, lever and station highlights, digweed and quick-action cues | Inventory updates omit finished potion processing modifiers. |
| [Wilderness Player Alarm](https://github.com/RSPSApp/tsps-plugins/tree/main/plugins/wilderness-player-alarm/client) | Range-based flash and notifications with social filters | Only visible players can trigger alerts. |

## Packaging and lifecycle

GitHub Actions checks and packages [tsps-plugins](https://github.com/RSPSApp/tsps-plugins).
Successful client releases from `main` publish to GitHub Releases and the same repository's
`packages-v1` branch. The browser reads the [signed catalogue](https://raw.githubusercontent.com/RSPSApp/tsps-plugins/packages-v1/release.json)
from the raw GitHub mirror because direct release downloads lack browser CORS support.

On refresh the client checks the unified catalogue against `unifiedReleaseKey.json`.
If the Hub is unavailable, the client can use a saved catalogue verified with that
same key. It never requests another repository. Installed preferences and cached
packages survive the update. A device with only a pre-migration catalogue needs one online start.
The client validates dependencies and pins the page to one build commit. It verifies each module's SHA-256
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
host API and shared renderer, input and worker support. It has no local plugin catalogue
or implementation packages. While the unified mirror returns HTTP 404, the client
uses the previous signed mirror and pins all assets to that release. A signature
failure never triggers a retry against the previous mirror.

`PluginManager` downloads on install or when restoring an enabled plugin. On enable it constructs the implementation with the
existing injector, starts it, then registers its events. Engine hooks attach when the
implementation becomes available. Disabling during a download prevents construction
and startup. Disabling a running plugin unregisters events and calls its shutdown.
Re-enabling reuses the downloaded module and instance; browsers cannot unload evaluated
JavaScript from memory. Plugin shutdown must remove its panels, timers and listeners.
Download and startup failures appear in the list with a **Retry** button.

## Local preview

Run `yarn start` in TSPS and `yarn plugin:dev <id>` in tsps-plugins, in either order.
Open the normal localhost URL. The development client detects the watcher and reloads
after successful builds. Server ZIP changes ask the panel to save players and restart
the local world, disconnecting players. If the game refuses or cancels the shutdown,
resolve the problem and restart through the panel to load the latest build.
Stop the watcher with Ctrl+C to return to installed plugins and the signed Hub.
Only one watcher can target a checkout at once. Installed plugins take precedence
when a preview uses the same filename or plugin name. Preview uses the same local preferences
and only accepts unsigned builds in development on loopback.

## Relationship to the public hub

The [public Plugin Hub](https://rsps.app/plugins/) lists client and server components
from [one repository](https://github.com/RSPSApp/tsps-plugins). Server installers
use the server-only index. Only the signed client release supplies executable modules.

A paired plugin defaults to a required client companion. Its server ZIP declares the
client ID in `requiredClientPlugins`. Authors set `client.mode` for their own companion
and list other required client IDs in `server.requiredClientPlugins` in the source manifest.
The server combines registered requirements
with the world's manual choices. Only standalone plugins appear for new installs.
Companions remain available to the world loader by ID.

## Verification

Run `yarn --cwd client test plugin-hub runelite-plugin-manager runelite-client-toolbar`,
`yarn --cwd client typecheck` and `yarn --cwd client build`. The production manifest must
contain no `plugin-*.chunk.js` entries or plugin asset directories. Block
`raw.githubusercontent.com` and reload: installed plugins start from the saved copy. Clear the
site's data and reload again to check the unavailable message and core-only startup.

Test plugin implementations in the [hub repository](https://github.com/RSPSApp/tsps-plugins/blob/main/README.md).
To verify downloads in a browser, open Configuration, install Optimal Quest Guide
and look for `optimal-quest-guide.mjs` in the network panel. Enable the plugin and
check that its panel appears. Remove it and reload to check that it stays removed.
