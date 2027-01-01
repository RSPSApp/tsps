/**
 * Database operations
 */
import { getDbRowOverride } from "../../../common/gamemode/GamemodeContentStore";
import { isReferenceType, isStringType, ScriptVarTypeId } from "../../config/db/ScriptVarType";
import type { DbRepository } from "../../config/db/DbRepository";
import type { DbRow } from "../../config/db/DbRow";
import { Opcodes } from "../Opcodes";
import type { HandlerMap } from "./HandlerTypes";

/** A column's tuples, one value after the other, and the types of one tuple. */
type ColumnValues = { values: any[]; types: number[] };

/**
 * A server-sent row's column (GamemodeContentStore dbRowOverrides): its values, typed by the
 * table's column definition when the cache knows the table, else by the values themselves.
 */
function overrideColumn(db: DbRepository | undefined, tableId: number, columnId: number, override: { columns: Record<string, any[]> }): ColumnValues | null {
    const values = override.columns[columnId] ?? override.columns[String(columnId)];
    if (!Array.isArray(values) || values.length === 0) return null;
    const defined = db?.getTables().get(tableId)?.getColumn(columnId)?.types;
    const types = defined?.length ? defined : values.map((value) => (typeof value === "string" ? ScriptVarTypeId.STRING : ScriptVarTypeId.INTEGER));
    return { values, types };
}

/**
 * Helper to get the effective value for a column in a row, considering table defaults.
 * Returns the explicit value if present, or the table default if not.
 */
function getEffectiveColumnValue(
    ctx: { dbRepository?: DbRepository },
    tableId: number,
    columnId: number,
    row: any,
): { found: boolean; values: any[]; types: number[] } {
    // First check if row has explicit column data
    const col = row.getColumn(columnId);
    if (col && col.values && col.values.length > 0) {
        return { found: true, values: col.values, types: col.types ?? [] };
    }

    // Fall back to table default values
    if (ctx.dbRepository) {
        const tables = ctx.dbRepository.getTables();
        const tableDef = tables.get(tableId);
        if (tableDef) {
            const colDef = tableDef.getColumn(columnId);
            if (colDef && colDef.defaultValues && colDef.defaultValues.length > 0) {
                return { found: true, values: colDef.defaultValues, types: colDef.types ?? [] };
            }
        }
    }

    return { found: false, values: [], types: [] };
}

/**
 * What a column of a row holds. A server-sent row stands in for the cache's (a league's tasks,
 * say); a column the row lacks has the table's default values. Null when there are none.
 */
export function rowColumn(db: DbRepository | undefined, tableId: number, columnId: number, rowId: number, row: DbRow | undefined): ColumnValues | null {
    const override = getDbRowOverride(rowId);
    const own = override ? overrideColumn(db, override.tableId, columnId, override) : row?.getColumn(columnId);
    if (own?.values && own.types.length > 0) return own;
    const column = db?.getTables().get(tableId)?.getColumn(columnId);
    return column?.defaultValues?.length && column.types.length > 0 ? { values: column.defaultValues, types: column.types } : null;
}

/** Whether a row's column holds `query`: in any value, or in the packed field's tuple element. */
export function columnHolds(
    ctx: { dbRepository?: DbRepository },
    tableId: number,
    tableColumnPacked: number,
    row: any,
    query: string | number,
): boolean {
    const columnId = (tableColumnPacked >> 4) & 0x7f;
    const { found, values, types } = getEffectiveColumnValue(ctx, tableId, columnId, row);
    if (!found) return false;
    const element = tableColumnPacked & 0xf;
    if (element === 0 || types.length === 0) return values.includes(query);
    for (let at = element - 1; at < values.length; at += types.length) {
        if (values[at] === query) return true;
    }
    return false;
}

/**
 * A packed field's tuple element (its low 4 bits): 0 is the whole tuple, n its (n-1)th value
 * alone. Sailing's scripts read tuples a value at a time this way (9076 reads table 188's
 * [size, offsetX, offsetY, xan, yan, zan, zoom] with fields 1-7).
 */
function tupleElementOf(tableColumnPacked: number): number {
    return tableColumnPacked & 0xf;
}

/** The types an element selects: all of them, or the one element's. */
function selectTypes(types: number[], element: number): number[] {
    if (element === 0) return types;
    return element <= types.length ? [types[element - 1]] : [];
}

