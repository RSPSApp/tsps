import { Player } from "../../../entity/impl/player/Player";
import { Item } from "../../Item";
import { ItemContainer } from "../ItemContainer";
import { PlayerStatus } from "../../PlayerStatus";
import { ItemDefinition } from "../../../definition/ItemDefinition";
import { StackType, MAX_STACK_AMOUNT } from "../StackType";
import { Equipment } from "./Equipment";
import { EquipmentSounds } from "../../../definition/EquipmentSounds";
import { getWorldDefinition } from "../../../definition/WorldDefinition";
import { GameConstants } from "../../../GameConstants";
import { WeaponInterfaceManager } from "../../../content/combat/WeaponInterfaceManager";
import { Inventory } from "./Inventory";
import { Flag } from "../../Flag";
import { BonusManager } from "../../equipment/BonusManager";
import { EnteredSyntaxAction } from "../../EnteredSyntaxAction";
import { Sound } from "../../../Sound";
import { Sounds } from "../../../Sounds";
import { ChatType } from "../../../../net/protocol/ClientProtocol";
import { examineItem } from "../../../content/ExaminePrice";
import { CacheDefinitions } from "../../../cache/CacheDefinitions";
const getPluginManager = () =>
    require("../../../../plugins/PluginManager").PluginManager as typeof import("../../../../plugins/PluginManager").PluginManager;

/** Live OSRS's wording (rsprox recordings 454, 3066, 4151, 3467, 1059). */
// Both are spam on bank clicks in every recording (e.g. 224/01463.txt:7863, 231/03063.txt:9533); shops send the first as a game message.
const INVENTORY_FULL_MESSAGE = "You don't have enough inventory space.";
const WITHDRAW_PARTIAL_MESSAGE = "You don't have enough inventory space to withdraw that many.";
const NEW_TAB_MESSAGE = "To create a new tab, drag items from your bank onto this tab.";

type BankDragPacket = {
    sourceWidgetId: number; sourceSlot: number; sourceItemId: number;
    targetWidgetId: number; targetSlot: number;
};

type BankWidgetPacket = {
    groupId: number;
    childId: number;
    buttonNum: number;
    option?: string;
    slot?: number;
    itemId?: number;
};

export class Bank extends ItemContainer {
    full(): ItemContainer {
        const event = { player: this.getPlayer(), message: "Not enough space in bank." };
        getPluginManager().emitCustomEvent(Bank.FULL_EVENT, event);
        this.getPlayer().sendMessage(event.message);
        return this;
    }
    /** The client's bank holds 1410 items (bankmain:items slots 0-1409), the most any account can unlock. */
    public static readonly MAX_SLOTS = 1410;
    /** Slots a tab starts with; it grows, up to MAX_SLOTS, as items are added. */
    private static readonly INITIAL_TAB_SLOTS = 352;
    /**
     * bank_locked_slots: the inventory's deposit locks, not bank space. The cache's varbits on it are
     * bank_side_slot_overview (bits 0-27, one per locked slot), bank_side_slot_ignoreinvlocks (bit 30)
     * and bank_side_slot_showop (bit 31); BankSettings' DepositLocks owns them.
     */
    private static readonly DEPOSIT_LOCKS_VARP = 4611;
    /**
     * `{ player, capacity }`, asked whenever the bank checks its room: a plugin sets `capacity`
     * to the player's bank space. Left alone, every slot is open (MAX_SLOTS).
     */
    public static readonly CAPACITY_EVENT = "bank:capacity";
    /** `{ player, message }` when an item doesn't fit; a plugin can change the `message` sent. */
    public static readonly FULL_EVENT = "bank:full";
    /** `{ player }` once the bank interface has opened (not on a tab change). */
    public static readonly OPENED_EVENT = "bank:opened";
    /** `{ player }` after the interface is sent, including a reopen while already banking. */
    public static readonly INTERFACE_OPENED_EVENT = "bank:interface-opened";
    /** Live's line when a withdraw finds no inventory room, for plugin storages in the bank too. */
    public static readonly INVENTORY_FULL_MESSAGE = INVENTORY_FULL_MESSAGE;
    /** Players whose items move between tabs, or load, without the capacity applying. */
    private static readonly unlimited = new Set<Player>();
    public static readonly TOTAL_BANK_TABS = 11;
    public static readonly CONTAINER_START = 50300;
    public static readonly BANK_SEARCH_TAB_INDEX = Bank.TOTAL_BANK_TABS - 1;
    public static readonly INVENTORY_INTERFACE_ID = 5064;
    public static readonly MAIN_INTERFACE_ID = 12;
    public static readonly SIDE_INTERFACE_ID = 15;
    public static readonly DEPOSIT_BOX_INTERFACE_ID = 192;
    /** The tab buttons: slot 10 is "all items", slots 11-19 are tabs 1-9. */
    public static readonly TABS_CHILD = 10;
    public static readonly TAB_BUTTON_SLOT_OFFSET = 10;
    /** bankmain:search, which starts the client's own bank search in the chatbox. */
    public static readonly SEARCH_CHILD = 42;
    /** bankmain:items slots 1419-1427: the tab headings shown in the all-items view (tabs 1-9). */
    public static readonly TAB_HEADING_FIRST_SLOT = 1419;
    public static readonly TAB_HEADING_LAST_SLOT = 1427;
    /** varc 5's mode while the bank search is typed in the chatbox. */
    public static readonly SEARCH_INPUT_MODE = 11;
    /** meslayer_close: closes the chatbox input, if it is in the given mode (or none is open). */
    private static readonly MESLAYER_CLOSE_SCRIPT = 101;
    /** bank_viewcontainer / bank_viewcontainer_obj: which item's contents the bank side shows (a rune pouch's, ...). */
    public static readonly VIEW_CONTAINER_VARBIT = 9727;
    public static readonly VIEW_CONTAINER_OBJ_VARP = 4385;
    /**
     * Custom event for an op on an inventory item in the bank side panel, before it deposits:
     * `{ player, item, slot, op, option, handled }`. A plugin sets `handled` for an item whose
     * own bank ops (a rune pouch's View or Empty) are not deposits.
     */
    public static readonly INVENTORY_OP_EVENT = "bank:inventory-op";
    /**
     * Custom event for an op on a banked item, before it withdraws:
     * `{ player, item, tab, slot, op, option, handled }`. A plugin sets `handled` for an op that
     * is not a withdrawal (op 9, Configure-Charges, on items with cache param 2257).
     */
    public static readonly ITEM_OP_EVENT = "bank:item-op";
    /** `{ player, items }`: new inventory item instances after a successful withdrawal, before refresh. */
    public static readonly WITHDRAWN_ITEMS_EVENT = "bank:withdrawn-items";
    /** `{ player }` after the open bank redraws its items and the side panel's inventory. */
    public static readonly REFRESHED_EVENT = "bank:refreshed";
    public static readonly PLACEHOLDER_IDENTITY_EVENT = "bank:placeholder-identity";

