import type { PlayerPersistence } from "../entity/impl/player/persistence/PlayerPersistence";
import { GameConstants } from "../GameConstants";
import { ItemDefinition } from "../definition/ItemDefinition";
import { ItemOnGroundManager } from "../entity/impl/grounditem/ItemOnGroundManager";
import { Player } from "../entity/impl/player/Player";
import { Item } from "../model/Item";
import { PlayerStatus } from "../model/PlayerStatus";
import { SecondsTimer } from "../model/SecondsTimer";
import { ItemContainer } from "../model/container/ItemContainer";
import { StackType } from "../model/container/StackType";
import { Inventory } from "../model/container/impl/Inventory";
import { Task } from "../task/Task";
import { TaskManager } from "../task/TaskManager";
import { Misc } from "../../util/Misc";
import { PluginManager } from "../../plugins/PluginManager";
import { ChatType, encodeTradeClose, encodeTradeOpen, encodeTradeRequest, encodeTradeUpdate, TradePartyView } from "../../net/protocol/ClientProtocol";

const ATTR_SKIP_PERSISTENCE = "bot-skip-persistence";

class PlayerItemContainer extends ItemContainer {
    constructor(player, private readonly execFunc: Function) {
      super(player);
    }
  
    stackType() {
      return StackType.DEFAULT;
    }
  
    refreshItems(): ItemContainer {
      this.execFunc();
      return this;
    }
  
    full(): ItemContainer {
      this.player.sendMessage("You cannot trade more items.");
      return this;
    }
  
    capacity() {
      return 28;
    }
  }

export class Trading {
    /** How far apart the two may be as they accept: as far as players see each other. */
    private static readonly MAX_DISTANCE = 15;
    public static readonly INVENTORY_CONTAINER_INTERFACE: number = 3322;
    private static readonly OFFER_INTERFACE = 335;
    private static readonly CONFIRM_INTERFACE = 334;
    private static readonly INVENTORY_INTERFACE = 336;
    private static readonly TRADE_REQUEST_CHAT_TYPE = 101;
    /** The completed trade's line (rsprox: "Accepted trade.", type=trade). */
    public static readonly ACCEPTED_MESSAGE = "Accepted trade.";
    private static readonly NOT_COMPLETED_MESSAGE = "The trade could not be completed. Your items were returned.";
    /**
     * All Settings "Accept trade delay" (205), trade_delay_disabled: while 0, the ticked row, Accept waits six game ticks
     * after any change to the offers (docs/settings.md). Live sends a new account 1.
     */
    private static readonly ACCEPT_DELAY_DISABLED_VARBIT = 13130;
    private static readonly ACCEPT_DELAY_COUNTDOWN_VARBIT = 13141;
    /** trade_this_player_removed, trade_other_player_removed: "Trade modified" over an offer, on both screens. */
    private static readonly OWN_OFFER_REDUCED_VARBIT = 4374;
    private static readonly OTHER_OFFER_REDUCED_VARBIT = 4375;
    /** trade_slot_changed(other's offer, slot): the red mark flashing on the slot, 15 seconds long. */
    private static readonly SLOT_CHANGED_SCRIPT = 765;
    private static readonly OWN_OFFER_PRICES_SCRIPT = 1216;
    private static readonly OTHER_OFFER_PRICES_SCRIPT = 1217;
    // Live sends trade_accept_delay = 6 when an offer changes.
    public static readonly ACCEPT_DELAY_MS = 6 * GameConstants.GAME_ENGINE_PROCESSING_CYCLE_RATE;

    // Text components the cache trade scripts leave to the server.
    private static readonly OFFER_FREE_SLOTS = (Trading.OFFER_INTERFACE << 16) | 9;
    private static readonly OFFER_OWN_HEADING = (Trading.OFFER_INTERFACE << 16) | 24;
    private static readonly OFFER_OTHER_HEADING = (Trading.OFFER_INTERFACE << 16) | 27;
    private static readonly OFFER_STATUS = (Trading.OFFER_INTERFACE << 16) | 30;
    private static readonly OFFER_TITLE = (Trading.OFFER_INTERFACE << 16) | 31;
    // rsprox_transcripts/227/00548.txt: tradeconfirm:title (334:4) carries the status line, tradeconfirm:tradeopponent
    // (334:30) the partner's name; trademain:title (335:31) reads "Trading With: <name>".
    private static readonly CONFIRM_OPPONENT = (Trading.CONFIRM_INTERFACE << 16) | 30;
    private static readonly CONFIRM_OWN_HEADING = (Trading.CONFIRM_INTERFACE << 16) | 23;
    private static readonly CONFIRM_OTHER_HEADING = (Trading.CONFIRM_INTERFACE << 16) | 24;
    private static readonly CONFIRM_STATUS = (Trading.CONFIRM_INTERFACE << 16) | 4;

