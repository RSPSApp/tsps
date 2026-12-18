import type { OsrsClient } from "../../../OsrsClient";
import type { VisualFileReader } from "../../../../common/cache/VisualFile";
import { VISUAL_MODEL_NAMESPACE } from "../../../../common/cache/VisualObject";
import type { LoginFormPresentation, LoginLoadingPresentation, LoginScreenPresentation } from "../../../login/LoginScreenPresentation";
import type { LoginState } from "../../../login/LoginState";
import { LoginIndex } from "../../../login/GameState";
import type { LoginRendererHost, RenderContext } from "../../../login/renderer/host";
import type { CosmeticNpc } from "../../ScenePresentation";
import { OsrsRouteFinder32 } from "../../../movement/OsrsRouteFinder32";
import { HdpsLoginCamera, loadHdpsLoginTracks, playableHdpsLoginTracks, type HdpsLoginNpc, type HdpsLoginTrack } from "./HdpsLoginCamera";
import { drawHdpsLoginLogo, drawHdpsLoginScroll, hasHdpsLoginInputSprites, loadHdpsLoginSprites, type HdpsLoginSprite } from "./HdpsLoginAssets";
import { parseHdpsLoginNpcSpawns, type HdpsLoginNpcSpawns } from "./HdpsLoginNpcSpawns";
import { HdpsLoginNpcMotion, hdpsTitleNpcPose } from "./HdpsLoginNpcMotion";
import type { HdpsLoginNpcPoses } from "./HdpsLoginNpcPoses";
import { loadHdpsLoginForm } from "./HdpsLoginForm";
import { hdpsWelcomeMenu } from "./HdpsLoginWelcome";
import { isPendingCacheGroup } from "./HdpsCacheErrors";

// Native F33.L maps the direction enum to 2,048-unit actor rotations.
const NPC_ROTATIONS = [768, 1024, 1280, 512, 1536, 256, 0, 1792];
// The v761 title projection has the same vertical scale at 765x503 and 1038x641.
const NATIVE_TITLE_FOV_Y = 2 * Math.atan(1 / 2.45512);

/** Owns login decoration separately from the UI sprite-override stack and login input. */
export class HdpsLoginScreen implements LoginScreenPresentation {
    readonly hideFlames = true;
    readonly hideLogo = true;
    readonly hideTitleControls = true;
    readonly welcome: NonNullable<LoginScreenPresentation["welcome"]>;
    readonly rememberedWelcome: NonNullable<LoginScreenPresentation["rememberedWelcome"]>;
    liveScene = false;
    private sprites = new Map<number, HdpsLoginSprite>();
    loginForm?: LoginFormPresentation;
    private read?: VisualFileReader;
    private readNpcSpawns?: () => Int8Array | undefined;
    private signal?: AbortSignal;
    private identity?: string;
    private desktopTracks?: readonly HdpsLoginTrack[];
    private desktopCameraPending = false;
    private enabled = false;
    private loading?: Promise<void>;
    private revision = 0;
    private previous?: LoginScreenPresentation;
    private readonly loadingPresentation: LoginLoadingPresentation = { hideTitleArt: true };
    private previousLoadingPresentation?: LoginLoadingPresentation;
    private camera?: HdpsLoginCamera;
    private renderedTrack?: HdpsLoginTrack;
    private npcTrack?: HdpsLoginTrack;
    private npcScope?: string;
    private npcSpawns?: HdpsLoginNpcSpawns;
    private npcPoses?: HdpsLoginNpcPoses;
    private readonly npcMotions = new Map<string, HdpsLoginNpcMotion>();
    private readonly npcRoutes = new OsrsRouteFinder32();
    private npcTime = 0;
    private readonly npcCollision = (plane: number, x: number, z: number) =>
        this.client.renderer?.getCollisionFlagAt?.(plane, x, z) ?? -1;
    private npcs: CosmeticNpc[] = [];
    private savedCamera?: { position: number[]; target: number[]; pitch: number; yaw: number; targetPitch: number; targetYaw: number;
        viewPitch?: number; viewFov?: number; viewZoom: number; projection: OsrsClient["camera"]["projectionType"]; follow: boolean };


    constructor(private readonly client: OsrsClient, openGraphics?: () => void) {
        const getSprites = () => this.sprites;
        this.welcome = hdpsWelcomeMenu(false, getSprites, openGraphics);
        this.rememberedWelcome = hdpsWelcomeMenu(true, getSprites, openGraphics);
    }

