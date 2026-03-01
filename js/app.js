/* =============================================
   KEYSTONE BUDGET — APP LOGIC
   ============================================= */

// ---- STATE ----
let expenses  = [];
let netIncome = 0;
let grossIncome = 0;
let currentTags = [];

// Default allocation buckets (user can edit/remove/add)
let buckets = [
  { id: 1, name: 'Emergency Fund',     pct: 20, color: '#4ecb8d', on: true  },
  { id: 2, name: 'Investments / TFSA', pct: 15, color: '#5b8fff', on: true  },
  { id: 3, name: 'Business Capital',   pct: 10, color: '#c8a96e', on: false },
  { id: 4, name: 'Personal Spending',  pct: 40, color: '#a855f7', on: true  },
  { id: 5, name: 'Misc / Buffer',      pct: 10, color: '#7a7885', on: true  },
];
let nextBucketId = 6;

// Chart instances
let donutChart = null;
let barChart   = null;
let lineChart  = null;

// ---- CATEGORY CONFIG ----
const catEmoji = {
  housing: '🏠', transport: '🚗', food: '🍔', health: '❤️',
  entertainment: '🎮', savings: '💰', education: '📚',
  clothing: '👕', subscriptions: '📱', other: '📦'
};

const catColors = {
  housing: '#5b8fff', transport: '#ff9f43', food: '#ee5a24',
  health: '#e05c5c', entertainment: '#a855f7', savings: '#4ecb8d',
  education: '#00cec9', clothing: '#fd79a8', subscriptions: '#6c5ce7', other: '#7a7885'
};

