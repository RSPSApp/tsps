/*
 * Copyright (c) 2017, Adam <Adam@sigterm.info>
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
import * as ItemID from "@runelite/api/gameval/ItemID";
import type { ItemComposition } from "@runelite/api/ItemComposition";
import type { Color } from "@runelite/awt/Color";
import type { ObjType } from "../../../rs/config/objtype/ObjType";
import type { ClientThread } from "../callback/ClientThread";
import { asyncBufferedImage, newImage, type AsyncBufferedImage, type BufferedImage } from "../util/AsyncBufferedImage";
import { ItemEquipmentStats } from "./ItemEquipmentStats";
import { ItemStats } from "./ItemStats";

/** Draws an item: undefined while the client can't yet (its models load), null when there is nothing to draw. */
export type ItemSprites = (itemId: number, quantity: number, outline: number, shadow: number, quantityMode: number) => BufferedImage | null | undefined;
/** The world's guide prices by item id, or undefined while they load. */
export type ItemPrices = () => ReadonlyMap<number, number> | undefined;

/** The parts of an item's definition that RuneLite's ItemComposition doesn't have. */
export type WornItems = (itemId: number) => Pick<ObjType, "weight" | "wearPos" | "wearPos2"> | undefined;

/** RuneLite's ItemPrice. */
export interface ItemPrice {
    getId(): number;
    getName(): string;
    getPrice(): number;
}

const WEAPON_SLOT = 3, SHIELD_SLOT = 5;
/** The item params that hold what an item gives while worn. */
const ATTACK = [0, 1, 2, 3, 4], DEFENCE = [5, 6, 7, 8, 9], STRENGTH = 10, PRAYER = 11, ATTACK_SPEED = 14, MAGIC_DAMAGE = 299;
/** Ammunition and thrown weapons, and other worn items. An item has one of them. */
const RANGED_STRENGTH = [12, 189];
/** What the game calls putting an item on. Many items that can't be worn have a slot too. */
const WEAR = /^(wear|wield|equip|hold|ride|chill)$/i;

const ITEM_SPRITE_WIDTH = 36;
const ITEM_SPRITE_HEIGHT = 32;
/** RuneLite's SpritePixels.DEFAULT_SHADOW_COLOR. */
const DEFAULT_SHADOW_COLOR = 0x302020;
/** As many as the client's own item renderer keeps. An overlay of more items would draw them all again each frame. */
const MAX_IMAGES = 2048;

