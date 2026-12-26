import { ItemOnGroundManager } from "../../../game/entity/impl/grounditem/ItemOnGroundManager";
import { CacheDefinitions } from "../../../game/cache/CacheDefinitions";
import { MapObjects } from "../../../game/entity/impl/object/MapObjects";
import { PrivateArea } from "../../../game/model/areas/impl/PrivateArea";
import { CrossFloor } from "../../../game/CrossFloor";
import { State } from "../../../game/entity/impl/grounditem/ItemOnGround";
import { ItemDefinition } from "../../../game/definition/ItemDefinition";
import { Animation } from "../../../game/model/Animation";
import { Graphic } from "../../../game/model/Graphic";
import { GraphicHeight } from "../../../game/model/GraphicHeight";
import { Item } from "../../../game/model/Item";
import { MAX_STACK_AMOUNT } from "../../../game/model/container/StackType";
import { Location } from "../../../game/model/Location";
import { MagicSpellbook } from "../../../game/model/MagicSpellbook";
import { Projectile } from "../../../game/model/Projectile";
import { Skill } from "../../../game/model/Skill";
import { Sound } from "../../../game/Sound";
import { Sounds } from "../../../game/Sounds";
import { ItemIdentifiers } from "../../../util/ItemIdentifiers";
import { World } from "../../../game/World";
import { PluginManager } from "../../../plugins/PluginManager";
import { CombatRange } from "../../../game/content/combat/CombatRange";
import { Spell } from "../../../game/content/combat/magic/Spell";
import { ArceuusItemSpells } from "../../../game/content/combat/magic/ArceuusItemSpells";
import { EffectSpells } from "../../../game/content/combat/magic/EffectSpells";
import { DialogueChainBuilder } from "../../../game/model/dialogues/builders/DialogueChainBuilder";
import { ItemStatementDialogue } from "../../../game/model/dialogues/entries/impl/ItemStatementDialogue";
import { OptionDialogue } from "../../../game/model/dialogues/entries/impl/OptionDialogue";
import { DialogueOption } from "../../../game/model/dialogues/DialogueOption";
import { Task } from "../../../game/task/Task";
import { TaskManager } from "../../../game/task/TaskManager";

export class MagicOnItemPacketListener {
  private static readonly LOW_ALCH_SPELL_ID = 1162;
  private static readonly HIGH_ALCH_SPELL_ID = 1178;
  private static readonly LOW_ALCH_LEVEL = 21;
  private static readonly HIGH_ALCH_LEVEL = 55;
  private static readonly LOW_ALCH_XP = 31;
  private static readonly HIGH_ALCH_XP = 65;
  private static readonly LOW_ALCH_FIRE_RUNES = 3;
  private static readonly HIGH_ALCH_FIRE_RUNES = 5;
  /** Wiki (High/Low Level Alchemy): a cast every 5 ticks, Low Level Alchemy every 3. */
  private static readonly HIGH_ALCH_CAST_TICKS = 5;
  private static readonly LOW_ALCH_CAST_TICKS = 3;
  /** human_castlowlvlalchemy / lowlvlalchemy_casting (rsprox 1098), the high-level pair (rsprox 3215). */
  private static readonly LOW_ALCH_ANIMATION = 712;
  private static readonly LOW_ALCH_GRAPHIC = 112;
  private static readonly HIGH_ALCH_ANIMATION = 713;
  private static readonly HIGH_ALCH_GRAPHIC = 113;
  /** The process cycle from which the next alchemy may be cast. */
  private static readonly ALCH_NEXT_CAST_ATTRIBUTE = "magic:alchemy-next-cast";
  /** An alchemy clicked during the last one's cast, cast as soon as it ends. */
  private static readonly ALCH_QUEUED_ATTRIBUTE = "magic:alchemy-queued";
  private static readonly TELEKINETIC_GRAB_SPELL_ID = 1168;
  private static readonly TELEKINETIC_GRAB_LEVEL = 33;
  private static readonly TELEKINETIC_GRAB_XP = 43;
  private static readonly TELEKINETIC_GRAB_RANGE = 10;
  private static readonly HUMAN_CASTTELEGRAB = 723;
  /**
   * telegrab_travel (143) on a ground item as recorded: it leaves 48 client cycles (20ms) after the cast and lands
   * at 90, whatever the distance (rsprox 227/00075, 227/00089, 227/00093, 242/912233: starttime=48, endtime=90).
   */
  private static readonly TELEKINETIC_GRAB_START_CYCLES = 48;
  private static readonly TELEKINETIC_GRAB_LANDS_CYCLES = 90;
  /**
   * Its heights, in the quarter units sendProjectile takes (it sends them x4): leaves at 140 and ends at 0 on the floor,
   * 80 on a table (every map_projanim_v2 of 143: 71 floor casts 140 to 0, 74 table casts 140 to 80, e.g. 233/00458
   * on the inactive table, 234/03270 at 2930,3515, 237/01108 at 1736,3168; map_projanim_v1 in 227/00075 sends 35 to 0).
   */
  private static readonly TELEKINETIC_GRAB_START_HEIGHT = 35;
  private static readonly TELEKINETIC_GRAB_END_HEIGHT = 0;
  private static readonly TELEKINETIC_GRAB_RAISED_END_HEIGHT = 20;
  /** telegrab_impact (144) as recorded (rsprox 227/00075 and others): delay 90, height 20. */
  private static readonly TELEKINETIC_GRAB_IMPACT = { delay: 90, height: 20 };
  /**
   * The same landing on an item that stands on a table: height 100 (rsprox 234/03270 at 2930,3515 and
   * 237/01108 at 1736,3168, every telegrab_impact on a table).
   */
  private static readonly TELEKINETIC_GRAB_RAISED_IMPACT_HEIGHT = 100;
  /** Interactive locs (centrepiece and diagonal) are the ones the client stands ground items on. */
  private static readonly ITEM_SUPPORT_LOC_TYPES = new Set<number>([10, 11]);
  /** How far back a loc's south-west tile can be and still cover the item's tile. */
  private static readonly ITEM_SUPPORT_REACH = 5;
  private static readonly AIR_STAVES = new Set<number>([1381, 1397, 1405, 6562, 6563, 3053, 3054]);
  private static readonly FIRE_STAVES = new Set<number>([1387, 1393, 1401, 3053, 3054]);

