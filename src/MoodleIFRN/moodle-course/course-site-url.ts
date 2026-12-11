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

/** Minimal Moodle site shape used to cache its parsed hostname without retaining the site. */
export interface IfrnCourseSiteUrlSource {
    getURL(): string;
}

interface ParsedSiteUrl {
    url: string;
    hostname?: string;
}

const parsedSiteUrls = new WeakMap<object, ParsedSiteUrl>();

/**
 * Returns a site's hostname while avoiding repeated URL parsing during Angular change detection.
 * Rechecks the raw URL each time so a site URL update invalidates its cached hostname.
 *
 * @param site Active or saved Moodle site whose URL is being checked.
 * @returns The lowercase hostname, or undefined when no valid site URL exists.
 */
export function getIfrnSiteHostname(site?: IfrnCourseSiteUrlSource | null): string | undefined {
    if (!site || typeof site.getURL !== 'function') {
        return undefined;
    }

    const url = site.getURL();
    const cached = parsedSiteUrls.get(site);
    if (cached?.url === url) {
        return cached.hostname;
    }

    let hostname: string | undefined;
    try {
        hostname = new URL(url).hostname.toLowerCase();
    } catch {
        hostname = undefined;
    }

    parsedSiteUrls.set(site, { url, hostname });

    return hostname;
}
