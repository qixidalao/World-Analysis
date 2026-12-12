(async function () {
  var out = {};
  out.setEnabled = Native.cdpSetEnabled(true);
  out.cdpEnabled = Native.cdpEnabled();
  window.__m0 = [];
  window.__m0orig = window.__cdp;
  window.__cdp = function (t) { window.__m0.push(String(t)); try { window.__m0orig(t); } catch (e) { } };
  DevTools.open();
  await new Promise(function (r) { setTimeout(r, 500); });
  var st = document.getElementById('dt-selftest');
  if (st) st.click();
  await new Promise(function (r) { setTimeout(r, 1800); });
  var s = DevTools.state();
  out.state = { connected: s.connected, target: s.target, scripts: s.scripts.length, scriptUrl: s.scriptUrl };
  out.diag = s.diag.slice(-24);
  var methods = {};
  var urls = [];
  window.__m0.forEach(function (t) {
    try {
      var m = JSON.parse(t);
      if (m.method) methods[m.method] = (methods[m.method] || 0) + 1;
      if (m.method === 'Debugger.scriptParsed') urls.push(m.params.url || '(empty)');
    } catch (e) { }
  });
  out.methods = methods;
  out.scriptParsedCount = urls.length;
  out.urlsTail = urls.slice(-20);
  out.targets = Native.cdpListTargets();
  return JSON.stringify(out);
})();
