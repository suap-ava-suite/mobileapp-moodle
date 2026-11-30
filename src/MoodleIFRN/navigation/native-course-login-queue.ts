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

/** Serializa alterações não canceláveis na sessão nativa do Moodle. */
export class NativeCourseLoginQueue {

    private settled: Promise<void> = Promise.resolve();

    run<T>(action: () => Promise<T>, assertCurrent: () => void): Promise<T> {
        const task = this.settled.then(async () => {
            assertCurrent();
            const result = await action();
            assertCurrent();

            return result;
        });
        // Falhas ou cancelamentos não podem corromper a fila nem liberá-la antes que o trabalho nativo conclua.
        this.settled = task.then(() => undefined, () => undefined);

        return task;
    }

    idle(): Promise<void> {
        return this.settled;
    }

}
