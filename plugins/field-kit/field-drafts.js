/**
 * Saved field work (used by field-kit.js; no tab of its own)
 * plugins/field-kit/field-drafts.js
 *
 * Keeps what is typed or opened in each Field to Finish tool on this device, so a reload, a dead
 * battery or a phone that closed the page in the background doesn't lose it. IndexedDB, because a
 * point file can be larger than localStorage holds. Nothing leaves the device. A failure rejects,
 * so the tool can say the work isn't saved. Exposes window.FieldDrafts.
 */
(function () {
    "use strict";

    const boxes = (root, outId) => [...root.querySelectorAll("input, textarea, select")].filter(e => e.id && e.type !== "file" && e.type !== "checkbox" && !e.closest(`#${outId}`));
    const starting = e => { if (e.tagName !== "SELECT") return e.defaultValue; const o = [...e.options], d = o.find(x => x.defaultSelected) || o[0]; return d ? d.value : ""; };

    /** { values: { id: text }, blank } — blank when nothing but settings differs from the starting values. */
    function collect(root, outId, settings) {
        const values = {}, list = boxes(root, outId);
        list.forEach(e => { values[e.id] = e.value; });
        return { values, blank: list.every(e => settings.includes(e.id) || e.value === starting(e)) };
    }

    /** Put values back. Lists announce themselves so dependent boxes show; the second pass undoes anything they changed. */
    function apply(root, outId, values) {
        const list = boxes(root, outId).filter(e => typeof values[e.id] === "string" && (e.tagName !== "SELECT" || [...e.options].some(o => o.value === values[e.id])));
        const fill = () => list.forEach(e => { e.value = values[e.id]; });
        fill();
        list.filter(e => e.tagName === "SELECT").forEach(e => e.dispatchEvent(new Event("change", { bubbles: true })));
        fill();
    }

    /** Back to the starting values, leaving settings alone. */
    function reset(root, outId, settings) {
        const values = {};
        boxes(root, outId).filter(e => !settings.includes(e.id)).forEach(e => { values[e.id] = starting(e); });
        apply(root, outId, values);
    }

    // ── Storage ─────────────────────────────────────────────────────────────

    let opening = null;
    function open() {
        if (!opening) {
            opening = new Promise((res, rej) => {
                if (!window.indexedDB) throw new Error("This browser has no storage for saved work.");
                const r = window.indexedDB.open("fieldiq-field-work", 1);
                r.onupgradeneeded = () => r.result.createObjectStore("work");
                r.onsuccess = () => { r.result.onclose = () => { opening = null; }; res(r.result); };
                r.onerror = () => rej(r.error);
            });
            opening.catch(() => { opening = null; });
        }
        return opening;
    }
    /** Resolves only when the change is on disk. */
    const run = (mode, fn) => open().then(db => new Promise((res, rej) => {
        const tx = db.transaction("work", mode), out = fn(tx.objectStore("work"));
        tx.oncomplete = () => res(out); tx.onabort = tx.onerror = () => rej(tx.error || new Error("The work couldn't be saved."));
    }));
    const put = (key, value) => run("readwrite", s => { s.put(value, key); });
    const del = key => run("readwrite", s => { s.delete(key); });
    const clear = () => run("readwrite", s => { s.clear(); });
    /** Everything saved, as a Map of key → value. */
    const all = () => run("readonly", s => { const m = new Map(); s.openCursor().onsuccess = ev => { const c = ev.target.result; if (c) { m.set(c.key, c.value); c.continue(); } }; return m; });

    window.FieldDrafts = { collect, apply, reset, put, del, clear, all };
})();