  /**
   * Whether a loc that holds items up (a table: an interactive loc with supportitems, not one marked inactive) covers the tile,
   * as the client raises a ground item onto it. A loc's size turns with it on its odd faces.
   */
  private static holdsItemsUp(tile: Location, area: PrivateArea | null): boolean {
    const reach = MagicOnItemPacketListener.ITEM_SUPPORT_REACH;
    for (let dx = 0; dx < reach; dx++) {
      for (let dy = 0; dy < reach; dy++) {
        const origin = new Location(tile.getX() - dx, tile.getY() - dy, tile.getZ());
        for (const object of MapObjects.getObjectsAt(origin, area)) {
          if (!MagicOnItemPacketListener.ITEM_SUPPORT_LOC_TYPES.has(object.getType())) continue;
          const loc = CacheDefinitions.getObject(object.getId());
          // An inactive one (wild_table_inactive, 30171, at 3018,10353) lands at the floor's 20 (rsprox 233/00458).
          if (!loc || loc.supportItems !== 1 || loc.isInteractive === 0) continue;
          const turned = (object.getFace() & 1) === 1;
          const width = turned ? loc.sizeY : loc.sizeX;
          const length = turned ? loc.sizeX : loc.sizeY;
          if (dx < width && dy < length) return true;
        }
      }
    }
    return false;
  }

  public resolveSpellId(name: string | undefined): number {
    switch (name?.trim().toLowerCase()) {
      case "low level alchemy":
        return MagicOnItemPacketListener.LOW_ALCH_SPELL_ID;
      case "high level alchemy":
        return MagicOnItemPacketListener.HIGH_ALCH_SPELL_ID;
      case "telekinetic grab":
        return MagicOnItemPacketListener.TELEKINETIC_GRAB_SPELL_ID;
      case "basic reanimation":
        return ArceuusItemSpells.BASIC_REANIMATION;
      case "adept reanimation":
        return ArceuusItemSpells.ADEPT_REANIMATION;
      case "expert reanimation":
        return ArceuusItemSpells.EXPERT_REANIMATION;
      case "master reanimation":
        return ArceuusItemSpells.MASTER_REANIMATION;
      default:
        return -1;
    }
  }

  private hasInfiniteAirRune(player: any): boolean {
    const weapon = player?.getEquipment?.()?.getWeapon?.();
    const weaponId = weapon?.getId?.() ?? -1;
    return MagicOnItemPacketListener.AIR_STAVES.has(weaponId);
  }

