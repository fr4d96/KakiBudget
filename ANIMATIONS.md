# Motion implementation

## Files

The motion controller is an internal `motion` object in `app.js`. Its styles are at the end of `style.css`, under "Interaction polish". `index.html` adds the App animations setting; no additional script or stylesheet is required.

## Interaction design

| Interaction | Feedback |
| --- | --- |
| Pointer press | Small scale-down and a contained 470 ms ripple |
| Keyboard activation | Centered ripple and an icon pop |
| Category selection | Accessible pressed state, color change and short icon pop |
| Expense/refund and chart controls | 260 ms sliding selection |
| Add form | 350 ms sheet entrance with staggered fields; 180 ms dismissal |
| Navigation | Short card entrances and active navigation-icon feedback |
| Totals | 460 ms visual counting; the exact final value remains accessible |
| Charts and budget | Baseline-growing bars, easing progress and a filling budget ring |
| Successful save | Saved button state, drawing check and six small accents around the toast icon |
| Saved visible expense | Temporary 1.9 second highlight and category-icon pop |
| Invalid required input | Small, brief directional feedback; no success animation |

Motion never changes financial arithmetic, dates, record IDs or the Sheets request shape. App navigation, focus and native dialog semantics are retained. The controller replaces animations by purpose and removes temporary overlay/particle elements on completion. Search typing does not repeatedly stagger the list.

## Preference and accessibility

`reduceMotion` is an optional boolean in the existing `kakibudget.preferences.v2` browser-preference object. It defaults to false. It does not enter expense records, the Sheet queue or exported budget settings. Like amount visibility, this preference remains a normal browser setting while exploring sample data.

The device's `prefers-reduced-motion` setting takes priority. The in-app toggle explains and cannot override that setting. Both CSS and JavaScript motion are disabled; feedback remains visible and save/close operations remain functional. Missing Web Animations API support also falls back to a static interface.

Visual number overlays, particles, indicators and ripples have `aria-hidden`. The final value stays in the normal accessibility tree, not in a per-frame live region. Success notifications retain the existing polite status region. No amount is copied into the success toast, and visual number counters stop when amount privacy is enabled.

## Save sequencing

Validate -> commit locally -> render the exact new data -> lock repeat submits -> close the sheet -> show confirmation and highlight a visible saved row.

There is no fake network wait. A locally saved record may still be waiting for Google Sheets; the existing sync status continues to report that independently. Failed validation or storage writes keep the form available and do not trigger success feedback. Animated confirmation is also used for budgets and funds, while delete retains its confirmation and Undo flow.

## Tests

`node tests/run.mjs` runs the browser checks (flows, preferences, persistence, sync, data, layouts) in headless Chrome with no dependencies. Set `CHROME_PATH` if Chrome for Testing is not in the Playwright cache. Sync checks use a mocked `fetch` and never contact Google.
