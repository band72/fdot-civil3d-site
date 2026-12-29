/**
 * Plugin: level-notes (Level Notes tab)
 * plugins/level-notes/level-notes.js — the screen; the reduction is in level-engine.js.
 */
(function () {
    "use strict";

    const MANIFEST = {
        name: "level-notes", version: "1.0.0", tab: "tab-levels", icon: "fa-ruler-vertical", tier: "Free", dependencies: ["field-kit"],
        description: "Differential level notes: height of instrument, page check, closure against a standard, adjustment, and elevations onto a point file."
    };
    const K = window.FieldKit, L = window.LevelNotes, { $, val } = K, HEAD = "Point,BS,IS,FS,Known,BSD,FSD";
    const SAMPLE = `${HEAD}\nBM A,4.213,,,25.100,150,\nTP1,5.107,,3.052,,180,152\nMH 12,,6.334,,,,\nTP2,2.958,,4.815,,160,178\nBM B,,,3.391,26.131,,165\n`;
    const QUICK = [["lv-p", "Point"], ["lv-bs", "BS"], ["lv-is", "IS"], ["lv-fs", "FS"], ["lv-k", "Known elev"], ["lv-bd", "BS dist"], ["lv-fd", "FS dist"]];
    const KEEP = ["lv-rule", "lv-coef", "lv-bal"];
    let state = null;

    // ── Render ──────────────────────────────────────────────────────────────

    function render() {
        const rules = Object.entries(L.CLASSES).map(([k, c]) => [k, `${c[0]} (${c[1]} mm √km)`]).concat([["mile", "My own: ft × √miles"], ["setup", "My own: ft × √setups"]]);
        K.mount("levels-root", "level-notes", `<div class="ft-cols"><div>
            ${K.card("1. Notes", K.row(...QUICK.map(q => K.field(q[0], q[1], { w: "5.2rem", num: q[0] !== "lv-p" && q[0] !== "lv-k" }))) + K.row(K.button("lv-add", "fa-plus", "Add this row"))
                + K.box("lv-notes", HEAD.replace(/,/g, ", "), { rows: 9, ph: HEAD }) + K.row(K.button("lv-sample", "fa-flask", "Load sample")), "One row per rod reading. A turning point has its FS and the next BS on the same row. Enter a known elevation on every benchmark. Sight distances are optional, but the closure standards need them.")}
            ${K.card("2. Closure", K.row(K.select("lv-rule", "Allowable misclosure (loop)", rules, "third"), K.field("lv-coef", "My coefficient (ft)", { ph: "0.05", num: true }), K.field("lv-bal", "Flag sights unbalanced by (ft)", { value: "30", num: true })), "Class limits are the FGCS 1984 loop values. Use the standard your contract names.")}
            ${K.card("3. Put elevations on points (optional)", K.box("lv-pts", "Point file", { rows: 4, shared: true, ph: "MH 12,5000.00,10000.00,24.9,MH" }), "Points with the same name as a leveled point get its adjusted elevation.")}
            ${K.row(K.button("lv-run", "fa-play", "Reduce and adjust", true))}</div>
            <div id="lv-out" aria-live="polite"></div></div>`, "lv-out", KEEP, { get: () => null, set() { state = null; } });
    }

    function run(out) {
        state = null;
        const r = L.reduce(L.parseNotes(val("lv-notes"))), v = L.judge(r, val("lv-rule"), val("lv-coef")), lim = K.optNum(val("lv-bal"), "Balance limit", { min: 0 }), bad = lim == null ? [] : L.balance(r, lim);
        state = { r, v };
        const e = x => (x == null ? "" : x.toFixed(3));
        window.setSafeHTML(out, K.card("Closure", K.table(["Run", "Setups", "Length (ft)", "ΣBS − ΣFS", "Misclosure", "Allowable", "Result"], r.sections.map((s, i) => [`${s.from} to ${s.to}`, s.setups, K.fx(s.length, 0), K.sg(s.sumBS - s.sumFS), K.sg(s.misclosure), K.fx(v[i].allowable), K.verdict(v[i].pass)]), "Each run between known elevations")
            + K.notes(r.sections.flatMap((s, i) => (s.misclosure == null ? [`${s.from} to ${s.to} doesn't end on a known elevation, so it has no closure and is not adjusted.`] : v[i].allowable == null ? [`${s.from} to ${s.to}: this standard needs sight distances, so the closure isn't scored.`] : v[i].pass === false ? [`${s.from} to ${s.to} is out. The adjusted elevations below only spread the error; find the bust or rerun the line.`] : [])).concat(bad.map(b => `Setup ${b.from} to ${b.to}: sights differ by ${b.imbalance.toFixed(0)} ft.`))))
            + K.card("Elevations", K.table(["Point", "BS", "HI", "IS", "FS", "Elevation", "Adjusted"], r.rows.map(x => [x.point, e(x.bs), e(x.hi), e(x.is), e(x.fs), K.fx(x.elev), K.fx(x.adj)]), `Adjusted by ${[...new Set(r.sections.map(s => s.basis).filter(Boolean))].join(" and ") || "nothing: no closed run"}`)
                + K.row(K.button("lv-dl", "fa-file-csv", "Download elevations", true), K.button("lv-apply", "fa-arrow-right-to-bracket", "Put on my points"), K.button("lv-report", "fa-file-lines", "Save report"))));
    }

    const Plugin = {
        init() { render(); },
        setupEvents(ctx) {
            K.wireBox("lv-notes", ctx); K.wireBox("lv-pts", ctx);
            K.on("lv-sample", () => K.setText("lv-notes", SAMPLE));
            const add = () => {
                const v = QUICK.map(q => val(q[0]).trim());
                try { if (!v[0]) throw new Error("Enter the point name."); L.parseNotes(HEAD + "\n" + K.toCsv([v])); } catch (err) { ctx.showToast(err.message.replace(/^Line \d+:? /, ""), true); return; }
                const old = val("lv-notes").trimEnd();
                K.setText("lv-notes", (old || HEAD) + "\n" + K.toCsv([v]).trim() + "\n");
                QUICK.forEach(q => { $(q[0]).value = ""; }); $("lv-p").focus();
            };
            K.on("lv-add", add);
            QUICK.forEach(q => $(q[0])?.addEventListener("keydown", ev => { if (ev.key === "Enter") { ev.preventDefault(); add(); } }));
            K.on("lv-run", () => K.attempt("lv-out", run));
            $("lv-out")?.addEventListener("click", ev => {
                const b = ev.target.closest("button");
                if (!b || !state) return;
                if (b.id === "lv-dl") K.download("level_elevations.csv", K.toCsv([["Point", "Elevation", "Adjusted"]].concat(state.r.rows.map(x => [x.point, x.elev.toFixed(4), x.adj == null ? "" : x.adj.toFixed(4)]))));
                else if (b.id === "lv-report") { K.report("Level Notes", "level_notes.txt", K.stamp("LEVEL NOTES") + L.report(state.r, state.v), { runs: state.r.sections.length }); ctx.showToast("Report saved, and added to the Reports Hub"); }
                else if (b.id === "lv-apply") {
                    try {
                        const x = L.applyTo(K.requirePoints(val("lv-pts"), "NE", "Point file"), state.r);
                        if (!x.changed.length) throw new Error("No point in the point file has the name of a leveled point with an adjusted elevation.");
                        K.share(x.points, "Level Notes"); K.download("points_leveled.csv", K.pnezd(x.points));
                        ctx.showToast(`Elevations put on ${x.changed.length} point(s); downloaded and shared`);
                    } catch (err) { ctx.showToast(err.message, true); }
                }
            });
        }
    };
    if (window.PluginRegistry) window.PluginRegistry.register(MANIFEST, Plugin);
})();