function pushValue(ctx: any, type: number, val: any): void {
    if (isStringType(type)) {
        ctx.pushString(typeof val === "string" ? val : "");
    } else {
        ctx.pushInt(typeof val === "number" ? val : 0);
    }
}

/**
 * Pushes tuple `subIndex` of `values` (all of it, first type first, or one element), if it
 * exists.
 */
function pushTuple(
    ctx: any,
    types: number[],
    values: any[],
    subIndex: number,
    element: number,
): boolean {
    const tupleSize = types.length;
    const startIdx = subIndex * tupleSize;
    if (tupleSize === 0 || subIndex < 0 || startIdx + tupleSize > values.length || element > tupleSize) {
        return false;
    }
    if (element > 0) {
        pushValue(ctx, types[element - 1], values[startIdx + element - 1]);
        return true;
    }
    for (let i = 0; i < tupleSize; i++) pushValue(ctx, types[i], values[startIdx + i]);
    return true;
}

function pushTypeDefaults(ctx: any, types: number[], nullReferences: boolean): void {
    for (const type of types) {
        if (isStringType(type)) {
            ctx.pushString("");
        } else if (nullReferences) {
            // OSRS: an absent value is null (-1) for every type but int (0) and boolean (1), which give 0.
            ctx.pushInt(type === 0 || type === 1 ? 0 : -1);
        } else {
            ctx.pushInt(0);
        }
    }
}

