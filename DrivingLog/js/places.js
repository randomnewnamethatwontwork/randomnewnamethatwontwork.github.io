/* ========================================
   DrivingLog
   Places (quick-pick chips)

   The chips are built from:
     - your home place (always first)
     - places added in Settings
     - every place you have typed, most used first
     - X, always last: "fill in later"
   Places removed in Settings stay hidden.
======================================== */

const MAX_CHIPS = 7;     // plus the X chip

async function getPlaceSuggestions() {

    const settings = await getAllSettings();
    const records = await getAllRecords();

    const home = (settings.homePlace || "Home").trim();
    const hidden = new Set((settings.hiddenPlaces || []).map(place => place.toLowerCase()));

    const counts = new Map();   // lower-case name -> { name, count }

    function count(name, weight) {

        const clean = (name || "").trim();

        if (!clean || clean === PLACE_LATER) {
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
   Tapping the chip that is already chosen clears it.
======================================== */

function renderPlaceChips(container, places, currentValue, onPick) {

    container.innerHTML = "";

    const current = (currentValue || "").trim().toLowerCase();

    [...places.slice(0, MAX_CHIPS), PLACE_LATER].forEach(place => {

        const chip = document.createElement("button");

        chip.type = "button";
        chip.className = "place-chip";
        chip.textContent = place;

        if (place === PLACE_LATER) {
            chip.classList.add("later-chip");
            chip.title = "Fill in later";
        }

        const selected = place.toLowerCase() === current;

        if (selected) {
            chip.classList.add("selected");
        }

        // Keep the keyboard from popping up when a chip is tapped.
        chip.addEventListener("mousedown", event => event.preventDefault());

        chip.addEventListener("click", () => onPick(selected ? "" : place));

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
