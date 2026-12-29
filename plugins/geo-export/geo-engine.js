/**
 * Field Map Export engine — pure functions for plugins/geo-export (no DOM).
 * plugins/geo-export/geo-engine.js
 *
 * State Plane points and coded linework to KML, GeoJSON, GPX and lat/long CSV, the same files back
 * to State Plane, and distance / direction from a phone to a point. Projections come from
 * window.Overlay (192 zones, checked against pyproj). Latitudes and longitudes are NAD83; phones and
 * web maps use WGS 84, which differs by about a metre — fine for finding a point, not for locating one.
 *
 * Exposes window.GeoExport.
 */
(function () {
    "use strict";

    const K = window.FieldKit, D2R = Math.PI / 180, FT = 1200 / 3937;
    const metres = cs => window.Overlay.UNITS[cs.unit].m;
    const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const decode = s => String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").trim();
    const d9 = v => v.toFixed(9);

    /** Points with lat / lon added; `outside` lists those that aren't in the zone's area of use. */
    function project(points, cs) {
        const outside = [], out = points.map(p => {
            const ll = window.Overlay.toLonLat(cs, p.e, p.n);
            if (!Number.isFinite(ll.lat) || !Number.isFinite(ll.lon) || !window.Overlay.inZone(cs.zone, ll)) outside.push(p.id);
            return Object.assign({}, p, { lat: ll.lat, lon: ll.lon });
        });
        return { points: out, outside };
    }

    /** Figures strung from the shot codes, as the Linework Editor groups them. Curves are drawn shot to shot. */
    function linesOf(points, cs) {
        const E = window.LineworkEngine, codes = window.FieldCheck.standardCodes(), split = new Map(points.map(p => [p, E.splitDesc(p.desc)]));
        // Only codes that are lines: listed as one, or begun / ended somewhere in the file. Check shots and symbols never string together.
        const linear = new Set([...split.values()].filter(d => { const k = window.FieldCheck.lookup(codes, d.code); return d.control || (k && k.kind === "L"); }).map(d => d.code));
        const figs = E.buildFigures(points.filter(p => p.desc && linear.has(split.get(p).code)).map(p => ({ ptNum: /^\d+$/.test(p.id) ? Number(p.id) : p.id, n: p.n, e: p.e, z: p.z, desc: p.desc })), "byCode");
        const ll = p => { const q = window.Overlay.toLonLat(cs, p.e, p.n); return [q.lon, q.lat]; };
        return figs.map(f => {
            const xy = [];
            if (f.isCircle && f.circle) for (let i = 0; i <= 48; i++) xy.push({ e: f.circle.cx + f.circle.r * Math.cos(i * Math.PI / 24), n: f.circle.cy + f.circle.r * Math.sin(i * Math.PI / 24) });
            else { f.pts.forEach(p => xy.push(p)); if (f.closed) xy.push(f.pts[0]); }
            return { name: f.name, layer: f.layer, coords: xy.map(ll) };
        });
    }

    // ── Writers ─────────────────────────────────────────────────────────────

    const about = p => `${p.desc || "no description"} | N ${p.n.toFixed(3)} E ${p.e.toFixed(3)} | Elev ${K.fx(p.z)}`;
    function toKml(name, points, lines) {
        const L = ['<?xml version="1.0" encoding="UTF-8"?>', '<kml xmlns="http://www.opengis.net/kml/2.2"><Document>', `<name>${esc(name)}</name>`, "<Folder><name>Points</name>"];
        points.forEach(p => L.push(`<Placemark><name>${esc(p.id)}</name><description>${esc(about(p))}</description><ExtendedData><Data name="code"><value>${esc(p.desc)}</value></Data></ExtendedData><Point><coordinates>${d9(p.lon)},${d9(p.lat)}</coordinates></Point></Placemark>`));
        L.push("</Folder><Folder><name>Linework</name>");
        lines.forEach(l => L.push(`<Placemark><name>${esc(l.name)}</name><description>${esc(l.layer)}</description><LineString><tessellate>1</tessellate><coordinates>${l.coords.map(c => c.map(d9).join(",")).join(" ")}</coordinates></LineString></Placemark>`));
        return L.concat("</Folder></Document></kml>").join("\n") + "\n";
    }
    const toGeoJson = (points, lines) => JSON.stringify({ type: "FeatureCollection", features: points.map(p => ({ type: "Feature", geometry: { type: "Point", coordinates: [p.lon, p.lat] }, properties: { point: p.id, description: p.desc, elevation: p.z, northing: p.n, easting: p.e } }))
        .concat(lines.map(l => ({ type: "Feature", geometry: { type: "LineString", coordinates: l.coords }, properties: { name: l.name, layer: l.layer } }))) }, null, 1);
    function toGpx(name, points, lines, cs) {
        const L = ['<?xml version="1.0" encoding="UTF-8"?>', '<gpx version="1.1" creator="FieldIQ" xmlns="http://www.topografix.com/GPX/1/1">', `<metadata><name>${esc(name)}</name></metadata>`];
        points.forEach(p => L.push(`<wpt lat="${d9(p.lat)}" lon="${d9(p.lon)}">${p.z == null ? "" : `<ele>${(p.z * metres(cs)).toFixed(4)}</ele>`}<name>${esc(p.id)}</name><desc>${esc(p.desc)}</desc></wpt>`));
        lines.forEach(l => L.push(`<trk><name>${esc(l.name)}</name><trkseg>${l.coords.map(c => `<trkpt lat="${d9(c[1])}" lon="${d9(c[0])}"/>`).join("")}</trkseg></trk>`));
        return L.concat("</gpx>").join("\n") + "\n";
    }
    const dms = (v, pos, neg) => `${K.formatDms(Math.abs(v), 5)} ${v < 0 ? neg : pos}`;
    const toLatLonCsv = points => K.toCsv([["Point", "Latitude", "Longitude", "Latitude DMS", "Longitude DMS", "Elevation", "Description"]].concat(points.map(p => [p.id, d9(p.lat), d9(p.lon), dms(p.lat, "N", "S"), dms(p.lon, "E", "W"), p.z == null ? "" : p.z.toFixed(3), p.desc])));

    // ── Reader ──────────────────────────────────────────────────────────────

    /** Points in a KML, GPX, GeoJSON or lat/long CSV as State Plane points. */
    function readGeo(name, text, cs) {
        const src = String(text || ""), raw = [], m = metres(cs);
        const tag = (x, k) => { const r = x.match(new RegExp(`<${k}\\b[^>]*>([\\s\\S]*?)</${k}>`)); return r ? r[1] : ""; };
        if (/<gpx\b/i.test(src)) (src.match(/<wpt\b[\s\S]*?(?:<\/wpt>|\/>)/g) || []).forEach(w => { const at = k => (w.match(new RegExp(`\\b${k}="([^"]+)"`)) || [])[1], z = tag(w, "ele"); raw.push({ id: decode(tag(w, "name")), lat: at("lat"), lon: at("lon"), z: z.trim() ? Number(z) / m : null, desc: decode(tag(w, "desc") || tag(w, "cmt")) }); });
        else if (/<kml\b/i.test(src)) (src.match(/<Placemark\b[\s\S]*?<\/Placemark>/g) || []).forEach(p => { const c = tag(tag(p, "Point"), "coordinates").trim().split(","); if (c.length > 1) raw.push({ id: decode(tag(p, "name")), lat: c[1], lon: c[0], z: null, desc: tag(p, "value") ? decode(tag(p, "value")) : decode(tag(p, "description")).replace(/<[^>]+>/g, " ").trim() }); });
        else if (/^\s*\{/.test(src)) (JSON.parse(src).features || []).forEach(f => { const g = f.geometry || {}, q = f.properties || {}; if (g.type === "Point") raw.push({ id: String(q.point || q.name || q.id || ""), lat: g.coordinates[1], lon: g.coordinates[0], z: typeof q.elevation === "number" ? q.elevation : null, desc: String(q.description || q.desc || "") }); });
        else {
            const rows = src.split(/\r?\n/).filter(l => l.trim()).map(K.cellsOf), head = (rows.shift() || []).map(h => h.toLowerCase().replace(/[^a-z]/g, "")), col = re => head.findIndex(h => re.test(h));
            const at = { id: col(/^(name|point|id|pt|number|pid)$/), lat: col(/^(lat|latitude|y)$/), lon: col(/^(lon|long|lng|longitude|x)$/), z: col(/^(z|elev|elevation)$/), desc: col(/^(desc|description|note|notes|code)$/) };
            if (at.lat < 0 || at.lon < 0) throw new Error("The CSV needs a header row with Latitude and Longitude columns.");
            rows.forEach((r, i) => raw.push({ id: at.id < 0 ? "" : r[at.id], lat: r[at.lat], lon: r[at.lon], z: at.z < 0 ? null : K.optNum(r[at.z], `Row ${i + 2} elevation`), desc: at.desc < 0 ? "" : r[at.desc] || "" }));
        }
        if (!raw.length) throw new Error(`${name || "This file"} has no points with a latitude and longitude.`);
        return raw.map((p, i) => {
            const who = p.id || `Point ${i + 1}`, lat = K.num(p.lat, `${who} latitude`, { min: -90, max: 90 }), lon = K.num(p.lon, `${who} longitude`, { min: -180, max: 180 }), q = window.Overlay.fromLonLat(cs, lon, lat);
            if (!window.Overlay.inZone(cs.zone, { lat, lon })) throw new Error(`${who} (${lat.toFixed(4)}, ${lon.toFixed(4)}) is outside the chosen zone.`);
            return { id: p.id || String(i + 1), n: q.n, e: q.e, z: p.z, desc: p.desc };
        });
    }

    // ── Walk to a point ─────────────────────────────────────────────────────

    const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    /** Distance (ft) and azimuth from one lat/lon to another, on the ellipsoid's local radii (job-site distances). */
    function toward(from, to) {
        const a = 6378137, e2 = 0.00669438002290, s = Math.sin((from.lat + to.lat) / 2 * D2R), w = 1 - e2 * s * s;
        const n = (to.lat - from.lat) * D2R * a * (1 - e2) / Math.pow(w, 1.5), e = (to.lon - from.lon) * D2R * a / Math.sqrt(w) * Math.cos((from.lat + to.lat) / 2 * D2R);
        const az = (Math.atan2(e, n) / D2R + 360) % 360;
        return { feet: Math.hypot(n, e) / FT, az, compass: COMPASS[Math.round(az / 45) % 8] };
    }
    /** What to tell someone walking, given the phone's own accuracy in feet. */
    const guidance = (w, accuracy) => (w.feet <= Math.max(10, accuracy) ? `You're within the phone's accuracy (${accuracy.toFixed(0)} ft). Search here.` : `${w.feet < 5280 ? `${w.feet.toFixed(0)} ft` : `${(w.feet / 5280).toFixed(1)} mi`} ${w.compass} (azimuth ${w.az.toFixed(0)}°)`);

    window.GeoExport = { project, linesOf, toKml, toGeoJson, toGpx, toLatLonCsv, readGeo, toward, guidance };
})();