    // Nonstatic
    private player: Player;
    private container: ItemContainer;
    private interact: Player;
    private state: TradeState = TradeState.NONE;

    // Delays!!
    private button_delay: SecondsTimer = new SecondsTimer();
    private request_delay: SecondsTimer = new SecondsTimer();
    /** When either player last changed this trade's offers (Date.now), for the accept trade delay. */
    private offerChangedAt = 0;
    private acceptDelayTask?: Task;

    constructor(player: Player) {
        this.player = player;
        this.container = new PlayerItemContainer(player, ()=> {
                player.getPacketSender().sendItemContainer(player.getInventory(), Trading.INVENTORY_CONTAINER_INTERFACE);
                this.sendState(false);
                this.interact?.getTrading().sendState(false);
                return this;
        });
    }

    static listItems(items: ItemContainer): string {
        const lines = items.getValidItems().map((item) => {
            const amount = item.getAmount();
            const formatted = amount >= 1_000_000_000
                ? `@gre@${Math.floor(amount / 1_000_000_000)} billion @whi@(${Misc.format(amount)})`
                : amount >= 1_000_000
                    ? `@gre@${Math.floor(amount / 1_000_000)} million @whi@(${Misc.format(amount)})`
                    : amount >= 1_000
                        ? `@cya@${Math.floor(amount / 1_000)}K @whi@(${Misc.format(amount)})`
                        : Misc.format(amount);
            return `${item.getDefinition().getName().replace(/_/g, " ")} x @red@${formatted}`;
        });
        return lines.join("\n") || "Absolutely nothing!";
    }

    private static validate(player: Player, interact: Player, playerStatus: PlayerStatus, ...tradeState: TradeState[]): boolean {
        if (player == null || interact == null) {
            return false;
        }
        if (player.getStatus() != playerStatus) {
            return false;
        }
        if (interact.getStatus() != playerStatus) {
            return false;
        }
        if (player.getTrading().getInteract() == null || player.getTrading().getInteract() != interact) {
            return false;
        }
        if (interact.getTrading().getInteract() == null || interact.getTrading().getInteract() != player) {
            return false;
        }
        let found = false;
        for (let duelState of tradeState) {
            if (player.getTrading().getState() == duelState) {
                found = true;
                break;
            }
        }
        if (!found) {
            return false;
        }
        found = false;
        for (let duelState of tradeState) {
            if (interact.getTrading().getState() == duelState) {
                found = true;
                break;
            }
        }
        if (!found) {
            return false;
        }
        return true;
    }

    private static canTrade(player: Player, target: Player): boolean {
        for (const area of new Set([player.getArea?.(), target.getArea?.()])) {
            if (area && PluginManager.callArea(area, "canTrade", player, target) === false) return false;
        }
        return PluginManager.emitCanTrade(player, target) !== false;
    }

    /** Whether the two still stand together: a game or raid that starts moves its players with their trades open. */
    private static together(player: Player, target: Player): boolean {
        return (player.getPrivateArea?.() ?? null) === (target.getPrivateArea?.() ?? null)
            && player.getLocation?.()?.isWithinDistance(target.getLocation(), Trading.MAX_DISTANCE) !== false;
    }

