import {
    attempt, type ActorRef, type ActorTransform, type CameraFollow, type RaisedDecks,
    type RemoteView, type SceneHost, type SeatedPoses, type ShotChange,
} from "../../content/Hooks";
import type { ScreenButton } from "../../content/Buttons";
import type { Hint } from "../../content/Hints";
import { DEFAULT_CAMERA_TURN_SETTINGS, type CameraTurnSettings } from "../input/NativeCameraTurn";
import type { WidgetActionEvent } from "../widgets/widgetActionPayload";
import type { Camera } from "../Camera";
import type { HitsplatEventPayload } from "../GameRenderer";
import type { InputManager } from "../InputManager";
import type { DrawCall, Program } from "picogl";
import type { ProgramSource } from "../../render/shaders/ShaderUtil";
import type { WebGLOsrsRenderer } from "../../render/WebGLOsrsRenderer";
import type { GLRenderer } from "../../widgets/gl/renderer";
import type { ClickRegistry } from "../../widgets/gl/click-registry";
import type { SimpleMenuEntry } from "../../ui/menu/MenuEngine";
import type { MenuTransformContext } from "../../ui/menu/menuTransforms";
import type { MenuActionData } from "../../ui/menu/menuEvents";
import type { FontLoader } from "../../widgets/components/TextRenderer";
import type { IndexedSprite } from "../../rs/sprite/IndexedSprite";
import { subscribesTo } from "@runelite/api/events";
import type { OverlayPosition } from "@runelite/client/ui/overlay/OverlayPosition";
import type { Cs2Vm } from "../../rs/cs2/Cs2Vm";
import type {
    WebGPUSceneExtension,
    WebGPUSceneExtensionContext,
} from "../../render/webgpu/sceneExtension";
import { createElement, Fragment, type ReactNode } from "react";
import type { OsrsClient } from "../OsrsClient";
import type { ClientGroundItemStack, GroundItemOverlayEntry } from "../data/ground/GroundItemStore";
import type { LoginStretch } from "../login/renderer/types";
import type { WebGLOsrsRendererHost } from "../../render/render/hostInterface";
import type { OverheadTextEntry } from "../../ui/devoverlay/Overlay";
import type { CosmeticNpc, ScenerySettings } from "./ScenePresentation";
import type { RoofCutawayContext, RoofTile } from "../roof/RoofVisibility";
import type { HdOptions } from "./hd/HdConfig";
import type { HdColorGradeOptions } from "./hd/HdColorGrade";
import type { ShaderFxRuntime } from "./shaderfx/ShaderFxState";
import type { AtmosphereFrame } from "./realweather/WeatherAtmosphere";
import type { WeatherOptions } from "./realweather/WeatherConfig";
import type { OsrsRendererType } from "../GameRenderers";
import type { InteractHighlightPluginConfig } from "./interacthighlight/InteractHighlightConfig";
import { DISABLED_TILE_MARKERS_CONFIG, type TileMarkersPluginConfig } from "./tilemarkers/types";

export interface GpuSettings {
    /** MSAA sample count asked for: 0 for none, else 2, 4, 8 or 16. */
    msaaSamples: number;
    fxaa: boolean;
    /** Draw distance in tiles. */
    drawDistance: number;
    /** False draws map areas that have nothing to do with the player's (render/MapAreas.ts). */
    hideUnrelatedMaps?: boolean;
    /** Frame-rate cap; 0 for none. */
    fpsLimit: number;
    /** The shaders' u_colorBanding: 255 is smooth, lower rounds colours into fewer steps. */
    colorBanding: number;
    /** Interpolate RGB between vertices instead of the native per-pixel palette lookup. */
    smoothBanding: boolean;
    /** Fog start follows the draw distance (autoFogDepthFactor) or sits at fogDepth tiles. */
    autoFogDepth: boolean;
    autoFogDepthFactor: number;
    fogDepth: number;
    /** "Fog depth" is 0: no fog is drawn at all, as RuneLite's GPU plugin at 0. */
    fogOff: boolean;
    /** These are the user's choices, so the mobile profile's distance caps must not lower them. */
    overrideDeviceCaps: boolean;
}

export interface FixedStretch {
    scaleX: number;
    scaleY: number;
    offsetX: number;
    offsetY: number;
}

/**
 * Draw/input context handed to a plugin that supplies a custom gameframe (the
 * sidebar and chatbox). Coordinates are the overlay canvas in device pixels, the
 * same space the widget overlay draws into.
 */
export type GameFrameDrawContext = {
    renderer: GLRenderer;
    /** Multiplier from widget layout units to canvas pixels. */
    renderScaleX: number;
    renderScaleY: number;
    renderOffsetX: number;
    renderOffsetY: number;
    switchTab(tab: number): void;
    /** Resolved rects (logical units) of the content the frame decorates. */
    anchors: {
        chat?: { x: number; y: number; width: number; height: number };
        tabContent?: { x: number; y: number; width: number; height: number };
    };
    /** Rebuilt each UI frame; register tab hit regions here. */
    clicks?: ClickRegistry;
};

export interface GameFrameProvider {
    isGameFrameActive(): boolean;
    /** Hide stock widgets by uid/group/type/contentType (e.g. the OSRS compass). */
    widgetRules?(): {
        uid?: number;
        group?: number;
        type?: number;
        contentType?: number;
        item?: boolean;
        colour?: number;
        hide?: boolean;
    }[];
    /** Root-interface uids whose own chrome must NOT be hidden by hideStockChrome. */
    keepChrome?(): number[];
    /**
     * Return true while active to hide the stock root interface's own decorative
     * widgets (backgrounds/borders), keeping its mounted content (tab interfaces,
     * minimap, chat). Lets a custom frame replace the chrome without doubling up.
     */
    hideStockChrome?(): boolean;
    drawGameFrame(context: GameFrameDrawContext): void;
}

