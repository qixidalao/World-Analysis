/* app-project.js — 应用源码工程导入/导出（不是 APK 包） */
(function () {
  'use strict';
  function cleanId(s) { return String(s || '').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 48); }
  function exportProject(id) {
    var s = DB.site(id);
    if (!s) throw new Error('应用不存在');
    var out = {
      format: 'sourceverse-app/1',
      id: s.id,
      name: s.name || s.id,
      icon: s.icon || '🧩',
      app: s.app || null,
      type: s.type || 'js',
      site: s.site || '',
      entry: s.entry || '',
      files: s.files || {},
      script: s.script || '',
      exportedAt: new Date().toISOString()
    };
    return JSON.stringify(out, null, 2);
  }
  function importProject(text) {
    var o;
    try { o = JSON.parse(String(text || '')); } catch (e) { throw new Error('不是合法的工程 JSON'); }
    if (!o || o.format !== 'sourceverse-app/1') throw new Error('工程格式不是 sourceverse-app/1');
    var id = cleanId(o.id) || ('app_' + Date.now().toString(36));
    var base = id, n = 2;
    while (DB.site(id)) { id = base + '_' + (n++); }
    var rec = {
      id: id,
      name: String(o.name || id),
      icon: String(o.icon || '🧩'),
      app: o.app && typeof o.app === 'object' ? o.app : { type: 'webapp', entry: o.entry || 'app.html' },
      type: o.type || 'js',
      site: String(o.site || 'https://app.local'),
      entry: String(o.entry || ''),
      files: o.files && typeof o.files === 'object' ? o.files : {},
      script: String(o.script || ''),
      enabled: true,
      group: '应用'
    };
    DB.saveSite(rec);
    try { App.invalidateHome(); } catch (e) { }
    return rec;
  }
  window.AppProjects = { exportProject: exportProject, importProject: importProject };
})();
