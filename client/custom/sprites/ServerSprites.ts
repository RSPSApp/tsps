import { fetchContent } from "../../network/serverConnection/contentApi";
import { state } from "../../network/serverConnection/state";
import { addSpriteOverride, removeSpriteOverride } from "../../widgets/gl/spriteOverrides";

/**
 * The world's own sprites: built-in `data/sprites` images from id 30000 and cache-editor uploads
 * from id 2000000. The first time a component shows one, the client fetches `/api/sprites/<id>`
 * and draws it as a sprite override.
 */
export const SERVER_SPRITE_START = 30000;
const RETRY_MS = 10_000;

export type ServerSpriteDeps = {
    fetch: (path: string) => Promise<any>;
    add: (id: number, url: string) => void;
    remove: (id: number) => void;
};

const DEFAULT_DEPS: ServerSpriteDeps = { fetch: fetchContent, add: addSpriteOverride, remove: removeSpriteOverride };
const requested = new Set<number>();
const loaded = new Set<number>();
let connection: unknown;
let generation = 0;

/** Remove the previous world's images before any widget can reuse its sprite overrides. */
export function resetServerSprites(deps: ServerSpriteDeps = DEFAULT_DEPS): void {
    generation++;
    connection = undefined;
    requested.clear();
    for (const id of loaded) deps.remove(id);
    loaded.clear();
}

export function installPluginSprite(id: number, png: string): void {
    if (state.socket !== connection) {
        resetServerSprites();
        connection = state.socket;
    }
    requested.add(id);
    loaded.add(id);
    addSpriteOverride(id, "data:image/png;base64," + png);
}

/** Fetches sprite [id] from the connected world once, if it is in the world's range. */
export function requestServerSprite(id: number, deps: ServerSpriteDeps = DEFAULT_DEPS): void {
    if (!(id >= SERVER_SPRITE_START)) return;
    if (state.socket !== connection) {
        // Another world may have other sprites under the same ids.
        resetServerSprites(deps);
        connection = state.socket;
    }
    if (requested.has(id) || (id >= 2500000 && id <= 2599999)) return;
    requested.add(id);
    const from = generation;
    deps.fetch(`/api/sprites/${id}`).then(
        (sprite) => {
            if (from !== generation || typeof sprite?.png !== "string") return;
            loaded.add(id);
            deps.add(id, `data:image/png;base64,${sprite.png}`);
        },
        (error) => {
            console.warn(`[sprites] couldn't load sprite ${id} from the world`, error);
            setTimeout(() => { if (from === generation) requested.delete(id); }, RETRY_MS);
        },
    );
}
