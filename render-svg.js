const escapeXml = (str) =>
  String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function parseTimeToMinutes(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

// 16:20, or 4:20 pm when clock24 is false
function formatClock(totalMinutes, clock24 = true) {
  const minsInDay = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(minsInDay / 60);
  const m = String(minsInDay % 60).padStart(2, "0");
  return clock24 ? `${String(h).padStart(2, "0")}:${m}` : `${h % 12 || 12}:${m} ${h < 12 ? "am" : "pm"}`;
}

// Break text into lines; fits(line) says whether a line is short enough
function wrapText(text, fits) {
  const words = text.split(/\s+/);
  const lines = [];
  let current = "";
  for (const word of words) {
    if (current && !fits(`${current} ${word}`)) {
      lines.push(current);
      current = word;
    } else {
      current = (current + " " + word).trim();
    }
  }
  if (current) lines.push(current);
  return lines;
}

// All sizes are written in rem. SVG coordinates have to be plain numbers, so rem()
// converts at a fixed 16 units per rem, and the finished <svg> is itself sized in rem.
// The whole drawing therefore follows the browser's root font size.
export const FONT_FAMILY = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const UNITS_PER_REM = 16;
const rem = (n) => n * UNITS_PER_REM;

const NARROW = 45; // pages narrower than this, such as phones, use tighter margins
const MIN_CHARS_BESIDE_BADGE = 26;
const MIN_CARD_WIDTH = 12; // narrowest a card may get when sharing a row
const CARD_GAP = 0.5;
const BREAK_HEIGHT = 5; // height of a "//" break
const MIN_BLANK = 8.75; // blank stretches longer than this can be skipped
const LEAD_IN_MIN = 30; // the axis starts this long before the first step
const DEFAULT_SCALE = 0.8; // rem per minute

// Page geometry and text metrics for the chosen text size (0.5x to 3x).
// data.pageWidth is the space available in rem; the page fills it.
function getMetrics(data) {
  const ts = Math.min(3, Math.max(0.5, Number(data.textScale) || 1));
  const text = (n) => rem(n) * ts; // sizes that follow the text size
  const pageWidth = data.pageWidth || 62.5;
  const narrow = pageWidth < NARROW;
  const spineX = rem(narrow ? 2 + ts * 4 : 7.5 + (ts - 1) * 4);
  const leaderWidth = narrow ? text(2.75) : rem(6.25 + (ts - 1) * 1.5);
  const cardX = spineX + leaderWidth;
  const marginRight = rem(narrow ? 1.75 : 2.5);
  // Never so narrow that a card can't hold its badge, checkbox and a few words
  const width = Math.max(rem(pageWidth), cardX + text(11) + marginRight);
  const cardWidth = width - marginRight - cardX;
  return {
    text, narrow, width, spineX, leaderWidth, cardX, cardWidth,
    cardGap: text(CARD_GAP),
    fontSize: text(0.85),
    badgeWidth: text(data.clock24 === false ? 5 : 3.5),
    badgeHeight: text(1.375),
    lineHeight: text(1.2),
    boxSize: text(1.25),
    // The viewer supplies data.measureText for exact widths; without it (e.g. in Node)
    // fall back to an average character width
    measure: data.measureText ?? ((line, size) => line.length * size * 0.54),
  };
}

// Lay out the inside of one card of the given position and width
function measureCard(step, m, x, cardWidth) {
  const boxX = x + cardWidth - m.text(0.875) - m.boxSize;
  // The time sits left of the text when there is room, otherwise on its own row above it
  const charsBeside = Math.floor((cardWidth - m.text(3) - m.badgeWidth - m.boxSize) / (m.fontSize * 0.6));
  const stacked = !step.highlight && charsBeside < MIN_CHARS_BESIDE_BADGE;
  const textX = stacked ? x + m.text(0.875) : x + m.text(1.5) + m.badgeWidth;
  // Text runs to the checkbox, or to the card's right padding when the checkbox is up on the badge row
  const textWidth = (stacked ? x + cardWidth : boxX) - m.text(0.875) - textX;
  const lines = step.highlight ? [step.text] : wrapText(step.text, (line) => m.measure(line, m.fontSize) <= textWidth);
  const extra = stacked ? m.badgeHeight + m.text(0.625 + 0.9) : 0; // badge row above, progress below
  const height = step.highlight
    ? m.text(2.75)
    : Math.max(m.text(3.125), m.text(1.25) + extra + lines.length * m.lineHeight);
  return { ...step, x, cardWidth, boxX, stacked, textX, lines, height };
}

// How far through the cooking you are once each step is done. Eating (the highlight) isn't cooking.
function withProgress(steps) {
  const total = steps.filter((s) => !s.highlight).length;
  let position = 0;
  return steps.map((step) => {
    if (!step.highlight) position++;
    return { ...step, progress: `${total - position} left · ${Math.round((position / total) * 100)}%` };
  });
}

// Group steps into rows. Steps at the same time share the width, side by side,
// over more than one row if they would get too narrow.
function measureRows(steps, m) {
  const groups = [];
  for (const step of steps) {
    const group = groups[groups.length - 1];
    if (group && group[0].offsetMin === step.offsetMin && !step.highlight && !group[0].highlight) group.push(step);
    else groups.push([step]);
  }
  const maxPerRow = Math.max(1, Math.floor((m.cardWidth + m.cardGap) / (m.text(MIN_CARD_WIDTH) + m.cardGap)));
  return groups.flatMap((group) => {
    const perRow = Math.ceil(group.length / Math.ceil(group.length / maxPerRow));
    const rows = [];
    for (let i = 0; i < group.length; i += perRow) {
      const inRow = group.slice(i, i + perRow);
      const cardWidth = (m.cardWidth - (inRow.length - 1) * m.cardGap) / inRow.length;
      const cards = inRow.map((step, n) => measureCard(step, m, m.cardX + n * (cardWidth + m.cardGap), cardWidth));
      rows.push({ offsetMin: group[0].offsetMin, cards, height: Math.max(...cards.map((c) => c.height)) });
    }
    return rows;
  });
}

// Centre each row of cards on its time, pushing it down when the row above is in the way.
// Where steps are too crowded for the scale, the axis stretches so that no time ends up
// above its card. The time originOffset is y = 0.
function placeRows(rows, remPerMin, gap, originOffset) {
  let prevBottom = -Infinity;
  let time = originOffset;
  let anchorY = 0;
  return rows.map((card) => {
    const cardTopFor = (y) => Math.max(y - card.height / 2, prevBottom + gap);
    // Steps at the same time share one place on the axis
    if (card.offsetMin !== time) {
      anchorY += rem((card.offsetMin - time) * remPerMin);
      anchorY = Math.max(anchorY, cardTopFor(anchorY));
      time = card.offsetMin;
    }
    const cardTop = cardTopFor(anchorY);
    prevBottom = cardTop + card.height;
    return { ...card, anchorY, cardTop };
  });
}

// Axis position of any time: even between steps, and at the plain scale outside them
function axisPosition(placed, remPerMin, originOffset) {
  const knots = [{ offsetMin: originOffset, anchorY: 0 }, ...placed];
  return (offsetMin) => {
    const next = knots.findIndex((k) => k.offsetMin > offsetMin);
    const a = next === -1 ? knots[knots.length - 1] : knots[Math.max(0, next - 1)];
    const b = knots[next];
    const perMin = next > 0 ? (b.anchorY - a.anchorY) / (b.offsetMin - a.offsetMin) : rem(remPerMin);
    return a.anchorY + (offsetMin - a.offsetMin) * perMin;
  };
}

// Find empty stretches before, between and after cards, where longer than minBlank
function findBlanks(cards, axisStartY, axisEndY, minBlank) {
  const blanks = [];
  for (let i = 0; i <= cards.length; i++) {
    const from = i === 0 ? axisStartY : cards[i - 1].cardTop + cards[i - 1].height;
    const to = i === cards.length ? axisEndY : cards[i].cardTop;
    if (to - from > minBlank) blanks.push({ from, to });
  }
  return blanks;
}

// Clock time (minutes since midnight, fractions allowed) as minutes relative to eating
function clockToOffset(data, nowMinutes) {
  // Up to 6 hours after eating counts as this meal; later than that is waiting for the next one
  const HOURS_AFTER = 6 * 60;
  // (sooner, if the plan starts so early that the two would overlap)
  const first = Math.min(...data.steps.map((s) => s.offsetMin));
  const after = Math.min(HOURS_AFTER, Math.max(60, first - LEAD_IN_MIN + 1440));
  let now = nowMinutes - parseTimeToMinutes(data.eatTime || "18:00");
  while (now >= after) now -= 1440;
  while (now < after - 1440) now += 1440;
  return now;
}

// Offset of the step to highlight at a given clock time.
// A step stays active until the next one is due; before the first step, the first is active.
export function activeOffset(data, nowMinutes) {
  const now = clockToOffset(data, nowMinutes);
  const offsets = data.steps.map((s) => s.offsetMin).sort((a, b) => a - b);
  return offsets.filter((o) => o <= now).pop() ?? offsets[0];
}

// Pass data.nowMinutes to highlight the active step and mark the time on the axis; leave it out for a plain timeline
export function renderTimelineSVG(data) {
  const metrics = getMetrics(data);
  const { text, narrow, width, spineX, leaderWidth, cardX, cardGap, cardWidth, fontSize, badgeWidth, badgeHeight, lineHeight, boxSize } = metrics;
  const eatTotalMin = parseTimeToMinutes(data.eatTime || "18:00");

  // The axis covers every step, hidden or not
  const offsets = data.steps.map((s) => s.offsetMin);
  const minOffset = Math.min(...offsets);
  const maxOffset = Math.max(...offsets);
  const remPerMin = data.remPerMinute ?? DEFAULT_SCALE;
  // Leave out the ids in data.hidden. Their space closes up only when blank time is skipped.
  const hidden = new Set(data.hidden ?? []);
  const visible = (c) => !hidden.has(c.id);
  const steps = withProgress([...data.steps].sort((a, b) => a.offsetMin - b.offsetMin));
  const spaced = placeRows(measureRows(data.skipBlank ? steps.filter(visible) : steps, metrics), remPerMin, cardGap, minOffset);
  const placed = spaced.flatMap(({ cards, height, anchorY, cardTop }) =>
    cards.filter(visible).map((card) => ({ ...card, height, anchorY, cardTop }))
  );
  const rawForOffset = axisPosition(spaced, remPerMin, minOffset);
  const leadIn = rem(LEAD_IN_MIN * remPerMin);
  const blanks = data.skipBlank ? findBlanks(placed, -leadIn, rawForOffset(maxOffset), text(MIN_BLANK)) : [];
  const axisStart = minOffset - LEAD_IN_MIN;

  // Header: title, subtitle and legend wrap as the text grows
  const headerWidth = width - rem(narrow ? 3.5 : 6.25);
  const titleSize = text(narrow ? 1.5 : 2.25);
  const titleLines = wrapText(data.title, (l) => l.length * titleSize * 0.8 <= headerWidth);
  const subtitleLines = wrapText(data.subtitle || "", (l) => l.length * text(1) * 0.55 <= headerWidth);
  const titleY = rem(2) + titleSize;
  const subtitleY = titleY + (titleLines.length - 1) * titleSize * 1.1 + text(1.75);
  const legendY = subtitleY + Math.max(0, subtitleLines.length - 1) * text(1.25) + text(1.125);
  const catEntries = Object.entries(data.categories || {});
  const longestLabel = Math.max(...catEntries.map(([, cat]) => cat.label.length));
  const legendColWidth = Math.max(text(10.5), text(2 + longestLabel * 0.45));
  const legendCols = Math.max(1, Math.min(catEntries.length, Math.floor(headerWidth / legendColWidth)));
  const legendRows = Math.ceil(catEntries.length / legendCols);
  const legendStartX = Math.max(rem(1.75), (width - legendCols * legendColWidth) / 2);
  const ruleY = legendY + (legendRows - 1) * text(1.375) + text(0.875) + text(0.875);
  // Where the axis starts, leaving room if the first card is taller than the lead-in
  const axisTop = ruleY + text(2) + Math.max(0, -(placed[0]?.cardTop ?? 0) - leadIn - text(1.375));

  // Raw position to page position, with any skipped blanks squeezed out
  const breakHeight = text(BREAK_HEIGHT);
  const toPage = (rawY) => {
    let y = rawY;
    for (const { from, to } of blanks) {
      if (rawY >= to) y -= to - from - breakHeight;
      else if (rawY > from) y -= (rawY - from) * (1 - breakHeight / (to - from));
    }
    return axisTop + leadIn + y;
  };
  const yForOffset = (offsetMin) => toPage(rawForOffset(offsetMin));
  const breakYs = blanks.map(({ from }) => toPage(from) + breakHeight / 2);

  const laidOut = placed.map((item) => {
    const cardTop = toPage(item.cardTop);
    const anchorY = toPage(item.anchorY);
    return {
      ...item,
      anchorY,
      cardTop,
      cardCenterY: cardTop + item.height / 2,
      // Meet the card level with its time where possible
      joinY: Math.min(cardTop + item.height - text(0.5), Math.max(cardTop + text(0.5), anchorY)),
      clockLabel: formatClock(eatTotalMin + item.offsetMin, data.clock24),
    };
  });
  const lastCard = laidOut[laidOut.length - 1];
  const spineEndY = yForOffset(maxOffset);
  const totalHeight = Math.max(spineEndY, lastCard ? lastCard.cardTop + lastCard.height : 0) + rem(4.375);

  // 30-minute gridlines
  const gridParts = [];
  let lastLabelY = -Infinity;
  const startClock = eatTotalMin + axisStart;
  const endClock = eatTotalMin + maxOffset;
  for (let t = Math.ceil(startClock / 30) * 30; t <= endClock; t += 30) {
    const raw = rawForOffset(t - eatTotalMin);
    if (blanks.some(({ from, to }) => raw > from && raw < to)) continue;
    const y = toPage(raw);
    const isHour = t % 60 === 0;
    gridParts.push(
      `<line x1="${spineX}" y1="${y}" x2="${cardX + cardWidth}" y2="${y}" class="${isHour ? "grid-line" : "half-grid"}"/>`
    );
    if ((isHour || t === startClock) && y - lastLabelY >= text(1.2)) {
      lastLabelY = y;
      gridParts.push(`<text x="${spineX - (rem(0.5) + text(0.5))}" y="${y + text(0.25)}" class="axis-label">${formatClock(t, data.clock24)}</text>`);
    }
  }

  // Phase bars
  const phaseParts = (data.phases || []).map((p) => {
    const y1 = yForOffset(p.startOffsetMin);
    const y2 = yForOffset(p.endOffsetMin);
    // Centre the label in the longest stretch of bar that has no break in it
    const edges = [y1, ...breakYs.filter((y) => y > y1 && y < y2), y2];
    const spans = edges.slice(1).map((end, i) => ({ start: edges[i], length: end - edges[i] }));
    const span = spans.reduce((a, b) => (b.length > a.length ? b : a));
    const midY = span.start + span.length / 2;
    // Grow the label with the text, but only as far as the bar's own length allows
    const fitSize = (span.length - (spans.length > 1 ? text(2.5) : 0)) / (p.label.length * 0.8);
    const labelSize = Math.min(text(0.7), fitSize);
    const showLabel = labelSize >= Math.min(rem(0.5), text(0.5)); // a squeezed bar may have no room for it
    const barX = spineX + text(0.75);
    const labelX = barX + labelSize * 0.73;
    return `
      <rect x="${barX}" y="${y1}" width="${text(0.625)}" height="${Math.max(text(0.25), y2 - y1)}" rx="${text(0.3125)}" fill="${p.color}" opacity="0.22"/>
      ${showLabel ? `<text x="${labelX}" y="${midY}" class="phase-text" font-size="${labelSize}" fill="${p.color}" transform="rotate(-90 ${labelX} ${midY})" text-anchor="middle">${escapeXml(p.label)}</text>` : ""}
    `;
  });

  // Legend
  const legendParts = catEntries.map(([_, cat], idx) => {
    const x = (idx % legendCols) * legendColWidth;
    const y = Math.floor(idx / legendCols) * text(1.375);
    return `
      <rect x="${x}" y="${y}" width="${text(0.875)}" height="${text(0.875)}" rx="${text(0.1875)}" fill="${cat.color}"/>
      <text x="${x + text(1.25)}" y="${y + text(0.7)}" class="legend-text">${escapeXml(cat.label)}</text>
    `;
  });

  // "//" marks where blank time has been skipped
  const breakParts = breakYs.map((y) => {
    const x1 = spineX - text(0.75);
    const x2 = spineX + text(1.875);
    const slash = (dy) => `M ${x1},${y + text(dy + 0.375)} L ${x2},${y + text(dy - 0.375)}`;
    return `
      <rect x="${spineX - text(0.25)}" y="${y - text(0.4375)}" width="${text(1.875)}" height="${text(0.875)}" class="bg"/>
      <path d="${slash(-0.4375)} ${slash(0.4375)}" class="break"/>
    `;
  });

  // Step cards and leader lines
  const active = data.nowMinutes == null ? null : activeOffset(data, data.nowMinutes);
  const cornerRadius = text(0.5);
  const badgeRadius = text(0.3125);
  const done = new Set(data.done ?? []);
  const checkbox = (item, centreY) => {
    const { boxX, stacked } = item;
    const y = centreY - boxSize / 2;
    // Comfortable to tap, without reaching into the cards around it
    const hit = Math.max(rem(2.75), boxSize * 1.5);
    const hitWidth = Math.min(hit, 2 * (item.x + item.cardWidth - boxX - boxSize / 2) + cardGap);
    const hitHeight = Math.min(hit, stacked ? 2 * (centreY - item.cardTop) + cardGap : item.height + cardGap);
    const at = (fx, fy) => `${boxX + boxSize * fx},${y + boxSize * fy}`;
    const isDone = done.has(item.id);
    return `
      <g class="check" role="checkbox" tabindex="0" aria-checked="${isDone}" aria-label="${escapeXml(`${item.clockLabel} ${item.text}`)}" data-step="${escapeXml(item.id)}">
        <rect x="${boxX + boxSize / 2 - hitWidth / 2}" y="${centreY - hitHeight / 2}" width="${hitWidth}" height="${hitHeight}" fill="transparent"/>
        <rect x="${boxX}" y="${y}" width="${boxSize}" height="${boxSize}" rx="${boxSize * 0.2}" class="box"/>
        ${isDone ? `<path d="M ${at(0.22, 0.52)} L ${at(0.43, 0.73)} L ${at(0.78, 0.28)}" class="tick"/>` : ""}
      </g>`;
  };
  const stepParts = laidOut.map((item, i) => {
    const cat = data.categories[item.category] || { color: "#9B2226", cardFill: "#FFFFFF", cardStroke: "#E2D9C8" };
    const { anchorY, joinY, cardTop, cardCenterY, height, clockLabel, x: cardX, cardWidth, stacked, textX } = item;
    const previous = laidOut[i - 1];
    const sharesTime = previous?.offsetMin === item.offsetMin;
    const sharesRow = sharesTime && previous.cardTop === cardTop;
    const isActive = item.offsetMin === active;
    const activeClass = isActive ? " active" : "";
    // Steps at the same time have one dot between them, green once they are all done
    const allDone = laidOut.every((other) => other.offsetMin !== item.offsetMin || done.has(other.id));
    const dot = (size) => sharesTime ? "" : `<circle cx="${spineX}" cy="${anchorY}" r="${text(isActive ? 0.625 : size)}" fill="${allDone ? "#1B7A3D" : cat.color}" class="dot"/>`;
    const groupClass = done.has(item.id) ? "step done" : "step";
    // A second row at the same time branches off the first row's line
    const leaderStart = sharesTime ? spineX + leaderWidth * 0.55 : spineX;
    const leader =
      Math.abs(anchorY - joinY) < 1
        ? `M ${leaderStart},${anchorY} L ${cardX},${joinY}`
        : `M ${leaderStart},${anchorY} L ${spineX + leaderWidth * 0.55},${anchorY} L ${spineX + leaderWidth * 0.78},${joinY} L ${cardX},${joinY}`;

    // Steps left and percentage done, small in the bottom left corner. The badge moves up if it needs to.
    const progressY = cardTop + height - text(0.5);
    const progressText = `<text x="${cardX + text(stacked ? 0.875 : 0.625)}" y="${progressY}" class="progress-text">${item.progress}</text>`;
    const badgeCentreY = Math.min(cardCenterY, progressY - text(0.75) - badgeHeight / 2);

    if (item.highlight) {
      // Shrink the text if it would run into the checkbox
      const eatSize = Math.min(text(1.125), (item.boxX - textX - text(0.5)) / (item.text.length * 0.85));
      const badgeX = cardX + text(0.625);
      return `<g class="${groupClass}">
        ${sharesRow ? "" : `<path d="${leader}" class="leader"/>`}
        ${dot(0.46875)}
        <rect x="${cardX}" y="${cardTop}" width="${cardWidth}" height="${height}" rx="${cornerRadius}" fill="${cat.color}" stroke="#7A181B" class="card${activeClass}"/>
        <rect x="${badgeX}" y="${cardCenterY - badgeHeight / 2}" width="${badgeWidth}" height="${badgeHeight}" rx="${badgeRadius}" fill="#FAF6EE"/>
        <text x="${badgeX + badgeWidth / 2}" y="${cardCenterY + text(0.27)}" class="badge-text" style="fill:${cat.color}">${clockLabel}</text>
        <text x="${cardX + text(1.5) + badgeWidth}" y="${cardCenterY + text(0.375)}" class="eat-text" font-size="${eatSize}">${escapeXml(item.text)}</text>
        ${checkbox(item, cardCenterY)}
      </g>`;
    }

    const badgeX = stacked ? textX : cardX + text(0.625);
    const badgeY = stacked ? cardTop + text(0.625) : badgeCentreY - badgeHeight / 2;
    const textTop = stacked
      ? badgeY + badgeHeight + text(0.625)
      : cardCenterY - (item.lines.length * lineHeight) / 2;
    const firstLineY = textTop + fontSize;
    const textEls = item.lines
      .map((line, i) => `<text x="${textX}" y="${firstLineY + i * lineHeight}" class="body-text">${escapeXml(line)}</text>`)
      .join("\n");

    return `<g class="${groupClass}">
      ${sharesRow ? "" : `<path d="${leader}" class="leader"/>`}
      ${dot(0.375)}
      <rect x="${cardX}" y="${cardTop}" width="${cardWidth}" height="${height}" rx="${cornerRadius}" fill="${isActive ? "#FFE08A" : cat.cardFill}" stroke="${cat.cardStroke}" class="card${activeClass}"/>
      <rect x="${badgeX}" y="${badgeY}" width="${badgeWidth}" height="${badgeHeight}" rx="${badgeRadius}" fill="${cat.color}" class="badge"/>
      <text x="${badgeX + badgeWidth / 2}" y="${badgeY + badgeHeight / 2 + text(0.27)}" class="badge-text">${clockLabel}</text>
      ${textEls}
      ${progressText}
      ${checkbox(item, stacked ? badgeY + badgeHeight / 2 : cardCenterY)}
    </g>`;
  });

  // Current time, shown only while it falls within the timeline
  const nowOffset = data.nowMinutes == null ? null : clockToOffset(data, data.nowMinutes);
  let nowMark = "";
  if (nowOffset !== null && nowOffset >= axisStart && nowOffset <= maxOffset) {
    const y = yForOffset(nowOffset);
    const labelWidth = text(data.clock24 === false ? 4.2 : 3);
    const labelX = spineX - text(0.65) - labelWidth;
    nowMark = `<rect x="${labelX}" y="${y - badgeHeight / 2}" width="${labelWidth}" height="${badgeHeight}" rx="${badgeRadius}" class="now-label"/>
  <text x="${labelX + labelWidth / 2}" y="${y + text(0.27)}" class="badge-text">${formatClock(Math.floor(data.nowMinutes), data.clock24)}</text>
  <circle id="now" cx="${spineX}" cy="${y}" r="${text(0.5)}" class="now-dot"/>`;
  }

  const centred = (lines, y, step, cls) =>
    lines
      .map((l, i) => `<text x="${width / 2}" y="${y + i * step}" text-anchor="middle" class="${cls}">${escapeXml(l)}</text>`)
      .join("\n  ");
  // Text sizes are attributes on groups of the same class, so the numbers stay unitless
  const sizes = {
    title: titleSize, subtitle: text(1), "axis-label": text(0.8), "badge-text": text(0.8),
    "body-text": fontSize, "legend-text": text(0.75), "progress-text": text(0.6),
  };
  const withSizes = (svg) =>
    svg.replace(/class="([\w-]+)"/g, (m, cls) => (sizes[cls] ? `${m} font-size="${sizes[cls]}"` : m));

  return withSizes(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${totalHeight}" width="${width / UNITS_PER_REM}rem" height="${totalHeight / UNITS_PER_REM}rem">
  <defs>
    <style>
      text { font-family: ${FONT_FAMILY}; }
      .bg { fill: #FAF6EE; }
      .title { font-family: Georgia, "Times New Roman", serif; font-weight: 700; fill: #1B4332; letter-spacing: 0.04em; }
      .subtitle { font-weight: 500; fill: #9B2226; }
      .axis-label { font-weight: 600; fill: #6B705C; text-anchor: end; }
      .grid-line { stroke: #E6DFD1; stroke-width: ${text(0.0625)}; stroke-dasharray: ${text(0.25)} ${text(0.25)}; }
      .half-grid { stroke: #EFE9DC; stroke-width: ${text(0.0625)}; stroke-dasharray: ${text(0.125)} ${text(0.25)}; }
      .spine, .break { fill: none; stroke: #1B4332; stroke-width: ${text(0.1875)}; }
      .break { stroke-linecap: round; }
      .leader { fill: none; stroke: #B08968; stroke-width: ${text(0.09375)}; }
      .card { stroke-width: ${text(0.078125)}; }
      .card.active { stroke: #E0A100; stroke-width: ${text(0.3125)}; }
      .dot { stroke: #FAF6EE; stroke-width: ${text(0.125)}; }
      .check { cursor: pointer; outline: none; }
      .box { fill: #FFFFFF; stroke: #6B705C; stroke-width: ${text(0.125)}; }
      .check:focus-visible .box { stroke: #1D6FE0; stroke-width: ${text(0.25)}; }
      .tick { fill: none; stroke: #C1121F; stroke-width: ${boxSize * 0.16}; stroke-linecap: round; stroke-linejoin: round; }
      .done .card { fill: #1B7A3D; }
      .done .card:not(.active) { stroke: #0F5227; }
      .done .badge { fill: #C1121F; }
      .done .body-text, .done .progress-text { fill: #FFFFFF; }
      .now-dot { fill: #1D6FE0; stroke: #FFFFFF; stroke-width: ${text(0.1875)}; }
      .now-label { fill: #1D6FE0; }
      .badge-text { font-weight: 700; fill: #FFFFFF; text-anchor: middle; }
      .body-text { fill: #2B2D2F; }
      .progress-text { font-weight: 600; fill: #5C604F; }
      .eat-text { font-family: Georgia, "Times New Roman", serif; font-weight: 700; fill: #FFFFFF; letter-spacing: 0.11em; }
      .phase-text { font-weight: 700; letter-spacing: 0.11em; }
      .legend-text { fill: #4A4E4D; }
    </style>
  </defs>

  <rect class="bg" x="0" y="0" width="${width}" height="${totalHeight}"/>
  <rect x="${rem(1)}" y="${rem(1)}" width="${width - rem(2)}" height="${totalHeight - rem(2)}" fill="none" stroke="#D8CEBC" stroke-width="${rem(0.09375)}" rx="${rem(0.75)}"/>

  ${centred(titleLines, titleY, titleSize * 1.1, "title")}
  ${centred(subtitleLines, subtitleY, text(1.25), "subtitle")}

  <g transform="translate(${legendStartX}, ${legendY})">${legendParts.join("")}</g>
  <line x1="${rem(3.75)}" y1="${ruleY}" x2="${width - rem(3.75)}" y2="${ruleY}" stroke="#C89B3C" stroke-width="${rem(0.09375)}"/>

  <g id="grid">${gridParts.join("\n")}</g>
  <g id="phases">${phaseParts.join("\n")}</g>
  <line x1="${spineX}" y1="${axisTop}" x2="${spineX}" y2="${spineEndY}" class="spine"/>
  <g id="breaks">${breakParts.join("\n")}</g>
  <g id="steps">${stepParts.join("\n")}</g>
  ${nowMark}
</svg>`);
}
