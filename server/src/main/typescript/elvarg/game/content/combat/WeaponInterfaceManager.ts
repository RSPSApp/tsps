import { Equipment } from "../../model/container/impl/Equipment";
import type { Player } from "../../entity/impl/player/Player";
import { COMBAT_STYLE_BY_CATEGORY_ATTRIBUTE, FightType } from "./FightType";
import { CombatSpecial } from "./CombatSpecial";
import { Autocasting } from "./magic/Autocasting";
import { WeaponInterfaces } from "./WeaponInterfaces";
import { PluginManager } from "../../../plugins/PluginManager";

export class WeaponInterfaceManager {
    private static readonly WEAPON_CATEGORY_VARBIT = 357;

    /** combat_interface:category, the "Category: <name>" line under the weapon name. */
    public static readonly CATEGORY_TEXT_COMPONENT = (593 << 16) | 5;

    /**
     * Weapon category (varbit 357, the cache's combat_interface_* dbrows) -> the name live writes to
     * 593:5. From live `if_settext combat_interface:category` packets (e.g. rsprox 239/04283, 243/930108,
     * 243/940002), except 6, 7, 8, 13, 25, 34 and 36, which no recording shows: those are the Wiki's
     * Weapons/Categories names in the tab's capitalisation. 10 is the 2h sword, as its large variant 23.
     */
    public static readonly CATEGORY_NAMES: Readonly<Record<number, string>> = {
        0: "Unarmed", 1: "Axe", 2: "Blunt", 3: "Bow", 4: "Claw", 5: "Crossbow", 6: "Salamander",
        7: "Chinchompa", 8: "Gun", 9: "Slash Sword", 10: "2h Sword", 11: "Pickaxe", 12: "Polearm",
        13: "Polestaff", 14: "Scythe", 15: "Spear", 16: "Spiked", 17: "Stab Sword", 18: "Staff",
        19: "Thrown", 20: "Whip", 21: "Bladed Staff", 22: "Bladed Staff", 23: "2h Sword",
        24: "Powered Staff", 25: "Banner", 26: "Polearm", 27: "Blunt", 28: "Bulwark", 30: "Partisan",
        31: "Multi-style", 33: "Cannon", 34: "Multi-melee", 35: "Flail", 36: "Extending Chain Mace",
    };

    /**
     * Writes "Category: <name>" to the combat tab, as live does whenever the tab is mounted or the weapon
     * changes (login, equip, a ship landing). Call it after mounting the tab: the mount forgets the group's
     * cached text (PacketSender.mountSubInterface), so the line is sent again even when the name is unchanged.
     */
    public static sendCategoryText(player: Player): void {
        const name = WeaponInterfaceManager.CATEGORY_NAMES[player.getWeapon()?.getCategory?.() ?? -1];
        if (name === undefined) return;
        player.getPacketSender().sendString(`Category: ${name}`, WeaponInterfaceManager.CATEGORY_TEXT_COMPONENT);
    }

    /** The combat tab's four style buttons (593:6, 10, 14, 18), the styles' slots 0-3. */
    private static readonly STYLE_BUTTONS = [6, 10, 14, 18];

    /** A category keeps the last style chosen for it; see COMBAT_STYLE_BY_CATEGORY_ATTRIBUTE. */
    private static rememberStyle(player: Player, fightType: FightType): void {
        const styles = player.getAttribute(COMBAT_STYLE_BY_CATEGORY_ATTRIBUTE) ?? {};
        player.setAttribute(COMBAT_STYLE_BY_CATEGORY_ATTRIBUTE, {
            ...styles,
            [player.getWeapon().getCategory()]: fightType.getChildId(),
        });
    }

    /** A style button clicked on the combat tab (the click is the server's to answer, as live). */
    public static handleStyleButton(player: Player, groupId: number, childId: number): boolean {
        if (groupId !== 593) return false;
        const slot = WeaponInterfaceManager.STYLE_BUTTONS.indexOf(childId);
        return slot >= 0 && WeaponInterfaceManager.changeCombatStyle(player, slot);
    }

