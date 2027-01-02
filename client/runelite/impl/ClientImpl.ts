import type { Actor, Client, NodeCache, NPC, NPCComposition, Player, SpriteIndex, WorldView } from "@runelite/api/Client";
import type { CollisionData } from "@runelite/api/CollisionData";
import { KeyCode } from "@runelite/api/KeyCode";
import { Point } from "@runelite/api/Point";
import { LocalPoint } from "@runelite/api/coords/LocalPoint";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import type { ChatMessageType } from "@runelite/api/ChatMessageType";
import type { Deque } from "@runelite/api/Deque";
import type { EnumComposition } from "@runelite/api/EnumComposition";
import { GameState } from "@runelite/api/GameState";
import type { GraphicsObject } from "@runelite/api/GraphicsObject";
import type { HashTable } from "@runelite/api/HashTable";
import type { IterableHashTable } from "@runelite/api/IterableHashTable";
import { HintArrowType } from "@runelite/api/HintArrowType";
import { ItemContainer } from "@runelite/api/Item";
import type { ItemComposition } from "@runelite/api/ItemComposition";
import type { Menu, MenuEntry } from "@runelite/api/Menu";
import type { MessageNode } from "@runelite/api/MessageNode";
import type { ObjectComposition } from "@runelite/api/ObjectComposition";
import type { ModelData } from "@runelite/api/ModelData";
import type { Prayer } from "@runelite/api/Prayer";
import { LOCAL_TILE_SIZE, type PerspectiveClient } from "@runelite/api/Perspective";
import type { Preferences } from "@runelite/api/Preferences";
import type { Projectile } from "@runelite/api/Projectile";
import type { RuneLiteObject } from "@runelite/api/RuneLiteObject";
import type { Scene } from "@runelite/api/Scene";
import type { ScriptEventBuilder } from "@runelite/api/ScriptEventBuilder";
import type { SpritePixels } from "@runelite/api/SpritePixels";
import type { IndexedSprite } from "@runelite/api/IndexedSprite";
import type { StructComposition } from "@runelite/api/StructComposition";
import type { Tile } from "@runelite/api/Tile";
import type { WidgetNode as MountedInterface } from "@runelite/api/WidgetNode";
import type { Widget } from "@runelite/api/widgets/Widget";
import { WidgetUtil } from "@runelite/api/widgets/WidgetUtil";
import type { World } from "@runelite/api/World";
import type { SwitcherWorld } from "../../game/worldswitcher/worldList";
import { WorldType } from "@runelite/api/WorldType";
import type { WorldMap } from "@runelite/api/worldmap/WorldMap";
import { TOPLEVEL_WORLD_VIEW } from "@runelite/api/WorldView";
import { TOPLEVEL } from "@runelite/api/gameval/InterfaceID";
import * as InventoryID from "@runelite/api/gameval/InventoryID";
import { FOLLOWER_NPC } from "@runelite/api/gameval/VarPlayerID";
import type { Dimension } from "@runelite/awt/Shapes";
import { ClientState } from "../../game/ClientState";
import type { OsrsClient } from "../../game/OsrsClient";
import { hintArrow } from "../../game/HintArrow";
import { minimapRotation } from "../../game/scene/minimapProjection";
import { markChatTransmit } from "../../game/TransmitCycles";
import { state } from "../../network/serverConnection/state";
import { getClientCycle, getCurrentTick } from "../../network/serverConnection/timing";
import { IndexType } from "../../rs/cache/IndexType";
import { chatHistory } from "../../rs/cs2/ChatHistory";
import { clientDisplayState } from "../../rs/cs2/ClientDisplayState";
import { RS_TO_RADIANS } from "../../rs/MathConstants";
import { SKILL_IDS, type SkillId } from "../../rs/skill/skills";
import { SpriteLoader } from "../../rs/sprite/SpriteLoader";
import type { InterfaceParent } from "../../widgets/WidgetManager";
import type { WidgetNode } from "../../widgets/WidgetNode";
import { dbRowsByValue, dbTableField, dbTableRows } from "./ClientDatabase";
import { getEnum, getItemDefinition, getObjectDefinition, getStructComposition } from "./ClientDefinitions";
import { clearHintArrow, hintArrowNpcIndex, hintArrowPlayerIndex, hintArrowPoint, setHintArrow } from "./ClientHintArrows";
import { scenesOf } from "./Scenes";
import { toRuneLiteGameState } from "./GameStateMapping";
import { npcComposition } from "./ActorImpl";
import { actorsOf } from "./Actors";
import { messageNode, messageTable, toEngineMessage } from "./MessageNodeImpl";
import { ModelDataImpl } from "./ModelDataImpl";
import { createProjectile, projectileOf } from "./ProjectileImpl";
import { RuneLiteObjectImpl } from "./RuneLiteObjectImpl";
import { ScriptEventBuilderImpl } from "./ScriptEventImpl";
import { spriteOverrides } from "./SpriteOverrides";
import { SpritePixelsImpl } from "./SpritePixelsImpl";
import { IndexedSpriteImpl } from "./IndexedSpriteImpl";
import { modIcons, setModIcons } from "./ModIcons";
import { childNode, getWidget, wrapWidget, type WidgetImpl } from "./WidgetImpl";
import { WorldImpl } from "./WorldImpl";

