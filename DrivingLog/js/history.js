/* ========================================
   DrivingLog
   History: every reading, its details, editing
   after the fact, and the full change log.
======================================== */

let detailRecordId = null;
let detailPhotoUrl = null;

const FIELD_LABELS = {
    mileage: "Odometer",
    timestamp: "Date & time",
    origin: "From",
    destination: "To",
    notes: "Notes",
    photo: "Photo"
};

const SOURCE_LABELS = {
    created: "Reading saved",
    entry: "Filled in during capture",
    edit: "Edited later",
    auto: "Updated automatically",
    restore: "Restored from backup"
};


/* ========================================
   SET UP
======================================== */

function initialiseHistory() {
    onScreenOpen("history", () => {
        closeRecordDetail();
        refreshHistory();
    });
}

function historyDetailOpen() {
    return !document.getElementById("historyDetail").hidden;
}


/* ========================================
   LIST
======================================== */

// "Shop (arrived)", "Shop (departed) → Home"; X in its own colour.

function placeHTML(name) {

    if (name === PLACE_LATER) {
        return `<span class="later">X</span>`;
    }

    return escapeHTML(name || "?");

}

function routeHTML(record, calc) {

    const status = statusFromDistance(calc ? calc.distance : null);
    const tag = status === "check"
        ? ""
        : ` <span class="status-${status}">(${status})</span>`;

    if (!record.origin && !record.destination) {
        return `<span class="muted">No place filled in</span>`;
    }

    let html = `${placeHTML(record.origin)}${tag}`;

    if (record.destination) {
        html += ` → ${placeHTML(record.destination)}`;
    }

    return html;

}

async function refreshHistory() {

    const sorted = await getSortedRecords();
    const calculations = calculateAll(sorted);
    const list = document.getElementById("historyList");

    document.getElementById("historyCount").textContent =
        `${sorted.length} READING${sorted.length === 1 ? "" : "S"}`;

    list.innerHTML = "";

    if (!sorted.length) {
        list.innerHTML = `
            <div class="history-empty">
                <p>No readings yet.</p>
                <span>Your readings will appear here.</span>
            </div>`;
        return;
    }

    // Group by day, newest day first.

    const days = new Map();

    for (const record of [...sorted].reverse()) {
        const key = getLocalDateTime(record.timestamp).date;
        if (!days.has(key)) {
            days.set(key, []);
        }
        days.get(key).push(record);
    }

    for (const records of days.values()) {

        let dayKm = 0;
        let dayDrivingMinutes = 0;

        for (const record of records) {
            const calc = calculations.get(record.id);
            if (calc && calc.kind === "drive") {
                dayKm += calc.distance;
                dayDrivingMinutes += calc.elapsedMinutes || 0;
            }
        }

        const heading = document.createElement("div");
        heading.className = "day-heading";
        heading.innerHTML = `
            <span>${escapeHTML(formatDayHeading(records[0].timestamp))}</span>
            <span>${dayKm ? `${escapeHTML(formatKm(dayKm))} · ${escapeHTML(formatDuration(dayDrivingMinutes))}` : ""}</span>`;
        list.appendChild(heading);

        for (const record of records) {
            list.appendChild(createHistoryCard(record, calculations.get(record.id)));
        }

    }

}

function createHistoryCard(record, calc) {

    const card = document.createElement("button");
    card.type = "button";
    card.className = "history-card";

    const summary = describeCalculation(calc);
    const edits = normaliseHistory(record.history).filter(entry => entry.source === "edit").length;

    if (calc && calc.kind === "error") {
        card.classList.add("has-error");
    }

    if (hasPlaceLater(record)) {
        card.classList.add("has-later");
    }

    card.innerHTML = `
        <div class="history-card-header">
            <span class="history-time">${escapeHTML(formatTime(record.timestamp))}</span>
            <span class="history-route">${routeHTML(record, calc)}</span>
            <span class="history-mileage">${escapeHTML(record.mileage.toLocaleString("en-ZA"))}</span>
        </div>
        <div class="history-card-footer">
            <span class="kind-${calc ? calc.kind : "first"}">${escapeHTML(summary.distance)}</span>
            <span>${escapeHTML(summary.time)}</span>
            <span class="history-icons">${record.photoId ? "📷" : ""}${record.notes ? " 📝" : ""}${edits ? ` ✎${edits}` : ""}</span>
        </div>`;

    card.addEventListener("click", () => openRecordDetail(record.id));

    return card;

}


/* ========================================
   DETAIL
======================================== */

function closeRecordDetail() {

    detailRecordId = null;

    if (detailPhotoUrl) {
        URL.revokeObjectURL(detailPhotoUrl);
        detailPhotoUrl = null;
    }

    document.getElementById("historyDetail").hidden = true;
    document.getElementById("historyList").hidden = false;

}

