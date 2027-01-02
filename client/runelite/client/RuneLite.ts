import { getDesktopProfile } from "../../config/clientEnv";
import { DesktopPlugin } from "../../game/plugins/desktop/DesktopPlugin";
import { subscribePluginMessages } from "../../network/serverConnection/domain/pluginMessages";
import { PluginMessage } from "@runelite/api/events/PluginMessage";
import { ClientShutdown, GameStateChanged, OverlayMenuClicked, ProfileChanged, StatChanged, WidgetDrag } from "@runelite/api/events";
import { ClientTick } from "@runelite/api/events/ClientTick";
import { CommandExecuted } from "@runelite/api/events/CommandExecuted";
import { FocusChanged } from "@runelite/api/events/FocusChanged";
import { GameTick } from "@runelite/api/events/GameTick";
import { PostClientTick } from "@runelite/api/events/PostClientTick";
import { BeforeRender } from "@runelite/api/events/BeforeRender";
import type { OsrsClient } from "../../game/OsrsClient";
import { WidgetInteractionController } from "../../game/widgets/WidgetInteractionController";
import { subscribeTickEnd } from "../../network/serverConnection/timing";
import { subscribeSkills } from "../../network/serverConnection/subscriptions/ui";
import { onSpriteOverridesChanged } from "../../widgets/gl/spriteOverrides";
import { setMenuEventHooks } from "../../ui/menu/menuEvents";
import { setManagedMenus } from "../../ui/menu/menuTransforms";
import { ConfigManager } from "./config/ConfigManager";
import { chatHistory } from "../../rs/cs2/ChatHistory";
import { ChatMessageManager } from "./chat/ChatMessageManager";
import { notificationMessage, Notifier, watchNotificationSettings } from "./Notifier";
import { ClientThread } from "./callback/ClientThread";
import { Hooks } from "./callback/Hooks";
import { RenderCallbackManager } from "./callback/RenderCallbackManager";
import { ItemManager } from "./game/ItemManager";
import { NPCManager } from "./game/NPCManager";
import { SkillIconManager } from "./game/SkillIconManager";
import { SpriteManager } from "./game/SpriteManager";
import { KeyManager } from "./input/KeyManager";
import { MouseManager } from "./input/MouseManager";
import { guidePrices } from "../../network/serverConnection/domain/itemPrices";
import { itemPictureKey } from "../../ui/item/ItemIconRenderer";
import { drawItem } from "../../ui/item/itemIconSource";
import { ChatboxPanelManager } from "./game/chatbox/ChatboxPanelManager";
import { AudioPlayer } from "./audio/AudioPlayer";
import { NpcUtil } from "./game/NpcUtil";
import { NpcOverlayService } from "./game/npcoverlay/NpcOverlayService";
import { MenuManager } from "./menus/MenuManager";
import { EventBus } from "./eventbus/EventBus";
import { PluginManager } from "./plugins/PluginManager";
import { ClientToolbar } from "./ui/ClientToolbar";
import { OverlayManager } from "./ui/overlay/OverlayManager";
import { OverlayPlaces } from "./ui/overlay/OverlayPlaces";
import { OverlayRenderer } from "./ui/overlay/OverlayRenderer";
import { InfoBoxManager } from "./ui/overlay/infobox/InfoBoxManager";
import { ModelOutlineRenderer } from "./ui/overlay/outline/ModelOutlineRenderer";
import { tooltipManager } from "./ui/overlay/tooltip/TooltipManager";
import { WorldMapPointManager } from "./ui/overlay/worldmap/WorldMapPointManager";
import { bindPortraitSettings } from "../../game/plugins/portraitmode/PortraitLayout";
import { bindOverlayFonts } from "./ui/overlay/OverlayFonts";
import { CLIENT_TOKEN } from "./plugins/PluginInjector";
import { CORE_PLUGINS, LEGACY_CONFIG_MIGRATIONS, TooltipPlugin } from "./plugins";
import { HUB_PLUGINS } from "./plugins/hub";
import { GameState } from "../api/GameState";
import { ClientImpl } from "../impl/ClientImpl";
import { toRuneLiteGameState } from "../impl/GameStateMapping";
import { bindChatEvents } from "../impl/ChatEventSource";
import { InputSource } from "../impl/InputSource";
import { MenuEventSource } from "../impl/MenuEventSource";
import { bindEffectEvents } from "../impl/EffectEventSource";
import { SceneEventSource } from "../impl/SceneEventSource";
import { ActorEventSource } from "../impl/ActorEventSource";
import { bindScriptEvents } from "../impl/ScriptEventSource";
import { SizeEventSource } from "../impl/SizeEventSource";
import { bindSoundEvents } from "../impl/SoundEventSource";
import { VarEventSource } from "../impl/VarEventSource";
import { syncWorldMapPoints } from "./ui/overlay/worldmap/worldMapLayout";
import { AccountEventSource } from "../impl/AccountEventSource";
import { bindContainerEvents, WidgetSourceBinder } from "../impl/ContainerEventSource";
import { runLegacyConfigMigrations } from "../impl/LegacyConfigMigration";
import { initPerformancePolicy } from "../../game/performance/PerformancePolicy";
import { migrateTileMarkersConfig } from "../../game/plugins/tilemarkers/migrateTileMarkers";
import { migrateTimersConfig } from "../../game/plugins/statustimer/migrateTimers";
import { ServerContentPlugin } from "../../content/Plugins";
import { widgetItemsIn } from "../impl/WidgetItems";
import { GameEventManager } from "./util/GameEventManager";
import { LootManager } from "./game/LootManager";
import { WorldService } from "./game/WorldService";
import { ChatCommandManager } from "./chat/ChatCommandManager";
import { DrawManager } from "./ui/DrawManager";
import { ImageCapture } from "./util/ImageCapture";
import { gameFrame } from "../impl/GameFrame";
import { NpcLootReceived, PlayerLootReceived, ServerNpcLoot } from "@runelite/api/events/LootEvents";

