/**
 * Plugin: geo-export (Field Map Export tab)
 * plugins/geo-export/geo-export.js — the screen; formats and projections are in geo-engine.js.
 *
 * "Walk to a point" uses the phone's location only while it is running, and only in this page: the
 * position is never stored, logged or sent anywhere.
 */
(function () {
    "use strict";

    const MANIFEST = {
        name: "geo-export", version: "1.0.0", tab: "tab-geo-export", icon: "fa-map-location-dot", tier: "Free", dependencies: ["field-kit", "overlay", "field-check"],
        description: "State Plane points and coded linework to KML, GPX, GeoJSON and lat/long CSV, lat/long files back to State Plane, and phone GPS guidance to a point."
    };
    const K = window.FieldKit, G = window.GeoExport, { $, val } = K, FT = 3937 / 1200;
    const SAMPLE = "P,N,E,Z,D\n101,2180000.000,450000.000,25.10,CP\n201,2180050.000,450100.000,25.30,EOP B\n202,2180150.000,450102.000,25.60,EOP\n203,2180250.000,450104.000,25.90,EOP E\n301,2180120.000,450160.000,24.90,MH\n";
    let watch = null, target = null;

    // ── Render ──────────────────────────────────────────────────────────────

    function render() {
        const groups = new Map();
        Object.values(window.Overlay.ZONES).forEach(z => { if (!groups.has(z.group)) groups.set(z.group, []); groups.get(z.group).push(z); });
        const zones = [...groups.keys()].sort((a, b) => (b === "Florida") - (a === "Florida") || a.localeCompare(b)).map(g => `<optgroup label="${K.clean(g)}">${groups.get(g).map(z => `<option value="${z.id}"${z.id === "26958" ? " selected" : ""}>${K.clean(z.name)}</option>`).join("")}</optgroup>`).join("");
        K.mount("geo-export-root", "geo-export", `<div class="ft-cols"><div>
            ${K.card("Coordinate system", K.row(`<div class="ft-field"><label for="ge-zone">Zone</label><select id="ge-zone">${zones}</select></div>`, K.select("ge-unit", "Units", Object.entries(window.Overlay.UNITS).map(([k, u]) => [k, u.label]), "usft")), "Must match the coordinates. Local or localized site coordinates can't be mapped.")}
            ${K.card("Points", K.box("ge-pts", "State Plane points", { rows: 8, shared: true, ph: "101,2180000.000,450000.000,25.10,CP" }) + K.row(K.field("ge-name", "Job name", { value: "Field points" })) + K.row(K.button("ge-run", "fa-play", "Convert", true), K.button("ge-sample", "fa-flask", "Load sample")))}
            ${K.card("Bring points back", K.box("ge-back", "KML, GPX, GeoJSON or a CSV with Latitude and Longitude columns", { rows: 4, accept: ".kml,.gpx,.geojson,.json,.csv,.txt", ph: "Name,Latitude,Longitude,Note\nBM A,30.3001,-81.6002,disk in curb" }) + K.row(K.button("ge-read", "fa-arrow-rotate-left", "Convert to State Plane")), "Recon points marked on a phone or in Google Earth become a point file. A phone fix is good to several feet, so use these to search, not to locate.")}</div>
            <div id="ge-out" aria-live="polite"></div></div>`, "ge-out", ["ge-zone", "ge-unit"], { get: () => null, set() { stop(); state = null; } });
    }
    const system = () => ({ zone: val("ge-zone"), unit: val("ge-unit") });

    let state = null;
    function convert(out) {
        stop(); state = null;
        const cs = system(), pts = K.requirePoints(val("ge-pts"), "NE", "Points"), g = G.project(pts, cs);
        if (g.outside.length) throw new Error(`${g.outside.length} point(s) fall outside this zone (${g.outside.slice(0, 5).join(", ")}). Check the zone, the units, the N and E order, and that these are State Plane coordinates.`);
        const lines = G.linesOf(pts, cs);
        state = { cs, points: g.points, lines, name: val("ge-name").trim() || "Field points" };
        window.setSafeHTML(out, K.card("Map files", K.chips([K.chip("Points", g.points.length), K.chip("Lines", lines.length)]) + K.row(K.button("ge-kml", "fa-earth-americas", "Google Earth (.kml)", true), K.button("ge-gpx", "fa-location-dot", "GPS app (.gpx)"), K.button("ge-json", "fa-code", "GIS (.geojson)"), K.button("ge-csv", "fa-file-csv", "Lat/long (.csv)"))
            + `<p class="ft-hint">Latitude and longitude are NAD 83. Phones and web maps use WGS 84, about 3 to 4 feet different in Florida.</p>`)
            + K.card("Walk to a point", K.row(K.select("ge-target", "Point to find", g.points.map((p, i) => [i, `${K.clean(p.id)} ${K.clean(p.desc)}`])), K.button("ge-go", "fa-person-walking", "Start"), K.button("ge-stop", "fa-stop", "Stop")) + `<div id="ge-walk" class="ft-out" role="status">Uses this device's GPS while it runs. Your position stays on this device.</div>`)
            + K.card("Coordinates", K.table(["Point", "Latitude", "Longitude", "Description"], g.points.slice(0, 200).map(p => [p.id, p.lat.toFixed(8), p.lon.toFixed(8), p.desc]), g.points.length > 200 ? "First 200 points; the files have all of them" : "Latitude and longitude")));
    }
    function read(out) {
        stop(); state = null;
        const pts = G.readGeo("The box", val("ge-back"), system());
        state = { back: pts };
        window.setSafeHTML(out, K.card("State Plane points", K.table(["Point", "Northing", "Easting", "Elevation", "Description"], pts.slice(0, 200).map(p => [p.id, p.n.toFixed(2), p.e.toFixed(2), K.fx(p.z, 2), p.desc]), `${pts.length} point(s)`) + K.row(K.button("ge-back-dl", "fa-download", "Download point file", true), K.button("ge-back-share", "fa-share-nodes", "Share with other tools"))));
    }

    function stop() { if (watch != null) navigator.geolocation.clearWatch(watch); watch = null; target = null; }
    function walk() {
        const box = $("ge-walk"), say = (big, small) => window.setSafeHTML(box, `<div class="ft-walk">${K.clean(big)}</div>${K.clean(small)}`);
        stop();
        if (!navigator.geolocation) { say("No location here", "This browser can't share a position. Open the page on a phone or tablet with GPS."); return; }
        target = state.points[Number(val("ge-target"))];
        say("Waiting for GPS…", `Going to ${target.id}. Allow location if you're asked.`);
        watch = navigator.geolocation.watchPosition(pos => {
            if (!target) return;
            const acc = pos.coords.accuracy * FT;
            say(G.guidance(G.toward({ lat: pos.coords.latitude, lon: pos.coords.longitude }, target), acc), `To ${target.id} ${target.desc}. Phone accuracy about ${acc.toFixed(0)} ft. For finding points, not for setting them.`);
        }, err => { stop(); say("No position", err.code === 1 ? "Location is blocked for this site. Allow it in the browser's settings, then press Start." : "The device couldn't get a fix. Step into the open and press Start again."); }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
    }

    const Plugin = {
        init() { render(); },
        setupEvents(ctx) {
            K.wireBox("ge-pts", ctx); K.wireBox("ge-back", ctx);
            K.on("ge-sample", () => { $("ge-zone").value = "26958"; $("ge-unit").value = "usft"; K.setText("ge-pts", SAMPLE); });
            $("ge-zone")?.addEventListener("change", () => { $("ge-unit").value = window.Overlay.ZONES[val("ge-zone")].unit; });
            K.on("ge-run", () => K.attempt("ge-out", convert));
            K.on("ge-read", () => K.attempt("ge-out", read));
            // Leaving the tab stops GPS, so it never runs unseen.
            document.querySelectorAll(".nav-btn[data-tab]").forEach(b => b.addEventListener("click", () => { if (b.dataset.tab !== MANIFEST.tab && watch != null) { stop(); if ($("ge-walk")) $("ge-walk").textContent = "Stopped when you left this tab."; } }));
            $("ge-out")?.addEventListener("click", ev => {
                const b = ev.target.closest("button"), s = state;
                if (!b || !s) return;
                const file = (s.name || "").replace(/[^\w-]+/g, "_") || "field_points";
                const act = {
                    "ge-kml": () => K.download(file + ".kml", G.toKml(s.name, s.points, s.lines), "application/vnd.google-earth.kml+xml"), "ge-gpx": () => K.download(file + ".gpx", G.toGpx(s.name, s.points, s.lines, s.cs), "application/gpx+xml"),
                    "ge-json": () => K.download(file + ".geojson", G.toGeoJson(s.points, s.lines), "application/geo+json"), "ge-csv": () => K.download(file + "_latlon.csv", G.toLatLonCsv(s.points)),
                    "ge-go": walk, "ge-stop": () => { stop(); $("ge-walk").textContent = "Stopped."; },
                    "ge-back-dl": () => K.download("recon_points.csv", K.pnezd(s.back)), "ge-back-share": () => { K.share(s.back, "Field Map Export"); ctx.showToast(`${s.back.length} point(s) shared with the other field tools`); }
                }[b.id];
                if (act) act();
            });
        }
    };
    if (window.PluginRegistry) window.PluginRegistry.register(MANIFEST, Plugin);
})();