// ---- FORMAT ----
function fmt(n) {
  return '$' + Math.abs(n).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ---- QUEBEC TAX CALC ----
function calcFederalTax(annual) {
  const brackets = [
    { max: 57375,    rate: 0.15   },
    { max: 114750,   rate: 0.205  },
    { max: 177882,   rate: 0.26   },
    { max: 253414,   rate: 0.29   },
    { max: Infinity, rate: 0.33   }
  ];
  return calcBrackets(annual, brackets);
}

function calcProvincialTax(annual) {
  const brackets = [
    { max: 51780,    rate: 0.14   },
    { max: 103545,   rate: 0.19   },
    { max: 126000,   rate: 0.24   },
    { max: Infinity, rate: 0.2575 }
  ];
  return calcBrackets(annual, brackets);
}

function calcBrackets(income, brackets) {
  let tax = 0, prev = 0;
  for (const b of brackets) {
    if (income <= prev) break;
    tax += (Math.min(income, b.max) - prev) * b.rate;
    prev = b.max;
  }
  return tax;
}

function calcCPP(annual) {
  const max = 68500, exemption = 3500, rate = 0.0595;
  if (annual <= exemption) return 0;
  return Math.min(annual - exemption, max - exemption) * rate;
}

function calcEI(annual) {
  return Math.min(annual, 65700) * 0.0131;
}

function calculateTaxes(monthlyGross) {
  const annual = monthlyGross * 12;
  const fedAnnual  = calcFederalTax(annual);
  const provAnnual = calcProvincialTax(annual);
  const cppAnnual  = calcCPP(annual);
  const eiAnnual   = calcEI(annual);
  const qcAbatement = fedAnnual * 0.165;
  const netFedAnnual = fedAnnual - qcAbatement;
  return {
    federal:    netFedAnnual / 12,
    provincial: provAnnual / 12,
    cpp:        cppAnnual / 12,
    ei:         eiAnnual / 12,
    net: monthlyGross - (netFedAnnual + provAnnual + cppAnnual + eiAnnual) / 12
  };
}

// ---- TAG MANAGEMENT ----
function renderCurrentTags() {
  const container = document.getElementById('tags-selected');
  container.innerHTML = '';
  currentTags.forEach((tag, i) => {
    const span = document.createElement('span');
    span.className = 'selected-tag';
    span.innerHTML = `${tag}<button data-i="${i}">✕</button>`;
    span.querySelector('button').addEventListener('click', () => {
      currentTags.splice(i, 1);
      renderCurrentTags();
      syncPresetHighlights();
    });
    container.appendChild(span);
  });
}

function addTag(tag) {
  tag = tag.trim().toLowerCase();
  if (!tag || currentTags.includes(tag)) return;
  currentTags.push(tag);
  renderCurrentTags();
  syncPresetHighlights();
}

function syncPresetHighlights() {
  document.querySelectorAll('.preset-tag').forEach(el => {
    el.classList.toggle('selected-preset', currentTags.includes(el.dataset.tag));
  });
}

// ---- RENDER EXPENSES ----
function renderExpenses() {
  const list = document.getElementById('expense-list');
  list.innerHTML = '';
  if (expenses.length === 0) {
    list.innerHTML = '<p style="color:var(--muted);font-size:13px;padding:6px 0;">No expenses added yet.</p>';
    return;
  }
  expenses.forEach((exp, i) => {
    const tagsHTML = exp.tags && exp.tags.length
      ? `<div class="expense-tags">${exp.tags.map(t => `<span class="expense-tag-chip">${t}</span>`).join('')}</div>`
      : '';
    const div = document.createElement('div');
    div.className = 'expense-item';
    div.innerHTML = `
      <div class="expense-left">
        <span class="expense-emoji">${catEmoji[exp.category] || '📦'}</span>
        <div class="expense-details">
          <span class="expense-name">${exp.name}</span>
          <span class="expense-cat">${exp.category}</span>
          ${tagsHTML}
        </div>
      </div>
      <div class="expense-right">
        <span class="expense-value">-${fmt(exp.amount)}</span>
        <button class="expense-delete" data-index="${i}">✕</button>
      </div>
    `;
    list.appendChild(div);
  });
  document.querySelectorAll('.expense-delete').forEach(btn => {
    btn.addEventListener('click', () => {
      expenses.splice(+btn.dataset.index, 1);
      renderExpenses();
      updateSummary();
    });
  });
}

// ---- RENDER BUCKETS ----
function renderBuckets() {
  const list = document.getElementById('bucket-list');
  list.innerHTML = '';
  buckets.forEach((b, i) => {
    const item = document.createElement('div');
    item.className = 'bucket-item' + (b.on ? '' : ' disabled');
    item.innerHTML = `
      <button class="bucket-toggle ${b.on ? 'on' : ''}" data-id="${b.id}"></button>
      <span class="bucket-color" style="background:${b.color}"></span>
      <input class="bucket-name-input" type="text" value="${b.name}" data-id="${b.id}" />
      <input class="bucket-pct-input" type="number" value="${b.pct}" min="1" max="100" data-id="${b.id}" />
      <span class="bucket-pct-label">%</span>
      <button class="bucket-delete" data-id="${b.id}">✕</button>
    `;
    list.appendChild(item);
  });

  // Toggle
  list.querySelectorAll('.bucket-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const b = buckets.find(x => x.id === +btn.dataset.id);
      b.on = !b.on;
      renderBuckets();
      updateSummary();
    });
  });
  // Name edit
  list.querySelectorAll('.bucket-name-input').forEach(inp => {
    inp.addEventListener('change', () => {
      const b = buckets.find(x => x.id === +inp.dataset.id);
      b.name = inp.value;
    });
  });
  // Pct edit
  list.querySelectorAll('.bucket-pct-input').forEach(inp => {
    inp.addEventListener('change', () => {
      const b = buckets.find(x => x.id === +inp.dataset.id);
      b.pct = +inp.value || 0;
      checkPctWarning();
      updateSummary();
    });
  });
  // Delete
  list.querySelectorAll('.bucket-delete').forEach(btn => {
    btn.addEventListener('click', () => {
      buckets = buckets.filter(x => x.id !== +btn.dataset.id);
      renderBuckets();
      updateSummary();
    });
  });

  checkPctWarning();
}