/** Draw context for a `WidgetOverlay`; coordinates are device pixels on the UI canvas. */
export type WidgetOverlayDrawContext = {
    renderer: GLRenderer;
    fontLoader: FontLoader;
    /** A cache sprite as a texture. */
    sprite(id: number): { tex: WebGLTexture; w: number; h: number } | undefined;
    /**
     * An item's 36x32 inventory image, without its quantity text (RuneLite's
     * ItemManager.getImage); `outline` 1 adds the item's black border.
     */
    itemImage?(itemId: number, quantity: number, outline: number): HTMLCanvasElement | undefined;
    /** Where a movable overlay of this size (layout units) draws this frame; nothing while the HUD is hidden. */
    place(overlay: WidgetOverlay, width: number, height: number): OverlayPlacement | undefined;
    /** Visible game canvas width in CSS pixels, for compact infobox wrapping. */
    canvasCssWidth?: number;
    /** Mobile gameframe growth relative to compact phone-sized controls. */
    hudScale?: number;
    /** HUD text scale on each canvas axis, including touch-display adjustments. */
    overlayTextScale?(): { x: number; y: number };
    inputScale?(): { x: number; y: number };
    /** Clips what is drawn next to this device rect; null for no clip of the overlay's own. */
    clip?(rect: { x: number; y: number; w: number; h: number } | null): void;
};

/**
 * The world map as it is being drawn (RuneLite's WORLD_MAP overlay layer): the map's device rect,
 * and where a world tile's south-west corner lands on screen (undefined off this map area).
 */
export type WorldMapOverlayContext = {
    renderer: GLRenderer;
    bounds: { x: number; y: number; w: number; h: number };
    pixelsPerTileX: number;
    pixelsPerTileY: number;
    worldToScreen(x: number, y: number, plane: number): { x: number; y: number } | undefined;
};

/** A right-click entry on an overlay: "<option> <target>". */
export type OverlayMenuEntry = {
    option: string;
    target: string;
    /** RuneLite's MenuAction for it, which plugins see on a click. */
    type?: number;
    onClick(): void;
};

/** The font metrics a text rewrite needs to fit its text (BitmapFont's). */
export type WidgetTextFont = {
    measure(text: string): number;
    readonly lineHeight: number;
    readonly ascent: number;
    maxAscent?: number;
    maxDescent?: number;
};

/** A text component about to be drawn; `text` is what it would draw, `<br>` breaks included. */
export type WidgetTextEvent = {
    readonly groupId: number;
    readonly text: string;
    /** The component's own size and line height, before UI scaling. */
    readonly width: number;
    readonly height: number;
    readonly lineHeight: number;
    readonly font?: WidgetTextFont;
    /** The component's uid (group << 16 | child). */
    readonly uid?: number;
    /**
     * The uid of the component it sits in. Text a script creates (cc_create) has a made-up uid,
     * so its container is what identifies it.
     */
    readonly parentUid?: number;
    /**
     * The text of the component `offset` children away in the same group, or undefined when
     * there is none: journals put one line in each component, so a sentence can span several.
     */
    siblingText?(offset: number): string | undefined;
};

export type WidgetDisplayText = { text: string; lineHeight?: number };

/** A loc model outline a plugin asks for: colour 0xRRGGBB, alpha 0-1, width in pixels. */
export type LocOutline = {
    loc: import("../scene/SceneGeometry").SceneLoc;
    /** The world view it is in, when that may be a boat the player is not on. */
    worldView?: number;
    color: number;
    alpha: number;
    width: number;
    /** Draws RuneLite's outline, exactly `width` wide: 0 for a hard edge to 4 for one that all fades. A soft glow when unset. */
    feather?: number;
};

/** An NPC model outline a plugin asks for: colour 0xRRGGBB, alpha 0-1, width in pixels, `feather` as a LocOutline's. */
export type NpcOutline = { ecsId: number; serverId: number; color: number; alpha: number; width: number; feather?: number };

/** A player model outline a plugin asks for: colour 0xRRGGBB, alpha 0-1, width in pixels. */
export type PlayerOutline = { serverId: number; color: number; alpha: number; width: number };

/** A movable overlay's top left in device pixels, and the device pixels per layout unit. */
export type OverlayPlacement = { x: number; y: number; scaleX: number; scaleY: number };

/** UI drawn above the widgets; overlays may opt into a specific menu-safe draw point. */
export interface WidgetOverlay {
    /** Changes whenever the drawing would; a change redraws the UI. */
    signature(): string;
    /** Draws the overlay and returns the device rects it covered. `after` is the one of `drawAfter` it draws after. */
    draw(context: WidgetOverlayDrawContext, after?: number): { x: number; y: number; w: number; h: number }[];
    /**
     * Draw inside the interfaces, right after each of these, so that what is above them covers
     * the overlay (RuneLite's drawAfterLayer and drawAfterInterface): a layer's uid, or
     * `group << 16 | 0xffff` for a whole interface. It draws once more after an item being
     * dragged, which is above everything, with no `after`. `draw` returns the rects of all.
     */
    drawAfter?: ReadonlySet<number>;
    /** Draw after widget content and tooltips, immediately before the context menu. */
    drawBeforeMenu?: boolean;
    /**
     * The device rects the next draw will cover, when the overlay can tell before drawing. A
     * changed overlay then redraws only those rects and the ones it covered before, instead
     * of the whole UI; without it (or returning undefined) a change redraws everything.
     */
    coverage?(): { x: number; y: number; w: number; h: number }[] | undefined;
    /**
     * Draw just after the side-panel anchor widget instead of above the whole widget tree.
     * Used by overlays that sit over the side panel (status bars) so tooltips still win.
     */
    drawAtAnchor?: boolean;
    /**
     * Draw over the scene but under every widget (RuneLite's ABOVE_SCENE), e.g. NPC highlights
     * that interfaces should cover.
     */
    drawBelowWidgets?: boolean;
    /**
     * Right-click entries while the mouse is over this movable overlay (RuneLite's
     * OverlayMenuEntry), e.g. "Configure XP Globes overlay".
     */
    menuEntries?(): OverlayMenuEntry[];
    /**
     * Makes it a RuneLite movable overlay: Alt-drag moves it, Alt + right-click resets it. The
     * name keys its saved position (RuneLite's overlay class name); position is its default
     * snap corner. It draws where `context.place` says. `place` gives a spot of its own (device
     * pixels) until the player moves it.
     */
    movable?: { name: string; position: OverlayPosition; place?(): { x: number; y: number; scaleX: number; scaleY: number } | undefined };
}

