# RuneLite-shaped client plugin API: implementation plan

> Historical design plan. For current development, see [Build a plugin](https://github.com/RSPSApp/tsps-plugins#readme) and the [client Hub architecture](client-plugin-hub.md).

**Goal:** give the browser client a plugin API that matches RuneLite's (`../runelite`) closely enough that porting a RuneLite plugin is a mechanical translation from Java to TypeScript. The class names, method names, event names, event getters and ID constants stay the same. Only the language changes.

**Non-goal:** running Java plugins, or Swing compatibility. Swing panels are the one area where a port means a rewrite (in React), and this plan keeps that area small.

---

## 1. Where we are today

| Area | Today | File(s) |
|---|---|---|
| Plugin contract | `ClientPlugin` with about 15 optional render, camera, menu and command hooks. Only HD, first-person, menu swapper and gameframe317 implement it. | `client/game/plugins/ClientPluginManager.ts` |
| Plugin construction | Built by hand, one field per plugin, in `OsrsClient` | `client/game/OsrsClient.ts` (≈1180–1240) |
| Core → plugin coupling | Renderer and sidebar call plugins by field name (`osrsClient.groundItemsPlugin.…`) | `render/render/interact/*`, `render/render/frame/render.ts`, `game/sidebar/SidebarShell.tsx` |
| Events | None for plugins. The network layer has per-packet listener sets (`subscribeTick`, `subscribeChatMessages`, `subscribeInventory`, `subscribeSkills`, `subscribeNpcInfo`, `subscribePlayerSync`, `subscribeGroundItems`, …) | `client/network/serverConnection/subscriptions/*`, `state.ts` |
| Config | Each plugin has a hand-written `types.ts` config interface, sanitizers, a `Browser*Persistence` localStorage wrapper and `subscribe`/`getState`/`setConfig` | `client/game/plugins/*/` |
| Config UI | A hand-written React panel per plugin, plus a hard-coded toggle list in the plugin hub (now replaced: the generated `ConfigPanel`, the plugin hub, and `ClientToolbar` for side panels, see Phase 5) | `game/sidebar/SidebarShell.tsx` (1071 lines), `OsrsClient.syncSidebarPlugins` |
| Overlays | An internal WebGL `Overlay`/`OverlayManager` (init/update/draw by `RenderPhase`), fed a large `OverlayUpdateArgs.state` bag. Not plugin-facing. | `client/ui/devoverlay/Overlay.ts`, `OverlayManager.ts` |
| Menus | One `transformMenuEntries(SimpleMenuEntry[])` pass. Clicks go through `MenuState.invoke` → `menuAction(arg0, arg1, opcode, identifier, itemId, option, target, x, y)`, which already has RuneLite's `MenuOptionClicked` field set. | `ui/menu/menuTransforms.ts`, `MenuState.ts`, `MenuAction.ts` |
| Vars | `VarManager.onVarpChange(varpId, old, new)`, a single callback slot that `OsrsClient` already uses | `rs/config/vartype/VarManager.ts`, `OsrsClient.ts` (≈6454) |
| Scripts | A full CS2 VM with an int stack, `execute(script, …)` and event handlers | `rs/cs2/Cs2Vm.ts` |
| Actors | Struct-of-arrays ECS (`PlayerEcs`, `NpcEcs`), addressed by a reusable index | `game/ecs/*` |
| Game state | Our own `GameState` enum. Its values differ from RuneLite's (for example our `CONNECTION_LOST = 100`, RuneLite's is `40`) | `game/login/GameState.ts`, `game/state/GameStateMachine.ts` |

## 2. What RuneLite plugins actually use

We measured this across the 137 plugins in `runelite-client/.../plugins`, and it sets the priority order below.

**Events (number of `@Subscribe` handlers):** GameStateChanged 57, ConfigChanged 57, GameTick 50, ChatMessage 42, VarbitChanged 27, ScriptPostFired 19, MenuOptionClicked 18, MenuEntryAdded 18, NpcDespawned 17, ScriptCallbackEvent 16, ItemContainerChanged 16, GameObjectSpawned 14, WidgetLoaded 13, ScriptPreFired 13, NpcSpawned 13, ProfileChanged 10, StatChanged 9, GameObjectDespawned 9, InteractingChanged 8, CommandExecuted 7, ClientTick 7, NpcChanged 6, FocusChanged 6, HitsplatApplied 5, BeforeRender 5, WidgetClosed 4, ItemSpawned/Despawned 4, AnimationChanged 4, PostClientTick 3, GraphicChanged 3, VarClientIntChanged 3, MenuOpened, PostMenuSort.

**Services (plugins that use each one):** ConfigManager 117, Client 109, OverlayManager 69, ClientThread 62, ItemManager 45, OverlayUtil 28, Perspective 27, InfoBoxManager 24, Notifier 23, ChatMessageManager 21, ClientToolbar 17, ScheduledExecutorService 17, SpriteManager 16, KeyManager 15, PluginPanel 14, TooltipManager 13, EventBus (direct) 13, ChatboxPanelManager 9, MouseManager 6, MenuManager 5.

**`Client` methods (by number of call sites, 208 distinct methods used):** getWidget 249, getVarbitValue 232, getLocalPlayer 213, getGameState 79, getTickCount 72, getRealSkillLevel 67, getItemContainer 66, getPlane 51, getBoostedSkillLevel 49, getVarpValue 47, createMenuEntry 40, getEnum 33, getWorld 32, getIntStack 32, runScript 29, getIntStackSize 28, getTopLevelWorldView 24, getWorldType 22, getMenuEntries 22, refreshChat 20, getGameCycle 20, getMouseCanvasPosition 19, getItemDefinition 18, getMapRegions 17, getObjectDefinition 16, getVarc{Int,Str}Value 15, set/clearHintArrow 14, isMenuOpen 12, playSoundEffect 11, getSkillExperience 11, addChatMessage 11.

These three lists act as the backlog. Section 9 adds a script that keeps the list honest.

---

## 3. Porting conventions (the "1:1" contract)

Every decision below is aimed at making a port a find-and-replace job.

| Java (RuneLite) | TypeScript (ours) | Notes |
|---|---|---|
| `package net.runelite.client.plugins.foo;` | file lives in `client/runelite/client/plugins/foo/` | Mirrors the Java package path |
| `import net.runelite.api.events.GameTick;` | `import { GameTick } from "@runelite/api/events";` | Path aliases `@runelite/api`, `@runelite/client`, `@runelite/awt` (tsconfig `paths`, plus a craco webpack alias; tsx already honours tsconfig paths) |
| `@PluginDescriptor(name = "Boosts", tags = {...})` | `static descriptor: PluginDescriptor = { name: "Boosts", tags: [...] }` | No decorators: CRA's Babel config doesn't enable them and we don't want to change the build |
| `@Inject private Client client;` | `private client = inject(Client);` | `inject()` reads the current injector, which `PluginManager` sets while it constructs the plugin (Angular-style). Same result, no decorators. |
| `@Provides FooConfig provideConfig(ConfigManager c) { return c.getConfig(FooConfig.class); }` | delete it. `private config = inject(FooConfig);` | The injector resolves any config group automatically |
| `@Subscribe public void onGameTick(GameTick e)` | `onGameTick(e: GameTick): void` | `EventBus.register(obj)` binds methods by name (`on` + event class name). Every RuneLite subscriber already follows this convention. Priority: optional `static subscribe = { onGameTick: { priority: 5 } }`. |
| `@Override protected void startUp() throws Exception` | `protected async startUp(): Promise<void>` | Async is allowed (sprite/cache loads); the manager awaits it |
| `event.getMessage()`, `event.setMessage(x)` | identical | Events are classes with Lombok-style getters and setters, not plain objects |
| `client.getLocalPlayer().getWorldLocation()` | identical | Getters stay methods, never become properties |
| `ItemID.ABYSSAL_WHIP`, `VarbitID.…`, `InterfaceID.…` | identical, via `import * as ItemID from "@runelite/api/gameval/ItemID"` | Generated from `runelite-api/.../gameval/*.java`. Each constant is its own named export, so a bundle keeps only those it uses, of roughly 250k lines. Classes inside one keep their names too: `InterfaceID.Bankmain.ITEMS`, `SpriteID.Staticons.ATTACK`, `DBTableID.Quest.COL_DISPLAYNAME`. A bundle can hold such a class whole, mostly a few KB. The large ones are modules of their own (the files with two dots in `gameval/`), and a hub plugin imports those directly, such as `import * as Cert from "@runelite/api/gameval/ItemID.Cert"`: through `ItemID.Cert`, its package would hold all of their ids. |
| `java.awt.Color`, `Point`, `Rectangle`, `Polygon`, `Shape`, `BasicStroke`, `Font`, `Dimension` | same names from `@runelite/awt` | Thin shim, see §4.8 |
| `Graphics2D` | `Graphics2D` from `@runelite/awt` wrapping `CanvasRenderingContext2D` | See §4.8 |
| `clientThread.invoke(() -> …)` / `invokeLater` | identical | Single-threaded: `invoke` runs now if we're on a client tick, otherwise queues; `invokeLater` queues to the end of the current or next client tick |
| `executor.schedule(r, 5, SECONDS)` | `ScheduledExecutorService` shim over `setTimeout`/`setInterval` | Small, used by 17 plugins |
| `int`, `long`, `boolean`, `String` | `number`, `number`, `boolean`, `string` | Ports must keep `| 0` wherever Java relies on int overflow or truncation (bit-packed varps, hashes) |
| `List<T>`, `Map<K,V>`, `Set<T>` | `T[]`, `Map`, `Set` | Actor wrappers keep a stable identity (§4.5), so `Set<NPC>` works |
| Swing `PluginPanel` | React component passed to `NavigationButton` | The one non-mechanical part of a port |

**Licence:** RuneLite is BSD-2-Clause. Every ported plugin file keeps RuneLite's copyright header, with a "Ported to TypeScript" line added.

---

## 4. Architecture

New top-level folder **`client/runelite/`**, split the same way as RuneLite:

```
client/runelite/
  api/            # net.runelite.api — Client interface, model types, events, gameval, Perspective, coords
    events/       # one file per event class (GameTick.ts, ChatMessage.ts, …) + index.ts barrel
    gameval/      # generated ItemID.ts, VarbitID.ts, InterfaceID.ts, NpcID.ts, ObjectID.ts, AnimationID.ts, SpotanimID.ts, VarPlayerID.ts, VarClientID.ts, SpriteID.ts, InventoryID.ts, DBTableID.ts
    coords/       # WorldPoint, LocalPoint, WorldArea
  awt/            # java.awt shim: Color, Point, Rectangle, Polygon, Dimension, BasicStroke, Font, Graphics2D
  client/         # net.runelite.client — plugins, config, eventbus, ui/overlay, game, callback, chat, input, util
    plugins/      # ported + migrated plugins, one folder each
  impl/           # adapters from our engine to the api (ClientImpl, NpcImpl, PlayerImpl, WidgetImpl, event emitters)
```

`api/` and `client/` contain only RuneLite-shaped code. Everything that touches `OsrsClient`, the ECS, `VarManager` or `Cs2Vm` lives in `impl/`, so the API surface never leaks engine types. The ARCHITECTURE.md file-size rule (100–150 lines, hard cap 400) applies: one class per file, as in RuneLite. Generated `gameval/` files are exempt.

### 4.1 EventBus — `client/runelite/client/eventbus/EventBus.ts`

- `register(subscriber)`: walks the prototype chain, binds every `on<EventName>` method whose `<EventName>` is a known event class, and sorts by priority (higher first, as in RuneLite).
- **Newer events are opt-in.** Those in `OPT_IN_EVENT_CLASSES` (`client/runelite/api/events/index.ts`) are bound only when the class lists the handler, as RuneLite's `@Subscribe` does: `static subscribe = { onVarbitChanged: {} }`. Every event added from now on goes there, so a method that only shares its name with a new event is never called with it. The older `ClientPlugin` hooks `onMenuOptionClicked`, `onScriptPreFired`, `onScriptFinished`, `onScriptCallback` and `onHitsplat` are gone: plugins use `MenuOptionClicked`, `ScriptPreFired`, `ScriptPostFired`, `ScriptCallbackEvent` and `HitsplatApplied`.
- `unregister(subscriber)`, `post(event)`, and `subscribe(EventClass, handler, priority)`, which returns an unsubscribe function for non-plugin code.
- Dispatch is keyed by the event's constructor and uses no string lookups in the hot path. Each subscriber call is wrapped in try/catch, so one throwing plugin is logged with its name and does not break dispatch (RuneLite behaves the same way).
- Profiling hook: with `profiler.enabled`, record time per subscriber (reuse `render/PerformanceProfiler`).
- A single instance, owned by `RuneLite` bootstrap (§4.11).

