/* qa/tmp/hot-assets-rollback.mjs — 生效 / 启动守卫 / 回滚状态机（与 HotAssets.java 同规则）。
 *
 * 覆盖：
 *   · apply 只写 pending，重启前 active 不变；
 *   · 重启时 pending → active，prev 记录上一版；
 *   · boot_ok 清零失败计数，正常启动永不回滚；
 *   · 连续 3 次启动都没写成功标记 → 第 3 次启动自动回滚并提示；
 *   · 手动回滚：有上一版回上一版，没有上一版回内置；上一版校验失败不切；
 *   · pending 目标校验失败 → 忽略且不切 active。
 *
 * 用法：node qa/tmp/hot-assets-rollback.mjs
 */
const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
}

/** 参考状态机：只模拟 HotAssets 的指针/计数规则，不做真实文件 IO。 */
function newState(installed) {
  return {
    installed: new Set(installed || ['v1', 'v2', 'v3']),
    active: '',
    prev: '',
    pending: '',
    boot: { v: '', fails: 0 },
    notice: '',
    lastError: ''
  };
}
function verifies(st, v) { return !!v && st.installed.has(v); }

function apply(st, ver) {
  /* Java applyPending：验签 + 本地校验通过后只写 pending.json，不动 active。 */
  if (!verifies(st, ver)) { st.lastError = '本地文件校验失败'; return false; }
  st.pending = ver;
  st.lastError = '';
  return true;
}

function onAppStart(st) {
  /* 1) 切换待生效 */
  if (st.pending) {
    if (verifies(st, st.pending)) {
      st.prev = st.active;
      st.active = st.pending;
      st.boot = { v: st.active, fails: 0 };
      st.lastError = '';
    } else {
      st.lastError = '待生效资源包校验失败，已忽略';
    }
    st.pending = '';
  }
  /* 2) 启动守卫：fails 是之前连续未确认的次数，>=2 表示这次是第 3 次。 */
  if (st.active) {
    const fails = st.boot && st.boot.v === st.active ? st.boot.fails : 0;
    if (fails >= 2) {
      st.notice = 'App 资源库连续 3 次启动未完成，已自动回滚到上一版';
      rollback(st);
      return st;
    }
    st.boot = { v: st.active, fails: fails + 1 };
  }
  return st;
}

function bootOk(st) {
  if (!st.active) return st;
  if (!st.boot || st.boot.v !== st.active) st.boot = { v: st.active, fails: 0 };
  st.boot.fails = 0;
  return st;
}

function rollback(st) {
  if (!st.active) { st.lastError = '当前没有热更新资源可回滚'; return st; }
  if (!st.prev) {
    st.active = '';
  } else if (verifies(st, st.prev)) {
    st.active = st.prev;
  } else {
    st.lastError = '上一版校验失败，已保留当前版本';
    return st;
  }
  st.prev = '';
  st.pending = '';
  st.boot = { v: '', fails: 0 };
  return st;
}

/* ---- 1) apply 只写 pending，重启前不换 active ---- */
let st = newState();
apply(st, 'v1');
check('apply v1 后 active 仍为空（内置）', st.active === '');
check('apply v1 后 pending=v1', st.pending === 'v1');
onAppStart(st);
check('首次启动：v1 生效', st.active === 'v1');
check('首次启动：prev 记录内置（空串）', st.prev === '');
check('首次启动：失败计数=1', st.boot.v === 'v1' && st.boot.fails === 1);

/* ---- 2) 正常启动会写 boot_ok，永不回滚 ---- */
for (let i = 0; i < 5; i++) { onAppStart(st); bootOk(st); }
check('连续 5 次成功启动后仍停留在 v1', st.active === 'v1');
check('连续 5 次成功启动后失败计数=0', st.boot.fails === 0);
check('正常启动不产生回滚提示', st.notice === '');

/* ---- 3) 升级到 v2，prev=v1 ---- */
apply(st, 'v2');
onAppStart(st);
check('升级重启后 active=v2', st.active === 'v2');
check('升级后 prev=v1（可回滚）', st.prev === 'v1');
bootOk(st);

/* ---- 4) 连续 3 次启动未确认 → 第 3 次自动回滚 ---- */
apply(st, 'v3');           /* 从 v2 升到 v3，prev 应为 v2 */
onAppStart(st);            /* 第 1 次启动（未 bootOk） */
check('第 1 次未确认启动：仍是 v3，fails=1', st.active === 'v3' && st.boot.fails === 1);
onAppStart(st);
check('第 2 次未确认启动：仍是 v3，fails=2', st.active === 'v3' && st.boot.fails === 2);
onAppStart(st);
check('第 3 次未确认启动：自动回滚到 v2', st.active === 'v2', 'active=' + st.active);
check('自动回滚留下提示文案', /已自动回滚/.test(st.notice));
check('自动回滚清掉 prev/pending/boot', st.prev === '' && st.pending === '' && st.boot.v === '');
bootOk(st);
onAppStart(st);
check('回滚后正常启动不再回滚', st.active === 'v2');

/* ---- 5) 手动回滚：没有上一版时回内置 ---- */
let st2 = newState();
apply(st2, 'v1');
onAppStart(st2); bootOk(st2);
rollback(st2);              /* prev 为空 → 回内置 */
check('无上一版时手动回滚 → 内置（active 空）', st2.active === '');
check('回滚到内置后 prev 清空', st2.prev === '');

/* ---- 6) 上一版校验失败 → 保留当前版本 ---- */
let st3 = newState(['v1', 'v2']);
apply(st3, 'v1'); onAppStart(st3); bootOk(st3);
st3.prev = 'v2';            /* 记录指向不存在的版本 */
st3.installed.delete('v2');
rollback(st3);
check('上一版校验失败：保留当前 v1', st3.active === 'v1');
check('上一版校验失败：给出错误', /上一版校验失败/.test(st3.lastError));

/* ---- 7) pending 目标校验失败 → 忽略，不切 active ---- */
let st4 = newState(['v1']);
apply(st4, 'v1'); onAppStart(st4); bootOk(st4);
st4.pending = 'v-missing';  /* 手工模拟：目录被删 / 校验失败 */
onAppStart(st4);
check('pending 校验失败：active 仍为 v1', st4.active === 'v1');
check('pending 校验失败：写 lastError 并清 pending', st4.pending === '' && /待生效资源包校验失败/.test(st4.lastError));

/* ---- 8) 回滚后没有热资源，openOverride 应回退内置 ---- */
check('active 为空时回退 APK 内置资源', st2.active === '');

const bad = results.filter((r) => !r.ok);
console.log('\n' + (results.length - bad.length) + '/' + results.length + ' PASS');
if (bad.length) {
  console.error('FAILED: ' + bad.map((r) => r.name).join('; '));
  process.exit(1);
}