export type CameraInputContext = {
    camera: Camera;
    input: InputManager;
    deltaTime: number;
};

/**
 * This frame's camera rotation from the player, in RS angle units (2048 per turn), before it
 * is applied: the arrow keys, and the middle-mouse drag and middle-held wheel. A plugin may
 * change it (RuneLite's camera speed and invert), or add to it with no input (a slide).
 */
export type CameraRotation = {
    camera: Camera;
    deltaTime: number;
    keyYaw: number;
    keyPitch: number;
    dragYaw: number;
    dragPitch: number;
    /** A mouse camera drag's sideways cursor travel this frame, in game pixels, signed like dragYaw. */
    dragCursorX?: number;
};

export type GamepadContext = {
    gamepad: Gamepad;
    camera: Camera;
    input: InputManager;
    deltaTime: number;
};

export type CameraFollowContext = {
    camera: Camera;
    playerX: number;
    playerY?: number;
    playerZ: number;
    /** The player's plane, for the lookups below. */
    plane?: number;
    /** Ground height (tiles, y down) at a world position, when loaded. */
    groundHeightAt?(x: number, z: number): number | undefined;
    /** Collision flags at a world tile (0 where the renderer has none). */
    collisionFlagAt?(plane: number, tileX: number, tileY: number): number;
};

/** A health bar update from the server, for a player or an NPC (by server index). */
export type HealthBarEvent = {
    type: "npc" | "player";
    serverId: number;
    bar: { id: number; health: number; health2: number; removed?: boolean };
};

/**
 * A `runelite_callback` a clientscript ran (RuneLite's ScriptCallbackEvent). The event's
 * values are on the VM's stacks (see rs/cs2/sortCallbacks.ts for the sort callbacks).
 */
export type ScriptCallbackEvent = { eventName: string; vm: Cs2Vm };

/** A widget dragged onto another (RuneLite's WidgetDrag on release). */
export type WidgetDragEvent = { source: any; target: any };