### 4.2 Plugin, PluginManager, injector — `client/runelite/client/plugins/`

- `abstract class Plugin { protected async startUp() {}; protected async shutDown() {}; resetConfiguration() {} }`
- `PluginDescriptor`: `name, description, tags, enabledByDefault (true), hidden, developerPlugin, conflicts, loadWhenOutdated`. `PluginDependency` becomes `static dependencies = [OtherPlugin]`.
- `PluginManager`:
  - `loadCorePlugins()` takes a static list (`client/runelite/client/plugins/index.ts`). Phase 6 adds dynamic plugins.
  - Enabled state is stored as config key `runelite.<classname-lowercase>` = `"true"`/`"false"`, which is RuneLite's own key format.
  - `setPluginEnabled(p, bool)` → `startPlugin`/`stopPlugin`. Start means: construct the plugin inside the injector context, `await startUp()`, then `eventBus.register(plugin)`. Stop means: `eventBus.unregister(plugin)`, then `await shutDown()`. Posts `PluginChanged`.
  - Startup errors are caught; the plugin is marked failed and the hub panel shows it.
- `inject(Token)`: the injector is a `Map<constructor, instance>` holding singletons (`Client`, `ConfigManager`, `OverlayManager`, `ItemManager`, …). A config class token resolves to `configManager.getConfig(Token)`. Plugins can inject other plugins (RuneLite allows this).
- **Existing `ClientPlugin` hooks** (shader, camera, gameframe, client command) stay; RuneLite has no equivalent, and its nearest counterpart is `DrawCallbacks`. `Plugin` may implement any `ClientPlugin` method. `ClientPluginManager` iterates enabled plugins from `PluginManager`, not its own `add()` list, so the HD and gameframe hooks follow enable/disable automatically.

### 4.3 ConfigManager and generated config UI — `client/runelite/client/config/`

Java config interfaces have no runtime form in TS, so a config is a **descriptor object** that returns an accessor with RuneLite's call-site shape:

```ts
// Java: @ConfigGroup("grounditems") interface GroundItemsConfig extends Config { @ConfigItem(keyName="highlightedItems", name="Highlighted Items", description="…", position=0) default String getHighlightItems() { return ""; } }
export const GroundItemsConfig = ConfigGroup("grounditems", {
    getHighlightItems: ConfigItem({ keyName: "highlightedItems", name: "Highlighted Items", description: "…", position: 0, default: "" }),
    highlightedColor:  ConfigItem({ keyName: "highlightedColor", name: "Highlighted item", position: 3, default: Color.decode("#AA00FF"), alpha: true, section: "colorsSection" }),
    priceDisplayMode:  ConfigItem({ keyName: "priceDisplayMode", name: "Price Display Mode", default: PriceDisplayMode.BOTH, enum: PriceDisplayMode }),
}, { sections: { colorsSection: ConfigSection({ name: "Colors", position: 1, closedByDefault: true }) } });
export type GroundItemsConfig = ConfigOf<typeof GroundItemsConfig>;
// call sites unchanged: config.getHighlightItems(), config.highlightedColor()
```

- The value type is inferred from `default`: boolean, number (`range: {min,max}`, `units`), string (`textArea`, `secret`), `Color` (`alpha`), enum (dropdown), `Keybind`/`ModifierlessKeybind`, `Set<Enum>` (multi-select). Also supports `hidden`, `warning`, `section`, `position`.
- `ConfigManager`: `getConfiguration(group, key, type?)`, `setConfiguration`, `unsetConfiguration`, `getConfig(Group)`, `getConfigDescriptor(Group)`, plus RS-profile variants (`getRSProfileConfiguration` etc., §4.23). Posts `ConfigChanged(group, key, oldValue, newValue)`. Values are serialised to strings the way RuneLite does it (Color as `#AARRGGBB`, enums by name), so exported RuneLite settings could later be imported.
- Storage: one localStorage namespace, `rl.config.<group>.<key>`. Writes are debounced; reads come from an in-memory map. Changes made in another tab arrive through the `storage` event.
- **Generated settings panel** (`client/runelite/client/ui/config/ConfigPanel.tsx`): renders any descriptor (sections, ordering, widgets per type), with the same look as today's `rl-sidebar-*` CSS. It replaces the hand-written panels in `SidebarShell.tsx`.
- **Plugin hub** (`PluginListPanel.tsx`): lists every plugin from `PluginManager` with toggle, search by name/tags, and a cog that opens the generated config panel. This replaces the hard-coded `pluginToggles` and `syncSidebarPlugins`.
- **Migration shim:** on first run, read each legacy `osrs.plugin.<name>.v1` blob, write its fields into the new keys, and record `rl.config.migrated.<name>`. No user loses settings.

### 4.4 `Client` facade — `client/runelite/api/Client.ts` (interface) + `impl/ClientImpl.ts`

The interface mirrors `runelite-api/.../Client.java` (2420 lines) in name and signature, but only methods we implement are declared. Unimplemented methods are absent rather than stubbed, so a port that needs one fails at compile time, not at runtime. Implementation order follows the usage counts in §2:

| Tier | Methods | Backed by |
|---|---|---|
| 1 | `getGameState`, `getTickCount`, `getGameCycle`, `getLocalPlayer`, `getNpcs`, `getPlayers`, `getPlane`, `getVarbitValue`, `getVarpValue`, `getVarps`, `getVarcIntValue`, `getVarcStrValue`, `getRealSkillLevel`, `getBoostedSkillLevel`, `getSkillExperience`, `getOverallExperience`, `getItemContainer`, `getWidget`, `getEnergy`, `getWeight`, `getWorld`, `getWorldType`, `isInInstancedRegion`, `getMapRegions`, `addChatMessage`, `refreshChat`, `getMouseCanvasPosition`, `isMenuOpen`, `getCanvas`, `getCanvasWidth/Height`, `isResized`, `getLocalPlayer().getName()` | `GameStateMachine`, `TransmitCycles`/`getCurrentTick`, `PlayerEcs`/`NpcEcs`, `VarManager`, skills/inventory/bank stores in `network/serverConnection/domain`, `WidgetManager`, chat history |
| 2 | `createMenuEntry`, `getMenuEntries`, `setMenuEntries`, `getMenu()`, `getEnum`, `getStructComposition`, `getItemDefinition`, `getNpcDefinition`, `getObjectDefinition`, `getDBTableField`, `runScript`, `getIntStack`, `getIntStackSize`, `getObjectStack`, `getObjectStackSize`, `setVarcIntValue`, `setVarcStrValue`, `playSoundEffect`, `setHintArrow`/`clearHintArrow`/`getHintArrow*`, `getTopLevelWorldView`, `getScene`, `getSelectedSceneTile`, `getCameraX/Y/Z/Pitch/Yaw`, `getViewportXOffset/YOffset/Width/Height`, `getFriendsChatManager`, `getFriendContainer` | `MenuState`, cache type loaders, `Cs2Vm`, `HintArrow.ts`, `Camera.ts`, `MapManager`/scene |
| 3 | Everything else, driven by what the next ported plugin needs | |

Model types live in `api/`: `Actor`, `Player`, `NPC`, `NPCComposition`, `ItemComposition`, `ObjectComposition`, `ItemContainer`, `Item`, `Widget`, `MenuEntry`, `Tile`, `TileItem`, `GameObject`/`WallObject`/`GroundObject`/`DecorativeObject`, `Skill`, `GameState`, `ChatMessageType`, `MenuAction`, `InventoryID`, `WorldType`, `Prayer`, `HeadIcon`, `SkullIcon`, `HintArrowType`, `AnimationID` and the other gameval constants.

**Enum values are RuneLite's.** `GameState` maps ours onto RuneLite's: DOWNLOADING→UNKNOWN(-1), LOADING→STARTING(0), LOGIN_SCREEN→LOGIN_SCREEN(10), CONNECTING→LOGGING_IN(20), LOADING_GAME→LOADING(25), LOGGED_IN→LOGGED_IN(30), RECONNECTING/CONNECTION_LOST→CONNECTION_LOST(40), PLEASE_WAIT→HOPPING(45). `ChatMessageType` uses the raw OSRS channel id we already carry (`ChatMessageEvent.chatType`), and -2 and -3 for Group Ironman chat, which has none of its own.

### 4.5 Actor wrappers with stable identity: `impl/ActorImpl.ts`, `impl/Actors.ts`

The stores reuse slots, while RuneLite plugins keep `NPC` references in Sets and Maps for as long as the NPC is spawned. So:

- **One wrapper per spawn.** `actorsOf(client)` keeps them by store slot. It makes one when somebody first asks for it, and lets go of it when the store reports the despawn. Every `ClientImpl` over the same client gives the same objects.
- **Every getter reads the store live** until the despawn. Then the wrapper keeps its last values, also when a handler of the despawn looks it up again, so `NpcDespawned` handlers and old references still read the actor that left, and not the next one in its slot.
- `getWorldLocation()` is the tile the server has the actor on, and a large NPC's is its south-west tile. `getLocalLocation()` is where it is drawn, from the corner of its own world view: a boat's for an actor on a deck.
- `getHealthRatio()`, `getGraphic()` and `getSpotAnims()` come from the active renderer (`SceneGeometry.actorHealth`, `actorGraphics`).
- `NPC.getComposition()` is the type after var transforms, as `getTransformedComposition()`.
- `getConvexHull()` is the hull around the model as it is posed now (§4.25), and `getModel()` that model (§4.34).
- `setAnimation()`, `setAnimationFrame()` and `clearSpotAnims()` only change what this player sees, until the server sends something new. None of them posts an event.
- Missing: the pose animations, the setters for graphics, and players' head icons.

**The events** (`impl/ActorEventSource.ts`), all but the NPC ones opt-in (§4.1):

- **`InteractingChanged`, then `AnimationChanged`**: after a whole player or NPC update is applied, once per actor that changed. A change between updates, such as an animation that ends, is posted at once.
- **`HitsplatApplied`, `ActorDeath`, `GraphicChanged`, `OverheadTextChanged`, `PlayerChanged`**: while the update is applied. A graphic that runs out posts nothing. A repeated line posts again; text the chat filter hides posts nothing.
- **`ActorDeath`**: when a hitpoints bar arrives empty, once until it is above zero again. A shield's bar doesn't count. During `HitsplatApplied` and `ActorDeath`, `getHealthRatio()` is still the one from before the hit.
- **`PlayerSpawned`**: just before the `GameTick`, when the name and look are known. `PlayerDespawned` is posted at once. A player who comes and goes between two ticks posts neither. Our own player, made at login, waits until the server has placed it, and never posts `PlayerDespawned`.
- **Known differences:** the same animation or target sent again posts nothing, where RuneLite posts again. An NPC the server turns into another type arrives as a removal and an add, so it posts `NpcDespawned` and `NpcSpawned` for a new object, where RuneLite keeps the object and posts `NpcChanged`. Our client applies a player update kind by kind (all animations, then all graphics, and so on) and RuneLite player by player, so events of different players come in another order.

### 4.6 Coordinates and Perspective — `api/coords/`, `api/Perspective.ts`

- `WorldPoint(x, y, plane)`: absolute tile coordinates with `distanceTo`, `isInArea`, `dx/dy`, `getRegionID`, `fromLocal`, `fromRegion`, and `fromLocalInstance` (instance template lookup; we already have instance support in the scene).
- `LocalPoint(x, y, worldView)`: 128 fine units per tile, relative to the scene/world-view base, with `fromWorld(client|worldView, WorldPoint)` and `getSceneX/Y`. **Phase 2 spike:** confirm the scene base our renderer uses for local coords. `OverlayUpdateArgs` mixes "world tile units" and fine units.
- `Perspective.localToCanvas`, `getCanvasTilePoly`, `getCanvasTileAreaPoly`, `getCanvasTextLocation`, `getCanvasImageLocation`, `getCanvasSpriteLocation`, `getTileHeight`, `localToMinimap`, `worldToMinimap`. Built on the existing projection (`OverlayUpdateArgs.helpers.worldToScreen`, `getTileHeightAtPlane`, `getMinTileHeightInRadius`), exposed through `ClientImpl`, and cached per frame. The ~15 ad-hoc projection helpers in `render/` move behind this API over time.

