/* ========================================
   DrivingLog
   Main Application (the LOG screen)

   The odometer is the main thing:
     - it always shows the last reading in full (or the
       starting mileage from Settings before the first one)
     - the last 2 or 3 digits are white: tap the number
       and they are selected, so typing replaces them
     - the keyboard tick or SAVE saves the reading and
       exports a data file; saving again updates the same
       reading (and exports again)
     - a reading lower than the last one is refused
     - ↻ starts a new reading
======================================== */

// Keep this in step with CACHE_VERSION in sw.js.
const APP_VERSION = "3.0.0";


/* ========================================
   STATE
======================================== */

let activeRecordId = null;       // the reading on screen, once saved
let activeTimestamp = null;
let previousRecord = null;       // the reading before it
let entryStartedAt = null;       // first photo or keystroke
let entryTouched = false;
let mileageDirty = false;        // number typed but not saved
let mileageError = "";
let savedMileageText = "";       // what the saved reading holds
let savedFieldValues = { origin: "", destination: "", notes: "" };
let liveTimer = null;
let saveQueue = Promise.resolve();
let appSettings = null;


/* ========================================
   DOM REFERENCES
======================================== */

const elements = {
    mileage: document.getElementById("mileageInput"),
    display: document.getElementById("mileageDisplay"),
    saveButton: document.getElementById("saveButton"),
    from: document.getElementById("fromInput"),
    to: document.getElementById("toInput"),
    notes: document.getElementById("notesInput"),
    notesToggle: document.getElementById("notesToggle"),
    fromStatus: document.getElementById("fromStatus"),
    fromChips: document.getElementById("fromChips"),
    toChips: document.getElementById("toChips"),
    placeList: document.getElementById("placeList"),
    lastReading: document.getElementById("lastReading"),
    liveLine: document.getElementById("liveLine"),
    summary: document.getElementById("summary"),
    refreshButton: document.getElementById("refreshButton")
};

const FIELD_ELEMENTS = {
    origin: elements.from,
    destination: elements.to,
    notes: elements.notes
};


/* ========================================
   SAVE QUEUE
   Saves run one after another so a chip tap can
   never race the odometer save.
======================================== */

function queueSave(task) {

    saveQueue = saveQueue
        .then(task)
        .catch(error => {
            console.error("Save failed:", error);
            showToast(error.message || "Save failed", true);
        });

    return saveQueue;

}


/* ========================================
   STARTUP
======================================== */

async function startApplication() {

    try {

        if (!(await initialiseDatabase())) {
            throw new Error("Database initialisation failed.");
        }

        if ("serviceWorker" in navigator) {
            navigator.serviceWorker.register("./sw.js").catch(error => {
                console.error("Service worker registration failed:", error);
            });
        }

        appSettings = await getAllSettings();
        applyColours(appSettings.colors);

        initialiseCamera();
        initialiseMileageInput();
        initialiseFieldSaving();
        initialiseNavigation();
        initialiseHistory();
        initialiseBackup();
        initialiseSettings();

        await prepareNewEntry();

        if (navigator.storage && navigator.storage.persist) {
            navigator.storage.persist().catch(() => {});
        }

    } catch (error) {

        console.error("DrivingLog startup error:", error);
        elements.lastReading.textContent = "Startup error. Try ↻ or reopen the app.";

    }

}


/* ========================================
   PREPARE A NEW READING (↻ or opening the app)
======================================== */

async function prepareNewEntry() {

    activeRecordId = null;
    activeTimestamp = null;
    entryStartedAt = null;
    entryTouched = false;
    mileageDirty = false;
    mileageError = "";
    pendingPhotoBlob = null;

    appSettings = await getAllSettings();
    previousRecord = await getLatestRecord();

    clearEntryPhoto();

    const baseline = getBaselineMileage();

    elements.mileage.value = baseline === null ? "" : String(baseline);

    elements.from.value = previousRecord
        ? locationAfter(previousRecord)
        : (appSettings.homePlace || "");

    elements.to.value = "";
    elements.notes.value = "";
    savedFieldValues = { origin: "", destination: "", notes: "" };

    setNotesOpen(false);
    renderHeader();
    renderMileageDisplay();
    await refreshPlaceChips();
    updateLive();
    renderSummary();
    startLiveTimer();

}

