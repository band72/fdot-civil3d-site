/**
 * Plugin: net-adjust (Network Adjust tab)
 * plugins/net-adjust/net-adjust.js — the screen; the adjustment is in net-engine.js.
 */
(function () {
    "use strict";

    const MANIFEST = {
        name: "net-adjust", version: "1.0.0", tab: "tab-net-adjust", icon: "fa-circle-nodes", tier: "Free", dependencies: ["field-kit"],
        description: "Horizontal least-squares adjustment (error ellipses, standardized residuals, chi-square) and compass / transit rule traverse balancing."
    };
    const K = window.FieldKit, N = window.NetAdjust, { $, val } = K;
    const SAMPLE_LS = "# Two control points, two new points, with a cross tie\nC A 5000.000 10000.000\nC B 5600.000 10100.000\nA A-B-P 35-32-09\nA B-P-A 100-23-37\nD A-P 860.171\nD B-P 508.284\nA P-Q-B 107-05-58\nD P-Q 639.674\nA Q-A-P 71-58-02\nD Q-A 806.215\nD B-Q 926.652\n";
    const SAMPLE_TR = "N 10-15-00 E 412.57 T1\nAR 258-15-00 388.07 T2\nAR 269-42-00 420.02 T3\nAR 272-14-34 474.59 A\n";
    const SD = [["na-ang", "Angle (seconds)", "5"], ["na-dir", "Bearing (seconds)", "10"], ["na-dist", "Distance (ft)", "0.010"], ["na-ppm", "Distance (ppm)", "2"], ["na-ctr", "Centering (ft)", "0.005"]];
    const KEEP = ["na-method", "na-angles"].concat(SD.map(s => s[0]));
    let state = null;

    // ── Render ──────────────────────────────────────────────────────────────

    function render() {
        K.mount("net-adjust-root", "net-adjust", `<div class="ft-cols"><div>
            ${K.card("Method", K.row(K.select("na-method", "Adjust by", [["ls", "Least squares (network or traverse)"], ["compass", "Compass rule (Bowditch)"], ["transit", "Transit rule"]]), K.select("na-angles", "A plain decimal angle is", [["dd", "Decimal degrees (89.5042)"], ["dms", "DD.MMSS (89.3015)"]])) + K.row(K.button("na-sample", "fa-flask", "Load sample")))}
            <div class="ft-only" id="na-ls">${K.card("Control and observations", K.box("na-obs", "One per line", { rows: 11, ph: "C A 5000.000 10000.000\nA A-B-P 45-00-03\nD A-P 860.231" })
                + `<p class="ft-hint"><b>C</b> name N E: fixed control. <b>A</b> at-from-to angle right. <b>D</b> a-b horizontal distance. <b>B</b> a-b bearing or azimuth. <b>M</b> at-from-to angle distance. <b>P</b> name N E: approximate position, if one is needed. A last number on an A, D or B line is its own standard error.</p>`)}
                ${K.card("Standard errors", K.row(...SD.map(s => K.field(s[0], s[1], { value: s[2], num: true }))), "Starting values. Use your instrument's specification: they decide how much each measurement counts, and whether the test passes.")}</div>
            <div class="ft-only" id="na-tr">${K.card("Traverse", K.box("na-legs", "One leg per line, with an optional point name", { rows: 8, ph: "N 10-15-00 E 412.55 T1\nAR 98-20-30 388.10 T2" }) + K.row(K.field("na-sn", "Start northing", { value: "", num: true }), K.field("na-se", "Start easting", { value: "", num: true })) + K.row(K.field("na-en", "End northing (blank = loop)", { num: true }), K.field("na-ee", "End easting (blank = loop)", { num: true })), "A bearing (N 10-15-00 E), an azimuth (AZ 10-15-00), or an angle right from the leg before (AR 98-20-30), then the horizontal distance.")}</div>
            ${K.row(K.button("na-run", "fa-play", "Adjust", true))}</div>
            <div id="na-out" aria-live="polite"></div></div>`, "na-out", KEEP, { get: () => null, set() { state = null; } });
        showMethod();
    }
    function showMethod() { const ls = val("na-method") === "ls"; if ($("na-ls")) { $("na-ls").hidden = !ls; $("na-tr").hidden = ls; } }

    function runNetwork(out) {
        const d = N.parse(val("na-obs"), val("na-angles")), set = {};
        [["angleSec", "na-ang"], ["dirSec", "na-dir"], ["distFt", "na-dist"], ["distPpm", "na-ppm"], ["centerFt", "na-ctr"]].forEach(([k, id]) => { set[k] = val(id); });
        const r = N.adjust(d, set), w = r.worst >= 0 ? r.obs[r.worst] : null, by = new Map(r.points.map(p => [p.id, p]));
        state = { points: r.points, report: N.report(r), title: "Network Adjustment", file: "network_adjustment.txt", meta: { redundancy: r.redundancy, s0: r.s0 } };
        const notes = [];
        if (!r.chi) notes.push("Nothing is measured twice here, so there is no check and no test. The coordinates are only as good as every single measurement.");
        else if (r.chi.why === "high") notes.push(`The test failed high: the measurements disagree by more than their standard errors allow.${w && w.std > 3 ? ` Look first at ${N.nameOf(w)} on line ${w.line}.` : ""}`);
        else if (r.chi.why === "low") notes.push("The test failed low: the measurements agree better than the standard errors say. Nothing is wrong with the work, but the standard errors are too large.");
        const lone = r.obs.filter(o => o.std == null).length;
        if (r.chi && lone) notes.push(`${lone} measurement(s) have no check on them ("no check" below).`);
        window.setSafeHTML(out, K.card("Result", K.chips([K.chip("Chi-square 95%", r.chi ? (r.chi.pass ? "pass" : "fail") : "not scored", r.chi ? (r.chi.pass ? "ok" : "bad") : ""), K.chip("S0", K.fx(r.s0)), K.chip("Redundancy", r.redundancy)]) + K.notes(notes)
            + `<div id="na-plot"></div>` + K.table(["Point", "Northing", "Easting", "SD N", "SD E", "95% ellipse"], r.points.map(p => [p.id, p.n.toFixed(4), p.e.toFixed(4)].concat(p.fixed ? ["fixed", "fixed", ""] : [K.fx(p.sdN), K.fx(p.sdE), `${K.fx(p.a95)} × ${K.fx(p.b95)} at ${p.az.toFixed(0)}°`])), "Adjusted coordinates")
            + K.table(["Line", "Measurement", "Residual", "Entered SD", "Standardized"], r.obs.map(o => [o.line, N.nameOf(o), o.type === "D" ? `${K.sg(o.v)} ft` : `${K.sg(o.v, 1)}″`, o.type === "D" ? K.fx(o.sd) : `${K.fx(o.sd, 1)}″`, o.std == null ? { v: "no check", cls: "na" } : { v: o.std.toFixed(2), cls: o.std > 3 ? "bad" : "" }]), "Residual is adjusted minus measured. A standardized residual over 3 deserves a look.") + buttons()));
        K.plot($("na-plot"), { label: "Network sketch with 95% error ellipses", points: r.points.map(p => ({ n: p.n, e: p.e, id: p.id, cls: p.fixed ? "fixed" : "" })), lines: r.obs.flatMap(o => (o.type === "A" ? [[by.get(o.at), by.get(o.from)], [by.get(o.at), by.get(o.to)]] : [[by.get(o.from), by.get(o.to)]])), ellipses: r.points.filter(p => !p.fixed).map(p => ({ n: p.n, e: p.e, a: p.a95, b: p.b95, az: p.az })) });
    }
    const buttons = () => K.row(K.button("na-dl", "fa-download", "Download points", true), K.button("na-share", "fa-share-nodes", "Share with other tools"), K.button("na-report", "fa-file-lines", "Save report"));

    function runTraverse(out) {
        const legs = N.parseLegs(val("na-legs"), val("na-angles")), start = { n: K.num(val("na-sn"), "Start northing"), e: K.num(val("na-se"), "Start easting") };
        const en = K.optNum(val("na-en"), "End northing"), ee = K.optNum(val("na-ee"), "End easting");
        if ((en == null) !== (ee == null)) throw new Error("Enter both ending coordinates, or leave both blank for a loop.");
        const v = N.traverse(legs, start, en == null ? null : { n: en, e: ee }, val("na-method"));
        // In a loop the last point is the start again; one of the two is enough in the point file.
        state = { points: v.loop ? v.points.slice(0, -1) : v.points, report: N.traverseReport(v), title: "Traverse Adjustment", file: "traverse_adjustment.txt", meta: { misclosure: v.misclosure } };
        window.setSafeHTML(out, K.card("Result", K.chips([K.chip("Misclosure", `${K.fx(v.misclosure)} ft`), K.chip("Precision", v.ratio == null ? "exact" : `1:${Math.round(v.ratio).toLocaleString("en-US")}`), K.chip("Length", `${v.length.toFixed(2)} ft`)].concat(v.areaSqFt == null ? [] : [K.chip("Area", `${(v.areaSqFt / window.COGO.SQFT_PER_ACRE).toFixed(4)} ac`)]))
            + `<p class="ft-hint">Balance the angles first. These rules spread whatever is left, a blunder included.</p><div id="na-plot"></div>`
            + K.table(["Leg", "Adjusted bearing", "Distance", "dN applied", "dE applied"], v.legs.map((l, i) => [i + 1, window.COGO.azimuthToBearing(l.adjAz), l.adjDist.toFixed(3), K.sg(l.cN), K.sg(l.cE)]), "Balanced legs") + K.table(["Point", "Northing", "Easting"], v.points.map(p => [p.id, p.n.toFixed(4), p.e.toFixed(4)]), "Balanced coordinates") + buttons()));
        K.plot($("na-plot"), { label: "Traverse sketch", points: state.points, lines: [v.points] });
    }

    const Plugin = {
        init() { render(); },
        setupEvents(ctx) {
            K.wireBox("na-obs", ctx); K.wireBox("na-legs", ctx);
            $("na-method")?.addEventListener("change", showMethod);
            K.on("na-sample", () => { if (val("na-method") === "ls") K.setText("na-obs", SAMPLE_LS); else { K.setText("na-legs", SAMPLE_TR); $("na-sn").value = "5000"; $("na-se").value = "10000"; $("na-en").value = ""; $("na-ee").value = ""; } });
            K.on("na-run", () => { state = null; K.attempt("na-out", val("na-method") === "ls" ? runNetwork : runTraverse); });
            $("na-out")?.addEventListener("click", ev => {
                const b = ev.target.closest("button");
                if (!b || !state) return;
                const pts = state.points.map(p => ({ id: p.id, n: p.n, e: p.e, z: null, desc: p.fixed ? "CONTROL" : "ADJ" }));
                if (b.id === "na-dl") K.download("adjusted_points.csv", K.pnezd(pts));
                else if (b.id === "na-share") { K.share(pts, state.title); ctx.showToast(`${pts.length} adjusted point(s) shared with the other field tools`); }
                else if (b.id === "na-report") { K.report(state.title, state.file, K.stamp(state.title.toUpperCase()) + state.report, state.meta); ctx.showToast("Report saved, and added to the Reports Hub"); }
            });
        }
    };
    if (window.PluginRegistry) window.PluginRegistry.register(MANIFEST, Plugin);
})();
