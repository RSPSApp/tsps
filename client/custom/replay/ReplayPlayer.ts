import { setClientClockSpeed } from "../../common/utils/ClientClock";
import type { OsrsClient } from "../../game/OsrsClient";
import { GameState } from "../../game/login/GameState";
import { initServerConnection } from "../../network/serverConnection/connection/init";
import { state } from "../../network/serverConnection/state";
import type { GfxManager } from "../../render/gfx/GfxManager";
import type { Replay, ReplayTick } from "./ReplayFile";
import { ReplaySocket } from "./ReplaySocket";

/** WebGL keeps its graphics on the renderer, WebGPU with its actors. */
type RendererGraphics = OsrsClient["renderer"] & { gfxManager?: GfxManager; getActorGfxManager?(): GfxManager | undefined };

const CLIENT_CYCLE_MS = 20;
/** After a jump this many ticks run in full, so that walks, hits and animations under way look as they did. */
const SETTLE_TICKS = 8;
/** A jump hands the page back this often, so that it stays responsive. */
const SEEK_SLICE_MS = 30;

/** Who the camera follows. "recorded" is the player the recording was made of, cutscene cameras included. */
export type ReplayView = "recorded" | "free" | { playerServerId: number } | { npcServerId: number };

/**
 * Plays a recording in the game client: the server's packets go through the client's own connection code, a tick's packets
 * every tick of client cycles. Pausing and speed act on the client's clock, so everything on screen follows.
 */
export class ReplayPlayer {
    replay?: Replay;
    /** Whose stream plays: the place in `replay.info.players`. */
    watched = 0;
    /** Ticks of the recording played so far. */
    position = 0;
    playing = false;
    seeking = false;
    error?: string;
    speed = 1;
    view: ReplayView = "recorded";
    onChange: () => void = () => {};

    private ticks: ReplayTick[] = [];
    /** The next of `ticks`. */
    private next = 0;
    private socket?: ReplaySocket;
    private cycles = 0;
    private seekRun = 0;
    /** Whether the camera was taken from the recording. */
    private moved = false;
    /** The map, the view distance and the sounds follow the free camera, paused or not. */
    private readonly freeCameraTile: { x: number; y: number; level: number };

    constructor(private readonly client: OsrsClient) {
        this.freeCameraTile = {
            get x() { return Math.floor(client.camera.getPosX()); },
            get y() { return Math.floor(client.camera.getPosZ()); },
            get level() {
                const player = client.playerEcs.getIndexForServerId(client.controlledPlayerServerId);
                return player === undefined ? 0 : client.playerEcs.getLevel(player);
            },
        };
        client.onClientCycle = () => this.cycle();
    }

    async load(replay: Replay): Promise<void> {
        const ticks = await replay.stream(0);
        this.replay = replay;
        this.ticks = ticks;
        this.watched = 0;
        this.error = undefined;
        this.view = "recorded";
        this.playing = true;
        this.socket = undefined;
        await this.seek(0);
    }

    /** Another recorded player, at the same moment. */
    async watch(index: number): Promise<void> {
        const replay = this.replay;
        if (!replay || index === this.watched || !replay.info.players[index]) return;
        this.watched = index;
        this.view = "recorded";
        this.onChange();
        const ticks = await replay.stream(index);
        if (this.replay !== replay || this.watched !== index) return;
        this.ticks = ticks;
        this.socket = undefined;
        await this.seek(this.position - 1);
    }

    setPlaying(playing: boolean): void {
        this.playing = playing;
        if (playing && this.replay && this.position >= this.replay.info.ticks) {
            void this.seek(0);
            return;
        }
        this.applyClock();
        this.onChange();
    }

    setSpeed(speed: number): void {
        this.speed = speed;
        this.applyClock();
        this.onChange();
    }

    setView(view: ReplayView): void {
        this.view = view;
        this.applyView();
        this.onChange();
    }

