import type { OsrsClient } from "../../game/OsrsClient";
import { ItemIconRenderer, type ItemIconRenderOptions } from "./ItemIconRenderer";

type IconHost = { itemIconRenderer?: ItemIconRenderer; osrsClient: OsrsClient };

/** The one item icon renderer of a scene renderer, made once the loaders it needs are there. */
export function itemIconSource(host: IconHost | undefined): ItemIconRenderer | undefined {
    if (!host) return undefined;
    const { objTypeLoader, modelLoader, textureLoader, cacheSystem } = host.osrsClient;
    if (!host.itemIconRenderer && objTypeLoader && modelLoader && textureLoader) {
        host.itemIconRenderer = new ItemIconRenderer(objTypeLoader, modelLoader, textureLoader, cacheSystem);
    }
    return host.itemIconRenderer;
}

/** An item's icon: undefined while the client can't draw it yet, null when the item has no model at all. */
export function drawItem(host: IconHost | undefined, itemId: number, quantity: number, options: ItemIconRenderOptions): HTMLCanvasElement | null | undefined {
    const icons = itemIconSource(host);
    const drawn = icons?.renderToCanvas(itemId, quantity, options);
    if (!icons || drawn) return drawn;
    try {
        return (host!.osrsClient.objTypeLoader.load(itemId).model ?? 0) > 0 ? undefined : null;
    } catch {
        // Its definition is still streaming in.
        return undefined;
    }
}