    /**
     * Whether the player owns any of `itemIds` in their inventory, worn equipment or bank: the
     * bank tabs only (the search tab repeats them), and a placeholder (its id at amount 0) owns
     * nothing. Other storage (a looting bag, the POH, group storage) is not looked at.
     */
    public static owns(player: Player, itemIds: number | readonly number[]): boolean {
        const ids = (typeof itemIds === "number" ? [itemIds] : [...itemIds]).filter((id) => Number.isInteger(id) && id >= 0);
        if (!ids.length) return false;
        const held = (container: ItemContainer | null | undefined) => !!container && ids.some((id) => container.getAmount(id) > 0);
        if (held(player.getInventory()) || held(player.getEquipment())) return true;
        const banks = player.getBanks();
        for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
            if (tab !== Bank.BANK_SEARCH_TAB_INDEX && held(banks[tab])) return true;
        }
        return false;
    }

    public static placeholderIdentity(itemId: number): { placeholderId: number; itemIds: number[] } | null {
        if (!Number.isInteger(itemId) || itemId < 0) return null;
        const event = { itemId, placeholderId: -1, itemIds: [] as number[] };
        getPluginManager().emitCustomEvent(Bank.PLACEHOLDER_IDENTITY_EVENT, event);
        if (!Number.isInteger(event.placeholderId) || event.placeholderId < 0) return null;
        const ids = [...new Set([event.itemId, event.placeholderId, ...(Array.isArray(event.itemIds) ? event.itemIds : [])])]
            .filter((id) => Number.isInteger(id) && id >= 0);
        return { placeholderId: event.placeholderId, itemIds: ids };
    }

    public static placeholderFamily(itemId: number): number[] {
        return Bank.placeholderIdentity(itemId)?.itemIds ?? [itemId];
    }

    public static sharesPlaceholder(a: number, b: number): boolean {
        if (a === b) return true;
        if (a < 0 || b < 0) return false;
        return Bank.placeholderFamily(a).includes(b);
    }

    public static placeholderBankId(itemId: number): number {
        if (!Number.isInteger(itemId) || itemId < 0) return -1;
        if (ItemDefinition.forId(itemId).getPlaceholderId() >= 0) return itemId;
        const identity = Bank.placeholderIdentity(itemId);
        if (!identity) return -1;
        return ItemDefinition.forId(identity.placeholderId).getPlaceholderId() >= 0 ? identity.placeholderId : -1;
    }

    /**
     * Whether a bank tab already holds the placeholder `itemId` would leave. A bank keeps one per
     * family, whichever form left it; an item with a placeholder of its own and no family leaves one
     * per stack (two abyssal tentacles with different charges leave two). The search tab only repeats
     * the others.
     */
    public static hasPlaceholder(player: Player, itemId: number): boolean {
        if (!Bank.placeholderIdentity(itemId)) return false;
        const bankId = Bank.placeholderBankId(itemId);
        if (bankId < 0) return false;
        for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
            if (tab === Bank.BANK_SEARCH_TAB_INDEX) continue;
            if (player.getBank(tab)?.getItems().some((held) => held != null && held.getId() >= 0
                && held.getAmount() === 0 && Bank.placeholderBankId(held.getId()) === bankId)) return true;
        }
        return false;
    }

    /** Ends the client's bank search, as OSRS does on closing the bank or picking a tab. */
    public static closeSearch(player: Player): void {
        player.getPacketSender().sendClientScript(Bank.MESLAYER_CLOSE_SCRIPT, Bank.SEARCH_INPUT_MODE);
    }
    public static readonly ITEMS_CHILD = 12;
    public static readonly SIDE_ITEMS_CHILD = 3;
    /**
     * bankside:wornops, the "Show worn items" view of the backpack (inv 93): the cache's bankside_build draws it from
     * the inventory and bankside_worn_drawitem gives each item its own Wear/Wield as op 1, Deposit as op 9 and
     * Examine as op 10, so gear can be put on without closing the bank (Wiki: Bank).
     */
    public static readonly SIDE_WORN_CHILD = 4;
    /** Its slots as live enables them (rsprox, rev 241): ops 1, 9 and 10, DEPTH1 and DRAGTARGET. */
    public static readonly SIDE_WORN_FLAGS = (1 << 1) | (1 << 9) | (1 << 10) | (1 << 17) | (1 << 20);
    /** bankmain buttons (rev 241 component ids, named by the cache's gamevals). */
    public static readonly FRAME_CHILD = 2; // bankmain:frame (its close button)
    public static readonly SWAP_INSERT_CHILD = 23; // bankmain:swap_insert
    public static readonly NOTE_CHILD = 25; // bankmain:note
    /** bankmain:quantity1, quantity5, quantity10, quantityx, quantityall. */
    public static readonly QUANTITY_CHILDREN = [29, 31, 33, 35, 37];
    /** bank_quantity_type (varbit 6590) for X, the index of bankmain:quantityx above. */
    public static readonly QUANTITY_X_MODE = 3;
    /** bank_requestedquantity: the remembered X amount. */
    public static readonly REQUESTED_QUANTITY_VARBIT = 3960;
    public static readonly PLACEHOLDER_CHILD = 40; // bankmain:placeholder
    public static readonly DEPOSIT_CONTAINERS_CHILD = 45; // bankmain:depositcontainers
    public static readonly DEPOSIT_INVENTORY_CHILD = 47; // bankmain:depositinv
    public static readonly DEPOSIT_WORN_CHILD = 49; // bankmain:depositworn
    /**
     * bankmain:wornslot0..wornslot13 (12:68-78), the worn-equipment panel, in enum 2777's slot order. The cache's
     * wear_updateslot (script 546) gives each op 1 Remove (ClientConnection's equipment route), op 2 Bank and
     * op 10 Examine (rsprox_transcripts/239/04254.txt: op 10 answers with examine_item).
     */
    public static readonly WORN_SLOT_FIRST_CHILD = 68;
    public static readonly WORN_SLOT_LAST_CHILD = 78;
    public static readonly WORN_SLOT_BANK_OP = 2;
    public static readonly WORN_SLOT_EXAMINE_OP = 10;
    /** bankmain:incinerator_target (0x36), the drop target: dropping a bank stack on it burns nothing; the client then shows incinerator_confirm. */
    public static readonly INCINERATOR_CHILD = 54;
    /**
     * bankmain:incinerator_confirm (0x37): the client shows it itself once a stack is dropped on the
     * incinerator, and its op 1 (sub = display slot + 1, obj = the stack) is the confirmation. Live
     * (rsprox_transcripts/232/03219.txt ticks 12202 and 12218): the drag gets no reply, the confirm
     * click empties the slot. The bank opens it for subs 1-1410 (rev 243, 243/923846.txt line 3028).
     */
    public static readonly INCINERATOR_CONFIRM_CHILD = 55;
    /** `{ player, item, tab, slot, handled }`: a bank stack confirmed on the incinerator. */
    public static readonly INCINERATE_EVENT = "bank:incinerate";
    /** Drops on the empty space after tab N's items report item-grid slot 1428 + N. */
    public static readonly TAB_DROP_SLOT_OFFSET = 1410 + 9 * 2;
    /**
     * bankmain:items slots 0-1409, as captured (rsprox, rev 239): OP1-OP10 (bits 1-10), DEPTH2,
     * DRAGTARGET and TARGET. No pause button (bit 0): with it, an empty slot offered "Continue".
     */
    public static readonly ITEM_SLOT_FLAGS = 0x7fe | (2 << 17) | (1 << 20) | (1 << 21);
    /** The same slots' ops, as IF_SETEVENTS_V2 sends them: OP1-OP11, op 11 being Examine. */
    public static readonly ITEM_SLOT_OPS = 0x7ff;
    /** Ops 1-10, drag depth 1, drop target. */
    public static readonly TAB_BUTTON_FLAGS = 0x7fe | (1 << 17) | (1 << 20);
    public static readonly EXAMINE_OP = 11;
    /** Cache scripts 172 and 297 set op 9 from the shared bank inventory option script 2576. */
    public static readonly SIDE_ITEM_OP = 9;
    /**
     * if2: one bit per inventory slot whose op 9 is its equip op. Cache script 2576 labels op 9
     * from it while bank_hidesideops (10079) is off: oc_iop(obj, param 148), whose default is 2
     * (Wield/Wear; a slayer ring sets 1, its Wear). if3 (263) gives op 1 instead (Eat/Drink).
     */
    public static readonly SIDE_WEAR_OPS_VARP = 262;
    public static readonly SIDE_CONSUME_OPS_VARP = 263;
    private static readonly HIDE_SIDE_OPS_VARBIT = 10079; // bank_hidesideops

    constructor(public player: Player) {
        super(player, Bank.INITIAL_TAB_SLOTS);
    }

    /** The player's bank space, in slots; placeholders take a slot as items do. */
    public static getCapacity(player: Player): number {
        const event = { player, capacity: Bank.MAX_SLOTS };
        getPluginManager().emitCustomEvent(Bank.CAPACITY_EVENT, event);
        const capacity = Math.floor(Number(event.capacity));
        return Number.isFinite(capacity) ? Math.max(0, Math.min(Bank.MAX_SLOTS, capacity)) : Bank.MAX_SLOTS;
    }

    /**
     * Slots in use across the tabs (not the search results): placeholders take a slot as items do, and
     * so do the gaps the open bank shows (see shownSlots). Gaps only exist in the open bank: the next
     * opening closes any left once it is closed, so until then they hold no space.
     */
    public static usedSlots(player: Player): number {
        const open = Bank.isOpen(player);
        let used = 0;
        for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
            if (tab === Bank.BANK_SEARCH_TAB_INDEX) continue;
            const bank = player.getBank(tab);
            used += open ? bank.shownSlots() : bank.getValidItems().length;
        }
        return used;
    }

    /** Slots the player's bank space has left. */
    public static freeSlots(player: Player): number {
        return Math.max(0, Bank.getCapacity(player) - Bank.usedSlots(player));
    }

    /**
     * Runs `action` with the capacity lifted: items that move between tabs already have a slot,
     * and a saved bank loads whole even if it holds more than the player's space.
     */
    public static withoutLimit<T>(player: Player, action: () => T): T {
        const nested = Bank.unlimited.has(player);
        Bank.unlimited.add(player);
        try {
            return action();
        } finally {
            if (!nested) Bank.unlimited.delete(player);
        }
    }

    /** Slots the player's space still allows, or Infinity where the capacity doesn't apply. */
    private roomLeft(): number {
        const player = this.getPlayer();
        if (player == null || Bank.unlimited.has(player) || player.getBank(Bank.BANK_SEARCH_TAB_INDEX) === this) {
            return Infinity;
        }
        return Bank.freeSlots(player);
    }

    /** An empty slot in this tab, growing it if every slot is taken; -1 once it is MAX_SLOTS long. */
    public freeSlot(): number {
        const slot = super.getEmptySlot();
        if (slot >= 0 || this.items.length >= Bank.MAX_SLOTS) return slot;
        this.items.push(new Item(-1, 0));
        return this.items.length - 1;
    }

    /** A gap in this tab, or a new slot while the player's space allows one. */
    public getEmptySlot(): number {
        return this.roomLeft() > 0 ? this.freeSlot() : this.gaps()[0] ?? -1;
    }

    public getFreeSlots(): number {
        return Math.min(super.getFreeSlots() + Bank.MAX_SLOTS - this.items.length, this.roomLeft() + this.gaps().length);
    }

    /**
     * The empty slots this tab still shows. Only the open bank has them: once it is closed a gap holds no
     * space (see usedSlots), so it is no extra room either.
     */
    private gaps(): number[] {
        const player = this.getPlayer();
        if (player == null || !Bank.isOpen(player)) return [];
        const gaps: number[] = [];
        const shown = this.shownSlots();
        for (let slot = 0; slot < shown; slot++) if ((this.items[slot]?.getId() ?? -1) < 0) gaps.push(slot);
        return gaps;
    }

    /** A full bank accepts reserved placeholders or live stacks with matching metadata. */
    public canTake(item: Item): boolean {
        if (this.getFreeSlots() > 0) return true;
        const id = ItemDefinition.unnotedId(item.getId());
        const meta = JSON.stringify(item.clone().toPlainForm().getMeta() ?? null);
        return this.items.some((held) => held != null && (
            (held.getId() === id && (held.getAmount() === 0 || JSON.stringify(held.getMeta() ?? null) === meta))
            || (held.getAmount() === 0 && Bank.sharesPlaceholder(held.getId(), id))));
    }

    /** Whichever way it comes in, a fresh item is banked as its plain form. */
    public add(item: Item, refresh: boolean = true): ItemContainer {
        return super.add(item.toPlainForm(), refresh);
    }

    public getAddableAmount(item: Item): number {
        return super.getAddableAmount(item.clone().toPlainForm());
    }

    public isEmpty(): boolean {
        return this.items.every((item) => item == null || item.getId() < 0);
    }

    /**
     * The slots this tab shows: up to its last item. A stack withdrawn whole with placeholders off
     * leaves its slot empty, and that gap stays in the tab (a deposit can fill it) until the bank is
     * opened again; an empty slot after the last item ends the tab instead.
     */
    public shownSlots(): number {
        for (let slot = this.items.length - 1; slot >= 0; slot--) {
            const item = this.items[slot];
            if (item != null && item.getId() >= 0) return slot + 1;
        }
        return 0;
    }

    /** Takes `slot` out of the tab: the items after it move up one, gaps included. */
    public removeSlot(slot: number): Bank {
        this.items.splice(slot, 1);
        this.items.push(new Item(-1, 0));
        return this;
    }

    /** Moves the empty slots to the end, keeping the items' order (placeholders stay). */
    public sortItems(): Bank {
        const filled = this.items.filter((item) => item != null && item.getId() >= 0);
        const empty = this.items.filter((item) => item != null && item.getId() < 0);
        const sorted = [...filled, ...empty];
        // In place, as callers may hold this tab's item array.
        for (let slot = 0; slot < this.items.length; slot++) this.items[slot] = sorted[slot] ?? new Item(-1, 0);
        return this;
    }

    public static isOpen(player: Player): boolean {
        return player.getStatus() === PlayerStatus.BANKING &&
            player.getInterfaceId() === Bank.MAIN_INTERFACE_ID;
    }

    public static withdraw(player: Player, item: number, slot: number, amount: number, fromBankTab: number) {
        if (Bank.isOpen(player)) {

            // The client names the exact tab and slot; a search result can come
            // from any tab.
            const itemTab = player.isSearchingBank() ? Bank.getTabForItem(player, item) : fromBankTab;

            // Make sure we're only withdrawing what we have.
            let maxAmount = player.getBank(itemTab).getAmount(item);
            if (amount === -1 || amount > maxAmount) {
                amount = maxAmount;
            }

            if (player.isSearchingBank()) {
                if (!player.getBank(itemTab).contains(item) || !player.getBank(Bank.BANK_SEARCH_TAB_INDEX).contains(item)
                        || amount <= 0) {
                    return;
                }
                if (fromBankTab !== Bank.BANK_SEARCH_TAB_INDEX) {
                    return;
                }

                slot = player.getBank(itemTab).getSlotForItemId(item);
                // The aggregate count can include other charge/metadata states.
                // Only clone the amount held by this exact source stack.
                amount = Math.min(amount, player.getBank(itemTab).getItems()[slot].getAmount());

                player.getBank(itemTab).switchsItem(
                    player.getInventory(),
                    player.getBank(itemTab).getItems()[slot].clone().setAmount(amount),
                    slot,
                    false,
                    false
                );

                if (slot === 0) {
                    Bank.reconfigureTabs(player);
                }

                player.getBank(Bank.BANK_SEARCH_TAB_INDEX).refreshItems();

            } else {

                // Make sure the item is in the slot we've found.
                const stack = player.getBank(itemTab).getItems()[slot];
                if (!stack || stack.getId() !== item) {
                    return;
                }

                // Another stack of the same item (different metadata) may share
                // the tab, so take no more than this one holds.
                amount = Math.min(amount, stack.getAmount());

                // Release a placeholder; a stack that still holds items stays.
                if (amount <= 0) {
                    Bank.releasePlaceholder(player, itemTab, slot);
                    return;
                }

                // Perform the switch.
                player.getBank(itemTab).switchsItem(
                    player.getInventory(),
                    player.getBank(itemTab).getItems()[slot].clone().setAmount(amount),
                    slot,
                    false,
                    false
                );

                // Update all tabs if we removed an item from the first item slot.
                if (slot === 0) {
                    Bank.reconfigureTabs(player);
                }

                // Refresh items in our current tab.
                player.getBank(player.getCurrentBankTab()).refreshItems();

            }

            Sounds.sendSound(player, Sound.PICK_UP_ITEM);

            // Refresh inventory.
            player.getInventory().refreshItems();
        }
    }

    public static deposits(player: Player, item: number, slot: number, amount: number) {
        this.deposit(player, item, slot, amount, false);
    }

    /**
     * Deposits an item to the bank.
     *
     * @param player
     * @param item
     * @param slot
     * @param amount
     */

    public static deposit(player: Player, item: number, slot: number, amount: number, ignore: boolean) {
        if (ignore || Bank.isOpen(player)) {
            const inventoryItem = player.getInventory().getItems()[slot];
            if (!inventoryItem || inventoryItem.getId() !== item) {
                return;
            }

            if (getPluginManager().emitCanBankItem(player, inventoryItem) === false) {
                return;
            }

            if (amount === -1 || amount > player.getInventory().getAmount(item)) {
                amount = player.getInventory().getAmount(item);
            }

            if (amount <= 0) {
                return;
            }

            Bank.depositFromSlots(player, slot, amount);
            if (!player.isSearchingBank()) {
                player.getBank(player.getCurrentBankTab()).refreshItems();
            }
            if (player.isSearchingBank()) {
                player.getBank(this.BANK_SEARCH_TAB_INDEX).refreshItems();
            }

            Sounds.sendSound(player, Sound.DROP_ITEM);

            // Refresh inventory
            player.getInventory().refreshItems();
        }
    }

    private static matchingSlot(bank: Bank, item: Item): number {
        const meta = JSON.stringify(item.getMeta() ?? null);
        return bank.getItems().findIndex(held => held.getId() === item.getId() && held.getAmount() > 0
            && JSON.stringify(held.getMeta() ?? null) === meta);
    }

    private static findStack(player: Player, item: Item): { tab: number; slot: number } | undefined {
        for (let tab = 0; tab < Bank.BANK_SEARCH_TAB_INDEX; tab++) {
            const slot = Bank.matchingSlot(player.getBank(tab), item);
            if (slot >= 0) return { tab, slot };
        }
        return undefined;
    }

    /** Match the stack as it will be banked before using a reservation or the usual tab. */
    private static depositBank(player: Player, item: Item, fallback?: Bank): Bank {
        const plain = item.clone().setId(ItemDefinition.unnotedId(item.getId())).toPlainForm();
        const stack = Bank.findStack(player, plain);
        if (stack) return player.getBank(stack.tab);
        const family = Bank.placeholderFamily(plain.getId());
        for (let tab = 0; tab < Bank.BANK_SEARCH_TAB_INDEX; tab++) {
            const bank = player.getBank(tab);
            if (bank.getItems().some(held => held.getAmount() === 0 && family.includes(held.getId()))) return bank;
        }
        return fallback ?? player.getBank(Bank.getTabForItem(player, plain.getId()));
    }

    /**
     * Moves up to `amount` of the inventory item in `slot` into the bank, each
     * item as itself so it keeps its metadata (charges, contents). A stack
     * moves from the clicked slot only. Unstackable items go from the first
     * (top-left) bankable slot holding the same item onward, wherever the
     * click landed, as in OSRS; a dragged item (`dragTarget`) starts at
     * the slot it was dragged from.
     */
    private static depositFromSlots(player: Player, slot: number, amount: number, dragTarget?: Bank) {
        const inventory = player.getInventory();
        const clicked = inventory.getItems()[slot];
        if (clicked.getDefinition().isStackable()) {
            inventory.switchItem(Bank.depositBank(player, clicked, dragTarget),
                clicked.clone().setAmount(Math.min(amount, clicked.getAmount())), false, slot, false);
            return;
        }
        const id = clicked.getId();
        const indexes = inventory.getItems().map((_, index) => index);
        const slots = dragTarget ? [slot, ...indexes.filter((index) => index !== slot)] : indexes;
        let moved = 0;
        for (const index of slots) {
            if (moved >= amount) break;
            const item = inventory.getItems()[index];
            if (item.getId() !== id || getPluginManager().emitCanBankItem(player, item) === false) continue;
            inventory.switchItem(Bank.depositBank(player, item, dragTarget), item.clone(), false, index, false);
            moved++;
        }
    }

    public static search(player: Player, syntax: string) {
        if (Bank.isOpen(player)) {

            // Set search fields
            player.setSearchSyntax(syntax);
            player.setSearchingBank(true);

            // Clear search bank tab
            player.getBank(this.BANK_SEARCH_TAB_INDEX).resetItems();

            // Refill search bank tab
            for (let i = 0; i < this.TOTAL_BANK_TABS; i++) {
                if (i === this.BANK_SEARCH_TAB_INDEX) {
                    continue;
                }
                const b = player.getBank(i);
                if (b !== null) {
                    b.sortItems();
                    for (let item of b.getValidItems()) {
                        if (item.getAmount() > 0) {
                            this.addToBankSearch(player, item.clone(), false);
                        }
                    }
                }
            }

            player.setCurrentBankTab(0);

            // Open the search bank tab
            player.getBank(this.BANK_SEARCH_TAB_INDEX).open();
        }
    }

    public static exitSearch(player: Player, openBank: boolean) {
        if (Bank.isOpen(player)) {

            // Set search fields
            player.setSearchSyntax("");
            player.setSearchingBank(false);

            // Clear search bank tab
            player.getBank(this.BANK_SEARCH_TAB_INDEX).resetItems();

            // Open last tab we had
            if (player.getCurrentBankTab() === this.BANK_SEARCH_TAB_INDEX) {
                player.setCurrentBankTab(0);
            }

            if (openBank) {
                player.getBank(player.getCurrentBankTab()).open();
            }
        }
    }

    public static addToBankSearch(player: Player, item: Item, refresh: boolean) {

        if (player.getBank(this.BANK_SEARCH_TAB_INDEX).getFreeSlots() === 0) {
            return;
        }

        if (item.getDefinition().getName().toLowerCase().includes(player.getSearchSyntax())) {
            player.getBank(this.BANK_SEARCH_TAB_INDEX).add(item, refresh);
        }
    }

    /**
     * The bank in the order the client lays it out: tabs 1-9, then the main
     * tab. The cache scripts find each tab's range from the tab-size varbits
     * (4171-4179), so this order must match them. Placeholders are included, and so are the empty
     * slots a tab still shows (see shownSlots), as items with id -1.
     */
    public static layout(player: Player): Array<{ tab: number; slot: number; item: Item }> {
        const entries: Array<{ tab: number; slot: number; item: Item }> = [];
        for (const tab of [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]) {
            const bank = player.getBank(tab);
            const items = bank.getItems();
            const shown = bank.shownSlots();
            for (let slot = 0; slot < shown; slot++) {
                entries.push({ tab, slot, item: items[slot] ?? new Item(-1, 0) });
            }
        }
        return entries;
    }

    /** The item the client shows: a placeholder shows its faded cache placeholder. */
    public static displayItemId(item: Item): number {
        if (item.getId() < 0) return -1;
        if (item.getAmount() > 0) return item.getId();
        const placeholderId = item.getDefinition().getPlaceholderId();
        if (placeholderId >= 0) return placeholderId;
        const bankId = Bank.placeholderBankId(item.getId());
        const familyPlaceholder = bankId >= 0 ? ItemDefinition.forId(bankId).getPlaceholderId() : -1;
        return familyPlaceholder >= 0 ? familyPlaceholder : item.getId();
    }

    /** Removes the placeholder in `slot` of `tab`. */
    public static releasePlaceholder(player: Player, tab: number, slot: number): void {
        const item = player.getBank(tab).getItems()[slot];
        if (!item || item.getId() < 0 || item.getAmount() !== 0) return;
        item.setId(-1);
        item.setMeta(null);
        player.getBank(tab).refreshItems();
    }

    public static viewTab(player: Player, tab: number): void {
        if (tab > Bank.getTabCount(player)) {
            player.sendMessage(NEW_TAB_MESSAGE);
            return;
        }
        player.setCurrentBankTab(tab);
        // The client tracks the tab it is viewing itself (its tab buttons set
        // BANK_CURRENTTAB locally); tell it only when we change the tab for it.
        player.getPacketSender().sendVarbit(4150, tab);
        player.getBank(tab).refreshItems();
    }

    /**
     * Moves every item in `tab` (placeholders included) into the main tab. Each keeps its own slot, as a
     * dragged item does (bank fillers stay one per slot); an item whose placeholder is in the main tab fills it.
     */
    public static collapseTab(player: Player, tab: number): void {
        if (tab <= 0 || tab > Bank.getTabCount(player)) return;
        const items = player.getBank(tab).getValidItems();
        if (Bank.withoutLimit(player, () => player.getBank(0).getFreeSlots()) < items.length) {
            player.sendMessage("You don't have enough free slots in your main tab to do that.");
            return;
        }
        // Gaps left by released placeholders are closed first, so the items join after the last one.
        const main = player.getBank(0).sortItems();
        Bank.withoutLimit(player, () => {
            for (const item of items) {
                if (Bank.hasPlaceholderFor(main, item)) main.add(item.clone(), false);
                else main.setItem(Bank.endSlot(main), item.clone());
            }
        });
        player.getBank(tab).resetItems();
        if (player.getCurrentBankTab() === tab) {
            player.setCurrentBankTab(0);
            player.getPacketSender().sendVarbit(4150, 0);
        }
        player.getBank(0).refreshItems();
        GameConstants.PLAYER_PERSISTENCE.requestSave(player, "bank-tab-collapse");
    }

    /** Whether `bank` holds a placeholder that `item` (a real stack) would fill. */
    private static hasPlaceholderFor(bank: Bank, item: Item): boolean {
        return item.getAmount() > 0 && bank.getItems().some((held) => held != null && held.getId() >= 0
            && held.getAmount() === 0 && Bank.sharesPlaceholder(held.getId(), item.getId()));
    }

    /** Removes the placeholders in `tab`, or in every tab for "all items" (0). */
    public static releasePlaceholders(player: Player, tab: number): void {
        const tabs = tab === 0 ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] : [tab];
        for (const index of tabs) {
            for (const item of player.getBank(index).getItems()) {
                if (item != null && item.getId() >= 0 && item.getAmount() === 0) {
                    item.setId(-1);
                    item.setMeta(null);
                }
            }
            player.getBank(index).sortItems();
        }
        player.getBank(0).refreshItems();
        GameConstants.PLAYER_PERSISTENCE.requestSave(player, "bank-placeholder-clear");
    }

    /**
     * Handles a drag (IF_BUTTOND) within the bank or its inventory panel.
     * Returns false for drags the bank doesn't own.
     */
    public static handleDrag(player: Player, drag: BankDragPacket): boolean {
        return Bank.abortingPrompt(player, () => Bank.dragBankWidget(player, drag));
    }

    private static dragBankWidget(player: Player, drag: BankDragPacket): boolean {
        const sourceGroup = drag.sourceWidgetId >>> 16, sourceChild = drag.sourceWidgetId & 0xffff;
        const targetGroup = drag.targetWidgetId >>> 16, targetChild = drag.targetWidgetId & 0xffff;
        const fromBank = sourceGroup === Bank.MAIN_INTERFACE_ID && sourceChild === Bank.ITEMS_CHILD;
        const fromInventory = sourceGroup === Bank.SIDE_INTERFACE_ID && sourceChild === Bank.SIDE_ITEMS_CHILD;
        const fromTab = sourceGroup === Bank.MAIN_INTERFACE_ID && sourceChild === Bank.TABS_CHILD;
        if (!(fromBank || fromInventory || fromTab) || !Bank.isOpen(player)) return false;

        if (fromTab) {
            const from = drag.sourceSlot - Bank.TAB_BUTTON_SLOT_OFFSET;
            const to = drag.targetSlot - Bank.TAB_BUTTON_SLOT_OFFSET;
            const count = Bank.getTabCount(player);
            // Cache script 512 accepts populated custom tabs only, not the main or new-tab slots.
            if (targetGroup !== Bank.MAIN_INTERFACE_ID || targetChild !== Bank.TABS_CHILD
                || !Number.isInteger(from) || !Number.isInteger(to)
                || from < 1 || to < 1 || from > count || to > count || from === to) return true;
            const source = player.getBank(from);
            player.setBank(from, player.getBank(to));
            player.setBank(to, source);
            const viewed = player.getCurrentBankTab();
            if (viewed === from || viewed === to) Bank.viewTab(player, viewed === from ? to : from);
            else player.getBank(0).refreshItems();
            GameConstants.PLAYER_PERSISTENCE.requestSave(player, "bank-tab-reorder");
            return true;
        }

        let tab: number | undefined;
        if (targetGroup === Bank.MAIN_INTERFACE_ID && targetChild === Bank.TABS_CHILD) {
            tab = drag.targetSlot - Bank.TAB_BUTTON_SLOT_OFFSET;
        } else if (targetGroup === Bank.MAIN_INTERFACE_ID && targetChild === Bank.ITEMS_CHILD
            && drag.targetSlot >= Bank.TAB_DROP_SLOT_OFFSET) {
            tab = drag.targetSlot - Bank.TAB_DROP_SLOT_OFFSET;
        }
        if (tab !== undefined && (tab < 0 || tab > 9)) return true;

        if (targetGroup === Bank.MAIN_INTERFACE_ID && targetChild === Bank.INCINERATOR_CHILD) {
            // Live, the drop only shows the client's own confirm button (INCINERATOR_CONFIRM_CHILD):
            // nothing burns until that is clicked. A dragged inventory item must not fall through to
            // the deposit branch and disappear into the bank instead.
            return true;
        }

        if (fromInventory && targetGroup === Bank.SIDE_INTERFACE_ID && targetChild === Bank.SIDE_ITEMS_CHILD) {
            const inventory = player.getInventory();
            // Both slots inside the backpack, as SwitchItemSlotPacketListener checks: the client's target is a
            // 16-bit slot, and a swap past capacity() left the item outside the inventory and an empty slot behind.
            const capacity = inventory.capacity();
            if (!Number.isInteger(drag.sourceSlot) || !Number.isInteger(drag.targetSlot)
                || drag.sourceSlot < 0 || drag.targetSlot < 0 || drag.sourceSlot >= capacity || drag.targetSlot >= capacity) return true;
            // Legacy slot-only requests omit the ID or use a negative/16-bit sentinel.
            if (drag.sourceItemId != null && drag.sourceItemId >= 0 && drag.sourceItemId !== 0xffff
                && inventory.getItems()[drag.sourceSlot]?.getId() !== drag.sourceItemId) return true;
            inventory.swap(drag.sourceSlot, drag.targetSlot).refreshItems();
        } else if (fromInventory && targetGroup === Bank.MAIN_INTERFACE_ID) {
            Bank.depositDragged(player, drag.sourceSlot, drag.sourceItemId, tab);
        } else if (fromBank && tab !== undefined) {
            Bank.moveToTab(player, drag.sourceSlot, drag.sourceItemId, tab);
        } else if (fromBank && targetGroup === Bank.MAIN_INTERFACE_ID && targetChild === Bank.ITEMS_CHILD) {
            Bank.moveItem(player, drag.sourceSlot, drag.sourceItemId, drag.targetSlot);
        }
        GameConstants.PLAYER_PERSISTENCE.requestSave(player, "container-reorder");
        return true;
    }

    /** Publishes the bank stack the incinerator's confirm button names, for DestroyItem to burn. */
    private static incinerate(player: Player, clientSlot: number, itemId: number): void {
        let entry: { tab: number; slot: number; item: Item } | undefined;
        if (player.isSearchingBank()) {
            // Search results are their own display list, not the bank layout: find the actual
            // stack whose identity the displayed result cloned. Aggregated/ambiguous results
            // stay unresolved rather than guessing a slot.
            const searched = player.getBank(Bank.BANK_SEARCH_TAB_INDEX).getItems()[clientSlot];
            if (!searched || searched.getId() !== itemId || searched.getAmount() <= 0) return;
            entry = Bank.layout(player).find(({ item }) => item.equals(searched));
        } else {
            entry = Bank.resolveDisplaySlot(player, clientSlot) ?? undefined;
            if (!entry || Bank.displayItemId(entry.item) !== itemId || entry.item.getAmount() <= 0) return;
        }
        if (!entry) return;
        getPluginManager().emitCustomEvent(Bank.INCINERATE_EVENT, {
            player,
            item: entry.item,
            tab: entry.tab,
            slot: entry.slot,
            handled: false,
        });
    }

    /** The slot after `bank`'s last item, where a moved item joins the tab; -1 if full. */
    public static endSlot(bank: Bank): number {
        const items = bank.getItems();
        let last = -1;
        items.forEach((item, slot) => {
            if (item != null && item.getId() >= 0) last = slot;
        });
        return last + 1 < bank.capacity() ? last + 1 : bank.freeSlot();
    }

    /** The tab a drop onto `tab` goes to: an existing tab, or one new tab after the last. */
    private static dropTab(player: Player, tab: number): number {
        return Math.min(tab, Bank.getTabCount(player) + 1);
    }

    /**
     * Deposits an inventory stack dropped on the bank. An item already in
     * the bank joins its stack; otherwise it goes to the tab it was dropped
     * on, or where a click would deposit it.
     */
    private static depositDragged(player: Player, slot: number, itemId: number, tab: number | undefined) {
        const item = player.getInventory().getItems()[slot];
        if (!item || item.getId() < 0 || item.getId() !== itemId) return;
        if (getPluginManager().emitCanBankItem(player, item) === false) return;
        const unnoted = ItemDefinition.unnotedId(itemId);
        let target = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].find((index) => player.getBank(index).contains(unnoted));
        if (target === undefined) {
            target = tab === undefined ? Bank.getTabForItem(player, itemId) : Bank.dropTab(player, tab);
        }
        Bank.depositFromSlots(player, slot, item.getDefinition().isStackable() ? item.getAmount() : 1, player.getBank(target));
        player.getBank(target).refreshItems();
        player.getInventory().refreshItems();
    }

    /** Moves the bank item at `clientSlot` to the end of `tab`, creating the tab if it's new. */
    private static moveToTab(player: Player, clientSlot: number, itemId: number, tab: number) {
        const entry = Bank.resolveDisplaySlot(player, clientSlot);
        if (!entry || Bank.displayItemId(entry.item) !== itemId) return;
        tab = Bank.dropTab(player, tab);
        if (tab === entry.tab) return;
        const target = player.getBank(tab);
        const slot = Bank.endSlot(target);
        if (slot < 0) {
            target.full();
            return;
        }
        target.setItem(slot, entry.item.clone());
        // A moved item leaves no gap behind.
        player.getBank(entry.tab).removeSlot(entry.slot).refreshItems();
    }

    /**
     * Moves the bank item at `fromClientSlot` onto the item at
     * `toClientSlot`, swapping or inserting by the player's setting. Across
     * tabs, a swap trades the two items' places (each takes the other's tab)
     * and an insert puts the dragged item into the other tab there.
     */
    private static moveItem(player: Player, fromClientSlot: number, itemId: number, toClientSlot: number) {
        const from = Bank.resolveDisplaySlot(player, fromClientSlot);
        const to = Bank.resolveDropSlot(player, toClientSlot);
        if (!from || !to || Bank.displayItemId(from.item) !== itemId || fromClientSlot === toClientSlot) return;
        const bank = player.getBank(to.tab);
        if (from.tab !== to.tab && !player.insertModeReturn()) {
            player.getBank(from.tab).setItem(from.slot, to.item);
            bank.setItem(to.slot, from.item);
            bank.refreshItems();
            return;
        }
        let fromSlot = from.slot;
        if (from.tab !== to.tab) {
            fromSlot = Bank.endSlot(bank);
            if (fromSlot < 0) {
                bank.full();
                return;
            }
            bank.setItem(fromSlot, from.item.clone());
            player.getBank(from.tab).removeSlot(from.slot);
        }
        Bank.rearrange(player, bank, fromSlot, to.slot);
        if (from.tab !== to.tab) {
            player.getBank(from.tab).refreshItems();
        }
    }

    /** The bank item at a display slot; an empty slot (a gap) resolves to nothing. */
    public static resolveDisplaySlot(player: Player, clientSlot: number): { tab: number; slot: number; item: Item } | null {
        const entry = Bank.resolveDropSlot(player, clientSlot);
        return entry != null && entry.item.getId() >= 0 ? entry : null;
    }

    /** The bank slot at a display slot, a gap included: where a dragged item can land. */
    public static resolveDropSlot(player: Player, clientSlot: number): { tab: number; slot: number; item: Item } | null {
        if (!Number.isInteger(clientSlot) || clientSlot < 0) return null;
        return Bank.layout(player)[clientSlot] ?? null;
    }

    public static actionAmount(
        kind: "withdraw" | "deposit",
        button: number,
        option: string | undefined,
        available: number,
        custom = 0,
        defaultMode = 0,
    ): number {
        const total = Math.max(0, Math.trunc(available));
        const named = option?.trim().toLowerCase();
        if (named) {
            if (named.endsWith("-all-but-1")) return Math.max(0, total - 1);
            if (named.endsWith("-1")) return Math.min(total, 1);
            if (named.endsWith("-5")) return Math.min(total, 5);
            if (named.endsWith("-10")) return Math.min(total, 10);
            if (named.endsWith("-all")) return total;
            if (named.endsWith("-x")) return Math.min(total, custom);
        }

        const defaultAmounts = [1, 5, 10, custom, total];
        if (kind === "withdraw") {
            if (button === 1) return Math.min(total, defaultAmounts[defaultMode] ?? 1);
            return Math.max(0, Math.min(total, ({ 2: 1, 3: 5, 4: 10, 5: custom, 6: custom, 7: total, 8: total - 1 } as Record<number, number>)[button] ?? 0));
        }
        if (button === 2) return Math.min(total, defaultAmounts[defaultMode] ?? 1);
        return Math.min(total, ({ 1: 1, 3: 1, 4: 5, 5: 10, 6: custom, 7: custom, 8: total } as Record<number, number>)[button] ?? 0);
    }

    /**
     * Whether an item op asks for the amount first: Withdraw-X (op 6) and Deposit-X (op 7), as
     * captured, or the default click in X mode before any amount was entered.
     */
    public static asksAmount(
        kind: "withdraw" | "deposit",
        button: number,
        option: string | undefined,
        custom = 0,
        defaultMode = 0,
    ): boolean {
        const named = option?.trim().toLowerCase();
        const xOp = named ? named.endsWith("-x") : button === (kind === "withdraw" ? 6 : 7);
        const defaultOp = button === (kind === "withdraw" ? 1 : 2);
        return xOp || (defaultOp && defaultMode === Bank.QUANTITY_X_MODE && custom <= 0);
    }

    /**
     * Capture: the "Enter amount:" chatbox prompt (meslayer_mode7). The answer becomes the
     * remembered X (bank_requestedquantity), then `then` runs with it in the same tick.
     */
    public static promptAmount(player: Player, then?: (amount: number) => void): void {
        player.setEnteredAmountAction({
            execute: (amount: number) => {
                if (!Bank.isOpen(player)) return;
                player.setBankCustomQuantity(amount);
                player.getPacketSender().sendVarbit(Bank.REQUESTED_QUANTITY_VARBIT, player.getBankCustomQuantity());
                then?.(player.getBankCustomQuantity());
            },
        });
        player.getPacketSender().sendEnterAmountPrompt("Enter amount:");
    }

    /** The if2 mask: the inventory slots holding something that can be worn. */
    public static sideWearOpsMask(player: Player): number {
        let mask = 0;
        player.getInventory().getItems().forEach((item, slot) => {
            if (item && item.getId() > 0 && ItemDefinition.forId(item.getId()).getEquipmentType().getSlot() >= 0) mask |= 1 << slot;
        });
        return mask;
    }

    /** Script 2576 takes the item's first inventory action for each enabled consumable slot. */
    private static sideConsumeOption(itemId: number): "Eat" | "Drink" | null {
        if (itemId <= 0) return null;
        const option = CacheDefinitions.getItem(itemId).inventoryActions[0];
        return option === "Eat" || option === "Drink" ? option : null;
    }

    private static sideConsumeOpsMask(player: Player): number {
        let mask = 0;
        player.getInventory().getItems().forEach((item, slot) => {
            if (item && Bank.sideConsumeOption(item.getId())) mask |= 1 << slot;
        });
        return mask;
    }

    /** Sent before the inventory snapshot, which rebuilds the bank or deposit box menu. */
    public static sendSideOps(player: Player): void {
        const interfaceId = player.getInterfaceId?.();
        const bankOpen = interfaceId === Bank.MAIN_INTERFACE_ID && Bank.isOpen(player);
        if (!bankOpen && interfaceId !== Bank.DEPOSIT_BOX_INTERFACE_ID) return;
        const sender = player.getPacketSender();
        sender.sendConfig(Bank.SIDE_WEAR_OPS_VARP, bankOpen ? Bank.sideWearOpsMask(player) : 0);
        sender.sendConfig(Bank.SIDE_CONSUME_OPS_VARP, Bank.sideConsumeOpsMask(player));
    }

    /** The caller has checked the open interface and the item in the clicked slot. */
    public static consumeFromSide(player: Player, itemId: number, slot: number): boolean {
        const option = Bank.sideConsumeOption(itemId);
        if (!option) return false;
        if (player.getPacketSender().getVarbit(Bank.HIDE_SIDE_OPS_VARBIT) !== 1) {
            const { ItemActionPacketListener } = require("../../../../net/packet/impl/ItemActionPacketListener") as
                typeof import("../../../../net/packet/impl/ItemActionPacketListener");
            ItemActionPacketListener.handleAction(player, Inventory.INTERFACE_ID, itemId, slot, 1, option, true);
        }
        return true;
    }

    /** Capture: the item moves to worn (synth_sound 2238) and the bank stays open. */
    private static equipFromSide(player: Player, itemId: number, slot: number): void {
        if (ItemDefinition.forId(itemId).getEquipmentType().getSlot() < 0) return;
        const { EquipPacketListener } = require("../../../../net/packet/impl/EquipPacketListener") as
            typeof import("../../../../net/packet/impl/EquipPacketListener");
        player.setAttribute(EquipPacketListener.PRESERVE_INTERFACE_ON_EQUIP_ATTRIBUTE, Bank.MAIN_INTERFACE_ID);
        EquipPacketListener.equip(player, itemId, slot, Inventory.INTERFACE_ID);
    }

    public static handleWidgetAction(player: Player, packet: BankWidgetPacket): boolean {
        return Bank.abortingPrompt(player, () => Bank.handleBankWidget(player, packet));
    }

    /**
     * Captures (rsprox_transcripts/235/00960.txt cycle 4244, a click; 237/04064.txt line 15732, a
     * drag): another bank op with the "Enter amount:" prompt still open runs, then the server aborts
     * the prompt. An op that asks for an amount again replaces it instead.
     */
    private static abortingPrompt(player: Player, op: () => boolean): boolean {
        const pending = player.getEnteredAmountAction?.();
        const handled = op();
        if (handled && pending && player.getEnteredAmountAction?.() === pending) {
            player.getPacketSender().abortInputPrompt();
        }
        return handled;
    }

    private static handleBankWidget(player: Player, packet: BankWidgetPacket): boolean {
        if (!Bank.isOpen(player)) return false;

        // Capture (bank search): picking a tab heading switches to that tab and ends the search.
        if (packet.groupId === Bank.MAIN_INTERFACE_ID && packet.childId === Bank.ITEMS_CHILD && packet.slot != null &&
            packet.slot >= Bank.TAB_HEADING_FIRST_SLOT && packet.slot <= Bank.TAB_HEADING_LAST_SLOT) {
            Bank.viewTab(player, packet.slot - Bank.TAB_HEADING_FIRST_SLOT + 1);
            Bank.closeSearch(player);
            return true;
        }

        if (packet.groupId === Bank.MAIN_INTERFACE_ID && packet.childId === Bank.ITEMS_CHILD && packet.slot != null) {
            const entry = Bank.resolveDisplaySlot(player, packet.slot);
            if (!entry || (packet.itemId != null && packet.itemId !== Bank.displayItemId(entry.item))) return true;
            if (packet.buttonNum === Bank.EXAMINE_OP) {
                examineItem(player, entry.item.getId(), entry.item.getAmount());
                return true;
            }
            if (entry.item.getAmount() === 0) {
                if (packet.buttonNum === 8 || packet.option?.trim().toLowerCase() === "release") {
                    Bank.releasePlaceholder(player, entry.tab, entry.slot);
                }
                return true;
            }
            const event = { player, item: entry.item, tab: entry.tab, slot: entry.slot, op: packet.buttonNum, option: packet.option, handled: false };
            getPluginManager().emitCustomEvent(Bank.ITEM_OP_EVENT, event);
            if (event.handled) return true;
            if (Bank.asksAmount("withdraw", packet.buttonNum, packet.option, player.getBankCustomQuantity(), player.getBankQuantityMode())) {
                const itemId = entry.item.getId();
                Bank.promptAmount(player, (amount) => {
                    // The bank may have changed while the prompt was open.
                    const item = player.getBank(entry.tab).getItems()[entry.slot];
                    if (item?.getId() === itemId && item.getAmount() > 0) Bank.withdraw(player, itemId, entry.slot, amount, entry.tab);
                });
                return true;
            }
            const amount = Bank.actionAmount(
                "withdraw", packet.buttonNum, packet.option, entry.item.getAmount(),
                player.getBankCustomQuantity(), player.getBankQuantityMode(),
            );
            if (amount > 0) Bank.withdraw(player, entry.item.getId(), entry.slot, amount, entry.tab);
            return true;
        }

        // The worn items view lists the backpack: its slot is the inventory slot.
        if (packet.groupId === Bank.SIDE_INTERFACE_ID && packet.childId === Bank.SIDE_WORN_CHILD && packet.slot != null) {
            const item = player.getInventory().getItems()[packet.slot];
            if (!item || item.getId() < 0 || (packet.itemId != null && packet.itemId !== item.getId())) return true;
            if (packet.buttonNum === 1) {
                Bank.equipFromSide(player, item.getId(), packet.slot);
            } else if (packet.buttonNum === 9) {
                Bank.deposits(player, item.getId(), packet.slot, item.getAmount());
            } else if (packet.buttonNum === 10) {
                examineItem(player, item.getId(), item.getAmount());
            }
            return true;
        }

        if (packet.groupId === Bank.SIDE_INTERFACE_ID &&
            (packet.childId === 3 || packet.childId >= 0x8000) && packet.slot != null) {
            const item = player.getInventory().getItems()[packet.slot];
            if (!item || item.getId() < 0 || (packet.itemId != null && packet.itemId !== item.getId())) return true;
            const event = { player, item, slot: packet.slot, op: packet.buttonNum, option: packet.option, handled: false };
            getPluginManager().emitCustomEvent(Bank.INVENTORY_OP_EVENT, event);
            if (event.handled) return true;
            if (packet.buttonNum === Bank.SIDE_ITEM_OP) {
                if (!Bank.consumeFromSide(player, item.getId(), packet.slot)) {
                    Bank.equipFromSide(player, item.getId(), packet.slot);
                }
                return true;
            }
            if (Bank.asksAmount("deposit", packet.buttonNum, packet.option, player.getBankCustomQuantity(), player.getBankQuantityMode())) {
                const itemId = item.getId();
                const slot = packet.slot;
                Bank.promptAmount(player, (amount) => {
                    if (player.getInventory().getItems()[slot]?.getId() === itemId) Bank.deposits(player, itemId, slot, amount);
                });
                return true;
            }
            const amount = Bank.actionAmount(
                "deposit", packet.buttonNum, packet.option, player.getInventory().getAmount(item.getId()),
                player.getBankCustomQuantity(), player.getBankQuantityMode(),
            );
            if (amount > 0) Bank.deposits(player, item.getId(), packet.slot, amount);
            return true;
        }

        if (packet.groupId === Bank.MAIN_INTERFACE_ID && packet.childId === Bank.TABS_CHILD && packet.slot != null) {
            const tab = packet.slot - Bank.TAB_BUTTON_SLOT_OFFSET;
            if (tab < 0 || tab > 9) return true;
            const option = packet.option?.trim().toLowerCase() ?? "";
            if (packet.buttonNum === 6 || option.includes("collapse")) Bank.collapseTab(player, tab);
            else if (packet.buttonNum === 7 || option.includes("placeholder")) Bank.releasePlaceholders(player, tab);
            else {
                Bank.viewTab(player, tab);
                Bank.closeSearch(player);
            }
            return true;
        }

        // Capture: Search switches to the main tab (the client runs the search itself).
        if (packet.groupId === Bank.MAIN_INTERFACE_ID && packet.childId === Bank.SEARCH_CHILD) {
            if (player.getCurrentBankTab() !== 0) Bank.viewTab(player, 0);
            // The search box the client just opened replaced the count prompt; an abort would close
            // it (script 138 closes meslayer mode 11). No recording shows Search under the prompt,
            // so its answer is only dropped here.
            player.setEnteredAmountAction(null);
            return true;
        }

        if (packet.groupId !== Bank.MAIN_INTERFACE_ID) return false;
        if (packet.childId === Bank.INCINERATOR_CONFIRM_CHILD) {
            const { slot, itemId } = packet;
            if (packet.buttonNum === 1 && slot != null && slot >= 1 && itemId != null) Bank.incinerate(player, slot - 1, itemId);
            return true;
        }
        if (packet.childId >= Bank.WORN_SLOT_FIRST_CHILD && packet.childId <= Bank.WORN_SLOT_LAST_CHILD) {
            Bank.wornSlotAction(player, packet.childId, packet.buttonNum);
            return true;
        }
        const sender = player.getPacketSender();
        if (packet.childId === Bank.FRAME_CHILD) sender.sendInterfaceRemoval();
        else if (packet.childId === Bank.SWAP_INSERT_CHILD) {
            player.setInsertMode(!player.insertModeReturn());
            sender.sendVarbit(3959, player.insertModeReturn() ? 1 : 0);
        } else if (packet.childId === Bank.NOTE_CHILD) {
            player.setNoteWithdrawal(!player.withdrawAsNote());
            sender.sendVarbit(3958, player.withdrawAsNote() ? 1 : 0);
        } else if (packet.childId === Bank.QUANTITY_CHILDREN[Bank.QUANTITY_X_MODE] && packet.buttonNum === 2) {
            // Capture: Set custom quantity only asks for the amount; nothing moves.
            Bank.promptAmount(player);
        } else if (Bank.QUANTITY_CHILDREN.includes(packet.childId)) {
            player.setBankQuantityMode(Bank.QUANTITY_CHILDREN.indexOf(packet.childId));
            sender.sendVarbit(6590, player.getBankQuantityMode());
        } else if (packet.childId === Bank.PLACEHOLDER_CHILD) {
            player.setPlaceholders(!player.isPlaceholders());
            sender.sendVarbit(3755, player.isPlaceholders() ? 1 : 0);
        } else if (packet.childId === Bank.DEPOSIT_CONTAINERS_CHILD) {
            getPluginManager().emitCustomEvent("bank:empty-containers", { player });
        } else if (packet.childId === Bank.DEPOSIT_INVENTORY_CHILD) Bank.depositItems(player, player.getInventory(), false);
        else if (packet.childId === Bank.DEPOSIT_WORN_CHILD) Bank.depositItems(player, player.getEquipment(), false);
        else return false;
        return true;
    }

    /** Op 2 banks just that worn item (as Deposit worn items does for all); op 10 examines it. */
    private static wornSlotAction(player: Player, childId: number, op: number): void {
        const { EquipPacketListener } = require("../../../../net/packet/impl/EquipPacketListener") as
            typeof import("../../../../net/packet/impl/EquipPacketListener");
        const slot = EquipPacketListener.resolveEquipmentSlot(Bank.MAIN_INTERFACE_ID, childId);
        const item = slot >= 0 ? player.getEquipment().getItems()[slot] : undefined;
        if (!item || item.getId() < 0 || item.getAmount() <= 0) return;
        if (op === Bank.WORN_SLOT_EXAMINE_OP) examineItem(player, item.getId(), item.getAmount());
        else if (op === Bank.WORN_SLOT_BANK_OP) Bank.depositItems(player, player.getEquipment(), false, slot);
    }

    /**
     * Removes an item from the bank search tab
     *
     * @param player
     * @param item
     */
    public static removeFromBankSearch(player: Player, item: Item, refresh: boolean) {

        if (item.getDefinition().isNoted()) {
            item.setId(item.getDefinition().unNote());
        }

        player.getBank(this.BANK_SEARCH_TAB_INDEX).deleteBoolean(item, refresh);
    }

    /**
     * Moves an item from one slot to another using the insert method. It will shift
     * all other items to the right.
     *
     * @param player
     * @param fromSlot
     * @param toSlot
     */
    public static rearrange(player: Player, bank: Bank, fromSlot: number, toSlot: number) {
        if (player.insertModeReturn()) {

            let tempFrom = fromSlot;

            for (let tempTo = toSlot; tempFrom !== tempTo; ) {
                if (tempFrom > tempTo) {
                    bank.swap(tempFrom, tempFrom - 1);
                    tempFrom--;
                } else if (tempFrom < tempTo) {
                    bank.swap(tempFrom, tempFrom + 1);
                    tempFrom++;
                }
            }

        } else {
            bank.swap(fromSlot, toSlot);
        }

        if (player.getCurrentBankTab() === 0 && !player.isSearchingBank()) {
            player.getBank(0).refreshItems();
        } else {
            bank.refreshItems();
        }

        // Update all tabs if we moved an item from/to the first item slot
        if (fromSlot === 0 || toSlot === 0) {
            Bank.reconfigureTabs(player);
        }
    }

    public static handleButton(player: Player, button: number, action: number): boolean {
        if (player.getInterfaceId() == 32500) {
            // Handle bank settings
            switch (button) {
            case 32503:
                Sounds.sendSound(player, Sound.CONTAINER_CLOSE);
                player.getPacketSender().sendInterfaceRemoval();
                break;
            case 32512:
                player.getBank(player.getCurrentBankTab()).open();
                break;
            case 32513:
                player.setPlaceholders(!player.isPlaceholders());
                player.getPacketSender().sendConfig(118, player.isPlaceholders() ? 1 : 0);
                player.sendMessage(
                        "Placeholders are now " + (player.isPlaceholders() ? "enabled" : "disabled") + ".");
                break;
            }
            return true;
        } else if (Bank.isOpen(player)) {
            if (player.getStatus() == PlayerStatus.BANKING) {
                let tab_select_start = 50070;
                for (let bankId = 0; bankId < this.TOTAL_BANK_TABS; bankId++) {
                    if (button == tab_select_start + (bankId * 4)) {

                        const searching = player.isSearchingBank();
                        if (searching) {
                            this.exitSearch(player, false);
                        }

                        // First, check if empty
                        let empty = bankId > 0 ? Bank.isEmpty(player.getBank(bankId)) : false;

                        if (action === 1) {
                            // Collapse tab!!!
                            if (bankId === 0) {
                                return true;
                            }
                            if (empty) {
                                return true;
                            }
                            // The same collapse as the tab menu: each stack moves to the main tab as it is.
                            Bank.collapseTab(player, bankId);
                        } else {
                            if (!empty || bankId === 0) {
                                player.setCurrentBankTab(bankId);
                                player.getBank(bankId).open();
                            } else {
                                player.sendMessage(NEW_TAB_MESSAGE);
                                if (searching) {
                                    player.getBank(player.getCurrentBankTab()).open();
                                }
                            }
                        }
                        return true;
                    }
                }

                switch (button) {
                    case 50013:
                        // Show menu
                        player.getPacketSender().sendInterfaceRemoval();
                        player.getPacketSender().sendInterface(32500);
                        break;
                    case 5386:
                        player.setNoteWithdrawal(true);
                        break;
                    case 5387:
                        player.setNoteWithdrawal(false);
                        break;
                    case 8130:
                        player.setInsertMode(false);
                        break;
                    case 8131:
                        player.setInsertMode(true);
                        break;
                    case 50004:
                        this.depositItems(player, player.getInventory(), false);
                        break;
                    case 50007:
                        this.depositItems(player, player.getEquipment(), false);
                        break;
                    case 5384:
                    case 50001:
                        Sounds.sendSound(player, Sound.CONTAINER_CLOSE);
                        player.getPacketSender().sendInterfaceRemoval();
                        break;
                    case 50010:
                        if (player.isSearchingBank()) {
                            this.exitSearch(player, true);
                            return true;
                        }
                        player.setEnteredSyntaxAction(new bankEntered((input) => {Bank.search(player, input)}));
                        player.getPacketSender().sendEnterInputPrompt("What do you wish to search for?");
                        break;
                }
            }
            return true;
        }
        return false;
    }
    /**
     * Banks [from]'s items, or only the one in [onlySlot] (a worn panel slot's Bank op). [emptyAll] is a
     * scripted deposit that must empty the container (Peer the Seer's spell): the player's deposit locks
     * don't apply to it.
     *
     * Live OSRS (rsprox captures, e.g. local 1002085 tick 20276, local 1002011 tick 19297): each worn item
     * banked plays its own equip sound, in slot order; banking the inventory plays no sound at all.
     */
    public static depositItems(player: Player, from: ItemContainer, ignoreReqs: boolean, onlySlot?: number, { emptyAll = false }: { emptyAll?: boolean } = {}) {
        if (!ignoreReqs) {
            if (!Bank.isOpen(player)) {
                return;
            }
        }
        const removedSounds: Sound[] = [];
        // What the container held as the deposit began: an item banked since is an emptied Item (id -1) in it.
        const deposit = onlySlot === undefined ? { items: from.getValidItems() } : undefined;
        for (let item of deposit?.items ?? from.getValidItems()) {
            const slot = from.getItems().indexOf(item);
            if (onlySlot !== undefined && slot !== onlySlot) continue;
            if (getPluginManager().emitCanBankItem(player, item, { container: from, slot, bulk: onlySlot === undefined, emptyAll, deposit }) === false) {
                continue;
            }
            // A worn item whose Remove is refused (a Giants' Foundry preform) cannot be banked off either.
            if (from instanceof Equipment && getPluginManager().emitCanUnequip(player, slot, item) === false) {
                continue;
            }
            // By slot: a delete by id would take a preset stack in a lower slot instead of this one.
            const id = item.getId();
            const amount = item.getAmount();
            const definition = item.getDefinition(); // switchItem empties the slot's Item in place
            from.switchItem(Bank.depositBank(player, item), item.clone(), false, slot, false);
            // A full bank (or a stack at its cap) refuses the move: only a worn item that actually left plays its sound.
            const left = from.getItems()[slot];
            const moved = !left || left.getId() !== id || left.getAmount() < amount;
            if (moved && from instanceof Equipment) removedSounds.push(EquipmentSounds.soundFor(definition));
        }
        from.refreshItems();
        if (player.isSearchingBank()) {
            player.getBank(this.BANK_SEARCH_TAB_INDEX).refreshItems();
        } else {
            player.getBank(player.getCurrentBankTab()).refreshItems();
        }
        for (const sound of removedSounds) Sounds.sendSound(player, sound);
        if (from instanceof Equipment) {
            WeaponInterfaceManager.assign(player);
            BonusManager.update(player);
            player.getUpdateFlag().flag(Flag.APPEARANCE);
        }
    }

    /**
     * Is a bank empty?
     *
     * @param bank
     * @return
     */
    public static isEmpty(bank: Bank): boolean {
        return bank.isEmpty();
    }

    /**
     * Closes the gaps emptied tabs leave: the tabs that hold something move down in order, however many emptied at
     * once (Remove placeholders, a cleared filler). The client draws one new-tab button at the first empty tab and
     * getTabCount stops there, so a gap would hide the tabs after it.
     */
    public static reconfigureTabs(player: Player): boolean {
        let next = 1;
        for (let k = 1; k < this.BANK_SEARCH_TAB_INDEX; k++) {
            if (this.isEmpty(player.getBank(k))) continue;
            if (k !== next) {
                player.setBank(next, player.getBank(k));
                player.setBank(k, new Bank(player));
            }
            next++;
        }

        // Check if we're in a tab that's empty
        // If so, open the next non-empty tab
        let total_tabs = this.getTabCount(player);
        if (!player.isSearchingBank()) {
            if (player.getCurrentBankTab() > total_tabs) {
                player.setCurrentBankTab(total_tabs);
                player.getBank(total_tabs).open();
                return true;
            }
        }
        return false;
    }

    public static getTabCount(player: Player): number {
        let tabs = 0;
        for (let i = 1; i < this.TOTAL_BANK_TABS; i++) {
            if (i === this.BANK_SEARCH_TAB_INDEX) {
                continue;
            }
            if (!this.isEmpty(player.getBank(i))) {
                tabs++;
            } else
                break;
        }
        return tabs;
    }

    /**
     * Gets the specific tab in which an item is.
     *
     * @param player
     * @param itemID
     * @return
     */
    public static getTabForItem(player: Player, itemID: number): number {
        itemID = ItemDefinition.unnotedId(itemID);
        for (let k = 0; k < this.TOTAL_BANK_TABS; k++) {
            if (k === this.BANK_SEARCH_TAB_INDEX) {
                continue;
            }
            if (player.getBank(k).contains(itemID)) {
                return k;
            }
        }

        const family = Bank.placeholderFamily(itemID).filter((id) => id !== itemID);
        if (family.length > 0) {
            for (let k = 0; k < this.TOTAL_BANK_TABS; k++) {
                if (k === this.BANK_SEARCH_TAB_INDEX) {
                    continue;
                }
                if (player.getBank(k).getItems().some((held) => held.getId() !== itemID
                    && held.getAmount() === 0 && family.includes(held.getId()))) {
                    return k;
                }
            }
        }

        // Find empty bank slot
        if (player.getBank(player.getCurrentBankTab()).getFreeSlots() > 0) {
            return player.getCurrentBankTab();
        }
        for (let k = 0; k < this.TOTAL_BANK_TABS; k++) {
            if (k === this.BANK_SEARCH_TAB_INDEX) {
                continue;
            }
            if (player.getBank(k).getFreeSlots() > 0) {
                return k;
            }
        }
        return 0;
    }

    /**
     * Whether content may put things in the player's bank for them, a reward chest's Bank-all or what the inventory has
     * no room for: as at a deposit box, a Bank PIN not yet entered doesn't matter, but an Ultimate Ironman has no bank.
     * One who may not is told, and what was meant for the bank must stay where it is or go to the ground.
     */
    public static takesDeliveries(player: Player): boolean {
        return getPluginManager().emitCanBank(player, "deposit-box") !== false;
    }

    /** Whether the bank holds at least `item`'s amount of its id (a note's item), in every tab together. */
    public static contains(player: Player, item: Item): boolean {
        const definition = ItemDefinition.forId(item.getId());
        const id = definition.isNoted() ? definition.unNote() : item.getId();
        let amount = 0;
        for (let tab = 0; tab < this.TOTAL_BANK_TABS; tab++) {
            // The search tab only shows copies of the other tabs' items; placeholders add 0.
            if (tab !== this.BANK_SEARCH_TAB_INDEX) amount += player.getBank(tab).getAmount(id);
        }
        return amount >= item.getAmount();
    }

    /** This tab's slots so far (it grows); the player's space is getCapacity. */
    public capacity(): number {
        return this.items?.length ?? 0;
    }

    public stackType(): StackType {
        return StackType.STACKS;
    }

    /**
     * The player's deposit locks as the whole bank_locked_slots varp, so opening the bank draws the
     * locks Deposit inventory will keep ("bank:deposit-locks"); none without the plugin.
     */
    private static depositLocksVarp(player: Player): number {
        const request: { player: Player; settings: { locks: number; ignoreLocks: boolean; showLockOps: boolean } | null } = { player, settings: null };
        getPluginManager().emitCustomEvent("bank:deposit-locks", request);
        const settings = request.settings;
        if (!settings) return 0;
        return (settings.locks & 0x0fffffff) | (settings.ignoreLocks ? 1 << 30 : 0) | (settings.showLockOps ? 1 << 31 : 0);
    }

    public open(): Bank {
        const pluginCanBank = getPluginManager().emitCanBank(this.getPlayer(), "open");
        if (pluginCanBank === false) {
            return this;
        }
        const opening = !Bank.isOpen(this.getPlayer());
        if (opening) this.getPlayer().setNoteWithdrawal(false);

        // Update player status
        this.getPlayer().setStatus(PlayerStatus.BANKING);
        this.getPlayer().setEnteredSyntaxAction(null);

        const player = this.getPlayer();
        // Opening the bank closes the gaps that withdrawals left in every tab.
        if (opening) for (let tab = 0; tab <= 9; tab++) player.getBank(tab).sortItems();
        const sender = player.getPacketSender();
        const varps = {
            548: 1,
            [Bank.SIDE_WEAR_OPS_VARP]: Bank.sideWearOpsMask(player),
            [Bank.SIDE_CONSUME_OPS_VARP]: Bank.sideConsumeOpsMask(player),
            [Bank.DEPOSIT_LOCKS_VARP]: Bank.depositLocksVarp(player),
        };
        const varbits: Record<number, number> = {
            3755: player.isPlaceholders() ? 1 : 0,
            3958: player.withdrawAsNote() ? 1 : 0,
            3959: player.insertModeReturn() ? 1 : 0,
            [Bank.REQUESTED_QUANTITY_VARBIT]: player.getBankCustomQuantity(),
            4150: player.getCurrentBankTab(),
            6590: player.getBankQuantityMode(),
        };
        for (let tab = 1; tab <= 9; tab++) {
            varbits[4170 + tab] = player.getBank(tab).shownSlots();
        }
        player.setInterfaceId(Bank.MAIN_INTERFACE_ID);
        sender.sendInterfaceScript(917, [-1, -2])
            .sendSubInterface((161 << 16) | 16, Bank.MAIN_INTERFACE_ID, 0, { varps, varbits })
            .sendSubInterface((161 << 16) | 74, Bank.SIDE_INTERFACE_ID, 3, { varps, varbits })
            .sendInterfaceFlagsRange((Bank.MAIN_INTERFACE_ID << 16) | Bank.ITEMS_CHILD, 0, 1409, Bank.ITEM_SLOT_FLAGS, Bank.ITEM_SLOT_OPS)
            // The empty space after each tab's items is a drop target (one per tab).
            .sendInterfaceFlagsRange((Bank.MAIN_INTERFACE_ID << 16) | Bank.ITEMS_CHILD,
                Bank.TAB_DROP_SLOT_OFFSET, Bank.TAB_DROP_SLOT_OFFSET + 9, 1 << 20)
            // The tab bar: click a tab, drop an item on one (or on the new-tab slot) to move it there,
            // drag a tab to reorder. The official client only allows what is enabled here.
            .sendInterfaceFlagsRange((Bank.MAIN_INTERFACE_ID << 16) | Bank.TABS_CHILD,
                Bank.TAB_BUTTON_SLOT_OFFSET, Bank.TAB_BUTTON_SLOT_OFFSET + 9, Bank.TAB_BUTTON_FLAGS)
            .sendInterfaceFlagsRange((Bank.MAIN_INTERFACE_ID << 16) | Bank.INCINERATOR_CONFIRM_CHILD, 1, Bank.MAX_SLOTS, 1 << 1)
            .sendInterfaceFlagsRange((Bank.SIDE_INTERFACE_ID << 16) | 3, 0, 27, 3278846)
            .sendInterfaceFlagsRange((Bank.SIDE_INTERFACE_ID << 16) | Bank.SIDE_WORN_CHILD, 0, 27, Bank.SIDE_WORN_FLAGS)
            .sendVarbit(12393, 1)
            .sendString(`Bank of ${getWorldDefinition().name}`, (Bank.MAIN_INTERFACE_ID << 16) | 3);
        getPluginManager().emitCustomEvent(Bank.INTERFACE_OPENED_EVENT, { player });
        // Captured: the bank opens on the inventory, not a container left in view last time.
        if (opening && sender.getVarbit(Bank.VIEW_CONTAINER_VARBIT) !== 0) {
            sender.sendVarbit(Bank.VIEW_CONTAINER_VARBIT, 0).sendConfig(Bank.VIEW_CONTAINER_OBJ_VARP, -1);
        }
        this.refreshItems();
        if (opening) {
            Sounds.sendSound(this.getPlayer(), Sound.CONTAINER_OPEN);
            getPluginManager().emitCustomEvent(Bank.OPENED_EVENT, { player });
            player.settleFacingOnInteractingNpc();
        }

        return this;
    }

    public refreshItems(): Bank {
        // Reconfigure bank tabs.
        if (Bank.reconfigureTabs(this.getPlayer())) {
            return this;
        }

        const sender = this.getPlayer().getPacketSender();
        // Not varbit 4150 (BANK_CURRENTTAB): the client picks its tab locally,
        // so re-sending our idea of it would yank the player back to that tab
        // on every item movement. It is sent where the tab actually changes.
        for (let tab = 1; tab <= 9; tab++) {
            sender.sendVarbit(4170 + tab, this.getPlayer().getBank(tab).shownSlots());
        }
        sender.sendBankSnapshot().sendItemContainer(this.getPlayer().getInventory(), Bank.INVENTORY_INTERFACE_ID);
        // Plugins that label the side panel's item ops (if1-if4 bits) recompute them here.
        getPluginManager().emitCustomEvent(Bank.REFRESHED_EVENT, { player: this.getPlayer() });

        return this;
    }


    public switchsItem(to: ItemContainer, item: Item, slot: number, sort: boolean, refresh: boolean): Bank {
    // Make sure we're actually banking!
    if (!Bank.isOpen(this.getPlayer())) {
    return this;
    }
        // Make sure we have the item!
        if (this.getItems()[slot].getId() != item.getId() || !this.contains(item.getId())) {
            return this;
        }

        const noteId = item.getDefinition().getNoteId();
        const noteDefinition = noteId >= 0 ? ItemDefinition.forId(noteId) : null;
        const canWithdrawAsNote = noteDefinition?.isNoted() === true &&
            noteDefinition.getName().toLowerCase() === item.getDefinition().getName().toLowerCase();

        // Make sure we have enough space in the other container
        if (to.getFreeSlots() <= 0 && (!(to.contains(item.getId()) && item.getDefinition().isStackable()))
                && !(this.getPlayer().withdrawAsNote() && canWithdrawAsNote && to.contains(noteId))) {
            if (to instanceof Inventory) this.getPlayer().getPacketSender().sendTypedMessage(ChatType.SPAM, INVENTORY_FULL_MESSAGE);
            else to.full();
            return this;
        }

        // If bank > inventory and item.amount > inventory.freeslots,
        // change the item amount to the free slots we have in inventory.
        let shortened = false;
        if (item.getAmount() > to.getFreeSlots() && !item.getDefinition().isStackable()) {
            if (to instanceof Inventory) {
                if (this.getPlayer().withdrawAsNote()) {
                    if (!canWithdrawAsNote) {
                        item.setAmount(to.getFreeSlots());
                        shortened = true;
                    }
                } else {
                    item.setAmount(to.getFreeSlots());
                    shortened = true;
                }
            }
        }
        if (shortened) this.getPlayer().getPacketSender().sendTypedMessage(ChatType.SPAM, WITHDRAW_PARTIAL_MESSAGE);

        // Make sure we aren't taking more than we have.
        if (item.getAmount() > this.getAmount(item.getId())) {
            item.setAmount(this.getAmount(item.getId()));
        }

        if (to instanceof Inventory) {
            const withdrawAsNote = this.getPlayer().withdrawAsNote() && canWithdrawAsNote;
            const checkId = withdrawAsNote ? noteId : item.getId();
            if (to.getAmount(checkId) + item.getAmount() > MAX_STACK_AMOUNT
                    || to.getAmount(checkId) + item.getAmount() <= 0) {
                item.setAmount(MAX_STACK_AMOUNT - to.getAmount(checkId));
                if (item.getAmount() <= 0) {
                    this.getPlayer().sendMessage("You cannot withdraw that entire amount into your inventory.");
                        return this;
                }
            }
        }

        // Make sure the item is still valid
        if (item.getAmount() <= 0) {
            return this;
        }

        // The room checks above go by id: a stack of the same id with other metadata (a preset copy) is not one this
        // item joins, so with no free slot the add below would fail after the bank's stack was already taken.
        const arriving = item.clone();
        if (this.getPlayer().withdrawAsNote() && canWithdrawAsNote) arriving.setId(noteId);
        const room = to.getAddableAmount(arriving);
        if (room <= 0) {
            if (to instanceof Inventory) this.getPlayer().getPacketSender().sendTypedMessage(ChatType.SPAM, INVENTORY_FULL_MESSAGE);
            else to.full();
            return this;
        }
        if (room < item.getAmount()) item.setAmount(room);

        if (to instanceof Inventory && this.getPlayer().isPlaceholders()
                && item.getAmount() >= this.getItems()[slot].getAmount()) {
            // Spam-filtered game messages: one when the item has no placeholder at all (227/549 t23),
            // another when its family's placeholder is already in the bank (234/819 t807, 230/2856 t328).
            if (Bank.placeholderBankId(item.getId()) < 0) {
                this.getPlayer().getPacketSender().sendTypedMessage(ChatType.SPAM, "This item cannot leave a placeholder.");
            } else if (Bank.hasPlaceholder(this.getPlayer(), item.getId())) {
                this.getPlayer().getPacketSender().sendTypedMessage(ChatType.SPAM, "You already have a placeholder for that item.");
            }
        }
        this.deleteItemContainer(item, slot, to instanceof Inventory ? false : refresh, to);


        // Check if we can actually withdraw the item as a note.
        if (this.getPlayer().withdrawAsNote()) {
            if (canWithdrawAsNote)
                item.setId(noteId);
            else
                this.getPlayer().sendMessage("This item cannot be withdrawn as a note.");
        }

        // Add the item to the other container
        const previousItems = to instanceof Inventory ? new Set(to.getValidItems()) : null;
        to.add(item, previousItems ? false : refresh);
        if (previousItems) {
            const items = to.getValidItems().filter(added => !previousItems.has(added));
            if (items.length > 0) {
                getPluginManager().emitCustomEvent(Bank.WITHDRAWN_ITEMS_EVENT, { player: this.getPlayer(), items });
            }
        }

        // Sort this container
        if (sort && this.getAmount(item.getId()) <= 0)
            this.sortItems();

        // Refresh containers
        if (refresh) {
            this.refreshItems();
            to.refreshItems();
        }

        if (this.getPlayer().isSearchingBank()) {
            Bank.removeFromBankSearch(this.getPlayer(), item.clone(), true);
        }

        return this;
    }

}

class bankEntered implements EnteredSyntaxAction{
    constructor(private readonly execFunc: Function){}

    execute(syntax: string): void {
        this.execFunc();
    }

}