    public requestTrade(t_: Player) {
        if (!Trading.canTrade(this.player, t_)) {
            this.player.sendMessage("You cannot trade here.");
            return;
        }
        if (this.state == TradeState.NONE || this.state == TradeState.REQUESTED_TRADE) {
            if (!this.request_delay.finished()) {
                let seconds = this.request_delay.secondsRemaining();
                this.player.sendMessage("You must wait another " + (seconds == 1 ? "second" : "" + seconds + " seconds")
                        + " before sending more trade requests.");
                return;
            }

            // Cache the interact...
            let interact_: Player = this.interact;
            let t_state = t_.getTrading().getState();
            let initiateTrade = false;
            this.setInteract(t_);
            this.setState(TradeState.REQUESTED_TRADE);
            if (t_state == TradeState.REQUESTED_TRADE) {
                if (t_.getTrading().getInteract() != null && t_.getTrading().getInteract() == this.player) {
                    initiateTrade = true;
                }
            }
            // rsprox 227/00548.txt:3891 (38 recordings): a trade-type line, no name. Answering a pending
            // request sends it too, on the same tick just before the trade screen (229/02510.txt:3835).
            this.player.getPacketSender().sendTypedMessage(ChatType.TRADE, "Sending trade offer...");
            if (initiateTrade) {
                this.player.getTrading().initiateTrade();
                t_.getTrading().initiateTrade();
            } else {
                // The client shows "<name> wishes to trade with you." and makes it clickable.
                // Through the sender (the same frame), so what records the client's chat (the player SDK's mirror) sees it too.
                t_.getPacketSender().sendRequestMessage(
                    Trading.TRADE_REQUEST_CHAT_TYPE, "wishes to trade with you.", this.player.getDisplayName(), this.player.getIndex(),
                );
                t_.getSession().sendClientPacket(encodeTradeRequest(this.player.getIndex(), this.player.getDisplayName()));
            }
            this.request_delay.start(2);
        } else {
            this.player.sendMessage("You cannot do that right now.");
        }
    }

    public initiateTrade() {
        this.player.setStatus(PlayerStatus.TRADING);
        this.setState(TradeState.TRADE_SCREEN);
        this.container.resetItems();
        this.container.refreshItems();
        const sender = this.player.getPacketSender();
        this.player.setInterfaceId(Trading.OFFER_INTERFACE);
        // The offer inventory is a side modal over the tabs, not a replacement for the inventory
        // tab (rsprox 227/00548 t28: 335 on 161:16 type 0, then 336 on 161:74 type 0). Closing
        // the trade closes both modals, and the inventory tab was never touched.
        sender.sendSubInterface((161 << 16) | 16, Trading.OFFER_INTERFACE, 0)
            .sendSubInterface((161 << 16) | 74, Trading.INVENTORY_INTERFACE, 0)
            .sendInterfaceScript(3617, [Trading.INVENTORY_INTERFACE << 16])
            .sendInterfaceFlagsRange(Trading.INVENTORY_INTERFACE << 16, 0, 27, 1181694)
            .sendInterfaceFlagsRange((Trading.OFFER_INTERFACE << 16) | 25, 0, 27, 1181694)
            .sendInterfaceFlagsRange((Trading.OFFER_INTERFACE << 16) | 28, 0, 27, 1 << 10)
            .sendItemContainer(this.player.getInventory(), Trading.INVENTORY_CONTAINER_INTERFACE);
        this.sendState(true);
        this.sendText(true);
        sender.sendInterfaceScript(Trading.OWN_OFFER_PRICES_SCRIPT, Trading.offerPrices(this.container))
            .sendInterfaceScript(Trading.OTHER_OFFER_PRICES_SCRIPT, Trading.offerPrices(this.interact.getTrading().getContainer()));
    }

    /**
     * Ends the trade for both players, returning each one's offered items.
     * Used for declines, closing the interface and logging out.
     */
    public closeTrade() {
        if (this.state == TradeState.NONE) {
            return;
        }
        const partner = this.interact;
        this.abort("Trade declined.");
        if (partner != null && partner.getTrading().getInteract() == this.player
            && partner.getTrading().getState() >= TradeState.TRADE_SCREEN) {
            // The other one is leaving the world or dying, not declining: in an instance, whose floor goes with it, what
            // doesn't fit waits for room (their own connection may be next).
            const area = partner.getPrivateArea?.();
            partner.getTrading().abort("Other player declined trade.",
                (this.player.isQueuedToLeave?.() === true || this.player.isFinishingDeath?.() === true) && area != null && !area.countsAsMainWorld());
        }
    }