export function registerDbOps(handlers: HandlerMap): void {
    handlers.set(Opcodes.DB_FIND_WITH_COUNT, (ctx) => {
        const isString = ctx.intStack[--ctx.intStackSize] === 2;
        let query: string | number;
        if (isString) {
            query = ctx.stringStack[--ctx.stringStackSize];
        } else {
            query = ctx.intStack[--ctx.intStackSize];
        }
        const tableColumnPacked = ctx.intStack[--ctx.intStackSize];

        const tableId = (tableColumnPacked >> 12) & 0xffff;
        const columnId = (tableColumnPacked >> 4) & 0x7f;

        const rowQuery: number[] = [];

        if (ctx.dbRepository) {
            const rows = ctx.dbRepository.getRows(tableId);
            for (const row of rows) {
                if (columnHolds(ctx, tableId, tableColumnPacked, row, query)) {
                    rowQuery.push(row.id);
                }
            }
        } else {
            console.warn(`[DB_FIND] No dbRepository available!`);
        }

        ctx.setDbRowQuery(rowQuery);
        ctx.setDbRowIndex(-1);
        ctx.setDbTableId(tableId);
        ctx.pushInt(rowQuery.length);
    });

    handlers.set(Opcodes.DB_FIND, (ctx) => {
        const isString = ctx.intStack[--ctx.intStackSize] === 2;
        let query: string | number;
        if (isString) {
            query = ctx.stringStack[--ctx.stringStackSize];
        } else {
            query = ctx.intStack[--ctx.intStackSize];
        }
        const tableColumnPacked = ctx.intStack[--ctx.intStackSize];

        const tableId = (tableColumnPacked >> 12) & 0xffff;
        const columnId = (tableColumnPacked >> 4) & 0x7f;

        const rowQuery: number[] = [];

        if (ctx.dbRepository) {
            const rows = ctx.dbRepository.getRows(tableId);
            for (const row of rows) {
                if (columnHolds(ctx, tableId, tableColumnPacked, row, query)) {
                    rowQuery.push(row.id);
                }
            }
        }

        ctx.setDbRowQuery(rowQuery);
        ctx.setDbRowIndex(-1);
        ctx.setDbTableId(tableId);
    });

    handlers.set(Opcodes.DB_FINDNEXT, (ctx) => {
        ctx.setDbRowIndex(ctx.dbRowIndex + 1);
        if (ctx.dbRowIndex < ctx.dbRowQuery.length) {
            ctx.pushInt(ctx.dbRowQuery[ctx.dbRowIndex]);
        } else {
            ctx.pushInt(-1);
        }
    });

    handlers.set(Opcodes.DB_GETFIELD, (ctx) => {
        const subIndex = ctx.intStack[--ctx.intStackSize];
        const tableColumnPacked = ctx.intStack[--ctx.intStackSize];
        const rowId = ctx.intStack[--ctx.intStackSize];

        const tableId = (tableColumnPacked >> 12) & 0xffff;
        const columnId = (tableColumnPacked >> 4) & 0x7f;
        const element = tupleElementOf(tableColumnPacked);

        const colDef = ctx.dbRepository?.getTables().get(tableId)?.getColumn(columnId);
        const colTypes: number[] = colDef && colDef.types.length > 0 ? colDef.types : [];

        // The null row: the null value of every type in the column's tuple, whichever element
        // the field names, and never the table's default values.
        if (rowId === -1) {
            pushTypeDefaults(ctx, colTypes, true);
            if (colTypes.length === 0) ctx.pushInt(0);
            return;
        }

        const col = rowColumn(ctx.dbRepository, tableId, columnId, rowId, ctx.dbRepository?.getRows(tableId).find((r) => r.id === rowId));

        // An element past the end of the tuple is a script error.
        const types = col ? col.types : colTypes;
        if (types.length > 0 && element > types.length) {
            throw new Error("RuntimeException");
        }

        if (col) {
            // So is a tuple index the column does not have: db_getfieldcount says how many there are.
            if (!pushTuple(ctx, col.types, col.values, subIndex, element)) {
                throw new Error("RuntimeException");
            }
            return;
        }

        // No values at all: reference types (DBROW, OBJ, NPC, etc.) read -1 (null), ints and booleans 0.
        pushTypeDefaults(ctx, selectTypes(colTypes, element), true);
        // If still nothing pushed (no type info), push one int as fallback
        if (colTypes.length === 0) {
            ctx.pushInt(0);
        }
    });

    handlers.set(Opcodes.DB_GETFIELDCOUNT, (ctx) => {
        const tableColumnPacked = ctx.intStack[--ctx.intStackSize];
        const rowId = ctx.intStack[--ctx.intStackSize];

        const tableId = (tableColumnPacked >> 12) & 0xffff;
        const columnId = (tableColumnPacked >> 4) & 0x7f;

        let count = 0;

        const override = getDbRowOverride(rowId);
        if (override) {
            const col = overrideColumn(ctx.dbRepository, override.tableId, columnId, override);
            if (col) count = Math.floor(col.values.length / col.types.length);
        } else if (ctx.dbRepository) {
            const rows = ctx.dbRepository.getRows(tableId);
            const row = rows.find((r) => r.id === rowId);
            if (row) {
                const col = row.getColumn(columnId);
                if (col && col.values && col.types.length > 0) {
                    // Return number of tuples, not total values
                    // Each tuple has col.types.length values
                    count = Math.floor(col.values.length / col.types.length);
                } else {
                    // A row without the column has the table's default values, and those count.
                    const colDef = ctx.dbRepository.getTables().get(tableId)?.getColumn(columnId);
                    const defaults = colDef?.defaultValues;
                    if (colDef && defaults && defaults.length > 0 && colDef.types.length > 0) {
                        count = Math.floor(defaults.length / colDef.types.length);
                    }
                }
            }
        }

        ctx.pushInt(count);
    });

    handlers.set(Opcodes.DB_FINDALL_WITH_COUNT, (ctx) => {
        const tableId = ctx.intStack[--ctx.intStackSize];

        const rowQuery: number[] = [];

        if (ctx.dbRepository) {
            const rows = ctx.dbRepository.getRows(tableId);
            for (const row of rows) {
                rowQuery.push(row.id);
            }
        }

        ctx.setDbRowQuery(rowQuery);
        ctx.setDbRowIndex(-1);
        ctx.setDbTableId(tableId);
        ctx.pushInt(rowQuery.length);
    });

    // DB_FINDALL (7509) - Filter existing query by column value (no count push)
    // Note: Despite the name, this filters an existing query rather than getting all rows
    handlers.set(Opcodes.DB_FINDALL, (ctx) => {
        const isString = ctx.intStack[--ctx.intStackSize] === 2;
        let query: string | number;
        if (isString) {
            query = ctx.stringStack[--ctx.stringStackSize];
        } else {
            query = ctx.intStack[--ctx.intStackSize];
        }
        const tableColumnPacked = ctx.intStack[--ctx.intStackSize];

        const tableId = (tableColumnPacked >> 12) & 0xffff;
        const columnId = (tableColumnPacked >> 4) & 0x7f;

        // Verify table matches current query
        if (tableId !== ctx.dbTableId) {
            // Table mismatch - clear query
            ctx.setDbRowQuery([]);
            ctx.setDbRowIndex(-1);
            return;
        }

        // Find rows matching query value in the specified column
        const matchingRowIds = new Set<number>();
        if (ctx.dbRepository) {
            const rows = ctx.dbRepository.getRows(tableId);
            for (const row of rows) {
                if (columnHolds(ctx, tableId, tableColumnPacked, row, query)) {
                    matchingRowIds.add(row.id);
                }
            }
        }

        // Intersect with existing query (filter down to matching rows)
        const filtered = ctx.dbRowQuery.filter((id) => matchingRowIds.has(id));
        ctx.setDbRowQuery(filtered);
        ctx.setDbRowIndex(-1);
    });

    handlers.set(Opcodes.DB_GETROWTABLE, (ctx) => {
        const rowId = ctx.intStack[--ctx.intStackSize];
        const override = getDbRowOverride(rowId);
        if (override) {
            ctx.pushInt(override.tableId | 0);
            return;
        }
        // Look up the row and return its table ID
        if (ctx.dbRepository) {
            const row = ctx.dbRepository.getRowById(rowId);
            if (row) {
                ctx.pushInt(row.tableId);
                return;
            }
        }
        // Fallback: return -1 if row not found
        ctx.pushInt(-1);
    });

    handlers.set(Opcodes.DB_GETROW, (ctx) => {
        // Pop index from stack and return the row at that index in the query
        const index = ctx.intStack[--ctx.intStackSize];
        if (index >= 0 && index < ctx.dbRowQuery.length) {
            ctx.pushInt(ctx.dbRowQuery[index]);
        } else {
            ctx.pushInt(-1);
        }
    });

    // DB_FIND_FILTER_WITH_COUNT (7507) - Filter existing query by column value, push count
    // This filters an existing query (started by DB_FIND, DB_FINDALL_WITH_COUNT, etc.)
    handlers.set(Opcodes.DB_FIND_FILTER_WITH_COUNT, (ctx) => {
        const isString = ctx.intStack[--ctx.intStackSize] === 2;
        let query: string | number;
        if (isString) {
            query = ctx.stringStack[--ctx.stringStackSize];
        } else {
            query = ctx.intStack[--ctx.intStackSize];
        }
        const tableColumnPacked = ctx.intStack[--ctx.intStackSize];

        const tableId = (tableColumnPacked >> 12) & 0xffff;
        const columnId = (tableColumnPacked >> 4) & 0x7f;

        // Verify table matches current query
        if (tableId !== ctx.dbTableId) {
            // Table mismatch - clear query
            ctx.setDbRowQuery([]);
            ctx.setDbRowIndex(-1);
            ctx.pushInt(0);
            return;
        }

        // Find rows matching query value in the specified column
        const matchingRowIds = new Set<number>();
        if (ctx.dbRepository) {
            const rows = ctx.dbRepository.getRows(tableId);
            for (const row of rows) {
                if (columnHolds(ctx, tableId, tableColumnPacked, row, query)) {
                    matchingRowIds.add(row.id);
                }
            }
        }

        // Intersect with existing query (filter down to matching rows)
        const filtered = ctx.dbRowQuery.filter((id) => matchingRowIds.has(id));
        ctx.setDbRowQuery(filtered);
        ctx.setDbRowIndex(-1);
        ctx.pushInt(filtered.length);
    });

    // DB_FIND_FILTER (7510) - Get all rows from a table, initialize query (no count push)
    // Note: Despite the name suggesting filtering, this actually initializes a query with all rows
    handlers.set(Opcodes.DB_FIND_FILTER, (ctx) => {
        const tableId = ctx.intStack[--ctx.intStackSize];

        const rowQuery: number[] = [];

        if (ctx.dbRepository) {
            const rows = ctx.dbRepository.getRows(tableId);
            for (const row of rows) {
                rowQuery.push(row.id);
            }
        }

        ctx.setDbRowQuery(rowQuery);
        ctx.setDbRowIndex(-1);
        ctx.setDbTableId(tableId);
    });
}
