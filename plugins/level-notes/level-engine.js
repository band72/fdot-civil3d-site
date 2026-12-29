/**
 * Level Notes engine — pure functions for plugins/level-notes (no DOM).
 * plugins/level-notes/level-engine.js
 *
 * Reduces differential level notes by height of instrument, closes each run between known
 * elevations, compares the misclosure with an allowable, and spreads it by sight distance (or by
 * setup when distances weren't recorded). An intermediate shot takes the adjusted elevation of its
 * setup's backsight point. Readings and elevations are feet. Exposes window.LevelNotes.
 */
(function () {
    "use strict";

    const K = window.FieldKit;
    const COLS = ["point", "bs", "is", "fs", "known", "bsd", "fsd"];
    const NAMES = { point: /^(p|pt|point|sta|station|name|id)$/, bs: /^(bs|backsight)$/, is: /^(is|ifs|ss|sideshot|intermediate)$/, fs: /^(fs|foresight)$/, known: /^(known|elev|elevation|knownelev|knownelevation|benchmark)$/, bsd: /^(bsd|bsdist|bsdistance)$/, fsd: /^(fsd|fsdist|fsdistance)$/ };
    const READ = { bs: "BS", is: "IS", fs: "FS", known: "known elevation", bsd: "BS distance", fsd: "FS distance" };
    // FGCS 1984 vertical control loop misclosure, mm × √(km of loop)
    const CLASSES = { first1: ["First order, class I", 4], first2: ["First order, class II", 5], second1: ["Second order, class I", 6], second2: ["Second order, class II", 8], third: ["Third order", 12] };

    /** Rows Point,BS,IS,FS,Known,BSD,FSD (or any order with a header). */
    function parseNotes(text) {
        const rows = []; let cols = COLS, started = false;
        String(text || "").split(/\r?\n/).forEach((l, i) => {
            if (!l.trim() || /^\s*[#;]/.test(l)) return;
            const c = K.cellsOf(l.trim());
            if (!started) {
                started = true;
                const keys = c.map(h => COLS.find(k => NAMES[k].test(h.toLowerCase().replace(/[^a-z]/g, ""))) || null);
                if (keys.includes("point") && keys.includes("bs") && keys.includes("fs")) { cols = keys; return; }
            }
            const r = { line: i + 1 };
            COLS.forEach(k => { const v = c[cols.indexOf(k)]; r[k] = k === "point" ? String(v || "").trim() : K.optNum(v, `Line ${i + 1} ${READ[k]}`, /d$/.test(k) ? { min: 0 } : null); });
            if (!r.point) throw new Error(`Line ${i + 1}: no point name.`);
            rows.push(r);
        });
        if (!rows.length) throw new Error("No level notes. Enter one row per rod reading.");
        return rows;
    }

    /** Reduce and adjust. Returns { rows (+ elev, hi, adj, setup, section), sections, setups }. */
    function reduce(notes) {
        const rows = notes.map(r => Object.assign({}, r, { elev: null, hi: null, adj: null, setup: null, section: null })), sections = [], setups = [];
        const fail = (r, why) => { throw new Error(`Line ${r.line} (${r.point}): ${why}`); };
        if (rows[0].known == null) fail(rows[0], "the first point needs a known elevation.");
        if (rows[0].bs == null || rows[0].is != null || rows[0].fs != null) fail(rows[0], "the first row must be a backsight on the known point, and nothing else.");
        let hi = null, sec = null, setup = null;
        const open = r => { sec = { from: r.point, to: r.point, start: r.known, sumBS: 0, sumFS: 0, setups: 0, length: 0, misclosure: null, pageCheck: null, basis: null, _su: [] }; sections.push(sec); };
        rows.forEach((r, i) => {
            if (i === 0) { r.elev = r.known; open(r); }
            else {
                if (r.is != null && r.fs != null) fail(r, "a row can't have both an IS and an FS.");
                if (r.is == null && r.fs == null) fail(r, r.bs != null ? "there is a BS but no FS. A turning point needs both." : "there is no rod reading.");
                if (r.is != null && r.bs != null) fail(r, "take the BS on a turning point (FS), not on an intermediate shot.");
                if (hi == null) fail(r, "there is no backsight for this reading.");
                r.elev = hi - (r.fs != null ? r.fs : r.is);
                r.setup = setups.length - 1; r.section = sections.length - 1;
                if (r.fs != null) {
                    sec.sumFS += r.fs; sec.setups++; sec.to = r.point; sec._su.push(setup);
                    setup.fsd = r.fsd; setup.to = r.point; hi = null;
                    sec.length = sec.length == null || setup.bsd == null || r.fsd == null ? null : sec.length + setup.bsd + r.fsd;
                    if (r.known != null) { sec.misclosure = r.elev - r.known; sec.pageCheck = Math.abs(sec.sumBS - sec.sumFS - (r.elev - sec.start)) < 1e-6; }
                }
            }
            if (r.bs != null) {
                if (r.known != null && i > 0) open(r);
                hi = (r.known != null ? r.known : r.elev) + r.bs;
                r.hi = hi; sec.sumBS += r.bs;
                setup = { from: r.point, to: null, bsd: r.bsd, fsd: null };
                setups.push(setup);
            }
        });
        if (hi != null && rows[rows.length - 1].is == null) fail(rows[rows.length - 1], "the last backsight has no foresight after it.");
        // Spread each section's misclosure.
        sections.forEach(s => {
            if (s.misclosure == null) return;
            s.basis = s.length > 0 ? "distance" : "setups";
            const total = s.basis === "distance" ? s.length : s.setups; let run = 0;
            s._su.forEach(u => { u.before = -s.misclosure * run / total; run += s.basis === "distance" ? u.bsd + u.fsd : 1; u.after = -s.misclosure * run / total; });
        });
        rows.forEach((r, i) => {
            if (i === 0) { r.adj = r.known; return; }
            const s = sections[r.section], u = setups[r.setup];
            if (s.misclosure != null && u.after != null) r.adj = r.known != null && r.fs != null ? r.known : r.elev + (r.fs != null ? u.after : u.before);
        });
        return { rows, sections, setups };
    }

    /** Allowable misclosure in feet, or null when the notes don't have what the rule needs. */
    function allowable(rule, lengthFt, setups, coef) {
        if (rule === "setup") return K.num(coef, "Feet per square root of setups", { above: 0 }) * Math.sqrt(setups);
        const own = rule === "mile" ? K.num(coef, "Feet per square root of miles", { above: 0 }) : null;
        if (own == null && !CLASSES[rule]) throw new Error("Choose a closure standard.");
        if (!(lengthFt > 0)) return null;
        return own != null ? own * Math.sqrt(lengthFt / 5280) : CLASSES[rule][1] * Math.sqrt(lengthFt * 0.3048 / 1000) / 304.8;
    }
    const judge = (r, rule, coef) => r.sections.map(s => { const a = allowable(rule, s.length, s.setups, coef); return { allowable: a, pass: a == null || s.misclosure == null ? null : Math.abs(s.misclosure) <= a + 1e-9 }; });
    /** Setups whose backsight and foresight distances differ by more than a limit (feet). */
    const balance = (r, limit) => r.setups.filter(u => u.bsd != null && u.fsd != null).map(u => Object.assign({ imbalance: Math.abs(u.bsd - u.fsd) }, u)).filter(u => u.imbalance > limit);

    /** Put leveled elevations on a point file, by point number. Only adjusted (closed) elevations are used. */
    function applyTo(points, r) {
        const by = new Map(), changed = [];
        r.rows.forEach(x => { if (x.adj != null) by.set(x.point.toUpperCase(), x.adj); });
        return { points: points.map(p => { const z = by.get(p.id.toUpperCase()); if (z == null) return Object.assign({}, p); changed.push(p.id); return Object.assign({}, p, { z }); }), changed };
    }

    function report(r, verdicts) {
        const { fx, sg } = K, L = ["Point             BS       HI       IS       FS     Elev  Adjusted"], c = (v, d) => (v == null ? "" : v.toFixed(d || 3)).padStart(9);
        r.rows.forEach(x => L.push(`${x.point.padEnd(12)}${c(x.bs)}${c(x.hi)}${c(x.is)}${c(x.fs)}${c(x.elev)}${x.adj == null ? "      n/a" : c(x.adj)}`));
        r.sections.forEach((s, i) => {
            const v = verdicts[i];
            L.push("", `Run ${s.from} to ${s.to}: ${s.setups} setup(s), length ${s.length == null ? "n/a (sight distances missing)" : fx(s.length, 0) + " ft"}`, `  Sum BS ${fx(s.sumBS)}   Sum FS ${fx(s.sumFS)}   Difference ${sg(s.sumBS - s.sumFS)}`,
                `  Misclosure ${sg(s.misclosure)}   Allowable ${fx(v.allowable)}   ${v.pass === null ? "Not scored" : v.pass ? "PASS" : "FAIL"}`, `  ${s.basis ? `Adjusted by ${s.basis}` : "Not tied to a known elevation, so not adjusted"}`);
        });
        return L.join("\r\n") + "\r\n";
    }

    window.LevelNotes = { CLASSES, parseNotes, reduce, allowable, judge, balance, applyTo, report };
})();