    private abort(message: string, holdOverflow = false) {
        this.player.getSession().sendClientPacket(encodeTradeClose(message));
        const inventory = this.player.getInventory();
        let dropped = false;
        // Not on the floor as a player leaves: the next login may be elsewhere, and an instance's floor goes with it.
        const waiting: Item[] = [];
        this.container.getItems().forEach((item, slot) => {
            if (item == null || item.getId() <= 0 || item.getAmount() <= 0) return;
            if (Trading.canHold(inventory, item)) {
                this.container.switchItem(inventory, item.clone(), false, slot, false);
            } else if (holdOverflow || this.player.keepsOverflow?.()) {
                waiting.push(item.clone());
            } else {
                // resetAttributes clears the container below.
                ItemOnGroundManager.registers(this.player, item.clone());
                dropped = true;
            }
        });
        if (waiting.length > 0) this.player.keepForNextLogin(waiting);
        inventory.refreshItems();
        this.resetAttributes();
        this.player.sendMessage(message);
        if (dropped) {
            this.player.sendMessage("Your inventory is full, so some of your offered items were dropped on the floor.");
        }
        this.player.getPacketSender().sendInterfaceRemoval();
        if (waiting.length > 0 && !this.player.isQueuedToLeave() && !this.player.isFinishingDeath()) {
            this.player.sendMessage("Your inventory is full, so some of your offered items will be returned once there is room.");
            PluginManager.emitCustomEvent("window-items:return", { player: this.player });
        }
    }

    public acceptTrade() {
        if (this.interact && (!Trading.canTrade(this.player, this.interact) || !Trading.together(this.player, this.interact))) {
            this.closeTrade();
            return;
        }
        if (!Trading.validate(this.player, this.interact, PlayerStatus.TRADING, TradeState.TRADE_SCREEN,
            TradeState.ACCEPTED_TRADE_SCREEN, TradeState.CONFIRM_SCREEN, TradeState.ACCEPTED_CONFIRM_SCREEN
        )) {
            return;
        }
        if (!this.button_delay.finished()) {
            return;
        }
        if (this.state === TradeState.TRADE_SCREEN && this.acceptDelayEnabled() && this.acceptDelayRemaining() > 0) {
            return;
        }
        let interact_: Player = this.interact;
        let t_state = interact_.getTrading().getState();
        if (this.state == TradeState.TRADE_SCREEN) {
            // Both players, as at the final accept: asking only about the partner let a player without room accept,
            // and the trade then stuck half-accepted once the partner's accept was refused.
            const short = Trading.shortOfRoom(this.player, interact_);
            if (short) {
                Trading.sendCannotHold(short);
                return;
            }
            this.state = (TradeState.ACCEPTED_TRADE_SCREEN);
            this.sendState(false);
            interact_.getTrading().sendState(false);

            if (this.state == TradeState.ACCEPTED_TRADE_SCREEN && t_state == TradeState.ACCEPTED_TRADE_SCREEN) {
                this.player.getTrading().confirmScreen();
                interact_.getTrading().confirmScreen();
            }
        } else if (this.state === TradeState.CONFIRM_SCREEN) {
            // Both are in the same state. Do the second-stage accept.
            this.state = (TradeState.ACCEPTED_CONFIRM_SCREEN);
            this.sendState(false);
            interact_.getTrading().sendState(false);
            if (this.state === TradeState.ACCEPTED_CONFIRM_SCREEN && t_state === TradeState.ACCEPTED_CONFIRM_SCREEN) {
                // Room was checked at the first screen; worn gear taken off since can fill it (the equipment tab stays
                // usable through a trade), and a full inventory would drop what it receives. Ask again for both.
                const short = Trading.shortOfRoom(this.player, interact_);
                if (short) {
                    this.state = TradeState.CONFIRM_SCREEN;
                    interact_.getTrading().setState(TradeState.CONFIRM_SCREEN);
                    this.sendState(false);
                    interact_.getTrading().sendState(false);
                    Trading.sendCannotHold(short);
                    return;
                }
                // Both are saved with the trade below: one who can't be saved keeps what they have, and so does the other.
                if (![this.player, interact_].every(Trading.canSave)) {
                    const partner = interact_.getTrading();
                    this.abort(Trading.NOT_COMPLETED_MESSAGE);
                    partner.abort(Trading.NOT_COMPLETED_MESSAGE);
                    return;
                }
                // Give items to both players...
                const receivingItems = interact_.getTrading().getContainer().getValidItems();
                for (const item of receivingItems) {
                    this.player.getInventory().addItem(item);
                }
                const givingItems = this.player.getTrading().getContainer().getValidItems();
                for (const item of givingItems) {
                    interact_.getInventory().addItem(item);
                }
                // Let plugins react to the finished trade before the save below,
                // so anything they change (such as converting a traded bond to
                // its untradeable form) is persisted with the trade.
                PluginManager.emitTradeCompleted({
                    player: this.player,
                    partner: interact_,
                    received: receivingItems,
                    given: givingItems,
                });
                PluginManager.emitTradeCompleted({
                    player: interact_,
                    partner: this.player,
                    received: givingItems,
                    given: receivingItems,
                });
                // Reset attributes for both players...
                this.resetAttributes();
                interact_.getTrading().resetAttributes();
                Trading.saveBoth(this.player, interact_);
                this.player.getSession().sendClientPacket(encodeTradeClose(Trading.ACCEPTED_MESSAGE));
                interact_.getSession().sendClientPacket(encodeTradeClose(Trading.ACCEPTED_MESSAGE));
                // Send interface removal for both players...
                this.player.getPacketSender().sendInterfaceRemoval();
                interact_.getPacketSender().sendInterfaceRemoval();
                // rsprox 227/00548.txt:4488, 227/01734.txt:8213 (26 recordings): a trade-type line.
                this.player.getPacketSender().sendTypedMessage(ChatType.TRADE, Trading.ACCEPTED_MESSAGE);
                interact_.getPacketSender().sendTypedMessage(ChatType.TRADE, Trading.ACCEPTED_MESSAGE);
            }
        }
        this.button_delay.start(1);
    }

