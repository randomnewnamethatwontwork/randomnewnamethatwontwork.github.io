/* ========================================
   DrivingLog
   Backup and Restore
======================================== */

const BACKUP_VERSION = 2;
const BACKUP_APP_NAME = "DrivingLog";


/* ========================================
   SET UP
======================================== */

function initialiseBackup() {

    onScreenOpen("backup", refreshBackupScreen);

    document.getElementById("exportZipButton").addEventListener("click", () => runBackupAction(async () => {
        const file = await buildFullBackupFile();
        downloadFile(file, file.name);
        await markBackupMade();
        showToast("Backup saved to Downloads");
    }));

    document.getElementById("exportJsonButton").addEventListener("click", () => runBackupAction(async () => {
        const file = await buildJsonBackupFile();
        downloadFile(file, file.name);
        await markBackupMade();
        showToast("Data saved to Downloads");
    }));

    document.getElementById("exportCsvButton").addEventListener("click", () => runBackupAction(async () => {
        const file = await buildCsvFile();
        downloadFile(file, file.name);
        showToast("Spreadsheet saved to Downloads");
    }));

    const shareButton = document.getElementById("shareZipButton");

    if (navigator.canShare) {
        try {
            const probe = new File(["x"], "probe.zip", { type: "application/zip" });
            shareButton.hidden = !navigator.canShare({ files: [probe] });
        } catch (error) {
            shareButton.hidden = true;
        }
    }

    shareButton.addEventListener("click", () => runBackupAction(async () => {
        const file = await buildFullBackupFile();
        try {
            await navigator.share({ files: [file], title: file.name });
            await markBackupMade();
        } catch (error) {
            if (error.name !== "AbortError") {
                throw error;
            }
        }
    }));

    document.getElementById("restoreButton").addEventListener("click", () => runBackupAction(restoreFromFile));

}

async function runBackupAction(action) {

    const buttons = document.querySelectorAll("#screen-backup button");
    buttons.forEach(button => { button.disabled = true; });

    try {
        await action();
    } catch (error) {
        console.error("Backup action failed:", error);
        showToast(error.message || "Something went wrong.", true);
    } finally {
        buttons.forEach(button => { button.disabled = false; });
        await refreshBackupScreen();
    }

}

async function markBackupMade() {
    await setSetting("lastBackup", Date.now());
    await refreshStatusPill();
}


/* ========================================
   BACKUP SCREEN SUMMARY
======================================== */

async function refreshBackupScreen() {

    const records = await getSortedRecords();
    const photos = await getAllPhotos();
    const settings = await getAllSettings();

    document.getElementById("backupSummary").textContent =
        `${records.length} READINGS · ${photos.length} PHOTOS`;

    document.getElementById("lastBackupText").textContent = settings.lastBackup
        ? `Last backup: ${formatDisplayDateTime(settings.lastBackup)} (${formatDuration(Math.floor((Date.now() - settings.lastBackup) / 60000))} ago).`
        : "No backup made yet.";

}


/* ========================================
   BUILD BACKUP DATA
======================================== */

async function createBackupData() {

    const settings = await getAllSettings();
    delete settings.lastBackup;

    return {
        app: BACKUP_APP_NAME,
        version: BACKUP_VERSION,
        exported: Date.now(),
        settings: settings,
        records: await getSortedRecords()
    };

}

function backupStamp() {
    const now = getLocalDateTime();
    return `${now.date}_${now.time.replace(":", "")}`;
}

function photoExtension(type) {

    if (type === "image/png") {
        return "png";
    }

    if (type === "image/webp") {
        return "webp";
    }

    return "jpg";

}

async function buildJsonBackupFile() {

    const json = JSON.stringify(await createBackupData(), null, 2);

    return new File([json], `DrivingLog_${backupStamp()}.json`, { type: "application/json" });

}