    get titleSceneTrack(): HdpsLoginTrack | undefined { return this.renderedTrack; }

    hash(): string { return `hdps-login-${this.revision}-${this.liveScene}-${Math.round((this.camera?.coverOpacity ?? 0) * 255)}`; }
    drawPanel(host: LoginRendererHost, ctx: RenderContext, state: LoginState): boolean {
        const welcome = state.loginIndex === LoginIndex.WELCOME || state.loginIndex === LoginIndex.WELCOME_DISPLAY_NAME;
        const credentials = state.loginIndex === LoginIndex.LOGIN_FORM && !!this.loginForm;
        return drawHdpsLoginScroll(host, ctx, this.sprites, (welcome || credentials) && !state.extension);
    }

    drawSceneOverlay(host: LoginRendererHost, ctx: RenderContext): void {
        if (this.camera && this.camera.coverOpacity !== 0) {
            ctx.save(); ctx.globalAlpha = this.camera.coverOpacity;
            ctx.fillStyle = `#${this.camera.fadeColor.toString(16).padStart(6, "0")}`;
            ctx.fillRect(host.containerX, 0, host.containerWidth, host.containerHeight); ctx.restore();
        }
        if (!this.client.loginState.serverListOpen) drawHdpsLoginLogo(host, ctx, this.sprites);
    }

    setSource(read: VisualFileReader | undefined, signal: AbortSignal, identity: string, desktopTracks?: readonly HdpsLoginTrack[],
        readNpcSpawns?: () => Int8Array | undefined, npcPoses?: HdpsLoginNpcPoses): void {
        if (identity !== this.identity) {
            this.revision++; this.loading = undefined; this.detach(); this.restoreCamera();
            this.camera = undefined; this.liveScene = false; this.desktopCameraPending = false;
            this.npcSpawns = undefined;
            for (const image of this.sprites.values()) image.close?.();
            this.sprites.clear(); this.loginForm = undefined; this.identity = identity;
        } else if (signal !== this.signal && this.loading) {
            this.revision++;
            this.loading = undefined;
        }
        if (this.npcPoses !== npcPoses) {
            this.npcPoses = npcPoses;
            this.npcScope = undefined;
            this.npcMotions.clear();
        }
        this.read = read; this.readNpcSpawns = readNpcSpawns; this.signal = signal; this.desktopTracks = desktopTracks;
        void this.update(this.enabled);
    }

    update(enabled: boolean): Promise<void> | undefined {
        this.enabled = enabled;
        const state = this.client.loginState;
        if (!enabled) {
            this.detach();
            if (state.loadingPresentation === this.loadingPresentation) state.loadingPresentation = this.previousLoadingPresentation;
            this.previousLoadingPresentation = undefined;
            return;
        }
        if (state.loadingPresentation !== this.loadingPresentation) {
            this.previousLoadingPresentation = state.loadingPresentation;
            state.loadingPresentation = this.loadingPresentation;
        }
        if (this.sprites.size) { this.attach(); return; }
        if (!this.read || this.signal?.aborted || this.loading) return this.loading;
        const revision = ++this.revision, read = this.read, signal = this.signal;
        this.loading = loadHdpsLoginSprites(read, signal).then(sprites => {
            if (signal?.aborted || revision !== this.revision) {
                for (const image of sprites.values()) image.close?.();
                return;
            }
            try {
                this.desktopCameraPending = !!this.desktopTracks?.length;
                this.selectDesktopCamera();
                this.camera ??= new HdpsLoginCamera(loadHdpsLoginTracks(read));
            }
            catch (error) { for (const sprite of sprites.values()) sprite.close?.(); throw error; }
            try {
                const spawns = this.readNpcSpawns?.();
                if (spawns) this.npcSpawns = parseHdpsLoginNpcSpawns(spawns);
            } catch (error) {
                console.warn("HDPS: native title NPC catalogue could not be loaded", error);
            }
            if (hasHdpsLoginInputSprites(sprites)) {
                try { this.loginForm = loadHdpsLoginForm(read, sprites); }
                catch (error) { console.warn("HDPS: native login fonts could not be loaded", error); }
            }
            this.sprites = sprites; this.liveScene = true;
            if (this.enabled) this.attach();
        }).catch(error => {
            if (revision === this.revision && !signal?.aborted) console.error("HDPS: native login resources could not be loaded", error);
        })
            .finally(() => { if (revision === this.revision) this.loading = undefined; });
        return this.loading;
    }

