/**
 * Plugin: localize (Site Localization tab)
 * plugins/localize/localize.js — the screen; the math is in localize-engine.js.
 */
(function () {
    "use strict";

    const MANIFEST = {
        name: "localize", version: "1.0.0", tab: "tab-localize", icon: "fa-arrows-to-dot", tier: "Free", dependencies: ["field-kit"],
        description: "Site localization (calibration): least-squares fit of GNSS points to site control with leave-one-out checks, and grid / ground scaling."
    };
    const K = window.FieldKit, L = window.Localize, { $, val } = K;
    const SAMPLE_F = "P,N,E,Z,D\n101,2180000.012,450000.021,25.080,CP\n102,2180900.004,450120.015,27.310,CP\n103,2180820.031,451240.006,29.870,CP\n104,2179930.008,451105.019,26.440,CP\n201,2180300.000,450400.000,26.100,EOP B\n202,2180350.000,450460.000,26.200,EOP E\n";
    const SAMPLE_C = "P,N,E,Z,D\n101,5000.000,10000.000,28.100,CP\n102,5900.030,10119.960,30.340,CP\n103,5820.140,11239.990,32.880,CP\n104,4930.010,11105.040,29.470,CP\n";
    const KEEP = ["lz-scale", "lz-vert", "lz-tolh", "lz-tolv", "lz-zone", "lz-height"];
    let fit = null, off = { H: new Set(), V: new Set() };

    // ── Render ──────────────────────────────────────────────────────────────

    function render() {
        const zones = Object.entries(window.COGO.SPCS83_ZONES).map(([k, z]) => [k, `${z.name} (${z.fips})`]);
        K.mount("localize-root", "localize", `<div class="ft-cols"><div>
            ${K.card("1. Field points", K.box("lz-field", "GNSS points, including the shots on control", { rows: 7, shared: true, ph: "101,2180000.012,450000.021,25.080,CP" }), "Every point here is converted once the fit is good.")}
            ${K.card("2. Site control", K.box("lz-control", "Published or plan coordinates", { rows: 5, ph: "101,5000.000,10000.000,28.100,CP" }), "Matched to the field shots by point number.")}
            ${K.card("3. Fit", K.row(K.select("lz-scale", "Scale", [["one", "Hold at 1 (keeps measured distances)"], ["free", "Solve for scale"]]), K.select("lz-vert", "Vertical", [["shift", "Shift only"], ["plane", "Tilted plane (3 or more elevations)"], ["none", "Leave elevations alone"]]))
                + K.row(K.field("lz-tolh", "Flag horizontal over (ft)", { value: "0.05", num: true }), K.field("lz-tolv", "Flag vertical over (ft)", { value: "0.08", num: true }))
                + K.row(K.button("lz-run", "fa-play", "Fit to control", true), K.button("lz-sample", "fa-flask", "Load sample")))}
            ${K.card("Grid and ground", K.row(K.select("lz-dir", "Convert", [["ground", "Grid to ground"], ["grid", "Ground to grid"]]), K.field("lz-bn", "Base northing", { num: true }), K.field("lz-be", "Base easting", { num: true }))
                + K.row(K.select("lz-zone", "State Plane zone", zones), K.field("lz-height", "Project ellipsoid height (ft)", { hint: "NAVD 88 elevation plus the geoid height (negative in Florida)" }), K.button("lz-factor", "fa-calculator", "Work out the factor"))
                + K.row(K.field("lz-csf", "Combined factor", { num: true, ph: "0.99995" }), K.button("lz-gg", "fa-up-right-and-down-left-from-center", "Convert the field points")) + `<div id="lz-gg-out" class="ft-out" aria-live="polite"></div>`, "Scales the field points in box 1 about a base point that doesn't move. Coordinates in US survey feet.")}</div>
            <div id="lz-out" aria-live="polite"></div></div>`, "lz-out", KEEP, { get: () => (off.H.size || off.V.size ? { H: [...off.H], V: [...off.V] } : null), set: x => { fit = null; off = { H: new Set(x && x.H), V: new Set(x && x.V) }; $("lz-gg-out").textContent = ""; } });
    }

    function run() {
        const field = K.requirePoints(val("lz-field"), "NE", "Field points"), pairs = L.pair(field, K.requirePoints(val("lz-control"), "NE", "Site control"));
        pairs.forEach(p => { if (off.H.has(p.id)) p.useH = false; if (off.V.has(p.id)) p.useV = false; });
        const tolH = K.num(val("lz-tolh"), "Horizontal flag", { min: 0 }), tolV = K.num(val("lz-tolv"), "Vertical flag", { min: 0 });
        fit = null;
        const s = L.solve(pairs, { scale: val("lz-scale"), vertical: val("lz-vert") });
        fit = { s, field, outside: L.outside(s, field) };
        const box = (p, k, on) => ({ html: `<label><input type="checkbox" data-use="${k}" data-pt="${K.clean(p.id)}" aria-label="Hold point ${K.clean(p.id)} ${k === "H" ? "horizontally" : "vertically"}"${on ? " checked" : ""}${k === "V" && (p.z == null || p.kz == null) ? " disabled" : ""}></label>` });
        const flag = (v, t, txt) => ({ v: txt, cls: v == null ? "na" : Math.abs(v) > t ? "bad" : "ok" });
        window.setSafeHTML($("lz-out"), K.card("Fit", K.chips([K.chip("RMS horizontal", K.fx(s.h.rms)), K.chip("RMS vertical", s.v ? K.fx(s.v.rms) : "not adjusted"), K.chip("Rotation", K.formatDms(s.h.rotationDeg)), K.chip("Scale", s.scaleMode === "one" ? "held at 1" : `${K.sg(s.h.ppm, 1)} ppm`)])
            + K.notes(s.warnings.concat(fit.outside.length ? [`${fit.outside.length} field point(s) are outside the control and are extrapolated: ${fit.outside.slice(0, 8).map(p => p.id).join(", ")}${fit.outside.length > 8 ? ", …" : ""}`] : []))
            + K.table(["Point", "Hold H", "Hold V", "Horizontal miss", "dZ", "H miss if not held", "Z miss if not held"], s.pairs.map(p => [p.id, box(p, "H", p.useH), box(p, "V", p.useV), flag(p.hr, tolH, K.fx(p.hr)), flag(p.rZ, tolV, K.sg(p.rZ)), flag(p.dropH, tolH, K.fx(p.dropH)), flag(p.dropV, tolV, K.sg(p.dropV))]), "Control points")
            + `<p class="ft-hint">“If not held” is how far each mark misses when the others set the fit. A disturbed mark stands out there first. Untick it to stop holding it.</p>`
            + K.row(K.button("lz-dl", "fa-download", "Download converted points", true), K.button("lz-share", "fa-share-nodes", "Share with other tools"), K.button("lz-report", "fa-file-lines", "Save report"))));
    }

    const Plugin = {
        init() { render(); },
        setupEvents(ctx) {
            K.wireBox("lz-field", ctx); K.wireBox("lz-control", ctx);
            const solve = () => K.attempt("lz-out", run);
            K.on("lz-run", solve);
            K.on("lz-sample", () => { off = { H: new Set(), V: new Set() }; K.setText("lz-field", SAMPLE_F); K.setText("lz-control", SAMPLE_C); });
            ["lz-field", "lz-control"].forEach(id => $(id)?.addEventListener("input", () => { off = { H: new Set(), V: new Set() }; }));
            $("lz-out")?.addEventListener("change", ev => {
                const d = ev.target.dataset;
                if (!d || !d.use) return;
                off[d.use][ev.target.checked ? "delete" : "add"](d.pt);
                solve();
                document.querySelector(`#lz-out [data-use="${d.use}"][data-pt="${CSS.escape(d.pt)}"]`)?.focus();
            });
            $("lz-out")?.addEventListener("click", ev => {
                const b = ev.target.closest("button");
                if (!b || !fit) return;
                const out = L.apply(fit.s, fit.field);
                if (b.id === "lz-dl") K.download("localized_points.csv", K.pnezd(out));
                else if (b.id === "lz-share") { K.share(out, "Site Localization"); ctx.showToast(`${out.length} converted point(s) shared with the other field tools`); }
                else if (b.id === "lz-report") { K.report("Site Localization", "localization.txt", K.stamp("SITE LOCALIZATION") + L.report(fit.s, "field points"), { rmsH: fit.s.h.rms, control: fit.s.h.count }); ctx.showToast("Report saved, and added to the Reports Hub"); }
            });
            K.on("lz-factor", () => K.attempt("lz-gg-out", out => {
                const f = L.siteFactor({ n: val("lz-bn"), e: val("lz-be"), zone: val("lz-zone"), height: val("lz-height") });
                $("lz-csf").value = f.csf.toFixed(9);
                out.textContent = `Grid scale ${f.k.toFixed(9)} × elevation factor ${f.elevationFactor.toFixed(9)} = ${f.csf.toFixed(9)}`;
            }));
            K.on("lz-gg", () => K.attempt("lz-gg-out", out => {
                const pts = L.gridGround(K.requirePoints(val("lz-field"), "NE", "Field points"), { csf: val("lz-csf"), baseN: val("lz-bn"), baseE: val("lz-be"), to: val("lz-dir") });
                K.download(`points_${val("lz-dir")}.csv`, K.pnezd(pts));
                out.textContent = `${pts.length} point(s) converted to ${val("lz-dir")} and downloaded.`;
            }));
        }
    };
    if (window.PluginRegistry) window.PluginRegistry.register(MANIFEST, Plugin);
})();
