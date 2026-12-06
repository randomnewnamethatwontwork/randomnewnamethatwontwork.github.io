/* ========================================
   DrivingLog
   Places (quick-pick chips)

   The quick-pick list is built from:
     - your home place (always first)
     - places added by hand in Settings
     - every place you have typed in a reading,
       most used first
   Places removed in Settings stay hidden.
======================================== */

const MAX_CHIPS = 8;

async function getPlaceSuggestions() {

    const settings = await getAllSettings();
    const records = await getAllRecords();

    const home = (settings.homePlace || "Home").trim();
    const hidden = new Set((settings.hiddenPlaces || []).map(place => place.toLowerCase()));

    const counts = new Map();   // lower-case name -> { name, count }

    function count(name, weight) {

        const clean = (name || "").trim();

        if (!clean) {
            return;
        }

        const key = clean.toLowerCase();
        const entry = counts.get(key) || { name: clean, count: 0 };

        entry.count += weight;
        counts.set(key, entry);

    }

    for (const place of settings.places || []) {
        count(place, 0.5);
    }

    for (const record of records) {
        count(record.origin, 1);
        count(record.destination, 1);
    }

    const list = [...counts.values()]
        .filter(entry => entry.name.toLowerCase() !== home.toLowerCase())
        .filter(entry => !hidden.has(entry.name.toLowerCase()))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
        .map(entry => entry.name);

    return home ? [home, ...list] : list;

}


/* ========================================
   RENDER CHIPS
======================================== */

function renderPlaceChips(container, places, currentValue, onPick) {

    container.innerHTML = "";

    const current = (currentValue || "").trim().toLowerCase();

    places.slice(0, MAX_CHIPS).forEach(place => {

        const chip = document.createElement("button");

        chip.type = "button";
        chip.className = "place-chip";
        chip.textContent = place;

        if (place.toLowerCase() === current) {
            chip.classList.add("selected");
        }

        // Keep the keyboard from flashing up when a chip is tapped.
        chip.addEventListener("mousedown", event => event.preventDefault());

        chip.addEventListener("click", () => onPick(place));

        container.appendChild(chip);

    });

}

function fillPlaceDatalist(datalist, places) {

    datalist.innerHTML = "";

    for (const place of places) {
        const option = document.createElement("option");
        option.value = place;
        datalist.appendChild(option);
    }

}