/** Worn items that lower the player's weight have another id than in the inventory. */
const WORN_ITEMS: ReadonlyMap<number, number> = new Map([
    [ItemID.IKOV_BOOTSOFLIGHTNESSWORN, ItemID.IKOV_BOOTSOFLIGHTNESS],
    [ItemID.BARBASSAULT_PENANCE_GLOVES_WORN, ItemID.BARBASSAULT_PENANCE_GLOVES],
    [ItemID.GRACEFUL_HOOD_WORN, ItemID.GRACEFUL_HOOD],
    [ItemID.GRACEFUL_CAPE_WORN, ItemID.GRACEFUL_CAPE],
    [ItemID.GRACEFUL_TOP_WORN, ItemID.GRACEFUL_TOP],
    [ItemID.GRACEFUL_LEGS_WORN, ItemID.GRACEFUL_LEGS],
    [ItemID.GRACEFUL_GLOVES_WORN, ItemID.GRACEFUL_GLOVES],
    [ItemID.GRACEFUL_BOOTS_WORN, ItemID.GRACEFUL_BOOTS],
    [ItemID.ZEAH_GRACEFUL_HOOD_ARCEUUS_WORN, ItemID.ZEAH_GRACEFUL_HOOD_ARCEUUS],
    [ItemID.ZEAH_GRACEFUL_CAPE_ARCEUUS_WORN, ItemID.ZEAH_GRACEFUL_CAPE_ARCEUUS],
    [ItemID.ZEAH_GRACEFUL_TOP_ARCEUUS_WORN, ItemID.ZEAH_GRACEFUL_TOP_ARCEUUS],
    [ItemID.ZEAH_GRACEFUL_LEGS_ARCEUUS_WORN, ItemID.ZEAH_GRACEFUL_LEGS_ARCEUUS],
    [ItemID.ZEAH_GRACEFUL_GLOVES_ARCEUUS_WORN, ItemID.ZEAH_GRACEFUL_GLOVES_ARCEUUS],
    [ItemID.ZEAH_GRACEFUL_BOOTS_ARCEUUS_WORN, ItemID.ZEAH_GRACEFUL_BOOTS_ARCEUUS],
    [ItemID.ZEAH_GRACEFUL_HOOD_PISCARILIUS_WORN, ItemID.ZEAH_GRACEFUL_HOOD_PISCARILIUS],
    [ItemID.ZEAH_GRACEFUL_CAPE_PISCARILIUS_WORN, ItemID.ZEAH_GRACEFUL_CAPE_PISCARILIUS],
    [ItemID.ZEAH_GRACEFUL_TOP_PISCARILIUS_WORN, ItemID.ZEAH_GRACEFUL_TOP_PISCARILIUS],
    [ItemID.ZEAH_GRACEFUL_LEGS_PISCARILIUS_WORN, ItemID.ZEAH_GRACEFUL_LEGS_PISCARILIUS],
    [ItemID.ZEAH_GRACEFUL_GLOVES_PISCARILIUS_WORN, ItemID.ZEAH_GRACEFUL_GLOVES_PISCARILIUS],
    [ItemID.ZEAH_GRACEFUL_BOOTS_PISCARILIUS_WORN, ItemID.ZEAH_GRACEFUL_BOOTS_PISCARILIUS],
    [ItemID.ZEAH_GRACEFUL_HOOD_LOVAKENGJ_WORN, ItemID.ZEAH_GRACEFUL_HOOD_LOVAKENGJ],
    [ItemID.ZEAH_GRACEFUL_CAPE_LOVAKENGJ_WORN, ItemID.ZEAH_GRACEFUL_CAPE_LOVAKENGJ],
    [ItemID.ZEAH_GRACEFUL_TOP_LOVAKENGJ_WORN, ItemID.ZEAH_GRACEFUL_TOP_LOVAKENGJ],
    [ItemID.ZEAH_GRACEFUL_LEGS_LOVAKENGJ_WORN, ItemID.ZEAH_GRACEFUL_LEGS_LOVAKENGJ],
    [ItemID.ZEAH_GRACEFUL_GLOVES_LOVAKENGJ_WORN, ItemID.ZEAH_GRACEFUL_GLOVES_LOVAKENGJ],
    [ItemID.ZEAH_GRACEFUL_BOOTS_LOVAKENGJ_WORN, ItemID.ZEAH_GRACEFUL_BOOTS_LOVAKENGJ],
    [ItemID.ZEAH_GRACEFUL_HOOD_SHAYZIEN_WORN, ItemID.ZEAH_GRACEFUL_HOOD_SHAYZIEN],
    [ItemID.ZEAH_GRACEFUL_CAPE_SHAYZIEN_WORN, ItemID.ZEAH_GRACEFUL_CAPE_SHAYZIEN],
    [ItemID.ZEAH_GRACEFUL_TOP_SHAYZIEN_WORN, ItemID.ZEAH_GRACEFUL_TOP_SHAYZIEN],
    [ItemID.ZEAH_GRACEFUL_LEGS_SHAYZIEN_WORN, ItemID.ZEAH_GRACEFUL_LEGS_SHAYZIEN],
    [ItemID.ZEAH_GRACEFUL_GLOVES_SHAYZIEN_WORN, ItemID.ZEAH_GRACEFUL_GLOVES_SHAYZIEN],
    [ItemID.ZEAH_GRACEFUL_BOOTS_SHAYZIEN_WORN, ItemID.ZEAH_GRACEFUL_BOOTS_SHAYZIEN],
    [ItemID.ZEAH_GRACEFUL_HOOD_HOSIDIUS_WORN, ItemID.ZEAH_GRACEFUL_HOOD_HOSIDIUS],
    [ItemID.ZEAH_GRACEFUL_CAPE_HOSIDIUS_WORN, ItemID.ZEAH_GRACEFUL_CAPE_HOSIDIUS],
    [ItemID.ZEAH_GRACEFUL_TOP_HOSIDIUS_WORN, ItemID.ZEAH_GRACEFUL_TOP_HOSIDIUS],
    [ItemID.ZEAH_GRACEFUL_LEGS_HOSIDIUS_WORN, ItemID.ZEAH_GRACEFUL_LEGS_HOSIDIUS],
    [ItemID.ZEAH_GRACEFUL_GLOVES_HOSIDIUS_WORN, ItemID.ZEAH_GRACEFUL_GLOVES_HOSIDIUS],
    [ItemID.ZEAH_GRACEFUL_BOOTS_HOSIDIUS_WORN, ItemID.ZEAH_GRACEFUL_BOOTS_HOSIDIUS],
    [ItemID.ZEAH_GRACEFUL_HOOD_KOUREND_WORN, ItemID.ZEAH_GRACEFUL_HOOD_KOUREND],
    [ItemID.ZEAH_GRACEFUL_CAPE_KOUREND_WORN, ItemID.ZEAH_GRACEFUL_CAPE_KOUREND],
    [ItemID.ZEAH_GRACEFUL_TOP_KOUREND_WORN, ItemID.ZEAH_GRACEFUL_TOP_KOUREND],
    [ItemID.ZEAH_GRACEFUL_LEGS_KOUREND_WORN, ItemID.ZEAH_GRACEFUL_LEGS_KOUREND],
    [ItemID.ZEAH_GRACEFUL_GLOVES_KOUREND_WORN, ItemID.ZEAH_GRACEFUL_GLOVES_KOUREND],
    [ItemID.ZEAH_GRACEFUL_BOOTS_KOUREND_WORN, ItemID.ZEAH_GRACEFUL_BOOTS_KOUREND],
    [ItemID.GRACEFUL_HOOD_SKILLCAPECOLOUR_WORN, ItemID.GRACEFUL_HOOD_SKILLCAPECOLOUR],
    [ItemID.GRACEFUL_CAPE_SKILLCAPECOLOUR_WORN, ItemID.GRACEFUL_CAPE_SKILLCAPECOLOUR],
    [ItemID.GRACEFUL_TOP_SKILLCAPECOLOUR_WORN, ItemID.GRACEFUL_TOP_SKILLCAPECOLOUR],
    [ItemID.GRACEFUL_LEGS_SKILLCAPECOLOUR_WORN, ItemID.GRACEFUL_LEGS_SKILLCAPECOLOUR],
    [ItemID.GRACEFUL_GLOVES_SKILLCAPECOLOUR_WORN, ItemID.GRACEFUL_GLOVES_SKILLCAPECOLOUR],
    [ItemID.GRACEFUL_BOOTS_SKILLCAPECOLOUR_WORN, ItemID.GRACEFUL_BOOTS_SKILLCAPECOLOUR],
    [ItemID.GRACEFUL_HOOD_HALLOWED_WORN, ItemID.GRACEFUL_HOOD_HALLOWED],
    [ItemID.GRACEFUL_CAPE_HALLOWED_WORN, ItemID.GRACEFUL_CAPE_HALLOWED],
    [ItemID.GRACEFUL_TOP_HALLOWED_WORN, ItemID.GRACEFUL_TOP_HALLOWED],
    [ItemID.GRACEFUL_LEGS_HALLOWED_WORN, ItemID.GRACEFUL_LEGS_HALLOWED],
    [ItemID.GRACEFUL_GLOVES_HALLOWED_WORN, ItemID.GRACEFUL_GLOVES_HALLOWED],
    [ItemID.GRACEFUL_BOOTS_HALLOWED_WORN, ItemID.GRACEFUL_BOOTS_HALLOWED],
    [ItemID.GRACEFUL_HOOD_TRAILBLAZER_WORN, ItemID.GRACEFUL_HOOD_TRAILBLAZER],
    [ItemID.GRACEFUL_CAPE_TRAILBLAZER_WORN, ItemID.GRACEFUL_CAPE_TRAILBLAZER],
    [ItemID.GRACEFUL_TOP_TRAILBLAZER_WORN, ItemID.GRACEFUL_TOP_TRAILBLAZER],
    [ItemID.GRACEFUL_LEGS_TRAILBLAZER_WORN, ItemID.GRACEFUL_LEGS_TRAILBLAZER],
    [ItemID.GRACEFUL_GLOVES_TRAILBLAZER_WORN, ItemID.GRACEFUL_GLOVES_TRAILBLAZER],
    [ItemID.GRACEFUL_BOOTS_TRAILBLAZER_WORN, ItemID.GRACEFUL_BOOTS_TRAILBLAZER],
    [ItemID.GRACEFUL_HOOD_ADVENTURER_WORN, ItemID.GRACEFUL_HOOD_ADVENTURER],
    [ItemID.GRACEFUL_CAPE_ADVENTURER_WORN, ItemID.GRACEFUL_CAPE_ADVENTURER],
    [ItemID.GRACEFUL_TOP_ADVENTURER_WORN, ItemID.GRACEFUL_TOP_ADVENTURER],
    [ItemID.GRACEFUL_LEGS_ADVENTURER_WORN, ItemID.GRACEFUL_LEGS_ADVENTURER],
    [ItemID.GRACEFUL_GLOVES_ADVENTURER_WORN, ItemID.GRACEFUL_GLOVES_ADVENTURER],
    [ItemID.GRACEFUL_BOOTS_ADVENTURER_WORN, ItemID.GRACEFUL_BOOTS_ADVENTURER],
    [ItemID.GRACEFUL_HOOD_WYRM_WORN, ItemID.GRACEFUL_HOOD_WYRM],
    [ItemID.GRACEFUL_CAPE_WYRM_WORN, ItemID.GRACEFUL_CAPE_WYRM],
    [ItemID.GRACEFUL_TOP_WYRM_WORN, ItemID.GRACEFUL_TOP_WYRM],
    [ItemID.GRACEFUL_LEGS_WYRM_WORN, ItemID.GRACEFUL_LEGS_WYRM],
    [ItemID.GRACEFUL_GLOVES_WYRM_WORN, ItemID.GRACEFUL_GLOVES_WYRM],
    [ItemID.GRACEFUL_BOOTS_WYRM_WORN, ItemID.GRACEFUL_BOOTS_WYRM],
    [ItemID.SKILLCAPE_MAX_WORN, ItemID.SKILLCAPE_MAX],
    [ItemID.HUNTING_LIGHT_CAPE_WORN, ItemID.HUNTING_LIGHT_CAPE],
    [ItemID.HUNTING_LIGHTER_CAPE_WORN, ItemID.HUNTING_LIGHTER_CAPE],
    [ItemID.SKILLCAPE_AGILITY_TRIMMED_WORN, ItemID.SKILLCAPE_AGILITY_TRIMMED],
    [ItemID.SKILLCAPE_AGILITY_WORN, ItemID.SKILLCAPE_AGILITY],
    [ItemID.HUNTING_CAMOFLAUGE_ROBE_WOOD_WORN, ItemID.HUNTING_CAMOFLAUGE_ROBE_WOOD],
    [ItemID.HUNTING_TROUSERS_WOOD_WORN, ItemID.HUNTING_TROUSERS_WOOD],
    [ItemID.HUNTING_CAMOFLAUGE_ROBE_JUNGLE_WORN, ItemID.HUNTING_CAMOFLAUGE_ROBE_JUNGLE],
    [ItemID.HUNTING_TROUSERS_JUNGLE_WORN, ItemID.HUNTING_TROUSERS_JUNGLE],
    [ItemID.HUNTING_CAMOFLAUGE_ROBE_DESERT_WORN, ItemID.HUNTING_CAMOFLAUGE_ROBE_DESERT],
    [ItemID.HUNTING_TROUSERS_DESERT_WORN, ItemID.HUNTING_TROUSERS_DESERT],
    [ItemID.HUNTING_CAMOFLAUGE_ROBE_POLAR_WORN, ItemID.HUNTING_CAMOFLAUGE_ROBE_POLAR],
    [ItemID.HUNTING_TROUSERS_POLAR_WORN, ItemID.HUNTING_TROUSERS_POLAR],
]);