async function buildFullBackupFile() {

    if (typeof JSZip === "undefined") {
        throw new Error("The zip library did not load.");
    }

    const zip = new JSZip();

    zip.file("drivinglog.json", JSON.stringify(await createBackupData(), null, 2));

    const photoFolder = zip.folder("photos");

    for (const photo of await getAllPhotos()) {
        if (photo.blob) {
            photoFolder.file(`${photo.recordId}.${photoExtension(photo.blob.type)}`, photo.blob);
        }
    }

    // Photos are already compressed, so just store them.
    const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });

    return new File([blob], `DrivingLog_Full_${backupStamp()}.zip`, { type: "application/zip" });

}


/* ========================================
   SPREADSHEET (CSV)
======================================== */

function csvCell(value) {

    const text = value === null || value === undefined ? "" : String(value);

    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;

}

async function buildCsvFile() {

    const records = await getSortedRecords();
    const calculations = calculateAll(records);

    const rows = [[
        "id", "date", "time", "odometer_km", "from", "to",
        "distance_km", "minutes_since_previous", "type", "notes", "photo", "later_edits"
    ]];

    for (const record of records) {

        const calc = calculations.get(record.id);
        const dateTime = getLocalDateTime(record.timestamp);
        const type = { drive: "driving", stationary: "parked", error: "check", first: "first" }[calc.kind];

        rows.push([
            record.id,
            dateTime.date,
            dateTime.time,
            record.mileage,
            record.origin,
            record.destination,
            calc.distance === null ? "" : calc.distance,
            calc.elapsedMinutes === null ? "" : calc.elapsedMinutes,
            type,
            record.notes,
            record.photoId ? "yes" : "",
            normaliseHistory(record.history).filter(entry => entry.source === "edit").length || ""
        ]);

    }

    // Byte-order mark so Excel reads the text as UTF-8.
    const csv = "﻿" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");

    return new File([csv], `DrivingLog_${backupStamp()}.csv`, { type: "text/csv" });

}


/* ========================================
   DOWNLOAD HELPER
======================================== */

function downloadFile(blob, filename) {

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 5000);

}


/* ========================================
   VALIDATE BACKUP DATA
======================================== */

function validateBackupData(data) {

    if (!data || typeof data !== "object") {
        throw new Error("That file is not a DrivingLog backup.");
    }

    if (data.app !== BACKUP_APP_NAME) {
        throw new Error("That file is not a DrivingLog backup.");
    }

    if (data.version !== 1 && data.version !== 2) {
        throw new Error("This backup was made by a newer version of DrivingLog.");
    }

    if (!Array.isArray(data.records)) {
        throw new Error("The backup has no readings in it.");
    }

    const ids = new Set();

    for (const record of data.records) {

        if (!record || typeof record.id !== "string" || !/^\d{8}_\d{3,}$/.test(record.id)) {
            throw new Error("The backup contains a reading with an invalid ID.");
        }

        if (ids.has(record.id)) {
            throw new Error(`Reading ${record.id} appears twice in the backup.`);
        }

        ids.add(record.id);

        if (!Number.isSafeInteger(record.mileage) || record.mileage < 0) {
            throw new Error(`Invalid odometer in reading ${record.id}.`);
        }

        if (!Number.isSafeInteger(record.timestamp) || !Number.isSafeInteger(record.created) || !Number.isSafeInteger(record.modified)) {
            throw new Error(`Invalid dates in reading ${record.id}.`);
        }

        if (!Array.isArray(record.history)) {
            throw new Error(`Invalid change log in reading ${record.id}.`);
        }

    }

    return true;

}


/* ========================================
   RESTORE
======================================== */

function selectBackupFile() {

    return new Promise(resolve => {

        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".json,.zip,application/json,application/zip";
        input.addEventListener("change", () => resolve(input.files[0] || null), { once: true });
        input.click();

    });

}

