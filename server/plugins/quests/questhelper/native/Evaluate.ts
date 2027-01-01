// The exported graph is shared. Only the session remembers dialogue, latches and locks.
type Data = Record<string, any>;
type Ref = { ref: number };
type Graph = { nodes: Data[]; stages: [number, Ref][] };
export type Memory = { passed?: Record<number, boolean>; path?: number[]; locked?: Record<number, boolean> };
type Result = boolean | undefined;

export function supportsCondition(n: Data): boolean {
  switch (n.type) {
    case "requirements.conditional.Conditions":
    case "requirements.item.ItemRequirements":
      return ["AND", "OR", "NOR", "NAND"].includes(n.logicType);
    case "requirements.item.ItemRequirement": return !n.isChargedItem;
    case "requirements.npc.DialogRequirement": return !n.mustBeActive;
    case "requirements.ChatMessageRequirement": return !n.invalidateRequirement && !n.condition;
    case "requirements.widget.WidgetTextRequirement":
    case "requirements.widget.WidgetPresenceRequirement": return n.childChildId === -1 && !n.checkChildren;
    case "requirements.player.FreeInventorySlotRequirement": return n.inventoryID === 93;
    case "requirements.item.ItemOnTileRequirement":
    case "requirements.player.InInstanceRequirement":
    case "requirements.npc.NpcHintArrowRequirement":
    case "requirements.conditional.NpcCondition":
    case "requirements.conditional.ObjectCondition":
    case "requirements.ManualRequirement":
    case "requirements.var.VarplayerRequirement":
    case "requirements.var.VarbitRequirement":
    case "requirements.zone.ZoneRequirement": return true;
    default: return false;
  }
}

function compare(value: number, op: string, target: number): Result {
  switch (op) {
    case "EQUAL": return value === target;
    case "NOT_EQUAL": return value !== target;
    case "GREATER": return value > target;
    case "GREATER_EQUAL": return value >= target;
    case "LESS": return value < target;
    case "LESS_EQUAL": return value <= target;
  }
}

function inside(point: Data, zone: Data): boolean {
  return point.x >= zone.minX && point.x <= zone.maxX && point.y >= zone.minY && point.y <= zone.maxY
    && point.plane >= zone.minPlane && point.plane <= zone.maxPlane;
}

// Match SnapshotClient.indexWidgetTree, including the first occurrence of a repeated id.
function findWidget(widgets: Data[], id: number): Data | undefined {
  for (const widget of widgets) {
    if (!widget) continue;
    if (widget.id === id) return widget;
    for (const key of ["children", "staticChildren", "dynamicChildren", "nestedChildren"]) {
      if (!Array.isArray(widget[key])) continue;
      const child = findWidget(widget[key], id);
      if (child) return child;
    }
  }
}

function matchesDialog(n: Data, line: string): boolean {
  const text = line.replace(/<[^>]*>/g, "").replace(/\u00a0/g, " ");
  return (!n.talkerName || text.includes(n.talkerName + "|")) && n.text.some((part: string) => text.includes(part));
}

function rememberMessages(graph: Graph, snapshot: Data, memory: Memory, events: Data[]) {
  const lines = snapshot.dialogueHistory ?? [];
  const chat = events.filter(e => e.type === "chatMessage" && typeof e.message === "string");
  if (!lines.length && !chat.length) return;
  const passed = memory.passed ??= {};
  graph.nodes.forEach((n, id) => {
    if (n.type === "requirements.npc.DialogRequirement") {
      if (lines.some((line: string) => matchesDialog(n, line)) || chat.some(e => {
        const type = e.typeId ?? e.chatType;
        return (type === "DIALOG" || type === 114 || (n.allowMesbox && (type === "MESBOX" || type === 115)))
          && matchesDialog(n, e.message);
      })) passed[id] = true;
    } else if (n.type === "requirements.ChatMessageRequirement" && supportsCondition(n)) {
      if (chat.some(e => ["GAMEMESSAGE", "ENGINE", "SPAM", 0, 4, 105].includes(e.typeId ?? e.chatType ?? 0)
        && n.messages.some((part: string) => e.message.includes(part)))) passed[id] = true;
    }
  });
}

