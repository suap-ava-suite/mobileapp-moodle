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

import { Injectable } from '@angular/core';
import { CoreBlockHelper } from '@features/block/services/block-helper';
import { CoreEvents } from '@static/events';
import { CoreSites } from '@services/sites';

const COURSE_BLOCK_CACHE_TTL = 30_000;
type CourseBlocks = Awaited<ReturnType<typeof CoreBlockHelper.getCourseBlocks>>;
interface CourseBlocksEntry {
    promise: Promise<CourseBlocks>;
    expiresAt: number;
}

/** Deduplicates course block reads without sharing results across Moodle identities/sites. */
@Injectable({ providedIn: 'root' })
export class IfrnCourseBlocksCache {

    private readonly entries = new Map<string, CourseBlocksEntry>();
    private generation = 0;

    constructor() {
        for (const event of [CoreEvents.LOGIN, CoreEvents.SITE_UPDATED, CoreEvents.LOGOUT]) {
            CoreEvents.on(event, () => this.clear());
        }
    }

    getCourseBlocks(courseId: number): Promise<CourseBlocks> {
        const site = CoreSites.getCurrentSite();
        const siteId = site?.getId();
        const userId = site?.getUserId();
        if (!site || site.isLoggedOut() || !siteId || !Number.isSafeInteger(userId) || !userId
            || !Number.isSafeInteger(courseId) || courseId <= 0) {
            return Promise.resolve([] as CourseBlocks);
        }

        const siteUrl = site.getURL().replace(/\/$/, '');
        const key = JSON.stringify([siteId, siteUrl, userId, courseId]);
        const cached = this.entries.get(key);
        if (cached && cached.expiresAt > Date.now()) {
            return cached.promise;
        }

        const generation = this.generation;
        const promise = Promise.resolve().then(() => CoreBlockHelper.getCourseBlocks(courseId)).then(blocks => {
            const current = CoreSites.getCurrentSite();
            if (generation === this.generation && current && !current.isLoggedOut()
                && current.getId() === siteId && current.getUserId() === userId
                && current.getURL().replace(/\/$/, '') === siteUrl) {
                this.entries.set(key, { promise: Promise.resolve(blocks), expiresAt: Date.now() + COURSE_BLOCK_CACHE_TTL });
            }

            return blocks;
        }).catch(error => {
            if (generation === this.generation && this.entries.get(key)?.promise === promise) {
                this.entries.delete(key);
            }
            throw error;
        });
        this.entries.set(key, { promise, expiresAt: Number.POSITIVE_INFINITY });

        return promise;
    }

    clear(): void {
        this.generation++;
        this.entries.clear();
    }

}
