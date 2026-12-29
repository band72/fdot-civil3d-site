/**
 * Stakeout engine — pure functions for plugins/stakeout (no DOM).
 * plugins/stakeout/stakeout-engine.js
 *
 * As-staked against design points, and work along an alignment: station / offset, design grade from
 * a vertical profile, cut sheets, and offset stakes to load in a collector. Alignments come from a
 * PI list (with circular curves) or LandXML lines and curves. Spirals are refused, not approximated.
 *
 * Offsets are positive to the right, looking up station. Cut is a shot above design. Exposes window.Stakeout.
 */
(function () {
    "use strict";

    const K = window.FieldKit, C = window.COGO, D2R = Math.PI / 180, EPS = 1e-6;
    const n360 = a => ((a % 360) + 360) % 360, dist = (a, b) => Math.hypot(a.n - b.n, a.e - b.e);
    const move = (p, az, d) => ({ n: p.n + Math.cos(az * D2R) * d, e: p.e + Math.sin(az * D2R) * d });

    /** Shot − design → "C 0.45" / "F 0.30" / "GRADE", or "n/a" when there is no design grade. */
    const cutFill = d => (d == null ? "n/a" : Math.abs(d) < 0.005 ? "GRADE" : `${d > 0 ? "C" : "F"} ${Math.abs(d).toFixed(2)}`);
    /** Inside every tolerance that is set and measurable; null when none is. */
    function judge(dh, dz, tolH, tolV) {
        const t = [[dh, tolH], [dz, tolV]].filter(x => x[0] != null && x[1] != null);
        return t.length ? t.every(x => Math.abs(x[0]) <= x[1] + 1e-9) : null;
    }

    /** o: { match: "same" | "offset" | "nearest", offset, radius, tolH, tolV }. */
    function compare(design, staked, o) {
        const D = K.indexPoints(design, "Design points"), tolH = K.optNum(o.tolH, "Horizontal tolerance", { min: 0 }), tolV = K.optNum(o.tolV, "Vertical tolerance", { min: 0 });
        const add = o.match === "offset" ? K.num(o.offset, "Number added to staked points") : 0, rad = o.match === "nearest" ? K.num(o.radius, "Search distance", { above: 0 }) : 0;
        const find = p => {
            if (o.match === "nearest") { let best = null, bd = rad; design.forEach(d => { const x = dist(d, p); if (x <= bd) { best = d; bd = x; } }); return best; }
            return D.get(o.match === "offset" ? (/^\d+$/.test(p.id) ? String(Number(p.id) - add) : "") : p.id.toUpperCase());
        };
        const rows = [], extra = [], hit = new Set();
        staked.forEach(p => {
            const d = find(p);
            if (!d) { extra.push(p.id); return; }
            hit.add(d.id);
            const dz = p.z != null && d.z != null ? p.z - d.z : null, dh = dist(p, d);
            rows.push({ id: p.id, design: d.id, desc: d.desc, dn: p.n - d.n, de: p.e - d.e, dh, dz, cf: cutFill(dz), pass: judge(dh, dz, tolH, tolV) });
        });
        if (!rows.length) throw new Error("No staked point matches a design point. Check how the numbers are matched.");
        return { rows, extra, missing: design.filter(d => !hit.has(d.id)).map(d => d.id) };
    }

    // ── Alignments ──────────────────────────────────────────────────────────

    function finish(els, begin) {
        let s = begin;
        els.forEach(x => { x.sta = s; s += x.len; });
        return { els, begin, end: s };
    }
    const line = (a, b) => ({ type: "line", n: a.n, e: a.e, az: C.azimuthDegBetween(a, b), len: dist(a, b) });

    /** Alignment from PIs [{ n, e, r }]; r (optional) is the curve radius at an interior PI. */
    function fromPis(pis, begin) {
        if (pis.length < 2) throw new Error("An alignment needs at least two points.");
        const els = []; let from = pis[0], used = 0;
        for (let i = 1; i < pis.length; i++) if (dist(pis[i - 1], pis[i]) < 0.001) throw new Error(`Alignment points ${i} and ${i + 1} are in the same place.`);
        for (let i = 1; i < pis.length; i++) {
            const p = pis[i], next = pis[i + 1], az = C.azimuthDegBetween(pis[i - 1], p), leg = dist(pis[i - 1], p);
            let t = 0, defl = 0;
            if (next && p.r) {
                defl = n360(C.azimuthDegBetween(p, next) - az + 180) - 180;
                if (Math.abs(defl) > 179.9) throw new Error(`The alignment doubles back at PI ${i + 1}.`);
                t = p.r * Math.tan(Math.abs(defl) / 2 * D2R);
            }
            if (used + t > leg + EPS) throw new Error(`The curve at PI ${t ? i + 1 : i} (R ${t ? p.r : pis[i - 1].r}) doesn't fit: its tangents are longer than the line between PIs.`);
            const pc = move(p, az, -t);
            if (leg - used - t > EPS) els.push(line(from, pc));
            if (t > EPS) {
                const dir = Math.sign(defl), ctr = move(pc, az + 90 * dir, p.r);
                els.push({ type: "arc", n: pc.n, e: pc.e, az, len: p.r * Math.abs(defl) * D2R, r: p.r, dir, cn: ctr.n, ce: ctr.e });
                from = move(p, C.azimuthDegBetween(p, next), t);
            } else from = p;
            used = t;
        }
        return finish(els, begin);
    }

    /** "N,E" or "N,E,R" per line. */
    function parsePis(text) {
        const out = [];
        String(text || "").split(/\r?\n/).forEach((l, i) => {
            if (!l.trim() || /^\s*[#;]/.test(l)) return;
            const c = K.cellsOf(l.trim());
            if (!out.length && /^n/i.test(c[0])) return;
            out.push({ n: K.num(c[0], `Alignment line ${i + 1} northing`), e: K.num(c[1], `Alignment line ${i + 1} easting`), r: K.optNum(c[2], `Alignment line ${i + 1} radius`, { above: 0 }) });
        });
        return out;
    }

    /** Alignments in a LandXML file: [{ name, align, notes }], lines and curves in file order. */
    function fromLandXml(text) {
        const out = [], xml = String(text || "");
        (xml.match(/<Alignment\b[\s\S]*?<\/Alignment>/g) || []).forEach((a, i) => {
            const at = (s, k) => (s.match(new RegExp(`\\b${k}\\s*=\\s*["']([^"']*)["']`)) || [])[1];
            const head = a.slice(0, a.indexOf(">")), name = at(head, "name") || `Alignment ${i + 1}`, geom = (a.match(/<CoordGeom\b[^>]*>([\s\S]*?)<\/CoordGeom>/) || [])[1];
            if (!geom) return;
            if (/<(Spiral|IrregularLine|Chain)\b/.test(geom)) throw new Error(`${name} has spirals or irregular lines, which this tool doesn't compute.`);
            const els = [], notes = [];
            const pt = (s, k) => { const m = s.match(new RegExp(`<${k}\\b[^>]*>\\s*([-+.\\deE]+)\\s+([-+.\\deE]+)`)); if (!m) throw new Error(`${name}: an element has no ${k} coordinates.`); return { n: Number(m[1]), e: Number(m[2]) }; };
            let end = null;
            (geom.match(/<(Line|Curve)\b[\s\S]*?<\/\1>/g) || []).forEach(x => {
                const s = pt(x, "Start"), e = pt(x, "End");
                if (end && dist(end, s) > 0.02) throw new Error(`${name}: there is a ${dist(end, s).toFixed(2)} gap between two elements.`);
                end = e;
                if (/^<Line/.test(x)) { if (dist(s, e) > EPS) els.push(line(s, e)); return; }
                const c = pt(x, "Center"), dir = /^ccw$/i.test(at(x, "rot") || "") ? -1 : 1, r = dist(c, s);
                if (Math.abs(r - dist(c, e)) > 0.05) throw new Error(`${name}: a curve's ends aren't the same distance from its centre.`);
                const delta = n360(dir * (C.azimuthDegBetween(c, e) - C.azimuthDegBetween(c, s)));
                els.push({ type: "arc", n: s.n, e: s.e, az: n360(C.azimuthDegBetween(c, s) + 90 * dir), len: r * delta * D2R, r, dir, cn: c.n, ce: c.e });
            });
            if (!els.length) return;
            const st = at(head, "staStart");
            if (st == null) notes.push("The file gives no beginning station; 0+00 is used.");
            if (/<StaEquation\b/.test(a)) notes.push("Station equations in this alignment are not applied. Stations shown are continuous.");
            out.push({ name, notes, align: finish(els, st == null ? 0 : K.num(st, `${name} beginning station`)) });
        });
        if (!out.length) throw new Error("No alignment with lines or curves in this LandXML file.");
        return out;
    }

    /** Position at a station and offset: { n, e, az }. */
    function at(a, sta, off) {
        if (sta < a.begin - EPS || sta > a.end + EPS) throw new Error(`Station ${K.sta(sta)} is off the alignment (${K.sta(a.begin)} to ${K.sta(a.end)}).`);
        const x = a.els.find(q => sta <= q.sta + q.len + EPS) || a.els[a.els.length - 1], s = sta - x.sta;
        const az = x.type === "line" ? x.az : n360(x.az + x.dir * s / x.r / D2R);
        const p = x.type === "line" ? move(x, x.az, s) : move({ n: x.cn, e: x.ce }, az - 90 * x.dir, x.r);
        return Object.assign(off ? move(p, az + 90, off) : p, { az });
    }

    /** { sta, off } square to the alignment, or null beyond either end. */
    function stationOffset(a, p) {
        let best = null;
        const take = (sta, off) => { if (!best || Math.abs(off) < Math.abs(best.off) - 1e-9) best = { sta, off }; };
        const along = (x, q) => { const d = dist(x, q), t = (C.azimuthDegBetween(x, q) - x.az) * D2R; return { s: d * Math.cos(t), off: d * Math.sin(t) }; };
        const endAz = x => (x.type === "line" ? x.az : x.az + x.dir * x.len / x.r / D2R);
        a.els.forEach((x, i) => {
            if (x.type === "line") { const q = along(x, p); if (q.s >= -EPS && q.s <= x.len + EPS) take(x.sta + Math.min(x.len, Math.max(0, q.s)), q.off); }
            else {
                const c = { n: x.cn, e: x.ce }, d = dist(c, p); let turn = n360(x.dir * (C.azimuthDegBetween(c, p) + 90 * x.dir - x.az));
                if (turn > 360 - 1e-6) turn = 0;
                const s = turn * D2R * x.r;
                if (d > EPS && s <= x.len + EPS) take(x.sta + Math.min(s, x.len), x.dir * (x.r - d));
            }
            // Outside an angle point no element is square to the shot: use the PI itself.
            const nx = a.els[i + 1];
            if (nx) {
                const past = along({ n: nx.n, e: nx.e, az: endAz(x) }, p).s > 0, before = along(nx, p).s < 0;
                const defl = n360(nx.az - endAz(x) + 180) - 180;
                if (past && before && Math.abs(defl) > 1e-4) take(nx.sta, -Math.sign(defl) * dist(nx, p));
            }
        });
        return best;
    }

    // ── Profile, cut sheet, stakes ──────────────────────────────────────────

    /** "Sta,Elev" or "Sta,Elev,VC" per line: PVIs with symmetrical parabolic curves. */
    function parseProfile(text) {
        const p = [];
        String(text || "").split(/\r?\n/).forEach((l, i) => {
            if (!l.trim() || /^\s*[#;]/.test(l)) return;
            const c = K.cellsOf(l.trim());
            if (!p.length && /^s/i.test(c[0])) return;
            p.push({ sta: K.parseSta(c[0], `Profile line ${i + 1} station`), elev: K.num(c[1], `Profile line ${i + 1} elevation`), vc: K.optNum(c[2], `Profile line ${i + 1} curve length`, { min: 0 }) || 0 });
        });
        if (p.length < 2) throw new Error("The profile needs at least two stations with elevations.");
        for (let i = 1; i < p.length; i++) {
            if (p[i].sta <= p[i - 1].sta) throw new Error(`Profile stations must increase (${K.sta(p[i].sta)} follows ${K.sta(p[i - 1].sta)}).`);
            if ((p[i].vc + p[i - 1].vc) / 2 > p[i].sta - p[i - 1].sta + EPS) throw new Error(`Vertical curves overlap between ${K.sta(p[i - 1].sta)} and ${K.sta(p[i].sta)}.`);
        }
        if (p[0].vc || p[p.length - 1].vc) throw new Error("The first and last profile points can't have a vertical curve.");
        return p;
    }
    /** Design elevation at a station, or null off the ends of the profile. */
    function gradeAt(p, sta) {
        if (sta < p[0].sta - EPS || sta > p[p.length - 1].sta + EPS) return null;
        const i = Math.max(1, p.findIndex((q, k) => k > 0 && sta <= q.sta + EPS)), g = k => (p[k].elev - p[k - 1].elev) / (p[k].sta - p[k - 1].sta);
        let z = p[i - 1].elev + g(i) * (sta - p[i - 1].sta);
        [i - 1, i].forEach(k => {
            const x = p[k].vc / 2 - Math.abs(sta - p[k].sta);
            if (k > 0 && k < p.length - 1 && x > 0) z += (g(k + 1) - g(k)) * x * x / (2 * p[k].vc);
        });
        return z;
    }

    /** Shots against the alignment. o: { crossSlope (% from centreline, down is negative), tolV }. */
    function cutSheet(a, profile, points, o) {
        const xs = K.optNum(o.crossSlope, "Cross slope"), tolV = K.optNum(o.tolV, "Vertical tolerance", { min: 0 }), rows = [], off = [];
        points.forEach(p => {
            const s = stationOffset(a, p);
            if (!s) { off.push(p.id); return; }
            const cl = profile ? gradeAt(profile, s.sta) : null, grade = cl == null ? null : cl + (xs || 0) / 100 * Math.abs(s.off), dz = grade != null && p.z != null ? p.z - grade : null;
            rows.push({ id: p.id, desc: p.desc, sta: s.sta, off: s.off, staText: K.sta(s.sta), offText: offText(s.off), z: p.z, grade, dz, cf: cutFill(dz), pass: judge(null, dz, null, tolV) });
        });
        rows.sort((x, y) => x.sta - y.sta || x.off - y.off);
        return { rows, off };
    }
    const offText = v => (Math.abs(v) < 0.005 ? "0.00 CL" : `${Math.abs(v).toFixed(2)} ${v < 0 ? "L" : "R"}`);

    function parseOffsets(text) {
        const v = String(text || "").split(/[\s,;]+/).filter(Boolean).map(x => K.num(x, "Offset"));
        if (!v.length) throw new Error("Enter at least one offset (0 is the centreline, left is negative).");
        return [...new Set(v)].sort((x, y) => x - y);
    }

    /** Offset stakes at even stations plus both ends. o: { interval, offsets, first, from, to, keyPoints, profile, crossSlope }. */
    function stakes(a, o) {
        const iv = K.num(o.interval, "Station interval", { above: 0 }), first = K.num(o.first, "First point number", { min: 1 });
        const from = o.from == null ? a.begin : o.from, to = o.to == null ? a.end : o.to, xs = K.optNum(o.crossSlope, "Cross slope");
        if (!Number.isInteger(first)) throw new Error("The first point number must be a whole number.");
        if (!(to > from) || from < a.begin - EPS || to > a.end + EPS) throw new Error(`Stake between ${K.sta(a.begin)} and ${K.sta(a.end)}, from a lower to a higher station.`);
        if ((to - from) / iv * o.offsets.length > 5000) throw new Error("That would make more than 5,000 stakes. Use a longer interval.");
        let list = [from, to];
        for (let k = Math.ceil(from / iv); k * iv < to; k++) list.push(k * iv);
        if (o.keyPoints) a.els.forEach(x => list.push(x.sta));
        list = list.filter(s => s >= from && s <= to).sort((x, y) => x - y).filter((s, i, l) => i === 0 || s - l[i - 1] > 0.005);
        const points = [];
        list.forEach(s => o.offsets.forEach(off => {
            const p = at(a, s, off), cl = o.profile ? gradeAt(o.profile, s) : null;
            points.push({ id: String(first + points.length), n: p.n, e: p.e, z: cl == null ? null : cl + (xs || 0) / 100 * Math.abs(off), desc: `${K.sta(s)} ${off === 0 ? "CL" : (off < 0 ? "L" : "R") + Math.abs(off)}` });
        }));
        return { stations: list, points };
    }

    window.Stakeout = { cutFill, judge, compare, fromPis, parsePis, fromLandXml, at, stationOffset, parseProfile, gradeAt, cutSheet, parseOffsets, stakes };
})();
