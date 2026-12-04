// MoodleIFRN — Controlador de isolamento de sessão P0.4, quarentena visível e guarda SQLite PRAGMA (V5.6).
// Centraliza a máquina de estados dentro de src/MoodleIFRN/ para que src/core/services/sites.ts mantenha apenas ganchos mínimos.

import { CoreError } from '@classes/errors/error';
import { CoreSite, CoreSiteConfig } from '@classes/sites/site';
import { CoreSiteInfoResponse } from '@classes/sites/unauthenticated-site';
import { SQLiteDBRecordValue } from '@classes/sqlitedb';
import { CoreNative } from '@features/native/services/native';
import { CoreAppDB } from '@services/app-db';
import { CoreConfig } from '@services/config';
import { APP_SCHEMA, SCHEMA_VERSIONS_TABLE_NAME, SITES_TABLE_NAME } from '@services/database/sites';
import { CorePlatform } from '@services/platform';
import { CoreSitesFactory } from '@services/sites-factory';
import { CorePromiseUtils } from '@static/promise-utils';
import { CoreEvents } from '@static/events';
import { CoreUrl } from '@static/url';
import { AsyncInstance } from '@/core/utils/async-instance';
import {
    CoreSessionSiteTable,
    IFRN_SESSION_ATTEMPTS_TABLE_NAME,
    IFRN_SESSION_CREDENTIALS_TABLE_NAME,
    IFRN_SITES_APP_SCHEMA,
    IfrnSiteDBEntry,
    SessionAttemptDBEntry,
} from './ifrn-session-schema';
import {
    retireIfrnSessionCollection,
    storeIfrnSessionDurable,
    supportsIfrnSessionProtocol,
} from './ifrn-session-storage';

export const CORE_SITE_CURRENT_SITE_ID_CONFIG_KEY = 'current_site_id';

/** Autorização vinculada ao titular para uma tentativa nativa de autenticação de curso. */
export type CoreSitesSessionAttempt = {
    attemptId: string;
    generation: number;
    owner: string;
    epoch: string;
    previousSiteId?: string;
    previousCredentialKey?: string | null;
    state: SessionAttemptDBEntry['state'];
    isOwnerCurrent: () => boolean;
    validateIdentity: (username: string) => boolean;
    expectedSiteUrl?: string;
    processing?: boolean;
    loginDispatched?: boolean;
};

export type IfrnSessionSitesHost = {
    getCurrentSite(): CoreSite | undefined;
    setCurrentSite(site: CoreSite): void;
    getCurrentSiteId(): string;
    setCachedSite(siteId: string, site: CoreSite): void;
    syncSiteCacheRecord(record: IfrnSiteDBEntry): void;
    isValidMoodleVersion(info: CoreSiteInfoResponse): number;
    isValidVersionCode(result: number): boolean;
    treatInvalidAppVersion(result: number): Promise<never>;
    createSiteID(siteUrl: string, username: string): string;
    migrateSiteSchemas(site: CoreSite): Promise<void>;
    getSiteConfig(site: CoreSite): Promise<CoreSiteConfig | undefined>;
    getContentAllowedScriptUrlsFromConfig(config?: CoreSiteConfig): string[];
    login(siteId: string, attempt?: CoreSitesSessionAttempt): Promise<void>;
};

export class IfrnSessionIsolationController {

    activeSessionAttempt?: CoreSitesSessionAttempt;
    sessionAttemptGeneration = 0;
    sessionAttemptsReady = false;
    sessionActivationUncertain = false;

    /** Status em memória da quarentena. Sua leitura nunca acessa o banco SQLite. */
    isIfrnSessionQuarantined(): boolean {
        return this.sessionActivationUncertain;
    }

    /** Indica se a inicialização confirmou o protocolo nativo e o esquema v5. */
    canUseIfrnSessionProtocol(): boolean {
        return this.sessionAttemptsReady;
    }

    assertNotQuarantined(): void {
        if (this.sessionActivationUncertain) {
            throw new CoreError('Resultado da publicação Moodle desconhecido. Reinicie para recuperar a sessão.');
        }
    }