/**
 * Boots the RuneLite-shaped plugin runtime around an OsrsClient: singletons,
 * injector bindings, engine event emitters, legacy config migration and the
 * core plugin list. OsrsClient calls `RuneLite.start(this, loadPlugins)` once.
 */
export class RuneLite {
    static instance?: RuneLite;

    readonly eventBus = new EventBus();
    readonly configManager: ConfigManager;
    readonly pluginManager: PluginManager;
    /** The sidebar's buttons, added by plugins (`inject(ClientToolbar)`). */
    readonly clientToolbar: ClientToolbar;
    /** Work queued for a client tick (`inject(ClientThread)`). */
    readonly clientThread = new ClientThread();
    /** Overlays plugins add (`inject(OverlayManager)`). */
    readonly overlayManager: OverlayManager;
    /** Outlines plugins draw around models (`inject(ModelOutlineRenderer)`). */
    readonly modelOutlineRenderer = new ModelOutlineRenderer();
    /** Info boxes plugins show (`inject(InfoBoxManager)`). */
    readonly infoBoxManager: InfoBoxManager;
    /** The game's pictures (`inject(SpriteManager)`). */
    readonly spriteManager: SpriteManager;
    /** `inject(SkillIconManager)` */
    readonly skillIconManager: SkillIconManager;
    /** Lays out movable overlays and lets the player Alt-drag them. */
    readonly overlayRenderer: OverlayRenderer;
    /** Plugin prompts in the chatbox (`inject(ChatboxPanelManager)`). */
    readonly chatboxPanelManager: ChatboxPanelManager;
    /** Plugin options on widget menus (`inject(MenuManager)`). */
    readonly menuManager = new MenuManager();
    private readonly drawManager = new DrawManager();
    /** Plugin markers on the world map (`inject(WorldMapPointManager)`); the world map draws them. */
    readonly worldMapPointManager: WorldMapPointManager;
    /** The menu events, and the menu `client.getMenu()` returns. */
    readonly menus: MenuEventSource;
    readonly itemManager: ItemManager;
    /** Chat messages plugins add (`inject(ChatMessageManager)`). */
    readonly chatMessageManager: ChatMessageManager;
    /** Plugins' key listeners (`inject(KeyManager)`). */
    readonly keyManager: KeyManager;
    /** Plugins' mouse listeners (`inject(MouseManager)`). */
    readonly mouseManager = new MouseManager();
    /** `inject(Notifier)` */
    readonly notifier: Notifier;
    private readonly widgetSources: WidgetSourceBinder;
    private readonly varEvents = new VarEventSource(this.eventBus);
    /** The logged-in account and the world's kind. */
    readonly account: AccountEventSource;
    /** `inject(RenderCallbackManager)` */
    readonly renderCallbackManager = new RenderCallbackManager();
    private readonly sceneEvents: SceneEventSource;
    private readonly sizeEvents: SizeEventSource;
    private boundVm?: OsrsClient["cs2Vm"];