    private attach(): void {
        if (this.client.loginState.presentation === this) return;
        this.previous = this.client.loginState.presentation;
        this.client.loginState.presentation = this;
    }

    updateScene(_timeMs: number, deltaMs: number): void {
        this.selectDesktopCamera();
        if (!this.camera) return;
        const camera = this.client.camera;
        this.savedCamera ??= { position: Array.from(camera.pos), target: Array.from(camera.getTargetPos()), pitch: camera.pitch, yaw: camera.yaw,
            targetPitch: camera.getTargetPitch(), targetYaw: camera.getTargetYaw(), viewPitch: camera.getViewPitchOverride(),
            viewFov: camera.getViewFovYOverride(), viewZoom: camera.getViewZoomScale(),
            projection: camera.projectionType, follow: this.client.followPlayerCamera };
        this.client.followPlayerCamera = false;
        camera.setProjectionType(0);
        camera.setViewFovYOverride(NATIVE_TITLE_FOV_Y);
        this.renderedTrack = this.camera.currentTrack;
        this.camera.update(camera, deltaMs);
        this.npcTime += Math.min(200, Math.max(0, deltaMs)) / 20;
    }

    private selectDesktopCamera(): void {
        if (!this.desktopCameraPending || !this.client.mapFileIndex || !this.desktopTracks) return;
        this.desktopCameraPending = false;
        const tracks = playableHdpsLoginTracks(this.desktopTracks, this.client.mapFileIndex);
        if (tracks.length) this.camera = new HdpsLoginCamera(tracks, undefined, "desktop");
    }

    cosmeticNpcs(): readonly CosmeticNpc[] {
        const track = this.camera?.currentTrack;
        if (!track || (!track.npcs?.length && !this.npcSpawns?.size) ||
            !this.savedCamera || this.client.scenePreviewEnabled || this.client.isLoggedIn() ||
            this.client.loginState.presentation !== this || !this.client.npcTypeLoader) return [];

        // Native nS.h requests map squares within six 8-tile zones of the title camera.
        const camera = this.client.camera, maps = this.client.renderer?.mapManager;
        const zoneX = Math.floor(camera.getPosX() / 8), zoneZ = Math.floor(camera.getPosZ() / 8);
        const minX = Math.max(0, (zoneX - 6) * 8), minZ = Math.max(0, (zoneZ - 6) * 8);
        const maxX = Math.min(16384, (zoneX + 7) * 8), maxZ = Math.min(16384, (zoneZ + 7) * 8);
        const regions: number[] = [];
        for (let x = minX >>> 6; x <= ((maxX - 1) >> 6); x++) {
            for (let z = minZ >>> 6; z <= ((maxZ - 1) >> 6); z++) {
                const id = (x << 8) | z;
                if (this.npcSpawns?.has(id) && maps?.getMap(x, z)) regions.push(id);
            }
        }
        const scope = `${zoneX},${zoneZ}:${regions.join(",")}`;
        if (this.npcTrack !== track || this.npcScope !== scope) {
            if (this.npcTrack !== track) this.npcMotions.clear();
            try {
                const actors: CosmeticNpc[] = [];
                let pending = false;
                const add = (npc: HdpsLoginNpc, key: string) => {
                    try { this.addNpc(actors, npc, key); }
                    catch (error) {
                        if (!isPendingCacheGroup(error)) throw error;
                        pending = true;
                    }
                };
                track.npcs?.forEach((npc, index) => add(npc, `hdps-login-${track.id}-${index}`));
                for (const region of regions) {
                    this.npcSpawns?.get(region)?.forEach((npc, index) => {
                        const [, x, z, plane] = npc;
                        if (plane !== track.center[0] || x < minX || x >= maxX || z < minZ || z >= maxZ) return;
                        add(npc, `hdps-login-region-${region}-${index}`);
                    });
                }
                this.npcs = actors;
                const active = new Set(actors.map(actor => actor.key));
                for (const key of this.npcMotions.keys()) if (!active.has(key)) this.npcMotions.delete(key);
                this.npcTrack = track;
                // Retry pending definitions without resetting actors already playing their animations.
                this.npcScope = pending ? undefined : scope;
            } catch {
                // Sparse cache loaders request missing definitions and retry on the next frame.
                return [];
            }
        }
        for (const npc of this.npcs) this.npcMotions.get(npc.key)?.advance(this.npcTime, this.npcRoutes, this.npcCollision);
        return this.npcs;
    }

