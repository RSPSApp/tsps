# Client plugin hub

The hub starts with twelve installed plugins. Gameframe 317, Ground Markers, NPC Indicators and Clue Scroll
start enabled. 117 HD, Menu Entry Swapper, GPU, Tile Indicators, Ground Items, Anti-Drag, Entity Hider
and Idle Notifier start disabled. Gameframe 317 only draws when the desktop layout
requests it, including a host selection of `317-fixed` or `317-resizable`. Mobile stays
on the standard gameframe.

Installation alone does not download a default plugin's implementation. An enabled
plugin loads at startup. Opening settings can also load a disabled plugin's code.
117 HD requires a reload on first enable to initialise the graphics pipelines.

The client reads these defaults only when a plugin has no saved choice. Saved on/off
choices keep plugins installed. Removing a default plugin stores `removed` so it stays
removed on refresh. No startup migration or reset is needed.

The two tabs at the top of **Configuration** are **All plugins** (bundled and installed)
and **Plugin hub** (the full catalogue). Select **…** in an empty search box to
fill it with a category. **All plugins** suggests categories in your current list.
**Plugin hub** suggests categories across the catalogue. Edit the text or clear it
with **×**. Select **Install** in the hub, then enable the plugin in **All plugins**. The hub
lists installed plugins first. Its question mark opens the plugin documentation and
the cog opens settings. **Remove** stops a plugin and preserves its settings.

**Isometric Camera** changes the view while logged in and restores perspective when
disabled. It retains the `runelite.isometriccamera` preference and `isometriccamera` settings.

**Optimal Quest Guide** opens its panel on manual enable. Its existing
`runelite.guideplugin` preference and `optimal-quest-guide` settings are preserved.
An existing enabled preference downloads the guide at startup. Disabled profiles
download none of its implementation, panel or quest data.

## Optional activity plugins

These plugins work from the client scene, cache and game messages. They require no
additional service. Their individual READMEs describe supported settings and limits.

| Plugin | What players get | Limits |
| --- | --- | --- |
| [Sailing](../client/game/plugins/sailing/README.md) | Navigation, trim prompts, rapids, chart markers and menu options | The chart shows starting locations. Weather and duck solvers are not included. |
| [Guardians of the Rift](../client/game/plugins/guardiansoftherift/README.md) | Altar, energy and portal timers, highlights and alerts | Portal timing arrives when the portal opens. |
| [Tombs of Amascut](../client/game/plugins/toa/README.md) | Apmeken, Kephri and Akkha aids, Quick Proceed and raid timing | Shadow health comes from visible bars. Puzzle solvers are not included. |
| [The Gauntlet](../client/game/plugins/gauntlet/README.md) | Preparation timer, resource count, minimap markers and NPC outlines | A timer needs the run-start event. |
| [Zulrah](../client/game/plugins/zulrah/README.md) | Rotation tracking, next phase and prayer prompts | Forecasts need the opening phase. No manual route diagrams. |
| [Mahogany Homes](../client/game/plugins/mahoganyhomes/README.md) | Assignment, furniture, remaining materials and hand-in guidance | The work list arrives near the house. After a restart, request a reminder. |
| [Tempoross](../client/game/plugins/tempoross/README.md) | Encounter panel, wave warnings, hazard and double-spot highlights | First sighting can be later than spawn, so timings are estimates. |
| [Easy Giants' Foundry](../client/game/plugins/giantsfoundry/README.md) | Mould recommendations, alloy, heat and machine guidance | Remaining action counts depend on cooling and bonuses. |
| [Mastering Mixology](../client/game/plugins/masteringmixology/README.md) | Recipes, lever and station highlights, digweed and quick-action cues | Inventory updates omit finished potion processing modifiers. |
| [Wilderness Player Alarm](../client/game/plugins/wildernessplayeralarm/README.md) | Range-based flash and notifications with social filters | Only visible players can trigger alerts. |

## Packaging and lifecycle

GitHub Actions checks and packages [tsps-client-plugins](https://github.com/RSPSApp/tsps-client-plugins).
Successful builds on main publish to GitHub Releases and the same repository's
`packages-v1` branch. The browser reads the [signed catalogue](https://raw.githubusercontent.com/RSPSApp/tsps-client-plugins/packages-v1/release.json)
from the raw GitHub mirror because direct release downloads lack browser CORS support.

On refresh the client checks the catalogue signature against `releaseKey.json`, validates
dependencies and pins the page to one build commit. It verifies each module's SHA-256
before executing it. Plugins run with the client's privileges, so review contributions
as client code and keep the signing key restricted to trusted publishing jobs.
Dependencies can load alongside plugins, including Bank Tags for Clue Scroll.
Plugin-only updates appear on refresh once GitHub caches update. New host APIs need
a client release with an updated `releaseApi.js`.

If the catalogue is unreachable, invalid or incompatible, the client uses the bundled
snapshot. A failed package download can also fall back to the bundled implementation
when available. A new plugin without a bundled copy requires a working download.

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

## Updating the bundled fallback

Only do this when refreshing the client baseline. Routine hub releases skip this step.

From a clean, reviewed checkout of tsps-client-plugins alongside TSPS, run
`node scripts/stage.mjs ../tsps/client`. The script stages plugin sources, assets, tests,
shared helpers and catalogue metadata. Inspect the diff and remove files retired upstream.
Set `client/game/plugins/hub-revision.json` to the reviewed full commit SHA as a JSON string.
Register new loaders explicitly in `hub.ts`. Catalogue order controls startup order.

Hub cards fetch icons from the selected build or the pinned fallback revision, using one shared missingicon.png.
Sidebar icons are small PNG imports included in optional modules. Configuration keeps
its own icon. The client build publishes plugin assets at their existing runtime URLs.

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
no `optimal-quest-guide.mjs` script. Install it from **Plugin hub** and check that the script downloads.
Enable it in **All plugins** and check that its sidebar button and quest panel appear. Disable it: its sidebar button
and panel disappear. The guide regression test additionally posts game ticks and config
changes after disabling and checks that its view does not change. Loader tests cover
cancelled downloads, rapid toggles, retry, injection and restored preferences.

For the bundled fallback, confirm `asset-manifest.json` lists
`plugin-optimal-quest-guide.<hash>.chunk.js` outside `entrypoints`, and that the guide's
panel text is in that chunk rather than any initial script.
