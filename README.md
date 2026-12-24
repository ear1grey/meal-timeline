# Meal Timeline

The AI on your laptop asks about your meal and builds a timeline to cook by. Open the published page to see an example and copy the prompt.

- `index.html`: the page. Shows `plan.json` if there is one, and checks it for edits every 3 seconds. Otherwise it shows the example and the prompt. Ticks and options are kept in `localStorage` under `meal-timeline-*`.
- `prompt.txt`: the short prompt people copy. `{URL}` becomes the address the page is published at.
- `instructions.md`: what that prompt sends the AI to. Its JSON format must match `plan.js`.
- `plan.js`: checks a plan and turns it into drawing data. Its text is untrusted, so colours come only from its palette.
- `render-svg.js`: draws the timeline. Escapes all text.
- `example.json`: a real Christmas dinner, planned with this. Don't publish a `plan.json`.
