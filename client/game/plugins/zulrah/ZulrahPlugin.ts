import { SNAKEBOSS_DEATH, SNAKEBOSS_EMERGEFAST, SNAKEBOSS_SINKFAST, SNAKEBOSS_SPAWN } from "@runelite/api/gameval/AnimationID";
import { SNAKEBOSS_FIREBALL, SNAKEBOSS_ORB } from "@runelite/api/gameval/SpotanimID";
import type { Graphics2D } from "@runelite/awt/Graphics2D";
import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { OverlayPanel } from "@runelite/client/ui/overlay/OverlayPanel";
import { LineComponent } from "@runelite/client/ui/overlay/components/LineComponent";
import { TitleComponent } from "@runelite/client/ui/overlay/components/TitleComponent";
import { GameState } from "@runelite/api/GameState";
import type { GameStateChanged } from "@runelite/api/events";
import { baseNpcTypeId } from "../../../custom/npcs/NpcModelOverrideRegistry";
import { subscribeProjectiles } from "../../../network/ServerConnection";
import { ClientState } from "../../ClientState";
import type { OsrsClient } from "../../OsrsClient";
import { fromLocalInstance } from "../../scene/worldPoint";
import type { HealthBarEvent, WidgetOverlay } from "../ClientPluginManager";
import { FORMS, ZulrahRotation, zulrahPhaseKey } from "./ZulrahRotation";

export const ZulrahConfig = ConfigGroup("zulrahhelper", {
    showNext: ConfigItem({ name: "Next phase", description: "Show the remaining possible next forms and positions.", default: true }),
    showPrayer: ConfigItem({ name: "Prayer prompts", description: "Show the usual protection prayer and the next alternating Jad attack.", default: true }),
});

export class ZulrahPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Zulrah Plugin",
        description: "Follow Zulrah’s rotation and see the possible next phase.",
        configKey: "zulrahplugin",
    };
    static config = ZulrahConfig;

    private readonly config = inject(ConfigManager).getConfig(ZulrahConfig);
    private readonly rotation = new ZulrahRotation();
    private readonly overlay = new ZulrahOverlay(() => this.rows());
    private boss?: number;
    private dead?: number;
    private unsubscribe?: () => void;

    constructor(private readonly client = inject<OsrsClient>(CLIENT_TOKEN)) {
        super();
    }

    widgetOverlays(): WidgetOverlay[] {
        return this.isStarted() ? [this.overlay] : [];
    }

    protected async startUp(): Promise<void> {
        this.unsubscribe = subscribeProjectiles((launch) => {
            if (this.boss === undefined || launch.source.actor?.kind !== "npc" || launch.source.actor.serverId !== this.boss) return;
            if (launch.projectileId === SNAKEBOSS_ORB) this.rotation.projectile("Ranged");
            else if (launch.projectileId === SNAKEBOSS_FIREBALL) this.rotation.projectile("Magic");
        });
        this.onGameTick();
    }

    protected async shutDown(): Promise<void> {
        this.unsubscribe?.();
        this.unsubscribe = undefined;
        this.reset();
    }

    onGameStateChanged(event: GameStateChanged): void {
        if (event.getGameState() !== GameState.LOGGED_IN) this.reset();
    }

    onHealthBar(event: HealthBarEvent): void {
        if (this.boss !== undefined && event.type === "npc" && event.serverId === this.boss &&
            !event.bar.removed && event.bar.health2 === 0) {
            this.dead = this.boss;
            this.boss = undefined;
        }
    }

    onGameTick(): void {
        const npcs = this.client.npcEcs;
        const scene = { templates: ClientState.instanceTemplateChunks, baseX: ClientState.baseX, baseY: ClientState.baseY };
        for (const npc of npcs.getServerLinkedEcsIds()) {
            const id = baseNpcTypeId(npcs.getNpcTypeId(npc));
            const serverId = npcs.getServerId(npc);
            if (!(id in FORMS) || serverId === this.dead) continue;
            const state = npcs.getServerState(npc);
            if (!state) continue;
            const tile = { x: state.tileX, y: state.tileY, plane: state.plane };
            const key = zulrahPhaseKey(id, tile) ?? zulrahPhaseKey(id, fromLocalInstance(scene, tile));
            if (!key) continue;

            const animation = npcs.getSeqId(npc);
            if (animation === SNAKEBOSS_DEATH) {
                this.dead = serverId;
                break;
            }
            if (serverId !== this.boss) {
                this.boss = serverId;
                this.dead = undefined;
                this.rotation.start(key, animation === SNAKEBOSS_SPAWN);
            } else if (animation === SNAKEBOSS_SINKFAST) {
                this.rotation.dive();
            } else if (key !== this.rotation.current || (this.rotation.diving && animation === SNAKEBOSS_EMERGEFAST)) {
                this.rotation.rise(key);
            }
            return;
        }
        this.boss = undefined;
        if (this.dead !== undefined && npcs.getEcsIdForServer(this.dead) === undefined) this.dead = undefined;
    }

    private reset(): void {
        this.boss = undefined;
        this.dead = undefined;
    }

    private rows(): string[] {
        if (this.boss === undefined || !this.rotation.current) return [];
        const rows: string[] = [];
        const { phaseNumber, current, diving } = this.rotation;
        rows.push(diving ? "Submerged" : current);
        if (phaseNumber === undefined) rows.push("Rotation not yet identified");
        else {
            const names = this.rotation.names();
            rows.push(names.length === 1 ? `${names[0]} · Phase ${phaseNumber}` : `Phase ${phaseNumber} · ${names.length} rotations`);
            if (this.config.showPrayer() && this.rotation.guidance()) rows.push(this.rotation.guidance()!);
            if (this.config.showNext()) rows.push(...this.rotation.next().map((phase) => `Next: ${phase}`));
        }
        return rows;
    }
}

class ZulrahOverlay extends OverlayPanel {
    constructor(private readonly rows: () => string[]) {
        super("ZulrahRotationOverlay");
        this.setPreferredSize({ width: 183, height: 0 });
    }

    render(graphics: Graphics2D) {
        const rows = this.rows();
        if (!rows.length) return null;
        this.panelComponent.getChildren().push(TitleComponent.builder().text("Zulrah").build());
        for (const row of rows) this.panelComponent.getChildren().push(LineComponent.builder().left(row).build());
        return super.render(graphics);
    }
}
