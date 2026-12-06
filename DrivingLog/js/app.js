/* ========================================
   DrivingLog
   Main Application (the LOG screen)

   Capture flow:
     1. Tap PHOTO (optional) - held until the reading saves
     2. Type the odometer    - saves when you leave the field
                               or press Done on the keyboard
     3. Tap or type From / To / Notes - each saves as you go
     4. NEXT READING, or just close the app: coming back
        after a while starts a fresh reading by itself
======================================== */

// Keep this in step with CACHE_VERSION in sw.js.
const APP_VERSION = "2.0.0";

const BACKUP_REMINDER_DAYS = 14;


/* ========================================
   STATE
======================================== */

let activeRecordId = null;       // the reading being captured, once saved
let activeTimestamp = null;
let previousRecord = null;       // the reading before it
let entryStartedAt = null;       // first photo or keystroke
let entryTouched = false;        // anything typed at all
let mileageDirty = false;
let overrideLowMileage = false;
let savedMileageValue = "";
let mileagePrefill = "";
let savedFieldValues = { origin: "", destination: "", notes: "" };
let liveTimer = null;
let saveQueue = Promise.resolve();
let appSettings = null;


/* ========================================
   DOM REFERENCES
======================================== */

const elements = {
    mileage: document.getElementById("mileageInput"),
    from: document.getElementById("fromInput"),
    to: document.getElementById("toInput"),
    notes: document.getElementById("notesInput"),
    fromChips: document.getElementById("fromChips"),
    toChips: document.getElementById("toChips"),
    placeList: document.getElementById("placeList"),
    lastReadingText: document.getElementById("lastReadingText"),
    liveLine: document.getElementById("liveLine"),
    timestamp: document.getElementById("timestampDisplay"),
    saveStatus: document.getElementById("saveStatus"),
    storageStatus: document.getElementById("storageStatus"),
    nextButton: document.getElementById("nextReadingButton"),
    warning: document.getElementById("mileageWarning"),
    warningText: document.getElementById("mileageWarningText"),
    suggestButton: document.getElementById("mileageSuggestButton"),
    overrideButton: document.getElementById("mileageOverrideButton")
};

const FIELD_ELEMENTS = {
    origin: elements.from,
    destination: elements.to,
    notes: elements.notes
};


/* ========================================
   SAVE QUEUE
   Saves run one after another so a quick tap on a
   chip can never race the odometer save.
======================================== */

function queueSave(task) {

    saveQueue = saveQueue
        .then(task)
        .catch(error => {
            console.error("Save failed:", error);
            setSaveStatus("Save failed", true);
            showToast(error.message || "Save failed", true);
        });

    return saveQueue;

}


/* ========================================
   STARTUP
======================================== */

async function startApplication() {

    try {

        setSaveStatus("Loading…");

        if (!(await initialiseDatabase())) {
            throw new Error("Database initialisation failed.");
        }

        if ("serviceWorker" in navigator) {
            navigator.serviceWorker.register("./sw.js").catch(error => {
                console.error("Service worker registration failed:", error);
            });
        }

        appSettings = await getAllSettings();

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

        await refreshStatusPill();

        document.addEventListener("visibilitychange", handleVisibilityChange);

    } catch (error) {

        console.error("DrivingLog startup error:", error);
        elements.storageStatus.textContent = "ERROR";
        setSaveStatus("Startup error", true);

    }

}


/* ========================================
   PREPARE A NEW READING
======================================== */

async function prepareNewEntry() {

    activeRecordId = null;
    activeTimestamp = null;
    entryStartedAt = null;
    entryTouched = false;
    mileageDirty = false;
    overrideLowMileage = false;
    pendingPhotoBlob = null;

    appSettings = await getAllSettings();
    previousRecord = await getLatestRecord();

    hideMileageWarning();
    clearEntryPhoto();
    setPhotoStatus("");

    // Odometer: pre-fill the leading digits of the last reading.

    let prefill = "";
    const drop = Number(appSettings.prefillDropDigits) || 0;

    if (previousRecord && drop > 0) {
        const last = String(previousRecord.mileage);
        prefill = last.length > drop ? last.slice(0, -drop) : "";
    }

    elements.mileage.value = prefill;
    mileagePrefill = prefill;
    savedMileageValue = "";

    // From: where the car is now.

    elements.from.value = previousRecord
        ? locationAfter(previousRecord)
        : (appSettings.homePlace || "");

    elements.to.value = "";
    elements.notes.value = "";

    savedFieldValues = { origin: "", destination: "", notes: "" };

    renderLastReading();

    elements.nextButton.disabled = true;
    setSaveStatus("Ready");

    await refreshPlaceChips();

    updateLive();
    startLiveTimer();

}

function renderLastReading() {

    if (!previousRecord) {
        elements.lastReadingText.textContent = "None yet. This is your first reading.";
        return;
    }

    const where = locationAfter(previousRecord);

    elements.lastReadingText.textContent =
        `${formatKm(previousRecord.mileage)} · ${formatDisplayDateTime(previousRecord.timestamp)}` +
        (where ? ` · ${where}` : "");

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
    updateLive();

}