/** A picture in the cache, and how to draw it. */
interface Picture {
    image: AsyncBufferedImage;
    draw: () => BufferedImage | null | undefined;
    /** The client has drawn it, or found nothing to draw. */
    done?: boolean;
}

/** RuneLite's ItemManager: item definitions, prices and pictures. */
export class ItemManager {
    private readonly pictures = new Map<string, Picture>();
    private drawnFor = "";
    /** The names of the items with a price, for `search`. */
    private names?: { prices: ReadonlyMap<number, number>; content: string; items: readonly (readonly [id: number, name: string])[] };

    constructor(
        private readonly client: Pick<Client, "getItemDefinition">,
        private readonly clientThread: Pick<ClientThread, "invoke">,
        private readonly sprites: ItemSprites,
        private readonly prices: ItemPrices,
        /** Changes when the items' definitions or pictures do. */
        private readonly content: () => string,
        private readonly worn: WornItems,
    ) {}

    /** Null while the cache loads. An id it doesn't have gives an item called "null". */
    getItemComposition(itemId: number): ItemComposition | null {
        return this.client.getItemDefinition(itemId);
    }

    /** The item itself, for a note, a bank placeholder or the worn form of one. */
    canonicalize(itemId: number): number {
        const item = this.getItemComposition(itemId);
        if (item && item.getNote() !== -1) return item.getLinkedNoteId();
        if (item && item.getPlaceholderTemplateId() !== -1) return item.getPlaceholderId();
        return WORN_ITEMS.get(itemId) ?? itemId;
    }