    private acceptDelayEnabled(): boolean {
        return this.player.getPacketSender().getVarbit(Trading.ACCEPT_DELAY_DISABLED_VARBIT) === 0;
    }

    private acceptDelayRemaining(): number {
        return Math.max(0, this.offerChangedAt + Trading.ACCEPT_DELAY_MS - Date.now());
    }

    private sendAcceptCountdown(ticks: number): void {
        const sender = this.player.getPacketSender();
        if (sender.getVarbit(Trading.ACCEPT_DELAY_COUNTDOWN_VARBIT) !== ticks) {
            sender.sendVarbit(Trading.ACCEPT_DELAY_COUNTDOWN_VARBIT, ticks);
        }
    }

    private updateAcceptCountdown(): number {
        const remaining = this.acceptDelayRemaining();
        // Cache script 763 uses remaining game ticks and formats them as a grey Check offer countdown.
        const ticks = this.acceptDelayEnabled() ? Math.ceil(remaining / GameConstants.GAME_ENGINE_PROCESSING_CYCLE_RATE) : 0;
        this.sendAcceptCountdown(ticks);
        return remaining;
    }

    private startAcceptCountdown(): void {
        this.updateAcceptCountdown();
        if (this.acceptDelayTask?.isRunning()) return;
        const trade = this;
        this.acceptDelayTask = new class TradeAcceptCountdown extends Task {
            execute(): void {
                if (trade.updateAcceptCountdown() === 0) trade.stopAcceptCountdown();
            }
        }(1, this);
        TaskManager.submit(this.acceptDelayTask);
    }

    private stopAcceptCountdown(): void {
        this.acceptDelayTask?.stop();
        this.acceptDelayTask = undefined;
        this.sendAcceptCountdown(0);
    }

    private confirmScreen() {
        // Update state
        this.state = TradeState.CONFIRM_SCREEN;
        this.stopAcceptCountdown();
        this.sendState(true);

        this.player.setInterfaceId(Trading.CONFIRM_INTERFACE);
        // The second screen has no side panel (rsprox 227/00548 t46: IF_CLOSESUB 161:74, then
        // 334 on 161:16 type 0), so the tabs show again while both players confirm.
        this.player.getPacketSender()
            .closeSubInterface((161 << 16) | 74)
            .sendSubInterface((161 << 16) | 16, Trading.CONFIRM_INTERFACE, 0);
        this.sendText(true);

    }