    async detectIfrnSessionProtocol(): Promise<boolean> {
        await CorePlatform.ready();
        if (!CorePlatform.isAndroid()) {
            return false;
        }
        try {
            return await CorePromiseUtils.timeoutPromise(supportsIfrnSessionProtocol(), 2000);
        } catch {
            return false;
        }
    }

    /** Inicializa o esquema v5 (Android com contrato nativo) ou v2 padrão (iOS/Web), mantendo fail-closed. */
    async initializeDatabase(sitesTableRef: AsyncInstance<CoreSessionSiteTable>): Promise<void> {
        const enabled = await this.detectIfrnSessionProtocol();
        const db = CoreAppDB.getDB();

        if (!enabled && CorePlatform.isAndroid() && (await db.getRecordsSql(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
            [IFRN_SESSION_ATTEMPTS_TABLE_NAME],
        )).length) {
            this.sessionActivationUncertain = true;
            throw new CoreError('A recuperação da sessão exige a versão experimental Android compatível.');
        }
        if (enabled) {
            this.sessionActivationUncertain = true;
        }

        await CoreAppDB.createTablesFromSchema(enabled ? IFRN_SITES_APP_SCHEMA : APP_SCHEMA);
        if (enabled) {
            const versions = await db.getRecordsSql<{ version: number }>(
                `SELECT version FROM ${SCHEMA_VERSIONS_TABLE_NAME} WHERE name = ?`,
                [IFRN_SITES_APP_SCHEMA.name],
            );
            if (versions[0]?.version !== IFRN_SITES_APP_SCHEMA.version) {
                throw new CoreError('O esquema experimental da sessão Moodle não pôde ser confirmado.');
            }
        }

        const sitesTable = new CoreSessionSiteTable(CoreAppDB.getDB());
        await sitesTable.initialize();
        sitesTableRef.setInstance(sitesTable);

        if (!enabled) {
            return;
        }

        const attempts = await CoreAppDB.getDB().getAllRecords<SessionAttemptDBEntry>(IFRN_SESSION_ATTEMPTS_TABLE_NAME);
        const activeAttempt = attempts.find(record => record.id === 'active');
        this.sessionAttemptGeneration = Math.max(this.sessionAttemptGeneration, activeAttempt?.generation ?? 0);
        await this.reconcileSessionCredentials();
        this.sessionAttemptsReady = true;
        this.sessionActivationUncertain = false;
    }