    private constructor(
        private readonly client: OsrsClient,
        private readonly loadPlugins: boolean,
    ) {
        this.configManager = new ConfigManager(this.eventBus);
        watchNotificationSettings(this.configManager);
        this.worldMapPointManager = new WorldMapPointManager(() => syncWorldMapPoints(client, this.worldMapPointManager));
        this.menus = new MenuEventSource(client, this.eventBus);
        this.sceneEvents = new SceneEventSource(client, this.eventBus, this.renderCallbackManager);
        this.account = new AccountEventSource(client, this.eventBus, this.configManager);
        const api = new ClientImpl(client);
        this.configManager.client = api;
        this.sizeEvents = new SizeEventSource(api, this.eventBus);
        this.chatMessageManager = new ChatMessageManager(api);
        this.notifier = new Notifier(client, (message) => {
            if (api.getGameState() === GameState.LOGGED_IN) this.chatMessageManager.queue(notificationMessage(message));
        });
        this.keyManager = new KeyManager(api);
        this.itemManager = new ItemManager(api, this.clientThread, (itemId, quantity, outline, shadow, quantityMode) =>
            drawItem(client.renderer, itemId, quantity, { outline, shadow, quantityMode }), guidePrices, itemPictureKey, (itemId) => client.objTypeLoader?.load(itemId));
        this.widgetSources = new WidgetSourceBinder(client, (event) => this.eventBus.post(event));
        bindOverlayFonts(this.configManager);
        bindPortraitSettings(this.configManager);
        this.pluginManager = new PluginManager(this.eventBus, this.configManager);
        this.clientToolbar = this.pluginManager.getInjector().get(ClientToolbar);
        this.overlayManager = new OverlayManager(() => toRuneLiteGameState(client.gameState) === GameState.LOGGED_IN, (entry, overlay) => {
            if (this.eventBus.hasSubscribers(OverlayMenuClicked)) this.eventBus.post(new OverlayMenuClicked(entry, overlay));
        }, (key, wanted) => widgetItemsIn(client.widgetManager, key, wanted), new OverlayPlaces(this.configManager));
        this.infoBoxManager = new InfoBoxManager(api, this.eventBus, this.overlayManager, this.configManager, tooltipManager);
        this.spriteManager = new SpriteManager(api, this.clientThread, this.infoBoxManager);
        this.skillIconManager = new SkillIconManager(this.spriteManager);
        this.overlayRenderer = new OverlayRenderer(client, this.configManager);
        this.chatboxPanelManager = new ChatboxPanelManager(client, undefined,
            (tick) => this.eventBus.subscribe(ClientTick, tick));
    }

    static start(client: OsrsClient, loadPlugins = true): RuneLite {
        if (RuneLite.instance) return RuneLite.instance;
        const instance = new RuneLite(client, loadPlugins);
        RuneLite.instance = instance;
        instance.load();
        return instance;
    }

    /** Binds the widget-manager event sources; the client calls this once its widget manager exists. */
    bindWidgetSources(): void {
        this.widgetSources.bind();
    }

    /** Binds the variable events. The client calls this whenever it makes a VarManager. */
    bindVarSources(): void {
        this.varEvents.bind(this.client.varManager);
    }

    /** Binds the script events. The client calls this whenever it makes a script VM. */
    bindScriptSources(): void {
        const vm = this.client.cs2Vm;
        if (!vm || vm === this.boundVm) return;
        this.boundVm = vm;
        // Before any plugin's, which then sees the line as it will be shown.
        vm.scriptCallbackListeners.add((_script, eventName) => this.chatMessageManager.onScriptCallback(eventName));
        bindScriptEvents(vm, () => this.client.widgetManager, this.eventBus);
    }

    /** Binds the sound events. The client calls this whenever it makes a sound system. */
    bindSoundSources(): void {
        const sounds = this.client.soundEffectSystem;
        if (sounds) bindSoundEvents(this.client, sounds, this.eventBus);
    }