  private hasInfiniteFireRune(player: any): boolean {
    const weapon = player?.getEquipment?.()?.getWeapon?.();
    const weaponId = weapon?.getId?.() ?? -1;
    return MagicOnItemPacketListener.FIRE_STAVES.has(weaponId);
  }

  private runeCosts(player: any, spellId: number, costs: Item[]): Item[] {
    const paid = costs.filter(item => PluginManager.emitSpellRuneBypass(
      player, MagicSpellbook.NORMAL, spellId, item.getId()
    ) !== true && !(item.getId() === ItemIdentifiers.AIR_RUNE && this.hasInfiniteAirRune(player))
      && !(item.getId() === ItemIdentifiers.FIRE_RUNE && this.hasInfiniteFireRune(player)));
    if (paid.length === 0) return paid;
    // As Spell.itemsToConsume: content may change what is paid (combination runes). No Spell object here.
    const cost = { player, spell: null, spellId, items: paid, covered: costs.filter(item => !paid.includes(item)) };
    PluginManager.emitCustomEvent("magic:spell-cost", cost);
    return Array.isArray(cost.items) ? cost.items : paid;
  }

  private hasRunes(player: any, costs: Item[]): boolean {
    const missing = Spell.inventoryShortfall(player, costs);
    return missing.length === 0 || PluginManager.checkSpellRuneSource(player, missing);
  }

  private consumeRunes(player: any, costs: Item[]): void {
    const missing = Spell.inventoryShortfall(player, costs);
    for (const item of costs) player.getInventory().deleteNumber(item.getId(), item.getAmount());
    if (missing.length) PluginManager.consumeSpellRuneSource(player, missing);
  }

  private canReceiveGroundItem(player: any, item: Item): boolean {
    return ItemOnGroundManager.inventoryCapacity(player, item) > 0;
  }

  public castGroundItem(player: any, groundItemId: number, x: number, y: number, spellId: number): void {
    if (spellId !== MagicOnItemPacketListener.TELEKINETIC_GRAB_SPELL_ID) {
      return;
    }
    if (!player || player.getHitpoints?.() <= 0) {
      return;
    }
    // A standard-book spell, as alchemy checks: the packet names the spell id, whatever book the player is on.
    if (player.getSpellbook?.()?.getInterfaceId?.() !== MagicSpellbook.NORMAL.getInterfaceId()) {
      return;
    }
    if (!player.getClickDelay().elapsedTime(500)) {
      return;
    }
    if (player.getSkillManager().getCurrentLevel(Skill.MAGIC) < MagicOnItemPacketListener.TELEKINETIC_GRAB_LEVEL) {
      player.sendMessage(
        `You need a Magic level of ${MagicOnItemPacketListener.TELEKINETIC_GRAB_LEVEL} to cast this spell.`
      );
      return;
    }
    const runes = this.runeCosts(player, spellId, [
      new Item(ItemIdentifiers.LAW_RUNE, 1), new Item(ItemIdentifiers.AIR_RUNE, 1)
    ]);
    if (!this.hasRunes(player, runes)) {
      player.sendMessage(Spell.missingItemsMessage(player, Spell.inventoryShortfall(player, runes)));
      return;
    }

    const groundItem = this.findVisibleGroundItem(player, groundItemId, x, y);
    if (!groundItem) {
      player.sendMessage("Nothing interesting happens.");
      return;
    }
    const position = groundItem.getPosition().clone();
    if (!this.withinTelegrabRange(player, position)) {
      // Out of approach distance: walk in and resolve the cast on arrival, rather
      // than rejecting the click outright.
      const approachTile = new Location(x, y, player.getLocation().getZ());
      player.getMovementQueue().walkToTile(
        approachTile,
        () => {
          // A trade that opened, a teleport or a death on the way ends the cast.
          if (player.busy()) return;
          this.castGroundItem(player, groundItemId, x, y, spellId);
        },
        (entity: any) => {
          const target = this.findVisibleGroundItem(entity, groundItemId, x, y);
          return !!target && this.withinTelegrabRange(entity, target.getPosition());
        },
        { failWhenUnreachable: true }
      );
      return;
    }

    if (!this.canGrabGroundItem(player, groundItem)) return;
    if (ItemOnGroundManager.pickupHandled(player, groundItem, "telegrab", true)) return;
    if (!this.canReceiveGroundItem(player, ItemOnGroundManager.rewardItem(player, groundItem, "telegrab"))) {
      player.getInventory().full();
      return;
    }

    this.consumeRunes(player, runes);
    Spell.endSpellbookSwap(player);
    player.getSkillManager().stopSkillable();

    player.setPositionToFace(position);
    player.performAnimation(new Animation(MagicOnItemPacketListener.HUMAN_CASTTELEGRAB));
    player.performGraphic(new Graphic(142, GraphicHeight.HIGH));
    const raised = MagicOnItemPacketListener.holdsItemsUp(position, player.getPrivateArea());
    // OSRS has used one travel time whatever the distance since May 2024.
    new Projectile(
      player.getLocation().clone(),
      position.clone(),
      null,
      143,
      MagicOnItemPacketListener.TELEKINETIC_GRAB_START_CYCLES,
      MagicOnItemPacketListener.TELEKINETIC_GRAB_LANDS_CYCLES,
      MagicOnItemPacketListener.TELEKINETIC_GRAB_START_HEIGHT,
      raised ? MagicOnItemPacketListener.TELEKINETIC_GRAB_RAISED_END_HEIGHT : MagicOnItemPacketListener.TELEKINETIC_GRAB_END_HEIGHT,
      player.getPrivateArea()
    ).sendProjectile();
    const impactHeight = raised
      ? MagicOnItemPacketListener.TELEKINETIC_GRAB_RAISED_IMPACT_HEIGHT
      : MagicOnItemPacketListener.TELEKINETIC_GRAB_IMPACT.height;
    player.getPacketSender().sendGlobalGraphic(
      Graphic.delayed(144, MagicOnItemPacketListener.TELEKINETIC_GRAB_IMPACT.delay, impactHeight), position
    );
    Sounds.sendSound(player, Sound.TELEKINETIC_GRAB);
    player.getClickDelay().reset();
    // The cast itself, before the item comes away: what reacts to the grab rather than its landing.
    PluginManager.emitCustomEvent("magic:telekinetic-grab-cast", { player, groundItem, itemId: groundItemId, position: position.clone() });

    // The item comes away when the projectile lands, not on the cast; the grab doesn't stall the
    // player, and anyone can still take the item first.
    const listener = this;
    const casterFloor = player.getLocation().getZ();
    TaskManager.submit(new class extends Task {
      // Not keyed to the player, so walking off or clicking doesn't cancel a grab already flying.
      constructor() { super(Math.ceil(MagicOnItemPacketListener.TELEKINETIC_GRAB_LANDS_CYCLES / 30), false); }
      execute(): void {
        this.stop();
        listener.landGroundItemGrab(player, groundItemId, position, casterFloor);
      }
    });
  }

