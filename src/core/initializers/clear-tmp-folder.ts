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

import { CoreFile } from '@services/file';
import { CorePlatform } from '@services/platform';

/**
 * Clears the temporary folder.
 */
export default async function(): Promise<void> {
    // The temporary folder is managed by Cordova's native filesystem. In a browser there is no
    // device OS or Cordova file plugin, so skip this native-only cleanup.
    await CorePlatform.ready();

    if (!CorePlatform.isMobile()) {
        return;
    }

    await CoreFile.clearTmpFolder();
}