    /** Reconcilia versões de credenciais abandonadas na inicialização antes de liberar novas tentativas. */
    async reconcileSessionCredentials(): Promise<void> {
        const db = CoreAppDB.getDB();
        await db.executeBatch([[
            `UPDATE ${IFRN_SESSION_ATTEMPTS_TABLE_NAME} SET state = ?, siteId = NULL, credentialKey = NULL
                WHERE id = ? AND activated = 0 AND state IN (?, ?)`,
            ['cancelled', 'active', 'pending', 'committed'],
        ]]);
        const orphans = await db.getRecordsSql<{ id: string; attemptId: string; generation: number; owner: string; epoch: string }>(
            `SELECT credentials.* FROM ${IFRN_SESSION_CREDENTIALS_TABLE_NAME} credentials
                WHERE NOT EXISTS (SELECT 1 FROM ${SITES_TABLE_NAME} WHERE credentialKey = credentials.id)
                AND NOT EXISTS (SELECT 1 FROM ${IFRN_SESSION_ATTEMPTS_TABLE_NAME}
                    WHERE credentialKey = credentials.id OR previousCredentialKey = credentials.id)`,
        );
        for (const record of orphans) {
            if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(record.attemptId)
                    || record.id !== `ifrn-session-${record.attemptId}`
                    || !Number.isSafeInteger(record.generation) || record.generation < 1 || !record.owner || !record.epoch) {
                continue;
            }
            try {
                await CorePromiseUtils.timeoutPromise(retireIfrnSessionCollection(record.id), 8000);
            } catch {
                // Preserva o inventário para nova tentativa na próxima inicialização.
                continue;
            }
            await db.executeBatch([[
                `DELETE FROM ${IFRN_SESSION_CREDENTIALS_TABLE_NAME} WHERE id = ? AND generation = ? AND attemptId = ?`,
                [record.id, record.generation, record.attemptId],
            ]]);
        }
    }

    /** Inicia uma tentativa vinculada ao titular e invalida de forma durável qualquer tentativa anterior pendente. */
    async beginSessionAttempt(
        currentSite: CoreSite | undefined,
        owner: string,
        epoch: string,
        isOwnerCurrent: () => boolean,
        validateIdentity: (username: string) => boolean,
        expectedSiteUrl?: string,
    ): Promise<CoreSitesSessionAttempt> {
        this.assertNotQuarantined();
        if (!this.sessionAttemptsReady || !owner || !epoch || !isOwnerCurrent()) {
            throw new CoreError('Não foi possível preparar uma tentativa Moodle segura.');
        }

        const previousAttempt = this.activeSessionAttempt;
        const generation = ++this.sessionAttemptGeneration;
        const attempt: CoreSitesSessionAttempt = {
            attemptId: crypto.randomUUID(),
            generation,
            owner: owner.trim().toLowerCase(),
            epoch,
            isOwnerCurrent,
            validateIdentity,
            expectedSiteUrl,
            state: 'pending',
        };

        if (previousAttempt && previousAttempt.state !== 'committed') {
            previousAttempt.state = 'cancelled';
        }
        this.activeSessionAttempt = attempt;

        const db = CoreAppDB.getDB();
        try {
            const syncRows = await db.getRecordsSql<{ synchronous?: unknown }>('PRAGMA synchronous');
            const journalRows = await db.getRecordsSql<{ journal_mode?: unknown }>('PRAGMA journal_mode');
            const syncRecord = Array.isArray(syncRows) ? syncRows[0] : undefined;
            const journalRecord = Array.isArray(journalRows) ? journalRows[0] : undefined;
            const rawSync = syncRecord?.synchronous;
            const syncValue = typeof rawSync === 'number'
                ? rawSync
                : (typeof rawSync === 'string' && /^\d+$/.test(rawSync.trim()) ? Number(rawSync.trim()) : NaN);
            const journalMode = typeof journalRecord?.journal_mode === 'string'
                ? journalRecord.journal_mode.trim().toLowerCase()
                : '';
            if (!syncRecord || !journalRecord || !Number.isInteger(syncValue) || ![2, 3].includes(syncValue)
                    || !['delete', 'truncate', 'persist', 'wal'].includes(journalMode)) {
                throw new CoreError('O SQLite não confirmou uma configuração durável para a sessão Moodle.');
            }

            const previous = await this.readSessionAuthority();
            const acknowledgedPrevious = !previousAttempt || previousAttempt.attemptId !== previous?.attemptId
                || previousAttempt.state === 'committed';
            const previousSiteId = acknowledgedPrevious && previous?.state === 'committed' && previous.activated === 1
                && previous.owner === attempt.owner && previous.epoch === attempt.epoch
                ? previous.siteId
                : !previous && currentSite && validateIdentity(currentSite.getInfo()?.username ?? '') ? currentSite.getId() : undefined;
            if (previousSiteId) {
                const record = (await db.getRecords<IfrnSiteDBEntry>(SITES_TABLE_NAME, { id: previousSiteId }))[0];
                if (record && (record.credentialKey ?? null) === (previous?.credentialKey ?? null)) {
                    attempt.previousSiteId = previousSiteId;
                    attempt.previousCredentialKey = record.credentialKey ?? null;
                }
            }
            this.assertSessionAttemptCurrent(attempt);
            await this.writeSessionAuthority({ ...attempt, id: 'active', activated: 0 });

            this.assertSessionAttemptCurrent(attempt);
            const receipt = await this.readSessionAuthority();
            this.assertSessionAttemptCurrent(attempt);
            if (!this.sessionReceiptMatches(receipt, attempt) || receipt?.state !== 'pending') {
                throw new CoreError('A tentativa de sessão Moodle foi substituída por uma mais recente.');
            }

            return attempt;
        } catch (error) {
            await this.cancelSessionAttempt(attempt).catch(() => undefined);
            throw error;
        }
    }

    async writeSessionAuthority(record: SessionAttemptDBEntry): Promise<void> {
        await CoreAppDB.getDB().executeBatch([[
            `INSERT OR REPLACE INTO ${IFRN_SESSION_ATTEMPTS_TABLE_NAME}
                (id, attemptId, generation, state, previousSiteId, owner, epoch, siteId, credentialKey,
                 previousCredentialKey, activated)
                SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (
                    SELECT 1 FROM ${IFRN_SESSION_ATTEMPTS_TABLE_NAME} WHERE id = ? AND generation >= ?
                )`,
            ['active', record.attemptId, record.generation, record.state, record.previousSiteId ?? null,
                record.owner ?? null, record.epoch ?? null, record.siteId ?? null, record.credentialKey ?? null,
                record.previousCredentialKey ?? null, record.activated ?? 0, 'active', record.generation],
        ]]);
    }

    async readSessionAuthority(): Promise<SessionAttemptDBEntry | undefined> {
        const records = await CoreAppDB.getDB().getRecords<SessionAttemptDBEntry>(
            IFRN_SESSION_ATTEMPTS_TABLE_NAME,
            { id: 'active' },
        );

        return records[0];
    }

    sessionReceiptMatches(
        receipt: SessionAttemptDBEntry | undefined,
        attempt: CoreSitesSessionAttempt,
    ): boolean {
        return !!receipt && receipt.attemptId === attempt.attemptId && receipt.generation === attempt.generation
            && receipt.owner === attempt.owner && receipt.epoch === attempt.epoch;
    }

    async cancelSessionAttempt(attempt: CoreSitesSessionAttempt): Promise<void> {
        if (this.sessionActivationUncertain) {
            return;
        }
        if (attempt.state === 'committed' || attempt.state === 'cancelled' || attempt.state === 'unknown') {
            return;
        }

        attempt.state = 'cancelled';
        if (this.activeSessionAttempt === attempt) {
            this.activeSessionAttempt = undefined;
        }

        await CoreAppDB.getDB().executeBatch([[
            `UPDATE ${IFRN_SESSION_ATTEMPTS_TABLE_NAME} SET state = ?, siteId = NULL, credentialKey = NULL
                WHERE id = ? AND attemptId = ? AND generation = ? AND owner = ? AND epoch = ?
                AND COALESCE(activated, 0) = 0 AND state IN (?, ?, ?)`,
            ['cancelled', 'active', attempt.attemptId, attempt.generation, attempt.owner, attempt.epoch,
                'pending', 'prepared', 'committed'],
        ]]);
    }

    isSessionAttemptCurrent(attempt: CoreSitesSessionAttempt): boolean {
        return !this.sessionActivationUncertain && this.activeSessionAttempt === attempt
            && attempt.generation === this.sessionAttemptGeneration
            && attempt.state !== 'cancelled'
            && attempt.state !== 'unknown'
            && attempt.isOwnerCurrent();
    }

    assertSessionAttemptCurrent(attempt: CoreSitesSessionAttempt): void {
        if (!this.isSessionAttemptCurrent(attempt)) {
            throw new CoreError('A tentativa de sessão Moodle foi cancelada ou substituída.');
        }
    }

    isSessionAttemptIdCurrent(attemptId?: string): boolean {
        return !attemptId || !!this.activeSessionAttempt
            && this.activeSessionAttempt.attemptId === attemptId
            && this.isSessionAttemptCurrent(this.activeSessionAttempt);
    }

    /** Persiste candidato privado, confirma o staging durável e publica atomicamente sob cerca de geração. */
    async newSiteWithSessionAttempt(
        host: IfrnSessionSitesHost,
        siteUrl: string,
        token: string,
        privateToken: string,
        login: boolean,
        oauthId: number | undefined,
        attempt: CoreSitesSessionAttempt,
    ): Promise<string> {
        this.assertSessionAttemptCurrent(attempt);
        if (!login || attempt.processing || attempt.state !== 'pending') {
            throw new CoreError('A tentativa não aceita outro retorno de autenticação.');
        }

        attempt.processing = true;
        const expectedSiteUrl = attempt.expectedSiteUrl ?? siteUrl;
        const isExpectedSite = (url: string): boolean => new URL(url).origin === new URL(expectedSiteUrl).origin
            && CoreUrl.sameDomainAndPath(url, expectedSiteUrl);
        if (!isExpectedSite(siteUrl)) {
            throw new CoreError('O retorno Moodle pertence a outro ambiente.');
        }

        const authSite = CoreSitesFactory.makeAuthenticatedSite(siteUrl, token, { privateToken });
        const info = await authSite.fetchSiteInfo();
        this.assertSessionAttemptCurrent(attempt);
        if (!isExpectedSite(info.siteurl) || !attempt.validateIdentity(info.username)) {
            throw new CoreError('A identidade ou o ambiente Moodle diverge da sessão SUAP autenticada.');
        }

        const result = host.isValidMoodleVersion(info);
        if (!host.isValidVersionCode(result)) {
            return host.treatInvalidAppVersion(result);
        }

        const siteId = host.createSiteID(info.siteurl, info.username);
        const db = CoreAppDB.getDB();
        const previousSiteRecord = (await db.getRecords<IfrnSiteDBEntry>(SITES_TABLE_NAME, { id: siteId }))[0];
        if (previousSiteRecord?.token || previousSiteRecord?.privateToken) {
            throw new CoreError('Conclua a migração de credenciais antes de testar a publicação P0.4.');
        }

        const site = CoreSitesFactory.makeSite(siteId, siteUrl, token, { info, privateToken });
        site.setOAuthId(oauthId);
        this.assertSessionAttemptCurrent(attempt);
        if (!previousSiteRecord) {
            await host.migrateSiteSchemas(site);
        }

        const config = await host.getSiteConfig(site);
        if (host.getContentAllowedScriptUrlsFromConfig(config).length) {
            throw new CoreError('A publicação experimental exige um ambiente Moodle confiável.');
        }
        if (config !== undefined) {
            site.setConfig(config);
        }
        this.assertSessionAttemptCurrent(attempt);

        const credentialKey = `ifrn-session-${attempt.attemptId}`;
        if (!token) {
            throw new CoreError('O armazenamento seguro não pode confirmar a preparação da sessão Moodle.');
        }

        const fence = ['active', attempt.attemptId, attempt.generation, attempt.owner, attempt.epoch];
        const matches = 'id = ? AND attemptId = ? AND generation = ? AND owner = ? AND epoch = ?';
        let activationStarted = false;
        let activationAcknowledged = false;
        try {
            await db.executeBatch([[
                `INSERT INTO ${IFRN_SESSION_CREDENTIALS_TABLE_NAME} (id, attemptId, generation, owner, epoch) VALUES (?, ?, ?, ?, ?)`,
                [credentialKey, attempt.attemptId, attempt.generation, attempt.owner, attempt.epoch],
            ]]);
            this.assertSessionAttemptCurrent(attempt);
            await storeIfrnSessionDurable({ token, privateToken }, credentialKey);
            this.assertSessionAttemptCurrent(attempt);
            attempt.state = 'prepared';

            await db.executeBatch([[
                `UPDATE ${IFRN_SESSION_ATTEMPTS_TABLE_NAME} SET state = ?, siteId = ?, credentialKey = ?
                    WHERE ${matches} AND state = ? AND activated = 0`,
                ['committed', siteId, credentialKey, ...fence, 'pending'],
            ]]);
            this.assertSessionAttemptCurrent(attempt);
            const prepared = await this.readSessionAuthority();
            this.assertSessionAttemptCurrent(attempt);
            if (!this.sessionReceiptMatches(prepared, attempt) || prepared?.state !== 'committed'
                    || prepared.activated !== 0 || prepared.credentialKey !== credentialKey || prepared.siteId !== siteId) {
                throw new CoreError('A preparação da sessão Moodle foi substituída.');
            }

            const siteRecord: IfrnSiteDBEntry = {
                id: siteId, siteUrl, token: '', privateToken: '', info: JSON.stringify(info),
                config: config ? JSON.stringify(config) : null, loggedOut: 0, oauthId: oauthId ?? null, credentialKey,
            };
            activationStarted = true;
            await CorePromiseUtils.timeoutPromise(db.executeBatch([
                [
                    `INSERT OR REPLACE INTO ${SITES_TABLE_NAME}
                        (id, siteUrl, token, info, privateToken, config, loggedOut, oauthId, credentialKey)
                        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (
                            SELECT 1 FROM ${IFRN_SESSION_ATTEMPTS_TABLE_NAME}
                            WHERE ${matches} AND state = 'committed' AND activated = 0 AND siteId = ? AND credentialKey = ?
                        )`,
                    [siteId, siteUrl, '', siteRecord.info ?? null, '', siteRecord.config ?? null, 0,
                        siteRecord.oauthId ?? null, credentialKey, ...fence, siteId, credentialKey],
                ],
                [
                    `UPDATE ${IFRN_SESSION_ATTEMPTS_TABLE_NAME} SET activated = 1
                        WHERE ${matches} AND state = 'committed' AND activated = 0 AND siteId = ? AND credentialKey = ?
                        AND EXISTS (SELECT 1 FROM ${SITES_TABLE_NAME} WHERE id = ? AND credentialKey = ?)`,
                    [...fence, siteId, credentialKey, siteId, credentialKey],
                ],
            ]), 8000);
            activationAcknowledged = true;

            const receipt = await this.readSessionAuthority();
            if (!this.isSessionAttemptCurrent(attempt) || !this.sessionReceiptMatches(receipt, attempt)
                    || receipt?.state !== 'committed' || receipt.activated !== 1
                    || receipt.siteId !== siteId || receipt.credentialKey !== credentialKey) {
                throw new CoreError('A sessão Moodle foi substituída antes da ativação.');
            }

            attempt.state = 'committed';
            host.syncSiteCacheRecord(siteRecord);
            host.setCachedSite(siteId, site);
            host.setCurrentSite(site);
            void host.login(siteId, attempt);
            CoreEvents.trigger(CoreEvents.SITE_ADDED, info, siteId);

            return siteId;
        } catch (error) {
            if (attempt.state === 'committed') {
                throw error;
            }
            if (activationStarted && !activationAcknowledged) {
                this.sessionActivationUncertain = true;
                attempt.state = 'unknown';
                throw new CoreError('Resultado da publicação Moodle desconhecido. Reinicie para recuperar a sessão.');
            }
            if (activationAcknowledged) {
                try {
                    await this.rollbackUnactivatedSessionAttempt(attempt, siteId, credentialKey, previousSiteRecord);
                } catch {
                    attempt.state = 'unknown';
                    throw new CoreError('O descarte da sessão Moodle ainda precisa ser confirmado.');
                }
            }
            await Promise.all([
                CorePromiseUtils.ignoreErrors(retireIfrnSessionCollection(credentialKey)),
                this.cancelSessionAttempt(attempt).catch(() => undefined),
            ]);

            throw error;
        }
    }

    async rollbackUnactivatedSessionAttempt(
        attempt: CoreSitesSessionAttempt,
        siteId: string,
        credentialKey: string,
        previousSiteRecord?: IfrnSiteDBEntry,
    ): Promise<void> {
        const db = CoreAppDB.getDB();
        const statements: [string, SQLiteDBRecordValue[]][] = [[
            `UPDATE ${IFRN_SESSION_ATTEMPTS_TABLE_NAME} SET state = ?, siteId = NULL, credentialKey = NULL, activated = 0
                WHERE id = ? AND attemptId = ? AND generation = ? AND owner = ? AND epoch = ?
                    AND state = ? AND siteId = ? AND credentialKey = ?`,
            ['cancelled', 'active', attempt.attemptId, attempt.generation, attempt.owner, attempt.epoch,
                'committed', siteId, credentialKey],
        ]];

        if (previousSiteRecord) {
            statements.push([
                `UPDATE ${SITES_TABLE_NAME} SET siteUrl = ?, token = ?, info = ?, privateToken = ?, config = ?,
                    loggedOut = ?, oauthId = ?, credentialKey = ? WHERE id = ? AND credentialKey = ?`,
                [previousSiteRecord.siteUrl, previousSiteRecord.token, previousSiteRecord.info ?? null,
                    previousSiteRecord.privateToken, previousSiteRecord.config ?? null, previousSiteRecord.loggedOut,
                    previousSiteRecord.oauthId ?? null, previousSiteRecord.credentialKey ?? null, siteId, credentialKey],
            ]);
        } else {
            statements.push([
                `DELETE FROM ${SITES_TABLE_NAME} WHERE id = ? AND credentialKey = ?`,
                [siteId, credentialKey],
            ]);
        }

        await db.executeBatch(statements);

        const [receipt, records] = await Promise.all([
            this.readSessionAuthority(),
            db.getRecords<IfrnSiteDBEntry>(SITES_TABLE_NAME, { id: siteId }),
        ]);
        if (receipt?.attemptId === attempt.attemptId && receipt.generation === attempt.generation
                && receipt.state === 'committed' && receipt.siteId === siteId && receipt.credentialKey === credentialKey
                || records[0]?.credentialKey === credentialKey) {
            throw new CoreError('Não foi possível confirmar o descarte da sessão Moodle obsoleta.');
        }
    }

    async handleLogin(
        currentSiteId: () => string,
        siteId: string,
        attempt?: CoreSitesSessionAttempt,
    ): Promise<void> {
        this.assertNotQuarantined();
        if (attempt) {
            this.assertSessionAttemptCurrent(attempt);
            if (attempt.state !== 'committed' || attempt.loginDispatched || currentSiteId() !== siteId) {
                return;
            }
            attempt.loginDispatched = true;
            CoreEvents.trigger(CoreEvents.LOGIN, { siteId }, siteId);

            return;
        }

        const previousAttempt = this.activeSessionAttempt;
        const generation = ++this.sessionAttemptGeneration;
        if (previousAttempt) {
            await this.cancelSessionAttempt(previousAttempt);
            if (this.activeSessionAttempt === previousAttempt) {
                this.activeSessionAttempt = undefined;
            }
        }

        if (this.sessionAttemptsReady) {
            const authority = await this.readSessionAuthority();
            if (generation !== this.sessionAttemptGeneration) {
                return;
            }
            const restoreConfirmed = authority?.state === 'committed' && authority.activated === 1
                && authority.siteId === siteId && authority.owner === this.getPersistedSessionOwner();
            if (authority && !restoreConfirmed) {
                await this.writeSessionAuthority({
                    id: 'active', attemptId: '', generation, state: 'legacy', siteId, activated: 1,
                });
            }
        }

        if (generation === this.sessionAttemptGeneration) {
            await CoreConfig.set(CORE_SITE_CURRENT_SITE_ID_CONFIG_KEY, siteId);
        }
        if (generation === this.sessionAttemptGeneration) {
            CoreEvents.trigger(CoreEvents.LOGIN, { siteId }, siteId);
        }
    }

    async handleGetStoredCurrentSiteId(migrateLegacyTable: () => Promise<void>): Promise<string> {
        if (this.sessionActivationUncertain || this.activeSessionAttempt?.state === 'unknown') {
            return '';
        }
        await migrateLegacyTable();
        if (!this.sessionAttemptsReady || !(await this.readSessionAuthority())) {
            return CoreConfig.get(CORE_SITE_CURRENT_SITE_ID_CONFIG_KEY);
        }

        const db = CoreAppDB.getDB();
        await CorePromiseUtils.timeoutPromise(db.executeBatch([[
            `SELECT id FROM ${IFRN_SESSION_ATTEMPTS_TABLE_NAME} WHERE id = ?`, ['active'],
        ]]), 8000);
        const receipt = await this.readSessionAuthority();
        if (!receipt || receipt.state === 'logged-out') {
            return '';
        }
        if (receipt.state === 'legacy') {
            return receipt.siteId ?? '';
        }
        const epoch = sessionStorage.getItem('ifrn_moodle_session_epoch');
        if (!epoch || receipt.owner !== this.getPersistedSessionOwner() || receipt.epoch !== epoch) {
            return '';
        }

        const activated = receipt.state === 'committed' && receipt.activated === 1;
        const siteId = activated ? receipt.siteId : receipt.previousSiteId;
        const credentialKey = activated ? receipt.credentialKey : receipt.previousCredentialKey;
        if (!siteId || (activated && !credentialKey)) {
            return '';
        }

        const record = (await db.getRecords<IfrnSiteDBEntry>(SITES_TABLE_NAME, { id: siteId }))[0];
        if (!record || record.loggedOut || (record.credentialKey ?? null) !== (credentialKey ?? null)) {
            return '';
        }
        if (credentialKey) {
            const data = await CoreNative.plugin('secureStorage')?.get(['token', 'privateToken'], credentialKey);
            if (!data?.token || typeof data.privateToken !== 'string') {
                return '';
            }
        }

        const current = await this.readSessionAuthority();

        return current?.attemptId === receipt.attemptId && current.generation === receipt.generation
            && current.state === receipt.state && current.activated === receipt.activated
            && current.owner === this.getPersistedSessionOwner() && sessionStorage.getItem('ifrn_moodle_session_epoch') === epoch
            ? siteId : '';
    }

    async handleRemoveStoredCurrentSite(): Promise<void> {
        this.assertNotQuarantined();
        const generation = ++this.sessionAttemptGeneration;
        const previousAttempt = this.activeSessionAttempt;
        this.activeSessionAttempt = undefined;
        if (previousAttempt && previousAttempt.state !== 'committed') {
            previousAttempt.state = 'cancelled';
        }

        if (this.sessionAttemptsReady && (previousAttempt || await this.readSessionAuthority())) {
            await this.writeSessionAuthority({ id: 'active', attemptId: '', generation, state: 'logged-out' });
            const receipt = await this.readSessionAuthority();
            if (receipt?.state !== 'logged-out' || receipt.generation !== generation) {
                throw new CoreError('A sessão Moodle mudou antes de confirmar a saída.');
            }
        }
        if (generation === this.sessionAttemptGeneration) {
            await CoreConfig.delete(CORE_SITE_CURRENT_SITE_ID_CONFIG_KEY);
        }
    }

    async renewDurableSiteToken(siteId: string, credentialKey: string, token: string, privateToken: string): Promise<void> {
        await storeIfrnSessionDurable({ token, privateToken }, credentialKey);
        const current = (await CoreAppDB.getDB().getRecords<IfrnSiteDBEntry>(SITES_TABLE_NAME, { id: siteId }))[0];
        if (current?.credentialKey !== credentialKey) {
            throw new CoreError('A credencial Moodle foi substituída durante a atualização.');
        }
    }

    async deleteSiteCredentials(siteId: string, credentialKey?: string | null): Promise<void> {
        await CorePromiseUtils.allPromisesIgnoringErrors([
            retireIfrnSessionCollection(siteId),
            credentialKey ? retireIfrnSessionCollection(credentialKey) : Promise.resolve(),
        ]);
    }

    createRestoreGuard(): () => boolean {
        const generation = this.sessionAttemptGeneration;
        const owner = this.getPersistedSessionOwner();
        const epoch = sessionStorage.getItem('ifrn_moodle_session_epoch');

        return () => this.sessionAttemptGeneration === generation
            && this.getPersistedSessionOwner() === owner
            && sessionStorage.getItem('ifrn_moodle_session_epoch') === epoch;
    }

    getPersistedSessionOwner(): string | undefined {
        try {
            const owner = sessionStorage.getItem('ifrn_painel_owner')
                || sessionStorage.getItem('ifrn_username')
                || localStorage.getItem('ifrn_painel_owner')
                || localStorage.getItem('ifrn_username');

            return owner?.trim().toLowerCase() || undefined;
        } catch {
            return undefined;
        }
    }

}
