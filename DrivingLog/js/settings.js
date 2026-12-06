/* ========================================
   DrivingLog
   Settings
======================================== */

const COLOUR_OPTIONS = [
    { key: "odoEdit",   variable: "--odo-edit",   label: "Odometer digits you edit", value: "#F2F2F4" },
    { key: "odoFaded",  variable: "--odo-faded",  label: "Odometer faded digits",    value: "#4A4E58" },
    { key: "arrived",   variable: "--arrived",    label: "Arrived",                  value: "#75B9A5" },
    { key: "departed",  variable: "--departed",   label: "Departed",                 value: "#E8B86A" },
    { key: "later",     variable: "--later",      label: "X (fill in later)",        value: "#B49CE0" },
    { key: "save",      variable: "--save",       label: "SAVE button",              value: "#75B9A5" },
    { key: "accent",    variable: "--accent",     label: "Accent",                   value: "#75B9A5" }
];

function applyColours(colours = {}) {

    const root = document.documentElement;

    for (const option of COLOUR_OPTIONS) {
        const value = colours[option.key];
        if (value) {
            root.style.setProperty(option.variable, value);
        } else {
            root.style.removeProperty(option.variable);
        }
    }

}


/* ========================================
   SET UP
======================================== */

function initialiseSettings() {

    onScreenOpen("settings", refreshSettingsScreen);

    // Starting mileage

    const startingInput = document.getElementById("startingMileageInput");

    startingInput.addEventListener("input", () => {
        startingInput.value = startingInput.value.replace(/\D/g, "");
    });

    startingInput.addEventListener("change", async () => {
        const raw = startingInput.value.trim();
        await setSetting("startingMileage", raw === "" ? null : Number(raw));
        showToast(raw === "" ? "Starting mileage cleared" : `Starting mileage ${Number(raw).toLocaleString("en-ZA")} km`);
    });

    document.getElementById("editDigitsSelect").addEventListener("change", async event => {
        await setSetting("editDigits", Number(event.target.value));
        showToast("Saved");
    });

    // Home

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

    // Places

    const newPlaceInput = document.getElementById("newPlaceInput");

    const addPlace = async () => {

        const value = newPlaceInput.value.trim();

        if (!value) {
            return;
        }

        if (value === PLACE_LATER) {
            showToast("X is always there already.");
            newPlaceInput.value = "";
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

    // Export name

    const patternInput = document.getElementById("exportPatternInput");

    patternInput.addEventListener("input", () => updatePatternPreview(patternInput.value));

    patternInput.addEventListener("change", async () => {
        const value = patternInput.value.trim() || DEFAULT_EXPORT_PATTERN;
        patternInput.value = value;
        await setSetting("exportPattern", value);
        updatePatternPreview(value);
        showToast("File name saved");
    });

    document.getElementById("exportPatternReset").addEventListener("click", async () => {
        patternInput.value = DEFAULT_EXPORT_PATTERN;
        await setSetting("exportPattern", DEFAULT_EXPORT_PATTERN);
        updatePatternPreview(DEFAULT_EXPORT_PATTERN);
        showToast("File name reset");
    });

    document.getElementById("autoExportToggle").addEventListener("change", async event => {
        await setSetting("autoExport", event.target.checked);
        showToast(event.target.checked ? "Exports on every save" : "Automatic export off");
    });

    buildColourList();

}

function updatePatternPreview(pattern) {
    document.getElementById("exportPatternPreview").textContent =
        `e.g. ${formatExportName(pattern)}.json`;
}


/* ========================================
   COLOURS
======================================== */

function buildColourList() {

    const list = document.getElementById("colourList");
    list.innerHTML = "";

    for (const option of COLOUR_OPTIONS) {

        const row = document.createElement("div");
        row.className = "colour-row";
        row.innerHTML = `
            <label for="colour-${option.key}">${escapeHTML(option.label)}</label>
            <input type="color" id="colour-${option.key}" value="${option.value}">
            <button type="button" aria-label="Reset ${escapeHTML(option.label)}">RESET</button>`;

        const input = row.querySelector("input");

        input.addEventListener("input", async () => {
            const colours = await getSetting("colors");
            colours[option.key] = input.value;
            await setSetting("colors", colours);
            applyColours(colours);
        });

        row.querySelector("button").addEventListener("click", async () => {
            const colours = await getSetting("colors");
            delete colours[option.key];
            await setSetting("colors", colours);
            applyColours(colours);
            input.value = option.value;
        });

        list.appendChild(row);

    }

}


/* ========================================
   PLACES
======================================== */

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


/* ========================================
   REFRESH THE SCREEN
======================================== */

async function refreshSettingsScreen() {

    const settings = await getAllSettings();

    document.getElementById("appVersion").textContent = `VERSION ${APP_VERSION}`;

    document.getElementById("startingMileageInput").value =
        Number.isSafeInteger(settings.startingMileage) ? String(settings.startingMileage) : "";

    document.getElementById("editDigitsSelect").value = String(settings.editDigits === 2 ? 2 : 3);
    document.getElementById("homePlaceInput").value = settings.homePlace || "";

    const pattern = settings.exportPattern || DEFAULT_EXPORT_PATTERN;
    document.getElementById("exportPatternInput").value = pattern;
    updatePatternPreview(pattern);

    document.getElementById("autoExportToggle").checked = settings.autoExport !== false;

    for (const option of COLOUR_OPTIONS) {
        const input = document.getElementById(`colour-${option.key}`);
        if (input) {
            input.value = (settings.colors || {})[option.key] || option.value;
        }
    }

    // Quick-pick places (home is managed above).

    const places = (await getPlaceSuggestions()).slice(1);
    const list = document.getElementById("placeManageList");

    list.innerHTML = places.length ? "" : `<p class="muted small">No other places yet.</p>`;

    places.forEach((place, index) => {

        const row = document.createElement("div");
        row.className = "place-manage-row";
        row.innerHTML = `
            <span>${escapeHTML(place)}${index < MAX_CHIPS - 1 ? "" : ' <em class="muted">(no chip, type it)</em>'}</span>
            <button type="button" aria-label="Remove ${escapeHTML(place)}">REMOVE</button>`;

        row.querySelector("button").addEventListener("click", async () => {
            await hidePlace(place);
            showToast(`${place} removed from the chips`);
            await refreshSettingsScreen();
        });

        list.appendChild(row);

    });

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

    // Storage

    const records = await getAllRecords();
    const photos = await getAllPhotos();
    const photoBytes = photos.reduce((total, photo) => total + (photo.blob ? photo.blob.size : 0), 0);

    let text = `${records.length} readings, ${photos.length} photos (${(photoBytes / 1048576).toFixed(1)} MB of photos).`;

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