function checkPctWarning() {
  const total = buckets.filter(b => b.on).reduce((s, b) => s + b.pct, 0);
  document.getElementById('pct-warning').classList.toggle('hidden', total <= 100);
}

// ---- SUMMARY + ALLOCATION ----
function updateSummary() {
  const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
  const remaining = netIncome - totalExpenses;

  document.getElementById('sum-net').textContent       = fmt(netIncome);
  document.getElementById('sum-expenses').textContent  = '-' + fmt(totalExpenses);
  const remEl = document.getElementById('sum-remaining');
  remEl.textContent = (remaining < 0 ? '-' : '') + fmt(remaining);
  remEl.style.color = remaining >= 0 ? 'var(--green)' : 'var(--red)';

  // Show allocation + summary sections
  document.getElementById('allocation-section').classList.remove('hidden');
  document.getElementById('summary-section').classList.remove('hidden');

  // Allocation results
  const container = document.getElementById('alloc-results');
  container.innerHTML = '';

  if (remaining <= 0) {
    container.innerHTML = '<p style="color:var(--red);font-size:13px;">No remaining balance to allocate.</p>';
    return;
  }

  const activeBuckets = buckets.filter(b => b.on);
  if (activeBuckets.length === 0) {
    container.innerHTML = '<p style="color:var(--muted);font-size:13px;">No active buckets. Toggle some on above.</p>';
    return;
  }

  const totalPct = activeBuckets.reduce((s, b) => s + b.pct, 0);

  activeBuckets.forEach(b => {
    const amount = (remaining * b.pct) / 100;
    const row = document.createElement('div');
    row.className = 'alloc-result-row';
    row.innerHTML = `
      <div class="alloc-result-label">
        <span class="alloc-result-name">${b.name} — ${fmt(amount)}</span>
        <span class="alloc-result-amt">${b.pct}%</span>
      </div>
      <div class="alloc-bar-track">
        <div class="alloc-bar-fill" style="width:0%;background:${b.color}"></div>
      </div>
    `;
    container.appendChild(row);
    setTimeout(() => {
      row.querySelector('.alloc-bar-fill').style.width = Math.min(b.pct, 100) + '%';
    }, 50);
  });

  if (totalPct < 100) {
    const leftover = remaining * (100 - totalPct) / 100;
    const note = document.createElement('p');
    note.style.cssText = 'font-size:12px;color:var(--muted);margin-top:6px';
    note.textContent = `Unallocated: ${fmt(leftover)} (${100 - totalPct}% not assigned)`;
    container.appendChild(note);
  }
}

// ---- SAVE / HISTORY ----
function getCurrentMonthKey() {
  return new Date().toLocaleString('en-CA', { month: 'long', year: 'numeric' });
}

function getHistory() {
  try { return JSON.parse(localStorage.getItem('keystone_history') || '[]'); }
  catch { return []; }
}

function saveMonth() {
  const monthKey = getCurrentMonthKey();
  const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
  const record = {
    month: monthKey,
    gross: grossIncome,
    net:   netIncome,
    expenses: [...expenses],
    total: totalExpenses,
    remaining: netIncome - totalExpenses,
    savedAt: new Date().toISOString()
  };
  const history = getHistory();
  const idx = history.findIndex(h => h.month === monthKey);
  if (idx > -1) history[idx] = record; else history.unshift(record);
  localStorage.setItem('keystone_history', JSON.stringify(history));
  showToast('Month saved ✓');
}