/** RuneLite's Constants.CLIENT_TICK_LENGTH. */
const CLIENT_TICK_LENGTH = 20;
/** The cache's ^gameoption_wave_volume and ^gameoption_ambient_volume. */
const SOUND_EFFECT_VOLUME = 8, AREA_SOUND_VOLUME = 9;

/** The RuneLite `Client` facade over our engine. */
export class ClientImpl implements Client, PerspectiveClient {
    constructor(private readonly osrsClient: OsrsClient) {}

    // What Perspective reads, so it takes this facade as RuneLite's takes its Client.
    get camera() {
        return this.osrsClient.camera;
    }

    get sceneGeometry() {
        return this.osrsClient.sceneGeometry;
    }

    get minimapGeometry() {
        return this.osrsClient.minimapGeometry;
    }

    get npcEcs() {
        return this.osrsClient.npcEcs;
    }

    get npcTypeLoader() {
        return this.osrsClient.npcTypeLoader;
    }

    getGameState(): GameState {
        return scenesOf(this.osrsClient).isReloading ? GameState.LOADING : toRuneLiteGameState(this.osrsClient.gameState);
    }

    setGameState(state: GameState): void {
        if (state === GameState.LOADING && this.getGameState() === GameState.LOGGED_IN) scenesOf(this.osrsClient).reload();
    }

    private get actors() {
        return actorsOf(this.osrsClient);
    }

    getLocalPlayer(): Player | null {
        return this.actors.player(this.osrsClient.controlledPlayerServerId);
    }

    getNpcs(): NPC[] {
        return this.actors.allNpcs();
    }

    getNpcByIndex(index: number): NPC | null {
        return this.actors.npc(index);
    }

    getPlayers(): Player[] {
        return [...this.getTopLevelWorldView().players()];
    }

    getVarpValue(varpId: number): number {
        return this.osrsClient.varManager?.getVarp(varpId) ?? 0;
    }

    getVarps(): ArrayLike<number> {
        return this.osrsClient.varManager?.values ?? [];
    }

    getVarbitValue(varbitId: number): number {
        return this.osrsClient.varManager?.getVarbit(varbitId) ?? 0;
    }

    getServerVarpValue(varpId: number): number {
        return this.osrsClient.varManager?.serverValues[varpId] ?? 0;
    }

    getServerVarbitValue(varbitId: number): number {
        return this.osrsClient.varManager?.getServerVarbit(varbitId) ?? 0;
    }

    getVarcIntValue(varcId: number): number {
        // Scripts read an unset varc as -1; RuneLite's API reads it as 0.
        return this.osrsClient.varManager?.varcInts.get(varcId) ?? 0;
    }

    getVarcStrValue(varcId: number): string {
        const value = this.osrsClient.varManager?.getVarcString(varcId);
        return typeof value === "string" ? value : "";
    }

    setVarcIntValue(varcId: number, value: number): void {
        this.osrsClient.varManager?.setVarcInt(varcId, value | 0, true);
    }

    setVarcStrValue(varcId: number, value: string): void {
        this.osrsClient.varManager?.setVarcString(varcId, value, true);
    }

    getRealSkillLevel(skill: SkillId): number {
        return this.osrsClient.cs2Vm?.context?.getStatBase?.(skill) ?? 1;
    }

    getBoostedSkillLevel(skill: SkillId): number {
        return this.osrsClient.cs2Vm?.context?.getStatBoosted?.(skill) ?? 1;
    }

