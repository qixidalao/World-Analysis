(function () {
  'use strict';
  const S = { tree: '', rootId: '', stack: [], items: [] };

  function current() { return S.stack[S.stack.length - 1] || null; }
  function parse(j) { try { return JSON.parse(j || '{}'); } catch (e) { return {}; } }
  function sizeText(n) {
    n = Number(n || 0);
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }

  function list(root, body) {
    const box = root.querySelector('[data-files]');
    const crumb = root.querySelector('[data-crumb]');
    if (!S.tree) {
      box.innerHTML = '';
      box.appendChild(Kit.el('div', 'd1-note', { text: '先打开一个文件夹（系统文件选择器），再浏览和编辑里面的文件。' }));
      return;
    }
    const cur = current();
    if (crumb) crumb.textContent = S.stack.map(function (x) { return x.name; }).join(' / ') || '文件夹';
    const j = parse(Native.listDocJson(S.tree, cur ? cur.id : ''));
    if (!j.ok) {
      box.innerHTML = '';
      box.appendChild(Kit.el('div', 'd1-note', { text: '读取失败：' + (j.err || '未知错误') }));
      return;
    }
    S.rootId = j.rootId || S.rootId;
    S.items = (j.items || []).sort(function (a, b) {
      if (a.dir !== b.dir) return a.dir ? -1 : 1;
      return String(a.name).localeCompare(String(b.name));
    });
    box.innerHTML = '';
    if (!S.items.length) box.appendChild(Kit.el('div', 'd1-note', { text: '文件夹为空。' }));
    S.items.forEach(function (it) {
      const row = Kit.el('div', 'row tap');
      const t = Kit.el('div', 't');
      t.appendChild(Kit.el('div', 'nm', { text: (it.dir ? '📁 ' : '📄 ') + it.name }));
      t.appendChild(Kit.el('div', 'ds', { text: it.dir ? '文件夹' : sizeText(it.size) }));
      row.appendChild(t);
      row.appendChild(Kit.el('div', 'arw', { text: '›' }));
      row.addEventListener('click', function () {
        if (it.dir) {
          S.stack.push({ id: it.id, uri: it.uri, name: it.name });
          list(root, body);
        } else {
          openDoc(it.uri, it.name);
        }
      });
      box.appendChild(row);
    });
  }

  function openTree(uri, root, body) {
    S.tree = uri;
    S.stack = [{ id: '', uri: uri, name: '文件夹' }];
    const rid = Native.treeRootId(uri);
    S.rootId = rid || '';
    S.stack[0].id = S.rootId;
    list(root, body);
  }

  function openDoc(uri, name) {
    const j = parse(Native.readDocJson(uri));
    if (!j.ok) { UI.toast('打开失败：' + (j.err || '')); return; }
    UI.openCodeEditor({
      title: name || '文件',
      filename: name || 'file.txt',
      lang: guessLang(name),
      value: j.text || '',
      onSave: function (v) {
        const w = parse(Native.writeDocJson(uri, v));
        if (w.ok) UI.toast('已保存');
        else UI.toast('保存失败：' + (w.err || ''));
      }
    });
  }

  function guessLang(name) {
    const e = String(name || '').split('.').pop().toLowerCase();
    if (e === 'py') return 'py';
    if (e === 'html' || e === 'htm') return 'html';
    if (e === 'css') return 'css';
    if (e === 'json') return 'json';
    if (e === 'md') return 'md';
    return 'js';
  }

  function newFile(root, body) {
    if (!S.tree) { UI.toast('先打开文件夹'); return; }
    Kit.ask({
      title: '新建文件', placeholder: '例如 note.md', onOk: function (name) {
        name = String(name || '').trim();
        if (!name) return;
        const cur = current();
        const j = cur && cur.id && cur.id !== S.rootId
          ? parse(Native.createDocJson(cur.uri, name))
          : parse(Native.createDocInTreeJson(S.tree, S.rootId, name));
        if (!j.ok) { UI.toast('创建失败：' + (j.err || '')); return; }
        list(root, body);
      }
    });
  }

  function render(root) {
    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '文件编辑器' }));
    const body = Kit.el('div');
    const note = Kit.el('div', 'd1-note', { text: '打开系统文件夹后，可浏览文件、打开编辑并保存。Android 通过系统文件夹授权访问，不需要存储权限。' });
    body.appendChild(note);

    const bar = Kit.el('div', 'd1-steprow');
    bar.style.padding = '0 10px';
    bar.appendChild(Kit.button({ label: '打开文件夹', variant: 'pri', onClick: function () { Native.pickFolder(); } }));
    bar.appendChild(Kit.button({ label: '打开文件', onClick: function () { Native.pickFile(); } }));
    const bar2 = Kit.el('div', 'd1-steprow');
    bar2.style.padding = '0 10px';
    bar2.style.marginTop = '8px';
    bar2.appendChild(Kit.button({ label: '新建文件', onClick: function () { newFile(root, body); } }));
    bar2.appendChild(Kit.button({ label: '刷新', onClick: function () { list(root, body); } }));
    body.appendChild(bar);
    body.appendChild(bar2);


    const crumb = Kit.el('div', 'd1-note');
    crumb.dataset.crumb = '1';
    body.appendChild(crumb);
    const files = Kit.el('div', 'rows');
    files.dataset.files = '1';
    body.appendChild(files);
    root.appendChild(body);
    list(root, body);
  }

  window.__docPicked = function (uri, req) {
    if (!uri) return;
    if (req === 1001) {
      S.tree = uri;
      S.rootId = Native.treeRootId(uri) || '';
      S.stack = [{ id: S.rootId, uri: uri, name: '文件夹' }];
      const top = App.stacks[App.tab];
      const cur = top && top.length ? top[top.length - 1].name : '';
      if (cur === 'files') App.refresh();
    } else if (req === 1002) {
      const name = decodeURIComponent(String(uri).split('/').pop() || 'file');
      openDoc(uri, name);
    }
  };

  App.pages['files'] = function (root) {
    try { render(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('files'); } }); }
  };
  if (window.Kernel) Kernel.registerPage('files', App.pages['files']);
})();
