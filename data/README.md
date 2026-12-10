# Maharashtra locations

`maharashtra_locations.csv` is the bundled LGD district, taluka, and village directory used by both backend modes for the farmer profile dropdowns. `maharashtra_villages.csv` contains the village subset.

Source: [Maharashtra Department of Land Records LGD web services](https://mahavillages.mahabhumi.gov.in/pdf/LGD%20WebServices.pdf). Refreshed on 2026-12-11: 36 districts, 358 talukas, and 44,929 villages. Names and LGD codes are stored as returned by the official service.

To refresh the snapshot, run `node backend/scripts/update-maharashtra-locations.mjs` from the project root and rerun backend tests.