async function restoreFromFile() {

    const file = await selectBackupFile();

    if (!file) {
        return;
    }

    const mode = document.querySelector('input[name="restoreMode"]:checked').value;

    if (mode === "replace" && !confirm("Replace everything on this phone with the backup?\n\nAll current readings and photos will be deleted first.")) {
        return;
    }

    const isZip = /\.zip$/i.test(file.name) || file.type === "application/zip";
    const result = isZip ? await importFullBackup(file, mode) : await importJSON(file, mode);

    let message = `Restored ${result.imported} reading${result.imported === 1 ? "" : "s"}`;

    if (result.skipped) {
        message += `, ${result.skipped} already here`;
    }

    if (result.photosImported) {
        message += `, ${result.photosImported} photo${result.photosImported === 1 ? "" : "s"}`;
    }

    showToast(message);
    await refreshStatusPill();

}

async function restoreRecords(records, mode) {

    if (mode === "replace") {
        await deleteAllRecords();
        await clearAllPhotos();
    }

    const importedIds = new Set();
    let skipped = 0;

    for (const record of records) {

        if (mode === "merge" && await getRecord(record.id)) {
            // Never overwrite a reading already on the phone.
            skipped++;
            continue;
        }

        await updateRecord({ ...record, history: [...record.history] });
        importedIds.add(record.id);

    }

    return { importedIds: importedIds, skipped: skipped };

}

async function restoreSettings(backupSettings, mode) {

    if (!backupSettings || typeof backupSettings !== "object") {
        return;
    }

    if (mode === "replace") {

        for (const [key, value] of Object.entries(backupSettings)) {
            if (key !== "lastBackup" && key in DEFAULT_SETTINGS) {
                await setSetting(key, value);
            }
        }

        return;

    }

    // Merge: just add any places this phone doesn't know yet.

    const current = await getSetting("places");
    const merged = [...current];

    for (const place of backupSettings.places || []) {
        if (!merged.some(existing => existing.toLowerCase() === String(place).toLowerCase())) {
            merged.push(place);
        }
    }

    await setSetting("places", merged);

}

async function importJSON(file, mode) {

    const data = JSON.parse(await file.text());

    validateBackupData(data);

    const result = await restoreRecords(data.records, mode);
    await restoreSettings(data.settings, mode);

    // A data-only backup has no photos: unlink them so the
    // readings don't point at photos that aren't here.
    for (const id of result.importedIds) {
        const record = await getRecord(id);
        if (record.photoId && !(await getPhoto(id))) {
            record.photoId = null;
            await updateRecord(record);
        }
    }

    return { imported: result.importedIds.size, skipped: result.skipped, photosImported: 0 };

}

async function importFullBackup(file, mode) {

    if (typeof JSZip === "undefined") {
        throw new Error("The zip library did not load.");
    }

    const zip = await JSZip.loadAsync(file);
    const jsonFile = zip.file("drivinglog.json");

    if (!jsonFile) {
        throw new Error("No DrivingLog data found in that zip.");
    }

    const data = JSON.parse(await jsonFile.async("text"));

    validateBackupData(data);

    const result = await restoreRecords(data.records, mode);
    await restoreSettings(data.settings, mode);

    let photosImported = 0;

    for (const id of result.importedIds) {

        const photoFile = zip.file(new RegExp(`^photos/${id}\\.(jpg|jpeg|png|webp)$`, "i"))[0];
        const record = await getRecord(id);

        if (!photoFile) {
            if (record.photoId) {
                record.photoId = null;
                await updateRecord(record);
            }
            continue;
        }

        const extension = photoFile.name.split(".").pop().toLowerCase();
        const type = extension === "png" ? "image/png" : extension === "webp" ? "image/webp" : "image/jpeg";
        const raw = await photoFile.async("blob");

        await savePhoto(id, new Blob([raw], { type: type }));

        record.photoId = id;
        await updateRecord(record);

        photosImported++;

    }

    return { imported: result.importedIds.size, skipped: result.skipped, photosImported: photosImported };

}
