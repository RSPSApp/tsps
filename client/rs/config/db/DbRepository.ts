import type { ArchiveFile } from "../../cache/ArchiveFile";
import type { CacheSystem } from "../../cache/CacheSystem";
import { ConfigType } from "../../cache/ConfigType";
import { IndexType } from "../../cache/IndexType";
import { getDbRowAppend, getDbRowAppends } from "../../../common/gamemode/GamemodeContentStore";
import { DbRow } from "./DbRow";
import { loadDbRow } from "./DbRowLoader";
import type { DbTableDefinition } from "./DbTableDefinition";
import { loadDbTable } from "./DbTableLoader";
import { ScriptVarTypeId } from "./ScriptVarType";

export class DbRepository {
    private tables?: Map<number, DbTableDefinition>;
    private rowsByTable?: Map<number, DbRow[]>;
    private readonly joinedTables = new WeakMap<NonNullable<ReturnType<typeof getDbRowAppends>>, DbRow[]>();

    constructor(private readonly cacheSystem: CacheSystem) {}

    private ensureLoaded() {
        if (this.tables && this.rowsByTable) return;

        const tables = new Map<number, DbTableDefinition>();
        const rowsByTable = new Map<number, DbRow[]>();

        try {
            const configs = this.cacheSystem.getIndex(IndexType.DAT2.configs);
            const dbTableArchive = configs.getArchive(ConfigType.OSRS.dbTable);
            if (dbTableArchive) {
                for (const file of dbTableArchive.files as ArchiveFile[]) {
                    const buffer = file.getDataAsBuffer();
                    const tableDef = loadDbTable(file.id, buffer);
                    tables.set(tableDef.id, tableDef);
                }
            }

            const dbRowArchive = configs.getArchive(ConfigType.OSRS.dbRow);
            if (dbRowArchive) {
                for (const file of dbRowArchive.files as ArchiveFile[]) {
                    const buffer = file.getDataAsBuffer();
                    const row = loadDbRow(file.id, buffer);
                    if (row.tableId >= 0) {
                        const list = rowsByTable.get(row.tableId) || [];
                        list.push(row);
                        rowsByTable.set(row.tableId, list);
                    }
                }
            }
        } catch (err) {
            console.error("DbRepository: failed to load", err);
        }

        this.tables = tables;
        this.rowsByTable = rowsByTable;
    }

    getTables(): Map<number, DbTableDefinition> {
        this.ensureLoaded();
        return this.tables ?? new Map();
    }

    getRows(tableId: number): DbRow[] {
        this.ensureLoaded();
        const native = this.rowsByTable?.get(tableId) ?? [];
        const appended = getDbRowAppends(tableId);
        if (!appended) return native;
        const cached = this.joinedTables.get(appended);
        if (cached) return cached;
        const table = this.tables?.get(tableId);
        const rows = [...native, ...appended.map(({ rowId, columns }) => {
            const row = new DbRow(rowId);
            row.tableId = tableId;
            for (const [key, values] of Object.entries(columns)) {
                const columnId = Number(key);
                if (!Number.isInteger(columnId) || !Array.isArray(values) || !values.length) continue;
                const types = table?.getColumn(columnId)?.types ??
                    values.map(value => typeof value === "string" ? ScriptVarTypeId.STRING : ScriptVarTypeId.INTEGER);
                row.setColumn({ columnId, types, values });
            }
            return row;
        })];
        this.joinedTables.set(appended, rows);
        return rows;
    }

    findRows(predicate: (row: DbRow, table: DbTableDefinition | undefined) => boolean): DbRow[] {
        this.ensureLoaded();
        const result: DbRow[] = [];
        if (!this.rowsByTable) return result;
        for (const [tableId, rows] of this.rowsByTable.entries()) {
            const table = this.tables?.get(tableId);
            for (const row of rows) {
                if (predicate(row, table)) {
                    result.push(row);
                }
            }
        }
        return result;
    }

    /**
     * Look up a row by its ID directly (across all tables).
     * Used by DB_GETROWTABLE to find which table a row belongs to.
     */
    getRowById(rowId: number): DbRow | undefined {
        this.ensureLoaded();
        const appended = getDbRowAppend(rowId);
        if (appended) return this.getRows(appended.tableId).find(row => row.id === rowId);
        if (!this.rowsByTable) return undefined;
        for (const rows of this.rowsByTable.values()) {
            const row = rows.find((r) => r.id === rowId);
            if (row) return row;
        }
        return undefined;
    }
}
