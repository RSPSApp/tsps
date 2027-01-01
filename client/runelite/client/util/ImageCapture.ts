/*
 * Copyright (c) 2018, Lotto <https://github.com/devLotto>
 * Copyright (c) 2019, Alexsuperfly <https://github.com/Alexsuperfly>
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
 * ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
 * (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
 * LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
 * ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
 * SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
import type { Client } from "@runelite/api/Client";
import { ScreenshotTaken } from "@runelite/api/events/ScreenshotTaken";
import { GameState } from "@runelite/api/GameState";
import type { EventBus } from "../eventbus/EventBus";
import type { Notifier } from "../Notifier";
import type { DrawManager } from "../ui/DrawManager";
import type { BufferedImage } from "./AsyncBufferedImage";

/** 2026-12-31_23-59-59, in the player's own time. */
function format(date: Date): string {
    const two = (value: number) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}_${two(date.getHours())}-${two(date.getMinutes())}-${two(date.getSeconds())}`;
}

/** RuneLite's ImageCapture (`inject(ImageCapture)`). The browser downloads the picture. A page can't choose the folder, so `subDir` does nothing. */
export class ImageCapture {
    constructor(
        private readonly client: Pick<Client, "getGameState">,
        private readonly notifier: { notify(message: string): void },
        private readonly drawManager: DrawManager,
        private readonly eventBus: EventBus,
    ) {}

    /** Takes the next frame. The client's own sidebar is never in it, whatever `includeClientFrame` is. */
    takeScreenshot(subDir: string | null, fileName: string, _includeClientFrame: boolean, notify: boolean, copyToClipboard: boolean): void {
        this.drawManager.requestNextFrameListener((image) => 
            this.saveScreenshot(image, fileName, subDir, notify, copyToClipboard).catch((error) => console.error("[ImageCapture] Error writing screenshot", error)));
    }

    /** `fileName` is without an extension; the time is added to it. Nothing is saved on the login screen. */
    async saveScreenshot(screenshot: BufferedImage, fileName: string, _subDir: string | null, notify: boolean, saveToClipboard: boolean): Promise<void> {
        if (this.client.getGameState() === GameState.LOGIN_SCREEN) return;
        const name = `${fileName ? `${fileName} ` : ""}${format(new Date())}.png`.replace(/[\\/:*?"<>|]/g, "_");
        const picture = await new Promise<Blob | null>((resolve) => screenshot.toBlob(resolve, "image/png"));
        if (!picture) return console.error("[ImageCapture] Error writing screenshot");
        const link = document.createElement("a"), url = URL.createObjectURL(picture);
        link.href = url;
        link.download = name;
        link.click();
        // The browser reads it after this task.
        setTimeout(() => URL.revokeObjectURL(url), 60_000);

        let copied = false;
        if (saveToClipboard) {
            try {
                await navigator.clipboard.write([new ClipboardItem({ "image/png": picture })]);
                copied = true;
            } catch (error) {
                // Browsers refuse it while the page isn't focused.
                console.warn("[ImageCapture] The screenshot was not copied", error);
            }
        }
        if (notify) this.notifier.notify(copied ? "A screenshot was saved and inserted into your clipboard!" : `A screenshot was saved to ${name}`);
        this.eventBus.post(new ScreenshotTaken(name, screenshot));
    }
}