  /**
   * Whether the item has a Take option on the ground. One without it (a smouldering heart's only option is Crush) is out
   * of the spell's reach too (Wiki: Smouldering heart, Bull bones, Worn journal); every item of the recorded casts has it.
   */
  private static canBeTaken(itemId: number): boolean {
    const options = CacheDefinitions.getItem(itemId)?.groundActions;
    return !options || options.includes("Take");
  }

  /** Generic permission query shared by cast and arrival checks. */
  private canGrabGroundItem(player: any, groundItem: any): boolean {
    const denial = groundItem.pickupReplacement?.telegrabDenial;
    if (denial) {
      player.sendMessage(denial);
      return false;
    }
    if (!MagicOnItemPacketListener.canBeTaken(groundItem.getItem().getId())) {
      player.sendMessage("I can't use Telekinetic Grab on this object.");
      return false;
    }
    const request = { player, groundItem, allow: true };
    PluginManager.emitCustomEvent("magic:can-telekinetic-grab", request);
    return request.allow !== false;
  }

  private withinTelegrabRange(player: any, position: Location): boolean {
    if (player.getLocation().getZ() === position.getZ()) {
      return CombatRange.withinApproachDistance(
        player, position, MagicOnItemPacketListener.TELEKINETIC_GRAB_RANGE,
      );
    }
    return CrossFloor.visible(
      player.getLocation(), position, MagicOnItemPacketListener.TELEKINETIC_GRAB_RANGE,
    );
  }

