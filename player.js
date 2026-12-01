const elements = Object.fromEntries(
  ['status', 'position', 'digits', 'play', 'play-icon', 'play-label', 'reset',
    'speed', 'speed-number', 'slower', 'faster', 'interval'].map(id => [id, document.getElementById(id)]),
);
const presets = [...document.querySelectorAll('[data-rate]')];
const formatter = new Intl.NumberFormat('ja-JP');
const minSpeed = Number(elements.speed.min);
const maxSpeed = Number(elements.speed.max);
const columns = 10;
const visibleRows = 5;

let speed = Number(elements.speed.value);
try {
  const saved = Number(localStorage.getItem('endless-pi-speed'));
  if (saved >= minSpeed && saved <= maxSpeed) speed = saved;
} catch { /* Storage is optional. */ }

let digits = piText(1024);
let worker;
let computing = false;
let playing = false;
let paused = false;
let pausedAt = 0;
let timer;
let animation;
let nextIndex = 0;
let nextStart = 0;
let current;
let firstVisibleRow = -1;
let renderedIndex = -1;
let activeCell;

function prepareDigits(index) {
  if (digits.length - index > 256 || computing) return;
  const precision = (digits.length - 2) * 2;
  if (!worker) {
    try {
      const code = `${piText.toString()}\nself.onmessage = ({ data }) => self.postMessage(piText(data));`;
      const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
      try {
        worker = new Worker(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      worker.onmessage = ({ data }) => {
        computing = false;
        digits = data;
        renderPosition(true);
      };
      worker.onerror = () => {
        worker.terminate();
        worker = undefined;
        computing = false;
        digits = piText((digits.length - 2) * 2);
        renderPosition(true);
      };
    } catch {
      digits = piText(precision);
      renderPosition(true);
      return;
    }
  }
  computing = true;
  worker.postMessage(precision);
}

function advance(now) {
  prepareDigits(nextIndex);
  if (now < nextStart || nextIndex >= digits.length) return;
  const beat = 60_000 / speed;
  // Preserve the cadence under normal timer jitter without skipping late digits.
  nextStart = Math.max(nextStart + beat, now + beat * 0.85);
  current = { index: nextIndex++, start: now, end: nextStart };
}

function drawFrame() {
  renderPosition();
  animation = requestAnimationFrame(drawFrame);
}

function renderPosition(force = false) {
  const index = current?.index ?? 0;
  const firstRow = Math.max(0, Math.floor(index / columns) - 1);
  if (force || firstRow !== firstVisibleRow) {
    const rows = document.createDocumentFragment();
    for (let rowIndex = firstRow; rowIndex < firstRow + visibleRows; rowIndex++) {
      const row = document.createElement('div');
      row.className = 'digit-row';
      const start = rowIndex * columns;
      const label = document.createElement('span');
      label.className = 'row-number';
      label.textContent = rowIndex === 0 ? '先頭' : formatter.format(start - 1);
      if (rowIndex > 0) label.setAttribute('aria-label', `小数第${start - 1}桁から`);
      const rowDigits = document.createElement('div');
      rowDigits.className = 'row-digits';
      for (let offset = 0; offset < columns; offset++) {
        const cell = document.createElement('span');
        cell.className = 'digit';
        cell.dataset.index = start + offset;
        cell.textContent = digits[start + offset] ?? '';
        rowDigits.append(cell);
      }
      row.append(label, rowDigits);
      rows.append(row);
    }
    elements.digits.replaceChildren(rows);
    firstVisibleRow = firstRow;
    renderedIndex = -1;
  }

  if (index !== renderedIndex) {
    for (const cell of elements.digits.querySelectorAll('.digit')) {
      const cellIndex = Number(cell.dataset.index);
      cell.classList.toggle('is-read', cellIndex < index);
      cell.classList.toggle('is-active', cellIndex === index);
      cell.removeAttribute('aria-current');
      if (cellIndex === index) activeCell = cell;
    }
    activeCell.setAttribute('aria-current', 'true');
    for (const row of elements.digits.children) row.classList.toggle('is-current', row.contains(activeCell));
    elements.position.textContent = index < 2
      ? ['整数部', '小数点'][index]
      : `小数第 ${formatter.format(index - 1)} 桁`;
    renderedIndex = index;
  }

  const progress = current
    ? Math.max(0, Math.min(1, ((paused ? pausedAt : performance.now()) - current.start) / (current.end - current.start)))
    : 0;
  activeCell.style.setProperty('--progress', progress);
}

function updateTransport() {
  elements['play-icon'].classList.toggle('is-pause', playing);
  elements['play-label'].textContent = playing ? '一時停止' : paused ? '再開する' : '再生する';
  elements.status.textContent = playing ? '再生中' : paused ? '一時停止中' : '待機中';
  elements.status.dataset.state = playing ? 'playing' : paused ? 'paused' : 'ready';
}

function togglePlayback() {
  const now = performance.now();
  if (playing) {
    playing = false;
    paused = true;
    pausedAt = now;
    clearInterval(timer);
    cancelAnimationFrame(animation);
    renderPosition();
  } else {
    if (paused && current) {
      current.start += now - pausedAt;
      current.end += now - pausedAt;
      nextStart = Math.max(now, nextStart + now - pausedAt);
    } else {
      nextStart = now;
    }
    playing = true;
    paused = false;
    advance(now);
    timer = setInterval(() => advance(performance.now()), 16);
    drawFrame();
  }
  updateTransport();
}

function resetPlayback() {
  clearInterval(timer);
  cancelAnimationFrame(animation);
  current = undefined;
  nextIndex = 0;
  nextStart = 0;
  playing = false;
  paused = false;
  updateTransport();
  renderPosition();
}

function setSpeed(value) {
  const previous = speed;
  speed = Math.max(minSpeed, Math.min(maxSpeed, Math.round(value)));
  elements.speed.value = speed;
  elements.speed.style.setProperty('--rate', `${100 * (speed - minSpeed) / (maxSpeed - minSpeed)}%`);
  elements['speed-number'].value = speed;
  elements.slower.disabled = speed === minSpeed;
  elements.faster.disabled = speed === maxSpeed;
  elements.interval.textContent = `1桁あたり ${Number((60 / speed).toFixed(3))} 秒`;
  for (const preset of presets) preset.setAttribute('aria-pressed', String(Number(preset.dataset.rate) === speed));
  try { localStorage.setItem('endless-pi-speed', speed); } catch { /* Storage is optional. */ }

  if (speed === previous || !current || (!playing && !paused)) return;
  const now = paused ? pausedAt : performance.now();
  const oldBeat = 60_000 / previous;
  const beat = 60_000 / speed;
  const progress = Math.max(0, Math.min(1, (now - current.start) / oldBeat));
  current.start = now - progress * beat;
  current.end = now + (1 - progress) * beat;
  nextStart = current.end;
}

elements.play.addEventListener('click', togglePlayback);
elements.reset.addEventListener('click', resetPlayback);
elements.speed.addEventListener('input', () => setSpeed(Number(elements.speed.value)));
function commitSpeedNumber() {
  const value = elements['speed-number'].valueAsNumber;
  setSpeed(Number.isFinite(value) ? value : speed);
}

elements['speed-number'].addEventListener('change', commitSpeedNumber);
elements['speed-number'].addEventListener('blur', commitSpeedNumber);
elements['speed-number'].addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    commitSpeedNumber();
    event.currentTarget.blur();
  }
});
elements.slower.addEventListener('click', () => setSpeed(speed - 10));
elements.faster.addEventListener('click', () => setSpeed(speed + 10));
for (const preset of presets) preset.addEventListener('click', () => setSpeed(Number(preset.dataset.rate)));
document.addEventListener('keydown', event => {
  if (event.code !== 'Space' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
      || event.target.closest('button, input, textarea, select, a, [contenteditable]')) return;
  event.preventDefault();
  if (!event.repeat) togglePlayback();
});

setSpeed(speed);
updateTransport();
renderPosition();
