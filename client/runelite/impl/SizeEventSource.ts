import { CanvasSizeChanged, ResizeableChanged } from "@runelite/api/events";
import type { EventBus } from "@runelite/client/eventbus/EventBus";
import type { ClientImpl } from "./ClientImpl";

/** Posts ResizeableChanged and CanvasSizeChanged, from a look at the sizes each client tick. */
export class SizeEventSource {
    private resized = false;
    private width = 0;
    private height = 0;

    constructor(
        private readonly client: Pick<ClientImpl, "isResized" | "getTopLevelInterfaceId" | "getCanvasWidth" | "getCanvasHeight">,
        private readonly bus: Pick<EventBus, "post">,
    ) {}

    tick(): void {
        const width = this.client.getCanvasWidth(), height = this.client.getCanvasHeight();
        if (width !== this.width || height !== this.height) {
            this.width = width;
            this.height = height;
            this.bus.post(new CanvasSizeChanged());
        }
        // No layout on the login screen: the last one stands.
        if (this.client.getTopLevelInterfaceId() === -1) return;
        const resized = this.client.isResized();
        if (resized === this.resized) return;
        this.resized = resized;
        this.bus.post(new ResizeableChanged(resized));
    }
}