    /**
     * Jumps so that `tick` is the last tick played. Back, or to another player, means playing their stream again from its start,
     * unseen. Someone who came later is shown from when they came.
     */
    async seek(tick: number): Promise<void> {
        const { replay, ticks } = this;
        if (!replay) return;
        const target = Math.max(ticks[0].at, Math.min(replay.info.ticks - 1, Math.trunc(tick)));
        const run = ++this.seekRun;
        let end = ticks.findIndex((entry) => entry.at > target);
        if (end < 0) end = ticks.length;
        let start = end - 1;
        while (!ticks[start].start) start--;
        if (!this.socket || this.next > end || this.next < start) this.next = start;
        this.seeking = true;
        this.applyClock();
        const settleFrom = Math.max(this.next, end - SETTLE_TICKS);
        // Everything heard on the way would play at once.
        const { soundListeners, playJingleListeners } = state;
        while (this.next < end && !this.error) {
            state.soundListeners = new Set();
            state.playJingleListeners = new Set();
            try {
                const sliceEnd = performance.now() + SEEK_SLICE_MS;
                while (this.next < end && performance.now() < sliceEnd && !this.error) {
                    if (this.next === settleFrom) this.dropFlyingGraphics();
                    const settling = this.next >= settleFrom;
                    this.deliver();
                    if (settling && this.next < end) this.client.runClientTicks(this.cyclesPerTick());
                }
            } finally {
                state.soundListeners = soundListeners;
                state.playJingleListeners = playJingleListeners;
            }
            this.onChange();
            await new Promise((resolve) => setTimeout(resolve, 0));
            if (run !== this.seekRun) return;
        }
        this.position = target + 1;
        this.cycles = 0;
        this.seeking = false;
        this.applyClock();
        this.onChange();
    }

    /** Stops where it is: the list is open again. */
    unload(): void {
        this.seekRun++;
        this.seeking = false;
        this.replay = undefined;
        this.playing = false;
        this.applyClock();
        this.onChange();
    }

    /** The watched player had left the game, or the recorded area, by now: the screen shows their last tick. */
    get away(): boolean {
        const last = this.ticks[this.next - 1];
        return !this.seeking && last !== undefined && last.at < this.position - 1;
    }

    private cyclesPerTick(): number {
        return Math.max(1, Math.round((this.replay?.info.tickMs ?? 600) / CLIENT_CYCLE_MS));
    }

    private cycle(): void {
        // The scene of the first tick is still loading: the next ticks wait for it.
        if (!this.playing || this.seeking || !this.replay || this.client.gameState !== GameState.LOGGED_IN) return;
        if (++this.cycles < this.cyclesPerTick()) return;
        this.cycles = 0;
        // Nothing for a while the player was away.
        if (this.ticks[this.next]?.at === this.position) this.deliver();
        this.position++;
        if (this.position >= this.replay.info.ticks) {
            this.playing = false;
            this.applyClock();
        }
        this.onChange();
    }

    private deliver(): void {
        const tick = this.ticks[this.next++];
        if (tick.start) this.connect();
        this.socket!.deliver(tick.data);
        this.applyView();
    }

    /** A new stream starts with a login: the world before it is cleared, as at a logout. */
    private connect(): void {
        const client = this.client;
        client.updateGameState(GameState.LOGIN_SCREEN);
        client.updateGameState(GameState.CONNECTING);
        state.socket?.close();
        state.createSocket = () => (this.socket = new ReplaySocket(() => {
            this.error = "This replay was made with another version of the game.";
            this.playing = false;
            this.onChange();
        }));
        initServerConnection(state.lastUrl);
        this.socket!.open();
        this.socket!.deliver(this.replay!.content);
    }

    private dropFlyingGraphics(): void {
        const renderer = this.client.renderer as RendererGraphics | undefined;
        renderer?.getProjectileManager()?.clear();
        (renderer?.gfxManager ?? renderer?.getActorGfxManager?.())?.clear();
    }

    /** Runs also while a scene loads, paused or not: loading needs the client's cycles. */
    private applyClock(): void {
        const loading = this.client.gameState !== GameState.LOGGED_IN;
        setClientClockSpeed(this.seeking ? 0 : loading ? 1 : this.playing ? this.speed : 0);
        if (loading && this.replay && !this.seeking) setTimeout(() => this.applyClock(), 100);
    }

    /** After every tick too: the recording can move the camera itself (a cutscene). */
    private applyView(): void {
        const { client, view } = this;
        if (view === "recorded") {
            if (this.moved) {
                client.cameraTarget = undefined;
                client.followPlayerCamera = true;
            }
            this.moved = false;
            return;
        }
        this.moved = true;
        client.camera.clearScriptedCamera();
        client.followPlayerCamera = view !== "free";
        client.cameraTarget = view === "free" ? this.freeCameraTile : view;
    }

}
