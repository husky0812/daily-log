import { formatDuration, formatHours, minutesToTime, timeToSleepAxisMin } from './time.js';
import { esc, fmtCurrency } from './ui-helpers.js';

function emptyChart(msg = '此期間尚無足夠資料') {
  return `<div class="chart-empty">${esc(msg)}</div>`;
}

/**
 * Interactive range bar chart showing bedtime -> wake-up schedule drift across days.
 */
export function renderSleepRangeChart(daily) {
  const hasAny = daily.some((d) => d.sleep);
  if (!hasAny) return emptyChart('尚未記錄主睡眠區間');

  const W = 340;
  const H = 178;
  const padL = 36;
  const padR = 8;
  const padT = 14;
  const padB = 26;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const axisMin = 21 * 60; // 21:00 default bottom bound
  const axisMax = 37 * 60; // 13:00 next day default top bound

  const rawMin = Math.min(
    axisMin,
    ...daily.filter((d) => d.sleep).map((d) => timeToSleepAxisMin(d.sleep.bedTime) - 30)
  );
  const rawMax = Math.max(
    axisMax,
    ...daily.filter((d) => d.sleep).map((d) => timeToSleepAxisMin(d.sleep.wakeTime) + 30)
  );
  const minBound = Math.max(12 * 60, Math.floor(rawMin / 120) * 120);
  const maxBound = Math.min(39 * 60, Math.ceil(rawMax / 120) * 120);
  const span = Math.max(240, maxBound - minBound);

  const yOf = (val) => padT + ((val - minBound) / span) * innerH;

  // Grid lines every 4 hours
  let grid = '';
  for (let t = minBound; t <= maxBound; t += 240) {
    const y = yOf(t);
    const label = minutesToTime(t);
    grid += `
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.07)" stroke-dasharray="2 3"/>
      <text x="${padL - 6}" y="${(y + 3).toFixed(1)}" fill="#71717a" font-size="9" text-anchor="end" font-variant-numeric="tabular-nums">${label}</text>
    `;
  }

  const step = innerW / daily.length;
  const barW = Math.max(3, Math.min(18, step * 0.56));
  const showEvery = daily.length <= 7 ? 1 : daily.length <= 14 ? 2 : Math.ceil(daily.length / 6);

  let bars = '';
  daily.forEach((d, i) => {
    const cx = padL + step * i + step / 2;
    if (d.sleep) {
      const s = timeToSleepAxisMin(d.sleep.bedTime);
      let e = timeToSleepAxisMin(d.sleep.wakeTime);
      if (e <= s) e = s + d.sleep.durationMinutes;
      const y1 = Math.max(padT, Math.min(padT + innerH, yOf(s)));
      const y2 = Math.max(padT, Math.min(padT + innerH, yOf(e)));
      const h = Math.max(4, y2 - y1);
      const q = d.sleep.quality ?? 80;
      const opacity = (0.45 + (q / 100) * 0.55).toFixed(2);
      const tip = `${d.shortLabel}｜${d.sleep.bedTime} → ${d.sleep.wakeTime}｜${formatDuration(d.sleep.durationMinutes)}${d.sleep.quality != null ? `｜${d.sleep.quality} 分` : ''}`;
      bars += `
        <g class="chart-hit" data-chart-tip="${esc(tip)}" tabindex="0">
          <rect x="${(cx - step / 2).toFixed(1)}" y="${padT}" width="${step.toFixed(1)}" height="${innerH}" fill="transparent"/>
          <rect x="${(cx - barW / 2).toFixed(1)}" y="${y1.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(4, barW / 2).toFixed(1)}" fill="#f5f5f7" fill-opacity="${opacity}"/>
        </g>
      `;
    }
    if (i % showEvery === 0 || i === daily.length - 1) {
      const lbl = daily.length <= 7 ? d.shortLabel : d.date.slice(8).replace(/^0/, '');
      bars += `<text x="${cx.toFixed(1)}" y="${H - 8}" fill="#71717a" font-size="9" text-anchor="middle" font-variant-numeric="tabular-nums">${lbl}</text>`;
    }
  });

  return `
    <div class="chart-wrap">
      <div class="chart-tip-readout" data-tip-box>點按長條查看當日入睡與起床時間</div>
      <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="睡眠區間圖">
        ${grid}
        ${bars}
      </svg>
    </div>
  `;
}

/**
 * Dual trend line chart for Sleep Quality (solid white) & Mental Energy (dashed gray), 0-100 scale.
 */
