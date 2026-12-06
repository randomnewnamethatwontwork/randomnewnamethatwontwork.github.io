/* ========================================
   DrivingLog
   Record Management

   One record = one odometer reading, taken every
   time you get in or out of the car.

     Home -> A   (departing home, 123 450)
     at A        (arrived, 123 472: +22 km, 31 min drive)
     A -> Home   (leaving A, 123 472: 0 km, 1 hr 5 min at A)
     at Home     (arrived, 123 494: +22 km, 28 min drive)
======================================== */


/* ========================================
   DATE AND TIME HELPERS
======================================== */

function pad2(value) {
    return String(value).padStart(2, "0");
}

function getLocalDateTime(timestamp = Date.now()) {

    const date = new Date(timestamp);

    return {
        date: `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`,
        time: `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
    };

}

function formatDisplayDateTime(timestamp) {

    const date = new Date(timestamp);

    const month = date.toLocaleDateString("en-GB", { month: "short" });
    const weekday = date.toLocaleDateString("en-GB", { weekday: "short" });

    return `${weekday} ${pad2(date.getDate())} ${month}, ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

}

function formatDayHeading(timestamp) {

    return new Date(timestamp).toLocaleDateString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
    });

}

function formatTime(timestamp) {
    const date = new Date(timestamp);
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function formatKm(value) {
    return `${Number(value).toLocaleString("en-ZA")} km`;
}

function formatDuration(totalMinutes) {

    if (totalMinutes === null || totalMinutes === undefined) {
        return "—";
    }

    const days = Math.floor(totalMinutes / 1440);
    const hours = Math.floor((totalMinutes % 1440) / 60);
    const minutes = totalMinutes % 60;

    if (days > 0) {
        return hours ? `${days} d ${hours} hr` : `${days} d`;
    }

    if (hours === 0) {
        return `${minutes} min`;
    }

    return minutes ? `${hours} hr ${minutes} min` : `${hours} hr`;

}


/* ========================================
   LOCATION HELPERS
======================================== */

// Where the car is after this reading: the destination if
// one was given, otherwise the place the reading was taken.

function locationAfter(record) {

    if (!record) {
        return "";
    }

    return (record.destination || record.origin || "").trim();

}


/* ========================================
   RECORD ID GENERATION
======================================== */

async function generateRecordId(dateString) {

    const records = await getAllRecords();
    const datePart = dateString.replace(/-/g, "");

    let highestIndex = 0;

    for (const record of records) {

        if (!record.id.startsWith(datePart + "_")) {
            continue;
        }

        const index = parseInt(record.id.split("_")[1], 10);

        if (!isNaN(index) && index > highestIndex) {
            highestIndex = index;
        }

    }

    return `${datePart}_${String(highestIndex + 1).padStart(3, "0")}`;

}


/* ========================================
   READING RECORDS
======================================== */

function sortRecords(records) {

    return records.sort((a, b) => {

        if (a.timestamp !== b.timestamp) {
            return a.timestamp - b.timestamp;
        }

        return a.id.localeCompare(b.id);

    });

}

async function getSortedRecords() {
    return sortRecords(await getAllRecords());
}

async function getLatestRecord() {

    const records = await getSortedRecords();
    return records.length ? records[records.length - 1] : null;

}

async function getRecordBefore(recordId) {

    const records = await getSortedRecords();
    const index = records.findIndex(record => record.id === recordId);

    return index > 0 ? records[index - 1] : null;

}


/* ========================================
   CHANGE LOG

   Every record keeps a list of what changed:
     { at, source, changes: [{ field, from, to }] }

   source is one of:
     "created" - the reading was first saved
     "entry"   - filled in while it was the current reading
     "edit"    - changed later from History
     "auto"    - updated because an earlier reading changed
     "restore" - came back from a backup

   Version 1 stored only a list of times; those are
   still shown, just without the details.
======================================== */

function normaliseHistory(history) {

    if (!Array.isArray(history)) {
        return [];
    }

    return history.map(entry => {

        if (typeof entry === "number") {
            return { at: entry, source: "edit", changes: [] };
        }

        return entry;

    });

}

function logChange(record, source, changes, at = Date.now()) {

    record.history = normaliseHistory(record.history);
    record.history.push({ at: at, source: source, changes: changes });
    record.modified = at;

}


/* ========================================
   CREATE NEW RECORD
======================================== */

function validateMileage(value) {

    const mileage = Number(value);

    if (!Number.isSafeInteger(mileage) || mileage < 0) {
        throw new Error("Please enter a valid odometer reading.");
    }

    return mileage;

}

async function createRecord(details) {

    const mileage = validateMileage(details.mileage);

    const now = Date.now();
    const timestamp = details.timestamp || now;
    const dateTime = getLocalDateTime(timestamp);
    const id = await generateRecordId(dateTime.date);

    const record = {
        id: id,
        date: dateTime.date,
        time: dateTime.time,
        timestamp: timestamp,
        mileage: mileage,
        origin: (details.origin || "").trim(),
        destination: (details.destination || "").trim(),
        notes: details.notes || "",
        photoId: null,
        created: now,
        modified: now,
        history: []
    };

    logChange(record, "created", [
        { field: "mileage", from: null, to: mileage }
    ], now);

    await addRecord(record);

    return record;

}


/* ========================================
   UPDATE EXISTING RECORD
======================================== */

const EDITABLE_FIELDS = ["mileage", "timestamp", "origin", "destination", "notes"];

async function editRecord(id, changes, source = "edit") {

    const record = await getRecord(id);

    if (!record) {
        throw new Error("Record not found.");
    }

    const locationBefore = locationAfter(record);
    const changeList = [];

    for (const field of EDITABLE_FIELDS) {

        if (!Object.prototype.hasOwnProperty.call(changes, field)) {
            continue;
        }

        let newValue = changes[field];

        if (field === "mileage") {
            newValue = validateMileage(newValue);
        } else if (field === "timestamp") {
            newValue = Number(newValue);
            if (!Number.isSafeInteger(newValue) || newValue <= 0) {
                throw new Error("Invalid date or time.");
            }
        } else if (field === "origin" || field === "destination") {
            newValue = String(newValue || "").trim();
        } else {
            newValue = String(newValue || "");
        }

        if (record[field] !== newValue) {
            changeList.push({ field: field, from: record[field], to: newValue });
            record[field] = newValue;
        }

    }

    if (!changeList.length) {
        return record;
    }

    const dateTime = getLocalDateTime(record.timestamp);
    record.date = dateTime.date;
    record.time = dateTime.time;

    logChange(record, source, changeList);

    await updateRecord(record);

    // If where the car ended up has changed, carry that
    // forward to the readings that started from there.

    const locationNow = locationAfter(record);

    if (locationNow !== locationBefore) {
        await propagateLocation(record.id, locationBefore, locationNow);
    }

    return record;

}


/* ========================================
   CARRY A LOCATION FORWARD

   Example: you left home without filling in "To",
   then later set it to "Work". The next reading
   (arrived at work) had an empty "From", so it now
   becomes "Work", and so does the reading after it
   (leaving work), stopping at the first reading that
   has its own destination.
======================================== */

async function propagateLocation(recordId, oldLocation, newLocation) {

    const records = await getSortedRecords();
    let index = records.findIndex(record => record.id === recordId);

    if (index === -1) {
        return;
    }

    while (++index < records.length) {

        const next = records[index];
        const origin = (next.origin || "").trim();

        if (origin !== oldLocation && origin !== "") {
            break;
        }

        if (origin !== newLocation) {
            logChange(next, "auto", [{ field: "origin", from: next.origin, to: newLocation }]);
            next.origin = newLocation;
            await updateRecord(next);
        }

        if ((next.destination || "").trim() !== "") {
            break;
        }

    }

}


/* ========================================
   TRIP CALCULATIONS
======================================== */

function compareReadings(current, previous) {

    if (!current || !previous) {
        return {
            distance: null,
            elapsedMinutes: null,
            kind: "first",
            previous: previous || null
        };
    }

    const distance = current.mileage - previous.mileage;
    const difference = current.timestamp - previous.timestamp;
    const elapsedMinutes = difference >= 0 ? Math.floor(difference / 60000) : null;

    let kind = "drive";

    if (distance === 0) {
        kind = "stationary";
    } else if (distance < 0) {
        kind = "error";
    }

    return {
        distance: distance,
        elapsedMinutes: elapsedMinutes,
        kind: kind,
        previous: previous
    };

}

// Calculations for every record at once (used by History).

function calculateAll(sortedRecords) {

    const results = new Map();

    sortedRecords.forEach((record, index) => {
        results.set(record.id, compareReadings(record, index > 0 ? sortedRecords[index - 1] : null));
    });

    return results;

}

async function getRecordCalculations(recordId) {

    const records = await getSortedRecords();
    const index = records.findIndex(record => record.id === recordId);

    if (index === -1) {
        return null;
    }

    return compareReadings(records[index], index > 0 ? records[index - 1] : null);

}

// Short human description of a calculation.

function describeCalculation(calc) {

    if (!calc || calc.kind === "first") {
        return { distance: "—", time: "First reading" };
    }

    const where = locationAfter(calc.previous);

    if (calc.kind === "stationary") {
        return {
            distance: "0 km",
            time: `${formatDuration(calc.elapsedMinutes)} parked${where ? " at " + where : ""}`
        };
    }

    if (calc.kind === "error") {
        return {
            distance: `${calc.distance.toLocaleString("en-ZA")} km`,
            time: "Lower than the previous reading"
        };
    }

    return {
        distance: `+${formatKm(calc.distance)}`,
        time: `${formatDuration(calc.elapsedMinutes)} driving`
    };

}


/* ========================================
   ARRIVED / DEPARTED
   Worked out, never stored:
     odometer went up      -> arrived (you drove here)
     same as last reading  -> departed (leaving where you parked)
     very first reading    -> departed
======================================== */

function statusFromDistance(distance) {

    if (distance === null || distance === undefined) {
        return "departed";
    }

    if (distance > 0) {
        return "arrived";
    }

    if (distance === 0) {
        return "departed";
    }

    return "check";

}

const PLACE_LATER = "X";

function hasPlaceLater(record) {
    return record.origin === PLACE_LATER || record.destination === PLACE_LATER;
}


/* ========================================
   DELETE RECORD
======================================== */

async function removeRecord(id) {

    await deletePhoto(id);
    await deleteRecord(id);

}