/* ========================================
   LIVE DISTANCE / TIME LINE
======================================== */

function updateLive() {

    const referenceTime = activeTimestamp || Date.now();

    elements.timestamp.textContent = activeTimestamp
        ? formatDisplayDateTime(activeTimestamp)
        : `${formatDisplayDateTime(referenceTime)} (now)`;

    const line = elements.liveLine;
    line.className = "live-line";

    if (!previousRecord) {
        line.textContent = "First reading";
        return;
    }

    const elapsed = Math.max(0, Math.floor((referenceTime - previousRecord.timestamp) / 60000));
    const typed = elements.mileage.value.trim();
    const where = locationAfter(previousRecord);

    if (typed.length < String(previousRecord.mileage).length) {
        line.textContent = `${formatDuration(elapsed)} since the last reading`;
        return;
    }

    const distance = Number(typed) - previousRecord.mileage;

    if (distance === 0) {
        line.textContent = `Parked ${formatDuration(elapsed)}${where ? " at " + where : ""}`;
        line.classList.add("parked");
    } else if (distance > 0) {
        line.textContent = `+${formatKm(distance)} · ${formatDuration(elapsed)} driving`;
        line.classList.add("driving");
    } else {
        line.textContent = `${formatKm(Math.abs(distance))} lower than the last reading`;
        line.classList.add("warn");
    }

}

function startLiveTimer() {

    clearInterval(liveTimer);
    liveTimer = setInterval(updateLive, 20000);

}


/* ========================================
   ODOMETER INPUT
======================================== */

function initialiseMileageInput() {

    const input = elements.mileage;

    // Until you start typing, always put the cursor after the
    // pre-filled digits, wherever on the number you tapped.
    const cursorToEnd = () => {
        if (!mileageDirty && !activeRecordId && input.value === mileagePrefill) {
            const end = input.value.length;
            input.setSelectionRange(end, end);
        }
    };

    input.addEventListener("focus", () => {
        cursorToEnd();
        setTimeout(cursorToEnd, 0);
    });

    input.addEventListener("click", cursorToEnd);
    input.addEventListener("pointerup", () => setTimeout(cursorToEnd, 0));
    input.addEventListener("keydown", event => {
        if (/^\d$/.test(event.key)) {
            cursorToEnd();
        }
    });

    input.addEventListener("input", () => {

        const digits = input.value.replace(/\D/g, "");

        if (digits !== input.value) {
            input.value = digits;
        }

        mileageDirty = true;
        overrideLowMileage = false;
        hideMileageWarning();
        markEntryStarted();
        updateLive();

    });

    input.addEventListener("keydown", event => {
        if (event.key === "Enter") {
            event.preventDefault();
            input.blur();
        }
    });

    input.addEventListener("blur", () => commitMileage());

    elements.suggestButton.addEventListener("click", () => {
        input.value = elements.suggestButton.dataset.value;
        mileageDirty = true;
        hideMileageWarning();
        updateLive();
        commitMileage();
    });

    elements.overrideButton.addEventListener("click", () => {
        overrideLowMileage = true;
        mileageDirty = true;
        hideMileageWarning();
        commitMileage();
    });

}

function commitMileage() {

    return queueSave(async () => {

        if (!mileageDirty) {
            return;
        }

        const raw = elements.mileage.value.trim();

        if (raw === "") {

            if (activeRecordId) {
                elements.mileage.value = savedMileageValue;
                mileageDirty = false;
                updateLive();
                showToast("The odometer reading can't be empty.", true);
            }

            return;

        }

        const mileage = Number(raw);

        if (previousRecord && mileage < previousRecord.mileage && !overrideLowMileage) {
            showMileageWarning(mileage);
            return;
        }

        mileageDirty = false;
        setSaveStatus("Saving…");

        if (activeRecordId) {

            await editRecord(activeRecordId, { mileage: mileage }, "entry");

        } else {

            const record = await createRecord({
                mileage: mileage,
                timestamp: entryStartedAt || Date.now(),
                origin: elements.from.value,
                destination: elements.to.value,
                notes: elements.notes.value
            });

            activeRecordId = record.id;
            activeTimestamp = record.timestamp;

            savedFieldValues = {
                origin: record.origin,
                destination: record.destination,
                notes: record.notes
            };

            if (pendingPhotoBlob) {
                await attachPhotoToRecord(record.id, pendingPhotoBlob, "entry");
                pendingPhotoBlob = null;
                setPhotoStatus("Photo saved");
            }

            elements.nextButton.disabled = false;
            await refreshStatusPill();

        }

        savedMileageValue = raw;
        updateLive();
        setSaveStatus("Saved ✓");

    });

}


/* ========================================
   LOWER-THAN-BEFORE WARNING
   With 3 digits pre-filled, 123 9|80 -> 124 0|10
   means the pre-fill is one thousand short.
======================================== */