    getSkillExperience(skill: SkillId): number {
        return this.osrsClient.cs2Vm?.context?.getStatXp?.(skill) ?? 0;
    }

    getSkillExperiences(): number[] {
        return SKILL_IDS.map((skill) => this.getSkillExperience(skill));
    }

    getTopLevelInterfaceId(): number {
        return this.osrsClient.widgetManager?.rootInterface ?? -1;
    }

    isResized(): boolean {
        const root = this.osrsClient.widgetManager?.rootInterface;
        return root !== undefined && root !== TOPLEVEL;
    }

    getCanvasWidth(): number {
        return this.osrsClient.renderer?.canvas?.width ?? 0;
    }

    getCanvasHeight(): number {
        return this.osrsClient.renderer?.canvas?.height ?? 0;
    }

    getRealDimensions(): Dimension {
        return { width: this.getCanvasWidth(), height: this.getCanvasHeight() };
    }

    get3dZoom(): number {
        const { camera } = this.osrsClient;
        return Math.round(camera.viewportZoom * camera.getViewZoomScale());
    }

    getScale(): number {
        return this.get3dZoom();
    }

    getViewportXOffset(): number {
        return this.osrsClient.camera.viewportXOffset;
    }

    getViewportYOffset(): number {
        return this.osrsClient.camera.viewportYOffset;
    }

    getViewportWidth(): number {
        return this.osrsClient.camera.viewportWidth;
    }

    getViewportHeight(): number {
        return this.osrsClient.camera.viewportHeight;
    }

    getPreferences(): Preferences {
        const client = this.osrsClient;
        // The game's own volume options count to 100.
        const set = (option: number, volume: number) => client.cs2Vm?.context?.setGameOption?.(option, (volume * 100) / 127);
        return {
            getSoundEffectVolume: () => Math.round(client._sfxVolume * 127),
            setSoundEffectVolume: (volume) => set(SOUND_EFFECT_VOLUME, volume),
            getAreaSoundEffectVolume: () => Math.round(client._ambientVolume * 127),
            setAreaSoundEffectVolume: (volume) => set(AREA_SOUND_VOLUME, volume),
        };
    }

    playSoundEffect(id: number, volumeOrX?: number, sceneY?: number, range = 0, delay = 0): void {
        const sounds = this.osrsClient.soundEffectSystem;
        if (volumeOrX === undefined) return sounds?.playSoundEffect(id);
        if (sceneY === undefined) {
            const { _sfxVolume: set, masterVolume } = this.osrsClient;
            return sounds?.playSoundEffect(id, { volume: (set > 0 ? set : volumeOrX / 127) * masterVolume });
        }
        // The middle of the tile. The listener's plane doesn't count.
        const middle = (sceneTile: number, base: number) => (base + sceneTile) * 128 + 64;
        sounds?.playSoundEffect(id, {
            position: { x: middle(volumeOrX, this.getBaseX()), y: middle(sceneY, this.getBaseY()) },
            radius: range * 128,
            delayMs: delay * CLIENT_TICK_LENGTH,
        });
    }

    addChatMessage(type: ChatMessageType, name: string, message: string, sender: string | null, postEvent = true): MessageNode {
        const [engineType, text] = toEngineMessage(type, message);
        return messageNode(chatHistory.add(engineType, text, name, sender ?? "", false, false, postEvent));
    }

    getMessages(): IterableHashTable<MessageNode> {
        return messageTable(chatHistory);
    }

    refreshChat(): void {
        markChatTransmit();
    }

    getEnergy(): number {
        return this.osrsClient.cs2Vm?.context?.getRunEnergy?.() ?? 0;
    }

    getWeight(): number {
        return this.osrsClient.cs2Vm?.context?.getWeight?.() ?? 0;
    }

    getPlayerOptions(): (string | null)[] {
        return Array.from({ length: 8 }, (_, at) => ClientState.playerOptions.get(at + 1)?.option ?? null);
    }

    getAccountHash(): number {
        return this.osrsClient.runeLite?.account.getAccountHash() ?? -1;
    }

    getUsername(): string {
        return this.osrsClient.runeLite?.account.getUsername() ?? "";
    }

    getWorld(): number {
        return this.osrsClient.worldSwitcher.currentWorld();
    }

