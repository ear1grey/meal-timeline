# Meal Timeline

Your AI asks about your meal and plans it, and this page turns the plan into a timeline to cook by. Open the published page to see an example, copy the prompt and paste in your plan. Any AI chat will do.

- `index.html`: the page. Shows the plan pasted into it, or the example if there isn't one. The plan, ticks and options are kept in `localStorage` under `meal-timeline-*`.
- `instructions.md`: the prompt people copy. It holds everything the AI needs, as many chats can't open links. Its JSON format must match `plan.js`.
- `plan.js`: finds and checks the plan in the pasted text and turns it into drawing data. The text is untrusted, so colours come only from its palette.
- `render-svg.js`: draws the timeline. Escapes all text.
- `example.json`: a real Christmas dinner, planned with this.
