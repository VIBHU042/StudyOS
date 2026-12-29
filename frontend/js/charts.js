// Clean, crisp SVG charts for StudyOS v2
window.StudyCharts = (function () {
  function progressRing(pct, size = 104, stroke = 8) {
    const clamped = Math.max(0, Math.min(100, Math.round(pct || 0)));
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const offset = c * (1 - clamped / 100);
    const color = clamped >= 100 ? 'var(--ok)' : 'var(--accent)';
    return `
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-label="${clamped}% complete">
        <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--chart-track)" stroke-width="${stroke}" />
        <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}"
          stroke-linecap="round" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"
          transform="rotate(-90 ${size / 2} ${size / 2})" style="transition:stroke-dashoffset .4s ease" />
        <text x="50%" y="50%" text-anchor="middle" dominant-baseline="central"
          fill="var(--text)" font-family="var(--font-mono)" font-size="${Math.round(size * 0.21)}" font-weight="700">${clamped}%</text>
      </svg>`;
  }

  function barChart(items, opts = {}) {
    const h = opts.height || 175;
    const padL = 34, padR = 12, padT = 14, padB = 28;
    const w = opts.width || 560;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;
    const maxVal = Math.max(opts.minMax || 1, ...items.map(d => d.value || 0));
    const niceMax = opts.unit === 'h' ? Math.ceil(maxVal) : Math.ceil(maxVal / 10) * 10 || 100;
    const step = innerW / Math.max(1, items.length);
    const barW = Math.min(34, Math.max(8, step * 0.56));
    const color = opts.color || 'var(--chart-1)';

    const gridLines = [0, 0.5, 1].map(f => {
      const y = padT + innerH * (1 - f);
      const val = opts.unit === 'h' ? `${(niceMax * f).toFixed(niceMax < 4 && f === 0.5 ? 1 : 0)}h` : `${Math.round(niceMax * f)}${opts.unit || ''}`;
      return `
        <line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="var(--border)" stroke-width="1" stroke-dasharray="${f === 0 ? '' : '3 3'}" />
        <text x="${padL - 7}" y="${y}" text-anchor="end" dominant-baseline="central" fill="var(--text-muted)" font-size="11" font-family="var(--font-mono)">${val}</text>`;
    }).join('');

    const bars = items.map((d, i) => {
      const val = Math.max(0, d.value || 0);
      const bh = niceMax > 0 ? Math.max(val > 0 ? 2 : 0, (val / niceMax) * innerH) : 0;
      const x = padL + i * step + (step - barW) / 2;
      const y = padT + innerH - bh;
      const showLabel = items.length <= 14 || i % Math.ceil(items.length / 10) === 0 || i === items.length - 1;
      const lbl = showLabel ? `<text x="${x + barW / 2}" y="${h - 8}" text-anchor="middle" fill="var(--text-muted)" font-size="11">${d.label}</text>` : '';
      return `
        <g>
          <rect x="${x}" y="${y}" width="${barW}" height="${bh}" rx="4" fill="${d.highlight ? 'var(--ok)' : color}" opacity="${val > 0 ? 0.92 : 0.12}">
            <title>${d.title || `${d.label}: ${d.value}${opts.unit || ''}`}</title>
          </rect>
          ${lbl}
        </g>`;
    }).join('');

    return `<svg class="chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${opts.ariaLabel || 'Bar chart'}">${gridLines}${bars}</svg>`;
  }

  function lineChart(points, opts = {}) {
    if (!points.length) {
      return `<div class="empty-state" style="padding:28px 16px"><p style="margin:0">Add at least two tests to view a score trend.</p></div>`;
    }
    const w = opts.width || 560, h = opts.height || 175;
    const padL = 38, padR = 16, padT = 16, padB = 28;
    const innerW = w - padL - padR, innerH = h - padT - padB;
    const maxVal = 100;

    const grid = [0, 50, 100].map(v => {
      const y = padT + innerH * (1 - v / maxVal);
      return `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="var(--border)" stroke-width="1" stroke-dasharray="${v === 0 ? '' : '3 3'}" />
              <text x="${padL - 7}" y="${y}" text-anchor="end" dominant-baseline="central" fill="var(--text-muted)" font-size="11" font-family="var(--font-mono)">${v}%</text>`;
    }).join('');

    const coords = points.map((p, i) => {
      const x = points.length === 1 ? padL + innerW / 2 : padL + (i / (points.length - 1)) * innerW;
      const y = padT + innerH * (1 - Math.max(0, Math.min(100, p.value)) / maxVal);
      return { x, y, ...p };
    });

    const poly = coords.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    const area = coords.length > 1
      ? `<polygon points="${coords[0].x},${padT + innerH} ${poly} ${coords[coords.length - 1].x},${padT + innerH}" fill="var(--accent)" opacity="0.08" />`
      : '';
    const line = coords.length > 1
      ? `<polyline points="${poly}" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" />`
      : '';
    const dots = coords.map(c => `
      <g>
        <circle cx="${c.x}" cy="${c.y}" r="4.5" fill="var(--surface)" stroke="var(--accent)" stroke-width="2.2">
          <title>${c.title || `${c.label}: ${c.value}%`}</title>
        </circle>
        <text x="${c.x}" y="${h - 8}" text-anchor="middle" fill="var(--text-muted)" font-size="11">${c.label}</text>
      </g>`).join('');

    return `<svg class="chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${opts.ariaLabel || 'Trend chart'}">${grid}${area}${line}${dots}</svg>`;
  }

  return { progressRing, barChart, lineChart };
})();