  /** The telegrab projectile has landed: the item is taken if it is still there. */
  private landGroundItemGrab(player: any, groundItemId: number, position: Location, casterFloor = position.getZ()): void {
    if (!player.isRegistered?.() || player.getHitpoints?.() <= 0) {
      return;
    }
    if (casterFloor === position.getZ()
      ? player.getLocation().getZ() !== casterFloor
      : !this.withinTelegrabRange(player, position)) {
      player.sendMessage("Your telegrab fizzles as you move too far away.");
      return;
    }
    player.getSkillManager().addExperiences(Skill.MAGIC, MagicOnItemPacketListener.TELEKINETIC_GRAB_XP);
    const groundItem = this.findVisibleGroundItem(
      player, groundItemId, position.getX(), position.getY(), position.getZ(),
    );
    if (!groundItem) {
      player.sendMessage("Too late - it's gone!");
      return;
    }
    if (!this.canGrabGroundItem(player, groundItem)) return;
    // Room first: a pickup handler may count the item as taken.
    if (!this.canReceiveGroundItem(player, ItemOnGroundManager.rewardItem(player, groundItem, "telegrab"))) {
      player.getInventory().full();
      return;
    }
    if (ItemOnGroundManager.pickupHandled(player, groundItem, "telegrab")) return;
    if (ItemOnGroundManager.transferToInventory(player, groundItem, "telegrab") <= 0) return;
    PluginManager.emitCustomEvent("magic:telekinetic-grab", { player, itemId: groundItemId, position });
  }

  private isAlchSpell(spellId: number): boolean {
    return (
      spellId === MagicOnItemPacketListener.LOW_ALCH_SPELL_ID ||
      spellId === MagicOnItemPacketListener.HIGH_ALCH_SPELL_ID
    );
  }

