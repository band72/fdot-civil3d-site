/**
 * Plugin: stakeout (Stakeout & Cut Sheets tab)
 * plugins/stakeout/stakeout.js — the screen; the geometry is in stakeout-engine.js.
 */
(function () {
    "use strict";

    const MANIFEST = {
        name: "stakeout", version: "1.0.0", tab: "tab-stakeout", icon: "fa-map-pin", tier: "Free", dependencies: ["field-kit"],
        description: "As-staked against design with tolerances, cut sheets along an alignment and profile, and offset stakes for the data collector."
    };
    const K = window.FieldKit, S = window.Stakeout, { $, val } = K;
    const SAMPLE = {
        design: "P,N,E,Z,D\n1,5000.000,10000.000,25.50,BLDG COR\n2,5060.000,10000.000,25.50,BLDG COR\n3,5060.000,10040.000,25.50,BLDG COR\n4,5000.000,10040.000,25.50,BLDG COR\n",
        shots: "P,N,E,Z,D\n1001,5000.012,10000.018,24.91,STK\n1002,5059.985,10000.010,25.52,STK\n1003,5060.110,10040.090,26.30,STK\n",
        pis: "N,E,Radius\n5000,10000\n5600,10000,300\n5900,10500\n", profile: "Station,Elevation,Curve length\n10+00,25.00\n14+00,31.00,200\n20+00,27.00\n",
        along: "P,N,E,Z,D\n1,5100.00,10012.00,26.80,EOP\n2,5250.10,10011.95,28.40,EOP\n3,5400.00,9988.05,31.10,EOP\n"
    };
    const KEEP = ["so-mode", "so-match", "so-plus", "so-radius", "so-tolh", "so-tolv", "so-xs", "so-int", "so-offs"];
    let state = null, imported = [];

    // ── Render ──────────────────────────────────────────────────────────────

    const only = (modes, html) => `<div class="ft-only" data-modes="${modes}">${html}</div>`;
    function render() {
        K.mount("stakeout-root", "stakeout", `<div class="ft-cols"><div>
            ${K.card("What are you doing?", K.row(K.select("so-mode", "Task", [["points", "Check staked points against design"], ["cut", "Cut sheet along an alignment"], ["make", "Make offset stakes"]])) + K.row(K.button("so-sample", "fa-flask", "Load sample")))}
            ${only("points", K.card("Design points", K.box("so-design", "Design coordinates", { rows: 6, ph: "1,5000.000,10000.000,25.50,BLDG COR" })))}
            ${only("cut make", K.card("Alignment", K.box("so-pis", "Points of intersection: N, E, radius", { rows: 5, accept: ".csv,.txt,.xml,.landxml", ph: "5000,10000\n5600,10000,300\n5900,10500" }) + `<div class="ft-only" id="so-al-wrap" hidden>${K.row(K.select("so-al", "Alignment from the LandXML", []))}</div>`
                + K.row(K.field("so-begin", "Beginning station", { value: "10+00" })), "Type the PIs, or open a LandXML file and pick an alignment. Lines and circular curves only."))}
            ${only("cut make", K.card("Profile (optional)", K.box("so-profile", "Station, elevation, vertical curve length", { rows: 4, ph: "10+00,25.00\n14+00,31.00,200\n20+00,27.00" }) + K.row(K.field("so-xs", "Cross slope from centreline (%)", { ph: "-2", hint: "Down and away is negative. Blank = level." })), "Needed for cut and fill, or to put a grade on each stake."))}
            ${only("points cut", K.card("Shots", K.box("so-shots", "What the crew measured", { rows: 6, shared: true, ph: "1001,5000.012,10000.018,24.91,STK" })))}
            ${only("points", K.card("Matching", K.row(K.select("so-match", "Match shots to design", [["same", "Same point number"], ["offset", "Number + an offset (1001 checks 1)"], ["nearest", "Nearest design point"]]), K.field("so-plus", "Offset added to numbers", { value: "1000", num: true }), K.field("so-radius", "Search distance (ft)", { value: "2", num: true }))))}
            ${only("points cut", K.card("Tolerances", K.row(K.field("so-tolh", "Horizontal (ft)", { value: "0.05", num: true }), K.field("so-tolv", "Vertical (ft)", { value: "0.05", num: true })), "Starting values. Use your project's. A blank tolerance isn't judged."))}
            ${only("make", K.card("Stakes", K.row(K.field("so-int", "Station interval (ft)", { value: "50", num: true }), K.field("so-offs", "Offsets (left is negative)", { value: "-25, 25" }), K.field("so-first", "First point number", { value: "5000", num: true })) + K.row(K.field("so-from", "From station (blank = beginning)", {}), K.field("so-to", "To station (blank = end)", {})), "Curve beginnings and ends are always staked."))}
            ${K.row(K.button("so-run", "fa-play", "Compute", true))}</div>
            <div id="so-out" aria-live="polite"></div></div>`, "so-out", KEEP, { get: () => (imported.length ? { imported } : null), set: x => { state = null; setImported((x && x.imported) || []); } });
        showMode();
    }
    function showMode() {
        const m = val("so-mode");
        document.querySelectorAll("#stakeout-root [data-modes]").forEach(el => { el.hidden = !el.dataset.modes.split(" ").includes(m); });
    }
    function setImported(list) {
        imported = list;
        $("so-al-wrap").hidden = !list.length;
        window.setSafeHTML($("so-al"), list.map((a, i) => `<option value="${i}">${K.clean(a.name)}</option>`).join(""));
        $("so-begin").disabled = !!list.length;
    }
    const alignment = () => (imported.length ? imported[Number(val("so-al")) || 0].align : S.fromPis(S.parsePis(val("so-pis")), K.parseSta(val("so-begin"), "Beginning station")));
    const profile = () => (val("so-profile").trim() ? S.parseProfile(val("so-profile")) : null);
    /** The centreline as short chords, for the sketch. */
    const trace = a => Array.from({ length: 121 }, (_, i) => S.at(a, a.begin + (a.end - a.begin) * i / 120));

    function run(out) {
        const mode = val("so-mode"), shots = () => K.requirePoints(val("so-shots"), "NE", "Shots");
        state = null;
        if (mode === "points") {
            const design = K.requirePoints(val("so-design"), "NE", "Design points"), pts = shots();
            const r = S.compare(design, pts, { match: val("so-match"), offset: val("so-plus"), radius: val("so-radius"), tolH: val("so-tolh"), tolV: val("so-tolv") });
            const rows = r.rows.map(x => [x.id, x.design, K.sg(x.dn), K.sg(x.de), K.fx(x.dh), x.cf, K.verdict(x.pass)]), head = ["Shot", "Design", "dN", "dE", "Horizontal", "Cut / fill", "Result"];
            const failed = r.rows.filter(x => x.pass === false).length;
            state = { name: "stakeout_check", title: "Stakeout Check", head, rows, meta: { failed, checked: r.rows.length } };
            window.setSafeHTML(out, K.card("Staked against design", K.chips([K.chip("Checked", r.rows.length), K.chip("Out of tolerance", failed, failed ? "bad" : "ok"), K.chip("Not staked", r.missing.length, r.missing.length ? "warn" : "ok")])
                + K.notes((r.missing.length ? [`Design points with no shot: ${r.missing.slice(0, 20).join(", ")}${r.missing.length > 20 ? ", …" : ""}`] : []).concat(r.extra.length ? [`Shots that match no design point: ${r.extra.slice(0, 20).join(", ")}${r.extra.length > 20 ? ", …" : ""}`] : []))
                + K.table(head, rows, "dN and dE are shot minus design. Cut means the shot is above design.") + `<div id="so-plot"></div>` + K.row(K.button("so-csv", "fa-file-csv", "Download table", true), K.button("so-report", "fa-file-lines", "Save report"))));
            K.plot($("so-plot"), { label: "Plan of design points and shots", points: design.map(p => ({ n: p.n, e: p.e, id: p.id, cls: r.rows.some(x => x.design === p.id && x.pass === false) ? "bad" : "" })) });
            return;
        }
        const a = alignment(), prof = profile(), notes = imported.length ? imported[Number(val("so-al")) || 0].notes : [];
        if (mode === "cut") {
            const pts = shots(), r = S.cutSheet(a, prof, pts, { crossSlope: val("so-xs"), tolV: val("so-tolv") });
            const head = ["Shot", "Station", "Offset", "Elevation", "Design", "Cut / fill", "Result", "Description"], rows = r.rows.map(x => [x.id, x.staText, x.offText, K.fx(x.z, 2), K.fx(x.grade, 2), x.cf, K.verdict(x.pass), x.desc]);
            state = { name: "cut_sheet", title: "Cut Sheet", head, rows, meta: { shots: rows.length } };
            window.setSafeHTML(out, K.card("Cut sheet", K.chips([K.chip("Alignment", `${K.sta(a.begin)} to ${K.sta(a.end)}`), K.chip("Shots", rows.length)]) + K.notes(notes.concat(prof ? [] : ["No profile, so there is no design grade or cut and fill."], r.off.length ? [`Beyond the ends of the alignment, so left out: ${r.off.join(", ")}`] : []))
                + (rows.length ? K.table(head, rows, "Sorted by station. Cut means the shot is above design.") : "") + `<div id="so-plot"></div>` + K.row(K.button("so-csv", "fa-file-csv", "Download table", true), K.button("so-report", "fa-file-lines", "Save report"))));
            K.plot($("so-plot"), { label: "Plan of the alignment and shots", lines: [trace(a)], points: pts });
            return;
        }
        const sta = (id, l) => (val(id).trim() ? K.parseSta(val(id), l) : null);
        const st = S.stakes(a, { interval: val("so-int"), offsets: S.parseOffsets(val("so-offs")), first: val("so-first"), from: sta("so-from", "From station"), to: sta("so-to", "To station"), keyPoints: true, profile: prof, crossSlope: val("so-xs") });
        const head = ["Point", "Northing", "Easting", "Elevation", "Description"], rows = st.points.map(p => [p.id, p.n.toFixed(3), p.e.toFixed(3), K.fx(p.z, 2), p.desc]), gone = prof ? st.points.filter(p => p.z == null).length : 0;
        state = { name: "offset_stakes", title: "Offset Stakes", head, rows, points: st.points, meta: { stakes: rows.length } };
        window.setSafeHTML(out, K.card("Offset stakes", K.chips([K.chip("Alignment", `${K.sta(a.begin)} to ${K.sta(a.end)}`), K.chip("Stations", st.stations.length), K.chip("Stakes", rows.length)]) + K.notes(notes.concat(gone ? [`${gone} stake(s) are off the ends of the profile and have no elevation.`] : []))
            + K.row(K.button("so-points", "fa-download", "Download for the collector", true), K.button("so-share", "fa-share-nodes", "Share with other tools")) + K.table(head, rows.slice(0, 300), rows.length > 300 ? "First 300 stakes; the download has all of them" : "Stakes") + `<div id="so-plot"></div>`));
        K.plot($("so-plot"), { label: "Plan of the alignment and stakes", lines: [trace(a)], points: st.points });
    }

    const plain = c => (c && typeof c === "object" ? c.v : c);
    const Plugin = {
        init() { render(); },
        setupEvents(ctx) {
            K.wireBox("so-design", ctx); K.wireBox("so-shots", ctx); K.wireBox("so-profile", ctx);
            K.wireBox("so-pis", ctx, (name, text) => { if (!/<LandXML\b/i.test(text)) return null; setImported(S.fromLandXml(text)); return `# ${name}: alignment read from LandXML.\n# Type PIs here to use them instead.\n`; });
            $("so-pis")?.addEventListener("input", () => { if (imported.length && !/^# .*LandXML/.test(val("so-pis"))) setImported([]); });
            $("so-mode")?.addEventListener("change", showMode);
            K.on("so-sample", () => {
                const m = val("so-mode"); setImported([]);
                if (m === "points") { K.setText("so-design", SAMPLE.design); K.setText("so-shots", SAMPLE.shots); $("so-match").value = "offset"; $("so-plus").value = "1000"; }
                else { K.setText("so-pis", SAMPLE.pis); K.setText("so-profile", SAMPLE.profile); $("so-begin").value = "10+00"; if (m === "cut") K.setText("so-shots", SAMPLE.along); }
            });
            K.on("so-run", () => K.attempt("so-out", run));
            $("so-out")?.addEventListener("click", ev => {
                const b = ev.target.closest("button");
                if (!b || !state) return;
                const rows = [state.head].concat(state.rows.map(r => r.map(plain)));
                if (b.id === "so-csv") K.download(state.name + ".csv", K.toCsv(rows));
                else if (b.id === "so-report") { K.report(state.title, state.name + ".txt", K.stamp(state.title.toUpperCase()) + rows.map(r => r.map(c => String(c).padEnd(13)).join(" ")).join("\r\n") + "\r\n", state.meta); ctx.showToast("Report saved, and added to the Reports Hub"); }
                else if (b.id === "so-points") K.download(state.name + ".csv", K.pnezd(state.points));
                else if (b.id === "so-share") { K.share(state.points, "Stakeout"); ctx.showToast(`${state.points.length} stake(s) shared with the other field tools`); }
            });
        }
    };
    if (window.PluginRegistry) window.PluginRegistry.register(MANIFEST, Plugin);
})();
