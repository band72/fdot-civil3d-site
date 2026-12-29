/**
 * Field COGO engine — pure functions for plugins/field-cogo (no DOM).
 * plugins/field-cogo/field-cogo-engine.js
 *
 * The calculations a crew does at the truck: inverse, sideshot, trig elevation, intersections, point
 * to line, resection (three directions, or directions and distances), circular curves and area.
 * Angles are degrees, directions clockwise. `calculators` describes each one's form for the tab.
 * Depends on core/cogo.js, FieldKit and Localize (the free-station fit). Exposes window.FieldCogo.
 */
(function () {
    "use strict";

    const K = window.FieldKit, C = window.COGO, D2R = Math.PI / 180;
    const n360 = a => ((a % 360) + 360) % 360;

    // ── Two points ──────────────────────────────────────────────────────────

    function inverse(a, b) {
        const hd = C.distanceBetween(a, b);
        if (hd < 1e-6) throw new Error("The two points are in the same place.");
        const dz = a.z != null && b.z != null ? b.z - a.z : null;
        return { hd, az: C.azimuthDegBetween(a, b), dn: b.n - a.n, de: b.e - a.e, dz, slope: dz == null ? null : dz / hd * 100, sd: dz == null ? null : Math.hypot(hd, dz) };
    }
    const direct = (p, az, d) => { const q = C.advance(p, az, d); return { n: q.n, e: q.e, z: null }; };
    const sideshot = (p, bs, angleRight, d) => direct(p, inverse(p, bs).az + angleRight, d);
    /** Horizontal distance and rise from a zenith angle and slope distance, with curvature and refraction (0.0206 F², F in 1,000 ft). */
    function trig(o) {
        if (!(o.zenith > 0 && o.zenith < 180)) throw new Error("The zenith angle must be between 0 and 180 degrees (face one).");
        const hd = o.sd * Math.sin(o.zenith * D2R), cr = 0.0206 * Math.pow(hd / 1000, 2);
        return { hd, cr, dz: o.hi + o.sd * Math.cos(o.zenith * D2R) - o.ht + cr };
    }

    // ── Intersections ───────────────────────────────────────────────────────

    function bearingBearing(a, azA, b, azB) {
        const s = Math.sin((azB - azA) * D2R);
        if (Math.abs(s) < 1e-7) throw new Error("The two directions are parallel, so they don't meet.");
        const t = ((b.e - a.e) * -Math.cos(azB * D2R) + (b.n - a.n) * Math.sin(azB * D2R)) / s;
        return [direct(a, azA, t)];
    }
    /** Nearer solution along the direction first. */
    function bearingDistance(a, az, b, r) {
        const f = pointLine(a, C.advance(a, az, 1), b), h2 = r * r - f.off * f.off;
        if (h2 < -1e-6) throw new Error(`The line passes ${Math.abs(f.off).toFixed(3)} from the second point, farther than the distance given.`);
        const h = Math.sqrt(Math.max(0, h2));
        return h < 1e-6 ? [direct(a, az, f.along)] : [direct(a, az, f.along - h), direct(a, az, f.along + h)];
    }
    /** Solution left of A→B first. */
    function distanceDistance(a, ra, b, rb) {
        const { hd: d, az } = inverse(a, b);
        if (d > ra + rb + 1e-9) throw new Error(`The points are ${d.toFixed(3)} apart, more than the two distances together.`);
        if (d < Math.abs(ra - rb) - 1e-9) throw new Error("One distance circle is inside the other, so they don't meet.");
        const x = (d * d + ra * ra - rb * rb) / (2 * d), h = Math.sqrt(Math.max(0, ra * ra - x * x)), m = C.advance(a, az, x);
        return h < 1e-6 ? [direct(m, 0, 0)] : [direct(m, az - 90, h), direct(m, az + 90, h)];
    }
    /** Distance along A→B, offset (right positive) and foot of the perpendicular. */
    function pointLine(a, b, p) {
        const l = inverse(a, b), t = (C.azimuthDegBetween(a, p) - l.az) * D2R, d = C.distanceBetween(a, p), along = d * Math.cos(t);
        return { along, off: d * Math.sin(t), foot: direct(a, l.az, along), within: along >= -1e-6 && along <= l.hd + 1e-6, length: l.hd };
    }

    // ── Resection ───────────────────────────────────────────────────────────

    /** Station from three directions (Pierlot & Van Droogenbroeck's closed-form three-circle solution). */
    function solve3(m) {
        const a = m.map(p => -p.dir * D2R);                                   // counter-clockwise, x = E, y = N
        // cot() is undefined for marks 0° or 180° apart; a 0.0002″ nudge keeps the formula finite.
        if (Math.abs(Math.sin(a[1] - a[0])) < 1e-9 || Math.abs(Math.sin(a[2] - a[1])) < 1e-9) a[1] += 1e-9;
        if (Math.abs(Math.sin(a[2] - a[0])) < 1e-9) a[2] += 1e-9;
        const cot = v => 1 / Math.tan(v), T12 = cot(a[1] - a[0]), T23 = cot(a[2] - a[1]), T31 = (1 - T12 * T23) / (T12 + T23);
        const x1 = m[0].e - m[1].e, y1 = m[0].n - m[1].n, x3 = m[2].e - m[1].e, y3 = m[2].n - m[1].n;
        const x12 = x1 + T12 * y1, y12 = y1 - T12 * x1, x23 = x3 - T23 * y3, y23 = y3 + T23 * x3, x31 = x3 + x1 + T31 * (y3 - y1), y31 = y3 + y1 - T31 * (x3 - x1);
        const k = x1 * x3 + y1 * y3 + T31 * (x1 * y3 - x3 * y1), D = (x12 - x23) * (y23 - y31) - (y12 - y23) * (x23 - x31);
        return { e: m[1].e + k * (y12 - y23) / D, n: m[1].n + k * (x23 - x12) / D };
    }
    /** shift5: how far the station moves for a 5″ error in one pointing — the strength of the figure. */
    function threePoint(m) {
        if (m.length !== 3) throw new Error("Three marks are needed.");
        [[0, 1], [1, 2], [0, 2]].forEach(([i, j]) => { if (C.distanceBetween(m[i], m[j]) < 0.01) throw new Error("Two of the marks are in the same place."); });
        const p = solve3(m), shift5 = Math.max(...m.map((_, i) => C.distanceBetween(p, solve3(m.map((x, j) => (i === j ? Object.assign({}, x, { dir: x.dir + 5 / 3600 }) : x))))));
        if (!Number.isFinite(p.n) || !Number.isFinite(p.e) || !(shift5 < 5)) throw new Error("The station and the three marks are on (or nearly on) one circle, so the position can't be fixed. Use a different mark, or measure a distance.");
        return { n: p.n, e: p.e, z: null, orientation: n360(C.azimuthDegBetween(p, m[0]) - m[0].dir), shift5 };
    }
    /** Station from two or more marks with a direction and horizontal distance to each: a least-squares fit at scale 1. */
    function freeStation(marks) {
        if (marks.length < 2) throw new Error("Shoot at least two marks with distances (three give a real check).");
        const pairs = marks.map(m => ({ id: m.id, n: m.hd * Math.cos(m.dir * D2R), e: m.hd * Math.sin(m.dir * D2R), z: null, kn: m.n, ke: m.e, kz: null, useH: true, useV: false }));
        const s = window.Localize.solve(pairs, { scale: "one", vertical: "none" }), p = window.Localize.apply(s, [{ n: 0, e: 0, z: null }])[0];
        return { station: { n: p.n, e: p.e, z: null }, orientation: n360(s.h.rotationDeg), residuals: s.pairs, rms: s.h.rms };
    }

    // ── Curve and area ──────────────────────────────────────────────────────

    /** Circular curve from R or Δ and one more of R, Δ (degrees), L, T, C. */
    function curve(o) {
        const given = Object.keys(o).filter(k => o[k] != null);
        if (given.length !== 2 || !(given.includes("r") || given.includes("delta"))) throw new Error("Enter exactly two values, one of them the radius or the delta angle.");
        given.forEach(k => { if (!(o[k] > 0)) throw new Error("Curve values must be greater than zero."); });
        let { r, delta } = o; const d = delta * D2R;
        if (r != null && delta == null) {
            if (o.c > 2 * r) throw new Error("The chord is longer than the diameter.");
            delta = (o.l != null ? o.l / r : o.t != null ? 2 * Math.atan(o.t / r) : 2 * Math.asin(o.c / (2 * r))) / D2R;
        } else if (r == null) r = o.l != null ? o.l / d : o.t != null ? o.t / Math.tan(d / 2) : o.c / (2 * Math.sin(d / 2));
        if (!(delta < 180)) throw new Error("The delta angle must be under 180 degrees.");
        const h = delta / 2 * D2R;
        return { r, delta, l: r * 2 * h, t: r * Math.tan(h), c: 2 * r * Math.sin(h), m: r * (1 - Math.cos(h)), e: r * (1 / Math.cos(h) - 1), dc: 100 / D2R / r };
    }
    function area(ps) {
        if (ps.length < 3) throw new Error("An area needs at least three points.");
        const x = C.selfIntersects(ps);
        if (x) throw new Error(`The boundary crosses itself (side ${x.i} and side ${x.j}). List the points in order around it.`);
        const sqft = C.shoelaceArea(ps);
        return { sqft, acres: sqft / C.SQFT_PER_ACRE, perimeter: ps.reduce((s, p, i) => s + C.distanceBetween(p, ps[(i + 1) % ps.length]), 0) };
    }

    // ── Point references and the calculator forms ───────────────────────────

    /** "5" = stored point 5; "N, E" or "N, E, Z" = typed coordinates. */
    function resolve(text, store, label) {
        const s = String(text == null ? "" : text).trim(), t = s.split(/[\s,]+/).filter(Boolean);
        if (!t.length) throw new Error(`${label} is required.`);
        if (t.length > 1) return { id: null, n: K.num(t[0], `${label} northing`), e: K.num(t[1], `${label} easting`), z: K.optNum(t[2], `${label} elevation`) };
        const p = store.find(x => x.id.toUpperCase() === s.toUpperCase());
        if (!p) throw new Error(`${label}: point ${s} isn't in the point list. Load it, or type N, E.`);
        return p;
    }
    const resolveList = (text, store) => String(text || "").split(/[\s,;]+/).filter(Boolean).map(id => resolve(id, store, "Point"));

    const f3 = v => K.fx(v, 3), dirText = az => `${C.azimuthToBearing(az)}   (azimuth ${K.formatDms(n360(az))})`, xy = p => `N ${p.n.toFixed(4)}   E ${p.e.toFixed(4)}${p.z == null ? "" : `   Z ${p.z.toFixed(3)}`}`;
    const PT = "Point number, or N, E", DIR = "N 45-10-20 E or 45-10-20";
    const pos = (v, l) => K.num(v, l, { above: 0 });
    /** Marks, one per line: point number, direction, [horizontal distance]. */
    const marksOf = (text, store, mode) => String(text || "").split(/\r?\n/).filter(l => l.trim()).map((l, i) => {
        const c = K.cellsOf(l.trim()), p = resolve(c[0], store, `Mark ${i + 1}`);
        return { id: p.id, n: p.n, e: p.e, dir: K.parseAngle(c[1], mode), hd: K.optNum(c[2], `Mark ${i + 1} distance`, { above: 0 }) };
    });
    const solutions = ps => ({ lines: ps.map((p, i) => `${ps.length > 1 ? `Solution ${i + 1}: ` : ""}${xy(p)}`), points: ps });

    const calculators = [
        { id: "inverse", title: "Inverse", icon: "fa-ruler", hint: "Bearing, distance and grade between two points.", fields: [{ k: "from", label: "From", ph: PT }, { k: "to", label: "To", ph: PT }],
            run: (v, st) => { const r = inverse(resolve(v.from, st, "From"), resolve(v.to, st, "To")); return { lines: [dirText(r.az), `Distance ${f3(r.hd)}   dN ${K.sg(r.dn)}   dE ${K.sg(r.de)}`, `Rise ${K.sg(r.dz)}   Grade ${K.sg(r.slope, 2)}${r.slope == null ? "" : "%"}   Slope distance ${f3(r.sd)}`] }; } },
        { id: "sideshot", title: "Sideshot", icon: "fa-location-arrow", hint: "New point from a direction and distance, or from a backsight and an angle right.", fields: [{ k: "at", label: "Occupied point", ph: PT }, { k: "dir", label: "Direction (or leave blank and use a backsight)", ph: DIR }, { k: "bs", label: "Backsight point", ph: PT }, { k: "ar", label: "Angle right", ph: "120-30-00" }, { k: "d", label: "Horizontal distance", ph: "150.25" }],
            run: (v, st, o) => { const p = resolve(v.at, st, "Occupied point"), d = pos(v.d, "Horizontal distance"), byDir = String(v.dir || "").trim() !== ""; if (byDir && String(v.bs || "").trim()) throw new Error("Enter a direction or a backsight, not both."); return solutions([byDir ? direct(p, K.parseDirection(v.dir, o.angles), d) : sideshot(p, resolve(v.bs, st, "Backsight point"), K.parseAngle(v.ar, o.angles), d)]); } },
        { id: "trig", title: "Trig elevation", icon: "fa-angle-up", hint: "Horizontal distance and elevation from a zenith angle and slope distance.", fields: [{ k: "z", label: "Station elevation", ph: "25.40" }, { k: "hi", label: "Instrument height", ph: "5.30" }, { k: "ht", label: "Rod / target height", ph: "6.00" }, { k: "za", label: "Zenith angle", ph: "89-15-30" }, { k: "sd", label: "Slope distance", ph: "412.55" }],
            run: (v, st, o) => { const r = trig({ hi: K.num(v.hi, "Instrument height"), ht: K.num(v.ht, "Rod height"), zenith: K.parseAngle(v.za, o.angles), sd: pos(v.sd, "Slope distance") }), z = K.num(v.z, "Station elevation"); return { lines: [`Horizontal distance ${f3(r.hd)}   Rise ${K.sg(r.dz)}`, `Elevation ${f3(z + r.dz)}   (curvature and refraction ${K.sg(r.cr)})`] }; } },
        { id: "bb", title: "Direction × direction", icon: "fa-xmark", hint: "Where two lines cross.", fields: [{ k: "a", label: "First point", ph: PT }, { k: "da", label: "Direction from it", ph: DIR }, { k: "b", label: "Second point", ph: PT }, { k: "db", label: "Direction from it", ph: DIR }],
            run: (v, st, o) => solutions(bearingBearing(resolve(v.a, st, "First point"), K.parseDirection(v.da, o.angles), resolve(v.b, st, "Second point"), K.parseDirection(v.db, o.angles))) },
        { id: "bd", title: "Direction × distance", icon: "fa-bullseye", hint: "Where a line meets a distance from another point.", fields: [{ k: "a", label: "Point on the line", ph: PT }, { k: "da", label: "Direction of the line", ph: DIR }, { k: "b", label: "Second point", ph: PT }, { k: "rb", label: "Distance from it", ph: "75.00" }],
            run: (v, st, o) => solutions(bearingDistance(resolve(v.a, st, "Point on the line"), K.parseDirection(v.da, o.angles), resolve(v.b, st, "Second point"), pos(v.rb, "Distance"))) },
        { id: "dd", title: "Distance × distance", icon: "fa-circle-nodes", hint: "Where two taped ties meet. Solution 1 is left of the line from the first point to the second.", fields: [{ k: "a", label: "First point", ph: PT }, { k: "ra", label: "Distance from it", ph: "50.00" }, { k: "b", label: "Second point", ph: PT }, { k: "rb", label: "Distance from it", ph: "62.10" }],
            run: (v, st) => solutions(distanceDistance(resolve(v.a, st, "First point"), pos(v.ra, "First distance"), resolve(v.b, st, "Second point"), pos(v.rb, "Second distance"))) },
        { id: "pl", title: "Point to line", icon: "fa-ruler-combined", hint: "How far a point is along and off a line. Useful for fence and encroachment ties.", fields: [{ k: "a", label: "Line start", ph: PT }, { k: "b", label: "Line end", ph: PT }, { k: "p", label: "Point", ph: PT }],
            run: (v, st) => { const r = pointLine(resolve(v.a, st, "Line start"), resolve(v.b, st, "Line end"), resolve(v.p, st, "Point")); return { lines: [`Offset ${f3(Math.abs(r.off))} ${Math.abs(r.off) < 0.0005 ? "(on line)" : r.off > 0 ? "right" : "left"}   Along ${f3(r.along)} of ${f3(r.length)}${r.within ? "" : "   (beyond the end of the line)"}`, `On the line at ${xy(r.foot)}`], points: [r.foot] }; } },
        { id: "resect", title: "Resection", icon: "fa-crosshairs", hint: "Where the instrument is. One mark per line: point, circle reading, horizontal distance. With distances to every mark, two are enough; without distances, use exactly three.", fields: [{ k: "marks", label: "Marks shot", ph: "101, 0-00-00, 245.31\n102, 87-14-20, 310.02", area: true }],
            run: (v, st, o) => {
                const m = marksOf(v.marks, st, o.angles), all = m.length && m.every(x => x.hd != null);
                if (all) { const r = freeStation(m); return { lines: [xy(r.station), `Add ${K.formatDms(r.orientation)} to circle readings for azimuth`, ...r.residuals.map(x => `Mark ${x.id || "?"} misses by ${f3(x.hr)}`), m.length < 3 ? "Two marks: only the distance between them is checked." : `RMS ${f3(r.rms)}`], points: [r.station] }; }
                if (m.some(x => x.hd != null)) throw new Error("Give a distance for every mark, or for none.");
                const r = threePoint(m);
                return { lines: [xy(r), `Add ${K.formatDms(r.orientation)} to circle readings for azimuth`, `A 5″ pointing error moves this station ${f3(r.shift5)}. Three directions have no other check.`], points: [r] };
            } },
        { id: "curve", title: "Curve", icon: "fa-bezier-curve", hint: "Enter two values, one of them the radius or delta.", fields: [{ k: "r", label: "Radius (R)", ph: "500" }, { k: "delta", label: "Delta angle (Δ)", ph: "40-00-00" }, { k: "l", label: "Arc length (L)", ph: "" }, { k: "t", label: "Tangent (T)", ph: "" }, { k: "c", label: "Chord (C)", ph: "" }],
            run: (v, st, o) => { const x = { delta: String(v.delta || "").trim() ? K.parseAngle(v.delta, o.angles) : null }; [["r", "Radius"], ["l", "Arc length"], ["t", "Tangent"], ["c", "Chord"]].forEach(([k, n]) => { x[k] = K.optNum(v[k], n); }); const r = curve(x); return { lines: [`R ${f3(r.r)}   Δ ${K.formatDms(r.delta)}   L ${f3(r.l)}`, `T ${f3(r.t)}   C ${f3(r.c)}   M ${f3(r.m)}   E ${f3(r.e)}`, `Degree of curve (arc) ${K.formatDms(r.dc)}`] }; } },
        { id: "area", title: "Area", icon: "fa-draw-polygon", hint: "Point numbers in order around the figure. Straight sides only.", fields: [{ k: "pts", label: "Points", ph: "1 2 3 4" }],
            run: (v, st) => { const r = area(resolveList(v.pts, st)); return { lines: [`${r.sqft.toFixed(1)} sq ft   ${r.acres.toFixed(4)} acres`, `Perimeter ${f3(r.perimeter)}`] }; } }
    ];

    window.FieldCogo = { inverse, direct, sideshot, trig, bearingBearing, bearingDistance, distanceDistance, pointLine, threePoint, freeStation, curve, area, resolve, resolveList, calculators };
})();