    handleItem(id: number, amount: number, slot: number, from: ItemContainer, to: ItemContainer) {
        if (this.player.getInterfaceId() !== Trading.OFFER_INTERFACE ||
            !Trading.validate(this.player, this.interact, PlayerStatus.TRADING,
                TradeState.TRADE_SCREEN, TradeState.ACCEPTED_TRADE_SCREEN)) return;

        const offered = from.getItems()[slot];
        if (!offered || offered.getId() !== id) return;
        if (!Trading.canOffer(offered)) {
            this.player.sendMessage("You cannot trade that item.");
            return;
        }
        if (from instanceof Inventory && !ItemDefinition.forId(id).isStackable()) {
            amount = Math.min(amount, this.container.getFreeSlots());
        }
        if (amount <= 0) return;

        const before = from.getAmount(id);
        const offeredBefore = this.container.getItems().map((item) => item?.getAmount() ?? 0);
        Trading.moveItems(from, to, slot, amount);
        if (from.getAmount(id) === before) return;

        const partner = this.interact.getTrading();
        this.state = partner.state = TradeState.TRADE_SCREEN;
        this.offerChangedAt = partner.offerChangedAt = Date.now();
        const reduced = this.container.getItems().flatMap((item, index) =>
            (item?.isValid() ? item.getAmount() : 0) < offeredBefore[index] ? [index] : []);
        if (reduced.length > 0) {
            this.sendReduced(1, partner.isOfferReduced());
            partner.sendReduced(partner.isOfferReduced(), 1);
        }
        from.refreshItems();
        to.refreshItems();
        for (const index of reduced) {
            this.player.getPacketSender().sendInterfaceScript(Trading.SLOT_CHANGED_SCRIPT, [0, index]);
            this.interact.getPacketSender().sendInterfaceScript(Trading.SLOT_CHANGED_SCRIPT, [1, index]);
        }

        const prices = Trading.offerPrices(this.container);
        this.player.getPacketSender().sendInterfaceScript(Trading.OWN_OFFER_PRICES_SCRIPT, prices);
        this.interact.getPacketSender().sendInterfaceScript(Trading.OTHER_OFFER_PRICES_SCRIPT, prices);
        this.startAcceptCountdown();
        partner.startAcceptCountdown();

        (this.interact as any).getTradingInteraction?.()?.offerChanged?.(this.player);
    }

    private isOfferReduced(): number {
        return this.player.getPacketSender().getVarbit(Trading.OWN_OFFER_REDUCED_VARBIT) === 1 ? 1 : 0;
    }

    /** Whose offer has had something taken out in this trade: it stays marked until the trade ends (rsprox 231/3055). */
    private sendReduced(own: number, other: number): void {
        const sender = this.player.getPacketSender();
        for (const [varbit, value] of [[Trading.OWN_OFFER_REDUCED_VARBIT, own], [Trading.OTHER_OFFER_REDUCED_VARBIT, other]]) {
            if (sender.getVarbit(varbit) !== value) sender.sendVarbit(varbit, value);
        }
    }

    private static canOffer(item: Item): boolean {
        if (item.clone().toPlainForm().isPlayerTradeable()) return true;
        if (item.isUntradeable()) return false;

        const request = { item, allowed: false };
        PluginManager.emitCustomEvent("trade:item-eligibility", request);
        return request.allowed;
    }

    /**
     * Moves up to `amount` of the item in `slot`, slot by slot, so each item
     * keeps its own metadata (charges, contents). A stack moves only from the
     * clicked slot; unstackable items start there and continue through the
     * other tradeable slots holding the same item.
     */
    private static moveItems(from: ItemContainer, to: ItemContainer, slot: number, amount: number): void {
        const clicked = from.getItems()[slot];
        const id = clicked.getId();
        if (clicked.getDefinition().isStackable()) {
            const moving = clicked.clone().setAmount(Math.min(amount, clicked.getAmount()));
            from.switchItem(to, moving, false, slot, false);
        } else {
            const slots = [slot, ...from.getItems().map((_, index) => index).filter((index) => index !== slot)];
            let moved = 0;
            for (const index of slots) {
                if (moved >= amount || to.getFreeSlots() <= 0) break;
                const item = from.getItems()[index];
                if (item.getId() !== id || !Trading.canOffer(item)) continue;
                from.switchItem(to, item.clone(), false, index, false);
                moved++;
            }
        }
        // An offered item is its plain form from then on, taken back or not.
        if (!(to instanceof Inventory)) for (const item of to.getValidItems()) item.toPlainForm();
    }

    /** Whether `item` fits: a free slot, or a stack of the same item and metadata. */
    private static canHold(container: ItemContainer, item: Item): boolean {
        if (container.getFreeSlots() > 0) return true;
        if (!item.getDefinition().isStackable()) return false;
        const meta = JSON.stringify(item.getMeta() ?? null);
        return container.getItems().some((held) => held != null && held.getId() === item.getId()
            && JSON.stringify(held.getMeta() ?? null) === meta);
    }

