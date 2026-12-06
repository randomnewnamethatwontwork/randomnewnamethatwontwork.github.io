/* ========================================
   DrivingLog
   Shared screen helpers
======================================== */

const SCREENS = ["log", "history", "backup", "settings"];

let currentScreen = "log";
const screenOpenHandlers = {};


/* ========================================
   SCREEN SWITCHING

   Android's back button returns to the log
   (or from a record's detail to the list).
======================================== */

function onScreenOpen(name, handler) {
    screenOpenHandlers[name] = handler;
}

function showScreen(name, options = {}) {

    for (const screen of SCREENS) {
        document.getElementById(`screen-${screen}`).hidden = screen !== name;
        const tab = document.querySelector(`.bottom-navigation [data-screen="${screen}"]`);
        if (tab) {
            tab.classList.toggle("active", screen === name);
        }
    }

    const previous = currentScreen;
    currentScreen = name;

    if (!options.fromBackButton) {
        if (name === "log" && previous !== "log" && history.state && history.state.screen) {
            history.back();
        } else if (name !== "log" && previous === "log") {
            history.pushState({ screen: name }, "");
        } else if (name !== "log") {
            history.replaceState({ screen: name }, "");
        }
    }

    window.scrollTo(0, 0);

    if (screenOpenHandlers[name]) {
        screenOpenHandlers[name]();
    }

}

window.addEventListener("popstate", () => {

    if (currentScreen === "history" && typeof historyDetailOpen === "function" && historyDetailOpen()) {
        closeRecordDetail();
        history.pushState({ screen: "history" }, "");
        return;
    }

    if (currentScreen !== "log") {
        showScreen("log", { fromBackButton: true });
    }

});


/* ========================================
   TOAST MESSAGES
======================================== */

let toastTimer = null;

function showToast(message, isError = false) {

    const toast = document.getElementById("toast");

    toast.textContent = message;
    toast.classList.toggle("error", isError);
    toast.classList.add("visible");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("visible"), isError ? 4500 : 2500);

}


/* ========================================
   FULL-SCREEN PHOTO VIEWER
======================================== */

let lightboxUrl = null;

function openLightbox(blob) {

    const box = document.getElementById("lightbox");
    const image = box.querySelector("img");

    if (lightboxUrl) {
        URL.revokeObjectURL(lightboxUrl);
    }

    lightboxUrl = URL.createObjectURL(blob);
    image.src = lightboxUrl;
    box.hidden = false;

}

function closeLightbox() {

    const box = document.getElementById("lightbox");

    box.hidden = true;
    box.querySelector("img").removeAttribute("src");

    if (lightboxUrl) {
        URL.revokeObjectURL(lightboxUrl);
        lightboxUrl = null;
    }

}


/* ========================================
   HTML ESCAPING
======================================== */

function escapeHTML(value) {

    const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" };

    return String(value === null || value === undefined ? "" : value)
        .replace(/[&<>"']/g, character => entities[character]);

}


/* ========================================
   DATE INPUT HELPERS (datetime-local)
======================================== */

function toDateTimeInputValue(timestamp) {

    const d = new Date(timestamp);

    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

}

function fromDateTimeInputValue(value) {

    const timestamp = new Date(value).getTime();
    return Number.isFinite(timestamp) ? timestamp : null;

}