    getWorldType(): Set<WorldType> {
        const { loginState, isMembersWorld } = this.osrsClient;
        return WorldType.fromMask(loginState.serverWorldFlags | (isMembersWorld ? 1 : 0));
    }

    createWorld(): World {
        return new WorldImpl();
    }

    /** The listed world a plugin means. None when it gives another address or name: the list may have changed since it read it, and relayed worlds share one address. */
    private listedWorld(world: World): SwitcherWorld | undefined {
        const address = world.getAddress(), name = world.getActivity();
        return this.osrsClient.worldSwitcher.listed()
            .find((one) => one.id === world.getId() && (!address || address === one.host) && (!name || name === one.name));
    }

    changeWorld(world: World): void {
        const listed = this.listedWorld(world);
        if (listed && listed.index >= 0) this.osrsClient.chooseLoginServer(listed.index);
    }

    openWorldHopper(): void {
        if (this.getGameState() === GameState.LOGGED_IN) this.osrsClient.worldSwitcher.open();
    }

    hopToWorld(world: World): void {
        if (this.getGameState() === GameState.LOGGED_IN && this.listedWorld(world)) this.osrsClient.worldSwitcher.pressWorld(world.getId());
    }

    isClientThread(): boolean {
        return true;
    }

    isGpu(): boolean {
        return true;
    }

    getTickCount(): number {
        // RuneLite counts a tick after its GameTick.
        return getCurrentTick() - (state.tickOpen ? 1 : 0);
    }

    getGameCycle(): number {
        return getClientCycle();
    }

    getMouseLastPressedMillis(): number {
        return this.osrsClient.inputManager?.clickTime ?? 0;
    }

    getKeyboardIdleTicks(): number {
        const input = this.osrsClient.inputManager;
        return input ? Math.floor(input.getKeyboardIdleMs() / CLIENT_TICK_LENGTH) : 0;
    }

    /**
     * Throws when the script can't run: before the cache is loaded, or while another script runs
     * (a top-level run would reset that script's stacks). RuneLite runs scripts only on the
     * client thread, between scripts, so it never meets the second case.
     */
    runScript(scriptId: number, ...args: (number | string)[]): void {
        const vm = this.osrsClient.cs2Vm;
        if (!vm || vm.isRunning()) throw new Error(`Client script ${scriptId} can't run now`);
        const script = vm.context?.loadScript?.(scriptId | 0);
        if (!script) throw new Error(`Client script ${scriptId} is not in the cache`);
        const ints = args.filter((arg) => typeof arg === "number");
        const strings = args.filter((arg) => typeof arg === "string");
        vm.run(script, ints, strings, undefined, undefined, args);
    }

    getIntStack(): Int32Array {
        return this.osrsClient.cs2Vm.intStack;
    }

    getIntStackSize(): number {
        return this.osrsClient.cs2Vm.intStackSize;
    }

    setIntStackSize(size: number): void {
        this.osrsClient.cs2Vm.intStackSize = size;
    }

    getObjectStack(): unknown[] {
        return this.osrsClient.cs2Vm.stringStack;
    }

    getObjectStackSize(): number {
        return this.osrsClient.cs2Vm.stringStackSize;
    }

    setObjectStackSize(size: number): void {
        this.osrsClient.cs2Vm.stringStackSize = size;
    }

    createScriptEventBuilder(...args: unknown[]): ScriptEventBuilder {
        const vm = this.osrsClient.cs2Vm;
        if (!vm) throw new Error("Client scripts can't run yet");
        return new ScriptEventBuilderImpl(vm, () => this.osrsClient.widgetManager, args);
    }

    getWidget(id: number, childId?: number): Widget | null {
        return getWidget(this.osrsClient.widgetManager, childId === undefined ? id : WidgetUtil.packComponentId(id, childId));
    }

    private wrapNode(node: WidgetNode | null | undefined): WidgetImpl | null {
        return node ? wrapWidget(this.osrsClient.widgetManager, node) : null;
    }

    getWidgetRoots(): Widget[] {
        const root = this.getTopLevelInterfaceId();
        return root < 0 ? [] : this.osrsClient.widgetManager.getAllGroupRoots(root).map((node) => this.wrapNode(node)!);
    }