    private static canSave(player: Player): boolean {
        if (player.getAttribute?.(ATTR_SKIP_PERSISTENCE) === true) return true;
        try {
            GameConstants.PLAYER_PERSISTENCE.checkSave?.(player);
            return true;
        } catch (err) {
            console.error(`[trade] ${player.getUsername()} can't be saved; the trade is called off`, err);
            return false;
        }
    }

    /** Both in one write where the backend can: a trade is stored for the two of them or for neither. */
    private static saveBoth(...traders: Player[]): void {
        const persistence = GameConstants.PLAYER_PERSISTENCE;
        const players = traders.filter((player) => player.getAttribute?.(ATTR_SKIP_PERSISTENCE) !== true);
        try {
            // A bot isn't saved, but what it hands on may have come from a player (SaveLinks).
            for (const bot of traders.filter((trader) => !players.includes(trader))) {
                for (const player of players) persistence.received?.(player, persistence.withGiver?.(null, bot));
            }
            if (typeof persistence.saveTogether === "function") persistence.saveTogether(players, "trade");
            else for (const player of players) (persistence as PlayerPersistence).save(player, "trade");
        } catch (err) {
            console.error(`[trade] Failed to save ${players.map((player) => player.getUsername()).join(" and ")} after a trade`, err);
        }
    }

    resetAttributes() {
        this.offerChangedAt = 0;
        this.stopAcceptCountdown();
        this.sendReduced(0, 0);
        // Reset trade attributes
        this.setInteract(null);
        this.setState(TradeState.NONE);

        // Reset player status if it's trading.
        if (this.player.getStatus() === PlayerStatus.TRADING) {
            this.player.setStatus(PlayerStatus.NONE);
        }

        // Reset container..
        this.container.resetItems();

    }

    getState(): TradeState {
        return this.state;
    }

    /**
     * The refusal when `receiver` lacks room: the same lines at either accept, to both sides. No rsprox capture or Wiki
     * page has live's wording for this refusal (searched for #773), so these keep the old wording, as plain game lines:
     * the web client printed the 317 `@or3@` colour tag as text, and the blank line before them as an empty line.
     */
    static sendCannotHold(receiver: Player): void {
        const freeSlots = receiver.getInventory().getFreeSlots();
        const giver = receiver.getTrading().getInteract();
        giver.sendMessage(receiver.getDisplayName() + " will not be able to hold that item.");
        giver.sendMessage("They have " + freeSlots + " free inventory slot" + (freeSlots == 1 ? "." : "s."));
        receiver.sendMessage("Trade cannot be accepted, you don't have enough free inventory space.");
    }

    /** The first of `receivers` who can't hold everything their partner offers. */
    private static shortOfRoom(...receivers: Player[]): Player | undefined {
        return receivers.find((receiver) =>
            !Trading.receiverCanHold(receiver, receiver.getTrading().getInteract().getTrading().getContainer().getValidItems()));
    }

    /**
     * Whether `receiver` can take all of `items`: a slot for each non-stackable and each stack not held, and room under
     * the cap on a stack that is held (a capped stack would otherwise clamp the trade away).
     */
    static receiverCanHold(receiver: Player, items: Item[]): boolean {
        const inventory = receiver.getInventory();
        let slots = 0;
        for (const item of items) {
            const meta = JSON.stringify(item.getMeta() ?? null);
            const held = item.getDefinition().isStackable() && inventory.getItems().some((entry) => entry != null
                && entry.getId() === item.getId() && JSON.stringify(entry.getMeta() ?? null) === meta);
            if (held) {
                if (inventory.getAddableAmount(item) < item.getAmount()) return false;
            } else {
                slots++;
            }
        }
        return slots <= inventory.getFreeSlots();
    }

    setState(state: TradeState) {
        this.state = state;
    }

    getButtonDelay(): SecondsTimer {
        return this.button_delay;
    }

    getInteract(): Player {
        return this.interact;
    }

    setInteract(interact: Player) {
        this.interact = interact;
    }

    getContainer(): ItemContainer {
        return this.container;
    }

    private party(player: Player): TradePartyView {
        const trading = player.getTrading();
        return {
            playerId: player.getIndex(), name: player.getDisplayName(),
            accepted: trading.getState() === TradeState.ACCEPTED_TRADE_SCREEN,
            confirmAccepted: trading.getState() === TradeState.ACCEPTED_CONFIRM_SCREEN,
            offers: trading.getContainer().getItems().flatMap((item, slot) =>
                item?.getId?.() >= 0 && item?.getAmount?.() > 0
                    ? [{ slot, itemId: item.getId(), quantity: item.getAmount() }]
                    : []
            ),
        };
    }

