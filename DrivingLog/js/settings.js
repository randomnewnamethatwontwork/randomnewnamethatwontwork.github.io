/* ========================================
   DrivingLog
   Settings
======================================== */

function initialiseSettings() {

    onScreenOpen("settings", refreshSettingsScreen);

    const homeInput = document.getElementById("homePlaceInput");

    homeInput.addEventListener("change", async () => {
        const value = homeInput.value.trim();
        if (!value) {
            homeInput.value = await getSetting("homePlace");
            return;
        }
        await setSetting("homePlace", value);
        await unhidePlace(value);
        showToast("Home updated");
        await refreshSettingsScreen();
    });

    const newPlaceInput = document.getElementById("newPlaceInput");

    const addPlace = async () => {

        const value = newPlaceInput.value.trim();

        if (!value) {
            return;
        }

        const places = await getSetting("places");

        if (!places.some(place => place.toLowerCase() === value.toLowerCase())) {
            places.push(value);
            await setSetting("places", places);
        }

        await unhidePlace(value);
        newPlaceInput.value = "";
        showToast(`Added ${value}`);
        await refreshSettingsScreen();

    };

    document.getElementById("addPlaceButton").addEventListener("click", addPlace);

    newPlaceInput.addEventListener("keydown", event => {
        if (event.key === "Enter") {
            event.preventDefault();
            addPlace();
        }
    });

    document.getElementById("prefillSelect").addEventListener("change", async event => {
        await setSetting("prefillDropDigits", Number(event.target.value));
        showToast("Saved");
    });

    document.getElementById("newEntrySelect").addEventListener("change", async event => {
        await setSetting("newEntryAfterMinutes", Number(event.target.value));
        showToast("Saved");
    });

}

async function unhidePlace(name) {

    const hidden = await getSetting("hiddenPlaces");
    const remaining = hidden.filter(place => place.toLowerCase() !== name.toLowerCase());

    if (remaining.length !== hidden.length) {
        await setSetting("hiddenPlaces", remaining);
    }

}

async function hidePlace(name) {

    const hidden = await getSetting("hiddenPlaces");

    if (!hidden.some(place => place.toLowerCase() === name.toLowerCase())) {
        hidden.push(name);
        await setSetting("hiddenPlaces", hidden);
    }

    const places = await getSetting("places");
    await setSetting("places", places.filter(place => place.toLowerCase() !== name.toLowerCase()));

}

async function refreshSettingsScreen() {

    const settings = await getAllSettings();

    document.getElementById("appVersion").textContent = `VERSION ${APP_VERSION}`;
    document.getElementById("homePlaceInput").value = settings.homePlace || "";
    document.getElementById("prefillSelect").value = String(settings.prefillDropDigits);
    document.getElementById("newEntrySelect").value = String(settings.newEntryAfterMinutes);

    // Quick-pick places (home is managed above).

    const places = (await getPlaceSuggestions()).slice(1);
    const list = document.getElementById("placeManageList");

    list.innerHTML = places.length ? "" : `<p class="muted small">No other places yet.</p>`;

    places.forEach((place, index) => {

        const row = document.createElement("div");
        row.className = "place-manage-row";
        row.innerHTML = `
            <span>${escapeHTML(place)}${index < MAX_CHIPS - 1 ? "" : ' <em class="muted">(not in quick-pick)</em>'}</span>
            <button type="button" aria-label="Remove ${escapeHTML(place)}">REMOVE</button>`;

        row.querySelector("button").addEventListener("click", async () => {
            await hidePlace(place);
            showToast(`${place} removed from quick-pick`);
            await refreshSettingsScreen();
        });

        list.appendChild(row);

    });

    // Hidden places can be brought back with a tap.

    const hiddenBlock = document.getElementById("hiddenPlacesBlock");
    const hiddenList = document.getElementById("hiddenPlacesList");

    hiddenList.innerHTML = "";
    hiddenBlock.hidden = !settings.hiddenPlaces.length;

    settings.hiddenPlaces.forEach(place => {

        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "place-chip small-chip";
        chip.textContent = `${place} ↺`;
        chip.addEventListener("click", async () => {
            await unhidePlace(place);
            await refreshSettingsScreen();
        });

        hiddenList.appendChild(chip);

    });

    // Storage.

    const records = await getAllRecords();
    const photos = await getAllPhotos();
    const photoBytes = photos.reduce((total, photo) => total + (photo.blob ? photo.blob.size : 0), 0);

    let text = `${records.length} readings, ${photos.length} photos (${(photoBytes / 1048576).toFixed(1)} MB of photos).`;

    if (navigator.storage && navigator.storage.estimate) {
        try {
            const estimate = await navigator.storage.estimate();
            text += ` Using ${(estimate.usage / 1048576).toFixed(1)} MB in total.`;
        } catch (error) {
            // Not available; the counts are enough.
        }
    }

    if (navigator.storage && navigator.storage.persisted) {
        try {
            text += (await navigator.storage.persisted())
                ? " Storage is marked as permanent."
                : " Storage isn't marked permanent yet: installing the app usually fixes this.";
        } catch (error) {
            // Ignore.
        }
    }

    document.getElementById("storageText").textContent = text;

}
