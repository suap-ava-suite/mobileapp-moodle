const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const REMINDERS_TS = path.join(ROOT, 'src', 'core', 'features', 'reminders', 'services', 'reminders.ts');
const CALENDAR_TS = path.join(ROOT, 'src', 'addons', 'calendar', 'services', 'calendar.ts');

test('CoreRemindersService.addReminder serializes concurrent calls and reuses existing reminder id', () => {
    const source = fs.readFileSync(REMINDERS_TS, 'utf8');

    assert.match(source, /protected\s+pendingReminderAdds\s*=\s*new\s+Map<string,\s*Promise<void>>\(\)/);
    assert.match(
        source,
        /const\s+key\s*=\s*`\$\{siteId\}#\$\{reminder\.component\}#\$\{reminder\.instanceId\}#\$\{reminder\.timebefore\}`/,
    );
    assert.match(source, /if\s*\(existing\.length\s*>\s*0\)\s*\{[\s\S]*?id:\s*existing\[0\]\.id[\s\S]*?\.update\(existingRecord,\s*\{\s*id:\s*existingRecord\.id\s*\}\)/);
    assert.match(source, /this\.pendingReminderAdds\.delete\(key\)/);
});

test('AddonCalendarProvider.getMonthlyEvents deduplicates multi-day events before updateLocalEvents', () => {
    const source = fs.readFileSync(CALENDAR_TS, 'utf8');
    const start = source.indexOf('async getMonthlyEvents(');
    assert.notEqual(start, -1, 'getMonthlyEvents should exist');
    const slice = source.slice(start, start + 2200);

    assert.match(slice, /const\s+uniqueEvents\s*=\s*new\s+Map<number,/);
    assert.match(slice, /if\s*\(!uniqueEvents\.has\(event\.id\)\)\s*\{\s*uniqueEvents\.set\(event\.id,\s*event\);/);
    assert.match(slice, /this\.updateLocalEvents\(Array\.from\(uniqueEvents\.values\(\)\),\s*\{\s*siteId\s*\}\)/);
    assert.doesNotMatch(slice, /week\.days\.forEach\(\(day\)\s*=>\s*\{\s*this\.updateLocalEvents\(day\.events/);
});

test('serialized addReminder logic produces a single id under 15 concurrent calls for the same event', async () => {
    let nextId = 1;
    const rows = [];
    const scheduledIds = [];
    const pending = new Map();

    const table = {
        async getMany(filter) {
            await new Promise((r) => setTimeout(r, 2));
            return rows.filter(
                (r) =>
                    r.component === filter.component &&
                    r.instanceId === filter.instanceId &&
                    r.timebefore === filter.timebefore,
            );
        },
        async insert(rec) {
            await new Promise((r) => setTimeout(r, 2));
            const id = nextId++;
            rows.push({ ...rec, id });
            return id;
        },
        async update(rec, where) {
            await new Promise((r) => setTimeout(r, 1));
            const idx = rows.findIndex((r) => r.id === where.id);
            if (idx >= 0) {
                rows[idx] = { ...rec };
            }
        },
    };

    async function addReminder(reminder, siteId) {
        const key = `${siteId}#${reminder.component}#${reminder.instanceId}#${reminder.timebefore}`;
        const previous = pending.get(key) ?? Promise.resolve();
        const task = previous
            .catch(() => undefined)
            .then(async () => {
                const existing = await table.getMany({
                    component: reminder.component,
                    instanceId: reminder.instanceId,
                    timebefore: reminder.timebefore,
                });
                if (existing.length > 0) {
                    const updated = { ...existing[0], ...reminder, id: existing[0].id };
                    await table.update(updated, { id: updated.id });
                    scheduledIds.push(updated.id);
                    return;
                }
                const id = await table.insert(reminder);
                scheduledIds.push(id);
            });
        pending.set(key, task);
        try {
            await task;
        } finally {
            if (pending.get(key) === task) {
                pending.delete(key);
            }
        }
    }

    const reminder = {
        component: 'AddonCalendarEvents',
        instanceId: 19074,
        type: 'user',
        time: 1796923500,
        timebefore: -1,
        title: 'bh',
        url: '',
    };

    await Promise.all(Array.from({ length: 15 }, () => addReminder(reminder, 'site-1')));

    assert.equal(rows.length, 1, 'should insert only one reminder row');
    assert.equal(nextId, 2, 'should allocate only one autoincrement id');
    assert.deepEqual([...new Set(scheduledIds)], [1], 'all schedules should reuse the exact same notification id');
    assert.equal(pending.size, 0, 'pending map should be cleaned up');
});
