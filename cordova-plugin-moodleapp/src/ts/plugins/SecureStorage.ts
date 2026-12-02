// (C) Copyright 2015 Moodle Pty Ltd.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

/**
 * Allows retrieving and storing items in a secure storage.
 */
export class SecureStorage {

    /** Probe the Android bridge for the exact durable write and retirement contract. */
    async supportsIfrnSessionProtocol(): Promise<boolean> {
        const receipt = await new Promise<unknown>((resolve, reject) => {
            cordova.exec(resolve, reject, 'SecureStorage', 'ifrnSessionProtocol', []);
        });

        return receipt === 'ifrn-session-protocol-v1';
    }

    /**
     * Get one or more values.
     *
     * @param names Names of the values to get.
     * @param collection The collection where the values are stored.
     * @returns Object with name -> value. If a name isn't found it won't be included in the result.
     */
    async get(names: string | string[], collection: string): Promise<Record<string, string>> {
        if (typeof names === 'string') {
            names = [names];
        }

        return new Promise((resolve, reject) => {
            cordova.exec(resolve, reject, 'SecureStorage', 'get', [names, collection]);
        });
    }

    /**
     * Set one or more values.
     *
     * @param data Object with values to store, in format name -> value. Null or undefined valid values will be ignored.
     * @param collection The collection where to store the values.
     */
    async store(data: Record<string, string>, collection: string): Promise<void> {
        for (const name in data) {
            const value = data[name];
            if (value === undefined || value === null) {
                delete data[name];
            } else if (typeof value !== 'string') {
                throw new Error(`SecureStorage: Invalid value for ${name}. Expected string, received ${typeof value}`);
            }
        }

        await new Promise((resolve, reject) => {
            cordova.exec(resolve, reject, 'SecureStorage', 'store', [data, collection]);
        });
    }

    /** Store values and resolve only after the native secure store confirms the write. */
    async storeDurable(data: Record<string, string>, collection: string): Promise<void> {
        const entries = Object.entries(data);
        if (!entries.length || entries.some(([, value]) => typeof value !== 'string')) {
            throw new Error('SecureStorage requires a complete credential payload.');
        }

        const receipt = await new Promise<unknown>((resolve, reject) => {
            cordova.exec(resolve, reject, 'SecureStorage', 'storeDurable', [data, collection]);
        });
        if (receipt !== 'ifrn-secure-commit-v1') {
            throw new Error('SecureStorage did not acknowledge a durable write.');
        }

        // Readback checks completeness only. The native ACK above is required for durability.
        const stored = await this.get(entries.map(([name]) => name), collection);
        if (entries.some(([name, value]) => stored[name] !== value)) {
            throw new Error('SecureStorage returned an incomplete credential.');
        }
    }

    /**
     * Delete one or more values.
     *
     * @param names Names to delete.
     * @param collection The collection where to delete the values.
     */
    async delete(names: string | string[], collection: string): Promise<void> {
        if (typeof names === 'string') {
            names = [names];
        }

        await new Promise((resolve, reject) => {
            cordova.exec(resolve, reject, 'SecureStorage', 'delete', [names, collection]);
        });
    }

    /**
     * Delete all values for a certain collection.
     *
     * @param collection The collection to delete.
     */
    async deleteCollection(collection: string): Promise<void> {
        const versioned = /^ifrn-session-[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(collection);
        const receipt = await new Promise<unknown>((resolve, reject) => {
            cordova.exec(resolve, reject, 'SecureStorage', versioned ? 'retireIfrnCollection' : 'deleteCollection', [collection]);
        });
        if (versioned && receipt !== 'ifrn-secure-retired-v1') {
            throw new Error('SecureStorage did not acknowledge durable credential retirement.');
        }
    }

}
