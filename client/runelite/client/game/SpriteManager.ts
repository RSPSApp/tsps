/*
 * Copyright (c) 2018 Abex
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
import type { ClientThread } from "../callback/ClientThread";
import type { InfoBox } from "../ui/overlay/infobox/InfoBox";
import type { InfoBoxManager } from "../ui/overlay/infobox/InfoBoxManager";
import type { BufferedImage } from "../util/AsyncBufferedImage";
import { ImageUtil } from "../util/ImageUtil";
import type { SpriteOverride } from "./SpriteOverride";

const KEPT_IMAGES = 128;

/** RuneLite's SpriteManager (`inject(SpriteManager)`): the game's own pictures, by a `SpriteID`. */
export class SpriteManager {
    /** The last used at the end. */
    private readonly images = new Map<string, BufferedImage>();

    constructor(
        private readonly client: Pick<Client, "getSprites" | "getIndexSprites" | "getSpriteOverrides">,
        private readonly clientThread: ClientThread,
        private readonly infoBoxManager: InfoBoxManager,
    ) {}

    /** Null while the cache loads, or for a sprite it doesn't have. Don't draw into it: everyone gets the same image. */
    getSprite(archive: number, file: number): BufferedImage | null {
        const key = `${archive}:${file}`;
        const image = this.images.get(key) ?? this.client.getSprites(this.client.getIndexSprites(), archive, 0)?.[file]?.toBufferedImage();
        if (!image) return null;
        this.images.delete(key);
        this.images.set(key, image);
        if (this.images.size > KEPT_IMAGES) this.images.delete(this.images.keys().next().value!);
        return image;
    }

    /** Runs now, or once the cache has loaded. Never for a sprite that doesn't exist. */
    getSpriteAsync(archive: number, file: number, user: ((image: BufferedImage) => void) | InfoBox): void {
        if (typeof user !== "function") {
            return this.getSpriteAsync(archive, file, (image) => {
                user.setImage(image);
                this.infoBoxManager.updateInfoBoxImage(user);
            });
        }
        this.clientThread.invoke(() => {
            if (!this.client.getIndexSprites()) return false;
            const image = this.getSprite(archive, file);
            if (image) user(image);
            else console.warn(`[SpriteManager] There is no sprite ${archive}, ${file}`);
            return true;
        });
    }

    addSpriteOverrides(add: readonly SpriteOverride[]): void {
        this.clientThread.invokeLater(() => {
            const overrides = this.client.getSpriteOverrides();
            for (const override of add) overrides.set(override.getSpriteId(), ImageUtil.getImageSpritePixels(ImageUtil.loadImageResource(override.getFileName())));
        });
    }

    removeSpriteOverrides(remove: readonly SpriteOverride[]): void {
        this.clientThread.invokeLater(() => {
            const overrides = this.client.getSpriteOverrides();
            for (const override of remove) overrides.delete(override.getSpriteId());
        });
    }
}