### 4.7 Overlays — `client/runelite/client/ui/overlay/`

**Built, without a second canvas.** `Overlay.render(graphics)` is recorded once a frame and replayed through the GL widget pass, which repaints only when the recording changed. `inject(OverlayManager).add(overlay)` shows one. Differences from RuneLite:

- `super(name, position)` takes the overlay's name, because published plugins are minified and the class name would change.
- Placed panels draw above the interfaces unless their layer is `ABOVE_SCENE`; `DYNAMIC` overlays follow their layer.
- The right-click menu and the tooltips cover every overlay, also `ALWAYS_ON_TOP`.
- Placing, moving and resizing: see §4.21.

The original plan, for the parts still to do:

- A new **2D overlay canvas**: a transparent `<canvas>` (`CanvasRenderingContext2D`, DPR-aware) stacked above the GL canvas inside `GameContainer`. It is cleared and redrawn every rendered frame, after the GL present (`RenderPhase.PostPresent` timing).
- `abstract class Overlay implements LayoutableRenderableEntity`: `render(g: Graphics2D): Dimension | null`, `setPosition(OverlayPosition)`, `setLayer(OverlayLayer)`, `setPriority(number|PRIORITY_*)`, `getBounds`, `addMenuEntry`, `drawAfterInterface(InterfaceID…)`, `drawAfterLayer`, `getName`, `getPlugin`.
- `OverlayManager.add/remove/removeIf/anyMatch`. The `OverlayRenderer` sorts by layer and priority and lays out the snap corners (`TOP_LEFT`, `TOP_CENTER`, `TOP_RIGHT`, `ABOVE_CHATBOX_RIGHT`, `BOTTOM_LEFT`, `BOTTOM_RIGHT`, `CANVAS_TOP_RIGHT`, `TOOLTIP`). `DYNAMIC` overlays and `ABOVE_SCENE`/`UNDER_WIDGETS` layers draw unpositioned. Clipping to the scene viewport reuses `SceneViewportRect`.
- Layers versus widgets: the GL widget pass draws over the scene, and a 2D canvas on top would cover interfaces. `ABOVE_WIDGETS`/`ALWAYS_ON_TOP` sit on the top canvas. `ABOVE_SCENE`/`UNDER_WIDGETS` go to a **second 2D canvas between the scene and widgets**, but only if the GL widget pass can composite above it. **Phase 1 spike:** verify how `widgets/gl` presents. If widgets cannot be layered over a DOM canvas, render `UNDER_WIDGETS` overlays into an `OffscreenCanvas` uploaded as a texture before the widget pass.
- `components/`: `PanelComponent`, `LineComponent`, `TitleComponent`, `ProgressBarComponent`, `ImageComponent`, `SplitComponent`, `TextComponent`, `ComponentOrientation`, `ComponentConstants`.
- `OverlayUtil`: `renderPolygon`, `renderTextLocation`, `renderActorOverlay`, `renderTileOverlay`, `renderImageLocation`, `renderMinimapLocation`, `renderHoverableArea`, `renderPrayerOverlay`.
- `WidgetItemOverlay`, `drawAfterInterface` and `drawAfterLayer`: see §4.20.
- `TooltipManager` + `TooltipOverlay`: built (§4.19).
- `InfoBoxManager` + `InfoBox`/`Counter`/`Timer`: built (§4.19).

Our existing WebGL overlays (hitsplats, health bars, overhead text and so on) stay as they are; they are engine rendering, not plugins.

### 4.8 java.awt shim — `client/runelite/awt/`

This is kept to the subset RuneLite plugins touch:
- `Color`: constructors `(r,g,b[,a])`, `(rgb[, hasAlpha])`, `getRed/Green/Blue/Alpha/RGB`, `brighter/darker`, `decode`, and the constants `WHITE BLACK RED GREEN BLUE YELLOW ORANGE CYAN MAGENTA PINK GRAY LIGHT_GRAY DARK_GRAY`. Also `ColorUtil` (`colorWithAlpha`, `wrapWithColorTag`, `prependColorTag`, `toHexColor`, `fromHex`).
- Geometry: `Point`, `Dimension`, `Rectangle` (`contains`, `intersects`, `union`), `Polygon` (`addPoint`, `contains`, `getBounds`), `Shape`, `Area` (union only), `geom.Rectangle2D`, `geom.Ellipse2D`, `geom.Line2D`, `geom.AffineTransform` (translate/rotate/scale).
- `BasicStroke(width)`, `Font(name, style, size)`, `FontMetrics` (`stringWidth`, `getHeight`, `getAscent`, `getDescent`) via `ctx.measureText`.
- `Graphics2D` over `CanvasRenderingContext2D`: `setColor/getColor`, `setFont/getFont`, `getFontMetrics`, `setStroke`, `drawString`, `drawRect/fillRect`, `drawPolygon/fillPolygon`, `draw(Shape)/fill(Shape)`, `drawLine`, `drawOval/fillOval`, `drawImage(BufferedImage, x, y, null)`, `translate`, `rotate`, `scale`, `getTransform/setTransform`, `setClip/getClip/clip`, `setRenderingHint` (accepted and ignored), `setComposite(AlphaComposite)` → `globalAlpha`, `create()/dispose()` via `save()/restore()`.
- `BufferedImage`: an `ImageBitmap`/`OffscreenCanvas` holder with `getWidth/getHeight`, plus `ImageUtil` (`loadImageResource`, `alphaOffset`, `luminanceOffset`, `resizeImage`, `outlineImage`).
- **Fonts:** `FontManager.getRunescapeFont()`, `getRunescapeSmallFont()` and `getRunescapeBoldFont()` must match RuneLite. Bundle the RuneScape TTFs RuneLite ships (`runelite-client/src/main/resources/net/runelite/client/ui/runescape*.ttf`) as `@font-face`, and keep the BSD notice.

### 4.9 Menus

