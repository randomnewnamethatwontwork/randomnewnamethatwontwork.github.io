/* ========================================
   DrivingLog
   Odometer Photographs

   The photo can be taken before the reading is
   typed: it is held until the mileage is saved,
   then stored with that reading. Tap the preview
   to see it full screen while you type.

   Photos are shrunk to at most 1600 px on the long
   side so they stay small (roughly 150-300 KB).
======================================== */

const PHOTO_MAX_SIZE = 1600;
const PHOTO_QUALITY = 0.82;

let pendingPhotoBlob = null;     // taken before the reading was saved
let entryPhotoBlob = null;       // what the preview is showing
let entryPhotoUrl = null;


/* ========================================
   SHRINK A PHOTO
======================================== */

async function compressImage(file) {

    try {

        const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });

        const scale = Math.min(1, PHOTO_MAX_SIZE / Math.max(bitmap.width, bitmap.height));
        const width = Math.round(bitmap.width * scale);
        const height = Math.round(bitmap.height * scale);

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d").drawImage(bitmap, 0, 0, width, height);

        if (bitmap.close) {
            bitmap.close();
        }

        const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", PHOTO_QUALITY));

        // Keep the original if shrinking did not help.
        return blob && blob.size < file.size ? blob : file;

    } catch (error) {

        console.warn("Could not shrink photo, keeping the original:", error);
        return file;

    }

}


/* ========================================
   PICK A PHOTO WITH THE CAMERA
======================================== */

function takePhoto() {

    return new Promise(resolve => {

        const input = document.createElement("input");

        input.type = "file";
        input.accept = "image/*";
        input.capture = "environment";

        input.addEventListener("change", () => resolve(input.files[0] || null), { once: true });

        input.click();

    });

}


/* ========================================
   ENTRY SCREEN CAMERA
======================================== */

function initialiseCamera() {

    document.getElementById("cameraButton").addEventListener("click", async () => {

        const file = await takePhoto();

        if (!file) {
            return;
        }

        try {
            await handleEntryPhoto(file);
        } catch (error) {
            console.error("Photo capture failed:", error);
            showToast("Unable to save the photo.", true);
        }

    });

    document.getElementById("photoPreview").addEventListener("click", () => {
        if (entryPhotoBlob) {
            openLightbox(entryPhotoBlob);
        }
    });

}

async function handleEntryPhoto(file) {

    if (!file.type.startsWith("image/")) {
        throw new Error("That file is not an image.");
    }

    markEntryStarted(file.lastModified);

    setPhotoStatus("Saving photo…");

    const blob = await compressImage(file);

    if (activeRecordId) {
        await attachPhotoToRecord(activeRecordId, blob, "entry");
        pendingPhotoBlob = null;
        setPhotoStatus("Photo saved");
    } else {
        pendingPhotoBlob = blob;
        setPhotoStatus("Photo ready · saves with the reading");
    }

    showEntryPhoto(blob);

}


/* ========================================
   STORE A PHOTO AGAINST A READING
======================================== */

async function attachPhotoToRecord(recordId, blob, source) {

    await savePhoto(recordId, blob);

    const record = await getRecord(recordId);

    if (!record) {
        await deletePhoto(recordId);
        throw new Error("That reading no longer exists.");
    }

    const hadPhoto = Boolean(record.photoId);

    record.photoId = recordId;
    logChange(record, source, [{ field: "photo", from: hadPhoto ? "photo" : null, to: hadPhoto ? "replaced" : "added" }]);

    await updateRecord(record);

}

async function detachPhotoFromRecord(recordId, source) {

    await deletePhoto(recordId);

    const record = await getRecord(recordId);

    if (record && record.photoId) {
        record.photoId = null;
        logChange(record, source, [{ field: "photo", from: "photo", to: "removed" }]);
        await updateRecord(record);
    }

}


/* ========================================
   ENTRY PREVIEW
======================================== */

function showEntryPhoto(blob) {

    clearEntryPhoto();

    entryPhotoBlob = blob;
    entryPhotoUrl = URL.createObjectURL(blob);

    const preview = document.getElementById("photoPreview");
    preview.style.backgroundImage = `url("${entryPhotoUrl}")`;
    preview.hidden = false;

}

function clearEntryPhoto() {

    if (entryPhotoUrl) {
        URL.revokeObjectURL(entryPhotoUrl);
    }

    entryPhotoUrl = null;
    entryPhotoBlob = null;

    const preview = document.getElementById("photoPreview");
    preview.style.backgroundImage = "";
    preview.hidden = true;

}

function setPhotoStatus(message) {
    document.getElementById("photoStatus").textContent = message;
}