export function renderScoreTrendChart(daily) {
  const hasQ = daily.some((d) => d.sleepQuality != null);
  const hasE = daily.some((d) => d.energyAvg != null);
  if (!hasQ && !hasE) return emptyChart('尚未記錄睡眠分數或精神狀況');

  const W = 340;
  const H = 160;
  const padL = 28;
  const padR = 10;
  const padT = 14;
  const padB = 26;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const xOf = (i) => padL + (daily.length <= 1 ? innerW / 2 : (i / (daily.length - 1)) * innerW);
  const yOf = (v) => padT + innerH - (Math.max(0, Math.min(100, v)) / 100) * innerH;

  let grid = '';
  for (const val of [0, 25, 50, 75, 100]) {
    const y = yOf(val);
    grid += `
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.06)"/>
      <text x="${padL - 6}" y="${(y + 3).toFixed(1)}" fill="#71717a" font-size="9" text-anchor="end" font-variant-numeric="tabular-nums">${val}</text>
    `;
  }

  const buildPath = (key) => {
    const pts = [];
    daily.forEach((d, i) => {
      if (d[key] != null) pts.push({ x: xOf(i), y: yOf(d[key]), v: d[key], d });
    });
    if (pts.length === 0) return { path: '', pts };
    const path = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    return { path, pts };
  };

  const qSeries = buildPath('sleepQuality');
  const eSeries = buildPath('energyAvg');

  const showEvery = daily.length <= 7 ? 1 : daily.length <= 14 ? 2 : Math.ceil(daily.length / 6);
  let labels = '';
  let hits = '';
  daily.forEach((d, i) => {
    const x = xOf(i);
    if (i % showEvery === 0 || i === daily.length - 1) {
      const lbl = daily.length <= 7 ? d.shortLabel : d.date.slice(8).replace(/^0/, '');
      labels += `<text x="${x.toFixed(1)}" y="${H - 8}" fill="#71717a" font-size="9" text-anchor="middle" font-variant-numeric="tabular-nums">${lbl}</text>`;
    }
    if (d.sleepQuality != null || d.energyAvg != null) {
      const parts = [d.shortLabel];
      if (d.sleepQuality != null) parts.push(`睡眠 ${d.sleepQuality}`);
      if (d.energyAvg != null) parts.push(`精神 ${d.energyAvg}`);
      const w = innerW / Math.max(daily.length, 1);
      hits += `<rect class="chart-hit" data-chart-tip="${esc(parts.join('｜'))}" x="${(x - w / 2).toFixed(1)}" y="${padT}" width="${w.toFixed(1)}" height="${innerH}" fill="transparent"/>`;
    }
  });

  return `
    <div class="chart-wrap">
      <div class="chart-legend-row">
        <span class="chart-legend"><i class="legend-line legend-line--solid"></i>睡眠分數</span>
        <span class="chart-legend"><i class="legend-line legend-line--dash"></i>精神狀況</span>
      </div>
      <div class="chart-tip-readout" data-tip-box>點按日期檢視分數</div>
      <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="睡眠與精神分數趨勢">
        ${grid}
        ${eSeries.path ? `<path d="${eSeries.path}" fill="none" stroke="#8e8e98" stroke-width="1.75" stroke-dasharray="4 3" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
        ${qSeries.path ? `<path d="${qSeries.path}" fill="none" stroke="#f5f5f7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
        ${eSeries.pts.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.6" fill="#0e0e10" stroke="#a1a1aa" stroke-width="1.5"/>`).join('')}
        ${qSeries.pts.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.8" fill="#f5f5f7"/>`).join('')}
        ${labels}
        ${hits}
      </svg>
    </div>
  `;
}

/**
 * Clean monochrome vertical bar chart for focus hours, expenses, or exercise minutes.
 */
export function renderBarChart(daily, { key, unitLabel, formatValue, emptyText, accent = '#f5f5f7' }) {
  const maxVal = Math.max(0, ...daily.map((d) => Number(d[key] || 0)));
  if (maxVal <= 0) return emptyChart(emptyText);

  const W = 340;
  const H = 152;
  const padL = 34;
  const padR = 8;
  const padT = 14;
  const padB = 26;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const yOf = (v) => padT + innerH - (v / maxVal) * innerH;
  const midVal = maxVal / 2;

  const fmtTick = (v) => {
    if (unitLabel === 'NT$') return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`;
    if (Number.isInteger(v)) return `${v}`;
    return v.toFixed(1);
  };

  const grid = `
    <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="rgba(255,255,255,0.06)"/>
    <text x="${padL - 5}" y="${padT + 3}" fill="#71717a" font-size="9" text-anchor="end" font-variant-numeric="tabular-nums">${fmtTick(maxVal)}</text>
    <line x1="${padL}" y1="${yOf(midVal).toFixed(1)}" x2="${W - padR}" y2="${yOf(midVal).toFixed(1)}" stroke="rgba(255,255,255,0.04)" stroke-dasharray="2 3"/>
    <text x="${padL - 5}" y="${(yOf(midVal) + 3).toFixed(1)}" fill="#71717a" font-size="9" text-anchor="end" font-variant-numeric="tabular-nums">${fmtTick(midVal)}</text>
    <line x1="${padL}" y1="${padT + innerH}" x2="${W - padR}" y2="${padT + innerH}" stroke="rgba(255,255,255,0.1)"/>
  `;

  const step = innerW / daily.length;
  const barW = Math.max(3, Math.min(20, step * 0.58));
  const showEvery = daily.length <= 7 ? 1 : daily.length <= 14 ? 2 : Math.ceil(daily.length / 6);

  let bars = '';
  daily.forEach((d, i) => {
    const val = Number(d[key] || 0);
    const cx = padL + step * i + step / 2;
    const h = val > 0 ? Math.max(3, (val / maxVal) * innerH) : 0;
    const y = padT + innerH - h;
    const tip = `${d.shortLabel}｜${val > 0 ? formatValue(val) : '無紀錄'}`;

    bars += `
      <g class="chart-hit" data-chart-tip="${esc(tip)}" tabindex="0">
        <rect x="${(cx - step / 2).toFixed(1)}" y="${padT}" width="${step.toFixed(1)}" height="${innerH}" fill="transparent"/>
        ${val > 0 ? `<rect x="${(cx - barW / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(3.5, barW / 2).toFixed(1)}" fill="${accent}"/>` : `<rect x="${(cx - barW / 2).toFixed(1)}" y="${(padT + innerH - 2).toFixed(1)}" width="${barW.toFixed(1)}" height="2" rx="1" fill="rgba(255,255,255,0.1)"/>`}
      </g>
    `;
    if (i % showEvery === 0 || i === daily.length - 1) {
      const lbl = daily.length <= 7 ? d.shortLabel : d.date.slice(8).replace(/^0/, '');
      bars += `<text x="${cx.toFixed(1)}" y="${H - 8}" fill="#71717a" font-size="9" text-anchor="middle" font-variant-numeric="tabular-nums">${lbl}</text>`;
    }
  });

  return `
    <div class="chart-wrap">
      <div class="chart-tip-readout" data-tip-box>點按長條查看數值</div>
      <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="${esc(unitLabel)}趨勢圖">
        ${grid}
        ${bars}
      </svg>
    </div>
  `;
}