    private addNpc(actors: CosmeticNpc[], [typeId, x, z, plane, direction, radius = 0]: HdpsLoginNpc, key: string): void {
        const existing = this.npcMotions.get(key);
        if (existing) { actors.push(existing.actor); return; }
        const loader = this.client.npcTypeLoader;
        let type = loader.load(typeId);
        for (let remaining = 32; type.transforms && remaining > 0; remaining--) {
            const next = type.transform(this.client.varManager, loader);
            if (!next) return;
            type = next;
        }
        if (type.transforms || !type.modelIds?.length) return;
        const size = Math.max(1, type.size), rotationSpeed = type.rotationSpeed ?? 32;
        const rotation = rotationSpeed === 0 ? 0 :
            NPC_ROTATIONS[direction < 0 ? Math.floor(Math.random() * NPC_ROTATIONS.length) : direction];
        const actor = { key, typeId: type.id, x: x + size / 2, y: z + size / 2, plane, rotation, seqId: -1, frameId: 0 };
        const titlePose = this.npcPoses?.get(type.id);
        const nativeBody = type.modelIds.every(id => id >= VISUAL_MODEL_NAMESPACE && id < 2 * VISUAL_MODEL_NAMESPACE);
        const nativeIdle = nativeBody ? this.npcPose(type.visualIdleSequenceId ?? titlePose?.[0] ?? -1) : undefined;
        const nativeWalk = nativeBody ? this.npcPose(type.visualWalkSequenceId ?? titlePose?.[1] ?? -1) : undefined;
        const fallbackIdle = nativeIdle ?? (nativeWalk && { ...nativeWalk, frames: 1 }) ??
            this.npcPose(type.getIdleSeqId?.(this.client.basTypeLoader) ?? -1);
        const walk = nativeWalk ?? (radius > 0 || !fallbackIdle
            ? this.npcPose(type.getWalkSeqId?.(this.client.basTypeLoader) ?? -1) : undefined);
        const idle = fallbackIdle ?? (walk && { ...walk, frames: 1 });
        this.npcMotions.set(key, new HdpsLoginNpcMotion(actor, { origin: [x, z], size, radius, rotationSpeed, idle, walk },
            Math.floor(this.npcTime)));
        actors.push(actor);
    }

    private npcPose(id: number) {
        try { return id < 0 ? undefined : hdpsTitleNpcPose(this.client.seqTypeLoader?.load(id)); }
        catch (error) {
            if (isPendingCacheGroup(error)) throw error;
            return undefined;
        }
    }

    restoreCamera(): void {
        this.renderedTrack = undefined;
        this.npcTrack = undefined;
        this.npcScope = undefined;
        this.npcMotions.clear();
        this.npcTime = 0;
        this.npcs = [];
        const saved = this.savedCamera;
        if (!saved) return;
        this.savedCamera = undefined;
        const camera = this.client.camera;
        camera.snapToPosition(saved.position[0], saved.position[1], saved.position[2]);
        const target = camera.getTargetPos();
        for (let axis = 0; axis < 3; axis++) target[axis] = saved.target[axis];
        camera.snapToPitch(saved.pitch); camera.snapToYaw(saved.yaw);
        camera.setTargetPitch(saved.targetPitch); camera.setTargetYaw(saved.targetYaw);
        camera.setViewPitchOverride(saved.viewPitch); camera.setViewZoomScale(saved.viewZoom);
        camera.setViewFovYOverride(saved.viewFov); camera.setProjectionType(saved.projection);
        this.client.followPlayerCamera = saved.follow;
    }

    private detach(): void {
        this.restoreCamera();
        if (this.client.loginState.presentation === this) this.client.loginState.presentation = this.previous;
        this.previous = undefined;
    }

    dispose(): void {
        this.update(false);
        this.revision++; this.loading = undefined; this.camera = undefined; this.liveScene = false;
        this.desktopCameraPending = false; this.npcSpawns = undefined;
        this.read = this.readNpcSpawns = this.signal = this.identity = this.desktopTracks = this.npcPoses = undefined;
        for (const image of this.sprites.values()) image.close?.();
        this.sprites.clear();
        this.loginForm = undefined;
    }
}
