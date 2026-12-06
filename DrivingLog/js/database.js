/* ========================================
   DrivingLog
   IndexedDB Database
======================================== */

const DB_NAME = "DrivingLog";
const DB_VERSION = 2;           // v2 adds the settings store

const STORE_RECORDS = "records";
const STORE_PHOTOS = "photos";
const STORE_SETTINGS = "settings";

let db = null;


/* ========================================
   OPEN DATABASE
======================================== */

function openDatabase() {

    return new Promise((resolve, reject) => {

        if (db) {
            resolve(db);
            return;
        }

        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = (event) => {

            const database = event.target.result;

            // Existing stores from v1 are kept as they are,
            // so readings saved by the first version survive.

            if (!database.objectStoreNames.contains(STORE_RECORDS)) {
                database.createObjectStore(STORE_RECORDS, { keyPath: "id" });
            }

            if (!database.objectStoreNames.contains(STORE_PHOTOS)) {
                database.createObjectStore(STORE_PHOTOS, { keyPath: "recordId" });
            }

            if (!database.objectStoreNames.contains(STORE_SETTINGS)) {
                database.createObjectStore(STORE_SETTINGS, { keyPath: "key" });
            }

        };

        request.onsuccess = (event) => {

            db = event.target.result;

            db.onversionchange = () => {
                db.close();
                db = null;
            };

            resolve(db);

        };

        request.onerror = (event) => {
            reject(event.target.error || new Error("Unable to open DrivingLog database."));
        };

        request.onblocked = () => {
            console.warn("Database upgrade blocked by another open DrivingLog tab.");
        };

    });

}


/* ========================================
   GENERIC DATABASE OPERATION
======================================== */

async function databaseOperation(storeName, mode, operation) {

    const database = await openDatabase();

    return new Promise((resolve, reject) => {

        const transaction = database.transaction(storeName, mode);
        const store = transaction.objectStore(storeName);

        let request;

        try {
            request = operation(store);
        } catch (error) {
            reject(error);
            return;
        }

        let result;

        if (request) {
            request.onsuccess = () => { result = request.result; };
            request.onerror = () => { reject(request.error); };
        }

        transaction.oncomplete = () => resolve(result);

        transaction.onerror = () => {
            reject(transaction.error || new Error("Database transaction failed."));
        };

        transaction.onabort = () => {
            reject(transaction.error || new Error("Database transaction was aborted."));
        };

    });

}


/* ========================================
   RECORDS
======================================== */

function addRecord(record) {
    return databaseOperation(STORE_RECORDS, "readwrite", store => store.add(record));
}

function updateRecord(record) {
    return databaseOperation(STORE_RECORDS, "readwrite", store => store.put(record));
}

function getRecord(id) {
    return databaseOperation(STORE_RECORDS, "readonly", store => store.get(id));
}

function getAllRecords() {
    return databaseOperation(STORE_RECORDS, "readonly", store => store.getAll());
}

function deleteRecord(id) {
    return databaseOperation(STORE_RECORDS, "readwrite", store => store.delete(id));
}

function deleteAllRecords() {
    return databaseOperation(STORE_RECORDS, "readwrite", store => store.clear());
}


/* ========================================
   PHOTOS
======================================== */

function savePhoto(recordId, blob) {
    return databaseOperation(STORE_PHOTOS, "readwrite", store => store.put({
        recordId: recordId,
        blob: blob,
        updated: Date.now()
    }));
}

function getPhoto(recordId) {
    return databaseOperation(STORE_PHOTOS, "readonly", store => store.get(recordId));
}

function deletePhoto(recordId) {
    return databaseOperation(STORE_PHOTOS, "readwrite", store => store.delete(recordId));
}

function getAllPhotos() {
    return databaseOperation(STORE_PHOTOS, "readonly", store => store.getAll());
}

function clearAllPhotos() {
    return databaseOperation(STORE_PHOTOS, "readwrite", store => store.clear());
}


/* ========================================
   SETTINGS
======================================== */

const DEFAULT_SETTINGS = {
    startingMileage: null,   // used until the first reading exists
    homePlace: "Home",
    places: [],              // places added by hand in Settings
    hiddenPlaces: [],        // places removed from the quick-pick list
    editDigits: 3,           // how many of the last digits show white
    exportPattern: "DrivingLog_{yyyy}{MM}{dd}_{HH}{mm}{ss}",
    autoExport: true,        // data file on every save
    colors: {},              // colour overrides, see settings.js
    lastExport: null         // { name, at }
};

// Settings that belong to this phone, not to a backup.
const LOCAL_ONLY_SETTINGS = ["lastExport"];

async function getSetting(key) {

    const row = await databaseOperation(STORE_SETTINGS, "readonly", store => store.get(key));

    if (row === undefined) {
        const fallback = DEFAULT_SETTINGS[key];
        return Array.isArray(fallback) ? [...fallback] : fallback;
    }

    return row.value;

}

function setSetting(key, value) {
    return databaseOperation(STORE_SETTINGS, "readwrite", store => store.put({ key: key, value: value }));
}

async function getAllSettings() {

    const rows = await databaseOperation(STORE_SETTINGS, "readonly", store => store.getAll());

    const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));

    for (const row of rows || []) {
        settings[row.key] = row.value;
    }

    // Carry over the v2 pre-fill setting if it was changed.
    const keys = new Set((rows || []).map(row => row.key));
    if (!keys.has("editDigits") && (settings.prefillDropDigits === 2 || settings.prefillDropDigits === 3)) {
        settings.editDigits = settings.prefillDropDigits;
    }

    delete settings.prefillDropDigits;
    delete settings.newEntryAfterMinutes;
    delete settings.lastBackup;

    return settings;

}


/* ========================================
   INITIALISATION
======================================== */

async function initialiseDatabase() {

    try {
        await openDatabase();
        return true;
    } catch (error) {
        console.error("DrivingLog database error:", error);
        return false;
    }

}
