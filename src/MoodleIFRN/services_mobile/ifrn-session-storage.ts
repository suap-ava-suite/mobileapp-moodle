// MoodleIFRN — Ponte nativa de armazenamento durável para sessões P0.4.
// Invoca diretamente o plugin Android SecureStorage via cordova.exec para manter
// cordova-plugin-moodleapp/src/ts/plugins/SecureStorage.ts e o emulador intocados.

import { CoreNative } from '@features/native/services/native';

const IFRN_VERSIONED_KEY_PATTERN = /^ifrn-session-[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

type CordovaExecFn = (
    success: (result: unknown) => void,
    fail: (error: unknown) => void,
    service: string,
    action: string,
    args: unknown[],
) => void;

function getCordovaExec(): CordovaExecFn | undefined {
    const globalCordova = (globalThis as { cordova?: { exec?: CordovaExecFn } }).cordova;

    return typeof globalCordova?.exec === 'function' ? globalCordova.exec : undefined;
}

export function isIfrnSessionCredentialKey(collection: string): boolean {
    return IFRN_VERSIONED_KEY_PATTERN.test(collection);
}

/** Verifica na ponte Android se o contrato durável P0.4 (commit + aposentadoria) está disponível. */
export async function supportsIfrnSessionProtocol(): Promise<boolean> {
    const exec = getCordovaExec();
    if (!exec) {
        return false;
    }

    const receipt = await new Promise<unknown>((resolve, reject) => {
        exec(resolve, reject, 'SecureStorage', 'ifrnSessionProtocol', []);
    });

    return receipt === 'ifrn-session-protocol-v1';
}

/** Grava credenciais de forma síncrona no Android e só resolve após confirmação nativa + leitura de integridade. */
export async function storeIfrnSessionDurable(data: Record<string, string>, collection: string): Promise<void> {
    const entries = Object.entries(data);
    if (!entries.length || entries.some(([, value]) => typeof value !== 'string')) {
        throw new Error('SecureStorage requires a complete credential payload.');
    }

    const exec = getCordovaExec();
    if (!exec) {
        throw new Error('Durable native credential storage is unavailable outside Cordova.');
    }

    const receipt = await new Promise<unknown>((resolve, reject) => {
        exec(resolve, reject, 'SecureStorage', 'storeDurable', [data, collection]);
    });
    if (receipt !== 'ifrn-secure-commit-v1') {
        throw new Error('SecureStorage did not acknowledge a durable write.');
    }

    // Readback checks completeness only. The native ACK above is required for durability.
    const secureStorage = CoreNative.plugin('secureStorage');
    const stored = secureStorage?.get
        ? await secureStorage.get(entries.map(([name]) => name), collection)
        : await new Promise<Record<string, string>>((resolve, reject) => {
            exec(
                result => resolve((result as Record<string, string>) ?? {}),
                reject,
                'SecureStorage',
                'get',
                [entries.map(([name]) => name), collection],
            );
        });
    if (entries.some(([name, value]) => stored[name] !== value)) {
        throw new Error('SecureStorage returned an incomplete credential.');
    }
}

/** Aposenta de forma durável uma coleção versionada P0.4 ou remove uma coleção legada padrão. */
export async function retireIfrnSessionCollection(collection: string): Promise<void> {
    if (!isIfrnSessionCredentialKey(collection)) {
        await CoreNative.plugin('secureStorage')?.deleteCollection(collection);

        return;
    }

    const exec = getCordovaExec();
    if (!exec) {
        await CoreNative.plugin('secureStorage')?.deleteCollection(collection);

        return;
    }

    const receipt = await new Promise<unknown>((resolve, reject) => {
        exec(resolve, reject, 'SecureStorage', 'retireIfrnCollection', [collection]);
    });
    if (receipt !== 'ifrn-secure-retired-v1') {
        throw new Error('SecureStorage did not acknowledge durable credential retirement.');
    }
}