    /** What the game's cache says of an item. Null for a note, and while the cache loads. */
    getItemStats(itemId: number): ItemStats | null {
        const asked = this.getItemComposition(itemId);
        if (!asked || asked.getMembersName() === "null" || asked.getNote() !== -1) return null;
        const id = this.canonicalize(itemId), item = this.getItemComposition(id), worn = this.worn(id);
        if (!item || !worn) return null;
        const { weight, wearPos, wearPos2 } = worn, kilograms = weight / 1000;
        // A free world takes a members item's name and options away.
        const isHidden = item.getName() !== item.getMembersName();
        const isEquipable = wearPos >= 0 && (isHidden || item.getInventoryActions().some((action) => action !== null && WEAR.test(action)));
        if (!isEquipable) return new ItemStats(false, kilograms, 0, null);
        const [astab, aslash, acrush, amagic, arange] = ATTACK.map((param) => item.getIntValue(param));
        const [dstab, dslash, dcrush, dmagic, drange] = DEFENCE.map((param) => item.getIntValue(param));
        return new ItemStats(true, kilograms, 0, ItemEquipmentStats.builder()
            .slot(wearPos).isTwoHanded(wearPos2 === SHIELD_SLOT)
            .astab(astab).aslash(aslash).acrush(acrush).amagic(amagic).arange(arange)
            .dstab(dstab).dslash(dslash).dcrush(dcrush).dmagic(dmagic).drange(drange)
            .str(item.getIntValue(STRENGTH))
            .rstr(RANGED_STRENGTH.reduce((sum, param) => sum + item.getIntValue(param), 0))
            .mdmg(item.getIntValue(MAGIC_DAMAGE) / 10)
            .prayer(item.getIntValue(PRAYER))
            .aspeed(wearPos === WEAPON_SLOT ? item.getIntValue(ATTACK_SPEED) : 0)
            .build());
    }