function renderHistory() {
  const container = document.getElementById('history-container');
  const empty     = document.getElementById('history-empty');
  const history   = getHistory();
  if (history.length === 0) {
    empty.style.display = 'block'; container.innerHTML = ''; return;
  }
  empty.style.display = 'none'; container.innerHTML = '';
  history.forEach(record => {
    const catTotals = {};
    record.expenses.forEach(e => { catTotals[e.category] = (catTotals[e.category] || 0) + e.amount; });
    const chips = Object.entries(catTotals)
      .map(([cat, amt]) => `<span class="history-cat-chip">${catEmoji[cat] || '📦'} ${cat} ${fmt(amt)}</span>`)
      .join('');
    const card = document.createElement('div');
    card.className = 'history-card';
    card.innerHTML = `
      <div class="history-month">${record.month}</div>
      <div class="history-stat"><span class="history-stat-label">Gross</span><span class="history-stat-value">${fmt(record.gross)}</span></div>
      <div class="history-stat"><span class="history-stat-label">Net After Tax</span><span class="history-stat-value" style="color:var(--green)">${fmt(record.net)}</span></div>
      <div class="history-stat"><span class="history-stat-label">Total Expenses</span><span class="history-stat-value" style="color:var(--red)">-${fmt(record.total)}</span></div>
      <div class="history-stat"><span class="history-stat-label">Remaining</span><span class="history-stat-value" style="color:${record.remaining>=0?'var(--green)':'var(--red)'}">${record.remaining<0?'-':''}${fmt(record.remaining)}</span></div>
      ${chips ? `<div class="history-categories">${chips}</div>` : ''}
    `;
    container.appendChild(card);
  });
}

// ---- CHARTS ----
function renderCharts() {
  const history = getHistory();
  const empty   = document.getElementById('charts-empty');
  const content = document.getElementById('charts-content');

  if (history.length === 0) {
    empty.classList.remove('hidden'); content.classList.add('hidden'); return;
  }
  empty.classList.add('hidden'); content.classList.remove('hidden');

  populateMonthSelects(history);
  buildDonutChart(history);
  buildBarChart(history);
  buildLineChart(history);

  document.getElementById('donut-month-select').addEventListener('change', () => buildDonutChart(history));
  document.getElementById('bar-month-select').addEventListener('change', () => buildBarChart(history));
}

function populateMonthSelects(history) {
  ['donut-month-select', 'bar-month-select'].forEach(id => {
    const sel = document.getElementById(id);
    const cur = sel.value;
    sel.innerHTML = history.map(h => `<option value="${h.month}">${h.month}</option>`).join('');
    if (cur && history.find(h => h.month === cur)) sel.value = cur;
  });
}

function getSelectedRecord(selectId, history) {
  const month = document.getElementById(selectId).value;
  return history.find(h => h.month === month) || history[0];
}

function buildDonutChart(history) {
  const record = getSelectedRecord('donut-month-select', history);
  const catTotals = {};
  record.expenses.forEach(e => { catTotals[e.category] = (catTotals[e.category] || 0) + e.amount; });

  const labels = Object.keys(catTotals);
  const data   = Object.values(catTotals);
  const colors = labels.map(l => catColors[l] || '#7a7885');

  if (donutChart) donutChart.destroy();

  const ctx = document.getElementById('donutChart').getContext('2d');
  donutChart = new Chart(ctx, {
    type: 'doughnut',
    data: { labels, datasets: [{ data, backgroundColor: colors, borderWidth: 2, borderColor: '#18181c', hoverOffset: 6 }] },
    options: {
      cutout: '68%',
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => ` ${ctx.label}: ${fmt(ctx.raw)} (${Math.round(ctx.parsed / data.reduce((a,b)=>a+b,0) * 100)}%)`
          }
        }
      }
    }
  });

  // Custom legend
  const legend = document.getElementById('donut-legend');
  legend.innerHTML = labels.map((l, i) => `
    <div class="legend-item">
      <span class="legend-dot" style="background:${colors[i]}"></span>
      ${catEmoji[l] || '📦'} ${l}
    </div>
  `).join('');
}