    /** A login cleared the varps without notice: posts the ones that changed. */
    syncVarps(): void {
        this.varEvents.sync();
    }

    /** Posts a CommandExecuted for a "::" chat line: the first word is the command, the rest its arguments. */
    postCommandExecuted(line: string): void {
        const [command, ...args] = line.trim().split(/\s+/);
        if (command) this.eventBus.post(new CommandExecuted(command, args));
    }

    /** The world is about to be emptied (a logout or a lost connection), which plugins hear from the game state. */
    leaveScene(): void {
        this.sceneEvents.leave();
        this.modelOutlineRenderer.clear();
    }

    postClientTick(): void {
        this.account.tick();
        this.clientThread.runInvokes();
        this.menus.clientTick();
        this.itemManager.refresh();
        this.sceneEvents.tick();
        this.sizeEvents.tick();
        this.infoBoxManager.cull();
        this.chatMessageManager.process();
        this.pluginManager.scheduler.tick();
        if (this.eventBus.hasSubscribers(ClientTick)) this.eventBus.post(new ClientTick());
    }

    postPostClientTick(): void {
        this.clientThread.runInvokesAtTickEnd();
        if (this.eventBus.hasSubscribers(PostClientTick)) this.eventBus.post(new PostClientTick());
    }

    postBeforeRender(): void {
        tooltipManager.clear();
        if (this.eventBus.hasSubscribers(BeforeRender)) this.eventBus.post(new BeforeRender());
    }

