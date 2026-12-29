/**
 * Plugin: field-kit (shared parts of the Field to Finish tools; no tab of its own)
 * plugins/field-kit/field-kit.js
 *
 * What Field Check, Site Localization, Stakeout, Level Notes, Network Adjust, Field COGO and
 * Field Map Export have in common: strict number / angle / station input, a point-file reader that
 * keeps a blank elevation blank and understands GNSS quality columns, CSV / P,N,E,Z,D output,
 * points shared between the tools, the small form / table / message builders their tabs use, and
 * saving what is typed on this device (field-drafts.js) so a reload loses nothing.
 *
 * Blank or invalid input is always an error (or null where a value is optional), never a default.
 * Points are { id, n, e, z|null, desc, line, q? }. Depends on core/cogo.js and field-drafts.js.
 * Exposes window.FieldKit.
 */
(function () {
    "use strict";

    const MANIFEST = {
        name: "field-kit", version: "1.0.0", tab: null, icon: "fa-toolbox", tier: "Free", dependencies: [],
        description: "Shared input parsing, output and form parts for the Field to Finish tools."
    };

    // ── Numbers, angles, stations ───────────────────────────────────────────

    const NUM = /^[+-]?(\d+(,\d{3})*(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;
    const blank = v => v == null || String(v).trim() === "";

    /** A finite number, or an error naming the field. opts: { min, max, above }. */
    function num(v, label, opts) {
        const s = String(v == null ? "" : v).trim(), o = opts || {};
        if (s === "") throw new Error(`${label} is required.`);
        const x = typeof v === "number" ? v : NUM.test(s) ? Number(s.replace(/,/g, "")) : NaN;
        if (!Number.isFinite(x)) throw new Error(`${label}: "${s}" isn't a number.`);
        if (o.min != null && x < o.min) throw new Error(`${label} can't be less than ${o.min}.`);
        if (o.above != null && !(x > o.above)) throw new Error(`${label} must be greater than ${o.above}.`);
        if (o.max != null && x > o.max) throw new Error(`${label} can't be more than ${o.max}.`);
        return x;
    }
    const optNum = (v, label, opts) => (blank(v) ? null : num(v, label, opts));

    /**
     * An angle in degrees from 89-30-15, 89°30'15" or 89 30 15. A single decimal number is decimal
     * degrees, unless decimalAs = "dms", when it is DD.MMSS as data collectors write it.
     */
    function parseAngle(text, decimalAs) {
        const raw = String(text == null ? "" : text).trim();
        const bad = why => new Error(`Angle "${raw}" ${why}.`);
        if (!raw) throw new Error("An angle is required.");
        const neg = raw[0] === "-", s = raw.replace(/^[+-]/, "").trim();
        let d, m = 0, sec = 0;
        if (/^\d*\.?\d+$|^\d+\.$/.test(s)) {
            if (decimalAs !== "dms") return (neg ? -1 : 1) * Number(s);
            const p = s.split("."), f = (p[1] || "").padEnd(4, "0");
            d = Number(p[0] || 0); m = Number(f.slice(0, 2)); sec = Number(f.slice(2, 4) + (f.length > 4 ? "." + f.slice(4) : ""));
        } else {
            const parts = s.replace(/[°ºd'′"″:]|(?<=\d)[ms]/gi, " ").replace(/(\d)\s*[-–]\s*(?=\d)/g, "$1 ").trim().split(/\s+/);
            if (parts.length > 3 || !parts.every(p => /^\d+(\.\d+)?$/.test(p))) throw bad("isn't readable — use 89-30-15 or decimal degrees");
            [d, m, sec] = [0, 1, 2].map(i => Number(parts[i] || 0));
        }
        if (m >= 60 || sec >= 60) throw bad("has minutes or seconds of 60 or more");
        return (neg ? -1 : 1) * (d + m / 60 + sec / 3600);
    }

    /** Degrees → "ddd-mm-ss.s". Rounds once, so seconds never print as 60. */
    function formatDms(deg, places) {
        const k = Math.pow(10, places == null ? 1 : places), t = Math.round(Math.abs(deg) * 3600 * k);
        const d = Math.floor(t / (3600 * k)), m = Math.floor((t - d * 3600 * k) / (60 * k)), s = (t - d * 3600 * k - m * 60 * k) / k;
        const dp = places == null ? 1 : places, sec = s.toFixed(dp).padStart(dp ? dp + 3 : 2, "0");
        return `${deg < 0 && t > 0 ? "-" : ""}${d}-${String(m).padStart(2, "0")}-${sec}`;
    }

    /** A direction as an azimuth in degrees: a quadrant bearing (N 45-10-20 E) or an azimuth 0–360. */
    function parseDirection(text, decimalAs) {
        const s = String(text == null ? "" : text).trim();
        if (/^[NS]/i.test(s)) {
            const b = window.COGO.parseBearing(s);
            if (!b) throw new Error(`Bearing "${s}" isn't readable — use N 45-10-20 E.`);
            return b.azimuthDeg;
        }
        const a = parseAngle(s, decimalAs);
        if (a < 0 || a > 360) throw new Error(`Azimuth "${s}" must be between 0 and 360 degrees.`);
        return a % 360;
    }

    /** Feet → "12+34.56" (negative stations keep their sign). */
    function sta(x) {
        const c = Math.round(Math.abs(x) * 100), h = Math.floor(c / 10000);
        return `${x < 0 && c > 0 ? "-" : ""}${h}+${((c - h * 10000) / 100).toFixed(2).padStart(5, "0")}`;
    }
    function parseSta(text, label) {
        const s = String(text == null ? "" : text).trim(), m = s.match(/^(-?)(\d+)\+(\d+(?:\.\d+)?)$/);
        return m ? (m[1] ? -1 : 1) * (Number(m[2]) * 100 + Number(m[3])) : num(s, label || "Station");
    }

    // ── Point files ─────────────────────────────────────────────────────────

    /** One line → cells. Comma and tab files keep blank cells; otherwise split on spaces. */
    function cellsOf(line) {
        if (!line.includes(",")) return line.includes("\t") ? line.split("\t").map(c => c.trim()) : line.trim().split(/\s+/);
        const out = []; let cur = "", q = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
            else if (ch === "," && !q) { out.push(cur.trim()); cur = ""; }
            else cur += ch;
        }
        out.push(cur.trim());
        return out;
    }

    const HEAD = {
        id: /^(p|pt|pnt|point|pointnumber|pointno|pointid|number|no|name|id)$/, n: /^(n|north|northing|y)$/, e: /^(e|east|easting|x)$/,
        z: /^(z|el|elev|elevation|h|height)$/, desc: /^(d|desc|description|code|rawdescription|fielddescription)$/,
        hrms: /^(hrms|hprec|horizontalprecision|horzprecision|hsd|hz)$/, vrms: /^(vrms|vprec|verticalprecision|vertprecision|vsd|vt)$/,
        pdop: /^pdop$/, sats: /^(sats|satellites|sv|svs|numsats|numberofsatellites)$/, status: /^(status|solution|fix|fixtype|solutiontype)$/
    };
    const QUALITY = ["hrms", "vrms", "pdop", "sats", "status"];

    /**
     * Read a point file: P,N,E,Z,D by default ("EN" = P,E,N,Z,D); a header row, when there is one,
     * decides the columns instead and may add HRMS / VRMS / PDOP / Sats / Status.
     * Returns { points, bad: [{ line, text, why }] }.
     */
    function parsePoints(text, order) {
        const points = [], bad = [];
        let cols = null, started = false;
        String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/).forEach((raw, i) => {
            const line = raw.trim();
            if (!line || /^[#;]/.test(line)) return;
            const c = cellsOf(line);
            if (!started) {
                started = true;
                const keys = c.map(h => { const k = h.toLowerCase().replace(/[^a-z]/g, ""); return Object.keys(HEAD).find(f => HEAD[f].test(k)) || null; });
                if (keys.includes("n") && keys.includes("e") && !c.some(x => NUM.test(x))) { cols = keys; return; }
            }
            const fail = why => bad.push({ line: i + 1, text: line.slice(0, 80), why });
            let f = {};
            if (cols) cols.forEach((k, j) => { if (k && f[k] === undefined) f[k] = c[j] === undefined ? "" : c[j]; });
            else {
                if (c.length < 3) { fail("needs at least point, northing and easting"); return; }
                const en = order === "EN", hasZ = c.length > 3 && (c[3] === "" || NUM.test(c[3]));
                if (c.length > 4 && !hasZ && line.includes(",")) { fail(`elevation "${c[3]}" isn't a number`); return; }
                f = { id: c[0], n: c[en ? 2 : 1], e: c[en ? 1 : 2], z: hasZ ? c[3] : "", desc: c.slice(hasZ ? 4 : 3).join(line.includes(",") && c.length > 5 ? "," : " ") };
            }
            try {
                if (blank(f.id)) throw new Error("no point number");
                const p = { id: String(f.id).trim(), n: num(f.n, "Northing"), e: num(f.e, "Easting"), z: optNum(f.z, "Elevation"), desc: String(f.desc || "").trim(), line: i + 1 };
                const q = {};
                QUALITY.forEach(k => { if (!blank(f[k])) q[k] = k === "status" ? String(f[k]).trim().toUpperCase() : num(f[k], k.toUpperCase()); });
                if (Object.keys(q).length) p.q = q;
                points.push(p);
            } catch (err) { fail(err.message); }
        });
        return { points, bad };
    }

    /** Points for a computation: nothing read, or any row unreadable, is an error (not a partial answer). */
    function requirePoints(text, order, label) {
        const r = parsePoints(text, order);
        if (r.bad.length) throw new Error(`${label}, line ${r.bad[0].line}: ${r.bad[0].why}${r.bad.length > 1 ? ` (and ${r.bad.length - 1} more unreadable row(s))` : ""}`);
        if (!r.points.length) throw new Error(`${label}: no points. Paste or open a point file (P,N,E,Z,D).`);
        return r.points;
    }

    /** Points by number; a number used twice is an error because the match would be a guess. */
    function indexPoints(points, label) {
        const m = new Map();
        points.forEach(p => { const k = p.id.toUpperCase(); if (m.has(k)) throw new Error(`${label}: point ${p.id} is listed twice.`); m.set(k, p); });
        return m;
    }

    // ── Output ──────────────────────────────────────────────────────────────

    const cell = v => { const s = v == null ? "" : String(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const toCsv = rows => rows.map(r => r.map(cell).join(",")).join("\r\n") + "\r\n";
    const pnezd = points => toCsv([["P", "N", "E", "Z", "D"]].concat(points.map(p => [p.id, p.n.toFixed(4), p.e.toFixed(4), p.z == null ? "" : p.z.toFixed(4), p.desc || ""])));
    /** Fixed decimals, or "n/a" when nothing was computed. */
    const fx = (v, d) => (v == null || !Number.isFinite(v) ? "n/a" : v.toFixed(d == null ? 3 : d));
    /** Signed, for residuals and corrections. */
    const sg = (v, d) => (v == null || !Number.isFinite(v) ? "n/a" : (v >= 0 ? "+" : "") + v.toFixed(d == null ? 3 : d));

    // ── Points shared between the tools ─────────────────────────────────────

    const SHARED = "shared points";
    let _shared = null;
    const copy = ps => ps.map(p => Object.assign({}, p));
    function share(points, label) {
        _shared = points && points.length ? { label, points: copy(points) } : null;
        if (_shared) window.FieldDrafts.put(SHARED, _shared).catch(() => { /* still shared until the page closes; each tool shows its own save state */ });
    }
    const shared = () => (_shared ? { label: _shared.label, points: copy(_shared.points) } : null);

    // ── Render ──────────────────────────────────────────────────────────────

    const $ = id => document.getElementById(id);
    const clean = v => window.cleanText(v == null ? "" : v);
    const val = id => { const el = $(id); return el ? el.value : ""; };

    /** A labelled input. o: { type, value, ph, hint, w }. A shown value is a starting point the user can see and change. */
    const field = (id, label, o) => { o = o || {}; return `<div class="ft-field"${o.w ? ` style="flex-basis:${o.w}"` : ""}><label for="${id}">${label}</label><input id="${id}" type="text"${o.num ? ' inputmode="decimal"' : ""} value="${clean(o.value)}" placeholder="${clean(o.ph)}" autocomplete="off">${o.hint ? `<small>${o.hint}</small>` : ""}</div>`; };
    const select = (id, label, options, chosen) => `<div class="ft-field"><label for="${id}">${label}</label><select id="${id}">${options.map(o => `<option value="${o[0]}"${o[0] === chosen ? " selected" : ""}>${o[1]}</option>`).join("")}</select></div>`;
    const button = (id, icon, label, primary) => `<button type="button" class="btn ${primary ? "btn-primary" : "btn-secondary"} btn-sm" id="${id}"><i class="fa-solid ${icon}" aria-hidden="true"></i> ${label}</button>`;
    /** A text box with Open file, optional sample and optional "use shared points". */
    const box = (id, label, o) => { o = o || {}; return `<div class="ft-box"><label for="${id}">${label}</label>
        <textarea id="${id}" rows="${o.rows || 6}" spellcheck="false" placeholder="${clean(o.ph)}"></textarea>
        <div class="ft-row"><label class="btn btn-secondary btn-sm ft-file" for="${id}-file"><i class="fa-solid fa-folder-open" aria-hidden="true"></i> Open file<input type="file" id="${id}-file" aria-label="Open a file for ${clean(label)}" accept="${o.accept || ".csv,.txt,.pnt,.asc"}"></label>
        ${o.shared ? button(id + "-shared", "fa-share-nodes", "Use shared points") : ""}</div></div>`; };
    const card = (title, body, hint) => `<section class="ft-card"><h3>${title}</h3>${hint ? `<p class="ft-hint">${hint}</p>` : ""}${body}</section>`;
    const row = (...x) => `<div class="ft-row">${x.join("")}</div>`;
    /**
     * A table that becomes one card per row on a narrow screen (style.css, .ft-table). A cell is a
     * value, { v, cls } for a coloured value, or { html } for trusted markup such as a checkbox.
     */
    const table = (head, rows, caption) => `<div class="ft-table" tabindex="0" role="region" aria-label="${clean(caption)}"><table class="data-table"><caption>${clean(caption)}</caption><thead><tr>${head.map(h => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => { const o = c && typeof c === "object" ? c : { v: c }; return `<td data-label="${clean(head[i])}"${o.cls ? ` class="${o.cls}"` : ""}>${o.html || clean(o.v)}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div>`;
    /** A pass / fail / not-scored cell: the word carries the meaning, colour only repeats it. */
    const verdict = p => ({ v: p === null ? "Not scored" : p ? "Pass" : "Fail", cls: p === null ? "na" : p ? "ok" : "bad" });
    const chip = (label, value, cls) => `<span class="eb-chip ${cls || ""}">${label} <b>${clean(value)}</b></span>`;
    const chips = list => `<div class="eb-summary">${list.join("")}</div>`;
    const notes = (list, cls) => (list.length ? `<ul class="ft-notes ${cls || ""}">${list.map(n => `<li>${clean(n)}</li>`).join("")}</ul>` : "");
    const guide = topic => `<button type="button" class="ft-guide" data-guide="${topic}"><i class="fa-solid fa-circle-question" aria-hidden="true"></i> How to use this tool</button>`;

    /**
     * Build a tool's tab. Editing any input marks the results (outId) as out of date, so an answer
     * is never read against inputs it didn't come from. Fields listed in `keep` are remembered in
     * this browser as settings. Everything typed or opened is saved on this device as it changes.
     * `extra` = { get(), set(x) } carries what isn't in a form box: get() returns plain data or
     * null when there is none, and set(null) clears it.
     */
    function mount(rootId, topic, html, outId, keep, extra) {
        const root = $(rootId);
        if (!root) return false;
        window.setSafeHTML(root, `<div class="ft"><div class="ft-top">${guide(topic)}<span class="ft-state" data-offline role="status"></span><span class="ft-state" data-saved></span><button type="button" class="ft-guide" data-clear hidden>Clear this tool</button></div>${html}</div>`);
        const tool = { root, outId, topic, keep: keep || [], extra: extra || { get: () => null, set() {} }, timer: null, restoring: false, touched: false };
        tools.set(topic, tool);
        root.querySelector("[data-clear]")?.addEventListener("click", () => clearTool(tool));
        // Any button may change what's in the boxes from code (a sample, a stored point), so a press saves too.
        root.addEventListener("click", ev => { const b = ev.target.closest("button"); if (b && !b.matches("[data-guide], [data-clear]")) touch(tool); });
        if (window.Offline) window.Offline.watch((state, words) => { const el = root.querySelector("[data-offline]"); if (el) { el.textContent = words; el.dataset.offline = state; } });
        root.querySelector("[data-guide]")?.addEventListener("click", () => { if (window.FieldGuide) window.FieldGuide.open(topic); });
        const key = `fieldiq.tool.${topic}`;
        let saved = {};
        try { saved = JSON.parse(window.localStorage.getItem(key)) || {}; } catch (e) { /* storage blocked or damaged: start from the shown values */ }
        (keep || []).forEach(id => { const el = $(id); if (el && typeof saved[id] === "string") el.value = saved[id]; });
        const changed = ev => {
            if (tool.restoring) return;
            touch(tool);
            if (ev.target.closest && ev.target.closest(`#${outId}`)) return;
            stale(outId);
            if (!(keep || []).includes(ev.target.id)) return;
            keep.forEach(id => { saved[id] = val(id); });
            try { window.localStorage.setItem(key, JSON.stringify(saved)); } catch (e) { /* private window: settings just aren't remembered */ }
        };
        root.addEventListener("input", changed); root.addEventListener("change", changed);
        return true;
    }

    // ── Saved work ──────────────────────────────────────────────────────────

    const LAST = "fieldiq.tool.last", tools = new Map();
    let _ctx = null, moved = false;
    const when = at => new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    function say(tool, text, bad) {
        const el = tool.root.querySelector("[data-saved]"), b = tool.root.querySelector("[data-clear]");
        if (el) { el.textContent = text; el.classList.toggle("bad", !!bad); if (bad) el.setAttribute("role", "alert"); else el.removeAttribute("role"); }
        if (b) b.hidden = !text;
    }
    function touch(tool) { tool.touched = true; clearTimeout(tool.timer); tool.timer = setTimeout(() => save(tool), 400); }
    /** Save one tool now. False when the browser refused, which the tool then shows. */
    async function save(tool) {
        clearTimeout(tool.timer); tool.timer = null;
        const c = window.FieldDrafts.collect(tool.root, tool.outId, tool.keep), extra = tool.extra.get(), at = Date.now();
        try {
            if (c.blank && !extra) { await window.FieldDrafts.del(tool.topic); say(tool, ""); }
            else { await window.FieldDrafts.put(tool.topic, { at, values: c.values, extra }); say(tool, `Saved on this device ${when(at)}`); }
            return true;
        } catch (e) { say(tool, "Not saved: this browser is blocking storage or is out of space. Download your points before you close or reload.", true); return false; }
    }
    /** Save everything still waiting. True when nothing was lost. */
    const flush = async () => (await Promise.all([...tools.values()].filter(x => x.timer != null).map(save))).every(Boolean);

    function wipe(tool) {
        clearTimeout(tool.timer); tool.timer = null;
        tool.restoring = true;
        try { tool.extra.set(null); window.FieldDrafts.reset(tool.root, tool.outId, tool.keep); } finally { tool.restoring = false; }
        const out = $(tool.outId);
        if (out) { window.setSafeHTML(out, ""); out.classList.remove("ft-stale"); }
        say(tool, "");
    }
    async function clearTool(tool) {
        if (!(await _ctx.showConfirmModal("Clear everything entered in this tool? Settings such as tolerances are kept. This can't be undone."))) return;
        wipe(tool);
        try { await window.FieldDrafts.del(tool.topic); _ctx.showToast("Cleared"); } catch (e) { _ctx.showToast("The saved copy couldn't be removed.", true); }
    }
    /** Clear every field tool and the shared points, on the screen and on the device. */
    async function clearAll() {
        if (!(await _ctx.showConfirmModal("Clear the work saved in all the field tools on this device? This can't be undone."))) return;
        tools.forEach(wipe); _shared = null;
        try { await window.FieldDrafts.clear(); _ctx.showToast("All saved field work was cleared from this device"); } catch (e) { _ctx.showToast("The saved work couldn't be removed.", true); }
    }

    /** Put back what was saved, then reopen the field tool that was open. */
    async function restoreAll() {
        let saved;
        try { saved = await window.FieldDrafts.all(); } catch (e) { return; }   // nothing saved can be read; the first save says so
        if (!_shared && saved.get(SHARED)) _shared = saved.get(SHARED);
        tools.forEach(tool => {
            const rec = saved.get(tool.topic);
            if (!rec || tool.touched) return;
            tool.restoring = true;
            try { tool.extra.set(rec.extra || null); window.FieldDrafts.apply(tool.root, tool.outId, rec.values); say(tool, `Restored from ${when(rec.at)}`); }
            catch (e) { say(tool, `The work saved ${when(rec.at)} couldn't be put back.`, true); }
            finally { tool.restoring = false; }
        });
        let last = null;
        try { last = window.localStorage.getItem(LAST); } catch (e) { /* storage blocked: start on the usual tab */ }
        if (last && !moved && [...tools.values()].some(x => x.root.closest(".tab-pane")?.id === last)) openTab(last);
    }

    const Plugin = {
        init(ctx) { _ctx = ctx; },
        setupEvents() {
            document.addEventListener("click", ev => {
                const b = ev.target.closest && ev.target.closest(".nav-btn[data-tab]");
                if (!b) return;
                moved = true;
                try { if ([...tools.values()].some(x => x.root.closest(".tab-pane")?.id === b.dataset.tab)) window.localStorage.setItem(LAST, b.dataset.tab); else window.localStorage.removeItem(LAST); } catch (e) { /* not remembered */ }
            });
            // A phone can close a page in the background without warning, so save as it leaves the screen.
            document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
            window.addEventListener("pagehide", flush);
            setTimeout(restoreAll, 0);   // after every tool has built its tab
        }
    };

    function stale(outId) { const o = $(outId); if (o && o.childElementCount) o.classList.add("ft-stale"); }

    /** Set a box's text from code (file, sample, shared points) and tell the tool its input changed. */
    function setText(id, text) { const el = $(id); if (el) { el.value = text; el.dispatchEvent(new Event("input", { bubbles: true })); } }

    /** Wire a box's Open file / shared buttons. onLoad(name, text) may return replacement text (e.g. a converted raw file). */
    function wireBox(id, ctx, onLoad) {
        const area = $(id);
        if (!area) return;
        $(id + "-file")?.addEventListener("change", async ev => {
            const file = ev.target.files && ev.target.files[0];
            if (!file) return;
            try {
                const text = await file.text(), out = onLoad ? onLoad(file.name, text) : null;
                setText(id, typeof out === "string" ? out : text);
                ctx.showToast(`Opened ${file.name}`);
            } catch (err) { ctx.showToast(`${file.name}: ${err.message}`, true); }
            ev.target.value = "";
        });
        $(id + "-shared")?.addEventListener("click", () => {
            const s = shared();
            if (!s) { ctx.showToast("No shared points yet — use “Share with other tools” in a field tool first.", true); return; }
            setText(id, pnezd(s.points));
            ctx.showToast(`${s.points.length} point(s) from ${s.label}`);
        });
    }

    /** Run a computation for a button: errors go to the result box, and an old result never outlives new input. */
    function attempt(outId, fn) {
        const out = $(outId);
        out.classList.remove("ft-stale");
        let ok = true;
        try { fn(out); } catch (err) {
            window.setSafeHTML(out, `<div class="eb-msgs" role="alert"><span class="err">${clean(err.message)}</span></div>`);
            ok = false;
        }
        // In one column the results land below the inputs: bring them up, or a phone shows nothing happening.
        const r = out.getBoundingClientRect ? out.getBoundingClientRect() : null;
        if (r && (r.top > window.innerHeight * 0.75 || r.bottom < 0)) out.scrollIntoView({ block: "start" });
        return ok;
    }
    const on = (id, fn) => $(id)?.addEventListener("click", fn);
    /** Open another tab through the app's own navigation. */
    const openTab = tab => document.querySelector(`.nav-btn[data-tab="${tab}"]`)?.click();

    /**
     * A plan sketch, north up. o: { label, points: [{ n, e, id, cls }], lines: [[p, p, …]],
     * ellipses: [{ n, e, a, b, az }] with axes already exaggerated by `ellipseScale` }.
     */
    function plot(host, o) {
        const all = o.points.concat(...(o.lines || [])).filter(p => Number.isFinite(p.n) && Number.isFinite(p.e));
        host.textContent = "";
        if (!all.length) return;
        const W = 640, H = 400, pad = 46, min = k => all.reduce((m, p) => Math.min(m, p[k]), Infinity), max = k => all.reduce((m, p) => Math.max(m, p[k]), -Infinity);
        const n0 = min("n"), n1 = max("n"), e0 = min("e"), e1 = max("e"), k = Math.min((W - 2 * pad) / Math.max(e1 - e0, 1e-6), (H - 2 * pad) / Math.max(n1 - n0, 1e-6), 1e6);
        const x = p => W / 2 + (p.e - (e0 + e1) / 2) * k, y = p => H / 2 - (p.n - (n0 + n1) / 2) * k;
        const mk = (tag, a, parent) => { const el = document.createElementNS("http://www.w3.org/2000/svg", tag); Object.keys(a).forEach(n => el.setAttribute(n, a[n])); parent.appendChild(el); return el; };
        const svg = mk("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": o.label, class: "ft-plot" }, host);
        (o.lines || []).forEach(l => mk("polyline", { points: l.map(p => `${x(p).toFixed(1)},${y(p).toFixed(1)}`).join(" "), class: "ft-line" }, svg));
        const big = Math.max(0, ...(o.ellipses || []).map(q => q.a)), ek = big > 0 ? 34 / big : 0;
        (o.ellipses || []).forEach(q => mk("ellipse", { cx: 0, cy: 0, rx: Math.max(1, q.b * ek), ry: Math.max(1, q.a * ek), transform: `translate(${x(q).toFixed(1)} ${y(q).toFixed(1)}) rotate(${q.az.toFixed(1)})`, class: "ft-ell" }, svg));
        o.points.forEach(p => { mk("circle", { cx: x(p), cy: y(p), r: 4, class: `ft-pt ${p.cls || ""}` }, svg); if (o.points.length <= 60) mk("text", { x: x(p) + 7, y: y(p) - 6, class: "ft-lbl" }, svg).textContent = p.id; });
        if (big > 0) mk("text", { x: 10, y: H - 10, class: "ft-lbl" }, svg).textContent = `Ellipses enlarged ×${Math.round(ek / k).toLocaleString("en-US")}`;
    }

    /** Load points into the Linework Editor as figures, asking first if it already holds work. */
    async function sendToLinework(points, ctx) {
        const E = window.LineworkEngine, figs = E.buildFigures(points.map(p => ({ ptNum: /^\d+$/.test(p.id) ? Number(p.id) : p.id, n: p.n, e: p.e, z: p.z == null ? 0 : p.z, desc: p.desc })), "byCode");
        if (!figs.length) { ctx.showToast("No linework in these points — no code has two or more shots.", true); return false; }
        if (window.Linework.getFigures().length && !(await ctx.showConfirmModal("Replace what's in the Linework Editor with these points?"))) return false;
        const n = window.Linework.loadFigures(figs);
        openTab("tab-linework");
        ctx.showToast(`Sent ${n} figure(s) to the Linework Editor`);
        return true;
    }

    /** Download and file in the Reports Hub (category survey). */
    function report(title, filename, content, metadata) {
        window.COGO.downloadText(filename, content, "text/plain");
        if (window.Reports && window.Reports.addReport) window.Reports.addReport({ title, type: "field-tools", category: "survey", format: "log", filename, content, metadata: metadata || {} });
    }
    const download = (name, text, mime) => window.COGO.downloadText(name, text, mime || "text/csv");
    const stamp = title => `${title}\r\n${"=".repeat(title.length)}\r\nMade ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC with FieldIQ. Review by the surveyor in responsible charge is required.\r\n\r\n`;

    window.FieldKit = {
        num, optNum, parseAngle, formatDms, parseDirection, sta, parseSta, cellsOf, parsePoints, requirePoints, indexPoints, toCsv, pnezd, fx, sg, share, shared,
        $, clean, val, setText, field, select, button, box, card, row, table, verdict, chip, chips, notes, mount, wireBox, attempt, on, openTab, plot, sendToLinework, report, download, stamp, flush, clearAll
    };
    if (window.PluginRegistry) window.PluginRegistry.register(MANIFEST, Plugin);
})();