    getComponentTable(): HashTable<MountedInterface> {
        const mounts = this.osrsClient.widgetManager?.interfaceParents;
        const mounted = (component: number, { group, type }: InterfaceParent): MountedInterface => ({
            getId: () => group,
            getModalMode: () => type,
            getHash: () => component,
        });
        return {
            get: (component) => {
                const mount = mounts?.get(component);
                return mount ? mounted(component, mount) : null;
            },
            *[Symbol.iterator]() {
                for (const [component, mount] of mounts ?? []) yield mounted(component, mount);
            },
        };
    }

    isWidgetSelected(): boolean {
        return ClientState.isSpellSelected || ClientState.isItemSelected === 1;
    }

    getSelectedWidget(): Widget | null {
        if (!this.isWidgetSelected()) return null;
        const manager = this.osrsClient.widgetManager;
        if (ClientState.isItemSelected !== 1) {
            const { selectedSpellSourceWidget: source, selectedSpellWidget, selectedSpellChildIndex } = ClientState;
            // The child index of a spell can also be its own component's number.
            if (source) return this.wrapNode(source);
            const component = manager.getWidgetByUid(selectedSpellWidget);
            return this.wrapNode(component && (childNode(manager, component, selectedSpellChildIndex) ?? component));
        }
        const container = manager.getWidgetByUid(ClientState.selectedItemWidget);
        return this.wrapNode(container && childNode(manager, container, ClientState.selectedItemSlot));
    }

    getDraggedWidget(): Widget | null {
        return this.wrapNode(this.osrsClient.getWidgetInteractionState()?.dragSourceWidget);
    }

    getDraggedOnWidget(): Widget | null {
        return this.wrapNode(this.osrsClient.getWidgetInteractionState()?.draggedOnWidget);
    }

    setDraggedOnWidget(widget: Widget | null): void {
        const drag = this.osrsClient.getWidgetInteractionState();
        if (!drag) return;
        drag.draggedOnWidget = (widget as WidgetImpl | null)?.node ?? null;
        drag.dropCancelled = widget === null;
    }

    getItemContainer(id: number): ItemContainer | null {
        const client = this.osrsClient;
        const store =
            id === InventoryID.INV ? client.inventory
            : id === InventoryID.WORN ? client.equipment
            // Any other inventory the server has sent (the bank, a puzzle box's pieces, a boat's
            // hold), as the script VM keeps them. The VM map is pre-seeded with empty trade/shop/
            // collection inventories, so only ids the server actually sent count: null until the
            // first one arrives, and again once it stops transmitting (the bank closing), as in RuneLite.
            : id === InventoryID.BANK ? (client.serverSentInventoryIds?.has(id) ? client.bankInventory : undefined)
            : client.serverSentInventoryIds?.has(id) ? client.cs2Vm?.context?.inventories?.get(id)
            : undefined;
        return store ? new ItemContainer(id, store) : null;
    }

    getItemContainers(): ItemContainer[] {
        const ids = new Set([InventoryID.INV, InventoryID.WORN, ...(this.osrsClient.serverSentInventoryIds ?? [])]);
        return [...ids].flatMap((id) => this.getItemContainer(id) ?? []);
    }

    getWorldMap(): WorldMap {
        // The client makes a new one when it loads another cache.
        const map = () => this.osrsClient.worldMapState;
        return {
            getWorldMapPosition: () => new Point(map().displayX, map().displayY),
            getWorldMapZoom: () => map().getZoomScale(),
            setWorldMapPositionTarget: (place) => map().setWorldMapPositionTarget(place.getX(), place.getY()),
            getWorldMapData: () => ({ surfaceContainsPosition: (x, y) => map().currentArea?.containsPosition(x, y) ?? false }),
        };
    }

    getItemDefinition(id: number): ItemComposition | null {
        return getItemDefinition(this.osrsClient, id);
    }

    getEnum(id: number): EnumComposition | null {
        return getEnum(this.osrsClient, id);
    }

    getItemCount(): number {
        return this.osrsClient.objTypeLoader?.getCount() ?? 0;
    }

    setGeSearchResultIndex(index: number): void {
        this.osrsClient.cs2Vm.itemSearchIndex = index;
    }

    setGeSearchResultCount(count: number): void {
        this.osrsClient.cs2Vm.itemSearchCount = count;
    }

    setGeSearchResultIds(ids: ArrayLike<number> | null): void {
        // A short above 32767 is negative.
        this.osrsClient.cs2Vm.itemSearchResults = Array.from(ids ?? [], (id) => id & 0xffff);
    }