export function renderBreakdownList(items, mode = 'hours') {
  if (!items || items.length === 0) {
    return `<p class="muted-note">尚無分類資料</p>`;
  }
  const shades = ['#f5f5f7', '#d4d4d8', '#a1a1aa', '#71717a', '#52525b', '#3f3f46'];
  const stacked = items
    .map(
      (it, i) =>
        `<span class="stack-seg" style="width:${Math.max(1.5, it.percent)}%;background:${shades[i % shades.length]}"></span>`
    )
    .join('');

  const rows = items
    .map((it, i) => {
      const valText =
        mode === 'currency'
          ? fmtCurrency(it.value)
          : mode === 'minutes'
            ? `${Math.round(it.value)} 分`
            : `${formatHours(it.value)} hr`;
      return `
        <div class="breakdown-row">
          <div class="breakdown-left">
            <span class="breakdown-dot" style="background:${shades[i % shades.length]}"></span>
            <span class="breakdown-name">${esc(it.label)}</span>
          </div>
          <div class="breakdown-right">
            <span class="breakdown-val tabular">${valText}</span>
            <span class="breakdown-pct tabular">${it.percent}%</span>
          </div>
        </div>
      `;
    })
    .join('');

  return `
    <div class="stack-bar" aria-hidden="true">${stacked}</div>
    <div class="breakdown-list">${rows}</div>
  `;
}

export function wireChartInteractions(container) {
  container.querySelectorAll('.chart-wrap').forEach((wrap) => {
    const tipBox = wrap.querySelector('[data-tip-box]');
    if (!tipBox) return;
    wrap.querySelectorAll('.chart-hit').forEach((hit) => {
      const show = () => {
        tipBox.textContent = hit.getAttribute('data-chart-tip') || '';
        tipBox.classList.add('is-active');
      };
      hit.addEventListener('click', show);
      hit.addEventListener('mouseenter', show);
      hit.addEventListener('focus', show);
    });
  });
}