export interface ClientPlugin {
    readonly raisedDecks?: RaisedDecks;
    actorTransform?(host: SceneHost, actor: ActorRef): ActorTransform | undefined;
    readonly seatedPoses?: SeatedPoses;
    changeProjectile?: ShotChange;
    /** Supplies the normal camera's target before handleCameraFollow can override the camera. */
    cameraFollowTarget?: CameraFollow;
    remoteView?(): RemoteView | undefined;
    readonly screenButton?: ScreenButton;
    /** Click targets for overlays that come and go while this plugin is active. */
    screenButtons?(): readonly ScreenButton[];
    widgetHint?: Hint;
    itemDragDelay?(keys: readonly number[]): number;
    /** Leaves an actor's model out, or with `overheads` what is drawn over it: its text, health bar, icons and hits. */
    hideActor?(kind: "player" | "npc", index: number, overheads: boolean): boolean;
    /** Objects that aren't drawn and can't be clicked (`hiddenLocKey`). Return the same set until it changes. */
    hiddenLocs?(): ReadonlySet<string> | undefined;
    /** Cache and renderer initialization completed successfully. */
    clientReady?(signal: AbortSignal): void;
    scenerySettings?(): ScenerySettings | undefined;
    cosmeticNpcs?(): readonly CosmeticNpc[];
    /** Return true to defer an accepted login's handshake to a plugin. */
    beforeLoginHandshake?(sendHandshake: () => void): boolean;
    /** Extra player headicons; return stable, immutable sprites so textures can be reused. */
    getPlayerHeadIcons?(serverId: number): readonly IndexedSprite[] | undefined;
    transformSceneProgram?(source: ProgramSource): ProgramSource;
    sceneProgramsReady?(renderer: WebGLOsrsRenderer, programs: Program[]): void;
    beforeSceneRender?(renderer: WebGLOsrsRenderer, drawActors: () => void): void;
    drawSceneBackground?(renderer: WebGLOsrsRenderer): boolean;
    /**
     * A frame is drawn, scene and interface (WebGL and WebGPU). The scene canvas holds it only
     * until this task ends, so read it here (a screenshot).
     */
    afterFrame?(sceneCanvas: HTMLCanvasElement): void;
    /** Draws over the finished scene (depth test and blending still active). */
    afterSceneRender?(renderer: WebGLOsrsRenderer): void;
    configureSceneDrawCall?(renderer: WebGLOsrsRenderer, drawCall: DrawCall): void;
    hdAuthoredAlphaReady?(renderer: WebGLOsrsRenderer, slot: number): boolean;
    disposeRenderer?(renderer: WebGLOsrsRenderer): void;
    /** WebGPU: extra scene pipelines, resources and passes (see render/webgpu/sceneExtension.ts). */
    createWebGPUSceneExtension?(context: WebGPUSceneExtensionContext): WebGPUSceneExtension | undefined;
    handleCameraKeys?(context: CameraInputContext): boolean;
    handleCameraMouse?(context: CameraInputContext): boolean;
    handleCameraScroll?(context: CameraInputContext): boolean;
    updateInteractionPointer?(camera: Camera): void;
    transformCameraRotation?(rotation: CameraRotation): void;
    /** Camera speed and inverted drag axes for the arrow keys and the middle-mouse drag. */
    cameraTurnSettings?(): CameraTurnSettings | undefined;
    handleCameraFollow?(context: CameraFollowContext): boolean;
    /**
     * The tile roof hiding treats as the camera's (world tiles): roofs on the line from it to
     * the player hide the planes above. A plugin camera far from the player returns a nearer,
     * steadier tile so roofs don't flicker as that long line sweeps across buildings.
     */
    roofCameraTile?(
        cameraTile: { x: number; y: number },
        playerTile: { x: number; y: number },
    ): { x: number; y: number } | undefined;
    /** Whether map workers need tile-local roof geometry. */
    roofCutawayEnabled?(): boolean;
    /** Selects local roof cutaways. An empty result still overrides stock roof hiding. */
    roofCutaway?(context: RoofCutawayContext): RoofTile[] | undefined;
    /** A connected standard-mapping controller, each frame; return true to take it over. */
    handleGamepad?(context: GamepadContext): boolean;
    /** A hitsplat arrived from the server (before it is drawn). */
    onHitsplat?(event: HitsplatEventPayload): void;
    /** A health bar update arrived from the server. */
    onHealthBar?(event: HealthBarEvent): void;
    /**
     * Text is about to show over a player's head, their public chat or forced chat (RuneLite's
     * OverheadTextChanged): return the text to show instead, or undefined to leave it. The chat
     * history keeps the message as sent.
     */
    overheadChatText?(event: { name: string; text: string }): string | undefined;
    /**
     * Text is about to show over an NPC's head: return the text to show instead, or undefined
     * to leave it. Separate from overheadChatText, whose plugins treat the speaker as a player.
     */
    npcOverheadText?(event: { npcIndex: number; text: string }): string | undefined;
    /**
     * A text component is about to be drawn: return what to draw instead, and optionally a
     * line height for this draw, or undefined to leave it. Display only: the component's text,
     * which scripts and plugins read, is unchanged.
     */
    widgetDisplayText?(event: WidgetTextEvent): WidgetDisplayText | undefined;
    /** A menu option is about to be dispatched (RuneLite's MenuOptionClicked); true consumes it. */
    onMenuOptionClicked?(action: MenuActionData): boolean;
    /** A clientscript finished, nested calls included (RuneLite's ScriptPostFired). */
    onScriptFinished?(scriptId: number): void;
    /**
     * A clientscript is about to run, before pre-script listeners such as Bank Tags' (RuneLite's
     * ScriptPreFired with a subscriber priority above theirs).
     */
    /**
     * `vm` is set when the script was invoked by another and its arguments are still on the stacks;
     * a top-level run gives its arguments as `intArgs` and `objectArgs` instead.
     */
    onScriptPreFired?(scriptId: number, vm?: Cs2Vm, intArgs?: readonly number[], objectArgs?: readonly any[]): void;
    /** A clientscript ran `runelite_callback`. */
    onScriptCallback?(event: ScriptCallbackEvent): void;
    /** A widget was dropped on another; return true to keep the drag from the server. */
    onWidgetDragComplete?(event: WidgetDragEvent): boolean;
    shouldKeepWorldMenuOpen?(): boolean;
    /** Supplies an alternate gameframe (e.g. the classic 317 frame). */
    gameFrame?: GameFrameProvider;
    widgetOverlay?: WidgetOverlay;
    /** Overlays that come and go (one per tracked skill, say), drawn after `widgetOverlay`. */
    widgetOverlays?(): WidgetOverlay[];
    /** Lays out movable overlays (the RuneLite OverlayRenderer). */
    placeOverlay?(
        overlay: WidgetOverlay,
        width: number,
        height: number,
        canvas: { w: number; h: number },
    ): OverlayPlacement | undefined;
    /** Handle a client-side `::command`; return true to consume it (no server round trip). */
    handleClientCommand?(command: string): boolean;
    /** Handle a widget action locally; return true to consume it before CS2 or network dispatch. */
    handleWidgetAction?(event: WidgetActionEvent): boolean;
    /** Entries for a right-click on the world map tile at `point`, shown above Cancel. */
    worldMapMenuEntries?(point: { x: number; y: number; plane: number }): SimpleMenuEntry[];
    /** Draws on the world map, above its icons (RuneLite's WorldMapOverlay / drawAfterLayer). */
    drawWorldMap?(context: WorldMapOverlayContext): void;
    /** Reorders or extends a menu (top first); its first eligible entry is the left-click. */
    transformMenuEntries?(
        entries: SimpleMenuEntry[],
        context: MenuTransformContext,
    ): SimpleMenuEntry[];
    /** Graphics settings overriding the renderer's own (first answer wins). */
    gpuSettings?(): GpuSettings | undefined;
    /** Screen shader effects for the WebGPU post chain (first answer wins). */
    shaderFx?(): ShaderFxRuntime | undefined;
    realWeather?(): WeatherOptions | undefined;
    writeWeatherWind?(data: Float32Array, offset: number, renderer: OsrsRendererType): void;
    reportRealWeatherFrame?(frame: AtmosphereFrame, renderer: OsrsRendererType): void;
    /** Whether HD lighting is on. */
    hdEnabled?(): boolean;
    hdSettings?(): Readonly<HdOptions> | undefined;
    hdColorGrade?(): Readonly<HdColorGradeOptions> | undefined;
    /** How scenery animations are baked when a map square loads (first answer wins). */
    objectSettings?(): { smoothLocAnimations: boolean; smoothLocAnimationSteps: number };
    smoothsPlayer?(seqId: number): boolean;
    smoothsNpcs?(): boolean;
    smoothsNpc?(npcTypeId: number, seqId: number, action: boolean): boolean;
    smoothsGraphics?(): boolean;
    /** Scales the fixed gameframe to fill the window (first answer wins). */
    fixedStretch?(bufW: number, bufH: number, minScale: number): FixedStretch | null;
    /** Scales resizable mode's interface on top of interface scaling. */
    resizableScale?(uiScale: number, width: number, height: number): number;
    isStretchingResizable?(): boolean;
    /** The scene's render resolution as a fraction of the canvas; the lowest wins. */
    sceneResolutionScale?(): number;
    loginStretch?(): LoginStretch | null;
    /** Destination and true-tile highlights (first answer wins). */
    tileMarkersConfig?(): TileMarkersPluginConfig | undefined;
    /** Hover and interaction outlines on world objects (first answer wins). */
    interactHighlightConfig?(): InteractHighlightPluginConfig | undefined;
    /** NPC model outlines to draw every frame (RuneLite's ModelOutlineRenderer.drawOutline). */
    npcOutlines?(): NpcOutline[];
    /** Player model outlines to draw every frame. */
    playerOutlines?(): PlayerOutline[];
    /** Loc model outlines to draw every frame (RuneLite's ModelOutlineRenderer for objects). */
    locOutlines?(): LocOutline[];
    /** Ground item labels around a tile (first answer wins). */
    groundItemOverlayEntries?(
        tileX: number,
        tileY: number,
        level: number,
        opts?: { radius?: number; maxEntries?: number },
    ): GroundItemOverlayEntry[] | undefined;
    groundItemMenuName?(stack: ClientGroundItemStack, name: string): string;
    groundItemMenuTarget?(stack: ClientGroundItemStack, target: string): string;
    deprioritizeGroundItem?(stack: ClientGroundItemStack): boolean;
    /** Text drawn with the local player's overhead chat. */
    appendLocalPlayerOverheads?(
        host: WebGLOsrsRendererHost,
        index: number | undefined,
        output: OverheadTextEntry[],
        maxEntries: number,
        playerDefaultHeightTiles: number | undefined,
    ): void;
    /** Mounted widgets are about to be laid out. */
    updateWidgetLayout?(): void;
    /** DOM drawn over the game canvas. */
    renderHud?(client: OsrsClient): ReactNode;
}