// The lowest number allowed, and what the odometer shows to start.

function getBaselineMileage() {

    if (previousRecord) {
        return previousRecord.mileage;
    }

    const starting = appSettings.startingMileage;

    return Number.isSafeInteger(starting) ? starting : null;

}

function renderHeader() {

    const header = elements.lastReading;
    header.classList.remove("needs-setup");

    if (previousRecord) {
        const where = locationAfter(previousRecord);
        header.textContent =
            `Last: ${previousRecord.mileage.toLocaleString("en-ZA")} · ${formatTime(previousRecord.timestamp)}` +
            (where ? ` · ${where}` : "");
        return;
    }

    if (activeRecordId) {
        header.textContent = "First reading";
        return;
    }

    if (Number.isSafeInteger(appSettings.startingMileage)) {
        header.textContent = `No readings yet · starting ${appSettings.startingMileage.toLocaleString("en-ZA")}`;
        return;
    }

    header.textContent = "No readings yet · add starting mileage in Settings";
    header.classList.add("needs-setup");

}

function markEntryStarted(photoTime) {

    if (entryStartedAt) {
        return;
    }

    const now = Date.now();

    // A photo straight from the camera carries the moment it was
    // taken. Use that unless it looks like an old gallery photo.
    entryStartedAt = photoTime && photoTime <= now && now - photoTime < 10 * 60000
        ? photoTime
        : now;

    entryTouched = true;

}


/* ========================================
   ODOMETER DISPLAY
   A styled copy of the number sits under a see-through
   input: leading digits faded, the last 2-3 white.
======================================== */

function editDigitCount() {
    return Number(appSettings.editDigits) === 2 ? 2 : 3;
}

function renderMileageDisplay() {

    const value = elements.mileage.value;
    const display = elements.display;

    display.innerHTML = "";

    if (!value) {
        const empty = document.createElement("span");
        empty.className = "odo-faded";
        empty.textContent = "000000";
        display.appendChild(empty);
        return;
    }

    const split = Math.max(0, value.length - editDigitCount());

    const faded = document.createElement("span");
    faded.className = "odo-faded";
    faded.textContent = value.slice(0, split);

    const edit = document.createElement("span");
    edit.className = "odo-edit";
    edit.textContent = value.slice(split);

    display.append(faded, edit);

    elements.saveButton.classList.toggle("unsaved", mileageDirty);

}

function selectEditDigits() {

    const input = elements.mileage;

    if (mileageDirty || document.activeElement !== input) {
        return;
    }

    const end = input.value.length;
    const start = Math.max(0, end - editDigitCount());

    input.setSelectionRange(start, end);

}


/* ========================================
   LIVE LINE + ARRIVED / DEPARTED
======================================== */

function currentDistance() {

    const typed = elements.mileage.value.trim();

    if (!previousRecord || !/^\d+$/.test(typed)) {
        return null;
    }

    return Number(typed) - previousRecord.mileage;

}

function updateLive() {

    const line = elements.liveLine;
    line.className = "live-line";

    updateFromStatus();

    if (mileageError) {
        line.textContent = mileageError;
        line.classList.add("error");
        return;
    }

    if (!previousRecord) {
        line.textContent = activeRecordId ? "First reading · saved" : "First reading";
        return;
    }

    const referenceTime = activeTimestamp || Date.now();
    const elapsed = Math.max(0, Math.floor((referenceTime - previousRecord.timestamp) / 60000));
    const distance = currentDistance();
    const where = locationAfter(previousRecord);

    if (distance === null) {
        line.textContent = `${formatDuration(elapsed)} since the last reading`;
    } else if (distance === 0) {
        line.textContent = `Parked ${formatDuration(elapsed)}${where ? " at " + where : ""}`;
        line.classList.add("parked");
    } else if (distance > 0) {
        line.textContent = `+${formatKm(distance)} · ${formatDuration(elapsed)} driving`;
        line.classList.add("driving");
    } else {
        line.textContent = `Lower than the last reading (${formatKm(previousRecord.mileage)})`;
        line.classList.add("error");
    }

}