    getStructComposition(id: number): StructComposition {
        return getStructComposition(this.osrsClient, id);
    }

    getDBTableField(rowId: number, column: number, tupleIndex: number): (number | string)[] {
        return dbTableField(this.osrsClient, rowId, column, tupleIndex);
    }

    getDBRowsByValue(table: number, column: number, tupleIndex: number, value: number | string): number[] {
        return dbRowsByValue(this.osrsClient, table, column, tupleIndex, value);
    }

    getDBTableRows(table: number): number[] {
        return dbTableRows(this.osrsClient, table);
    }

    isPrayerActive(prayer: Prayer): boolean {
        return this.getVarbitValue(prayer) === 1;
    }

    getObjectDefinition(id: number): ObjectComposition | null {
        return getObjectDefinition(this.osrsClient, id);
    }

    getNpcDefinition(id: number): NPCComposition | null {
        const client = this.osrsClient;
        if (!(id >= 0)) return null;
        let type = client.npcTypeLoader?.load(id | 0);
        if (type?.transforms && client.varManager) type = type.transform(client.varManager, client.npcTypeLoader) ?? type;
        return type ? npcComposition(this.osrsClient, type) : null;
    }

    getTopLevelWorldView(): WorldView {
        return this.actors.worldView(TOPLEVEL_WORLD_VIEW);
    }

    getWorldView(id: number): WorldView | null {
        const known = id === TOPLEVEL_WORLD_VIEW || this.osrsClient.worldViewManager?.getWorldView(id) !== undefined;
        return known ? this.actors.worldView(id) : null;
    }

    getScene(): Scene {
        return this.getTopLevelWorldView().getScene();
    }

    getCollisionMaps(): CollisionData[] {
        return this.getTopLevelWorldView().getCollisionMaps();
    }

    getBaseX(): number {
        return this.getTopLevelWorldView().getBaseX();
    }

    getBaseY(): number {
        return this.getTopLevelWorldView().getBaseY();
    }

    getMapRegions(): number[] {
        return this.getTopLevelWorldView().getMapRegions();
    }

    getInstanceTemplateChunks(): number[][][] {
        return this.getTopLevelWorldView().getInstanceTemplateChunks();
    }

    isInInstancedRegion(): boolean {
        return this.getTopLevelWorldView().isInstance();
    }

    getSelectedSceneTile(): Tile | null {
        return this.getTopLevelWorldView().getSelectedSceneTile();
    }

    getGraphicsObjects(): Iterable<GraphicsObject> {
        return this.getTopLevelWorldView().getGraphicsObjects();
    }

    getProjectiles(): Deque<Projectile> {
        const client = this.osrsClient, manager = client.renderer?.getProjectileManager();
        return {
            [Symbol.iterator]: () => [...(manager?.projectiles.values() ?? [])].map((one) => projectileOf(client, one))[Symbol.iterator](),
            // Plugins add what createProjectile gave them, as they had to once: it is in the list already.
            addLast: () => {},
            clear: () => {
                for (const id of [...(manager?.projectiles.keys() ?? [])]) manager!.remove(id);
            },
        };
    }

    createRuneLiteObject(): RuneLiteObject {
        return new RuneLiteObjectImpl(this.osrsClient, (at, level) => {
            const view = this.getWorldView(at.getWorldView());
            return view && WorldPoint.fromScene(view, at.getSceneX(), at.getSceneY(), level);
        });
    }

    loadModelData(id: number): ModelData | null {
        const data = this.osrsClient.modelLoader?.getModel(id);
        return data ? new ModelDataImpl(data, this.osrsClient.textureLoader) : null;
    }

    createProjectile(id: number, ...args:
        | [WorldPoint, number, Actor | null, WorldPoint, number, Actor | null, number, number, number, number]
        | [number, number, number, number, number, number, number, number, number, Actor | null, number, number]
    ): Projectile {
        if (args.length === 10) {
            const [source, sourceHeight, sourceActor, target, targetHeight, targetActor, startCycle, endCycle, slope, startPos] = args;
            return createProjectile(this.osrsClient, {
                id, source, sourceHeight, sourceActor, target, targetHeight, targetActor, startCycle, endCycle, slope, startPos,
            });
        }
        const [plane, startX, startY, , startCycle, endCycle, slope, startHeight, endHeight, target, targetX, targetY] = args;
        return createProjectile(this.osrsClient, {
            id, startCycle, endCycle, slope, startPos: 0, sourceActor: null, targetActor: target,
            source: WorldPoint.fromLocal(this, startX, startY, plane), sourceHeight: startHeight,
            target: WorldPoint.fromLocal(this, targetX, targetY, plane), targetHeight: endHeight,
        });
    }

