# Carbon window

Shows the lowest-carbon time to use electricity in each of the 14 regions of Great Britain, from the live [NESO Carbon Intensity API](https://carbonintensity.org.uk/).

Choose a region or type a postcode, say what you are running and when it must be finished. The site gives the best start time and the CO₂ saved against starting now.

## Run it

Download the folder and open `index.html`. There is nothing to install and no API key.

Run the tests with Node 22 or later:

```
npm test
```

## How it works

| File | Job |
| --- | --- |
| `src/api.js` | Fetches data from the API |
| `src/logic.js` | All the calculations, with no page or network code |
| `src/app.js` | Reads the controls and draws the page |
| `tests/logic.test.js` | Checks the calculations against answers worked out by hand |

The forecast comes in half-hour slots. For a job lasting `n` slots, the site averages every run of `n` consecutive slots and keeps the lowest one that finishes in time. A run with a missing slot is never used.

Saving in grams = energy in kWh × (average intensity starting now − average intensity in the best window).

## Checking the method

The page replays the last 13 days of national data. It picks a two-hour window for each complete day from the forecast, then scores it with NESO's estimated actual values, next to an 18:00 start and the best window possible with hindsight.

## Limits

- Regional figures are forecasts. The API publishes no actual values per region, so the check above is national only.
- The archived forecast may be a late update, so a forecast for tomorrow or later is probably less accurate than the check suggests.
- The API gives average intensity, not the effect of one extra appliance on the grid.
- A job is assumed to use power evenly. The default kWh values are rough and can be edited.
- Northern Ireland is not covered.

If the API cannot be reached, the page says so and shows no numbers.

## Data

Carbon Intensity API, National Energy System Operator, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). This project is not affiliated with NESO.