function updateFromStatus() {

    const tag = elements.fromStatus;
    const status = previousRecord ? statusFromDistance(currentDistance()) : "departed";

    tag.className = "status-tag";

    if (status === "arrived" || status === "departed") {
        tag.textContent = status;
        tag.classList.add(`status-${status}`);
    } else {
        tag.textContent = "";
    }

}

function startLiveTimer() {

    clearInterval(liveTimer);
    liveTimer = setInterval(() => {
        updateLive();
        if (!activeRecordId) {
            renderSummary();
        }
    }, 20000);

}


/* ========================================
   ODOMETER INPUT
======================================== */

function initialiseMileageInput() {

    const input = elements.mileage;

    // Tapping the number selects the white digits (until you
    // start typing), wherever on the number you tapped.
    input.addEventListener("focus", () => {
        selectEditDigits();
        setTimeout(selectEditDigits, 0);
    });

    input.addEventListener("click", selectEditDigits);
    input.addEventListener("pointerup", () => setTimeout(selectEditDigits, 0));

    input.addEventListener("input", () => {

        const digits = input.value.replace(/\D/g, "");

        if (digits !== input.value) {
            input.value = digits;
        }

        mileageDirty = true;
        mileageError = "";
        markEntryStarted();
        renderMileageDisplay();
        updateLive();
        renderSummary();

    });

    // The tick on the Android keyboard.
    input.addEventListener("keydown", event => {
        if (event.key === "Enter") {
            event.preventDefault();
            saveReading({ fromKeyboard: true });
        }
    });

    input.addEventListener("blur", () => {
        // Left empty: put the number back.
        if (!input.value) {
            const baseline = getBaselineMileage();
            input.value = activeRecordId ? savedMileageText : (baseline === null ? "" : String(baseline));
            mileageDirty = false;
            renderMileageDisplay();
            updateLive();
        }
    });

    // SAVE: keep the keyboard steady while the button is pressed.
    elements.saveButton.addEventListener("mousedown", event => event.preventDefault());
    elements.saveButton.addEventListener("click", () => saveReading({ fromKeyboard: false }));

}


/* ========================================
   SAVE (tick or SAVE button)
   Saves everything on screen into the reading, then
   exports a data file (if turned on in Settings).
======================================== */

function saveReading(options = {}) {

    return queueSave(async () => {

        const input = elements.mileage;
        const raw = input.value.trim();

        if (!/^\d+$/.test(raw)) {
            showMileageError("Enter the odometer reading.");
            return;
        }

        const mileage = Number(raw);
        const floor = getBaselineMileage();

        if (floor !== null && mileage < floor) {
            showMileageError(`Invalid: lower than the last reading (${formatKm(floor)}). Enter it again.`);
            return;
        }

        mileageError = "";

        const fields = {
            mileage: mileage,
            origin: elements.from.value,
            destination: elements.to.value,
            notes: elements.notes.value
        };

        if (activeRecordId) {

            await editRecord(activeRecordId, fields, "entry");

        } else {

            const record = await createRecord({
                ...fields,
                timestamp: entryStartedAt || Date.now()
            });

            activeRecordId = record.id;
            activeTimestamp = record.timestamp;

            if (pendingPhotoBlob) {
                await attachPhotoToRecord(record.id, pendingPhotoBlob, "entry");
                pendingPhotoBlob = null;
            }

        }

        mileageDirty = false;
        savedMileageText = String(mileage);
        savedFieldValues = {
            origin: fields.origin.trim(),
            destination: fields.destination.trim(),
            notes: fields.notes
        };

        if (options.fromKeyboard || document.activeElement === input) {
            input.blur();
        }

        renderHeader();
        renderMileageDisplay();
        updateLive();
        renderSummary();
        await refreshPlaceChips();

        let message = "Saved";

        if (appSettings.autoExport) {
            try {
                const name = await exportDataFile();
                message = `Saved · ${name}`;
            } catch (error) {
                console.error("Auto export failed:", error);
                showToast("Saved, but the export failed.", true);
                return;
            }
        }

        showToast(message);

    });

}

