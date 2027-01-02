import { setClientClockSpeed } from "../common/utils/ClientClock";
import { setAudioSuspended } from "../game/audio/audioContext";
import type { OsrsClient } from "../game/OsrsClient";
import { GameState } from "../game/login/GameState";
import { initServerConnection } from "../network/serverConnection/connection/init";
import { state } from "../network/serverConnection/state";
import type { GfxManager } from "../render/gfx/GfxManager";
import { keepLive } from "./ReplayApi";
import type { Replay, ReplayEvent, ReplayHighlight, ReplayTick } from "./ReplayFile";
import { highlightKey, highlightName, npcPosition, ReplayHighlights } from "./ReplayHighlights";
import { isInterface, ReplayInterface, type InterfaceHighlight } from "./ReplayInterface";
import { ReplaySocket } from "./ReplaySocket";
import { MenuTargetType } from "../rs/MenuEntry";
import type { ClientPlugin } from "../game/plugins/ClientPluginManager";
import type { SimpleMenuEntry } from "../ui/menu/MenuEngine";

/** WebGL keeps its graphics on the renderer, WebGPU with its actors. */
type RendererGraphics = OsrsClient["renderer"] & { gfxManager?: GfxManager; getActorGfxManager?(): GfxManager | undefined };

const CLIENT_CYCLE_MS = 20;
/** After a jump this many ticks run in full, so that walks, hits and animations under way look as they did. */
const SETTLE_TICKS = 8;
/** A jump hands the page back this often, so that it stays responsive. */
const SEEK_SLICE_MS = 30;
/** Tiles: an area is seen whole, whatever the draw distance set for playing. */
const AREA_SCENERY = { drawDistance: 64, detailDistance: 64 };

/** Tiles: the follow camera stands this far from who it follows, so beside the area it still looks at it. */
const AREA_MARGIN = 20;
/** Up is negative: an area opens from this high, wider than the follow camera sees. */
const AREA_CAMERA_Y = -26;
/** Zoom of the follow camera without an interface, whose own scripts do it otherwise: its factor per wheel notch and its limits. */
const ZOOM_NOTCH = 1.12;
const ZOOM_NOTCH_DELTA = 100;
const ZOOM_MIN = 128;
const ZOOM_MAX = 1200;
/** Tiles above the ground: over a player's head, its health bar and its name. */
const LABEL_HEIGHT = 2;
const NOTICE_MS = 6000;
/** Ticks: a live view further behind than this runs a little faster until it has caught up. */
const LIVE_BUFFER = 1;
const CATCH_UP = 0.8;
/** Ticks: a view that is live and falls this far behind (a page in the background, a slow computer) jumps on. */
const LIVE_LAG = 6;
/** Asked for this close to the end of a recording under way, a moment is "now". */
const LIVE_NEAR = 3;
/** Ticks: while it plays, "previous event" passes over the one just jumped to. */
const JUST_SEEN = 4;
/** Ticks at normal speed: what an event points out stays this long after the replay plays on. */
const SHOWN_TICKS = 5;
const MAX_HIGHLIGHTS = 20;
/** Of the height on screen of the player followed, whom the game's menu leaves out: half their width. */
const OWN_WIDTH = 0.25;

/**
 * Who is followed. A recorded player (the place in `replay.info.players`) is seen in their own stream: their interface, and the
 * cutscene cameras they saw. Anyone else in the scene is only looked at.
 */
export type ReplayTarget = { place: number } | { playerServerId: number; name: string } | { npcServerId: number; name: string };

type CameraPose = { x: number; y: number; z: number; pitch: number; yaw: number; fov: { low: number; high: number } };

/**
 * Plays a recording in the game client: the server's packets go through the client's own connection code, a tick's packets
 * every tick of client cycles. Pausing and speed act on the client's clock, so everything on screen follows.
 */
export class ReplayPlayer {
    replay?: Replay;
    /** Whose stream plays: the place in `replay.info.players`, or `replay.overview`. */
    watched = 0;
    /** Ticks of the recording played so far. */
    position = 0;
    playing = false;
    seeking = false;
    /** Stays with what happens now, of a recording that is still under way. */
    atLive = false;
    error?: string;
    speed = 1;
    /** Undefined: the free camera, over the whole area if one was recorded. */
    following?: ReplayTarget;
    /** Who was followed last: "Follow" goes back to them. */
    lastFollowed?: ReplayTarget;
    /** The camera was flown away from who is followed; they stay selected. */
    flown = false;
    /** Why the view changed by itself, for a moment. */
    notice?: string;
    /** The recorded player under the mouse. */
    pointedAt?: { place: number; serverId: number };
    /** The person turned the sound off. */
    muted = false;
    /** What the new event being placed points out so far; undefined while none is placed. */
    picks?: ReplayHighlight[];
    /** While an event is placed: what a click would highlight. */
    pointed?: ReplayHighlight;
    onChange: () => void = () => {};