function buildBarChart(history) {
  const record = getSelectedRecord('bar-month-select', history);
  const totalExp = record.expenses.reduce((s, e) => s + e.amount, 0);

  if (barChart) barChart.destroy();

  const ctx = document.getElementById('barChart').getContext('2d');
  barChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: ['Gross Income', 'Net Income', 'Expenses', 'Remaining'],
      datasets: [{
        data: [record.gross, record.net, totalExp, record.remaining],
        backgroundColor: ['#5b8fff', '#4ecb8d', '#e05c5c', record.remaining >= 0 ? '#c8a96e' : '#e05c5c'],
        borderRadius: 6,
        borderSkipped: false,
      }]
    },
    options: {
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ' ' + fmt(ctx.raw) } } },
      scales: {
        x: { grid: { color: '#2e2e36' }, ticks: { color: '#7a7885', font: { size: 11 } } },
        y: { grid: { color: '#2e2e36' }, ticks: { color: '#7a7885', font: { size: 11 }, callback: v => '$' + v.toLocaleString() } }
      }
    }
  });
}

function buildLineChart(history) {
  const sorted = [...history].reverse();
  const labels = sorted.map(h => h.month);

  if (lineChart) lineChart.destroy();

  const ctx = document.getElementById('lineChart').getContext('2d');

  const makeGradient = (color) => {
    const g = ctx.createLinearGradient(0, 0, 0, 260);
    g.addColorStop(0, color + '33');
    g.addColorStop(1, color + '00');
    return g;
  };

  lineChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Net Income',
          data: sorted.map(h => h.net),
          borderColor: '#4ecb8d', backgroundColor: makeGradient('#4ecb8d'),
          tension: 0.4, fill: true, pointRadius: 4, pointBackgroundColor: '#4ecb8d',
        },
        {
          label: 'Expenses',
          data: sorted.map(h => h.total),
          borderColor: '#e05c5c', backgroundColor: makeGradient('#e05c5c'),
          tension: 0.4, fill: true, pointRadius: 4, pointBackgroundColor: '#e05c5c',
        },
        {
          label: 'Remaining',
          data: sorted.map(h => h.remaining),
          borderColor: '#c8a96e', backgroundColor: makeGradient('#c8a96e'),
          tension: 0.4, fill: true, pointRadius: 4, pointBackgroundColor: '#c8a96e',
        }
      ]
    },
    options: {
      plugins: {
        legend: { labels: { color: '#7a7885', font: { size: 12 }, boxWidth: 12, boxHeight: 12, borderRadius: 3 } },
        tooltip: { callbacks: { label: ctx => ` ${ctx.dataset.label}: ${fmt(ctx.raw)}` } }
      },
      scales: {
        x: { grid: { color: '#2e2e36' }, ticks: { color: '#7a7885', font: { size: 11 } } },
        y: { grid: { color: '#2e2e36' }, ticks: { color: '#7a7885', font: { size: 11 }, callback: v => '$' + v.toLocaleString() } }
      }
    }
  });
}

// ---- TOAST ----
function showToast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}