- **`Menu` and `MenuEntry`** (`runelite/api/Menu.ts`) have RuneLite's methods, bottom entry first. `getPlayer()` and `getActor()` give the actor's wrapper (§4.5).
- **`MenuEntryAdded`** posts for each entry the game adds, from the bottom of the menu up. `client.getMenu()` holds the entries so far. It is not posted for an entry a plugin creates.
- **`PostMenuSort`** posts when the menu is complete, with entries whose type is over 1000 (Examine, Cancel, a plugin's own `RUNELITE`) below the rest. Reorder here to change the left click: the last entry is the one a left click runs.
- **`MenuOpened`** posts once as the right-click menu opens, before it is measured. Entries and submenus can still be added.
- **`MenuShouldLeftClick`** posts for a left click that would run the top entry. It is skipped when the menu opens anyway.
- **`MenuOptionClicked`** posts for a click with either button, before anything happens. Then the entry's own `onClick` runs, then the game's action unless the event was consumed. Client-only types (`RUNELITE*`) have no game action. A renamed entry still does what it did; one with a new type, identifier, param or item does the new thing.
- **Submenus:** `getSubMenu()` holds an op's sub-ops (a glory's Rub, a fairy ring's favourites) from `MenuEntryAdded` on. Each has the op's own type, and its number in the identifier: `number << 16 | op` for an interface op, `number << 24 | id` for an object's. A copy of one at the top of the menu is the left click. A low-priority op (`CC_OP_LOW_PRIORITY`, such as Rub on a glory in the backpack) opens the menu instead, so give its copy `setType(MenuAction.CC_OP)`.
- **Where they come from:** `runelite/impl/MenuEventSource.ts`, through the hooks in `ui/menu/menuEvents.ts`. Entries (`runelite/impl/MenuImpl.ts`) wrap a copy of each `SimpleMenuEntry`. With no subscriber the lists pass through untouched.
- **Differences from RuneLite:**
  - RuneLite builds one menu a client tick. We build the world's each frame and that of the interface element under the mouse each tick, and build again for a click or to open. `MenuEntryAdded` and `PostMenuSort` can therefore post more than once a tick, so handlers must not count them.
  - A change to `getMenu()` outside `MenuEntryAdded`, `PostMenuSort` and `MenuOpened` is lost.
  - "Walk here" has the scene tile in `getParam0/1`; RuneLite's has the mouse position.
  - An item slot's `getWidget().getId()` is the slot's own id. `getParam1()` is its component, as in RuneLite.
  - The older `transformMenuEntries` hooks run between `MenuEntryAdded` and `PostMenuSort`.
- `client.createMenuEntry(idx)`, `getMenuEntries()`, `setMenuEntries()` and `getMenu()` run during the event cycle.
- `menuentryswapper` uses the new events. `transformMenuEntries` stays for Distant World and Summoning, and for the client's own overlays and replay player.

### 4.10 Other managers (Phase 5, ordered by usage)

| Service | Implementation |
|---|---|
| `ClientThread` | Built. `invoke` runs at once; `invokeLater` before the next `ClientTick`, `invokeAtTickEnd` before `PostClientTick`; a task returning false runs again next tick |
| `ItemManager` | `getItemComposition` (cache ObjType), `getItemPrice` (GE price we already use for ground items/market), `getItemStack`, `getImage(itemId, qty, stackable)` (render item icon via existing `ui/item` icon renderer into `BufferedImage`), `canonicalize` |
| `Notifier` | `notify(msg)` / `notify(Notification, msg)`: in-game chat message plus browser `Notification` (after permission is granted) plus optional sound/tray flash. Config lives in the `runelite` group as in RuneLite. |
| `ChatMessageManager` | `queue(QueuedMessage)`, `ChatMessageBuilder`; per-type chat colours from config |
| `ChatCommandManager` | `registerCommand("!kc", …)`. For a private server this is mostly local. |
| `SpriteManager` | Built (§4.19), without `addSpriteTo`, which is for Swing |
| `SkillIconManager` | Built (§4.26) |
| `KeyManager`/`KeyListener`, `HotkeyListener`, `MouseManager`/`MouseListener`/`MouseWheelListener` | Built (§4.18): before the client's hotkeys and the game; `consume()` keeps the event from them |
| `ClientToolbar` + `NavigationButton` | becomes `SidebarStore` entries (`ClientSidebarPluginDefinition` is already this shape); `panel` is a React component |
| `ChatboxPanelManager` | `openTextInput(prompt).onDone(cb).build()` over the CS2 input dialog we already have |
| `WorldMapPointManager` | pins on `game/worldMap` |
| `ScheduledExecutorService` | `schedule`, `scheduleAtFixedRate`, `submit` over timers |
| `Gson`/`OkHttpClient` | `JSON` / `fetch`, with a tiny `Gson` shim (`toJson`/`fromJson`) so ported config parsing compiles |

- `Constants` (`@runelite/api`), `ColorScheme` and `JagexColors` (`@runelite/client/ui`): RuneLite's fixed numbers and colours under their own names. `GAME_FIXED_SIZE` is a plain `{ width, height }`.

### 4.11 Bootstrap — `client/runelite/client/RuneLite.ts`

This constructs the singletons and the injector, binds `impl/` emitters to engine sources, loads core plugins, mounts the overlay canvases, and registers the hub panel. `OsrsClient` calls `RuneLite.start(this)` once its stores exist. Afterwards it no longer constructs or references any plugin by name.

### 4.12 Scene and objects — `impl/Scenes.ts`, `impl/TileObjectImpl.ts`, `impl/SceneEventSource.ts`

`scenesOf(client)` reads the objects from the index each map square keeps of its locs (`tileLocIdsByLevel` and its two companions), which WebGL and WebGPU both have.

- **One object per spawn**, as for actors (§4.5): the spawn event, the tile and the despawn event give the same one. What stays through a rebuild or a region load is still the same object.
- **`getId()` is the id in the scene.** A multiloc's current form is `getObjectDefinition(id).getImpostor()`.
- **`Tile.getGameObjects()`** also has a larger object whose south-west corner is on another tile. The array has no empty places, unlike RuneLite's.
- **A scene is 104x104 tiles** from the base the server sent, also when the renderer shows more. An object that reaches over the edge is not in it. A boat's deck is its own scene.
- **The convex hulls** go around the model the renderer draws. `getClickbox()` is the hull of the whole object, where RuneLite follows the model's outline more closely. On a boat both are null.
- Missing: a decoration's offsets. What an object plays is in §4.27, and taking one out in §4.33.

**The events** (`impl/SceneEventSource.ts`), all opt-in (§4.1):

- **A map square that loads** posts a spawn for each of its objects: tile by tile, and on a tile the wall, its decoration, the ground object, then the game objects.
- **A change** posts all of its despawns, then its spawns. The scene already has all of the change when the first handler runs.
- **A map square that goes** posts its despawns at the next client tick. A renderer that builds a square or an instance again can take the old one away first; when it is back by then, only what differs is posted.
- **A logout and `GameState.LOADING`** forget the scene without despawns, as plugins clear their lists there. Everything spawns again when the server has placed the player.
- **Nothing is worked out** while no plugin subscribes to any of the eight, except on a square whose objects a plugin has read: those that go must not come back as the same object.
- **Known differences:** our client doesn't post `LOADING` on a region load. Instead, what leaves the scene despawns, what enters it spawns, and the rest posts nothing. An object the server sends again unchanged posts nothing, where RuneLite posts both events. A change is posted when the renderer has rebuilt the square, a fraction of a second after the packet, so it can come after that tick's `GameTick`.

### 4.13 Ground items, projectiles, tile graphics and boats

All of these events are opt-in (§4.1).

**Ground items** (`impl/GroundItems.ts`, from `GroundItemStore`)

- **One `TileItem` per stack**, from its spawn to its despawn. After that it keeps its last values.
- **`ItemQuantityChanged`** is posted before the item's own quantity changes, as in RuneLite.
- **`Tile.getGroundItems()`** has the most valuable stack first, and is null when there are none. `getItemLayer()` only has `getHeight()`.
- **A login** posts a spawn for every item in the scene, and a logout nothing. A region load only posts what enters the scene and what leaves it, although the server sends every item again.
- **`getVisibleTime()` and `getDespawnTime()`** are the server's ticks, 0 when it doesn't say.

**Projectiles** (`impl/ProjectileImpl.ts`, from `ProjectileManager`)

- **`ProjectileMoved`** is posted each client cycle a projectile flies, before it moves. Its position is the centre of the target's tile, or null when the scene doesn't have it.
- **The source, target, heights, slope and start distance** are the ones the server sent, also when a raised deck or another plugin moves where the shot is drawn.
- **`createProjectile`** in both forms adds the projectile to the scene, so `getProjectiles().addLast()` does nothing. Its first `ProjectileMoved` comes with the other projectiles', not from inside the call. `setEndCycle(0)` takes one out before it is drawn again. The older form's `startZ` isn't used.

**Graphics on tiles** (`impl/GraphicsObjectImpl.ts`, from `GfxManager`)

- **`GraphicsObjectCreated`** is posted when the packet arrives, which can be before it starts. Graphics on actors have `GraphicChanged` (§4.5).
- **`finished()`** is true once it has played, also while our client still draws it to bridge a gap to the next one.

**World views and boats** (`impl/SceneEventSource.ts`, `impl/WorldEntityImpl.ts`, from `WorldViewManager`)

- **`WorldViewLoaded`** comes before what is in the scene spawns, and `WorldViewUnloaded` when it goes. What was in it posts no despawns.
- **`WorldEntitySpawned`** is posted once the server has said where the boat lies. A boat that is built again (a facility, another sail) posts a new `WorldViewLoaded` and stays the same `WorldEntity`.
- **Known difference:** RuneLite posts `WorldEntitySpawned` before that boat's `WorldViewLoaded`. Here it comes after, so `worldEntities()` doesn't have a new boat yet while its `WorldViewLoaded` is handled.
- **Known difference:** a region load in the main world posts neither world view event, because our scene moves instead of loading again (§4.12). RuneLite posts both.

### 4.14 Interfaces, sounds and sizes

All of these events are opt-in (§4.1).

- **`WidgetClosed`** is posted before the interface goes, while its widgets can still be read. One mounted inside it follows. `isUnload()` is false when the same interface opens again at once, or when the layout changes. A logout posts one for every open interface.
- **`SoundEffectPlayed`** is a sound at the player: one of the interface, or of the player's own animation. **`AreaSoundEffectPlayed`** is one in the scene, with its scene tile, or its deck tile on a boat. Our map draws scenery beyond the scene, and its sounds post nothing. `consume()` keeps the sound from playing.
  - The source is the actor whose animation or graphic makes the sound, and null for a sound the server or a script plays.
  - As in RuneLite, a muted kind of sound posts nothing.
- **`client.playSoundEffect(id, volume)`** plays at `volume` only when the player muted sound effects, and posts no event.
- **`FakeXpDrop`** is posted when the server runs the cache's script 2091, as it does for a blocked hit in Bounty Hunter.
- **`ResizeableChanged`** and **`CanvasSizeChanged`** come on the client tick after the change. The login screen has no layout, so it changes nothing.
- **`WidgetDrag`** is posted each client cycle of a drag, and once more as the button is let go, before the drop. `client.getMouseCurrentButton()` is 0 then.
- **`ProfileChanged`** comes after a `ConfigChanged` for each setting that differs. Our client restarts the plugins for the new profile, and posts it once they run again. RuneLite keeps them running.
- **`ClientShutdown`** is posted when the page closes (`pagehide`). A browser doesn't wait for `waitFor()`, so a plugin has to save in the handler itself.

### 4.15 Building widgets

`Widget` has all of RuneLite's methods except `getFont()`. A plugin can change a component, or add its own to any layer:

```ts
const button = client.getWidget(InterfaceID.BANKMAIN, 1)!.createChild(-1, WidgetType.GRAPHIC);
button.setSpriteId(SpriteID.BANKBUTTON_ARROW_GREEN).setOriginalX(4).setOriginalWidth(20).setOriginalHeight(20);
button.setAction(0, "Search");
button.setOnOpListener((event: ScriptEvent) => this.search(event.getOp()));
button.revalidate();
```

- **Listeners** take a script id and its arguments, or a function. What a `getOn*Listener` returns can be passed back. An error in a function is logged and stops nothing.
- **Looks** change at once. **Place and size** take effect on `revalidate()`.
- **Identity:** a component is the same object for as long as it is loaded. A script-created child has its component's id, and its slot as `getIndex()`.
- **`getChildren()`** gives the script-created children by slot, with null in an empty one. `getStaticChildren()` gives the components inside, and `getNestedChildren()` the interface mounted there.
- **Scripts:** `client.createScriptEventBuilder(...)` runs a script or a widget's listener with a source, target and op.
- **Selection and dragging:** `getSelectedWidget()`, `getDraggedWidget()`, `getDraggedOnWidget()` and `setDraggedOnWidget()`.

Different from RuneLite:

- `getBounds()`, `getWidth()` and `getHeight()` are canvas pixels, as an overlay needs. An interface can be drawn larger than its layout: `getLayoutWidth()` and `getLayoutHeight()` give the size in the units of `setOriginalWidth()`.
- Listeners run without `setHasListener(true)`.
- Click and op listeners on a backpack item don't run: the client sends those clicks itself.
- `setChildren()` throws for a child given in another slot than its own.
- `WidgetModelType.NPC_INDEX_CHATHEAD` isn't drawn as the head of the NPC with that index. Use `NPC_CHATHEAD` with the NPC's id.
- `WidgetModelType.PLAYER` shows the player standing or walking, without attacks and emotes.
- A script a plugin runs may always send packets, also without `setCanSendPackets(true)`.

### 4.16 Images, fonts and items

A `BufferedImage` is a canvas here, so whatever draws on a canvas makes one.

```ts
import iconUrl from "./icon.png";

private readonly itemManager = inject(ItemManager);
private readonly icon = ImageUtil.resizeImage(ImageUtil.loadImageResource(iconUrl), 16, 16);

render(graphics: Graphics2D): Dimension | null {
    graphics.setFont(FontManager.getRunescapeSmallFont());
    graphics.drawImage(this.icon, 0, 0);
    graphics.drawImage(this.itemManager.getImage(ItemID.ABYSSAL_WHIP), 20, 0);
    ...
}
```

- **Images load later.** `loadImageResource()` takes the URL that importing a picture gives. It and `ItemManager.getImage()` return an empty image that fills in. Draw it, or pass it to `ImageUtil`, right away: the overlay draws it again when it is there. `onLoaded()` tells a panel.
- **`imageChanged(image)`** makes overlays draw a canvas again that the plugin has drawn into since.
- **`ItemManager`** has `getItemComposition()`, `canonicalize()`, `getItemPrice()`, `search()`, `getImage()` and `getItemOutline()`.
- **`FontManager`** gives the game's own fonts.

Different from RuneLite:

- `getItemPrice()` is the guide price of the world the player is on, not the Wiki's. An untradeable item has none: RuneLite adds up its tradeable parts.
- `loadImageResource()` takes no class. An image that fails to load stays empty and is logged.
- `alphaOffset(image, float)` is `alphaScale()`: JavaScript can't tell it from the int one.
- `getItemComposition()` is null while the cache loads.
- `rotateImage()` keeps the size of the image, so its corners can fall outside. Java makes it bigger on two sides.
- Without `getItemStats()`, `ImageUtil.getImageSpritePixels()` and `AsyncBufferedImage.addTo()`, which is for Swing: put the canvas itself in a panel.

### 4.17 Chat messages and notifications

```ts
private readonly chatMessageManager = inject(ChatMessageManager);
private readonly notifier = inject(Notifier);

onChatMessage(event: ChatMessage): void {
    if (event.getType() !== ChatMessageType.GAMEMESSAGE) return;
    event.getMessageNode().setValue(`${event.getMessage()} (${++this.count})`);
}

private tell(count: number): void {
    const text = new ChatMessageBuilder().append(ChatColorType.NORMAL).append("Kills: ")
        .append(ChatColorType.HIGHLIGHT).append(String(count)).build();
    this.chatMessageManager.queue(QueuedMessage.builder().type(ChatMessageType.CONSOLE).runeLiteFormattedMessage(text).build());
    this.notifier.notify(this.config.killNotification(), "Another one down");
}
```

- **`ChatMessage`** is posted for every line of the chatbox, once it is in it: the server's, public chat, a script's and a plugin's. `getMessage()` is the text as it came, also when another plugin has rewritten the line.
- **`MessageNode`** is the line. Its changes show when the chatbox next draws: call `client.refreshChat()` for a line that is already there.
- **`client.addChatMessage()`** adds a line at once, `ChatMessageManager` on the next client tick. On Tutorial Island the manager drops them, as in RuneLite.
- **`ChatColorType`** follows the message's type, the chatbox's background and the colours chosen in the game's settings. Game messages have no such colours, as in RuneLite: the tags show nothing there.
- **A `Notification` setting** has `Notification.ON` or `Notification.OFF` as its default and is a checkbox.
- **Group Ironman chat** has the types `CLAN_GIM_CHAT` and `CLAN_GIM_MESSAGE`, without the `|` that marks it.

Different from RuneLite:

- `Notifier` writes to the chatbox of a player who is logged in, and shows a browser notification when the game isn't in front. How a notification looks and sounds can't be set.
- There is no setting for the colours (RuneLite's Chat Color).
- A message queued while others are being added waits for the next tick.

### 4.18 Keyboard and mouse

```ts
private readonly keyManager = inject(KeyManager);
private readonly mouseManager = inject(MouseManager);

private readonly hotkey = new (class extends HotkeyListener {
    constructor(private readonly plugin: MyPlugin) {
        super(() => plugin.config.toggleKey());
    }

    override hotkeyPressed(): void {
        this.plugin.toggle();
    }
})(this);

private readonly mouse: MouseListener = {
    mousePressed: (event) => {
        if (event.getButton() === MouseEvent.BUTTON1 && this.box.contains(event.getX(), event.getY())) event.consume();
        return event;
    },
};

async startUp(): Promise<void> {
    this.keyManager.registerKeyListener(this.hotkey);
    this.mouseManager.registerMouseListener(this.mouse);
}
```

- **Listeners come first:** before the client's own hotkeys, Key Remapping and the game. A consumed event goes no further. Only an overlay that is being moved comes before the mouse listeners, as in RuneLite.
- **Unregister in `shutDown()`.** The managers don't know which plugin a listener is from.
- **Only the game's own keys** are passed on, not what is typed in a text field or a settings panel. At the login screen a key listener needs `isEnabledOnLoginScreen()`.
- **`keyTyped`** comes after `keyPressed`, also when that was consumed: consume both to keep a letter out of the chatbox, or extend `HotkeyListener`.
- **Consume a press and its release, or neither:** the game keeps the button held until it hears of a release.
- **Mouse positions** are in the game's pixels, as `client.getMouseCanvasPosition()`. A drag goes on outside the game.
- **`client.isKeyPressed()`** takes a `KeyCode`, a `KeyEvent` has `KeyEvent.VK_` codes: two different lists, as in RuneLite.

Different from RuneLite:

- The `VK_` codes are the browser's, as in a `Keybind`. Use the names: the numbers of Enter, Delete, Insert, Meta and the punctuation keys aren't Java's.
- `isKeyPressed()` is always false for Delete, Insert and the punctuation keys, which the client doesn't track.
- Touches aren't passed on, and neither is the text field a phone types in.

### 4.19 Info boxes, sprites, overlay menus and tooltips

```ts
private readonly infoBoxManager = inject(InfoBoxManager);
private readonly spriteManager = inject(SpriteManager);
private timer?: Timer;

private start(): void {
    this.infoBoxManager.removeInfoBox(this.timer);
    this.timer = new Timer(30, ChronoUnit.SECONDS, null, this);
    this.timer.setTooltip("Until the next wave");
    this.spriteManager.getSpriteAsync(SpriteID.COMBAT_SHIELD, 0, this.timer);
    this.infoBoxManager.addInfoBox(this.timer);
}

async shutDown(): Promise<void> {
    this.infoBoxManager.removeIf((box) => box.getPlugin() === this);
}
```

**Info boxes** (`client/ui/overlay/infobox/`)

- **They stand together** in one group until the player detaches some by right-click. That, and the direction of a group, is saved as in RuneLite.
- **Settings:** "Infobox size", "Outline infobox text" and "Overlay color" are in the client's settings. The colour is also that of panels and tooltips.
- **`Timer`** takes milliseconds or a `ChronoUnit`, and its getters give milliseconds.
- **Groups:** with Alt held, a group dropped on another one goes into it. "Delete" on a detached group does the same with the main one.
- **A click on a box's entry** posts `InfoBoxMenuClicked`. An entry without a callback also posts `OverlayMenuClicked`, as an overlay's does. Both events are opt-in (§4.1).
- **Different from RuneLite:** `getName()`, which a detached box is saved under, is the plugin's key and not the class's name, which a published plugin loses. A plugin whose boxes should detach one by one overrides it. The entries show without Shift held. `LoopTimer` is missing.

**Sprites** (`client/game/SpriteManager.ts`)

- **`getSprite(SpriteID, file)`** is null until the cache has loaded, so use `getSpriteAsync` in `startUp()`. It warns once and gives up when the cache has no such sprite. Everyone gets the same image: don't draw into it.
- **`client.getSpriteOverrides()`** draws a plugin's picture in place of the game's, at once and without `getWidgetSpriteCache().reset()`. A plugin takes its own out in `shutDown()`. The world's own sprites (`widgets/gl/spriteOverrides.ts`) come back then.
- **Only interfaces** draw overrides. The login screen, chat icons and the sprites over the scene don't.

**Tooltips:** `tooltipManager.add(new Tooltip(text))` in an overlay's `render()` shows it for that frame, as in RuneLite. One added in `onBeforeRender` shows too, one added in `onClientTick` doesn't. A function that gives one each frame works too. `new Tooltip(component)` is missing.

### 4.20 Drawing on items and after an interface

```ts
class RuneMarks extends WidgetItemOverlay {
    constructor() {
        super("runemarks");
        this.showOnInventory();
        this.showOnBank();
    }

    renderItemOverlay(graphics: Graphics2D, itemId: number, widgetItem: WidgetItem): void {
        if (itemId !== ItemID.NATURERUNE) return;
        const { x, y } = widgetItem.getCanvasBounds();
        graphics.setColor(Color.YELLOW);
        graphics.drawString(String(widgetItem.getQuantity()), x, y + 30);
    }
}
```

- **`WidgetItemOverlay`** (`client/ui/overlay/`) draws on every item on screen in the interfaces named in the constructor: `showOnInventory`, `showOnBank`, `showOnEquipment`, `showOnInterfaces(group...)`. What it draws on a half scrolled item is cut off with it, and what it draws on a dragged item goes over the rest.
- **`drawAfterInterface(group)` and `drawAfterLayer(component)`** in the constructor of any overlay draw it right after that, so an interface that opens over it covers it. It isn't rendered while the interface is closed or hidden. With `OverlayLayer.MANUAL` it draws only there, with another layer also in that layer. Use them with `OverlayPosition.DYNAMIC`, as the overlay isn't placed in a corner.
- **Clips:** `Graphics2D` has `setClip`, `clip`, `clipRect`, `getClip` and `getClipBounds`. A clip is always a rectangle: of a circle or a polygon it is the box around it. `getClip()` is null until one is set.
- **Different from RuneLite:** the items of an interface that is opened inside the named one aren't included. Name that interface too. An overlay is rendered once a frame for each interface that is open, once more when an item moved as it was drawn, and twice while an item is dragged, so don't count frames in `render`.

### 4.21 Placing, moving and resizing overlays

```ts
startUp() {
    this.overlayManager.add(this.overlay);
    // After `add`, which reads the saved place.
    const { overlay } = this;
    if (!overlay.getPreferredLocation() && !overlay.getPreferredPosition()) overlay.setPreferredLocation(new Point(300, 200));
}
```

- **The player, with Alt held:** drags an overlay, drops it in a corner, drags an edge of a resizable one, or right-clicks it to put it back. An `OverlayPanel` is resizable, any other overlay after `setResizable(true)`. `setMinimumSize` is 32 by default.
- **The plugin** has `setPreferredLocation` (canvas pixels), `setPreferredPosition` (a corner) and `setPreferredSize`. A location goes before a corner. Nothing is saved until `overlayManager.saveOverlay(overlay)`; `resetOverlay(overlay)` forgets it all.
- **What the player may do:** `setMovable`, `setSnappable`, `setResettable`, and `setDragTargetable` with `onDrag(other)`, for an overlay that takes another one dropped on it. Both need `setDragTargetable(true)`.
- **`render`** draws at `getPreferredSize()` when that isn't null. An `OverlayPanel` does so itself.
- **`DYNAMIC` overlays** can be moved when they return a size and ask for it: `setPosition(DYNAMIC)`, and the constructor with it, turns `setMovable` and `setSnappable` off, and any other position turns them on. So call those after it. One with a location draws from there, over the interfaces, in canvas pixels.
- **`revalidate()`** is called after a reset, in another corner and with another profile.
- **Saved** in the `runelite` group under RuneLite's keys: `<name>_preferredLocation`, `_preferredPosition`, `_preferredSize`, `_originX` and `_originY`. Our offsets are in layout units. An overlay that the player dropped in its own corner saves nothing, so a plugin can't tell it from one that was never moved.
- **A location the player chose** counts from the side of the screen it is at, as in RuneLite, so `getPreferredLocation()` isn't in canvas pixels then: use `getBounds()`.
- **Different from RuneLite:** a size the plugin set stays when the overlay is added or reset, where RuneLite forgets it. The player's moves don't go through `setPreferredLocation` and `setPreferredSize`, so a plugin that overrides those doesn't see them. Missing are the positions `TOOLTIP` and `DETACHED`, `getParentBounds`, `onMouseOver`, `setDynamicFont` and another key than Alt.

### 4.22 Small helpers

- **`client/util/`:** `WildcardMatcher`, `QuantityFormatter`, `LinkBrowser.browse` and the rest of `Text`. `Text.titleCase` takes an enum's name, as an enum is a string here.
- **`api/`:** `Experience`, `EquipmentInventorySlot`, `WorldArea` with `WorldPoint.toWorldArea()` and `Actor.getWorldArea()`, `ItemContainer.find` and `count()`. `WorldPoint` has `distanceTo(area)`, `isInArea` and `isInArea2D`.
- **Plain numbers:** `MenuAction`, `GameState` and `EquipmentInventorySlot` are the number that Java gets from `getId()`, `getState()` or `getSlotIdx()`. The coverage script doesn't count those three as missing. `MenuAction.of(id)` gives `UNKNOWN` for a number it doesn't know.
- **`client.isClientThread()` and `isGpu()`** are always true.
- **Different from RuneLite:** `LinkBrowser.browse` needs a click, or the browser may block the tab. `distanceTo` across planes is `Number.MAX_SAFE_INTEGER`, as on `WorldPoint`.
- **Missing:** `LinkBrowser.open` (a folder) and `Experience.getNextCombatLevel...`.

---

### 4.23 Settings per character

`configManager.setRSProfileConfiguration(group, key, value)` saves a value for the logged-in character, and `getRSProfileConfiguration` reads it back. For Java's `Integer.class` give `Number`, `Boolean`, `String` or an enum as the last argument, as with `getConfiguration`. An enum is found by its value or its name.

- **Which character:** the account (`client.getAccountHash()`) and the kind of world (`RuneScapeProfileType.getCurrent(client)`). The server sends no account number, so the hash is made from the server and the login name. The same name on another server is another character. A new display name changes nothing.
- **When:** the client names the account as it enters the world, before the server sends any of its variables, so a handler of `VarbitChanged` can save them. From the accepted login until then (the player may be picking a character) nobody is logged in: the hash is -1 and nothing is saved. A reconnect keeps the character, and its variables go to 0 until the server has sent them again. `getRSProfileKey()` then has the character if it has settings; a new one gets its key on the first game tick, or with the first value saved. A logout keeps it, so a plugin can still save on `LOGIN_SCREEN`.
- **Events**, all opt-in: `AccountHashChanged`, `WorldChanged` and `RuneScapeProfileChanged`. The config manager changes character first, so the other two find the new one.
- **Stored** as `rl.rsprofile.<group>.<key of the character>.<key>`, apart from the config profiles: switching, copying or exporting one leaves them alone. `ConfigChanged.getProfile()` tells such a change from an ordinary setting of the same name.
- **`client.getWorldType()`** is a `Set`, from the flags in the server's `/api/world-info` and whether it is a members world. These flags can arrive after the login; `WorldChanged` follows then, and what was saved before it stays with the earlier kind. The client remembers a special world's flags, so this only concerns a first visit, a world that changed its kind and a browser that stores nothing. A WebRTC world only says whether it is a members one.
- **`client.getWorld()`** is the number in the world list, or the first free one for a server that isn't in it.
- **Different from RuneLite:** a config profile's id is text, and a character can't have a config profile of its own. `RuneScapeProfile.getDisplayName()` is the login name. A change that another tab makes for another character posts no `ConfigChanged`.

### 4.24 Where one can walk and see

`worldView.getCollisionMaps()[plane].getFlags()[x][y]` has the flags of a scene tile, to test with `CollisionDataFlag`. `client.getCollisionMaps()` gives the main world's.

- **Up to date when asked for:** a square that loads, a door that opens (once the renderer has built it) and a region load are in the next `getFlags()`. Ask again rather than keep the arrays. They are only filled after such a change, and only when somebody asks.
- **Not loaded:** a tile whose map square hasn't come has only `0x40000000`, and one in a chunk that an instance leaves empty has it too. The main scene's outer tiles (one south and west, five north and east) are closed, `0xffffff`. Both are as in the game.
- **Who stands where** is not in the flags, although our renderers mark it in theirs.
- **`worldArea.canTravelInDirection(worldView, dx, dy, condition?)`** tells whether something that large can step one tile. `condition` is asked about the tiles it steps onto, for example to keep NPCs apart.
- **`worldArea.hasLineOfSightTo(worldView, areaOrPoint)`** follows the game's straight line between the edges. The other way round can differ, and areas that overlap don't see each other.
- **Different from RuneLite:** a boat's flags start at its deck, as its tiles do; in RuneLite the game's border of one tile comes first. Off the scene both methods answer `false`, where RuneLite's can throw. Roof and floor pieces (shapes 12 to 21) never block here; in the game those that stop walking do, nearly all upstairs. `hasLineOfSightTo` also looks over upstairs tiles without a floor, which RuneLite passes over.

### 4.25 Outlines around models

`inject(ModelOutlineRenderer).drawOutline(target, outlineWidth, color, feather)`, called from an overlay's `render`, outlines an NPC or a tile object. `npc.getConvexHull()` is the shape to draw or click instead.

- **A frame later:** our scene is drawn before the overlays, so the outline comes with the next frame, around the model as it is then. It stays until the overlays render again, which on a low graphics preset is not every frame. Calls outside an overlay show for one such round. They end when the scene is left.
- **The look:** `outlineWidth` canvas pixels (50 at most) around the model, half a pixel more on slopes, fading out over the outer part that `feather` (0 to 4) asks for. Overlays draw on top of it. The hooks `npcOutlines()` and `locOutlines()` give the same outline with a `feather`, and the older soft glow without one. Past about 20 pixels, gaps show around thin parts.
- **Through walls:** yes, as in RuneLite.
- **Cost:** models off the canvas are left out, and the edge is only looked for in the part of the canvas around the model.
- **On a boat:** an object's outline follows the boat, also one the player isn't on.
- **Not there:** players, ground items, graphics objects and `RuneLiteObject`s. A player can be given, and isn't outlined. `getConvexHull()` is `null` on a deck, as an object's is.

### 4.26 Looking things up in the game's data

- **Params:** `getIntValue(ParamID.X)` and `getStringValue` on an item, NPC, object or struct (`client.getStructComposition(id)`) give its own value, or the param's default when it has none. That default is 0, -1 or another number, so compare with the right one: `ParamID.CLUE_SCROLL`'s is -1.
- **The database:** `client.getDBTableField(row, DBTableID.Quest.COL_DISPLAYNAME, 0)[0]`. A column can hold several values, each with parts; the last argument picks the part, and the result has it for every value. `getDBRowsByValue` finds rows by one part, each row once (RuneLite can repeat one), `getDBTableRows` lists them all.
- **What the server sends counts:** structs and single rows a game mode replaces are read as the scripts read them. As in the scripts, a search looks only through the cache's rows.
- **Prayers:** `client.isPrayerActive(Prayer.PIETY)`. A `Prayer` is its varbit here, so a port drops `getVarbit()`.
- **The hint arrow:** `hasHintArrow`, `getHintArrowType` (`HintArrowType`), `getHintArrowPoint`, `getHintArrowNpc` and `getHintArrowPlayer` tell of the server's arrow too. `clearHintArrow` still removes only an arrow a plugin set.
- **The minimap:** `getMinimapZoom` (pixels per tile) and `getCameraYawTarget` (16384 to a turn) are what ours is drawn with.
- **Icons:** `inject(SkillIconManager).getSkillImage(SkillId.Slayer, true)` is the game's own icon, made smaller for a small one. RuneLite ships its own small ones. `image.addTo(img)` shows any loading image in an `<img>` of a panel.
- **Not there:** `setValue` on params, which comes with `PostStructComposition`, and `getLongValue`.

### 4.27 What objects play, and the tiles around the scene

- **An object's animation:** `object.getRenderable() instanceof DynamicObject` for one that animates or has several forms. Its `getAnimation()?.getId()` is what it plays now, null when it stands still. The scene is drawn from the same state, so this also follows what the server makes an object play. Every kind of tile object has `getRenderable()`. A corner wall or two-sided decoration has one here, where RuneLite has two.
- **An actor's frame:** `actor.getAnimationFrame()` goes with `getAnimation()`.
- **Around the scene:** `scene.getExtendedTiles()` adds the 40 tiles on each side that are drawn too, so scene tile (x, y) is at `[x + 40][y + 40]`. No spawn events are posted for what stands there: look again after `GameStateChanged`. In an instance they are there but empty, and a boat has only its own tiles.
- **Directions:** `new Angle(actor.getOrientation()).getNearestDirection()`. A `Direction` is its name here, so a port that uses `ordinal()` keys by the name instead.
- **The follower:** `client.getFollower()`, null when it isn't in view.
- **Streams:** `worldView.npcs().stream()` gives an array, so `filter` and `map` work as they are; `findFirst()` becomes `find` or `[0]`.
- **Not there:** `getModel()` and a `DynamicObject`'s frame.

### 4.28 More small helpers

- **Scheduled methods:** Java's `@Schedule(period = 5, unit = ChronoUnit.SECONDS)` is `static schedule = { refresh: { period: 5, unit: ChronoUnit.SECONDS } }` on the plugin class. They run between client ticks while the plugin is on. `asynchronous` is left out: there is one thread.
- **Options on players' menus:** `inject(MenuManager).addPlayerMenuItem("Inspect")`, and `removePlayerMenuItem` in `shutDown`. A click posts `MenuOptionClicked` with type `MenuAction.RUNELITE_PLAYER` and the player's index as its id. The server keeps the first four of the eight places. When it takes the place of a plugin's option, that option moves. With no free place it waits until one comes free.
- **Sounds of a plugin's own:** `inject(AudioPlayer).play(sound, gain)` with an imported file's address or its bytes, and the gain in decibels. The browser plays nothing before the first click or key. They also play while the page is in the background, but not in Edit mode.
- **A bar:** `ProgressBarComponent`, alone or in a `PanelComponent`.
- **Fonts:** `config.font().getFont()` for `graphics.setFont()`, `FontID` for `widget.setFontId()`.
- **Time:** `new Timer(5, RSTimeUnit.GAME_TICKS, ...)`. A unit is its length in milliseconds.
- **Names for the same thing:** `event.getActionParam()` and `getWidgetId()` on a menu click are `getParam0()` and `getParam1()`.

### 4.29 Marking NPCs

- **Highlights:** `inject(NpcOverlayService).registerHighlighter(this.highlighter)` in `startUp` and `unregisterHighlighter` with the same function in `shutDown`. Java's `this::highlight` is a field here: `private readonly highlighter = (npc: NPC) => ...`. It gives `HighlightedNpc.builder().npc(npc).highlightColor(color).hull(true).build()`, or null for an NPC to leave alone. Call `rebuild()` when what it looks at changes.
- **Hidden NPCs:** `npc.getId()` is the id of the form the player's varbits give an NPC, and -1 while they hide it. `getTransformedComposition()` is null then, and it isn't marked. Older plugins' `npc.id` stays the id before that.
- **On a boat** tiles, hulls, names and minimap dots don't draw yet.
- **Dying:** `inject(NpcUtil).isDying(npc)` also knows the NPCs that reach no hitpoints without dying, such as a gargoyle before it is smashed. `npc.setDead()` is there too.
- **Cost:** the service listens and draws only while there is a highlighter, `NpcUtil` from the first time a plugin injects it. The injector makes both then (`provideLazy`).
- **Not there:** RuneLite's list of extra NPC ids that it downloads (`RuntimeConfig`).

### 4.30 Stats, the world map, and starting late

- **Item stats:** `itemManager.getItemStats(id)` gives `ItemStats` and, for what can be worn, `getEquipment()` with the attack, defence and strength bonuses and the attack speed. Null for a note.
- **NPC health:** `inject(NPCManager).getHealth(npcId)`. Null when the cache has none, which is so for about 75 monsters whose health the game keeps to itself, such as the Great Olm, Zebak and the Moons of Peril. For about 150 others the cache and this server's own list differ, for example 13 and 57 for a Paladin.
- **Source of both:** RuneLite downloads the numbers from its own server. Here they come from the game's cache, which also has the items a world adds. The cache doesn't have Grand Exchange buy limits, so `getGeLimit()` is 0. A few retired items have no bonuses there. A salamander has no ranged strength of its own: that is its tar's.
- **World map:** `client.getWorldMap()` has the place in the middle, the pixels per tile as drawn now, `setWorldMapPositionTarget`, and whether a place is on the map that is shown. Its places are those on the map, as in RuneLite.
- **Starting late:** `inject(GameEventManager).simulateGameEvents(part)` gives an object with `on<Event>` methods, and nobody else, the events for what is there already: item containers, NPCs, players, objects, ground items and boats. Newer events need `static subscribe` there too. `client.getItemContainers()` has the containers.
- **Not there:** `getWorldMapRenderer` and `initializeWorldMap`, which no plugin we looked at uses.

### 4.31 Loot, chat commands, and more small helpers

- **Loot:** `NpcLootReceived` and `PlayerLootReceived` say which ground items came from which kill. The game doesn't tell the client, so `LootManager` works it out as RuneLite does: the items that came where an NPC stood, in the tick it died. Bosses that drop elsewhere have their own places. It starts to look when a plugin first subscribes to one of these events or injects it, and doesn't stop after that. `getItemSpawns(point)` has a tile's new items until the end of `GameTick`.
- **Different from RuneLite:** coins that join your own fresh pile count too, as this server adds them to it. Your item that turns public is not new loot, though the server sends it again. A boss's dead form also counts when the server sends it as a new NPC. The places of Vorkath's, the Kraken's and the wall beasts' loot are this server's. Loot on a boat's deck counts.
- **Not found:** loot that falls while the NPC's body stays, such as Araxxor's and the Royal Titans'. RuneLite's `LootManager` has no case for those either.
- **`ServerNpcLoot`:** what the server tells the game's own loot tracker (script 7192), pickpockets included.
- **`LootReceived`:** the Loot Tracker plugin is to post this one, as in RuneLite. Nothing posts it until that plugin does.
- **Chat commands:** `inject(ChatCommandManager).registerCommand("!kc", (event, message) => ...)`, and `registerCommandAsync` to run it after the line is in the chatbox. RuneLite's third argument, which can hold back what you send, is not there.
- **`client.getUsername()`:** the name of the last account that entered the world, as it was first written. `UsernameChanged` comes with another account, not with each letter typed on the login screen.
- **Small ones:** `SplitComponent`, `OSType`, `getSkillExperiences`, `getRealDimensions`, `PluginManager.isPluginEnabled` and `isPluginActive`, `MenuOpened.setMenuEntries`, and the getters of `PluginMessage`.

### 4.32 Chat icons and screenshots

- **Chat icons:** `<img=N>` in chat and menu text shows the icon at N. Add yours with `client.setModIcons([...client.getModIcons(), sprite])`; its place is the old length. `ImageUtil.getImageIndexedSprite(image, client)` makes the sprite, also from an image that is still loading. At most 255 colours, and a pixel is there or not.
- **Different from RuneLite:** `getModIcons()` gives a copy, so a change to the list counts only after `setModIcons`. The list has at least 256 places, as a world can send icons for those (`customModIcons`). Empty places have an empty sprite. Of a world's own icon only the size is told. Pure black is drawn, where RuneLite leaves it out.
- **After a plugin stops,** its icons stay, as in RuneLite: chat lines still name them.
- **The next frame:** `inject(DrawManager).requestNextFrameListener((image) => ...)` gives the game as the player sees it, without the client's sidebar. Asking again in the listener gives the frame after that one.
- **Screenshots:** `inject(ImageCapture).takeScreenshot(...)` has the browser download the picture. A page can't choose a folder, so `subDir` does nothing, and the browser can ask the player to allow it. `ScreenshotTaken` has the file's name and the picture.
- **`RuneLiteAPI`:** its `GSON` and `CLIENT` are `JSON` and `fetch`.

### 4.33 Hiding scenery, players and NPCs

- **Take an object out:** `scene.removeGameObject(object)`, or `tile.setGroundObject(null)`. It isn't drawn, can't be clicked and isn't on its tile any more, and plugins see it despawn at once. It still blocks the way. An object around the 104x104 scene (`getExtendedTiles`) can't be taken out.
- **How long:** until the object really goes, leaves the 104x104 scene, or the scene is loaded again.
- **Bring all back:** `client.setGameState(GameState.LOADING)`, as plugins do when they stop. `LOADING` comes at once. At the next client tick every object and ground item spawns again, also on boats, then `LOGGED_IN` comes. Other states do nothing.
- **Leave out of the picture only:** `inject(RenderCallbackManager).register({ drawObject, addEntity })`. Unregister it when the plugin stops. `drawObject(scene, object)` is asked when an object comes and after every `GameTick`. `addEntity(actor, ui)` is asked several times a frame: with `ui` off for the model and the clicks, with it on for what hangs over the actor.
- **A region load posts no `LOADING` or `LOGGED_IN` here.** What was hidden and is still in the scene stays hidden. A plugin that hides on `LOGGED_IN` must hide in `GameObjectSpawned` too, for what comes in later.
- **Different from RuneLite:**
  - The client builds the scenery again without the object, so it shows for a moment first. The minimap keeps it, and so do its HD light and its ambient sound.
  - `drawObject` changes count at the next game tick. It isn't asked about what lies around the 104x104 scene. There is no `drawTile`.
  - `addEntity` is asked about players and NPCs, not about projectiles and graphics.
- **In the client:** the `hideActor` hook has a third argument, `overheads`, and the new `hiddenLocs` hook names the objects to leave out. An actor hidden by `hideActor` can't be clicked either.

### 4.34 Models, and where they are on the canvas

`actor.getModel()` and `tileObject.getRenderable().getModel()` give the corners and faces of what the renderer shows now, with RuneLite's axes: X east, Y height (negative upwards), Z north.

- **On the canvas:** `Perspective.modelToCanvas(client, count, x, y, z, orientation, model.getVerticesX(), model.getVerticesZ(), model.getVerticesY(), x2d, y2d)` fills `x2d` and `y2d`, with `BEHIND_CAMERA` for a corner that isn't in front of the camera. Mind the order: north comes before height.
- **Where an actor stands:** `getFootprintTileHeight(client, location, plane, actor.getFootprintSize()) - actor.getAnimationHeightOffset()` is the height its model is drawn at (`getTileHeight` is a smooth blend, so not on uneven ground), and `getCurrentOrientation()` its turn.
- **Where a click hits:** `Perspective.getClickbox(client, view, model, orientation, x, y, z)`. For a player or an NPC of one tile that is the box around it; for anything else it is the area within 5 pixels of its faces. That one is a `Shapes`: several outlines, in which one inside another is a hole. `graphics.draw` and `fill` take it as any shape.
- **Which side of a face you see:** it faces you when its three corners go counterclockwise on the canvas, so `(bx - ax) * (cy - ay) - (by - ay) * (cx - ax) < 0`. Hidden faces have `getFaceColors3()[i] === -2`.
- **Ask again every frame.** The arrays belong to the client's model cache: read them, don't write to them. Only an object's face colours can be written (§4.37), and asking for those has the client compare them every client tick until the object goes, so ask only for the objects you need.
- **Different from RuneLite:** an object's model is flat where the scene bends it over sloping ground. With Animation Smoothing on, an NPC's model is the last whole frame, not the blend on screen. A `TileObject`'s own `getClickbox()` is still the hull around it. On a boat's deck nothing has a place on the canvas. Model textures, normals and drawing a model yourself are not there.
- **The ground:** `scene.getExtendedTileSettings()` and `getTileHeights()` have the tiles of `getExtendedTiles()`, so tile (x, y) of the scene is at `[plane][x + 40][y + 40]`. They are read again only after a map square changed.
- **Also new:** `inject(Hooks)` has RuneLite's older `registerRenderableDrawListener`, and `pluginManager.startPlugin(plugin)` and `stopPlugin(plugin)` run or halt another plugin without switching it on or off. Both post `PluginChanged` and resolve when that is done. One that the world needs isn't halted.

### 4.35 The camera

- **Where it is:** `getCameraX/Y/Z()` in local units, with y north and z the height, `getCameraPitch()` and `getCameraYaw()` with 16384 to a turn. The same with `Fp` are exact, and their angles are in radians. With `getScale()` (also `get3dZoom()`) and the viewport that is all RuneLite's own drawing formula takes.
- **What it turns around:** `getCameraFocalPointX/Y/Z()`. Mind the order: here y is the height and z goes north, as in RuneLite.
- **The free camera:** `setCameraMode(1)` is the game's own. It turns around a point that W, A, S and D move and R and F raise and lower. Shift does so slowly, at the speed a script sets, and Escape ends it, as does leaving the world. `setFreeCameraSpeed()` sets the usual speed (12), and `setCameraFocalPointX/Y/Z()` put the point somewhere; without the free camera those throw. The `OculusOrb` names are older ones for the same.
  - Meanwhile letters type nothing, and sounds are still those around the player.
  - A plugin that places the camera itself (`handleCameraFollow`, as First Person and Isometric Camera do) goes first: the free camera ends at once, and `getCameraMode()` is 0 again.
  - Objects, NPCs, players and ground items can't be used meanwhile, also not with an item or a spell. Walk here and Examine stay, and so do a boat's and a plugin's own options. RuneLite does the same.
  - A login ends one that was turned on before it. In a cutscene its keys do nothing, and Escape still ends it.
  - With Key Remapping on, W, A, S and D are arrow keys, so they don't move it.
  - **Different from RuneLite:** the point stays inside the scene, and goes back to the player when they leave it. The server isn't told that Escape ended it.
- **Also new:** `getVarps()` is the live list, and `setCameraShakeDisabled()` turns the server's camera shake off.

### 4.36 Worlds

- **The list:** `WorldService.getWorlds()` has the World Switcher's own worlds, by number. A world's activity is its name, and `getPlayers()` is -1 for one that doesn't answer and 0 for one that doesn't say.
  - It is null until the first answers are in, and until the world has said whether its list may be seen. RuneLite's first call waits for the list instead. There is no `WorldsFetch` event.
  - Asking every world opens a connection to each. That is done once a plugin injects the service, and again only when a list over ten minutes old is read in the game. RuneLite asks every ten minutes.
  - `getRegion()` is null for a place we don't know. Canada, the Netherlands, Sweden and Finland are ours.
  - A deployment that hides the world list has only the player's own world in it.
- **Hopping:** `openWorldHopper()` opens the World Switcher, and `hopToWorld()` presses a world's row in it, so the player is asked first unless they turned that off. `changeWorld()` chooses a world on the login screen.
  - **Different from RuneLite:** these only go to a world on the list. It is found by its number, and nothing happens when the plugin gives another address with it: most numbers are places in the list, so they can change. So always give the address. A world behind a relay has its own, the relay's with the world's id behind it.
- **Icons over heads:** `player.getOverheadIcon()` is the prayer, `npc.getOverheadArchiveIds()` and `getOverheadSpriteIds()` the sprites.

### 4.37 Models of a plugin's own, and other colours on an object

- **A model in the scene:** `client.createRuneLiteObject()`, then `setModel()`, `setLocation(localPoint, level)` and `setActive(true)`. Only this client sees it. It stands on the ground where you put it, and can't be clicked.
  - `client.loadModelData(id)` gives one of the game's models to change first: `translate`, `scale` (128 keeps the size), `recolor`, and `light()` to make it a `Model`. It is null while the model is still being downloaded, so try again later: code that takes null for an error (`requireNonNull`) has to wait here.
  - `JagexColor.rgbToHSL(rgb, 1)` is the model colour for a normal one.
  - **Different from RuneLite:** `loadModelData` gives a copy each time, and so does `light()`, so `cloneVertices()` and `cloneColors()` do nothing. `setActive(true)` does nothing without a model and a place. An object can't be turned or animated, and only takes a model of `light()` or `getModel()`. After writing to the face colours of a model that is shown, call `setModel()` with it again. It keeps its world tile when the scene loads again. Logging out takes it away, and so does switching between WebGL and WebGPU: call `setActive(true)` again.
- **Other colours on an object:** write to the arrays of `tileObject.getRenderable().getModel().getFaceColors1()` to `3()`, as in RuneLite. The client compares them every client tick and builds the object's map square again when they changed, so do it now and then, not every frame.
  - They last until the object goes, shows another form (for the player's variables) or the scene loads again. Ask for the arrays again then. To undo it, write back what was there: turning the plugin off doesn't do that, so do it in `shutDown`.
  - Only the faces you changed are painted. The others keep the scene's shade, which can differ a little from what you read, because it depends on what stands next to the object.
  - **Different from RuneLite:** only that object changes, where RuneLite changes every one that shares its model. Of a wall corner or a double wall decoration, only the first model does. An actor's are a copy, so writing to them does nothing.

## 5. Event source map

Each emitter lives in `impl/events/<area>.ts` and subscribes to an existing engine source. **Core only gets generic hooks.** Where no hook exists, add a listener set (as in `network/serverConnection/state.ts`) or a single callback list, never plugin-specific code.

| Event | Source in our engine | Notes |
|---|---|---|
| GameTick | `subscribeTickEnd` (`network/serverConnection/timing.ts`) | After the tick's player and NPC updates, as RuneLite's. The server sends the tick packet first, then the players, the NPCs and what belongs to them. The tick ends after the message with the NPC update. Without one, the next tick packet ends it. |
| ClientTick, BeforeRender, PostClientTick | client cycle loop (`render/render/tick*.ts`) and frame start | ClientTick is the 20ms cycle, not the render frame |
| GameStateChanged | `GameStateMachine` transition listener | Uses the mapped RuneLite enum |
| ChatMessage | `ChatHistoryStore.addedListeners` | §4.17 |
| NpcLootReceived / PlayerLootReceived / ServerNpcLoot | `LootManager`, from the item, NPC, player and script events | §4.31 |
| UsernameChanged | login (`impl/AccountEventSource.ts`) | §4.31 |
| VarbitChanged | `VarManager.varpChangeListeners`, `varpLongChangeListeners` | One event per varbit whose value changed. A varp event (`varbitId = -1`) only when a changed bit belongs to no varbit, so a varp split fully into varbits posts none. Needs a varp→varbits reverse index built once from `VarBitTypeLoader`. |
| VarClientIntChanged / VarClientStrChanged | `VarManager.varcWriteListeners` | Posted on every write, also of the value it had. Restoring saved varcs posts none. |
| ScreenshotTaken | `ImageCapture`, after the download | §4.32 |
| ConfigChanged, ProfileChanged, RuneScapeProfileChanged | ConfigManager; login, world change | §4.23 |
| ItemContainerChanged | `inventoryListeners`, `bankListeners`, equipment source (verify), trade/shop if needed | `InventoryID` ids (93 inv, 94 worn, 95 bank). Container object is a snapshot with `getItems()`, `getItem(slot)`, `count(id)`, `contains(id)`. |
| StatChanged | `skillsListeners` (snapshot + delta) | One event per changed skill: `(skill, xp, level, boostedLevel)` |
| NpcSpawned / NpcDespawned / NpcChanged | `NpcEcs.mutationListeners` | Wrapper lifecycle §4.5 |
| PlayerSpawned / PlayerDespawned / PlayerChanged | `PlayerEcs.mutationListeners` | §4.5 |
| AnimationChanged, GraphicChanged, InteractingChanged, OverheadTextChanged, HitsplatApplied, ActorDeath | `PlayerEcs`/`NpcEcs.mutationListeners`, `game/ActorEventHooks.ts` | §4.5 |
| ItemSpawned / ItemDespawned / ItemQuantityChanged | `GroundItemStore.mutationListeners` | §4.13 |
| ProjectileMoved | `Projectile.destinationListeners` | §4.13 |
| GraphicsObjectCreated | `GfxManager.tileGraphicListeners` | §4.13 |
| GameObject/WallObject/GroundObject/DecorativeObject Spawned/Despawned | the renderers' map squares (`MapManager` listeners, `locDataChangedListeners`) | §4.12 |
| WorldViewLoaded / WorldViewUnloaded, WorldEntitySpawned / WorldEntityDespawned | `WorldViewManager` listeners; the main scene from `impl/Scenes.ts` | §4.13 |
| WidgetLoaded / WidgetClosed | `WidgetManager.groupLoadedListeners`, `groupRemountedListeners` / `interfaceClosingListeners` | §4.14 |
| WidgetDrag | `WidgetInteractionController.dragListeners` | §4.14 |
| SoundEffectPlayed / AreaSoundEffectPlayed | `SoundEffectSystem.beforePlayListeners` | §4.14 |
| FakeXpDrop | `Cs2Vm.scriptPreListeners`, script 2091 | §4.14 |
| GrandExchangeSearched | `Cs2Vm.itemSearchListeners` | A plugin answers with `client.setGeSearchResult…` and `consume()`. |
| ResizeableChanged / CanvasSizeChanged | the client tick (`impl/SizeEventSource.ts`) | §4.14 |
| ScriptPreFired / ScriptPostFired | `Cs2Vm.scriptPreListeners`, `scriptPostListeners` | Built only when a plugin subscribes (VM hot path). Only a top-level script has a `ScriptEvent`; a called one has its arguments on the stacks. A failed script gets no ScriptPostFired. |
| ScriptCallbackEvent | needs RuneLite's patched rs2asm scripts (64 in `runelite-client/src/main/scripts`), which call opcode `runelite_callback` | `Cs2Vm` runs the opcode and posts it (`scriptCallbackListeners`). `debug` is the client's own. RuneLite also keeps `mes`, which no script here uses. Cache scripts get callbacks only where `rs/cs2/sortCallbacks.ts` inserts them (the spellbook and prayer sorts, [tab-reordering.md](tab-reordering.md)). Phase 6: an rs2asm→cache-script override loader for the rest (chat timestamps, bank tags, etc.). |
| MenuEntryAdded, PostMenuSort, MenuOpened, MenuShouldLeftClick, MenuOptionClicked | `ui/menu/menuEvents.ts` hooks | §4.9 |
| CommandExecuted | `handleClientCommand` path (`::cmd`) | |
| FocusChanged | window `focus`/`blur` | |
| ClientShutdown | window `pagehide` | §4.14 |
| PluginChanged | PluginManager | |
| OverlayMenuClicked, InfoBoxMenuClicked | Overlay and info box right-click entries | §4.19 |

---

## 6. Phases

Each phase ends with real RuneLite plugins ported unchanged except for the conventions in §3. This "canary" proves the shape. The ported plugin's Java source is diffed against the TS port during review; any change that isn't in the §3 table is either a gap in the API, fixed in the API, or written down as a known deviation in §8.

### Phase 0: scaffolding (small)
- `client/runelite/{api,awt,client,impl}` folders, the `@runelite/*` aliases in tsconfig plus craco webpack alias, and a check that `tsx` tests resolve them.
- `scripts/gen-gameval.ts`: downloads RuneLite at the tag in `scripts/data/runelite-targets.json`, parses `runelite-api/src/main/java/net/runelite/api/gameval/*.java` and writes `client/runelite/api/gameval/*.ts`. The files are committed, and their header records the tag.
- `scripts/runelite-api-coverage.ts` (§9).
- **Done when:** aliases resolve in the webpack build and in `yarn test`; `ItemID.ABYSSAL_WHIP === 4151` in a test.

### Phase 1: core plugin runtime
- `EventBus`, `Plugin`, `PluginDescriptor`, `PluginManager`, `inject`, `ConfigManager` + descriptor DSL, generated `ConfigPanel`, `PluginListPanel` (the new plugin hub), legacy-config migration shim.
- `RuneLite.start()` bootstrap; `ClientPluginManager` iterates enabled plugins.
- Events: GameTick, ClientTick, BeforeRender, GameStateChanged, ConfigChanged, PluginChanged, CommandExecuted, FocusChanged.
- Client tier: `getGameState`, `getTickCount`, `getGameCycle`, `getCanvas*`, `getMouseCanvasPosition`.
- 2D overlay canvas plus `Overlay`/`OverlayManager`/`OverlayRenderer` (snap corners, no dragging), the `awt` shim, `Graphics2D`, `FontManager`, `PanelComponent`/`LineComponent`/`TitleComponent`, `TooltipManager`.
- **Spikes:** overlay layering against the GL widget pass (§4.7) and GameTick ordering (§5).
- **Canaries:** `fps` (a trivial overlay; it uses its own frame counter, not the engine's) and `mousehighlight` (tooltips, which need `MenuEntry` read access, so stub `getMenuEntries` read-only here).
- **Tests:** `tests/runelite-eventbus.test.ts` (register by method name, priority, an exception isolated to one subscriber, unregister), `tests/runelite-config.test.ts` (defaults, serialisation round-trip for Color/enum/number/bool, ConfigChanged, legacy migration), `tests/runelite-plugin-manager.test.ts` (enable/disable lifecycle and persistence).

### Phase 2: game-state API
- `ClientImpl` tier 1, `WorldPoint`/`LocalPoint`/`Perspective` (tile poly, text location, minimap), `Skill`, `ItemContainer`, `InventoryID`, `Widget` (read-only: `getBounds`, `isHidden`, `getChildren`, `getText`, `getItemId`, `getSpriteId`, `getCanvasLocation`).
- Events: VarbitChanged, VarClientInt/StrChanged, StatChanged, ItemContainerChanged, ChatMessage (once in the chatbox, §4.17), WidgetLoaded/WidgetClosed.
- `ClientThread`, `ChatMessageManager`, `Notifier`, `InfoBoxManager` + `InfoBoxOverlay`, `SpriteManager`, `SkillIconManager`, `ItemManager` (composition, price, icon image).
- **Canaries:** `boosts` (StatChanged, InfoBox, overlay), `regenmeter` (VarbitChanged, ItemContainerChanged, widget-anchored overlay), `tileindicators` (Perspective tile polys).
- **Migrate:** `vengeancetimer`, `attacktimer` and `statustimer` become `Timer` InfoBoxes or overlays on the new API, and their hand-wired varbit and packet pokes are removed from `OsrsClient`.

### Phase 3: actors and menus
- `NpcImpl`/`PlayerImpl` with stable identity, `NPCComposition`, `Actor` getters (convex hull deferred to Phase 4, `getCanvasTilePoly` now).
- Events: Npc/Player Spawned/Despawned/Changed, AnimationChanged, GraphicChanged, InteractingChanged, HitsplatApplied, OverheadTextChanged, ActorDeath.
- Menus: `MenuEntry` view, `MenuEntryAdded`, `MenuOpened`, `PostMenuSort`, `MenuOptionClicked` with `consume()`, `createMenuEntry`/`setMenuEntries`.
- `KeyManager`, `MouseManager`, `HotkeyListener`, `Keybind` config type.
- **Canaries:** `idlenotifier` (actor and anim events, Notifier), `npchighlight` (spawn tracking, MenuEntryAdded tagging, tile and outline overlays; outline waits for Phase 4), `opponentinfo` (InteractingChanged, health ratio, `ScriptPostFired`, which is cheap to add here).

### Phase 4: scene, items, widget overlays, and migrating our plugins
- Tile/Scene API (`Tile`, `getSelectedSceneTile`, `TileItem`), ItemSpawned/Despawned/QuantityChanged, GameObject/Wall/Ground/Decorative spawn events, WorldViewLoaded/Unloaded.
- **Done:** `Actor.getConvexHull()` and `ModelOutlineRenderer` (§4.25). `getModel()` is missing.
- **Done:** `WidgetItemOverlay` (§4.20).
- **Replace our hand-written plugins with ports of RuneLite's:** `grounditems`, `groundmarkers` (replaces `tilemarkers`), `menuentryswapper` (replaces `menuswapper`; part done: inventory item, NPC and object swaps and the settings are RuneLite's; UI swaps, worn-equipment swaps and "Remove dead NPC menus" still to do. Ground-item swaps from the old plugin are dropped, as RuneLite has none), `interacthighlight` (RuneLite has the same plugin). Each keeps its legacy-config migration. Delete the old folders and the plugin fields on `OsrsClient` (the per-plugin sidebar panels and `syncSidebarPlugins` are already gone, replaced by `ClientToolbar`).
- **Keep, moved onto `Plugin`:** `hd`, `firstperson`, `gameframe317`, `editmode`, `notes`, `rememberlogin`, `splitprivatechat`, `animationsmoothing`. These are ours; they get `Plugin` lifecycle and generated config, not a RuneLite port.

### Phase 5: polish and parity
- **Done:** overlay dragging, snapping and resizing, persisted positions (§4.21), and overlay right-click menus (`OverlayMenuEntry`). `drawAfterInterface` and `drawAfterLayer` are done (§4.20).
- RS-profile-scoped config, `ProfileChanged`, a config export/import that accepts RuneLite's `settings.properties` format for groups we support.
- `ChatboxPanelManager`, `ChatCommandManager`, `WorldMapPointManager`, `ScheduledExecutorService`, the `Gson` shim.
- **Done:** `ClientToolbar`/`NavigationButton` (`client/runelite/client/ui/`), with a React component as the `PluginPanel`.
  - Plugins add their button in `startUp()` and remove it in `shutDown()`: the hidden `ConfigPlugin` (the plugin hub, priority 0) and Notes. Menu Entry Swapper has no panel; it is set in the plugin hub, as in RuneLite.
  - The sidebar (`client/game/sidebar/Sidebar.tsx`) draws whatever is in the toolbar: a rail beside the game and the open panel, docked (the game narrows) or over the game (`RuneLiteConfig.sidebarMode`).
- **Canaries:** `xptracker` (side panel, RS profile, StatChanged), `statusbars`, `entityhider` (needs a render-side hide hook; this checks the `DrawCallbacks`-style extension).

### Phase 6: harder parity and external plugins (optional, decide later)
- `ScriptCallbackEvent`: loading RuneLite's patched `.rs2asm` scripts as overrides (an assembler is needed). The `runelite_callback` opcode is already in `Cs2Vm`.
- Dynamic plugin loading shipped through the [signed Plugin Hub](client-plugin-hub.md). The client verifies the catalogue and module hashes before executing downloaded code.

---

## 7. Testing approach

- All tests are `tsx` scripts in `client/tests/` and get picked up by `scripts/run-tests.mjs` automatically.
- Event emitters are tested by driving the engine source (for example, calling the varp setter or pushing a fake `InventoryServerUpdate` through `state.inventoryListeners`) and asserting the posted events.
- Canary ports each get one smoke test: construct the plugin with a fake `Client` built from the same `impl/` classes over seeded stores, post events, and assert overlay/infobox/notifier output. `Graphics2D` is tested against a recording fake context.
- The user does all in-game verification. Each phase's PR lists the in-game checks to do: canary visible, settings persist across reload, toggling in the hub starts and stops the plugin.

## 8. Known deviations and open questions

1. **No decorators.** The `inject()`, `ConfigGroup()` and `static descriptor` forms cover the gap. If we later turn on TS decorators in craco, we can add `@Subscribe`/`@Inject` as sugar without breaking ports.
2. **Threading.** RuneLite separates the client thread from the EDT and executors; we have a single thread. Ports that block (`Thread.sleep`, sync HTTP) need to become `async`. `ClientThread.invoke` returning `boolean` for retry is kept as-is.
3. **Swing panels** become React; plugins with panels (xptracker, loot tracker, notes) need manual porting there.
4. **GameTick ordering** (§5): solved. It comes after the tick's player and NPC updates.
5. **Overlay layering** under widgets (§4.7) may cost a texture upload per frame if the DOM approach doesn't work.
6. **Convex hulls/outlines** need renderer cooperation, and the per-frame cost must stay at zero when unused.
7. **Varbit event volume:** posting per changed varbit needs the reverse index; posting must be skipped entirely when there are no `onVarbitChanged` subscribers.
8. **`ScriptCallbackEvent`** is only raised by the callbacks `rs/cs2/sortCallbacks.ts` inserts until Phase 6, and the coverage report flags plugins that need it.
9. **Server parity:** some RuneLite plugins assume OSRS server behaviour (packets, varbits) that our server may not emulate. That is a server gap, tracked separately, not an API gap.

## 9. Tracking "how close to 1:1 are we"

[runelite-api-coverage.md](runelite-api-coverage.md) ranks what is missing by how many popular RuneLite plugins use it. `scripts/runelite-api-coverage.ts` writes it from:

- `scripts/data/runelite-targets.json`: the Plugin Hub plugins with over 50,000 installs, each marked port, merge, have or skip, and the RuneLite tag and Plugin Hub commit to read. Only port and merge count.
- `scripts/data/runelite-usage.json`: the events, classes, methods and injected services each plugin uses. Generated by the script's `collect` command, which needs the network.
- `scripts/data/runelite-verified.json`: what has been compared with RuneLite's behaviour, as `"event:VarbitChanged": "client/tests/<test>.ts"`.
- `client/runelite`: what we have.

After a change to `client/runelite`, run `client/node_modules/.bin/tsx scripts/runelite-api-coverage.ts` and commit the report. `client/tests/runelite-api-coverage.test.ts` fails while it is out of date.

## 10. Out of scope

- Running RuneLite's Java code or reading `.jar` plugins.
- Jagex-account/launcher features, RuneLite session/accounts sync, the RuneLite plugin hub backend.
- Server-side plugins (the server has its own system).
