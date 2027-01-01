import { getDbRowOverride } from "../../common/gamemode/GamemodeContentStore";
import type { OsrsClient } from "../../game/OsrsClient";
import { columnHolds, rowColumn } from "../../rs/cs2/handlers/DbOps";

/** The game's database, as the client's scripts read it: with the rows the server sent. */
const database = (client: OsrsClient) => client.cs2Vm?.context?.dbRepository;

/** `Client.getDBTableField` */
export function dbTableField(client: OsrsClient, rowId: number, column: number, tupleIndex: number): (number | string)[] {
    const db = database(client), row = db?.getRowById(rowId);
    const tableId = getDbRowOverride(rowId)?.tableId ?? row?.tableId;
    if (tableId === undefined) throw new Error(`There is no database row ${rowId}`);
    const types = db?.getTables().get(tableId)?.getColumn(column)?.types;
    if (types && !(tupleIndex >= 0 && tupleIndex < types.length)) throw new Error(`Column ${column} of row ${rowId} has no part ${tupleIndex}`);
    const held = rowColumn(db, tableId, column, rowId, row);
    return held ? held.values.filter((_, at) => at % held.types.length === tupleIndex) : [];
}

/** `Client.getDBRowsByValue` */
export function dbRowsByValue(client: OsrsClient, table: number, column: number, tupleIndex: number, value: number | string): number[] {
    const dbRepository = database(client), packed = (table << 12) | (column << 4) | (tupleIndex + 1);
    return dbRepository?.getRows(table).filter((row) => columnHolds({ dbRepository }, table, packed, row, value)).map((row) => row.id) ?? [];
}

/** `Client.getDBTableRows` */
export const dbTableRows = (client: OsrsClient, table: number): number[] => database(client)?.getRows(table).map((row) => row.id) ?? [];