    /** The world's Grand Exchange guide price: 0 for an item without one, and while the prices load. */
    getItemPrice(itemId: number): number {
        if (itemId === ItemID.COINS) return 1;
        if (itemId === ItemID.PLATINUM) return 1000;
        const item = this.getItemComposition(itemId);
        const id = item && item.getNote() !== -1 ? item.getLinkedNoteId() : itemId;
        return this.prices()?.get(WORN_ITEMS.get(id) ?? id) ?? 0;
    }

    /** The items with a guide price whose name has the text in it. */
    search(itemName: string): ItemPrice[] {
        const prices = this.prices();
        if (!prices) return [];
        const text = itemName.toLowerCase();
        return this.namesOf(prices).filter(([, name]) => name.toLowerCase().includes(text))
            .map(([id, name]) => ({ getId: () => id, getName: () => name, getPrice: () => prices.get(id)! }));
    }

    /** Kept, as reading thousands of definitions on each key press would stall the game. */
    private namesOf(prices: ReadonlyMap<number, number>) {
        const content = this.content();
        if (this.names?.prices === prices && this.names.content === content) return this.names.items;
        const items: [number, string][] = [];
        let complete = true;
        for (const id of prices.keys()) {
            const item = this.getItemComposition(id);
            if (item) items.push([id, item.getMembersName()]);
            else complete = false;
        }
        if (complete) this.names = { prices, content, items };
        return items;
    }