export function checkRequirement(graph: Graph, ref: number, snapshot: Data, memory: Memory = {}): Result {
  const visiting = new Set<number>();
  function check(id: number): Result {
    const n = graph.nodes[id];
    if (!n || !supportsCondition(n) || visiting.has(id)) return undefined;
    if (memory.passed?.[id]) return true;
    visiting.add(id);
    const result = evaluate(n);
    visiting.delete(id);
    if (result && n.onlyNeedToPassOnce && !n.operation) (memory.passed ??= {})[id] = true;
    return result;
  }

  function evaluate(n: Data): Result {
    const point = snapshot.localPlayer;
    switch (n.type) {
      case "requirements.conditional.Conditions":
      case "requirements.item.ItemRequirements": {
        const parts: Result[] = (n.conditions ?? n.itemRequirements ?? []).map((part: Ref | null) =>
          part ? check(part.ref) : !!n.conditions);
        if (parts.includes(undefined)) return undefined;
        const count = parts.filter(Boolean).length;
        if (n.operation) return compare(count, n.operation, n.quantity);
        switch (n.logicType) {
          case "AND": return count === parts.length;
          case "NAND": return count < parts.length;
          case "OR": return count > 0;
          case "NOR": return count === 0;
        }
        return undefined;
      }
      case "requirements.item.ItemRequirement": {
        const ids = new Set([n.id, ...(n.alternateItems ?? [])]);
        let total = 0;
        const count = (items: Data[] = []) => {
          for (const item of items) if (ids.has(item.id)) total += item.quantity;
        };
        if (!n.mustBeEquipped) count(snapshot.inventory);
        if (!n.mustBeUnequipped) count(snapshot.equipment);
        if (n.shouldCheckBank) count(snapshot.bank);
        if (total >= n.quantity) return true;
        return n.additionalOptions ? check(n.additionalOptions.ref) : false;
      }
      case "requirements.var.VarbitRequirement":
      case "requirements.var.VarplayerRequirement": {
        const value = n.varbitID != null ? snapshot.varbits?.[n.varbitID] : snapshot.varps?.[n.varPlayerID];
        if (!Number.isInteger(value)) return undefined;
        if (n.bitPosition >= 0) return Boolean(value & (1 << n.bitPosition)) === n.bitIsSet;
        const shifted = n.bitShiftRight >= 0 ? value >> n.bitShiftRight : value;
        const values: number[] = n.values ?? [n.requiredValue];
        return values.some(v => compare(shifted, n.operation, v));
      }
      case "requirements.zone.ZoneRequirement":
        if (!point || snapshot.instanceTemplateChunks) return undefined;
        return n.zones.some((zone: Ref) => inside(point, graph.nodes[zone.ref])) === n.checkInZone;
      case "requirements.item.ItemOnTileRequirement": {
        const tile = graph.nodes[n.definedPoint?.ref]?.worldPoint;
        if (!point || (n.definedPoint && (!tile || snapshot.instanceTemplateChunks))) return undefined;
        return snapshot.groundItems?.some((i: Data) => i.plane === point.plane && n.itemID.includes(i.id)
          && (!tile || (tile[0] === i.x && tile[1] === i.y && tile[2] === i.plane)));
      }
      case "requirements.npc.NpcHintArrowRequirement":
        if (n.zone && snapshot.instanceTemplateChunks) return undefined;
        if (!Number.isInteger(snapshot.hintArrowNpcIndex)) return undefined;
        return snapshot.npcs?.some((npc: Data) => npc.index === snapshot.hintArrowNpcIndex
          && n.npcIDs.includes(npc.id) && (!n.zone || inside(npc, graph.nodes[n.zone.ref])));
      case "requirements.conditional.NpcCondition":
        if (n.zone && snapshot.instanceTemplateChunks) return undefined;
        return snapshot.npcs?.some((npc: Data) => npc.id === n.npcID && (!n.zone ||
          (inside(npc, graph.nodes[n.zone.ref]) && (n.animationIDRequired == null || npc.animation === n.animationIDRequired))));
      case "requirements.conditional.ObjectCondition":
        if (!point || snapshot.instanceTemplateChunks) return undefined;
        return snapshot.objects?.some((o: Data) => o.plane === point.plane
          && (n.objectIDs.includes(-1) || n.objectIDs.includes(o.id))
          && (!n.onlyCheckGameObjects || o.type == null || o.type === "game" || (o.type >= 9 && o.type !== 22))
          && (!n.zone || inside(o, graph.nodes[n.zone.ref]))
          && (n.maxDistanceFromPlayer === -1 || Math.max(Math.abs(o.x - point.x), Math.abs(o.y - point.y)) < n.maxDistanceFromPlayer));
      case "requirements.widget.WidgetPresenceRequirement":
      case "requirements.widget.WidgetTextRequirement": {
        if (!Array.isArray(snapshot.widgets)) return undefined;
        const widget = findWidget(snapshot.widgets, (n.groupId << 16) | n.childId);
        return !!widget && (!n.text || (!widget.hidden && n.text.some((text: string) => widget.text?.includes(text))));
      }
      case "requirements.player.FreeInventorySlotRequirement":
        return 28 - snapshot.inventory.filter((i: Data) => i.id >= 0 && i.quantity > 0).length >= n.numSlotsFree;
      case "requirements.player.InInstanceRequirement": return !!snapshot.instanceTemplateChunks;
      case "requirements.ManualRequirement": return n.shouldPass;
      case "requirements.npc.DialogRequirement":
        return (snapshot.dialogueHistory ?? []).some((line: string) => matchesDialog(n, line));
      case "requirements.ChatMessageRequirement": return false;
    }
  }
  return check(ref);
}

export function selectStep(graph: Graph, stage: number, snapshot: Data, memory: Memory = {}, events: Data[] = []): number | undefined {
  rememberMessages(graph, snapshot, memory, events);
  const path: number[] = memory.path = [];
  let id = graph.stages?.find(([value]) => value === stage)?.[1].ref;
  while (id !== undefined && !path.includes(id)) {
    const node: Data = graph.nodes[id];
    if (node?.kind !== "step") return undefined;
    path.push(id);
    if (node.type !== "steps.ConditionalStep") return id;
    const branches: [Ref | null, Ref][] = node.steps;
    let fallback = branches.find(([when]) => !when)?.[1].ref;
    let last = fallback;
    for (const [when, target] of branches) {
      const child = graph.nodes[target.ref];
      if (!child) return undefined;
      if (child.lockingCondition) {
        const locked = checkRequirement(graph, child.lockingCondition.ref, snapshot, memory);
        if (locked === undefined) return undefined;
        if (locked) (memory.locked ??= {})[target.ref] = true;
      }
      if (child.locked || memory.locked?.[target.ref]) {
        if (!when) fallback = undefined;
        if (child.blocker) {
          fallback = last;
          break;
        }
      } else if (when) {
        const match = checkRequirement(graph, when.ref, snapshot, memory);
        if (match === undefined) return undefined;
        last = target.ref;
        if (match) {
          fallback = last;
          break;
        }
      }
    }
    id = fallback ?? last;
  }
  return undefined;
}
