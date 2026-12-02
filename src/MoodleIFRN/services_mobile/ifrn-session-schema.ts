// MoodleIFRN — Esquema SQLite estendido (v5) e tabela com sincronia de cache para P0.4.
// Mantém src/core/services/database/sites.ts 100% intocado em relação ao núcleo Moodle.

import { CoreDatabaseCachingStrategy, CoreDatabaseTableProxy } from '@classes/database/database-table-proxy';
import { CoreDebugDatabaseTable } from '@classes/database/debug-database-table';
import { CoreEagerDatabaseTable } from '@classes/database/eager-database-table';
import { CoreLazyDatabaseTable } from '@classes/database/lazy-database-table';
import { SQLiteDB } from '@classes/sqlitedb';
import { CoreAppSchema } from '@services/app-db';
import { APP_SCHEMA, SITES_TABLE_NAME, SiteDBEntry } from '@services/database/sites';

export const IFRN_SESSION_ATTEMPTS_TABLE_NAME = 'ifrn_session_attempts';
export const IFRN_SESSION_CREDENTIALS_TABLE_NAME = 'ifrn_session_credentials';

export type IfrnSiteDBEntry = SiteDBEntry & {
    credentialKey?: string | null;
};

export type SessionAttemptDBEntry = {
    id: 'active';
    attemptId: string;
    generation: number;
    state: 'pending' | 'prepared' | 'committed' | 'cancelled' | 'logged-out' | 'legacy' | 'unknown';
    previousSiteId?: string | null;
    owner?: string | null;
    epoch?: string | null;
    siteId?: string | null;
    credentialKey?: string | null;
    previousCredentialKey?: string | null;
    activated?: number | null;
};

/** Esquema v5 usado no Android quando a ponte durável P0.4 está confirmada. */
export const IFRN_SITES_APP_SCHEMA: CoreAppSchema = {
    name: APP_SCHEMA.name,
    version: 5,
    tables: [
        ...(APP_SCHEMA.tables ?? []).map(table => table.name !== SITES_TABLE_NAME ? table : {
            ...table,
            columns: [
                ...table.columns,
                {
                    name: 'credentialKey',
                    type: 'TEXT' as const,
                },
            ],
        }),
        {
            name: IFRN_SESSION_CREDENTIALS_TABLE_NAME,
            columns: [
                { name: 'id', type: 'TEXT', primaryKey: true },
                { name: 'attemptId', type: 'TEXT', notNull: true },
                { name: 'generation', type: 'INTEGER', notNull: true },
                { name: 'owner', type: 'TEXT', notNull: true },
                { name: 'epoch', type: 'TEXT', notNull: true },
            ],
        },
        {
            name: IFRN_SESSION_ATTEMPTS_TABLE_NAME,
            columns: [
                { name: 'id', type: 'TEXT', primaryKey: true },
                { name: 'attemptId', type: 'TEXT', notNull: true },
                { name: 'generation', type: 'INTEGER', notNull: true },
                { name: 'state', type: 'TEXT', notNull: true },
                { name: 'previousSiteId', type: 'TEXT' },
                { name: 'owner', type: 'TEXT' },
                { name: 'epoch', type: 'TEXT' },
                { name: 'siteId', type: 'TEXT' },
                { name: 'credentialKey', type: 'TEXT' },
                { name: 'previousCredentialKey', type: 'TEXT' },
                { name: 'activated', type: 'INTEGER' },
            ],
        },
    ],
    async migrate(db: SQLiteDB, oldVersion: number): Promise<void> {
        if (APP_SCHEMA.migrate && oldVersion < 2) {
            await APP_SCHEMA.migrate(db, oldVersion);
        }
        const siteColumns = (await db.getRecordsSql<{ name: string }>(`PRAGMA table_info(${SITES_TABLE_NAME})`))
            .map(column => column.name);
        if (oldVersion < 3 && !siteColumns.includes('credentialKey')) {
            await db.addColumn(SITES_TABLE_NAME, 'credentialKey', 'TEXT');
        }
        const attemptColumns = (await db.getRecordsSql<{ name: string }>(
            `PRAGMA table_info(${IFRN_SESSION_ATTEMPTS_TABLE_NAME})`,
        )).map(column => column.name);
        if (oldVersion < 4 && !attemptColumns.includes('previousCredentialKey')) {
            await db.addColumn(IFRN_SESSION_ATTEMPTS_TABLE_NAME, 'previousCredentialKey', 'TEXT');
        }
        if (oldVersion < 4 && !attemptColumns.includes('activated')) {
            await db.addColumn(IFRN_SESSION_ATTEMPTS_TABLE_NAME, 'activated', 'INTEGER');
        }
    },
};

/** Atualiza o cache em memória da tabela de sites após transação SQLite confirmada, sem segunda escrita. */
export class CoreSessionSiteTable extends CoreDatabaseTableProxy<IfrnSiteDBEntry> {

    constructor(db: SQLiteDB) {
        super({ cachingStrategy: CoreDatabaseCachingStrategy.Eager }, db, SITES_TABLE_NAME);
        this.targetConstructors[CoreDatabaseCachingStrategy.Eager] = SessionEagerSiteTable;
        this.targetConstructors[CoreDatabaseCachingStrategy.Lazy] = SessionLazySiteTable;
    }

    syncCacheRecord(record: IfrnSiteDBEntry): void {
        const instance = this.target.instance;
        const table = instance instanceof CoreDebugDatabaseTable ? instance.getTarget() : instance;
        if (table instanceof SessionEagerSiteTable || table instanceof SessionLazySiteTable) {
            table.syncCacheRecord(record);
        }
    }

}

class SessionEagerSiteTable extends CoreEagerDatabaseTable<IfrnSiteDBEntry> {

    syncCacheRecord(record: IfrnSiteDBEntry): void {
        this.records[this.serializePrimaryKey({ id: record.id })] = record;
    }

}

class SessionLazySiteTable extends CoreLazyDatabaseTable<IfrnSiteDBEntry> {

    syncCacheRecord(record: IfrnSiteDBEntry): void {
        this.records[this.serializePrimaryKey({ id: record.id })] = record;
    }

}