    getPlane(): number {
        return ClientState.plane | 0;
    }

    getMouseCanvasPosition(): Point {
        const input = this.osrsClient.inputManager;
        const x = Number(input?.mouseX), y = Number(input?.mouseY);
        return Number.isFinite(x) && Number.isFinite(y) ? new Point(x, y) : new Point(-1, -1);
    }

    getMouseCurrentButton(): number {
        const input = this.osrsClient.inputManager;
        return input?.clickMode2 || (input?.mouseWheelDown ? 4 : 0);
    }

    isKeyPressed(keyCode: number): boolean {
        const input = this.osrsClient.inputManager;
        // Shift is also read from the mouse, for when the game didn't have the keyboard.
        return keyCode === KeyCode.KC_SHIFT ? input.isShiftDown() : input.isKeyHeld(keyCode);
    }

    getMenu(): Menu {
        return this.osrsClient.runeLite.menus.getMenu();
    }

    getMenuEntries(): MenuEntry[] {
        return this.getMenu().getMenuEntries();
    }

    setMenuEntries(entries: readonly MenuEntry[]): void {
        this.getMenu().setMenuEntries(entries);
    }

    createMenuEntry(idx: number): MenuEntry {
        return this.getMenu().createMenuEntry(idx);
    }

    isMenuOpen(): boolean {
        const canvas = this.osrsClient.renderer?.canvas as { __ui?: { menu?: { open?: boolean } } } | undefined;
        return this.osrsClient.menuOpen === true || canvas?.__ui?.menu?.open === true;
    }

    getIndexSprites(): SpriteIndex | null {
        return this.osrsClient.cacheSystem?.getIndex(IndexType.DAT2.sprites) ?? null;
    }

    getSprites(source: SpriteIndex | null, archiveId: number, fileId: number): SpritePixels[] | null {
        // A sprite's archive holds one file, with all its pictures.
        if (!source || fileId !== 0 || !(archiveId >= 0)) return null;
        return SpriteLoader.loadIntoIndexedSprites(source, archiveId)?.map((sprite) => SpritePixelsImpl.of(sprite)) ?? null;
    }

    getModIcons(): IndexedSprite[] {
        return modIcons(this.getIndexSprites());
    }

    setModIcons(modIcons: readonly (IndexedSprite | null)[]): void {
        setModIcons(modIcons, () => this.osrsClient.widgetManager?.invalidateAll());
    }

    createIndexedSprite(): IndexedSprite {
        return new IndexedSpriteImpl();
    }

    getSpriteOverrides(): Map<number, SpritePixels> {
        return spriteOverrides;
    }

    getWidgetSpriteCache(): NodeCache {
        return { reset: () => this.osrsClient.widgetManager?.invalidateAll() };
    }

    setHintArrow(target: NPC | Player | WorldPoint | LocalPoint): void {
        setHintArrow(target instanceof LocalPoint ? WorldPoint.fromLocal(this, target) : target);
    }

    clearHintArrow(): void {
        clearHintArrow();
    }

    getHintArrowNpc(): NPC | null {
        return this.actors.npc(hintArrowNpcIndex());
    }

    getHintArrowPlayer(): Player | null {
        return this.actors.player(hintArrowPlayerIndex());
    }

    getHintArrowPoint(): WorldPoint | null {
        return hintArrowPoint();
    }

    hasHintArrow(): boolean {
        return hintArrow.type !== HintArrowType.NONE;
    }

    getHintArrowType(): number {
        return hintArrow.type;
    }

    getLocalDestinationLocation(): LocalPoint | null {
        // Its place in the scene is the one it had at the click: a scene that moves during the walk leaves it.
        const { destinationWorldX: x, destinationWorldY: y } = ClientState;
        return x !== 0 || y !== 0 ? LocalPoint.fromWorld(this, x, y) : null;
    }

