/* ========================================
   DrivingLog
   Export and Import

   File names follow the pattern in Settings,
   by default DrivingLog_20261207_084512, so every
   export is a separate file.

   Export file layout (version 3):
     {
       app, version, exported,
       startingMileage,          <- top level, not a reading
       settings: { ... },
       records: [ ... ]
     }
======================================== */

const BACKUP_VERSION = 3;
const BACKUP_APP_NAME = "DrivingLog";
const DEFAULT_EXPORT_PATTERN = "DrivingLog_{yyyy}{MM}{dd}_{HH}{mm}{ss}";

let importCandidate = null;      // { file, data, zip, photoCount }


/* ========================================
   SET UP
======================================== */

function initialiseBackup() {

    onScreenOpen("backup", () => {
        hideImportPanel();
        refreshBackupScreen();
    });

    document.getElementById("exportZipButton").addEventListener("click", () => runBackupAction(async () => {
        const name = await exportFullFile();
        showToast(`Exported ${name}`);
    }));

    document.getElementById("exportJsonButton").addEventListener("click", () => runBackupAction(async () => {
        const name = await exportDataFile();
        showToast(`Exported ${name}`);
    }));

    document.getElementById("exportCsvButton").addEventListener("click", () => runBackupAction(async () => {
        const name = await exportCsvFile();
        showToast(`Exported ${name}`);
    }));

    document.getElementById("importPickButton").addEventListener("click", () => runBackupAction(pickImportFile));
    document.getElementById("importConfirmButton").addEventListener("click", () => runBackupAction(confirmImport));
    document.getElementById("importCancelButton").addEventListener("click", hideImportPanel);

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


/* ========================================
   BACKUP SCREEN SUMMARY
======================================== */

async function refreshBackupScreen() {

    const records = await getAllRecords();
    const photos = await getAllPhotos();
    const settings = await getAllSettings();

    document.getElementById("backupSummary").textContent =
        `${records.length} READINGS · ${photos.length} PHOTOS`;

    const last = settings.lastExport;

    document.getElementById("lastExportText").textContent = last
        ? `Latest export: ${last.name} (${formatDisplayDateTime(last.at)})`
        : "Nothing exported yet.";

}


/* ========================================
   FILE NAMES
======================================== */

function formatExportName(pattern, timestamp = Date.now()) {

    const d = new Date(timestamp);

    const tokens = {
        yyyy: String(d.getFullYear()),
        yy: String(d.getFullYear()).slice(-2),
        MM: pad2(d.getMonth() + 1),
        dd: pad2(d.getDate()),
        HH: pad2(d.getHours()),
        mm: pad2(d.getMinutes()),
        ss: pad2(d.getSeconds())
    };

    let name = String(pattern || DEFAULT_EXPORT_PATTERN)
        .replace(/\{(yyyy|yy|MM|dd|HH|mm|ss)\}/g, (match, token) => tokens[token]);

    // Characters Android and Windows won't accept in file names.
    name = name.replace(/[\\/:*?"<>|]/g, "-").trim();

    return name || formatExportName(DEFAULT_EXPORT_PATTERN, timestamp);

}

async function exportName(extension, timestamp) {
    return `${formatExportName(await getSetting("exportPattern"), timestamp)}.${extension}`;
}

async function rememberExport(name, at) {
    await setSetting("lastExport", { name: name, at: at });
}


/* ========================================
   BUILD EXPORT DATA
======================================== */

async function createBackupData(exportedAt) {

    const settings = await getAllSettings();

    const startingMileage = settings.startingMileage;

    delete settings.startingMileage;
    for (const key of LOCAL_ONLY_SETTINGS) {
        delete settings[key];
    }

    return {
        app: BACKUP_APP_NAME,
        version: BACKUP_VERSION,
        exported: exportedAt,
        startingMileage: Number.isSafeInteger(startingMileage) ? startingMileage : null,
        settings: settings,
        records: await getSortedRecords()
    };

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

// Data only (.json). Also used for the automatic export on save.

async function exportDataFile() {

    const at = Date.now();
    const name = await exportName("json", at);
    const json = JSON.stringify(await createBackupData(at), null, 2);

    downloadFile(new Blob([json], { type: "application/json" }), name);
    await rememberExport(name, at);

    return name;

}

async function exportFullFile() {

    if (typeof JSZip === "undefined") {
        throw new Error("The zip library did not load.");
    }

    const at = Date.now();
    const name = await exportName("zip", at);
    const zip = new JSZip();

    zip.file("drivinglog.json", JSON.stringify(await createBackupData(at), null, 2));

    const photoFolder = zip.folder("photos");

    for (const photo of await getAllPhotos()) {
        if (photo.blob) {
            photoFolder.file(`${photo.recordId}.${photoExtension(photo.blob.type)}`, photo.blob);
        }
    }

    // Photos are already compressed, so just store them.
    const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });

    downloadFile(blob, name);
    await rememberExport(name, at);

    return name;

}


/* ========================================
   SPREADSHEET (CSV)
======================================== */

function csvCell(value) {

    const text = value === null || value === undefined ? "" : String(value);

    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;

}

async function exportCsvFile() {

    const records = await getSortedRecords();
    const calculations = calculateAll(records);

    const rows = [[
        "id", "date", "time", "odometer_km", "from", "status", "to",
        "distance_km", "minutes_since_previous", "notes", "photo", "later_edits"
    ]];

    for (const record of records) {

        const calc = calculations.get(record.id);
        const dateTime = getLocalDateTime(record.timestamp);

        rows.push([
            record.id,
            dateTime.date,
            dateTime.time,
            record.mileage,
            record.origin,
            statusFromDistance(calc.distance),
            record.destination,
            calc.distance === null ? "" : calc.distance,
            calc.elapsedMinutes === null ? "" : calc.elapsedMinutes,
            record.notes,
            record.photoId ? "yes" : "",
            normaliseHistory(record.history).filter(entry => entry.source === "edit").length || ""
        ]);

    }

    // Byte-order mark so Excel reads the text as UTF-8.
    const csv = "﻿" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
    const name = await exportName("csv");

    downloadFile(new Blob([csv], { type: "text/csv" }), name);

    return name;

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
   VALIDATE IMPORTED DATA
======================================== */

function validateBackupData(data) {

    if (!data || typeof data !== "object" || data.app !== BACKUP_APP_NAME) {
        throw new Error("That file is not a DrivingLog export.");
    }

    if (![1, 2, 3].includes(data.version)) {
        throw new Error("This export was made by a newer version of DrivingLog.");
    }

    if (!Array.isArray(data.records)) {
        throw new Error("The export has no readings in it.");
    }

    const ids = new Set();

    for (const record of data.records) {

        if (!record || typeof record.id !== "string" || !/^\d{8}_\d{3,}$/.test(record.id)) {
            throw new Error("The export contains a reading with an invalid ID.");
        }

        if (ids.has(record.id)) {
            throw new Error(`Reading ${record.id} appears twice in the export.`);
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
   IMPORT
   1. Pick the file (Android opens its file picker).
   2. It says what it found.
   3. Choose add or replace, then IMPORT.
======================================== */

function selectImportFile() {

    return new Promise(resolve => {

        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".json,.zip,application/json,application/zip";
        input.addEventListener("change", () => resolve(input.files[0] || null), { once: true });
        input.click();

    });

}

async function pickImportFile() {

    hideImportPanel();

    const file = await selectImportFile();

    if (!file) {
        return;
    }

    const isZip = /\.zip$/i.test(file.name) || file.type === "application/zip";

    let data;
    let zip = null;
    let photoCount = 0;

    if (isZip) {

        if (typeof JSZip === "undefined") {
            throw new Error("The zip library did not load.");
        }

        zip = await JSZip.loadAsync(file);
        const jsonFile = zip.file("drivinglog.json");

        if (!jsonFile) {
            throw new Error(`${file.name} has no DrivingLog data in it.`);
        }

        data = JSON.parse(await jsonFile.async("text"));
        photoCount = zip.file(/^photos\/.+\.(jpg|jpeg|png|webp)$/i).length;

    } else {

        try {
            data = JSON.parse(await file.text());
        } catch (error) {
            throw new Error(`${file.name} is not a DrivingLog export.`);
        }

    }

    validateBackupData(data);

    importCandidate = { file: file, data: data, zip: zip };

    const readings = data.records.length;
    const exported = data.exported ? formatDisplayDateTime(data.exported) : "unknown date";

    document.getElementById("importFound").textContent =
        `Found ${file.name} · exported ${exported} · ` +
        `${readings} reading${readings === 1 ? "" : "s"}` +
        (isZip ? `, ${photoCount} photo${photoCount === 1 ? "" : "s"}` : " (no photos)") + ".";

    document.getElementById("importPanel").hidden = false;

}

function hideImportPanel() {
    importCandidate = null;
    document.getElementById("importPanel").hidden = true;
}

async function confirmImport() {

    if (!importCandidate) {
        return;
    }

    const mode = document.querySelector('input[name="importMode"]:checked').value;

    if (mode === "replace" && !confirm("Replace everything on this phone with this file?\n\nAll current readings and photos will be deleted first.")) {
        return;
    }

    const { data, zip, file } = importCandidate;

    const result = await restoreRecords(data.records, mode);
    await restoreSettings(data, mode);

    let photosImported = 0;

    for (const id of result.importedIds) {

        const record = await getRecord(id);
        const photoFile = zip ? zip.file(new RegExp(`^photos/${id}\\.(jpg|jpeg|png|webp)$`, "i"))[0] : null;

        if (!photoFile) {
            // No photo in the file: don't point at one that isn't here.
            if (record.photoId && !(await getPhoto(id))) {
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

    hideImportPanel();

    let message = `Imported ${result.importedIds.size} reading${result.importedIds.size === 1 ? "" : "s"} from ${file.name}`;

    if (result.skipped) {
        message += `, ${result.skipped} already here`;
    }

    if (photosImported) {
        message += `, ${photosImported} photo${photosImported === 1 ? "" : "s"}`;
    }

    showToast(message);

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

async function restoreSettings(data, mode) {

    const backupSettings = data.settings && typeof data.settings === "object" ? data.settings : {};

    // Version 3 keeps the starting mileage at the top level.
    const startingMileage = Number.isSafeInteger(data.startingMileage)
        ? data.startingMileage
        : backupSettings.startingMileage;

    if (mode === "replace") {

        for (const [key, value] of Object.entries(backupSettings)) {
            if (key in DEFAULT_SETTINGS && !LOCAL_ONLY_SETTINGS.includes(key) && key !== "startingMileage") {
                await setSetting(key, value);
            }
        }

        if (Number.isSafeInteger(startingMileage)) {
            await setSetting("startingMileage", startingMileage);
        }

        return;

    }

    // Add: keep this phone's settings, just learn new places,
    // and take the starting mileage only if none is set here.

    const current = await getSetting("places");
    const merged = [...current];

    for (const place of backupSettings.places || []) {
        if (!merged.some(existing => existing.toLowerCase() === String(place).toLowerCase())) {
            merged.push(place);
        }
    }

    await setSetting("places", merged);

    if (Number.isSafeInteger(startingMileage) && !Number.isSafeInteger(await getSetting("startingMileage"))) {
        await setSetting("startingMileage", startingMileage);
    }

}