export class ClientPluginManager {
    scenerySettings(): ScenerySettings | undefined {
        // The legacy GPU plugin owns its rendering policy. HD supports a separate scenery provider.
        if (this.gpuSettings() && !this.hdEnabled()) return undefined;
        for (const plugin of this.implementing("scenerySettings")) {
            const settings = plugin.scenerySettings!();
            if (settings) return settings;
        }
        return undefined;
    }

    cosmeticNpcs(): readonly CosmeticNpc[] {
        const plugins = this.implementing("cosmeticNpcs");
        if (plugins.length === 1) return plugins[0].cosmeticNpcs!();
        return plugins.flatMap(plugin => [...plugin.cosmeticNpcs!()]);
    }
    private readonly plugins: ClientPlugin[] = [];
    private buttonCache?: readonly ScreenButton[];
    // Per-frame and per-actor hooks walk only the plugins that implement them.
    private readonly implementers = new Map<keyof ClientPlugin, ClientPlugin[]>();

    replace(plugins: ClientPlugin[]): void {
        this.plugins.splice(0, this.plugins.length, ...plugins);
        this.implementers.clear();
        this.buttonCache = undefined;
    }

    add(plugin: ClientPlugin): void {
        this.plugins.push(plugin);
        this.implementers.clear();
        this.buttonCache = undefined;
    }

    clientReady(signal: AbortSignal): void {
        if (signal.aborted) return;
        for (const plugin of this.implementing("clientReady")) plugin.clientReady!(signal);
    }

    private implementing(hook: keyof ClientPlugin): ClientPlugin[] {
        let plugins = this.implementers.get(hook);
        if (!plugins) this.implementers.set(hook, (plugins = this.plugins.filter((plugin) => plugin[hook] !== undefined && !subscribesTo(plugin, hook))));
        return plugins;
    }

    /** Query active plugins in the same order as the other client hooks. */
    private firstAnswer<T>(hook: keyof ClientPlugin, ask: (plugin: ClientPlugin) => T | undefined): T | undefined {
        for (const plugin of this.implementing(hook)) {
            const answer = attempt(() => ask(plugin));
            if (answer) return answer;
        }
        return undefined;
    }

    findDeck<T>(ask: (decks: RaisedDecks) => T | undefined): T | undefined {
        return this.firstAnswer("raisedDecks", plugin => ask(plugin.raisedDecks!));
    }

    updateRaisedDecks(host: SceneHost, beforeUpdate: () => void): boolean {
        const plugins = this.implementing("raisedDecks");
        if (!plugins.length) return false;
        attempt(beforeUpdate);
        for (const plugin of plugins) attempt(() => plugin.raisedDecks!.update(host));
        return true;
    }

    actorTransform(host: SceneHost, actor: ActorRef): ActorTransform | undefined {
        return this.firstAnswer("actorTransform", plugin => plugin.actorTransform!(host, actor));
    }

    isSeated(pose: number): boolean {
        return this.implementing("seatedPoses").some(plugin => attempt(() => plugin.seatedPoses!.is(pose)));
    }

    isWholeBodyAction(sequence: number): boolean {
        return this.implementing("seatedPoses").some(plugin => attempt(() => plugin.seatedPoses!.whole?.(sequence)));
    }

    changeProjectile(manager: Parameters<ShotChange>[0], launch: Parameters<ShotChange>[1]): ReturnType<ShotChange> {
        let shot = launch;
        for (const plugin of this.implementing("changeProjectile")) {
            shot = attempt(() => plugin.changeProjectile!(manager, shot)) ?? shot;
        }
        return shot;
    }

    cameraFollowTarget(...args: Parameters<CameraFollow>): ReturnType<CameraFollow> {
        return this.firstAnswer("cameraFollowTarget", plugin => plugin.cameraFollowTarget!(...args));
    }

    remoteView(): RemoteView | undefined {
        return this.firstAnswer("remoteView", plugin => plugin.remoteView!());
    }

    screenButtons(): readonly ScreenButton[] {
        const fixed = this.buttonCache ??= this.implementing("screenButton").map(plugin => plugin.screenButton!);
        const providers = this.implementing("screenButtons");
        if (!providers.length) return fixed;
        if (providers.length === 1 && !fixed.length) return providers[0].screenButtons!();
        const buttons = [...fixed];
        for (const plugin of providers) buttons.push(...plugin.screenButtons!());
        return buttons;
    }

    widgetHint(widget: Parameters<Hint>[0]): string[] | undefined {
        return this.firstAnswer("widgetHint", plugin => {
            const lines = plugin.widgetHint!(widget);
            return lines?.length ? lines : undefined;
        });
    }

