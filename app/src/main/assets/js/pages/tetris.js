/* tetris.js — 源界内置本地俄罗斯方块，无网络、无外部资源。 */
(function () {
  'use strict';

  const COLS = 10, ROWS = 20, BEST_KEY = 'rouparser.tetris.best';
  const SHAPES = {
    I: [[1, 1, 1, 1]],
    O: [[1, 1], [1, 1]],
    T: [[0, 1, 0], [1, 1, 1]],
    S: [[0, 1, 1], [1, 1, 0]],
    Z: [[1, 1, 0], [0, 1, 1]],
    J: [[1, 0, 0], [1, 1, 1]],
    L: [[0, 0, 1], [1, 1, 1]]
  };
  const COLORS = { I: '#55f7d2', O: '#ffd166', T: '#c77dff', S: '#7bdff2', Z: '#ff6b6b', J: '#5b8cff', L: '#ff9f43' };

  App.pages['tetris'] = function (root) {
    root.innerHTML = '';
    const bar = Kit.topbar({ title: '俄罗斯方块', right: [{ i: '重开', act: 'reset' }] });
    root.appendChild(bar);
    const body = Kit.el('div', 'tetris-page');
    body.innerHTML =
      '<div class="tetris-head"><div><b id="tsScore">0</b><span>分数</span></div>' +
      '<div><b id="tsLines">0</b><span>消行</span></div>' +
      '<div><b id="tsBest">0</b><span>最高</span></div></div>' +
      '<div class="tetris-stage"><canvas id="tsCanvas" width="300" height="600"></canvas>' +
      '<div class="tetris-overlay on" id="tsOverlay"><b>俄罗斯方块</b><span>方向键移动 · 上旋转 · 空格落下</span><button class="btn pri" id="tsStart">开始</button></div></div>' +
      '<div class="tetris-actions">' +
      '<button class="btn ghost" data-t="left">←</button>' +
      '<button class="btn ghost" data-t="rotate">↻</button>' +
      '<button class="btn ghost" data-t="right">→</button>' +
      '<button class="btn ghost" data-t="down">↓</button>' +
      '<button class="btn pri" data-t="drop">落下</button>' +
      '<button class="btn ghost" data-t="pause">暂停</button>' +
      '</div>';
    root.appendChild(body);

    const canvas = body.querySelector('#tsCanvas');
    const ctx = canvas.getContext('2d');
    const scoreEl = body.querySelector('#tsScore'), linesEl = body.querySelector('#tsLines'), bestEl = body.querySelector('#tsBest');
    const overlay = body.querySelector('#tsOverlay');
    let board = empty(), cur = null, next = null, score = 0, lines = 0, best = 0;
    let running = false, paused = false, raf = 0, last = 0, dropMs = 620, acc = 0;
    try { best = parseInt(localStorage.getItem(BEST_KEY), 10) || 0; } catch (e) { best = 0; }
    bestEl.textContent = best;

    function empty() { return Array.from({ length: ROWS }, function () { return Array(COLS).fill(0) }); }
    function pick() {
      const keys = Object.keys(SHAPES);
      const k = keys[Math.floor(Math.random() * keys.length)];
      return { k: k, m: SHAPES[k].map(function (r) { return r.slice() }), x: 3, y: 0 };
    }
    function cell(x, y, color, alpha) {
      const s = canvas.width / COLS;
      ctx.globalAlpha = alpha == null ? 1 : alpha;
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(x * s + 1), Math.round(y * s + 1), Math.ceil(s - 2), Math.ceil(s - 2));
      ctx.globalAlpha = 1;
    }
    function draw() {
      const s = canvas.width / COLS;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#0b1118';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = 'rgba(255,255,255,.055)';
      ctx.lineWidth = 1;
      for (let x = 1; x < COLS; x++) { ctx.beginPath(); ctx.moveTo(x * s, 0); ctx.lineTo(x * s, canvas.height); ctx.stroke() }
      for (let y = 1; y < ROWS; y++) { ctx.beginPath(); ctx.moveTo(0, y * s); ctx.lineTo(canvas.width, y * s); ctx.stroke() }
      for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (board[y][x]) cell(x, y, board[y][x]);
      if (cur) {
        const ghost = ghostY();
        cur.m.forEach(function (row, yy) {
          row.forEach(function (v, xx) {
            if (!v) return;
            cell(cur.x + xx, ghost + yy, COLORS[cur.k], 0.18);
          });
        });
        cur.m.forEach(function (row, yy) {
          row.forEach(function (v, xx) { if (v) cell(cur.x + xx, cur.y + yy, COLORS[cur.k]); });
        });
      }
    }
    function collision(p, dx, dy, m) {
      const mat = m || p.m;
      for (let y = 0; y < mat.length; y++) for (let x = 0; x < mat[y].length; x++) {
        if (!mat[y][x]) continue;
        const nx = p.x + x + (dx || 0), ny = p.y + y + (dy || 0);
        if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
        if (ny >= 0 && board[ny][nx]) return true;
      }
      return false;
    }
    function ghostY() {
      let y = cur.y;
      while (!collision({ x: cur.x, y: y, m: cur.m }, 0, 1)) y++;
      return y;
    }
    function merge() {
      cur.m.forEach(function (row, y) { row.forEach(function (v, x) { if (v) board[cur.y + y][cur.x + x] = COLORS[cur.k]; }) });
      let cleared = 0;
      for (let y = ROWS - 1; y >= 0; y--) {
        if (board[y].every(Boolean)) { board.splice(y, 1); board.unshift(Array(COLS).fill(0)); cleared++; y++; }
      }
      if (cleared) {
        lines += cleared;
        score += [0, 100, 300, 500, 800][cleared] || 0;
        dropMs = Math.max(120, 620 - lines * 22);
        if (score > best) { best = score; try { localStorage.setItem(BEST_KEY, String(best)) } catch (e) { } }
        scoreEl.textContent = score; linesEl.textContent = lines; bestEl.textContent = best;
      }
      cur = next || pick();
      next = pick();
      if (collision(cur, 0, 0)) { running = false; paused = false; overlay.innerHTML = '<b>游戏结束</b><span>分数 ' + score + ' · 最高 ' + best + '</span><button class="btn pri" id="tsAgain">再来一局</button>'; overlay.classList.add('on'); bindStart(); }
    }
    function step() {
      if (!running || paused) return;
      if (!collision(cur, 0, 1)) cur.y++;
      else merge();
      draw();
    }
    function move(dx) { if (!running || paused) return; if (!collision(cur, dx, 0)) { cur.x += dx; draw() } }
    function rotate() {
      if (!running || paused) return;
      const m = cur.m[0].map(function (_, i) { return cur.m.map(function (r) { return r[i] }).reverse() });
      for (const dx of [0, -1, 1, -2, 2]) if (!collision(cur, dx, 0, m)) { cur.x += dx; cur.m = m; draw(); return }
    }
    function softDrop() { if (!running || paused) return; if (!collision(cur, 0, 1)) { cur.y++; draw() } else { merge(); draw() } }
    function hardDrop() { if (!running || paused) return; while (!collision(cur, 0, 1)) cur.y++; merge(); draw(); }
    function loop(t) {
      raf = requestAnimationFrame(loop);
      if (!running || paused) { last = t; return; }
      if (!last) last = t;
      acc += t - last; last = t;
      if (acc >= dropMs) { acc = 0; step(); }
    }
    function bindStart() {
      const b = overlay.querySelector('#tsStart') || overlay.querySelector('#tsAgain');
      if (b) b.onclick = start;
    }
    function start() {
      board = empty(); cur = pick(); next = pick();
      score = 0; lines = 0; dropMs = 620; acc = 0; last = 0;
      scoreEl.textContent = '0'; linesEl.textContent = '0';
      running = true; paused = false;
      overlay.classList.remove('on');
      draw();
      if (!raf) raf = requestAnimationFrame(loop);
    }
    function togglePause() {
      if (!running) return;
      paused = !paused;
      overlay.innerHTML = paused ? '<b>已暂停</b><span>点击继续</span><button class="btn pri" id="tsResume">继续</button>' : '';
      overlay.classList.toggle('on', paused);
      if (paused) { const b = overlay.querySelector('#tsResume'); if (b) b.onclick = togglePause; }
      last = 0;
      draw();
    }

    body.querySelectorAll('[data-t]').forEach(function (b) {
      b.onclick = function () {
        const t = b.dataset.t;
        if (t === 'left') move(-1);
        else if (t === 'right') move(1);
        else if (t === 'rotate') rotate();
        else if (t === 'down') softDrop();
        else if (t === 'drop') hardDrop();
        else if (t === 'pause') togglePause();
      };
    });
    function key(e) {
      if (!running) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); move(-1) }
      else if (e.key === 'ArrowRight') { e.preventDefault(); move(1) }
      else if (e.key === 'ArrowDown') { e.preventDefault(); softDrop() }
      else if (e.key === 'ArrowUp') { e.preventDefault(); rotate() }
      else if (e.code === 'Space') { e.preventDefault(); hardDrop() }
      else if (e.key === 'p' || e.key === 'P') togglePause();
    }
    document.addEventListener('keydown', key);
    bindStart();
    draw();
    raf = requestAnimationFrame(loop);
    root.__tetrisCleanup = function () { cancelAnimationFrame(raf); document.removeEventListener('keydown', key); };
    if (window.Kernel && typeof Kernel.cleanup === 'function') Kernel.cleanup(root.__tetrisCleanup);
  };
})();