// ---- INIT ----
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('current-month-title').textContent =
    new Date().toLocaleString('en-CA', { month: 'long', year: 'numeric' });

  renderBuckets();
  renderExpenses();

  // NAV
  document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', () => {
      document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
      document.querySelectorAll('.page').forEach(p => { p.classList.remove('active'); p.classList.add('hidden'); });
      item.classList.add('active');
      const page = document.getElementById('page-' + item.dataset.page);
      page.classList.remove('hidden'); page.classList.add('active');
      if (item.dataset.page === 'history') renderHistory();
      if (item.dataset.page === 'charts')  renderCharts();
    });
  });

  // CALCULATE
  document.getElementById('calc-btn').addEventListener('click', () => {
    const val = parseFloat(document.getElementById('gross-income').value);
    if (!val || val <= 0) { showToast('Enter a valid income amount.'); return; }
    grossIncome = val;
    const taxes = calculateTaxes(val);
    netIncome = taxes.net;
    document.getElementById('fed-tax').textContent  = '-' + fmt(taxes.federal);
    document.getElementById('prov-tax').textContent = '-' + fmt(taxes.provincial);
    document.getElementById('cpp').textContent      = '-' + fmt(taxes.cpp);
    document.getElementById('ei').textContent       = '-' + fmt(taxes.ei);
    document.getElementById('net-income').textContent = fmt(taxes.net);
    document.getElementById('tax-card').classList.remove('hidden');
    document.getElementById('expenses-section').classList.remove('hidden');
    updateSummary();
  });

  // ADD EXPENSE TOGGLE
  document.getElementById('add-expense-btn').addEventListener('click', () => {
    const form = document.getElementById('add-expense-form');
    form.classList.toggle('hidden');
    if (!form.classList.contains('hidden')) {
      currentTags = []; renderCurrentTags(); syncPresetHighlights();
    }
  });

  document.getElementById('cancel-expense').addEventListener('click', () => {
    document.getElementById('add-expense-form').classList.add('hidden');
  });

  // TAG INPUT — Enter key
  document.getElementById('tag-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addTag(e.target.value);
      e.target.value = '';
    }
  });

  // PRESET TAGS
  document.querySelectorAll('.preset-tag').forEach(el => {
    el.addEventListener('click', () => {
      const tag = el.dataset.tag;
      if (currentTags.includes(tag)) {
        currentTags = currentTags.filter(t => t !== tag);
      } else {
        addTag(tag);
      }
      renderCurrentTags();
      syncPresetHighlights();
    });
  });

  // CONFIRM EXPENSE
  document.getElementById('confirm-expense').addEventListener('click', () => {
    const name   = document.getElementById('expense-name').value.trim();
    const amount = parseFloat(document.getElementById('expense-amount').value);
    const cat    = document.getElementById('expense-category').value;
    if (!name || !amount || amount <= 0) { showToast('Fill in expense name and amount.'); return; }
    expenses.push({ name, amount, category: cat, tags: [...currentTags] });
    document.getElementById('expense-name').value = '';
    document.getElementById('expense-amount').value = '';
    currentTags = []; renderCurrentTags(); syncPresetHighlights();
    document.getElementById('add-expense-form').classList.add('hidden');
    renderExpenses();
    updateSummary();
  });

  // ADD BUCKET
  document.getElementById('add-bucket-btn').addEventListener('click', () => {
    document.getElementById('add-bucket-form').classList.toggle('hidden');
  });

  document.getElementById('cancel-bucket').addEventListener('click', () => {
    document.getElementById('add-bucket-form').classList.add('hidden');
  });

  document.getElementById('confirm-bucket').addEventListener('click', () => {
    const name = document.getElementById('bucket-name').value.trim();
    const pct  = parseFloat(document.getElementById('bucket-pct').value);
    if (!name || !pct || pct <= 0) { showToast('Enter bucket name and %'); return; }
    const colors = ['#5b8fff','#ff9f43','#00cec9','#fd79a8','#6c5ce7','#a29bfe'];
    buckets.push({ id: nextBucketId++, name, pct, color: colors[buckets.length % colors.length], on: true });
    document.getElementById('bucket-name').value = '';
    document.getElementById('bucket-pct').value  = '';
    document.getElementById('add-bucket-form').classList.add('hidden');
    renderBuckets();
    updateSummary();
  });

  // SAVE
  document.getElementById('save-month-btn').addEventListener('click', () => {
    if (!grossIncome) { showToast('Calculate your income first.'); return; }
    saveMonth();
  });

  // CLEAR HISTORY
  document.getElementById('clear-history-btn').addEventListener('click', () => {
    if (confirm('Clear all saved months? This cannot be undone.')) {
      localStorage.removeItem('keystone_history');
      renderHistory();
      showToast('History cleared.');
    }
  });
});