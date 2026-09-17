// The Dashboard's "By status" chart. Split out of render-dashboard.js so
// that file stays under the project's 500-line limit, and because the
// donut's segment math doesn't belong mixed in with panel assembly.
//
// Renders the five fixed statuses as a donut (not a solid pie -- see
// donut-center) with a mandatory legend, a 2px surface-color gap between
// segments, and a hover/focus tooltip per segment. Colors come from the
// --status-*-fill/text/soft tokens in variables.css, which this file and
// table.css's .select-* rules both read, so the chart and the status
// select agree on what each status looks like.
import { STATUSES, escapeHtml } from "./utils.js";

// Slice order is fixed and semantic (Not Started, In Progress, Done, On
// Hold, Cancelled) -- not sorted by count. This is the order that keeps
// every adjacent pair colorblind-separable (it puts Done between the amber
// and the indigo), so a status's position never moves just because its
// count changed. If a status has zero tasks its slice is omitted, but the
// remaining slices keep their position in this order, not renumbered.
const SIZE = 168;
const STROKE = 28;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
// The mark spec's 2px surface gap between adjacent segments, converted to
// the angle it occupies on this ring's circumference.
const GAP_DEG = (2 / CIRCUMFERENCE) * 360;

function statusSlug(status) {
  return status.toLowerCase().replaceAll(" ", "-");
}

// Each status's fraction is independently rounded, so naive rounding can
// display e.g. 33% + 33% + 34% = 100% (fine) or 33% + 33% + 33% = 99%
// (not fine, for a total the reader expects to sum to 100). Largest-
// remainder: take the floor of every percentage, then hand the leftover
// whole points to whichever statuses' fractional parts were closest to
// rounding up, largest first.
function roundPercentages(counts, total) {
  if (!total) return counts.map(() => 0);
  const raw = counts.map((c) => (c / total) * 100);
  const floors = raw.map(Math.floor);
  const remainder = 100 - floors.reduce((sum, f) => sum + f, 0);
  const byRemainingFraction = raw
    .map((value, i) => ({ i, frac: value - Math.floor(value) }))
    .sort((a, b) => b.frac - a.frac);
  const result = [...floors];
  for (let k = 0; k < remainder; k++) {
    result[byRemainingFraction[k].i] += 1;
  }
  return result;
}

function buildSegments(items, total) {
  // One <circle> per segment, all sharing a radius, distinguished by
  // stroke-dasharray/offset -- the simplest way to draw clean arcs with
  // gaps without a charting library. rotate(-90) in the base transform
  // (folded into `rotation` below) starts the first segment at 12 o'clock.
  let angleCursor = 0;
  return items
    .map((item) => {
      const sweep = (item.count / total) * 360;
      // Subtracting the gap from the drawn arc (rather than drawing the
      // full sweep and overlaying a gap) is also what keeps a single
      // status holding every task from rendering as a hairline: with one
      // segment, sweep is a full 360 and this still carves out exactly one
      // GAP_DEG-wide notch, giving a clean ring with one visible seam
      // instead of an unbroken circle whose stroke-dasharray degenerates.
      const drawAngle = Math.max(sweep - GAP_DEG, 0);
      const drawLength = (drawAngle / 360) * CIRCUMFERENCE;
      const gapLength = Math.max(CIRCUMFERENCE - drawLength, 0);
      const rotation = angleCursor + (sweep - drawAngle) / 2 - 90;
      angleCursor += sweep;

      const label = `${item.status}: ${item.count} task${item.count === 1 ? "" : "s"} (${item.pct}%)`;
      return `
        <circle
          class="donut-segment"
          data-status="${escapeHtml(item.status)}"
          data-count="${item.count}"
          data-pct="${item.pct}"
          cx="${SIZE / 2}" cy="${SIZE / 2}" r="${RADIUS}"
          fill="none"
          style="stroke: var(--status-${item.slug}-fill)"
          stroke-width="${STROKE}"
          stroke-dasharray="${drawLength} ${gapLength}"
          transform="rotate(${rotation} ${SIZE / 2} ${SIZE / 2})"
          tabindex="0"
          role="img"
          aria-label="${escapeHtml(label)}"
        ></circle>`;
    })
    .join("");
}