  /**
   * One alchemy cast on the item in `slot`. A cast clicked before the last one has finished
   * waits for it (Wiki: "If you cast a second alchemy spell before your last one finishes, it's
   * now queued up"); a later click replaces the waiting one. An untradeable item asks first, as
   * live does (rsprox 3215): "That item cannot be traded." beside it, then Proceed/Cancel.
   * "magic:alchemy-warning" { player, item, itemId, spellId, high, text, box } lets the All Settings
   * warnings change that line: a valuable item's, or none (`text` null) to cast without asking.
   * `box` is a whole question of its own, shown alone without the "Really cast" line, and asks
   * whatever `text` says (a clue scroll's "Wouldn't you rather solve the clue?", rsprox 1000473).
   */
  private castAlchemy(player: any, spellId: number, slot: number, itemId: number, confirmed = false, source?: unknown, automatic = false): void {
    const inventory = player.getInventory();
    const clickedItem = inventory.getItems()[slot];
    if (!clickedItem || clickedItem.getId() !== itemId) {
      return;
    }
    // Alchemy takes the first equivalent copy in inventory order. Keep custom-state and
    // preset items separate, using the same ID/metadata matching as inventory stacking.
    const meta = JSON.stringify(clickedItem.getMeta?.() ?? null);
    const alchemySlot = inventory.getItems().findIndex((held: Item) => held?.getId() === itemId
      && JSON.stringify(held.getMeta?.() ?? null) === meta);
    const item = inventory.getItems()[alchemySlot];
    const isHighAlch = spellId === MagicOnItemPacketListener.HIGH_ALCH_SPELL_ID;
    const spell = isHighAlch ? EffectSpells.HIGH_ALCHEMY : EffectSpells.LOW_ALCHEMY;
    const requiredLevel = isHighAlch
      ? MagicOnItemPacketListener.HIGH_ALCH_LEVEL
      : MagicOnItemPacketListener.LOW_ALCH_LEVEL;
    const fireRunesRequired = isHighAlch
      ? MagicOnItemPacketListener.HIGH_ALCH_FIRE_RUNES
      : MagicOnItemPacketListener.LOW_ALCH_FIRE_RUNES;
    const experience = isHighAlch
      ? MagicOnItemPacketListener.HIGH_ALCH_XP
      : MagicOnItemPacketListener.LOW_ALCH_XP;
    const definition = item.getDefinition?.();
    const warning = { player, item, itemId, spellId, high: isHighAlch,
      text: definition.isTradeable?.() ? null as string | null : "That item cannot be traded.",
      box: null as string | null };
    if (!confirmed) PluginManager.emitCustomEvent("magic:alchemy-warning", warning);

    // Untradeable items alch too, after a warning (rsprox 3215: Iban's staff for 12 coins); only
    // the server's own untradeable flag (PvP preset items) keeps an item out. A plugin that turns
    // the cast into something else clears `confirm`, `keepItem` and `recast`.
    const policy = { player, itemId, spellId, high: isHighAlch, allowed: !item.isUntradeable?.()
      && (definition.isAlchable?.() ?? (definition.getHighAlchValue() > 0 && definition.getLowAlchValue() > 0)),
      coins: isHighAlch ? definition.getHighAlchValue() : definition.getLowAlchValue(),
      castTicks: isHighAlch ? MagicOnItemPacketListener.HIGH_ALCH_CAST_TICKS : MagicOnItemPacketListener.LOW_ALCH_CAST_TICKS,
      confirm: [warning.text, warning.box].some(line => typeof line === "string" && line.length > 0),
      // Content may lower the level, waive the runes, keep the item or cast again on what is left (a league relic).
      requiredLevel, freeRunes: false, keepItem: false, recast: false,
      // The cast's own animation and graphic (a cosmetic override may swap them).
      animation: isHighAlch ? MagicOnItemPacketListener.HIGH_ALCH_ANIMATION : MagicOnItemPacketListener.LOW_ALCH_ANIMATION,
      graphic: isHighAlch ? MagicOnItemPacketListener.HIGH_ALCH_GRAPHIC : MagicOnItemPacketListener.LOW_ALCH_GRAPHIC };
    PluginManager.emitCustomEvent("magic:alchemy-policy", policy);
    // `pause`: a relic's automatic cast waits a tick (Golden God: paused during production skilling, tried again on the
    // next tick); the keep roll it made is made again then.
    if (automatic && (policy as any).pause === true) {
      this.queueAlchemy(player, { spellId, slot, itemId, item: inventory.getItems()[slot], source, automatic: true }, 1);
      return;
    }
    // Content may cast faster ("skills:action-interval", a league relic's 2-tick pace), from the pace the policy settled on.
    const pace = { player, skill: Skill.MAGIC, kind: "alchemy", ticks: policy.castTicks };
    PluginManager.emitCustomEvent("skills:action-interval", pace);
    policy.castTicks = Math.max(1, pace.ticks | 0);
    if (player.getSkillManager().getCurrentLevel(Skill.MAGIC) < policy.requiredLevel) {
      player.sendMessage(`You need a Magic level of ${policy.requiredLevel} to cast this spell.`);
      return;
    }
    // Zone rules (Pest Control) ride the same hook as every other spell.
    if (PluginManager.emitSpellDisabled(player, MagicSpellbook.NORMAL, spellId, spell) === true) {
      return;
    }
    // rsprox 910506: coins have their own line.
    if (itemId === ItemIdentifiers.COINS) {
      player.sendMessage("Coins are already made of gold.");
      return;
    }
    if (!policy.allowed || !Number.isSafeInteger(policy.coins) || policy.coins < 0) {
      player.sendMessage("This spell can not be cast on this item.");
      return;
    }
    const runes = policy.freeRunes === true ? [] : this.runeCosts(player, spellId, [
      new Item(ItemIdentifiers.NATURE_RUNE, 1), new Item(ItemIdentifiers.FIRE_RUNE, fireRunesRequired)
    ]);
    // Content can fund a cast through a validated alternative source. Resolve again
    // after a confirmation/queue; no payment is committed until the item is converted.
    const payment = { player, item, itemId, slot: alchemySlot, spellId, source, high: isHighAlch, coins: policy.coins,
      hasRunes: this.hasRunes(player, runes), allowed: source === undefined,
      free: false, experience, allowAnySpellbook: false, keepTab: false,
      validate: undefined as (() => boolean) | undefined,
      commit: undefined as (() => void) | undefined };
    PluginManager.emitCustomEvent("magic:alchemy-payment", payment);
    if (!payment.allowed || payment.validate?.() === false) return;
    if (!payment.free && !payment.hasRunes) {
      // Names the first rune short, in the cache spell's order (nature, then fire), as every
      // other spell does (Spell.missingItemsMessage).
      player.sendMessage(Spell.missingItemsMessage(player, Spell.inventoryShortfall(player, runes)));
      return;
    }
    // A relic's automatic recast keeps going on another spellbook: Leagues V recordings 227/00075 (Lunar ticks
    // 10720-10941, 43 casts at 517,500 coins) and 227/00086 (Lunar ticks 11716-11860); Wiki, Golden God: "Automatic
    // alching will keep going if you switch spellbooks". Only the clicked cast needs the standard book open.
    if (!payment.allowAnySpellbook && !automatic
      && player.getSpellbook()?.getInterfaceId?.() !== MagicSpellbook.NORMAL.getInterfaceId()) {
      return;
    }
    // An existing matching coin stack cannot overflow, even when other slots are free.
    // A new stack may instead use a slot released by the item or spent runes.
    if (policy.coins > 0) {
      const coins = new Item(ItemIdentifiers.COINS, policy.coins);
      const matchingCoins = inventory.getItems().some((held: any) => held?.getId?.() === ItemIdentifiers.COINS
        && JSON.stringify(held.getMeta?.() ?? null) === JSON.stringify(coins.getMeta() ?? null));
      const fitsNow = inventory.getAddableAmount(coins) === policy.coins;
      const freesItemSlot = policy.keepItem !== true && (item.getAmount?.() ?? 1) === 1;
      const freesRuneSlot = !payment.free && runes.some(rune => {
        const held = inventory.getAmount?.(rune.getId()) ?? 0;
        return held > 0 && held <= rune.getAmount();
      });
      if (!fitsNow && (matchingCoins || policy.coins > MAX_STACK_AMOUNT || !(freesItemSlot || freesRuneSlot))) {
        player.sendMessage("You don't have enough inventory space.");
        return;
      }
    }
    if (!confirmed && policy.confirm) {
      this.confirmAlchemy(player, spellId, slot, itemId, definition.getName(), clickedItem, warning.text as string, source, warning.box);
      return;
    }
    const now = World.getProcessCycle();
    const nextCast = Number(player.getAttribute(MagicOnItemPacketListener.ALCH_NEXT_CAST_ATTRIBUTE) ?? 0);
    if (now < nextCast) {
      this.queueAlchemy(player, { spellId, slot, itemId, item: clickedItem, source }, nextCast - now);
      return;
    }

    if (inventory.getItems()[slot] !== clickedItem || inventory.getItems()[alchemySlot] !== item
      || payment.validate?.() === false) return;
    if (policy.keepItem !== true) inventory.deleteAtSlot(alchemySlot, 1);
    if (!payment.free) this.consumeRunes(player, runes);
    // Only a cast from the spellbook is the swap's one spell: the Explorer's ring panel's own alchemy, which any book
    // may use (allowAnySpellbook), leaves a Spellbook Swap alone. A relic's automatic recast ends it: recording
    // 227/00086 tick 11349, the swap's standard book returns to Lunar on the tick the automatic High Alchemy lands.
    if (!payment.allowAnySpellbook) Spell.endSpellbookSwap(player);
    player.setAttribute(MagicOnItemPacketListener.ALCH_NEXT_CAST_ATTRIBUTE, now + policy.castTicks);
    // "magic:item-spell-cast" { player, spell }: an alchemy cast on an item (a league's "Cast Low
    // Level Alchemy"); combat casts report "magic:cast-committed" instead.
    PluginManager.emitCustomEvent("magic:item-spell-cast", { player, spell });

    player.performAnimation(new Animation(policy.animation));
    Sounds.sendSound(player, isHighAlch ? Sound.HIGH_ALCHEMY : Sound.LOW_ALCHEMY);
    if (policy.coins > 0) inventory.adds(ItemIdentifiers.COINS, policy.coins);
    payment.commit?.();
    // `coins`: what the cast paid (a league's "Convert an item into at least 500 coins").
    PluginManager.emitCustomEvent("magic:alchemy-completed", { player, itemId, spellId, coins: policy.coins });
    player.performGraphic(new Graphic(policy.graphic, GraphicHeight.HIGH));
    if (payment.experience > 0) player.getSkillManager().addExperiences(Skill.MAGIC, payment.experience);
    // Only a clicked cast opens the spellbook: a relic's automatic recast leaves the open tab alone (Leagues V
    // recordings 227/00075: 14 clicked casts, 13 toplevel_sidebutton_switch 6, none among the automatic ones;
    // 227/00086: 4 and 4).
    if (!payment.keepTab && !automatic) player.getPacketSender().sendTab(6);
    // Cast again on what is left in the slot, once this cast ends (a league relic's automatic alchemy).
    if (policy.recast === true && inventory.getItems()[slot]?.getId() === itemId) {
      this.queueAlchemy(player, { spellId, slot, itemId, item: inventory.getItems()[slot], source, automatic: true }, policy.castTicks);
    }
  }