    private load(): void {
        const injector = this.pluginManager.getInjector();
        injector.provide(CLIENT_TOKEN, this.client);
        injector.provide(ChatboxPanelManager, this.chatboxPanelManager);
        injector.provide(ClientThread, this.clientThread);
        injector.provide(OverlayManager, this.overlayManager);
        injector.provide(InfoBoxManager, this.infoBoxManager);
        injector.provide(ModelOutlineRenderer, this.modelOutlineRenderer);
        injector.provide(SpriteManager, this.spriteManager);
        injector.provide(SkillIconManager, this.skillIconManager);
        injector.provide(MenuManager, this.menuManager);
        injector.provide(AudioPlayer, new AudioPlayer());
        injector.provideLazy(NpcUtil, () => new NpcUtil(this.eventBus));
        injector.provideLazy(NpcOverlayService, () => new NpcOverlayService(new ClientImpl(this.client), this.client, this.clientThread, this.overlayManager, this.modelOutlineRenderer, this.eventBus));
        injector.provideLazy(LootManager, () => new LootManager(new ClientImpl(this.client), this.eventBus, injector.get(NpcUtil)));
        const loot = () => injector.get<LootManager>(LootManager);
        this.eventBus.whenSubscribed(NpcLootReceived, loot);
        this.eventBus.whenSubscribed(PlayerLootReceived, loot);
        this.eventBus.whenSubscribed(ServerNpcLoot, () => loot().watchServerLoot());
        injector.provide(ItemManager, this.itemManager);
        injector.provide(NPCManager, new NPCManager(this.client));
        injector.provide(GameEventManager, new GameEventManager(this.client, this.clientThread));
        injector.provide(ChatMessageManager, this.chatMessageManager);
        injector.provideLazy(WorldService, () => new WorldService(this.client.worldSwitcher, () => this.client.isLoggedIn()));
        injector.provideLazy(ChatCommandManager, () => new ChatCommandManager(this.eventBus));
        injector.provide(DrawManager, this.drawManager);
        injector.provide(RenderCallbackManager, this.renderCallbackManager);
        injector.provide(Hooks, new Hooks(this.renderCallbackManager));
        injector.provideLazy(ImageCapture, () => new ImageCapture(new ClientImpl(this.client), this.notifier, this.drawManager, this.eventBus));
        injector.provide(Notifier, this.notifier);
        injector.provide(KeyManager, this.keyManager);
        injector.provide(MouseManager, this.mouseManager);
        injector.provide(WorldMapPointManager, this.worldMapPointManager);
        this.eventBus.subscribe(GameStateChanged, (event) => this.chatboxPanelManager.onGameStateChanged(event));
        setManagedMenus((entries, context) => {
            const menu = this.menuManager.apply(entries, context);
            return this.client.loginState.hideWorldList && context.surface === "widget"
                ? menu.filter(entry => entry.option.replace(/<[^>]*>/g, "").trim() !== "World Switcher")
                : menu;
        });

        this.client.stateMachine.subscribe((transition) => {
            this.eventBus.post(new GameStateChanged(toRuneLiteGameState(transition.to)));
        });

        subscribePluginMessages(({ channel, data }) => this.eventBus.post(new PluginMessage(channel, data)));
        bindChatEvents(chatHistory, (message) => this.eventBus.post(message));

        // A stats snapshot (login) or update: one StatChanged per skill it carries.
        subscribeSkills((update) => {
            for (const skill of update.skills) {
                this.eventBus.post(new StatChanged(skill.id, skill.xp, skill.baseLevel, skill.currentLevel));
            }
        });
        // ItemContainerChanged from the backpack and worn equipment.
        bindContainerEvents(this.client, (event) => this.eventBus.post(event));
        // WidgetLoaded from interface opens, and NPC and player dialogue pages as DIALOG chat
        // messages ("<name>|<text>"), as RuneLite sees them. Both read the widget manager, which the
        // client creates after this constructor-time load and then calls bindWidgetSources().
        this.bindWidgetSources();
        this.bindVarSources();
        this.bindScriptSources();
        setMenuEventHooks(this.menus);
        onSpriteOverridesChanged(() => this.client.widgetManager?.invalidateAll());
        this.eventBus.subscribe(ProfileChanged, () => {
            this.overlayRenderer.reload();
            this.overlayManager.reloadPlaces();
        });
        bindEffectEvents(this.client, this.eventBus);
        // Also as the button is let go, before the drop: plugins tell by getMouseCurrentButton().
        WidgetInteractionController.dragListeners.add(() => {
            if (this.eventBus.hasSubscribers(WidgetDrag)) this.eventBus.post(new WidgetDrag());
        });

        // After the tick's player and NPC updates, as RuneLite does.
        const actorEvents = new ActorEventSource(this.client, this.eventBus);
        subscribeTickEnd(() => {
            this.account.gameTick();
            this.sceneEvents.tick();
            actorEvents.gameTick();
            this.eventBus.post(new GameTick());
        });

        if (typeof window !== "undefined") {
            window.addEventListener("focus", () => this.eventBus.post(new FocusChanged(true)));
            window.addEventListener("blur", () => this.eventBus.post(new FocusChanged(false)));
            window.addEventListener("pagehide", () => this.eventBus.post(new ClientShutdown()));
        }

        // Edit mode: no plugins, so nothing for the overlay renderer to lay out either.
        if (!this.loadPlugins) return;
        runLegacyConfigMigrations(LEGACY_CONFIG_MIGRATIONS, this.configManager);
        migrateTimersConfig(this.configManager);
        migrateTileMarkersConfig(this.configManager);
        // Resolve Auto/Low/Medium/High before anything reads worker counts or map budgets.
        initPerformancePolicy(this.configManager);
        // Draw tooltips after the plugins that contribute them.
        this.pluginManager.loadCorePlugins([...CORE_PLUGINS, ...HUB_PLUGINS, ServerContentPlugin, TooltipPlugin]);

        // Keep engine hooks in registration order, including after a late install or removal.
        const desktop = getDesktopProfile() ? [new DesktopPlugin()] : [];
        const attachPlugins = (): void => {
            this.client.clientPlugins.replace([
                // Before the overlays, which draw into it.
                this.modelOutlineRenderer,
                // First of them, so tooltips an overlay asks for while rendering still make this frame.
                this.overlayManager,
                // Graphics plugins must also unwind shader changes after they stop.
                ...this.pluginManager.getPlugins().filter(plugin => plugin.isStarted() || plugin.sceneProgramsReady),
                ...desktop,
                this.overlayRenderer,
                this.sceneEvents.hides,
                { afterFrame: (scene) => this.drawManager.processDrawComplete(() => gameFrame(scene)) },
            ]);
        };
        attachPlugins();
        this.pluginManager.subscribe(attachPlugins);
        this.overlayRenderer.start();
        // After it, as in RuneLite: an overlay that is dragged keeps the mouse.
        new InputSource(this.client.inputManager, this.keyManager, this.mouseManager);
    }
}