function buildLegend(items) {
  return items
    .map(
      (item) => `
      <li class="donut-legend-row">
        <span class="donut-swatch" style="background: var(--status-${item.slug}-fill)"></span>
        <span class="donut-legend-label">${escapeHtml(item.status)}</span>
        <span class="donut-legend-count">${item.count}</span>
        <span class="donut-legend-pct">${item.pct}%</span>
      </li>`
    )
    .join("");
}

// rows: the API's by_status shape, [{status, count}]. Returns the markup
// for the whole panel body (chart + legend); initStatusDonut() wires up
// the hover/focus tooltip afterwards, once this is in the DOM.
export function renderStatusDonut(rows) {
  const countByStatus = new Map(rows.map((r) => [r.status, r.count]));
  const total = rows.reduce((sum, r) => sum + r.count, 0);
  if (!total) return '<p class="empty">No data yet.</p>';

  const counts = STATUSES.map((status) => countByStatus.get(status) || 0);
  const pcts = roundPercentages(counts, total);
  const items = STATUSES.map((status, i) => ({
    status,
    slug: statusSlug(status),
    count: counts[i],
    pct: pcts[i],
  }));

  const present = items.filter((item) => item.count > 0);

  return `
    <div class="donut-panel-body">
      <div class="donut-wrap">
        <svg class="donut-chart" viewBox="0 0 ${SIZE} ${SIZE}" aria-hidden="true">
          ${buildSegments(present, total)}
        </svg>
        <div class="donut-center">
          <span class="donut-total">${total}</span>
          <span class="donut-total-label">tasks</span>
        </div>
        <div class="donut-tooltip" hidden></div>
      </div>
      <ul class="donut-legend">
        ${buildLegend(present)}
      </ul>
    </div>`;
}

// Called after renderStatusDonut()'s markup is in the DOM (innerHTML wiring
// doesn't survive being set as a string, same reason render-tasks.js wires
// its .edit-status listeners after the fact). Wires a shared tooltip to
// every segment's pointer and keyboard focus events.
export function initStatusDonut(container) {
  const tooltip = container.querySelector(".donut-tooltip");
  const segments = container.querySelectorAll(".donut-segment");
  if (!tooltip || !segments.length) return;

  function show(el, x, y) {
    // Built with textContent/DOM nodes rather than an innerHTML template --
    // status is a fixed server-side enum here, but the tooltip is shared
    // wiring and this is the safe default regardless of what feeds it.
    tooltip.textContent = "";
    const label = document.createElement("span");
    label.className = "donut-tooltip-label";
    label.textContent = el.dataset.status;
    const value = document.createElement("strong");
    const count = Number(el.dataset.count);
    value.textContent = `${count} task${count === 1 ? "" : "s"} · ${el.dataset.pct}%`;
    tooltip.append(label, value);
    tooltip.style.left = `${x}px`;
    tooltip.style.top = `${y}px`;
    tooltip.hidden = false;
    el.classList.add("is-hovered");
  }

  function hide(el) {
    tooltip.hidden = true;
    el.classList.remove("is-hovered");
  }

  segments.forEach((el) => {
    el.addEventListener("pointerenter", (e) => show(el, e.clientX + 14, e.clientY + 14));
    el.addEventListener("pointermove", (e) => show(el, e.clientX + 14, e.clientY + 14));
    el.addEventListener("pointerleave", () => hide(el));
    el.addEventListener("focus", () => {
      const rect = el.getBoundingClientRect();
      show(el, rect.left + rect.width / 2, rect.top);
    });
    el.addEventListener("blur", () => hide(el));
  });
}