    itemDragDelay(keys: readonly number[]): number {
        let delay = 0;
        for (const plugin of this.implementing("itemDragDelay")) delay = Math.max(delay, plugin.itemDragDelay!(keys));
        return delay;
    }

    hideActor(kind: "player" | "npc", index: number, overheads = false): boolean {
        for (const plugin of this.implementing("hideActor")) if (plugin.hideActor!(kind, index, overheads)) return true;
        return false;
    }

    /** Only the RuneLite API has one, which keeps every plugin's. */
    hiddenLocs(): ReadonlySet<string> | undefined {
        for (const plugin of this.implementing("hiddenLocs")) {
            const hidden = plugin.hiddenLocs!();
            if (hidden?.size) return hidden;
        }
        return undefined;
    }

    beforeLoginHandshake(sendHandshake: () => void): boolean {
        return this.plugins.some((plugin) => plugin.beforeLoginHandshake?.(sendHandshake) === true);
    }

    playerHeadIcons(serverId: number): IndexedSprite[] {
        const icons: IndexedSprite[] = [];
        for (const plugin of this.implementing("getPlayerHeadIcons")) {
            const sprites = plugin.getPlayerHeadIcons!(serverId);
            if (sprites) icons.push(...sprites);
        }
        return icons;
    }

    transformSceneProgram(source: ProgramSource): ProgramSource {
        for (const plugin of this.plugins) source = plugin.transformSceneProgram?.(source) ?? source;
        return source;
    }

    transformMenuEntries(
        entries: SimpleMenuEntry[],
        context: MenuTransformContext,
    ): SimpleMenuEntry[] {
        for (const plugin of this.plugins) {
            entries = plugin.transformMenuEntries?.(entries, context) ?? entries;
        }
        return entries;
    }

    worldMapMenuEntries(point: { x: number; y: number; plane: number }): SimpleMenuEntry[] {
        const entries: SimpleMenuEntry[] = [];
        for (const plugin of this.implementing("worldMapMenuEntries")) entries.push(...plugin.worldMapMenuEntries!(point));
        return entries;
    }

    drawWorldMap(context: WorldMapOverlayContext): void {
        for (const plugin of this.implementing("drawWorldMap")) {
            try {
                plugin.drawWorldMap!(context);
            } catch (error) {
                console.error("[plugins] world map overlay failed", error);
            }
        }
    }

    sceneProgramsReady(renderer: WebGLOsrsRenderer, programs: Program[]): void {
        for (const plugin of this.plugins) plugin.sceneProgramsReady?.(renderer, programs);
    }

    beforeSceneRender(renderer: WebGLOsrsRenderer, drawActors: () => void): void {
        for (const plugin of this.plugins) plugin.beforeSceneRender?.(renderer, drawActors);
    }

    drawSceneBackground(renderer: WebGLOsrsRenderer): boolean {
        return this.implementing("drawSceneBackground").some(plugin => plugin.drawSceneBackground!(renderer));
    }

    afterSceneRender(renderer: WebGLOsrsRenderer): void {
        for (const plugin of this.plugins) plugin.afterSceneRender?.(renderer);
    }

    afterFrame(sceneCanvas: HTMLCanvasElement): void {
        for (const plugin of this.plugins) plugin.afterFrame?.(sceneCanvas);
    }

    configureSceneDrawCall(renderer: WebGLOsrsRenderer, drawCall: DrawCall): void {
        for (const plugin of this.implementing("configureSceneDrawCall")) plugin.configureSceneDrawCall!(renderer, drawCall);
    }

    disposeRenderer(renderer: WebGLOsrsRenderer): void {
        for (const plugin of this.plugins) plugin.disposeRenderer?.(renderer);
    }

    // ponytail: one WebGPU scene extension (the first offered); composing several needs
    // per-extension binding/location ranges and a pipeline set per active combination.
    createWebGPUSceneExtension(context: WebGPUSceneExtensionContext): WebGPUSceneExtension | undefined {
        for (const plugin of this.plugins) {
            const extension = plugin.createWebGPUSceneExtension?.(context);
            if (extension) return extension;
        }
        return undefined;
    }

    handleCameraKeys(context: CameraInputContext): boolean {
        return this.plugins.some((plugin) => plugin.handleCameraKeys?.(context) === true);
    }

    handleCameraMouse(context: CameraInputContext): boolean {
        return this.plugins.some((plugin) => plugin.handleCameraMouse?.(context) === true);
    }

    handleCameraScroll(context: CameraInputContext): boolean {
        return this.plugins.some((plugin) => plugin.handleCameraScroll?.(context) === true);
    }

    updateInteractionPointer(camera: Camera): void {
        for (const plugin of this.plugins) plugin.updateInteractionPointer?.(camera);
    }

    transformCameraRotation(rotation: CameraRotation): void {
        for (const plugin of this.plugins) plugin.transformCameraRotation?.(rotation);
    }

    cameraTurnSettings(): Readonly<CameraTurnSettings> {
        for (const plugin of this.plugins) {
            const settings = plugin.cameraTurnSettings?.();
            if (settings) return settings;
        }
        return DEFAULT_CAMERA_TURN_SETTINGS;
    }

    handleCameraFollow(context: CameraFollowContext): boolean {
        return this.plugins.some((plugin) => plugin.handleCameraFollow?.(context) === true);
    }

    /** Runs every frame: with no plugin implementing it, it costs a cached empty list. */
    roofCameraTile(
        cameraTile: { x: number; y: number },
        playerTile: { x: number; y: number },
    ): { x: number; y: number } {
        for (const plugin of this.implementing("roofCameraTile")) {
            const tile = plugin.roofCameraTile!(cameraTile, playerTile);
            if (tile) return tile;
        }
        return cameraTile;
    }

    roofCutawayEnabled(): boolean {
        return this.implementing("roofCutawayEnabled").some(plugin => plugin.roofCutawayEnabled!());
    }

    roofCutaway(context: RoofCutawayContext): RoofTile[] | undefined {
        for (const plugin of this.implementing("roofCutaway")) {
            const tiles = plugin.roofCutaway!(context);
            if (tiles !== undefined) return tiles;
        }
        return undefined;
    }