    public static changeCombatStyle(player: Player, slot: number): boolean {
        if (!Number.isInteger(slot) || slot < 0 || slot > 3) return false;
        const fightType = Object.values(player.getWeapon()?.getFightType?.() ?? {})
            .find((type): type is FightType => type instanceof FightType && type.getChildId() === slot);
        if (!fightType) return false;
        // Only the staff that is autocasting stops autocasting: a style picked with another weapon in hand
        // leaves the spell alone (Wiki, Autocast: the setting survives every weapon that isn't a staff that
        // can't cast it).
        if (Autocasting.isActive(player)) Autocasting.clearForStyle(player);
        const from = player.getFightType();
        player.setFightType(fightType);
        WeaponInterfaceManager.rememberStyle(player, fightType);
        player.getPacketSender().sendConfig(fightType.getParentId(), fightType.getChildId());
        Autocasting.refreshIndicators(player);
        if (from !== fightType) {
            PluginManager.emitCustomEvent("combat:style-changed", { player, from, to: fightType });
        }
        return true;
    }

    /**
     * Assigns an interface to the combat sidebar based on the argued weapon.
     *
     * @param player the player that the interface will be assigned for.
     */
    public static assign(player: Player) {
        let equippedWeapon = player.getEquipment().getItems()[Equipment.WEAPON_SLOT];
        let weapon = WeaponInterfaces.UNARMED;

        //Get the currently equipped weapon's interface
        if (equippedWeapon.getId() > 0) {
            const resolvedWeaponInterface = equippedWeapon.getDefinition().getWeaponInterface();
            if (resolvedWeaponInterface != null && typeof (resolvedWeaponInterface as any).getInterfaceId === "function") {
                weapon = resolvedWeaponInterface;
            }
        }

        player.setWeapon(weapon);
        player.getPacketSender().sendVarbit(WeaponInterfaceManager.WEAPON_CATEGORY_VARBIT, weapon.getCategory());

        if (weapon == WeaponInterfaces.CROSSBOW) {
            player.getPacketSender().sendString("Weapon: ", weapon.getNameLineId() - 1,);
        } else if (weapon == WeaponInterfaces.WHIP) {
            player.getPacketSender().sendString("Weapon: ", weapon.getNameLineId() - 1);
        }

        //player.getPacketSender().sendItemOnInterface(weapon.getInterfaceId() + 1, 200, item);
        //player.getPacketSender().sendItemOnInterface(weapon.getInterfaceId() + 1, item, 0, 1);

        player.getPacketSender().sendTabInterface(0,
            weapon.getInterfaceId());
        // %option_nodef (varp 172) is inverted: 0 enables auto-retaliate.
        // Re-send it whenever the combat interface is opened or replaced.
        player.getPacketSender().sendConfig(172, player.autoRetaliateReturn() ? 0 : 1);
        player.getPacketSender().sendString(
(weapon == WeaponInterfaces.UNARMED ? "Unarmed" : equippedWeapon.getDefinition().getName()), weapon.getNameLineId());
        WeaponInterfaceManager.sendCategoryText(player);
        CombatSpecial.assign(player);
        CombatSpecial.updateBar(player);

        const availableFightTypes = Object.values(weapon.getFightType()).filter(
            (type): type is FightType => type instanceof FightType
        );

        // A staff that is autocasting casts with the autocast's own style, Focus for the shield button and
        // Pound otherwise, not the category's melee style: that style is what pays Defence XP, so an
        // equipment change must not turn defensive casting into normal casting.
        const autocasting = Autocasting.isActive(player);
        const rememberedSlot = player.getAttribute(COMBAT_STYLE_BY_CATEGORY_ATTRIBUTE)?.[weapon.getCategory()];
        const currentFightType = FightType.resolve(player.getFightType());
        const meleeFightType = availableFightTypes.find(type => type.getChildId() === rememberedSlot)
            ?? availableFightTypes.find(type => rememberedSlot === undefined && type === currentFightType)
            ?? availableFightTypes.reduce((first, type) => type.getChildId() < first.getChildId() ? type : first);
        const fightType = autocasting ? Autocasting.castingFightType(player) : meleeFightType;
        player.setFightType(fightType);
        // The selector's own style is not the category's: the category keeps the pre-autocast slot.
        if (!autocasting) WeaponInterfaceManager.rememberStyle(player, fightType);
        // While the wielder autocasts, com_mode is 4 (Autocasting's COM_MODE_VARP) and refreshIndicators sends
        // it; the category's melee style here would tell the client the staff is on Pound first.
        if (!autocasting) {
            player.getPacketSender().sendConfig(fightType.getParentId(), fightType.getChildId());
        }
        // Covers unequip, bank equipment deposits, login and depleted thrown weapons.
        Autocasting.refreshIndicators(player);
    }

}
