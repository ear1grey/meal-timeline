// Turns a pasted plan (the format described in instructions.md) into the data render-svg.js draws.
// Its text is untrusted: colours come from the palette here, and the renderer escapes all text.

const PALETTE = [
  { color: "#1B4332", cardFill: "#FFFFFF", cardStroke: "#D5DDD0" },
  { color: "#B07D2B", cardFill: "#FFFEFA", cardStroke: "#D8BE8F" },
  { color: "#5A3A6E", cardFill: "#FFFFFF", cardStroke: "#CFC4DA" },
  { color: "#9B2226", cardFill: "#FFFFFF", cardStroke: "#E3CFCB" },
  { color: "#1F6F78", cardFill: "#FFFFFF", cardStroke: "#BFD6D8" },
  { color: "#A44A1C", cardFill: "#FFFFFF", cardStroke: "#E5CDBF" },
  { color: "#3D5A99", cardFill: "#FFFFFF", cardStroke: "#C6D0E4" },
  { color: "#6B6B2A", cardFill: "#FFFFFF", cardStroke: "#D9D9BE" },
];
const DAY = 1440;
const MAX_STEPS = 200;

const clean = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// "16:20", "9:05" or "4:20 pm" as minutes since midnight, or null
function parseTime(value) {
  const m = /^\s*(\d{1,2})[:.](\d{2})\s*(am|pm)?\s*$/i.exec(String(value ?? ""));
  if (!m) return null;
  let h = Number(m[1]);
  const mins = Number(m[2]);
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3].toLowerCase() === "pm" ? 12 : 0);
  }
  return h < 24 && mins < 60 ? h * 60 + mins : null;
}

// Finds the plan in whatever was pasted, which may be the AI's whole reply
export function readPlan(text) {
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  if (!text.includes("{") || !json) {
    throw new Error("I can't find a plan in that. Copy the whole block of code your AI gave you, from the first { to the last }.");
  }
  try {
    return buildPlan(JSON.parse(json));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  // Chat apps can curl the quotes, and AIs sometimes leave a comma at the end of a list
  let plan;
  try {
    plan = JSON.parse(json.replace(/[\u201C\u201D]/g, '"').replace(/\u00A0/g, " ").replace(/,(\s*[}\]])/g, "$1"));
  } catch (error) {
    throw new Error(`I can't read that plan. Check you copied all of it, or give your AI this message and ask for the whole plan again: ${error.message}`);
  }
  return buildPlan(plan);
}

export function buildPlan(plan) {
  const eat = parseTime(plan?.eatTime);
  if (eat === null) throw new Error('The plan needs an "eatTime" such as "18:00". Ask your AI to add it.');
  if (!Array.isArray(plan.steps) || !plan.steps.length) throw new Error("The plan has no steps. Ask your AI for the whole plan again.");
  if (plan.steps.length > MAX_STEPS) throw new Error(`That's ${plan.steps.length} steps. The most this page can show is ${MAX_STEPS}.`);

  // Minutes from eating. A time long after eating must mean earlier that day, or the day before.
  const toOffset = (time, dayBefore) => {
    let offset = time - eat;
    if (dayBefore) offset -= DAY;
    else if (offset > DAY / 4) offset -= DAY;
    else if (offset <= -DAY * 0.75) offset += DAY; // e.g. pudding at 00:15 after a 23:30 meal
    return offset;
  };

  // Tracks get palette colours in order. Steps may name a track that wasn't listed.
  const categories = {};
  const keys = new Map();
  const trackKey = (id, label) => {
    const name = clean(id, 60).toLowerCase() || "everything";
    if (!keys.has(name)) {
      const key = `t${keys.size}`;
      keys.set(name, key);
      categories[key] = { ...PALETTE[(keys.size - 1) % PALETTE.length], label: clean(label || id || "Everything", 32) };
    }
    return keys.get(name);
  };
  for (const track of Array.isArray(plan.tracks) ? plan.tracks : []) trackKey(track?.id ?? track?.label ?? track, track?.label);

  // Ids come from the wording, so ticks survive when the plan is edited
  const used = new Map();
  const stepId = (text) => {
    const slug = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 80) || "step";
    const count = (used.get(slug) ?? 0) + 1;
    used.set(slug, count);
    return count > 1 ? `${slug}~${count}` : slug;
  };

  const steps = [];
  plan.steps.forEach((step, i) => {
    const text = clean(step?.text, 600);
    const time = parseTime(step?.time);
    if (!text) throw new Error(`Step ${i + 1} has no text.`);
    if (time === null) throw new Error(`Step ${i + 1} ("${text.slice(0, 40)}") needs a time such as "16:20".`);
    const offsetMin = toOffset(time, step.dayBefore === true);
    if (offsetMin === 0 && /^(eat|sit down)\b.{0,20}$/i.test(text)) return; // added below
    steps.push({ id: stepId(text), offsetMin, category: trackKey(step.track), text });
  });
  if (!steps.length) throw new Error("The plan has no cooking steps. Ask your AI for the whole plan again.");
  steps.push({ id: "eat!", offsetMin: 0, highlight: true, text: "EAT!" });

  const phases = (Array.isArray(plan.bars) ? plan.bars : []).flatMap((bar) => {
    const start = parseTime(bar?.start);
    const end = parseTime(bar?.end);
    if (start === null || end === null) return [];
    const startOffsetMin = toOffset(start, bar.dayBefore === true);
    const endOffsetMin = toOffset(end, false);
    if (endOffsetMin <= startOffsetMin) return [];
    return [{ startOffsetMin, endOffsetMin, label: clean(bar.label, 40).toUpperCase(), color: categories[trackKey(bar.track)].color }];
  });

  return {
    title: clean(plan.title, 60).toUpperCase() || "MEAL TIMELINE",
    subtitle: clean(plan.subtitle, 160),
    eatTime: `${String(Math.floor(eat / 60)).padStart(2, "0")}:${String(eat % 60).padStart(2, "0")}`,
    categories, phases, steps,
  };
}