    private sendState(open: boolean): void {
        if (!this.interact) return;
        const sessionId = [this.player.getIndex(), this.interact.getIndex()].sort((a, b) => a - b).join(":");
        const stage = this.state >= TradeState.CONFIRM_SCREEN ? "confirm" : "offer";
        this.player.getSession().sendClientPacket((open ? encodeTradeOpen : encodeTradeUpdate)(
            sessionId, stage, this.party(this.player), this.party(this.interact)
        ));
        if (!open) {
            this.sendText(false);
        }
    }

    /**
     * Sends the headings, values and status line. `opened` forgets the text
     * sent to the last trade window, which the client has reset.
     */
    private sendText(opened: boolean): void {
        const other = this.interact;
        if (!other) return;
        const name = other.getDisplayName();
        const otherState = other.getTrading().getState();
        const texts: Array<[number, string]> = this.state >= TradeState.CONFIRM_SCREEN
            ? [
                [Trading.CONFIRM_OPPONENT, `Trading with:<br>${name}`],
                [Trading.CONFIRM_OWN_HEADING, `You are about to give:<br>${Trading.formatValue(this.container)}`],
                [Trading.CONFIRM_OTHER_HEADING, `In return you will receive:<br>${Trading.formatValue(other.getTrading().getContainer(), true)}`],
                [Trading.CONFIRM_STATUS, Trading.statusText(
                    this.state === TradeState.ACCEPTED_CONFIRM_SCREEN,
                    otherState === TradeState.ACCEPTED_CONFIRM_SCREEN,
                    "Are you sure you want to make this trade?",
                )],
            ]
            : [
                [Trading.OFFER_TITLE, `Trading With: ${name}`],
                [Trading.OFFER_OWN_HEADING, `You offer:<br>${Trading.formatValue(this.container)}`],
                [Trading.OFFER_OTHER_HEADING, `${name} offers:<br>${Trading.formatValue(other.getTrading().getContainer())}`],
                [Trading.OFFER_FREE_SLOTS, Trading.freeSlotsText(name, other.getInventory().getFreeSlots())],
                [Trading.OFFER_STATUS, Trading.statusText(
                    this.state === TradeState.ACCEPTED_TRADE_SCREEN,
                    otherState === TradeState.ACCEPTED_TRADE_SCREEN,
                    "",
                )],
            ];
        const sender = this.player.getPacketSender();
        for (const [uid, text] of texts) {
            if (opened) this.player.getFrameUpdater().clear(uid);
            sender.sendString(text, uid);
        }
    }

    /**
     * `redWhenZero`: the confirm screen's "you will receive" value is red at 0 (every such recording, e.g.
     * rsprox_transcripts/227/00548.txt, 229/00253.txt); every other value, 0 included, stays white.
     */
    private static formatValue(items: ItemContainer, redWhenZero = false): string {
        const value = items.getValidItems()
            // Wiki (Trading): the value shown uses the Grand Exchange guide price; the store value only where there is none.
            .reduce((total, item) => total + item.getDefinition().getGuidePrice() * item.getAmount(), 0);
        const colour = redWhenZero && value === 0 ? "ff0000" : "ffffff";
        return `(Value: <col=${colour}>${Misc.format(value)}</col> coins)`;
    }

    /** Native tooltip scripts consume one unit price per offer slot. A negative value hides it. */
    private static offerPrices(container: ItemContainer): bigint[] {
        return container.getItems().map((item) => item?.isValid() ? BigInt(item.getDefinition().getGuidePrice()) : -1n);
    }

    private static freeSlotsText(name: string, freeSlots: number): string {
        return `${name} has ${freeSlots} free inventory slot${freeSlots === 1 ? "" : "s"}.`;
    }

    private static statusText(accepted: boolean, otherAccepted: boolean, idle: string): string {
        if (accepted && !otherAccepted) return "Waiting for other player...";
        if (!accepted && otherAccepted) return "Other player has accepted.";
        return idle;
    }
}

export enum TradeState {
    NONE, REQUESTED_TRADE, TRADE_SCREEN, ACCEPTED_TRADE_SCREEN, CONFIRM_SCREEN, ACCEPTED_CONFIRM_SCREEN
}