    handleGamepad(context: GamepadContext): boolean {
        return this.plugins.some((plugin) => plugin.handleGamepad?.(context) === true);
    }

    onHitsplat(event: HitsplatEventPayload): void {
        for (const plugin of this.plugins) plugin.onHitsplat?.(event);
    }

    onHealthBar(event: HealthBarEvent): void {
        for (const plugin of this.plugins) plugin.onHealthBar?.(event);
    }

    onMenuOptionClicked(action: MenuActionData): boolean {
        return this.implementing("onMenuOptionClicked").some((plugin) => plugin.onMenuOptionClicked!(action) === true);
    }

    /** The overhead text after every plugin has had its say, each seeing the last one's text. */
    overheadChatText(name: string, text: string): string {
        for (const plugin of this.implementing("overheadChatText")) {
            text = plugin.overheadChatText!({ name, text }) ?? text;
        }
        return text;
    }

    /** The NPC overhead text after every plugin has had its say. */
    npcOverheadText(npcIndex: number, text: string): string {
        for (const plugin of this.implementing("npcOverheadText")) {
            text = plugin.npcOverheadText!({ npcIndex, text }) ?? text;
        }
        return text;
    }

    /**
     * Whether a running plugin may rewrite drawn component text, so the draw loop can skip
     * building the event. Disabled plugins stay registered, so their started state is checked.
     */
    hasWidgetDisplayText(): boolean {
        return this.implementing("widgetDisplayText").some(
            (plugin) => (plugin as { isStarted?(): boolean }).isStarted?.() !== false,
        );
    }

    /** The text to draw for a component, each plugin seeing the last one's; the smallest line height wins. */
    widgetDisplayText(event: WidgetTextEvent): WidgetDisplayText | undefined {
        let result: WidgetDisplayText | undefined;
        for (const plugin of this.implementing("widgetDisplayText")) {
            const next = plugin.widgetDisplayText!(result ? { ...event, text: result.text } : event);
            if (!next) continue;
            const heights = [result?.lineHeight, next.lineHeight].filter((h): h is number => h !== undefined);
            result = heights.length ? { text: next.text, lineHeight: Math.min(...heights) } : { text: next.text };
        }
        return result;
    }

    onScriptFinished(scriptId: number): void {
        for (const plugin of this.implementing("onScriptFinished")) plugin.onScriptFinished!(scriptId);
    }

    onScriptPreFired(scriptId: number, vm?: Cs2Vm, intArgs?: readonly number[], objectArgs?: readonly any[]): void {
        for (const plugin of this.implementing("onScriptPreFired")) plugin.onScriptPreFired!(scriptId, vm, intArgs, objectArgs);
    }

    onScriptCallback(event: ScriptCallbackEvent): void {
        for (const plugin of this.plugins) plugin.onScriptCallback?.(event);
    }

    onWidgetDragComplete(event: WidgetDragEvent): boolean {
        return this.plugins.some((plugin) => plugin.onWidgetDragComplete?.(event) === true);
    }

    shouldKeepWorldMenuOpen(): boolean {
        return this.plugins.some((plugin) => plugin.shouldKeepWorldMenuOpen?.() === true);
    }

    /** The active custom gameframe, if any plugin supplies one. */
    activeGameFrame(): GameFrameProvider | undefined {
        for (const plugin of this.plugins) {
            const frame = plugin.gameFrame;
            if (frame?.isGameFrameActive()) return frame;
        }
        return undefined;
    }

    widgetOverlays(): WidgetOverlay[] {
        // In plugin order: tooltips and the overlay renderer come last and must draw last.
        const single = new Set(this.implementing("widgetOverlay")), several = new Set(this.implementing("widgetOverlays"));
        const overlays: WidgetOverlay[] = [];
        for (const plugin of this.plugins) {
            if (single.has(plugin) && plugin.widgetOverlay) overlays.push(plugin.widgetOverlay);
            if (several.has(plugin)) overlays.push(...plugin.widgetOverlays!());
        }
        return overlays;
    }

    placeOverlay(
        overlay: WidgetOverlay,
        width: number,
        height: number,
        canvas: { w: number; h: number },
    ): OverlayPlacement | undefined {
        for (const plugin of this.implementing("placeOverlay")) {
            return plugin.placeOverlay!(overlay, width, height, canvas);
        }
        return undefined;
    }

    handleWidgetAction(event: WidgetActionEvent): boolean {
        return this.plugins.some(plugin => plugin.handleWidgetAction?.(event) === true);
    }

    handleClientCommand(command: string): boolean {
        return this.plugins.some((plugin) => plugin.handleClientCommand?.(command) === true);
    }

    gpuSettings(): GpuSettings | undefined {
        for (const plugin of this.implementing("gpuSettings")) {
            const settings = plugin.gpuSettings!();
            if (settings) return settings;
        }
        return undefined;
    }

    shaderFx(): ShaderFxRuntime | undefined {
        for (const plugin of this.implementing("shaderFx")) {
            const runtime = plugin.shaderFx!();
            if (runtime) return runtime;
        }
        return undefined;
    }

    realWeather(): WeatherOptions | undefined {
        for (const plugin of this.implementing("realWeather")) {
            const options = plugin.realWeather!();
            if (options) return options;
        }
        return undefined;
    }

    writeWeatherWind(data: Float32Array, offset: number, renderer: OsrsRendererType): void {
        data.fill(0, offset, offset + 4);
        for (const plugin of this.implementing("writeWeatherWind")) {
            plugin.writeWeatherWind!(data, offset, renderer);
        }
    }

    reportRealWeatherFrame(frame: AtmosphereFrame, renderer: OsrsRendererType): void {
        for (const plugin of this.implementing("reportRealWeatherFrame")) {
            plugin.reportRealWeatherFrame!(frame, renderer);
        }
    }

    hdEnabled(): boolean {
        for (const plugin of this.implementing("hdEnabled")) if (plugin.hdEnabled!()) return true;
        return false;
    }

