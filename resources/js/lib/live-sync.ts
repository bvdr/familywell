import { router } from '@inertiajs/react';
import { loadEcho } from './realtime';

// Keeps what's on screen current after a change, on every page, in two cases that used to show stale data:
//
// 1. Someone else in the family changed something (another phone): the server broadcasts <Module>Changed on the
//    family's private channel. Only the Spending list page listened before, so archiving a list left it under
//    "active" on everyone's Lists page (2026-12-14), and Shopping/Tasks/Projects broadcast to nobody. Now ONE
//    app-wide subscription reloads the page on screen when the change is about what it shows.
// 2. You changed something and went back (header back = history.back()): Inertia restores the earlier page from
//    history WITHOUT asking the server, so the Lists page still showed the list you had just archived. Each page
//    remembers how many changes it had seen when its data arrived; going back to one that missed some reloads it.

// Which pages a module's broadcast can make stale, by Inertia component prefix. Home shows every module's cards;
// projects show linked shopping lists and tasks; calendar shows task and project dates.
const STALE: Record<string, string[]> = {
    SpendingChanged: ['spending/', 'expense_import/', 'dashboard'],
    ShoppingChanged: ['shopping/', 'projects/', 'inventory/', 'dashboard'],
    TasksChanged: ['tasks/', 'projects/', 'calendar/', 'dashboard'],
    ProjectsChanged: ['projects/', 'tasks/', 'calendar/', 'dashboard'],
};

let changes = 0; // data changes this tab knows of (its own writes + broadcasts)
const seen = new Map<string, number>(); // page url => `changes` when its data last came from the server
let popped = false;
let component = ''; // the page on screen

function changed() {
    changes++;
    router.flushAll(); // prefetched pages are stale too (lib/save does the same for its own writes)
}

/** A write that didn't go through an Inertia visit (lib/save's fetch) succeeded. */
export function markChanged() {
    changed();
}

let echo: Awaited<ReturnType<typeof loadEcho>>;
let familyId: number | null = null;
let joined: number | null = null;

function join() {
    if (!echo || joined === familyId) return;
    if (joined) echo.leave(`family.${joined}`);
    joined = familyId;
    if (!familyId) return;
    const channel = echo.private(`family.${familyId}`);
    for (const [name, prefixes] of Object.entries(STALE)) {
        channel.listen(`.${name}`, () => {
            changed();
            // Async so it never interrupts a visit the person started meanwhile.
            if (prefixes.some((p) => component.startsWith(p))) router.reload({ async: true });
        });
    }
}

function familyOf(props: Record<string, unknown>): number | null {
    return (props.currentFamily as { id?: number } | null | undefined)?.id ?? null;
}

export function startLiveSync(initialPage: { component: string; props: Record<string, unknown> }, whenIdle: (cb: () => void) => void) {
    familyId = familyOf(initialPage.props);
    window.addEventListener('popstate', () => (popped = true));
    component = initialPage.component;
    // A form visit (post/patch/delete) changes data: every other page in history is now behind.
    router.on('before', (e) => {
        if (!e.detail.visit.prefetch && e.detail.visit.method !== 'get') changed();
    });
    router.on('success', (e) => {
        component = e.detail.page.component;
        seen.set(e.detail.page.url, changes);
    });
    router.on('navigate', (e) => {
        const { page } = e.detail;
        component = page.component;
        // Unseen = the page the app opened on, fresh as of change 0.
        if (popped && (seen.get(page.url) ?? 0) < changes) router.reload({ async: true });
        popped = false;
        const next = familyOf(page.props);
        if (next !== familyId) {
            familyId = next;
            join();
        }
    });
    // Realtime isn't needed for the first paint: its chunk loads once the browser is idle (lib/realtime).
    whenIdle(
        () =>
            void loadEcho().then((e) => {
                echo = e;
                join();
            }),
    );
}
