import { World } from "../../World";
import type { Player } from "../../entity/impl/player/Player";
import { PlayerSave } from "../../entity/impl/player/persistence/PlayerSave";
import { ItemOnGroundManager, OperationType } from "../../entity/impl/grounditem/ItemOnGroundManager";
import type { ItemOnGround } from "../../entity/impl/grounditem/ItemOnGround";
import type { Item } from "../../model/Item";
import { PluginManager } from "../../../plugins/PluginManager";

/**
 * Deaths under way when the server stops (docs/player-saves.md, "Shutdown"). No tick follows, so each is finished before the
 * save: otherwise a stop in the seven ticks a death takes would save the player as if it had not happened.
 */
export class ShutdownDeaths {
    private static readonly settled = new Set<Player>();

    /** Each death on its own: one that fails or doesn't end leaves the stop and the other players alone. */
    public static finish(): void {
        World.getPlayers().forEach((player) => {
            const death = player?.getDeathTask?.();
            if (!death?.countsAtShutdown()) return;
            let before: PlayerSave | null = null;
            try {
                before = PlayerSave.fromPlayer(player);
                const lying = ShutdownDeaths.ownStacks(player);
                ShutdownDeaths.settled.add(player);
                if (death.finishForShutdown()) {
                    // Taken up before they leave: an instance closes behind its last player, with what lies in it.
                    const left = ShutdownDeaths.takeUp(player, lying);
                    try {
                        // As their own next turn would: the place they died in lets go of them, or the login puts them back at its door.
                        player.leaveAreaBehind();
                    } finally {
                        ShutdownDeaths.giveBack(player, [...left, ...ShutdownDeaths.takeUp(player, lying)]);
                    }
                    return;
                }
                console.error(`[shutdown] The death of ${player.getUsername()} could not be finished. They are saved as they were before it.`);
            } catch (error) {
                console.error(`[shutdown] The death of ${player.getUsername()} could not be finished. They are saved as they were before it.`, error);
            }
            // Half a death may have moved items already: only the whole state from before it has each of them once.
            if (before) PlayerSave.saveAs(player, before);
        });
    }

    /** The shutdown was called off: these players play on as they are now. */
    public static resume(): void {
        const players = [...ShutdownDeaths.settled];
        ShutdownDeaths.settled.clear();
        for (const player of players) {
            PlayerSave.saveAs(player, null);
            PluginManager.emitCustomEvent("window-items:return", { player });
        }
    }

    /** By item, not by stack: a stack that is moved keeps its item. */
    private static ownStacks(player: Player): Map<Item, number> {
        return new Map(ShutdownDeaths.stacksOf(player).map((stack) => [stack.getItem(), stack.getItem().getAmount()]));
    }

    private static stacksOf(player: Player): ItemOnGround[] {
        return World.getItems().filter((stack) => !stack.isPendingRemoval() && stack.getOwner() === player.getUsername());
    }

    /**
     * Takes from the floor what the death left there for the player themselves (an Ultimate Ironman's pile, a kept item with
     * no room): the floor is not saved. Of a stack that lay there already only what the death added is taken.
     */
    private static takeUp(player: Player, lying: Map<Item, number>): Item[] {
        const items: Item[] = [];
        for (const stack of ShutdownDeaths.stacksOf(player)) {
            const item = stack.getItem();
            const amount = item.getAmount() - (lying.get(item) ?? 0);
            if (!(amount > 0)) continue;
            const taken = item.clone().setAmount(amount);
            if (amount === item.getAmount()) ItemOnGroundManager.deregister(stack);
            else {
                stack.setOldAmount(item.getAmount());
                item.decrementAmountBy(amount);
                ItemOnGroundManager.perform(stack, OperationType.ALTER);
            }
            items.push(taken);
        }
        return items;
    }

    /** In the inventory, and what has no room there waits for the next login. */
    private static giveBack(player: Player, items: Item[]): void {
        const inventory = player.getInventory();
        const waiting: Item[] = [];
        for (const item of items) {
            const amount = item.getAmount();
            const fits = inventory.getAddableAmount(item);
            if (fits > 0) inventory.add(item.clone().setAmount(fits), false);
            if (fits < amount) waiting.push(item.setAmount(amount - fits));
        }
        inventory.refreshItems();
        player.keepForNextLogin(waiting);
    }
}