    hdAuthoredAlphaReady(renderer: WebGLOsrsRenderer, slot: number): boolean {
        for (const plugin of this.implementing("hdAuthoredAlphaReady")) {
            if (plugin.hdAuthoredAlphaReady!(renderer, slot)) return true;
        }
        return false;
    }

    hdSettings(): Readonly<HdOptions> | undefined {
        for (const plugin of this.implementing("hdSettings")) {
            const settings = plugin.hdSettings!();
            if (settings) return settings;
        }
    }

    hdColorGrade(): Readonly<HdColorGradeOptions> | undefined {
        for (const plugin of this.implementing("hdColorGrade")) {
            const grade = plugin.hdColorGrade!();
            if (grade) return grade;
        }
    }

    /** What every scene build takes along. */
    objectSettings(): { smoothLocAnimations?: boolean; smoothLocAnimationSteps?: number; hiddenLocs?: ReadonlySet<string> } | undefined {
        const hiddenLocs = this.hiddenLocs();
        for (const plugin of this.implementing("objectSettings")) {
            const settings = plugin.objectSettings!();
            if (settings) return hiddenLocs ? { ...settings, hiddenLocs } : settings;
        }
        return hiddenLocs && { hiddenLocs };
    }

    smoothsPlayer(seqId: number): boolean {
        for (const plugin of this.implementing("smoothsPlayer")) if (plugin.smoothsPlayer!(seqId)) return true;
        return false;
    }

    smoothsNpcs(): boolean {
        for (const plugin of this.implementing("smoothsNpcs")) if (plugin.smoothsNpcs!()) return true;
        return false;
    }

    smoothsNpc(npcTypeId: number, seqId: number, action: boolean): boolean {
        for (const plugin of this.implementing("smoothsNpc")) if (plugin.smoothsNpc!(npcTypeId, seqId, action)) return true;
        return false;
    }

    smoothsGraphics(): boolean {
        for (const plugin of this.implementing("smoothsGraphics")) if (plugin.smoothsGraphics!()) return true;
        return false;
    }

    fixedStretch(bufW: number, bufH: number, minScale: number): FixedStretch | null {
        for (const plugin of this.plugins) {
            const stretch = plugin.fixedStretch?.(bufW, bufH, minScale);
            if (stretch) return stretch;
        }
        return null;
    }

    resizableScale(uiScale: number, width: number, height: number): number {
        for (const plugin of this.plugins) uiScale = plugin.resizableScale?.(uiScale, width, height) ?? uiScale;
        return uiScale;
    }

    isStretchingResizable(): boolean {
        return this.plugins.some((plugin) => plugin.isStretchingResizable?.() === true);
    }

    sceneResolutionScale(): number {
        let scale = 1;
        for (const plugin of this.implementing("sceneResolutionScale")) scale = Math.min(scale, plugin.sceneResolutionScale!());
        return scale;
    }

    loginStretch(): LoginStretch | null {
        for (const plugin of this.plugins) {
            const stretch = plugin.loginStretch?.();
            if (stretch) return stretch;
        }
        return null;
    }

    tileMarkersConfig(): TileMarkersPluginConfig {
        for (const plugin of this.plugins) {
            const config = plugin.tileMarkersConfig?.();
            if (config) return config;
        }
        return DISABLED_TILE_MARKERS_CONFIG;
    }

    locOutlines(): LocOutline[] {
        const outlines: LocOutline[] = [];
        for (const plugin of this.implementing("locOutlines")) outlines.push(...plugin.locOutlines!());
        return outlines;
    }

    playerOutlines(): PlayerOutline[] {
        const outlines: PlayerOutline[] = [];
        for (const plugin of this.implementing("playerOutlines")) outlines.push(...plugin.playerOutlines!());
        return outlines;
    }

    npcOutlines(): NpcOutline[] {
        const outlines: NpcOutline[] = [];
        for (const plugin of this.implementing("npcOutlines")) outlines.push(...plugin.npcOutlines!());
        return outlines;
    }

    interactHighlightConfig(): InteractHighlightPluginConfig | undefined {
        for (const plugin of this.plugins) {
            const config = plugin.interactHighlightConfig?.();
            if (config) return config;
        }
        return undefined;
    }

    groundItemOverlayEntries(
        tileX: number,
        tileY: number,
        level: number,
        opts?: { radius?: number; maxEntries?: number },
    ): GroundItemOverlayEntry[] {
        for (const plugin of this.plugins) {
            const entries = plugin.groundItemOverlayEntries?.(tileX, tileY, level, opts);
            if (entries) return entries;
        }
        return [];
    }

    groundItemMenuName(stack: ClientGroundItemStack, name: string): string {
        for (const plugin of this.plugins) name = plugin.groundItemMenuName?.(stack, name) ?? name;
        return name;
    }

    groundItemMenuTarget(stack: ClientGroundItemStack, target: string): string {
        for (const plugin of this.plugins) target = plugin.groundItemMenuTarget?.(stack, target) ?? target;
        return target;
    }

    deprioritizeGroundItem(stack: ClientGroundItemStack): boolean {
        return this.plugins.some((plugin) => plugin.deprioritizeGroundItem?.(stack) === true);
    }

    appendLocalPlayerOverheads(
        host: WebGLOsrsRendererHost,
        index: number | undefined,
        output: OverheadTextEntry[],
        maxEntries: number,
        playerDefaultHeightTiles: number | undefined,
    ): void {
        for (const plugin of this.plugins) {
            plugin.appendLocalPlayerOverheads?.(host, index, output, maxEntries, playerDefaultHeightTiles);
        }
    }

    updateWidgetLayout(): void {
        for (const plugin of this.implementing("updateWidgetLayout")) plugin.updateWidgetLayout!();
    }

    renderHud(client: OsrsClient): ReactNode[] {
        const huds: ReactNode[] = [];
        this.plugins.forEach((plugin, i) => {
            const hud = plugin.renderHud?.(client);
            // The plugin list only grows, so its index is a stable key.
            if (hud) huds.push(createElement(Fragment, { key: i }, hud));
        });
        return huds;
    }

}
