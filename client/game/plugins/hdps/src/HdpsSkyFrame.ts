import type { WebGLOsrsRenderer } from "../../../../render/WebGLOsrsRenderer";
import type { WebGPURenderer } from "../../../../render/webgpu/WebGPURenderer";
import type { VisualEnvironment } from "../../../../common/cache/VisualEnvironment";
import type { LoadedCache } from "../../../Caches";
import { pluginCacheFileReader } from "../../../../rs/cache/PluginCacheMount";
import { hdpsEnvironmentAt, hdpsEnvironmentRegion } from "./HdpsEnvironment";
import { HdpsSkyResources, type HdpsSkyOptions } from "./HdpsSkyResources";
import { createHdpsServerSky } from "./HdpsSkyServer";
import { isPendingCacheGroup } from "./HdpsCacheErrors";

export interface HdpsSkyRenderFrame {
    resources?: HdpsSkyResources;
    environment: VisualEnvironment;
    options: HdpsSkyOptions;
    handled: boolean;
}

/** FTh uses an explicit region descriptor, otherwise the server sky before the optional override. */
export class HdpsSkyFrameState {
    private serverId = -1;
    private serverCache?: LoadedCache;
    private serverResources?: HdpsSkyResources;
    private failed = false;

    get(renderer: WebGLOsrsRenderer | WebGPURenderer, resources: HdpsSkyResources | undefined,
        options: HdpsSkyOptions): HdpsSkyRenderFrame {
        const cache = renderer.osrsClient.loadedCache;
        const [x, z] = renderer.playerPosUni;
        const environment = hdpsEnvironmentAt(cache, hdpsEnvironmentRegion(renderer, x, z));
        const frame: HdpsSkyRenderFrame = { resources, environment, options, handled: false };
        if (options.enabled === false) return frame;
        if (environment.skybox?.id === -1) return { ...frame, handled: true };
        if (environment.skybox) return { ...frame, handled: !!resources };
        const id = renderer.skyboxModel;
        if (id < 0) {
            this.reset();
            return { ...frame, handled: !!resources?.select(environment, options) };
        }
        if (this.serverId !== id || this.serverCache !== cache) {
            this.serverId = id; this.serverCache = cache; this.serverResources = undefined; this.failed = false;
        }
        if (!this.serverResources && !this.failed) {
            try {
                const { modelLoader, textureLoader } = renderer.osrsClient;
                const model = modelLoader?.getModel(id);
                if (model && textureLoader) {
                    this.serverResources = createHdpsServerSky(id, model, textureLoader, cache?.visualAssets?.textures,
                        pluginCacheFileReader(cache?.pluginCaches));
                }
            } catch (error) {
                if (!isPendingCacheGroup(error)) {
                    this.failed = true;
                    console.warn("HDPS: server sky model could not be prepared", error);
                }
            }
        }
        return { ...frame, resources: this.serverResources,
            options: { enabled: true, override: true, overrideId: 0, forceInDark: true }, handled: !!this.serverResources };
    }

    reset(): void { this.serverId = -1; this.serverCache = undefined; this.serverResources = undefined; this.failed = false; }
}