    /** The item as the inventory shows it, 36x32. `stackable` draws the quantity on it. */
    getImage(itemId: number, quantity = 1, stackable = false): AsyncBufferedImage {
        return this.picture(`${itemId},${quantity},${stackable}`, () =>
            this.sprites(itemId, quantity, 1, DEFAULT_SHADOW_COLOR, stackable ? 1 : 0));
    }

    /** Only a line around the item, for drawing over it. */
    getItemOutline(itemId: number, quantity: number, color: Color): AsyncBufferedImage {
        return this.picture(`outline,${itemId},${quantity},${color.getRGB()}`, () => {
            const sprite = this.sprites(itemId, quantity, 1, 0, 0);
            return sprite && outlineOf(sprite, color);
        });
    }

    private picture(key: string, draw: Picture["draw"]): AsyncBufferedImage {
        let picture = this.pictures.get(key);
        if (picture) {
            this.pictures.delete(key);
        } else {
            if (this.pictures.size === 0) this.drawnFor = this.content();
            picture = { image: asyncBufferedImage(ITEM_SPRITE_WIDTH, ITEM_SPRITE_HEIGHT), draw };
            this.fill(picture);
        }
        this.pictures.set(key, picture);
        if (this.pictures.size > MAX_IMAGES) this.dropOldest();
        return picture.image;
    }

    /** One that still loads stays: asked for again, it would be loaded twice. */
    private dropOldest(): void {
        for (const [key, { done }] of this.pictures) {
            if (!done) continue;
            this.pictures.delete(key);
            return;
        }
    }

    /** Draws the picture when the client can, which it is asked each client tick. */
    private fill(picture: Picture): void {
        const { image, draw } = picture;
        this.clientThread.invoke(() => {
            const drawn = draw();
            if (drawn === undefined) return false;
            picture.done = true;
            if (!drawn) return true;
            // Setting the size also empties it.
            image.width = ITEM_SPRITE_WIDTH;
            image.getContext("2d")!.drawImage(drawn, 0, 0);
            image.loaded();
            return true;
        });
    }

    /** Draws the pictures again when a world's own items or the colours changed. The client calls this each client tick. */
    refresh(): void {
        if (this.pictures.size === 0) return;
        const content = this.content();
        if (content === this.drawnFor) return;
        this.drawnFor = content;
        for (const picture of this.pictures.values()) if (picture.done) this.fill(picture);
    }
}

/** The empty pixels beside a drawn one, in the colour. */
function outlineOf(sprite: BufferedImage, color: Color): BufferedImage {
    const { width, height } = sprite;
    const from = sprite.getContext("2d")!.getImageData(0, 0, width, height).data;
    const image = newImage(width, height), context = image.getContext("2d")!, to = context.createImageData(width, height);
    const isDrawn = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && from[(y * width + x) * 4 + 3] !== 0;
    const rgba = [color.getRed(), color.getGreen(), color.getBlue(), color.getAlpha()];
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (!isDrawn(x, y) && (isDrawn(x - 1, y) || isDrawn(x + 1, y) || isDrawn(x, y - 1) || isDrawn(x, y + 1))) to.data.set(rgba, (y * width + x) * 4);
        }
    }
    context.putImageData(to, 0, 0);
    return image;
}
