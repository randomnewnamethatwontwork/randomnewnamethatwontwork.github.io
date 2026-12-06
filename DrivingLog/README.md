# DrivingLog

A personal, offline odometer journal. One reading every time you get in or out of the car.

## Using it

- The odometer shows the last reading in full. Tap it: the white digits are selected, so you just type the last few.
- The keyboard tick or **SAVE** (left of the number) saves the reading and exports a data file to Downloads. Saving again updates the same reading.
- A number lower than the last reading is refused. The same number is fine (leaving where you parked).
- From / To: tap a chip or type. **X** means "fill in later". (arrived)/(departed) is worked out for you.
- **↻** (top left) starts a new reading. Scroll down for a summary of this reading against the last one.
- Settings: starting mileage, 2 or 3 white digits, places, export file name, auto export, colours.

## Publishing on GitHub Pages

1. Put the contents of this folder at the root of the repository (index.html at the top level).
2. Settings → Pages → Deploy from branch → `main` / root.
3. Open the Pages address in Chrome on the phone → menu → **Add to Home screen / Install app**.

## Updating

Change `CACHE_VERSION` in `sw.js` and `APP_VERSION` in `js/app.js` to the same new number and push. Open the app once with signal; the new version shows the next time you open it.

Your data stays in the phone's browser storage for this web address. Moving to a different address means restoring from a backup.