function showMileageWarning(mileage) {

    const previous = previousRecord.mileage;
    const drop = Number(appSettings.prefillDropDigits) || 0;
    const step = drop > 0 ? 10 ** drop : 0;
    const suggestion = mileage + step;

    elements.warningText.textContent =
        `${formatKm(mileage)} is lower than the last reading (${formatKm(previous)}). Not saved yet.`;

    if (step && suggestion >= previous && suggestion - previous < step) {
        elements.suggestButton.textContent = `Use ${formatKm(suggestion)}`;
        elements.suggestButton.dataset.value = String(suggestion);
        elements.suggestButton.hidden = false;
    } else {
        elements.suggestButton.hidden = true;
    }

    elements.warning.hidden = false;
    setSaveStatus("Check the odometer", true);

}

function hideMileageWarning() {
    elements.warning.hidden = true;
}


/* ========================================
   FROM / TO / NOTES
======================================== */

function initialiseFieldSaving() {

    for (const [field, element] of Object.entries(FIELD_ELEMENTS)) {

        element.addEventListener("input", () => {
            entryTouched = true;
            if (!activeRecordId) {
                setSaveStatus("Enter the odometer to save");
            }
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

}

function saveEntryField(field) {

    return queueSave(async () => {

        const element = FIELD_ELEMENTS[field];
        const value = field === "notes" ? element.value : element.value.trim();

        if (!activeRecordId) {
            // Kept in the form and saved with the odometer reading.
            return;
        }

        if (value === savedFieldValues[field]) {
            return;
        }

        setSaveStatus("Saving…");

        await editRecord(activeRecordId, { [field]: value }, "entry");

        savedFieldValues[field] = value;
        setSaveStatus("Saved ✓");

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

    const element = FIELD_ELEMENTS[field];

    element.value = place;
    entryTouched = true;

    if (!activeRecordId) {
        setSaveStatus("Enter the odometer to save");
    }

    await saveEntryField(field);
    await refreshPlaceChips();

}


/* ========================================
   NEXT READING
======================================== */

async function startNextReading() {

    if (document.activeElement && document.activeElement.blur) {
        document.activeElement.blur();
    }

    await saveQueue;
    await prepareNewEntry();

    showToast("Ready for the next reading");

}

async function handleVisibilityChange() {

    if (document.visibilityState !== "visible") {
        return;
    }

    await saveQueue;

    const minutes = Number(appSettings.newEntryAfterMinutes) || 0;

    if (activeRecordId && minutes > 0) {

        const record = await getRecord(activeRecordId);
        const lastActivity = record ? record.modified : 0;

        if (Date.now() - lastActivity > minutes * 60000) {
            await prepareNewEntry();
            if (currentScreen !== "log") {
                showScreen("log");
            }
            return;
        }

    }

    if (!activeRecordId && !entryTouched) {
        await prepareNewEntry();
    }

    updateLive();

}

// Coming back to LOG from another screen: pick up any
// changes made in History, Backup or Settings.

async function syncEntryScreen() {

    await saveQueue;

    if (!activeRecordId) {
        if (!entryTouched) {
            await prepareNewEntry();
        } else {
            appSettings = await getAllSettings();
            await refreshPlaceChips();
        }
        return;
    }

    const record = await getRecord(activeRecordId);

    if (!record) {
        await prepareNewEntry();
        return;
    }

    appSettings = await getAllSettings();
    previousRecord = await getRecordBefore(record.id);
    activeTimestamp = record.timestamp;

    elements.mileage.value = String(record.mileage);
    savedMileageValue = String(record.mileage);
    elements.from.value = record.origin;
    elements.to.value = record.destination;
    elements.notes.value = record.notes;
    savedFieldValues = { origin: record.origin, destination: record.destination, notes: record.notes };

    if (!record.photoId) {
        clearEntryPhoto();
        setPhotoStatus("");
    }

    renderLastReading();
    await refreshPlaceChips();
    updateLive();

}


/* ========================================
   STATUS
======================================== */

function setSaveStatus(message, isError = false) {
    elements.saveStatus.textContent = message;
    elements.saveStatus.classList.toggle("error", isError);
}

async function refreshStatusPill() {

    const settings = await getAllSettings();
    const count = (await getAllRecords()).length;
    const pill = elements.storageStatus;

    const last = settings.lastBackup;
    const due = count > 0 && (!last || Date.now() - last > BACKUP_REMINDER_DAYS * 86400000);

    pill.textContent = due ? "BACKUP DUE" : "LOCAL";
    pill.classList.toggle("due", due);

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

    elements.nextButton.addEventListener("click", startNextReading);

    elements.storageStatus.addEventListener("click", () => showScreen("backup"));

    document.getElementById("lightbox").addEventListener("click", closeLightbox);

    onScreenOpen("log", syncEntryScreen);

}


document.addEventListener("DOMContentLoaded", startApplication);