async function openRecordDetail(recordId) {

    const record = await getRecord(recordId);

    if (!record) {
        return;
    }

    detailRecordId = recordId;

    const calc = await getRecordCalculations(recordId);
    const summary = describeCalculation(calc);
    const detail = document.getElementById("historyDetail");
    const list = document.getElementById("historyList");

    list.hidden = true;
    detail.hidden = false;
    window.scrollTo(0, 0);

    detail.innerHTML = `
        <div class="detail-header">
            <button type="button" class="back-button" id="detailBackButton">← HISTORY</button>
            <span class="muted small">${escapeHTML(record.id)}</span>
        </div>

        <div class="detail-mileage">
            <span>ODOMETER</span>
            <strong>${escapeHTML(formatKm(record.mileage))}</strong>
        </div>

        <div class="detail-rows">
            ${detailRow("When", formatDisplayDateTime(record.timestamp))}
            ${detailRow("From", record.origin ? `${record.origin} (${statusFromDistance(calc ? calc.distance : null)})` : "—")}
            ${detailRow("To", record.destination || "—")}
            ${detailRow("Distance", summary.distance)}
            ${detailRow("Time", summary.time)}
        </div>

        <div class="detail-notes">
            <span>NOTES</span>
            <p>${escapeHTML(record.notes || "No notes")}</p>
        </div>

        <div id="detailPhoto" class="detail-photo"></div>

        <div class="button-stack">
            <button type="button" class="primary-button" id="editRecordButton">EDIT READING</button>
            <button type="button" id="photoRecordButton">${record.photoId ? "REPLACE PHOTO" : "ADD PHOTO"}</button>
            ${record.photoId ? `<button type="button" id="removePhotoButton">REMOVE PHOTO</button>` : ""}
        </div>

        <h3 class="section-title">CHANGE LOG</h3>
        <div class="change-log">${renderChangeLog(record)}</div>

        <div class="button-stack danger-zone">
            <button type="button" class="delete-button" id="deleteRecordButton">DELETE READING</button>
        </div>`;

    document.getElementById("detailBackButton").addEventListener("click", () => {
        closeRecordDetail();
        refreshHistory();
    });

    document.getElementById("editRecordButton").addEventListener("click", () => showEditForm(record));

    document.getElementById("photoRecordButton").addEventListener("click", () => replaceRecordPhoto(record.id));

    const removeButton = document.getElementById("removePhotoButton");
    if (removeButton) {
        removeButton.addEventListener("click", async () => {
            if (!confirm("Remove the photo from this reading?")) {
                return;
            }
            await detachPhotoFromRecord(record.id, "edit");
            showToast("Photo removed");
            openRecordDetail(record.id);
        });
    }

    document.getElementById("deleteRecordButton").addEventListener("click", () => deleteHistoryRecord(record.id));

    if (record.photoId) {

        const photo = await getPhoto(record.id);

        if (photo && photo.blob && detailRecordId === record.id) {

            if (detailPhotoUrl) {
                URL.revokeObjectURL(detailPhotoUrl);
            }

            detailPhotoUrl = URL.createObjectURL(photo.blob);

            const image = document.createElement("img");
            image.src = detailPhotoUrl;
            image.alt = "Odometer photo";
            image.addEventListener("click", () => openLightbox(photo.blob));

            document.getElementById("detailPhoto").appendChild(image);

        }

    }

}

function detailRow(label, value) {
    return `<div class="detail-row"><span>${escapeHTML(label)}</span><strong>${escapeHTML(value)}</strong></div>`;
}


/* ========================================
   CHANGE LOG
======================================== */

function formatChangeValue(field, value) {

    if (value === null || value === undefined || value === "") {
        return "(blank)";
    }

    if (field === "mileage") {
        return formatKm(value);
    }

    if (field === "timestamp") {
        return formatDisplayDateTime(value);
    }

    return `“${value}”`;

}

function describeChange(change) {

    if (change.field === "photo") {
        return `Photo ${change.to}`;
    }

    const label = FIELD_LABELS[change.field] || change.field;

    if (change.from === null && change.field === "mileage") {
        return `${label}: ${formatChangeValue(change.field, change.to)}`;
    }

    return `${label}: ${formatChangeValue(change.field, change.from)} → ${formatChangeValue(change.field, change.to)}`;

}

