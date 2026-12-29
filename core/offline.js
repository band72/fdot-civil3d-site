/**
 * Offline use — the page's side of sw.js.
 * core/offline.js
 *
 * On the published site (BUILD_INFO.offline, set by pages.yml) this registers the service worker,
 * reports whether the copy on this device is complete, and offers updates. An update is never
 * applied by itself, because it reloads the page. A development copy is left alone, so an edited
 * file is always the one that runs. Exposes window.Offline.
 *
 * States: "off" (nothing to report), "saving", "ready", "failed", "unsupported".
 */
(function () {
    "use strict";

    let state = "off", reg = null, lastCheck = Date.now();
    const watchers = [];
    const TEXT = {
        off: "", saving: "Saving the app for offline use…", ready: "Works offline",
        failed: "Not ready for offline use. Reload when you have a good signal.",
        unsupported: "This browser can't save the app for offline use."
    };
    function set(s) { state = s; watchers.forEach(f => f(s, TEXT[s])); }
    /** Call f(state, text) now and on every change. */
    function watch(f) { watchers.push(f); f(state, TEXT[state]); }

    /** Ask the worker whether every file is really there; it saves any that aren't. */
    function verify(worker) {
        const ch = new MessageChannel();
        ch.port1.onmessage = ev => set(ev.data.ready ? "ready" : "failed");
        worker.postMessage("status", [ch.port2]);
    }

    function offerUpdate() {
        if (document.getElementById("update-bar")) return;
        const el = (tag, props) => Object.assign(document.createElement(tag), props);
        const bar = el("div", { id: "update-bar", className: "update-bar" }), msg = el("p", { textContent: "A new version is ready. Updating reloads the page. Your entries in the field tools are kept; save work in other tools first." });
        const later = el("button", { type: "button", className: "btn btn-secondary btn-sm", textContent: "Later" }), now = el("button", { type: "button", className: "btn btn-primary btn-sm", id: "update-now", textContent: "Update now" });
        bar.setAttribute("role", "region"); bar.setAttribute("aria-label", "App update"); msg.setAttribute("role", "status");
        later.addEventListener("click", () => bar.remove());
        now.addEventListener("click", async () => {
            now.disabled = true;
            if (window.FieldKit && !(await window.FieldKit.flush())) { msg.textContent = "Your field tool entries couldn't be saved, so the update was stopped. Download your points, then try again."; now.disabled = false; return; }
            const w = reg.waiting;
            if (!w) { window.location.reload(); return; }          // another tab already updated
            w.addEventListener("statechange", () => { if (w.state === "activated") window.location.reload(); });
            w.postMessage("update");
        });
        bar.append(msg, later, now);
        document.body.append(bar);
    }

    /** Follow a version being saved: the first one makes the app ready, later ones are offered. */
    function follow(w) {
        if (!w) return;
        const first = !reg.active;
        if (first) set("saving");
        w.addEventListener("statechange", () => {
            if (w.state === "installed" && !first) offerUpdate();
            if (w.state === "activated" && first) verify(w);
            if (w.state === "redundant" && first) set("failed");
        });
    }

    async function start() {
        if (!window.BUILD_INFO || !window.BUILD_INFO.offline) return;
        const sw = navigator.serviceWorker;
        if (!sw) { set("unsupported"); return; }
        try { reg = await sw.register("sw.js", { updateViaCache: "none" }); } catch (e) { reg = await sw.getRegistration().catch(() => null); }
        if (!reg) { set("failed"); return; }
        reg.addEventListener("updatefound", () => follow(reg.installing));
        if (reg.active) verify(reg.active);
        if (reg.waiting && reg.active) offerUpdate();
        follow(reg.installing);
        // An installed app can stay open for days: look for a new version when the signal or the person returns.
        const check = () => { if (Date.now() - lastCheck > 3600e3) { lastCheck = Date.now(); reg.update().catch(() => { /* no signal */ }); } };
        window.addEventListener("online", () => { if (state !== "ready" && reg.active) verify(reg.active); check(); });
        document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
        // Installed to the home screen: ask the browser not to clear the copy or the saved work.
        if (window.matchMedia("(display-mode: standalone)").matches && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { /* best effort */ });
    }

    window.Offline = { state: () => state, watch };
    window.addEventListener("load", start);
})();
