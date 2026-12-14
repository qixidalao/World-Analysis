/* qa/tmp/hot-assets-origin.mjs — 「热资源必须 asset origin + 页面自检」的策略参考实现。
 *
 * 与 Java MainActivity / HotAssets / hot.js 同规则，供 e2e 断言：
 *   · decideLoad：启动时该 enable origin / 普通 file / 普通 origin / revert；
 *   · evaluateProbe：页面自检（origin + 探针脚本）是否真的吃到了热文件；
 *   · shouldAutoFix：自检失败后是否允许自动修复（10 分钟节流，防 reload 循环）；
 *   · 迁移计数：enable 一次 migrate，revert 一次 reverse-migrate（数据不能留在 origin）。
 *
 * 直接运行只打印提示。
 */
export const ORIGIN = 'https://appassets.local';
export const FIX_THROTTLE_MS = 10 * 60 * 1000;

/**
 * 启动加载决策（对应 MainActivity.loadInitialPage）。
 * @returns {'enable'|'origin'|'revert'|'file'|'origin-normal'}
 */
export function decideLoad(state) {
  const hot = String((state && state.hot) || '');
  const origin = !!(state && state.origin);
  const forced = !!(state && state.forced);
  if (hot) {
    if (!origin) return 'enable';       /* 有热版本但 origin 没开 → 迁移 + 开 origin */
    return 'origin';                    /* 已在 origin → 直接加载 */
  }
  if (forced) return 'revert';          /* 热没了且 origin 是热更新强开的 → 反向迁移 + 关 origin */
  return origin ? 'origin-normal' : 'file';   /* 用户自己的 origin 设置不动 */
}

/** enable 流程成功后的状态（迁移完成、持久化 origin=true、记录 forced）。 */
export function afterEnable(state, ok) {
  if (!ok) return { ...state, origin: false, forced: !!state.forced, originError: 'origin_enable_failed' };
  return { ...state, origin: true, forced: true, migrates: (state.migrates || 0) + 1, originError: '' };
}

/** revert 流程成功后的状态（反向迁移完成、origin=false、forced 清掉）。 */
export function afterRevert(state, ok) {
  if (!ok) return { ...state, origin: true, forced: false, originError: 'origin_revert_failed' };
  return { ...state, origin: false, forced: false, reverseMigrates: (state.reverseMigrates || 0) + 1, originError: '' };
}

/**
 * 页面自检（对应 hot.js runProbe）：
 * 有热版本时，必须 origin 匹配 + 探针脚本真的返回同一 active/tag 才算生效。
 */
export function evaluateProbe(o) {
  const active = String((o && o.active) || '');
  const origin = String((o && o.origin) || '');
  const required = String((o && o.requiredOrigin) || '');
  const expectedTag = String((o && o.expectedTag) || '');
  if (!active) return { applied: true, reason: 'no_hot' };
  const originOk = !!required && origin === required;
  if (!originOk) return { applied: false, reason: 'origin_file' };
  if (!o.assetLoaded) return { applied: false, reason: 'probe_missing' };
  const assetActive = String((o && o.assetActive) || '');
  const assetTag = String((o && o.assetTag) || '');
  if (assetActive !== active) return { applied: false, reason: 'version_mismatch' };
  if (expectedTag && assetTag && assetTag !== expectedTag) return { applied: false, reason: 'tag_mismatch' };
  return { applied: true, reason: 'applied' };
}

/** 自检失败后的自动修复：仅「有热版本 + origin 没开 + 距上次修复超过节流」时允许一次。 */
export function shouldAutoFix(o) {
  const now = Number((o && o.now) || Date.now());
  const last = Number((o && o.lastFixAt) || 0);
  return !!(o && o.active && o.applied === false && !o.origin)
    && now - last > Number((o && o.throttleMs) || FIX_THROTTLE_MS);
}

/* 直接运行：提示。 */
if (process.argv[1] && process.argv[1].endsWith('hot-assets-origin.mjs')) {
  console.log('hot-assets-origin.mjs: origin/自检策略参考实现（被 hot-assets-e2e.mjs 引用）');
}
