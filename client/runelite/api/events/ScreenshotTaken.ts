import type { BufferedImage } from "@runelite/client/util/AsyncBufferedImage";

/** A plugin saved a screenshot with ImageCapture. */
export class ScreenshotTaken {
    constructor(private readonly path: string, private readonly screenshot: BufferedImage) {}

    /** The name of the downloaded file: a page isn't told where the browser puts it. */
    getPath(): string {
        return this.path;
    }

    getScreenshot(): BufferedImage {
        return this.screenshot;
    }
}
