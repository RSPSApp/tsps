import type { SkillId } from "../../../rs/skill/skills";
import { skillIconSprite } from "../../../rs/skill/skillIcons";
import { type AsyncBufferedImage, asyncBufferedImage } from "../util/AsyncBufferedImage";
import { ImageUtil } from "../util/ImageUtil";
import type { SpriteManager } from "./SpriteManager";

const SIZE = 25, SMALL_SIZE = 16;

/** RuneLite's SkillIconManager (`inject(SkillIconManager)`), with the game's own icons: 25 pixels, or 16 for a small one. */
export class SkillIconManager {
    private readonly images = new Map<string, AsyncBufferedImage>();

    constructor(private readonly spriteManager: Pick<SpriteManager, "getSpriteAsync">) {}

    /** Empty until the cache has loaded. Don't draw into it: everyone gets the same image. */
    getSkillImage(skill: SkillId, small = false): AsyncBufferedImage {
        const key = `${skill}:${small}`;
        let image = this.images.get(key);
        if (!image) this.images.set(key, image = small ? this.shrink(this.getSkillImage(skill)) : this.load(skill));
        return image;
    }

    private shrink(icon: AsyncBufferedImage): AsyncBufferedImage {
        const image = asyncBufferedImage(SMALL_SIZE, SMALL_SIZE);
        icon.onLoaded(() => {
            image.getContext("2d")!.drawImage(ImageUtil.resizeImage(icon, SMALL_SIZE, SMALL_SIZE), 0, 0);
            image.loaded();
        });
        return image;
    }

    private load(skill: SkillId): AsyncBufferedImage {
        const image = asyncBufferedImage(SIZE, SIZE);
        this.spriteManager.getSpriteAsync(skillIconSprite(skill), 0, (icon) => {
            image.getContext("2d")!.drawImage(icon, Math.trunc((SIZE - icon.width) / 2), Math.trunc((SIZE - icon.height) / 2));
            image.loaded();
        });
        return image;
    }
}
