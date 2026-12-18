import { INSIDE_WILDERNESS, PVP_AREA_CLIENT } from "@runelite/api/gameval/VarbitID";
import { Notifier } from "@runelite/client/Notifier";
import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";
import { Plugin } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import type { OsrsClient } from "../../OsrsClient";
import type { WidgetOverlay } from "../ClientPluginManager";
import { Text } from "@runelite/client/util/Text";

function jagexName(name: string): string {
    return Text.standardize(Text.toJagexName(name));
}

const config = ConfigGroup("WildernessPlayerAlarm", {
    alarmRadius: ConfigItem({ name: "Alarm radius", description: "Distance in tiles.", default: 15, range: { min: 0, max: 30 } }),
    notify: ConfigItem({ name: "Notify on first sighting", default: false }),
    pvpWorldAlerts: ConfigItem({ name: "Also alert in PvP areas", default: false }),
    ignoreFriends: ConfigItem({ name: "Ignore friends", default: true }),
    ignoreClan: ConfigItem({ name: "Ignore clan", default: true }),
    ignoreFriendsChat: ConfigItem({ name: "Ignore friends chat", default: false }),
    ignoreIgnored: ConfigItem({ name: "Skip players on ignore list", default: false }),
    customIgnores: ConfigItem({ name: "Other names to ignore", description: "Separate names with commas or new lines.", textArea: true, default: "" }),
    timeoutToIgnore: ConfigItem({ name: "Timeout (seconds)", description: "Stop warning for the same player until they leave range. Zero keeps warning.", range: { min: 0, max: 600 }, default: 0 }),
    flashColor: ConfigItem({ name: "Flash color", color: true, alpha: true, default: 0x46ffff00 }),
    flashControl: ConfigItem({ name: "Flash speed", enum: { Off: -1, Slow: 80, Normal: 40, Fast: 20, Solid: 0 }, default: 40 }),
    flashLayer: ConfigItem({ name: "Flash layer", enum: { "Above scene": "scene", "Above widgets": "widgets" }, default: "scene" }),
});

// Ground-floor outline used by the TSPS Ferox Enclave barriers.
const boundary = [[3126,3618],[3130,3618],[3131,3617],[3139,3617],[3140,3618],[3144,3618],[3144,3620],[3150,3626],[3153,3626],[3154,3627],[3156,3627],[3156,3634],[3155,3634],[3155,3636],[3156,3636],[3156,3647],[3148,3647],[3147,3646],[3139,3646],[3138,3645],[3138,3640],[3125,3640],[3125,3633],[3123,3631],[3123,3623],[3124,3622],[3126,3622]];
function inFerox(x: number, y: number): boolean {
    if (x < 3123 || x > 3156 || y < 3617 || y > 3647) return false;
    let inside = false;
    for (let i = 0, j = boundary.length - 1; i < boundary.length; j = i++) {
        const [ax, ay] = boundary[i];
        const [bx, by] = boundary[j];
        if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) inside = !inside;
    }
    return inside;
}

export class WildernessPlayerAlarmPlugin extends Plugin {
    static descriptor = {
        name: "Wilderness Player Alarm", configKey: "wildernessplayeralarmplugin", enabledByDefault: false,
        description: "Flash the screen when another player comes near you in the Wilderness.",
    };
    static config = config;
    private readonly options = inject(config);
    private readonly client = inject<OsrsClient>(CLIENT_TOKEN);
    private readonly notifier = new Notifier(this.client);
    private readonly seen = new Map<string, number>();
    private active = false;

    readonly widgetOverlay: WidgetOverlay = this.createOverlay();

    private createOverlay(): WidgetOverlay {
        const plugin = this;
        return {
            get drawBelowWidgets() { return plugin.options.flashLayer() === "scene"; },
            signature: () => this.flashing() ? this.options.flashColor() + "/" + this.options.flashLayer() : "",
            draw: ({ renderer }) => {
                if (!this.flashing()) return [];
                const color = this.options.flashColor();
                const { width, height } = renderer;
                renderer.drawRect(0, 0, width, height, [
                    ((color >>> 16) & 255) / 255, ((color >>> 8) & 255) / 255, (color & 255) / 255, (color >>> 24) / 255,
                ]);
                return [{ x: 0, y: 0, w: width, h: height }];
            },
        };
    }

    private flashing(): boolean {
        if (!this.active || !this.isStarted() || !this.client.isLoggedIn()) return false;
        const rate = this.options.flashControl();
        return rate === 0 || (rate > 0 && this.client.transmitCycles.cycleCntr % rate >= rate / 2);
    }

    private clear(): void {
        this.seen.clear();
        this.active = false;
    }

    protected override async shutDown(): Promise<void> { this.clear(); }
    onGameStateChanged(): void { this.clear(); }

    onGameTick(): void {
        const { playerEcs: players, controlledPlayerServerId, varManager, cs2Vm } = this.client;
        const opts = this.options;
        if (!this.isStarted() || !this.client.isLoggedIn()) return this.clear();
        const wild = varManager.getVarbit(INSIDE_WILDERNESS) === 1;
        if (!wild && !(opts.pvpWorldAlerts() && varManager.getVarbit(PVP_AREA_CLIENT) === 1)) return this.clear();
        const local = players.getIndexForServerId(controlledPlayerServerId);
        if (local === undefined || players.getWorldViewId(local) >= 0) return this.clear();
        const social = cs2Vm?.context;
        const excluded = new Set(opts.customIgnores().split(/[,\n]/).map(jagexName));
        if (opts.ignoreFriends()) for (const p of social?.friendList ?? []) excluded.add(jagexName(p.name));
        if (opts.ignoreClan()) for (const n of social?.clanChannel?.userNames ?? []) excluded.add(jagexName(n));
        if (opts.ignoreFriendsChat()) for (const p of social?.clanMembers ?? []) excluded.add(jagexName(p.name));
        if (opts.ignoreIgnored()) for (const p of social?.ignoreList ?? []) excluded.add(jagexName(p.name));
        const radius = opts.alarmRadius();
        const timeout = opts.timeoutToIgnore() * 1000;
        const current = new Set<string>();
        let alert = false;
        for (const i of players.getAllActiveIndices()) {
            if (i === local || players.getIsHidden(i) || players.getLevel(i) !== players.getLevel(local) || players.getWorldViewId(i) >= 0) continue;
            const x = players.getX(i), y = players.getY(i);
            if (Math.floor(Math.hypot(x - players.getX(local), y - players.getY(local)) / 128) > radius) continue;
            if (wild && players.getLevel(i) === 0 && inFerox(x >> 7, y >> 7)) continue;
            const name = jagexName(players.getName(i) ?? "");
            if (!name || excluded.has(name)) continue;
            const elapsed = this.seen.get(name) ?? 0;
            if (!timeout || elapsed <= timeout) alert = true;
            if (timeout) {
                this.seen.set(name, elapsed + 600);
                current.add(name);
            }
        }
        for (const name of this.seen.keys()) if (!current.has(name)) this.seen.delete(name);
        if (alert && !this.active && opts.notify()) this.notifier.notify("Player spotted!");
        this.active = alert;
    }
}