  /** The waiting cast is cast once the current one ends; only one waits at a time. */
  private queueAlchemy(player: any, cast: { spellId: number; slot: number; itemId: number; item: any; source?: unknown; automatic?: boolean }, ticks: number): void {
    const waiting = player.getAttribute(MagicOnItemPacketListener.ALCH_QUEUED_ATTRIBUTE);
    player.setAttribute(MagicOnItemPacketListener.ALCH_QUEUED_ATTRIBUTE, cast);
    if (waiting) {
      return;
    }
    const listener = this;
    TaskManager.submit(new class extends Task {
      constructor() { super(ticks, false); }
      execute(): void {
        this.stop();
        const queued = player.getAttribute(MagicOnItemPacketListener.ALCH_QUEUED_ATTRIBUTE);
        player.setAttribute(MagicOnItemPacketListener.ALCH_QUEUED_ATTRIBUTE, null);
        if (!queued || !player.isRegistered?.() || player.getHitpoints?.() <= 0) {
          return;
        }
        if (player.getInventory().getItems()[queued.slot] !== queued.item) return;
        // A dialogue, menu or prompt opened while a clicked cast waited drops it: cast under a hand-in's dialogue, it
        // would alch the item the dialogue had checked and the dialogue would still pay. A relic's automatic recast
        // carries on (Wiki, Golden God: actions that would normally cancel Alchemy don't while it casts automatically).
        const sender = player.getPacketSender?.();
        if (!queued.automatic
          && (player.hasBlockingInterface?.() || sender?.hasInputPrompt?.())) return;
        listener.castAlchemy(player, queued.spellId, queued.slot, queued.itemId, true, queued.source, queued.automatic === true);
      }
    });
  }

