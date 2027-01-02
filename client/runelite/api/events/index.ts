import {
    ActorDeath, AnimationChanged, GraphicChanged, HitsplatApplied, InteractingChanged, OverheadTextChanged, PlayerChanged, PlayerDespawned,
    PlayerSpawned,
} from "./ActorEvents";
import { BeforeRender } from "./BeforeRender";
import { ChatMessage } from "./ChatMessage";
import { ClientTick } from "./ClientTick";
import { CommandExecuted } from "./CommandExecuted";
import { ConfigChanged } from "./ConfigChanged";
import { FocusChanged } from "./FocusChanged";
import { GameStateChanged } from "./GameStateChanged";
import { GameTick } from "./GameTick";
import { NpcChanged, NpcDespawned, NpcSpawned } from "./NpcEvents";
import {
    DecorativeObjectDespawned, DecorativeObjectSpawned, GameObjectDespawned, GameObjectSpawned, GroundObjectDespawned, GroundObjectSpawned,
    WallObjectDespawned, WallObjectSpawned,
} from "./ObjectEvents";
import { ItemDespawned, ItemQuantityChanged, ItemSpawned } from "./ItemEvents";
import { GraphicsObjectCreated, ProjectileMoved } from "./EffectEvents";
import { WorldEntityDespawned, WorldEntitySpawned, WorldViewLoaded, WorldViewUnloaded } from "./WorldViewEvents";
import { PluginMessage } from "./PluginMessage";
import { InfoBoxMenuClicked, OverlayMenuClicked } from "./OverlayMenuClicked";
import { PluginChanged } from "./PluginChanged";
import { PostClientTick } from "./PostClientTick";
import { StatChanged } from "./StatChanged";
import { ItemContainerChanged } from "./ItemContainerChanged";
import { WidgetLoaded } from "./WidgetLoaded";
import { WidgetClosed } from "./WidgetClosed";
import { WidgetDrag } from "./WidgetDrag";
import { AreaSoundEffectPlayed, SoundEffectPlayed } from "./SoundEvents";
import { FakeXpDrop } from "./FakeXpDrop";
import { GrandExchangeSearched } from "./GrandExchangeSearched";
import { CanvasSizeChanged, ResizeableChanged } from "./SizeEvents";
import { AccountHashChanged, RuneScapeProfileChanged, UsernameChanged, WorldChanged } from "./AccountEvents";
import { ProfileChanged } from "./ProfileChanged";
import { ScreenshotTaken } from "./ScreenshotTaken";
import { ClientShutdown } from "./ClientShutdown";
import { MenuEntryAdded, MenuOpened, MenuOptionClicked, MenuShouldLeftClick, PostMenuSort } from "./MenuEvents";
import { ScriptCallbackEvent, ScriptPostFired, ScriptPreFired } from "./ScriptEvents";
import { LootReceived, NpcLootReceived, PlayerLootReceived, ServerNpcLoot } from "./LootEvents";
import { VarbitChanged } from "./VarbitChanged";
import { VarClientIntChanged, VarClientStrChanged } from "./VarClientChanged";

export {
    ActorDeath, AnimationChanged, GraphicChanged, HitsplatApplied, InteractingChanged, OverheadTextChanged, PlayerChanged, PlayerDespawned,
    PlayerSpawned,
} from "./ActorEvents";
export { BeforeRender } from "./BeforeRender";
export { ChatMessage } from "./ChatMessage";
export { ClientTick } from "./ClientTick";
export { CommandExecuted } from "./CommandExecuted";
export { ConfigChanged } from "./ConfigChanged";
export { FocusChanged } from "./FocusChanged";
export { GameStateChanged } from "./GameStateChanged";
export { GameTick } from "./GameTick";
export { NpcChanged, NpcDespawned, NpcSpawned, type NpcRef } from "./NpcEvents";
export {
    DecorativeObjectDespawned, DecorativeObjectSpawned, GameObjectDespawned, GameObjectSpawned, GroundObjectDespawned, GroundObjectSpawned,
    WallObjectDespawned, WallObjectSpawned,
} from "./ObjectEvents";
export { ItemDespawned, ItemQuantityChanged, ItemSpawned } from "./ItemEvents";
export { GraphicsObjectCreated, ProjectileMoved } from "./EffectEvents";
export { WorldEntityDespawned, WorldEntitySpawned, WorldViewLoaded, WorldViewUnloaded } from "./WorldViewEvents";
export { PluginMessage } from "./PluginMessage";
export { PluginChanged } from "./PluginChanged";
export { PostClientTick } from "./PostClientTick";
export { StatChanged } from "./StatChanged";
export { ItemContainerChanged } from "./ItemContainerChanged";
export { WidgetLoaded } from "./WidgetLoaded";
export { WidgetClosed } from "./WidgetClosed";
export { WidgetDrag } from "./WidgetDrag";
export { AreaSoundEffectPlayed, SoundEffectPlayed } from "./SoundEvents";
export { FakeXpDrop } from "./FakeXpDrop";
export { GrandExchangeSearched } from "./GrandExchangeSearched";
export { CanvasSizeChanged, ResizeableChanged } from "./SizeEvents";
export { AccountHashChanged, RuneScapeProfileChanged, UsernameChanged, WorldChanged } from "./AccountEvents";
export { ProfileChanged } from "./ProfileChanged";
export { ScreenshotTaken } from "./ScreenshotTaken";
export { ClientShutdown } from "./ClientShutdown";
export { InfoBoxMenuClicked, OverlayMenuClicked } from "./OverlayMenuClicked";
export { MenuEntryAdded, MenuOpened, MenuOptionClicked, MenuShouldLeftClick, PostMenuSort } from "./MenuEvents";
export { ScriptCallbackEvent, ScriptPostFired, ScriptPreFired } from "./ScriptEvents";
export { LootReceived, NpcLootReceived, PlayerLootReceived, ServerNpcLoot } from "./LootEvents";
export { VarbitChanged } from "./VarbitChanged";
export { VarClientIntChanged, VarClientStrChanged } from "./VarClientChanged";