function renderChangeLog(record) {

    const entries = normaliseHistory(record.history);

    if (!entries.length) {
        return `<p class="muted small">Created ${escapeHTML(formatDisplayDateTime(record.created))}. No changes since.</p>`;
    }

    // Older records from version 1 have no "created" entry.
    const hasCreated = entries.some(entry => entry.source === "created");

    const rows = [...entries].reverse().map(entry => {

        const changes = entry.changes && entry.changes.length
            ? entry.changes.map(change => `<li>${escapeHTML(describeChange(change))}</li>`).join("")
            : `<li class="muted">Details not recorded (saved by version 1)</li>`;

        return `
            <div class="change-entry source-${escapeHTML(entry.source)}">
                <div class="change-head">
                    <span>${escapeHTML(SOURCE_LABELS[entry.source] || entry.source)}</span>
                    <span>${escapeHTML(formatDisplayDateTime(entry.at))}</span>
                </div>
                <ul>${changes}</ul>
            </div>`;

    });

    if (!hasCreated) {
        rows.push(`
            <div class="change-entry source-created">
                <div class="change-head">
                    <span>Reading saved</span>
                    <span>${escapeHTML(formatDisplayDateTime(record.created))}</span>
                </div>
            </div>`);
    }

    return rows.join("");

}


/* ========================================
   EDIT FORM
======================================== */

async function showEditForm(record) {

    const detail = document.getElementById("historyDetail");
    const places = await getPlaceSuggestions();
    const originalDateValue = toDateTimeInputValue(record.timestamp);

    detail.innerHTML = `
        <div class="detail-header">
            <button type="button" class="back-button" id="editCancelTop">← CANCEL</button>
            <span class="muted small">EDITING ${escapeHTML(record.id)}</span>
        </div>

        <div class="edit-form">

            <label>ODOMETER · KM
                <input type="text" id="editMileage" inputmode="numeric" pattern="[0-9]*" value="${escapeHTML(record.mileage)}">
            </label>

            <label>DATE &amp; TIME
                <input type="datetime-local" id="editTimestamp" value="${escapeHTML(originalDateValue)}">
            </label>

            <label>FROM
                <input type="text" id="editOrigin" list="editPlaceList" autocomplete="off" value="${escapeHTML(record.origin)}">
            </label>

            <label>TO
                <input type="text" id="editDestination" list="editPlaceList" autocomplete="off" value="${escapeHTML(record.destination)}">
            </label>

            <datalist id="editPlaceList">${places.map(place => `<option value="${escapeHTML(place)}">`).join("")}</datalist>

            <label>NOTES
                <textarea id="editNotes" rows="3">${escapeHTML(record.notes)}</textarea>
            </label>

            <p class="muted small">Changing "To" also updates the "From" of the readings that followed from that place.</p>

            <div class="button-stack">
                <button type="button" class="primary-button" id="editSaveButton">SAVE CHANGES</button>
                <button type="button" id="editCancelButton">CANCEL</button>
            </div>

        </div>`;

    const cancel = () => openRecordDetail(record.id);

    document.getElementById("editCancelTop").addEventListener("click", cancel);
    document.getElementById("editCancelButton").addEventListener("click", cancel);

    document.getElementById("editSaveButton").addEventListener("click", async () => {

        const mileageText = document.getElementById("editMileage").value.trim();
        const dateValue = document.getElementById("editTimestamp").value;

        const changes = {
            mileage: mileageText,
            origin: document.getElementById("editOrigin").value,
            destination: document.getElementById("editDestination").value,
            notes: document.getElementById("editNotes").value
        };

        // Only touch the time if it was actually changed, so the
        // original seconds are not lost.
        if (dateValue !== originalDateValue) {
            const timestamp = fromDateTimeInputValue(dateValue);
            if (!timestamp) {
                showToast("Please enter a valid date and time.", true);
                return;
            }
            changes.timestamp = timestamp;
        }

        if (!/^\d+$/.test(mileageText)) {
            showToast("The odometer must be a whole number.", true);
            return;
        }

        try {
            await editRecord(record.id, changes, "edit");
            showToast("Changes saved");
            openRecordDetail(record.id);
        } catch (error) {
            showToast(error.message || "Unable to save changes.", true);
        }

    });

}


/* ========================================
   PHOTO FROM HISTORY
======================================== */

async function replaceRecordPhoto(recordId) {

    const file = await takePhoto();

    if (!file) {
        return;
    }

    try {
        const blob = await compressImage(file);
        await attachPhotoToRecord(recordId, blob, "edit");
        showToast("Photo saved");
        openRecordDetail(recordId);
    } catch (error) {
        console.error(error);
        showToast("Unable to save the photo.", true);
    }

}


/* ========================================
   DELETE
======================================== */

async function deleteHistoryRecord(recordId) {

    if (!confirm("Delete this reading and its photo for good?\n\nThis can't be undone (unless it is in a backup).")) {
        return;
    }

    try {
        await removeRecord(recordId);
        showToast("Reading deleted");
        closeRecordDetail();
        await refreshHistory();
    } catch (error) {
        console.error("Record deletion failed:", error);
        showToast("Unable to delete the reading.", true);
    }

}