    private ticks: ReplayTick[] = [];
    /** The next of `ticks`. */
    private next = 0;
    private socket?: ReplaySocket;
    private cycles = 0;
    private seekRun = 0;
    /** Counts the changes of view; `shownRun` is the last one whose stream plays. */
    private viewRun = 0;
    private shownRun = 0;
    private noticeTimer?: ReturnType<typeof setTimeout>;
    /** Where the free camera last stood in the area. */
    private areaCamera?: CameraPose;
    /** The free camera is on its way to the area, with the follow camera: loose before that, the map would wait for it elsewhere. */
    private arriving = false;
    /** Whether the camera was taken from the recording. */
    private moved = false;
    /** The map, the view distance and the sounds follow the free camera, paused or not. */
    private readonly freeCameraTile: { x: number; y: number; level: number };
    private readonly highlights: ReplayHighlights;
    readonly interface: ReplayInterface;
    /** Whose interface can be highlighted in the event being placed. */
    private pickingFor?: string;
    /** The number of the event jumped to, and of the jump. */
    private shownEventId?: number;
    private showRun = 0;
    private debugId = false;
    private readonly hooks: ClientPlugin = {
        scenerySettings: () => this.inOverview ? AREA_SCENERY : undefined,
        // A loose camera turns with the arrow keys only. A touch screen has none.
        handleCameraMouse: ({ input }) => !this.client.followPlayerCamera && !input.isTouch,
        transformCameraRotation: (rotation) => {
            if (!this.client.followPlayerCamera) rotation.dragPitch = rotation.dragYaw = 0;
        },
        handleCameraScroll: ({ camera, input }) => {
            if (!this.client.followPlayerCamera || this.showsInterface) return false;
            const delta = input.getCameraZoomDelta();
            if (delta) {
                const { low, high } = camera.getViewportFovScale();
                const wanted = high * ZOOM_NOTCH ** (-delta / ZOOM_NOTCH_DELTA);
                const zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, wanted));
                camera.setViewportFovScale(Math.round((low / high) * zoom), Math.round(zoom));
            }
            return true;
        },
        // A recorded player in the world is clicked to follow them; the other options would do nothing here.
        transformMenuEntries: (entries, context) => context.surface !== "world" ? entries
            : this.picks ? this.highlightOptions(entries) : this.followOptions(entries),
    };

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
        this.highlights = new ReplayHighlights(client);
        Object.assign(this.hooks, this.highlights.hooks);
        this.interface = new ReplayInterface(client);
    }

    async load(replay: Replay): Promise<void> {
        const watched = replay.overview ?? 0;
        const ticks = await replay.stream(watched);
        // Again for every replay: the client drops hooks when its own plugins change.
        this.client.clientPlugins.add(this.hooks);
        this.replay = replay;
        this.client.playerEcs.keepAppearances = true;
        this.areaCamera = undefined;
        this.arriving = false;
        this.lastFollowed = undefined;
        this.flown = false;
        this.notice = undefined;
        this.shownRun = ++this.viewRun;
        this.ticks = ticks;
        this.watched = watched;
        this.error = undefined;
        this.following = { place: watched };
        this.playing = true;
        this.socket = undefined;
        this.atLive = replay.live;
        if (replay.live) this.speed = 1;
        if (replay.live) void keepLive(replay, () => this.replay === replay, () => this.recorded());
        await this.moveTo(replay.live ? replay.info.ticks - 1 : 0);
        if (this.replay !== replay) return;
        if (this.inOverview) {
            this.following = undefined;
            this.arrive();
        } else this.lastFollowed = this.following;
        this.onChange();
    }

    get inOverview(): boolean {
        return this.replay !== undefined && this.watched === this.replay.overview;
    }

    /** The followed player's own interface is on screen; nobody else's was recorded. */
    get showsInterface(): boolean {
        return !this.inOverview && this.following !== undefined && "place" in this.following;
    }

    /** At the same moment, with the camera on them. */
    async follow(target: ReplayTarget, notice?: string): Promise<void> {
        const { replay } = this;
        if (!replay || ("place" in target && !replay.info.players[target.place])) return;
        if (!this.following && this.inOverview && !this.arriving) this.areaCamera = this.cameraPose();
        this.arriving = false;
        const stream = "place" in target ? target.place : this.inArea(this.positionOf(target)) ? replay.overview! : this.watched;
        this.following = this.lastFollowed = target;
        this.flown = false;
        this.setNotice(notice);
        await this.show(stream);
    }

    /** The free camera goes on from where it is, or returns to the area when that is elsewhere. */
    async free(notice?: string): Promise<void> {
        const { replay } = this;
        if (!replay || !this.following) return;
        const here = this.cameraPose();
        this.following = undefined;
        this.flown = false;
        this.setNotice(notice);
        const from = replay.overview === undefined || this.inArea(here, AREA_MARGIN) ? here : this.areaCamera;
        if (!await this.show(replay.overview ?? this.watched)) return;
        if (from) this.setCameraPose(from);
        else this.arrive();
    }

    /** Away from who is followed; `center` returns to them. */
    fly(): void {
        if (!this.following || this.flown) return;
        this.flown = true;
        this.applyView();
        this.onChange();
    }

    center(): void {
        this.flown = false;
        this.applyView();
        this.onChange();
    }

    /** Where the label over a player's head goes, in pixels of the page. */
    labelPoint(serverId: number): { x: number; y: number } | undefined {
        const { playerEcs, sceneGeometry, camera, renderer } = this.client;
        const index = playerEcs.getIndexForServerId(serverId);
        if (index === undefined || !sceneGeometry) return undefined;
        const [x, y] = [playerEcs.getX(index) / 128, playerEcs.getY(index) / 128];
        const ground = sceneGeometry.tileHeight(x, y, playerEcs.getLevel(index));
        const point = ground === undefined ? undefined : sceneGeometry.worldToScreen(x, ground - LABEL_HEIGHT, y);
        if (!point) return undefined;
        const { canvas } = renderer;
        const box = canvas.getBoundingClientRect();
        return {
            x: box.left + (point[0] * box.width) / (camera.screenWidth || canvas.width),
            y: box.top + (point[1] * box.height) / (camera.screenHeight || canvas.height),
        };
    }

    setMuted(muted: boolean): void {
        this.muted = muted;
        this.applyClock();
        this.onChange();
    }

    setPlaying(playing: boolean): void {
        this.playing = playing;
        if (!playing) this.atLive = false;
        if (playing && this.replay && !this.replay.live && this.position >= this.replay.info.ticks) {
            void this.seek(0);
            return;
        }
        this.applyClock();
        this.onChange();
    }

    /** What happens now comes in at its own pace: live plays at 1x, any other speed only behind it. */
    setSpeed(speed: number): void {
        if (this.atLive && speed !== 1) return this.setNotice("Live plays at 1x: pause or go back first");
        this.speed = speed;
        this.applyClock();
        this.onChange();
    }

    /** Jumps to a tick; close to the end of a recording under way, to now. */
    async seek(tick: number): Promise<void> {
        const { replay } = this;
        if (!replay) return;
        if (replay.live && tick >= replay.info.ticks - LIVE_NEAR) return this.goLive();
        this.atLive = false;
        await this.moveTo(tick);
    }

    /** One tick back or on, and pauses there. A step that comes while one is under way is dropped, so that holding does not pile up. */
    async step(by: number): Promise<void> {
        if (!this.replay || this.seeking) return;
        this.setPlaying(false);
        await this.moveTo(this.position - 1 + by);
    }

    /** This moment, for a new event: with who is followed and where they are. */
    moment(): Omit<ReplayEvent, "id" | "text" | "by"> {
        const { following } = this;
        const at = Math.max(0, this.position - 1);
        const player = !following || "npcServerId" in following ? undefined : "place" in following ? this.replay?.info.players[following.place] : following.name;
        const tile = player === undefined ? undefined : this.positionOf(following!);
        return tile ? { at, player, x: Math.floor(tile.x), y: Math.floor(tile.z), level: this.levelOf(following!) } : { at, player };
    }

    setEvents(events: ReplayEvent[]): void {
        if (!this.replay) return;
        this.replay.info.events = events;
        this.applyHighlights();
        this.onChange();
    }

    /** Jumps to an event; `opened`, or when someone is followed, with the camera on the player it is about. */
    async showEvent(event: ReplayEvent, opened = false): Promise<void> {
        const { replay } = this;
        if (!replay) return;
        const showing = ++this.showRun;
        const name = event.player?.toLowerCase();
        const place = replay.info.players.findIndex((player) => player.toLowerCase() === name);
        this.atLive = false;
        // In someone's interface: only their own view shows it.
        const inside = event.highlights?.find(isInterface);
        const wanted = opened || this.following !== undefined || inside !== undefined;
        if (place >= 0 && (place !== this.watched || (inside && !this.showsInterface)) && wanted && await replay.present(place, event.at)) {
            const run = this.viewRun;
            await replay.stream(place);
            if (run !== this.viewRun || this.replay !== replay) return;
            // Their stream plays up to the event at once, instead of this one first.
            this.position = event.at + 1;
            await this.follow({ place });
        } else await this.moveTo(event.at);
        // Something else was asked for meanwhile.
        if (showing !== this.showRun || this.seeking || this.replay !== replay) return;
        this.pointOut(event.id);
        // The first of them that is in a tab decides which one is open.
        if (inside && this.interfaceOf(event.player)) for (const highlight of event.highlights!.filter(isInterface).reverse()) this.interface.reveal(highlight);
    }

    /** The event whose text and highlights are on the screen: from the jump to it until a little after the replay plays on. */
    get shownEvent(): ReplayEvent | undefined {
        return this.replay?.info.events?.find(({ id }) => id === this.shownEventId);
    }

    /** What is outlined in the interface that is on the screen: it belongs to one player. */
    get interfaceHighlights(): InterfaceHighlight[] {
        const { picks, shownEvent } = this;
        if (!this.interfaceOf(picks ? this.pickingFor : shownEvent?.player)) return [];
        return (picks ?? shownEvent?.highlights ?? []).filter(isInterface);
    }

    /** A click in the interface on the screen can highlight a part of it. */
    get picksInterface(): boolean {
        return this.picks !== undefined && this.interfaceOf(this.pickingFor);
    }

    private interfaceOf(name: string | undefined): boolean {
        return name !== undefined && this.showsInterface && this.replay?.info.players[this.watched]?.toLowerCase() === name.toLowerCase();
    }

    pointOut(id: number | undefined): void {
        this.shownEventId = id;
        this.applyHighlights();
        this.onChange();
    }

    /** From here on a click highlights what is there, or undoes it: in the world, or in the interface of `player`. */
    startPicking(player?: string): void {
        this.pickingFor = player;
        if (!this.picks) this.debugId = this.client.debugId;
        this.picks = [];
        this.pointed = undefined;
        // Scenery without a name is on the game's menu too then.
        this.client.debugId = true;
        this.pointOut(undefined);
    }

    stopPicking(): void {
        this.picks = this.pointed = undefined;
        this.client.debugId = this.debugId;
        this.applyHighlights();
        this.onChange();
    }

    pick(highlight: ReplayHighlight): void {
        if (!this.picks) return;
        const key = highlightKey(highlight);
        const others = this.picks.filter((other) => highlightKey(other) !== key);
        if (others.length === this.picks.length) {
            if (others.length >= MAX_HIGHLIGHTS) return this.setNotice(`An event highlights at most ${MAX_HIGHLIGHTS} things`);
            others.push(highlight);
        }
        this.picks = others;
        this.applyHighlights();
        this.onChange();
    }

    private applyHighlights(): void {
        const { shownEvent } = this;
        this.highlights.show(this.picks ?? shownEvent?.highlights ?? [], shownEvent);
    }

    /** The event before or after this moment. */
    async stepEvent(by: 1 | -1): Promise<void> {
        const events = this.replay?.info.events ?? [];
        const now = this.position - 1;
        const event = by > 0 ? events.find(({ at }) => at > now)
            : events.filter(({ at }) => at < now - (this.playing ? JUST_SEEN : 0)).pop();
        if (event) await this.showEvent(event);
    }

    async goLive(): Promise<void> {
        const { replay } = this;
        if (!replay?.live) return;
        this.atLive = this.playing = true;
        this.speed = 1;
        await this.moveTo(replay.info.ticks - 1);
    }

    /** More of a recording under way has come in, or it has ended. */
    private recorded(): void {
        const { replay } = this;
        if (!replay) return;
        if (!replay.live) {
            this.atLive = false;
            this.setNotice("The recording has ended");
        } else if (this.atLive && !this.seeking && this.client.gameState === GameState.LOGGED_IN && replay.info.ticks - this.position > LIVE_LAG) {
            void this.moveTo(replay.info.ticks - 1);
        }
        this.onChange();
    }

    /**
     * Jumps so that `tick` is the last tick played. Back, or to another player, means playing their stream again from its start,
     * unseen. Someone who came later is shown from when they came.
     */
    private async moveTo(tick: number): Promise<void> {
        const { client, replay, ticks } = this;
        if (!replay) return;
        const target = Math.max(ticks[0].at, Math.min(replay.info.ticks - 1, Math.trunc(tick)));
        const run = ++this.seekRun;
        let end = ticks.findIndex((entry) => entry.at > target);
        if (end < 0) end = ticks.length;
        let start = end - 1;
        while (!ticks[start].start) start--;
        if (!this.socket || this.next > end || this.next < start) this.next = start;
        if (this.shownEvent?.at !== target) this.shownEventId = undefined;
        this.seeking = true;
        this.applyClock();
        const settleFrom = Math.max(this.next, end - SETTLE_TICKS);
        // Going on from here: what the last tick set in motion plays out first.
        if (this.next !== start && this.next < end) client.runClientTicks(this.cyclesPerTick() - this.cycles);
        client.setPassingOver(this.next < settleFrom);
        client.renderer.frozen = true;
        // Everything heard on the way would play at once.
        const { soundListeners, playJingleListeners } = state;
        while (this.next < end && !this.error) {
            state.soundListeners = new Set();
            state.playJingleListeners = new Set();
            try {
                const sliceEnd = performance.now() + SEEK_SLICE_MS;
                while (this.next < end && performance.now() < sliceEnd && !this.error) {
                    if (this.next === settleFrom) {
                        this.dropFlyingGraphics();
                        client.setPassingOver(false);
                    }
                    const settling = this.next >= settleFrom;
                    this.deliver();
                    if (settling && this.next < end) client.runClientTicks(this.cyclesPerTick());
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
        this.endSeek();
        this.applyHighlights();
        this.applyClock();
        this.onChange();
        void this.leaveEnded();
    }

    /** Paused, the game stands still: a tab opened then is filled by this, or it shows what was on it when it was last open. */
    refreshInterface(): void {
        if (this.replay && !this.playing && !this.seeking) this.client.flushWidgetEvents();
    }

    private endSeek(): void {
        this.seeking = false;
        this.client.setPassingOver(false);
        this.client.renderer.frozen = false;
    }

    /** Stops where it is: the list is open again. */
    unload(): void {
        this.seekRun++;
        this.viewRun++;
        this.setNotice(undefined);
        this.endSeek();
        this.replay = undefined;
        this.client.playerEcs.keepAppearances = false;
        this.client.playerEcs.cleanupAppearanceCache();
        this.pointOut(undefined);
        this.playing = this.atLive = false;
        this.applyClock();
        this.onChange();
    }

    /**
     * The played stream has nothing at this moment (its player had left the game): their last tick is not left standing. The
     * area is shown, or without one another player who is still there.
     */
    private async leaveEnded(): Promise<void> {
        const { replay, viewRun: run } = this;
        const last = this.ticks[this.next - 1];
        if (!replay || !this.following || this.seeking || run !== this.shownRun || last === undefined || last.at >= this.position - 1) return;
        const { players } = replay.info;
        const ended = `The recording of ${players[this.watched]} ends here`;
        if (replay.overview === undefined) {
            for (let place = 0; place < players.length; place++) {
                if (place === this.watched) continue;
                const there = await replay.present(place, this.position - 1);
                if (run !== this.viewRun) return;
                if (there) return this.follow({ place }, ended);
            }
        }
        return this.free(ended);
    }

    /** To above the middle of the area, where its observer stands; the camera is free from there. */
    private arrive(): void {
        const run = this.viewRun;
        this.arriving = true;
        this.applyView();
        const check = () => {
            if (!this.arriving || run !== this.viewRun) return;
            if (this.client.gameState !== GameState.LOGGED_IN || !this.inArea(this.cameraPose(), AREA_MARGIN)) {
                setTimeout(check, 50);
                return;
            }
            this.arriving = false;
            const { camera } = this.client;
            camera.snapToPosition(undefined, Math.min(camera.getPosY(), AREA_CAMERA_Y), undefined);
            this.applyView();
        };
        check();
    }

    setNotice(notice: string | undefined): void {
        clearTimeout(this.noticeTimer);
        this.notice = notice;
        if (notice) this.noticeTimer = setTimeout(() => { this.notice = undefined; this.onChange(); }, NOTICE_MS);
        this.onChange();
    }

    /** Plays another stream, at the same moment; false when something else was asked for meanwhile. */
    private async show(index: number): Promise<boolean> {
        const run = ++this.viewRun;
        this.applyView();
        this.onChange();
        if (index === this.watched) {
            this.shownRun = run;
            return true;
        }
        this.watched = index;
        const ticks = await this.replay!.stream(index);
        if (run !== this.viewRun) return false;
        this.shownRun = run;
        this.ticks = ticks;
        this.socket = undefined;
        await this.moveTo(this.position - 1);
        return run === this.viewRun;
    }

    private cameraPose(): CameraPose {
        const { camera } = this.client;
        return { x: camera.getPosX(), y: camera.getPosY(), z: camera.getPosZ(), pitch: camera.pitch, yaw: camera.yaw, fov: camera.getViewportFovScale() };
    }

    private setCameraPose({ x, y, z, pitch, yaw, fov }: CameraPose): void {
        const { camera } = this.client;
        camera.snapToPosition(x, y, z);
        camera.updatePitch(camera.pitch, pitch - camera.pitch);
        camera.setYaw(yaw);
        camera.setViewportFovScale(fov.low, fov.high);
    }

    /** In tiles, `z` being the map's y; undefined when they are not in the scene. */
    private positionOf(target: ReplayTarget): { x: number; z: number } | undefined {
        const { playerEcs, npcEcs } = this.client;
        if ("npcServerId" in target) {
            const id = npcEcs.getEcsIdForServer(target.npcServerId);
            if (id === undefined || id < 0) return undefined;
            return npcPosition(this.client, id);
        }
        const index = this.playerIndex(target);
        return index === undefined ? undefined : { x: playerEcs.getX(index) / 128, z: playerEcs.getY(index) / 128 };
    }

    /** A recorded player is the client's own one, in their own stream. */
    private playerIndex(target: ReplayTarget): number | undefined {
        const id = "playerServerId" in target ? target.playerServerId : "place" in target ? this.client.controlledPlayerServerId : undefined;
        return id === undefined ? undefined : this.client.playerEcs.getIndexForServerId(id);
    }

    private levelOf(target: ReplayTarget): number | undefined {
        const index = this.playerIndex(target);
        return index === undefined ? undefined : this.client.playerEcs.getLevel(index);
    }

    private inArea(at: { x: number; z: number } | undefined, margin = 0): boolean {
        const { area } = this.replay!.info;
        return area !== undefined && at !== undefined && this.replay!.overview !== undefined
            && at.x >= area.fromX - margin && at.x < area.toX + 1 + margin && at.z >= area.fromY - margin && at.z < area.toY + 1 + margin;
    }

    private cyclesPerTick(): number {
        return Math.max(1, Math.round((this.replay?.info.tickMs ?? 600) / CLIENT_CYCLE_MS));
    }

    private cycle(): void {
        // The scene of the first tick is still loading: the next ticks wait for it.
        if (!this.playing || this.seeking || !this.replay || this.client.gameState !== GameState.LOGGED_IN) return;
        const behind = this.atLive && this.replay.info.ticks - this.position > LIVE_BUFFER;
        if (++this.cycles < this.cyclesPerTick() * (behind ? CATCH_UP : 1)) return;
        if (this.position >= this.replay.info.ticks) {
            // Now, of a recording under way: the next tick has yet to come. Otherwise it ended here meanwhile.
            if (!this.replay.live) this.setPlaying(false);
            else if (!this.atLive) {
                this.atLive = true;
                this.setSpeed(1);
            }
            return;
        }
        this.cycles = 0;
        // Nothing for a while the player was away.
        if (this.ticks[this.next]?.at === this.position) this.deliver();
        this.position++;
        const { shownEvent } = this;
        if (shownEvent && this.position - 1 - shownEvent.at > SHOWN_TICKS * Math.max(1, this.speed)) this.pointOut(undefined);
        if (this.position >= this.replay.info.ticks && !this.replay.live) {
            this.playing = false;
            this.applyClock();
        }
        this.onChange();
        void this.leaveEnded();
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
        // The animations and the scenery sound too, without the recording saying so.
        setAudioSuspended(this.seeking || !this.playing || this.muted || this.replay?.info.sound === false);
        if (loading && this.replay && !this.seeking) setTimeout(() => this.applyClock(), 100);
    }

    private highlightOptions(entries: SimpleMenuEntry[]): SimpleMenuEntry[] {
        const things = this.highlights.pointed(entries);
        const own = this.overOwnPlayer() ? this.highlights.player(this.client.controlledPlayerServerId) : undefined;
        if (own) things.unshift(own);
        this.pointed = things[0];
        const picked = new Set(this.picks!.map(highlightKey));
        return [...things.map((highlight): SimpleMenuEntry => {
            const colour = highlight.kind === "npc" ? "ffff00" : highlight.kind === "player" ? "ffffff" : "00ffff";
            return {
                option: picked.has(highlightKey(highlight)) ? "Undo highlight" : "Highlight",
                target: `<col=${colour}>${highlight.kind === "tile" ? "Tile " : ""}${highlightName(highlight)}</col>`,
                forceLeftClick: true, onClick: () => this.pick(highlight),
            };
        }), ...entries.filter(({ option }) => option === "Cancel")];
    }

    /** Whether the mouse is over the player whose stream plays. */
    private overOwnPlayer(): boolean {
        const { inputManager: { mouseX, mouseY }, playerEcs, sceneGeometry, controlledPlayerServerId } = this.client;
        const index = playerEcs.getIndexForServerId(controlledPlayerServerId);
        if (this.inOverview || index === undefined || !sceneGeometry) return false;
        const [x, y] = [playerEcs.getX(index) / 128, playerEcs.getY(index) / 128];
        const ground = sceneGeometry.tileHeight(x, y, playerEcs.getLevel(index));
        const feet = ground === undefined ? undefined : sceneGeometry.worldToScreen(x, ground, y);
        const head = ground === undefined ? undefined : sceneGeometry.worldToScreen(x, ground - (playerEcs.getDefaultHeightTiles(index) ?? LABEL_HEIGHT), y);
        return feet !== undefined && head !== undefined && mouseY >= head[1] && mouseY <= feet[1]
            && Math.abs(mouseX - (feet[0] + head[0]) / 2) <= (feet[1] - head[1]) * OWN_WIDTH;
    }

    private followOptions(entries: SimpleMenuEntry[]): SimpleMenuEntry[] {
        const names = this.replay?.info.players;
        if (!names) return entries;
        const { playerEcs } = this.client;
        const options = new Map<number, SimpleMenuEntry>();
        this.pointedAt = undefined;
        for (const entry of entries) {
            const id = entry.targetType === MenuTargetType.PLAYER ? entry.playerServerId : undefined;
            const index = id === undefined || options.has(id) ? undefined : playerEcs.getIndexForServerId(id);
            const place = index === undefined ? -1 : names.indexOf(playerEcs.getName(index) ?? "");
            if (place < 0) continue;
            this.pointedAt ??= { place, serverId: id! };
            options.set(id!, {
                option: "Follow", target: `<col=ffffff>${names[place]}</col>`, targetType: MenuTargetType.PLAYER, targetId: id, playerServerId: id,
                forceLeftClick: true, onClick: () => void this.follow({ place }),
            });
        }
        if (options.size === 0) return entries;
        return [...options.values(), ...entries.filter(({ targetType, playerServerId }) =>
            targetType !== MenuTargetType.PLAYER || !options.has(playerServerId!))];
    }

    /** After every tick too: the recording can move the camera itself (a cutscene), and who is followed can come and go. */
    private applyView(): void {
        const { client, following } = this;
        const loose = !following || this.flown;
        if (this.arriving || (!loose && "place" in following)) {
            if (this.moved) {
                client.cameraTarget = undefined;
                client.followPlayerCamera = true;
            }
            this.moved = false;
            return;
        }
        this.moved = true;
        client.camera.clearScriptedCamera();
        // Gone for now (a boss between two lives): the camera waits where it is.
        const actor = loose || "place" in following || !this.positionOf(following) ? undefined : following;
        client.followPlayerCamera = actor !== undefined;
        client.cameraTarget = actor ?? this.freeCameraTile;
    }

}