function showMileageError(message) {

    mileageError = message;
    updateLive();

    const input = elements.mileage;

    // Ready to type again: the white digits are selected.
    mileageDirty = false;
    input.focus();
    selectEditDigits();

}


/* ========================================
   FROM / TO / NOTES
   Once the reading exists, changes go straight into
   it. Before that they wait for the first save.
======================================== */

function initialiseFieldSaving() {

    for (const [field, element] of Object.entries(FIELD_ELEMENTS)) {

        element.addEventListener("input", () => {
            entryTouched = true;
            renderSummary();
        });

        element.addEventListener("blur", () => saveEntryField(field));

        if (element.tagName === "INPUT") {
            element.addEventListener("keydown", event => {
                if (event.key === "Enter") {
                    event.preventDefault();
                    element.blur();
                }
            });
        }

    }

    elements.notesToggle.addEventListener("click", () => {
        const open = elements.notes.hidden;
        setNotesOpen(open);
        if (open) {
            elements.notes.focus();
        }
    });

}

function setNotesOpen(open) {

    elements.notes.hidden = !open;

    const hasNotes = elements.notes.value.trim() !== "";
    elements.notesToggle.textContent = open ? "− Notes" : (hasNotes ? "Notes ✓" : "+ Notes");

}

function saveEntryField(field) {

    return queueSave(async () => {

        const element = FIELD_ELEMENTS[field];
        const value = field === "notes" ? element.value : element.value.trim();

        if (field === "notes" && !value) {
            setNotesOpen(false);
        }

        if (!activeRecordId || value === savedFieldValues[field]) {
            return;
        }

        await editRecord(activeRecordId, { [field]: value }, "entry");
        savedFieldValues[field] = value;

        renderSummary();

        if (field !== "notes") {
            await refreshPlaceChips();
        }

    });

}

async function refreshPlaceChips() {

    const places = await getPlaceSuggestions();

    fillPlaceDatalist(elements.placeList, places);

    renderPlaceChips(elements.fromChips, places, elements.from.value, place => pickPlace("origin", place));
    renderPlaceChips(elements.toChips, places, elements.to.value, place => pickPlace("destination", place));

}

async function pickPlace(field, place) {

    FIELD_ELEMENTS[field].value = place;
    entryTouched = true;

    await saveEntryField(field);
    await refreshPlaceChips();
    renderSummary();

}


/* ========================================
   SUMMARY (scroll down)
======================================== */

function summaryRow(label, value, className = "") {
    return `<div class="summary-row"><span>${escapeHTML(label)}</span><strong class="${className}">${escapeHTML(value)}</strong></div>`;
}