    getFollower(): NPC | null {
        // The NPC's id is in the high half. -1 is nobody.
        return this.actors.npc(this.getVarpValue(FOLLOWER_NPC) & 0xffff);
    }

    getCameraX(): number {
        return Math.trunc(this.getCameraFpX());
    }

    getCameraY(): number {
        return Math.trunc(this.getCameraFpY());
    }

    getCameraZ(): number {
        return Math.trunc(this.getCameraFpZ());
    }

    getCameraFpX(): number {
        return (this.osrsClient.camera.getPosX() - this.getBaseX()) * LOCAL_TILE_SIZE;
    }

    getCameraFpY(): number {
        return (this.osrsClient.camera.getPosZ() - this.getBaseY()) * LOCAL_TILE_SIZE;
    }

    getCameraFpZ(): number {
        return this.osrsClient.camera.getPosY() * LOCAL_TILE_SIZE;
    }

    getCameraPitch(): number {
        return Math.round(this.osrsClient.camera.getScenePitchAngle() * 8) & 16383;
    }

    getCameraFpPitch(): number {
        return this.osrsClient.camera.getScenePitchAngle() * RS_TO_RADIANS;
    }

    getCameraFpYaw(): number {
        // The engine's goes the other way around.
        return (2048 - this.osrsClient.camera.yaw) % 2048 * RS_TO_RADIANS;
    }

    getCameraMode(): number {
        return this.osrsClient.freeCamera.active ? 1 : 0;
    }

    setCameraMode(mode: number): void {
        if (mode !== 0 && mode !== 1) throw new Error("invalid camera mode");
        this.osrsClient.freeCamera.setActive(mode === 1);
    }

    setFreeCameraSpeed(speed: number): void {
        clientDisplayState.freeCamSpeed = speed;
    }

    getCameraFocalPointX(): number {
        return this.focalPoint().x;
    }

    getCameraFocalPointY(): number {
        return this.focalPoint().y;
    }

    getCameraFocalPointZ(): number {
        return this.focalPoint().z;
    }

    setCameraFocalPointX(x: number): void {
        this.moveFocalPoint({ x });
    }

    setCameraFocalPointY(y: number): void {
        this.moveFocalPoint({ y });
    }

    setCameraFocalPointZ(z: number): void {
        this.moveFocalPoint({ z });
    }

    private focalPoint(): { x: number; y: number; z: number } {
        const { camera, freeCamera } = this.osrsClient, free = freeCamera.place();
        const [x, y, z] = free ? [free.x / LOCAL_TILE_SIZE, free.height, free.y / LOCAL_TILE_SIZE] : camera.focalPoint;
        return { x: (x - this.getBaseX()) * LOCAL_TILE_SIZE, y: y * LOCAL_TILE_SIZE, z: (z - this.getBaseY()) * LOCAL_TILE_SIZE };
    }

    private moveFocalPoint(to: { x?: number; y?: number; z?: number }): void {
        if (!this.osrsClient.freeCamera.active) throw new Error("must be in free camera mode");
        const { x, y, z } = { ...this.focalPoint(), ...to };
        this.osrsClient.freeCamera.moveTo(x + this.getBaseX() * LOCAL_TILE_SIZE, z + this.getBaseY() * LOCAL_TILE_SIZE, y);
    }

    getOculusOrbState(): number {
        return this.getCameraMode();
    }

    setOculusOrbState(state: number): void {
        this.setCameraMode(state);
    }

    setOculusOrbNormalSpeed(speed: number): void {
        this.setFreeCameraSpeed(speed);
    }

    isCameraShakeDisabled(): boolean {
        return this.osrsClient.cameraShakeDisabled;
    }

    setCameraShakeDisabled(disabled: boolean): void {
        this.osrsClient.cameraShakeDisabled = disabled;
    }

    getCameraYaw(): number {
        return minimapRotation(this.osrsClient.camera.yaw).yaw14;
    }

    getCameraYawTarget(): number {
        // Our minimap turns with the camera, and this is what plugins turn a drawing on it by.
        return this.getCameraYaw();
    }

    getMinimapZoom(): number {
        return this.osrsClient.minimapZoom;
    }

    getScriptActiveWidget(): Widget | null {
        return this.wrapNode(this.osrsClient.cs2Vm?.activeWidget);
    }

    getScriptDotWidget(): Widget | null {
        return this.wrapNode(this.osrsClient.cs2Vm?.dotWidget);
    }
}
