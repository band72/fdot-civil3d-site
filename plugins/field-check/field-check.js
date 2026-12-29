/**
 * Plugin: field-check (Field Check tab)
 * plugins/field-check/field-check.js — the screen; the checks are in field-check-engine.js.
 */
(function () {
    "use strict";

    const MANIFEST = {
        name: "field-check", version: "1.0.0", tab: "tab-field-check", icon: "fa-clipboard-check", tier: "Free", dependencies: ["field-kit", "linework", "easy-button", "fdot-survey"],
        description: "Checks a field file (point file, Carlson RW5, Trimble JobXML) for coding, linework, elevation, GNSS and check-shot problems, and applies the code fixes you tick."
    };
    const K = window.FieldKit, F = window.FieldCheck, { $, val } = K;

    // A made-up job with one of each common mistake.
    const SAMPLE = `Point,Northing,Easting,Elevation,Description,HRMS,VRMS,PDOP,Sats,Status
101,2180000.000,450000.000,25.100,CP,0.012,0.018,1.3,16,FIXED
102,2180400.000,450050.000,26.400,CP,0.011,0.017,1.3,16,FIXED
201,2180050.000,450100.000,25.300,EOP B,0.015,0.024,1.4,15,FIXED
202,2180100.000,450101.000,25.450,EOP,0.016,0.025,1.4,15,FIXED
203,2180150.000,450102.000,30.600,EOP,0.016,0.027,1.4,15,FIXED
204,2180200.000,450103.000,25.750,EPO,0.016,0.026,1.4,15,FIXED
205,2180250.000,450104.000,25.900,EOP E,0.017,0.026,1.5,14,FIXED
206,2180050.000,450130.000,25.200,CURBB,0.015,0.022,1.4,15,FIXED
207,2180110.000,450131.000,25.350,CURB,0.091,0.140,4.8,6,FLOAT
208,2180170.000,450132.000,25.500,CURB,0.016,0.024,1.4,15,FIXED
209,2180120.000,450160.000,24.900,TREE,0.018,0.030,1.6,13,FIXED
210,2180000.020,450000.030,25.130,CHK 101,0.012,0.018,1.3,16,FIXED
211,2180400.180,450050.110,26.450,CHK 102,0.013,0.019,1.3,16,FIXED
`;
    const LIMITS = [["hrms", "HRMS limit (ft)", "0.05"], ["vrms", "VRMS limit (ft)", "0.08"], ["pdop", "PDOP limit", "4"], ["sats", "Fewest satellites", "6"], ["checkH", "Check shot, horizontal (ft)", "0.10"], ["checkV", "Check shot, vertical (ft)", "0.10"], ["zBust", "Elevation bust (ft)", "1.0"], ["maxGap", "Longest gap in a line (ft)", "200"], ["dupDist", "Same-spot distance (ft)", "0.05"]];
    const KEEP = LIMITS.map(l => "fc-" + l[0]).concat("fc-order", "fc-list", "fc-own", "fc-unit");
    let state = null, source = { name: "typed points", notes: [] };

    // ── Render ──────────────────────────────────────────────────────────────

    function render() {
        K.mount("field-check-root", "field-check", `<div class="ft-cols"><div>
            ${K.card("1. Field file", K.box("fc-file", "Points from the collector", { rows: 9, accept: ".csv,.txt,.pnt,.asc,.rw5,.jxl,.xml", ph: "P,N,E,Z,D  (a header row may add HRMS, VRMS, PDOP, Sats, Status)" })
                + K.row(K.select("fc-order", "Column order, if there is no header", [["NE", "P, N, E, Z, D"], ["EN", "P, E, N, Z, D"]]), K.select("fc-unit", "JobXML units", [["", "Use the file's own"], ["usft", "US survey feet"], ["ift", "International feet"], ["m", "Metres"]]))
                + K.row(K.button("fc-sample", "fa-flask", "Load sample")), "Point file (.csv, .txt), Carlson RW5 or Trimble JobXML (.jxl). Raw files are converted to points here.")}
            ${K.card("2. Codes and control", K.row(K.select("fc-list", "Code list", [["std", "Easy Button standard codes"], ["fdot", "FDOT feature codes (4/24/2025)"], ["own", "My own list"]]))
                + `<div class="ft-only" id="fc-own-wrap" hidden>${K.box("fc-own", "My codes", { rows: 4, ph: "EOP,L\nMH,P" })}</div>`
                + K.box("fc-control", "Control for check shots (optional)", { rows: 3, ph: "101,2180000.000,450000.000,25.100,CP" }), "Code a check shot CHK 101 to compare it with point 101. Without a control list, it is compared with point 101 in the field file.")}
            ${K.card("3. Limits", K.row(...LIMITS.map(l => K.field("fc-" + l[0], l[1], { value: l[2], num: true }))), "Starting values, not FDOT requirements. Set them to your project's specification. Leave one blank to skip that check.")}
            ${K.row(K.button("fc-run", "fa-play", "Check the file", true))}</div>
            <div id="fc-out" aria-live="polite"></div></div>`, "fc-out", KEEP, { get: () => (source.name === "typed points" ? null : source), set: x => { state = null; source = x || { name: "typed points", notes: [] }; } });
        showOwn();
    }
    const showOwn = () => { const w = $("fc-own-wrap"); if (w) w.hidden = val("fc-list") !== "own"; };

    /** A raw file becomes a point list with its quality columns, so what is checked is always what is shown. */
    function load(name, text) {
        const r = F.readFile(name, text, val("fc-order"), val("fc-unit") || null);
        source = { name, notes: r.notes };
        return r.format === "Point file" ? null : F.toText(r.points);
    }

    function run() {
        const { points, bad } = K.parsePoints(val("fc-file"), val("fc-order"));
        if (!points.length) throw new Error("No points to check. Open a field file or load the sample.");
        const o = { codes: val("fc-list") === "own" ? F.parseCodes(val("fc-own")) : val("fc-list") === "fdot" ? F.fdotCodes() : F.standardCodes() };
        LIMITS.forEach(l => { o[l[0]] = K.optNum(val("fc-" + l[0]), l[1], { min: 0 }); });
        if (val("fc-control").trim()) o.control = K.requirePoints(val("fc-control"), "NE", "Control");
        state = { points, bad, result: F.check(points, o) };
        show();
    }

    function show() {
        const { result: r, bad } = state, s = r.stats, cls = { ERROR: "bad", WARNING: "", INFO: "na" }, word = { ERROR: "Error", WARNING: "Warning", INFO: "Note" };
        window.setSafeHTML($("fc-out"), K.card("Results", K.chips([K.chip("Points", s.points), K.chip("Errors", s.errors, s.errors ? "bad" : "ok"), K.chip("Warnings", s.warnings, s.warnings ? "warn" : "ok"), K.chip("Check shots", s.checkShots || "none"), K.chip("GNSS quality", s.withQuality ? `${s.withQuality} of ${s.points}` : "not in file")])
            + K.notes(source.notes.concat(bad.map(b => `Line ${b.line} wasn't read: ${b.why}`)))
            + (r.fixes.length ? K.table(["Fix", "Point", "Now", "Change to", "Why"], r.fixes.map((f, i) => [{ html: `<label><input type="checkbox" data-fix="${i}" aria-label="Fix point ${K.clean(f.id)}"${f.sure ? " checked" : ""}></label>` }, f.id, f.from, f.to, f.why]), "Suggested code fixes") + K.row(K.button("fc-apply", "fa-wand-magic-sparkles", "Apply ticked fixes and check again", true)) : "")
            + (r.checks.length ? K.table(["Shot", "Control", "dN", "dE", "Horizontal", "dZ", "Result"], r.checks.map(c => [c.id, c.to || "?", K.sg(c.dn), K.sg(c.de), K.fx(c.dh), K.sg(c.dz), K.verdict(c.pass)]), "Check shots") : "")
            + (r.findings.length ? K.table(["Level", "Check", "Detail"], r.findings.map(f => [{ v: word[f.sev], cls: cls[f.sev] }, f.rule, f.msg]), "Findings") : `<p class="ft-hint">No problems found by the checks that ran.</p>`)
            + K.row(K.button("fc-linework", "fa-pen-ruler", "Send to Linework Editor"), K.button("fc-share", "fa-share-nodes", "Share with other tools"), K.button("fc-dl", "fa-download", "Download points"), K.button("fc-report", "fa-file-lines", "Save report"))));
    }

    const Plugin = {
        init() { render(); },
        setupEvents(ctx) {
            K.wireBox("fc-file", ctx, load); K.wireBox("fc-own", ctx); K.wireBox("fc-control", ctx);
            $("fc-list")?.addEventListener("change", showOwn);
            K.on("fc-sample", () => { source = { name: "sample", notes: ["Sample data, made up to show each kind of finding."] }; K.setText("fc-file", SAMPLE); });
            $("fc-file")?.addEventListener("input", ev => { if (ev.isTrusted) source = { name: "typed points", notes: [] }; });
            K.on("fc-run", () => K.attempt("fc-out", run));
            $("fc-out")?.addEventListener("click", ev => {
                const b = ev.target.closest("button");
                if (!b || !state) return;
                if (b.id === "fc-apply") {
                    const pick = [...document.querySelectorAll("#fc-out [data-fix]:checked")].map(c => state.result.fixes[Number(c.dataset.fix)]);
                    if (!pick.length) { ctx.showToast("Tick at least one fix.", true); return; }
                    if (state.bad.length) { ctx.showToast("Correct the unreadable lines first, so they aren't dropped from the file.", true); return; }
                    K.setText("fc-file", F.toText(F.applyFixes(state.points, pick)));
                    $("fc-order").value = "NE";
                    if (K.attempt("fc-out", run)) ctx.showToast(`${pick.length} description(s) corrected`);
                }
                else if (b.id === "fc-linework") K.sendToLinework(state.points, ctx);
                else if (b.id === "fc-share") { K.share(state.points, `Field Check (${source.name})`); ctx.showToast(`${state.points.length} point(s) shared with the other field tools`); }
                else if (b.id === "fc-dl") K.download("field_points_checked.csv", K.pnezd(state.points));
                else if (b.id === "fc-report") { K.report(`Field Check — ${source.name}`, "field_check.txt", K.stamp("FIELD CHECK") + F.report(state.result, source.name), state.result.stats); ctx.showToast("Report saved, and added to the Reports Hub"); }
            });
        },
        onTabActivate() {}
    };
    if (window.PluginRegistry) window.PluginRegistry.register(MANIFEST, Plugin);
})();