  private confirmAlchemy(player: any, spellId: number, slot: number, itemId: number, itemName: string, item: any, reason: string, source?: unknown, box?: string | null): void {
    const spellName = spellId === MagicOnItemPacketListener.HIGH_ALCH_SPELL_ID ? "High Level Alchemy" : "Low Level Alchemy";
    const warning = typeof box === "string" && box.length > 0 ? box : `${reason}<br>Really cast ${spellName} on it?`;
    // The item box copies its text to the chat once, as a message-box line (rsprox 3215, 1000473).
    const chain = new DialogueChainBuilder()
      .add(new ItemStatementDialogue(0, itemId, warning))
      .add(new OptionDialogue(1, {
        executeOption: (option: DialogueOption) => {
          player.getPacketSender().sendInterfaceRemoval();
          if ((option as number) === 1 && player.getInventory().getItems()[slot] === item)
            this.castAlchemy(player, spellId, slot, itemId, true, source);
        },
      }, `Proceed to cast ${spellName} on it.`, "Cancel the alchemy spell.").setTitle(itemName));
    player.getDialogueManager().startDialogues(chain);
  }

  private findVisibleGroundItem(player: any, groundItemId: number, x: number, y: number, z?: number): any | null {
    const candidates = World.getItems().filter((item) => {
      if (!item || item.isPendingRemoval?.()) {
        return false;
      }
      if (item.getItem?.().getId?.() !== groundItemId) {
        return false;
      }
      const position = item.getPosition?.();
      if (position?.getX?.() !== x || position?.getY?.() !== y) {
        return false;
      }
      if (z !== undefined && position.getZ?.() !== z) {
        return false;
      }
      if (item.getPrivateArea?.() !== player.getPrivateArea?.()) {
        return false;
      }
      if (!CrossFloor.visible(player.getLocation(), position, 64)) return false;
      if (item.getState?.() === State.SEEN_BY_PLAYER && item.getOwner?.() !== player.getUsername?.()) {
        return false;
      }
      return ItemOnGroundManager.canSee(player, item);
    });
    // The highest floor first, and on it the stack that Take would pick up.
    const top = Math.max(...candidates.map((item) => item.getPosition().getZ()));
    return ItemOnGroundManager.ownFirst(player, candidates.filter((item) => item.getPosition().getZ() === top));
  }

  public castOnItem(player: any, spellId: number, itemId: number, slot: number, source?: unknown): boolean {
    if (PluginManager.emitCanUseItem(player, itemId, "magic") === false) {
      return true;
    }
    if (ArceuusItemSpells.castOnItem(player, spellId, itemId, slot)) {
      return true;
    }
    if (
      !player ||
      slot < 0 ||
      slot >= player.getInventory().capacity() ||
      !this.isAlchSpell(spellId)
    ) {
      return false;
    }
    const item = player.getInventory().getItems()[slot];
    if (!item || item.getId() !== itemId) {
      return false;
    }
    this.castAlchemy(player, spellId, slot, itemId, false, source);
    return true;
  }

}