export type EventInstance = object;
export type EventClass<E = EventInstance> = new (...args: never[]) => E;

/**
 * Events a plugin gets only when its class lists the handler, RuneLite's `@Subscribe`:
 *
 *     static subscribe = { onVarbitChanged: {} };
 *
 * Every event added since is one, because published plugins already have methods such as
 * `onScriptPreFired` that are client hooks with other arguments.
 */
const OPT_IN_EVENT_CLASSES: Record<string, EventClass> = {
    VarbitChanged,
    VarClientIntChanged,
    VarClientStrChanged,
    ScriptPreFired,
    ScriptPostFired,
    ScriptCallbackEvent,
    MenuEntryAdded,
    PostMenuSort,
    MenuOpened,
    MenuShouldLeftClick,
    MenuOptionClicked,
    AnimationChanged,
    InteractingChanged,
    GraphicChanged,
    HitsplatApplied,
    ActorDeath,
    OverheadTextChanged,
    PlayerSpawned,
    PlayerDespawned,
    PlayerChanged,
    GameObjectSpawned,
    GameObjectDespawned,
    WallObjectSpawned,
    WallObjectDespawned,
    DecorativeObjectSpawned,
    DecorativeObjectDespawned,
    GroundObjectSpawned,
    GroundObjectDespawned,
    ItemSpawned,
    ItemDespawned,
    ItemQuantityChanged,
    ProjectileMoved,
    GraphicsObjectCreated,
    WorldViewLoaded,
    WorldViewUnloaded,
    WorldEntitySpawned,
    WorldEntityDespawned,
    WidgetClosed,
    WidgetDrag,
    SoundEffectPlayed,
    AreaSoundEffectPlayed,
    FakeXpDrop,
    GrandExchangeSearched,
    ResizeableChanged,
    CanvasSizeChanged,
    ProfileChanged,
    AccountHashChanged,
    UsernameChanged,
    RuneScapeProfileChanged,
    ScreenshotTaken,
    WorldChanged,
    ClientShutdown,
    OverlayMenuClicked,
    InfoBoxMenuClicked,
    NpcLootReceived,
    PlayerLootReceived,
    ServerNpcLoot,
    LootReceived,
};

/** Whether the plugin's class lists `on<EventName>` as an event handler, so it is no client hook. */
export function subscribesTo(plugin: object, method: string): boolean {
    if (!method.startsWith("on") || !(method.slice(2) in OPT_IN_EVENT_CLASSES)) return false;
    return (plugin.constructor as { subscribe?: object } | undefined)?.subscribe?.hasOwnProperty(method) === true;
}

/**
 * Every event class the bus can bind to, by simple name. Kept explicit so
 * minified class names cannot break `on<EventName>` binding.
 */
export const EVENT_CLASSES: Record<string, EventClass> = {
    GameTick,
    ClientTick,
    PostClientTick,
    BeforeRender,
    ChatMessage,
    GameStateChanged,
    ConfigChanged,
    PluginMessage,
    PluginChanged,
    CommandExecuted,
    FocusChanged,
    StatChanged,
    NpcSpawned,
    NpcDespawned,
    NpcChanged,
    ItemContainerChanged,
    WidgetLoaded,
    ...OPT_IN_EVENT_CLASSES,
};

/** Whether `on<EventName>` needs listing in the class's `static subscribe`. */
export function isOptIn(eventName: string): boolean {
    return eventName in OPT_IN_EVENT_CLASSES;
}