function renderSummary() {

    const typed = elements.mileage.value.trim();
    const distance = currentDistance();
    const status = previousRecord ? statusFromDistance(distance) : "departed";
    const from = elements.from.value.trim();
    const to = elements.to.value.trim();
    const notes = elements.notes.value.trim();

    const when = activeTimestamp || entryStartedAt || Date.now();
    const elapsed = previousRecord ? Math.max(0, Math.floor((when - previousRecord.timestamp) / 60000)) : null;

    let state = "Not saved yet";

    if (activeRecordId) {
        state = mileageDirty ? `${activeRecordId} · changes not saved` : `${activeRecordId} · saved`;
    }

    let html = `
        <div class="summary-block">
            <div class="summary-head"><span>THIS READING</span><span>${escapeHTML(state)}</span></div>
            ${summaryRow("Odometer", typed ? formatKm(Number(typed)) : "—")}
            ${summaryRow("Time", formatDisplayDateTime(when) + (activeTimestamp ? "" : " (now)"))}
            ${summaryRow("From", from ? `${from} (${status === "check" ? "?" : status})` : "—", from === PLACE_LATER ? "later" : "")}
            ${summaryRow("To", to || "—", to === PLACE_LATER ? "later" : "")}`;

    if (previousRecord) {

        let since = "—";

        if (distance !== null && distance > 0) {
            since = `+${formatKm(distance)} in ${formatDuration(elapsed)}`;
        } else if (distance === 0) {
            since = `0 km · parked ${formatDuration(elapsed)}`;
        } else if (distance !== null) {
            since = "Lower than the last reading";
        }

        html += summaryRow("Since last", since);

    }

    if (notes) {
        html += summaryRow("Notes", notes);
    }

    html += `<div id="summaryPhoto" class="summary-photo"></div></div>`;

    if (previousRecord) {

        const route = previousRecord.destination
            ? `${previousRecord.origin || "?"} → ${previousRecord.destination}`
            : (previousRecord.origin ? `at ${previousRecord.origin}` : "—");

        html += `
            <div class="summary-block">
                <div class="summary-head"><span>LAST READING</span><span>${escapeHTML(previousRecord.id)}</span></div>
                ${summaryRow("Odometer", formatKm(previousRecord.mileage))}
                ${summaryRow("Time", formatDisplayDateTime(previousRecord.timestamp))}
                ${summaryRow("Place", route)}
            </div>`;

    }

    elements.summary.innerHTML = html;

    if (entryPhotoBlob && entryPhotoUrl) {
        const image = document.createElement("img");
        image.src = entryPhotoUrl;
        image.alt = "Odometer photo";
        image.addEventListener("click", () => openLightbox(entryPhotoBlob));
        document.getElementById("summaryPhoto").appendChild(image);
    }

}


/* ========================================
   COMING BACK TO LOG FROM ANOTHER SCREEN
   Picks up changes made in History or Settings.
======================================== */

async function syncEntryScreen() {

    await saveQueue;

    appSettings = await getAllSettings();

    if (!activeRecordId) {
        if (!entryTouched) {
            await prepareNewEntry();
        } else {
            renderMileageDisplay();
            await refreshPlaceChips();
        }
        return;
    }

    const record = await getRecord(activeRecordId);

    if (!record) {
        await prepareNewEntry();
        return;
    }

    previousRecord = await getRecordBefore(record.id);
    activeTimestamp = record.timestamp;

    savedMileageText = String(record.mileage);

    if (!mileageDirty) {
        elements.mileage.value = savedMileageText;
    }

    elements.from.value = record.origin;
    elements.to.value = record.destination;
    elements.notes.value = record.notes;
    savedFieldValues = { origin: record.origin, destination: record.destination, notes: record.notes };

    if (!record.photoId) {
        clearEntryPhoto();
    }

    setNotesOpen(false);
    renderHeader();
    renderMileageDisplay();
    await refreshPlaceChips();
    updateLive();
    renderSummary();

}


/* ========================================
   NAVIGATION
======================================== */

function initialiseNavigation() {

    document.querySelectorAll(".bottom-navigation [data-screen]").forEach(button => {
        button.addEventListener("click", () => {
            if (document.activeElement && document.activeElement.blur) {
                document.activeElement.blur();
            }
            showScreen(button.dataset.screen);
        });
    });

    elements.refreshButton.addEventListener("click", async () => {
        if (document.activeElement && document.activeElement.blur) {
            document.activeElement.blur();
        }
        await saveQueue;
        if (currentScreen !== "log") {
            showScreen("log");
        }
        elements.refreshButton.classList.add("spin");
        setTimeout(() => elements.refreshButton.classList.remove("spin"), 500);
        await prepareNewEntry();
        window.scrollTo(0, 0);
    });

    elements.lastReading.addEventListener("click", () => {
        showScreen(previousRecord ? "history" : "settings");
    });

    document.getElementById("lightbox").addEventListener("click", closeLightbox);

    onScreenOpen("log", syncEntryScreen);

}


document.addEventListener("DOMContentLoaded", startApplication);
