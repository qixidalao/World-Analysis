/* md.js — 零依赖 Markdown → HTML（ES5，供 Android WebView 渲染 docs/*.md）
 *
 * 暴露：
 *   window.MD = {
 *     render: function (text) -> html string,
 *     escape: function (s) -> escaped string
 *   }
 *
 * 安全模型（重要）：
 *   1) 整段文本先做 HTML 转义（& < > " '）；
 *   2) 只在转义后的文本上做行内替换，且只插入本文件硬编码的白名单标签；
 *   3) 链接 href 必须匹配 ^https?:// 或 ^/ 或 ^\.\.?/，否则丢弃链接只留文字。
 *   因此文档里的 <script>、onerror=、javascript: 只会以纯文本出现。
 *
 * 支持的块级语法：围栏代码块 / GFM 表格 / 标题 / 无序·有序列表（一层嵌套）/
 * 引用 / 水平线 / 段落。行内：`code`、**粗体**、*斜体*、[文字](url)、裸 URL。
 */
(function (root) {
  'use strict';

  var TOKEN_A = '\u0000';
  var TOKEN_B = '\u0001';
  var MAX_BLOCK_DEPTH = 8;
  var MAX_RESTORE = 8;

  var RE_FENCE = /^ {0,3}```[ \t]*([^\s`]*)[ \t]*$/;
  var RE_FENCE_CLOSE = /^ {0,3}```[ \t]*$/;
  var RE_HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t]*$/;
  var RE_HR = /^ {0,3}(?:-{3,}|\*{3,}|_{3,})[ \t]*$/;
  var RE_QUOTE = /^ {0,3}>/;
  var RE_TABLE_SEP = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)+\|?[ \t]*$/;
  var RE_UL = /^([ \t]{0,3})[-*+][ \t]+(.*)$/;
  var RE_OL = /^([ \t]{0,3})(\d{1,9})[.)][ \t]+(.*)$/;

  var RE_CODE_SPAN = /`([^`\n]+)`/g;
  var RE_LINK = /\[([^\]\n]*)\]\(((?:[^()\s]|\([^()]*\))*)\)/g;
  var RE_AUTOLINK = /(^|[>\s(\[（【])(https?:\/\/[^\s"'<>]+)/gi;
  var RE_BOLD = /\*\*([^*\n]+)\*\*/g;
  var RE_ITALIC = /\*([^*\n]+)\*/g;
  var RE_TRAILING = /&(?:amp|lt|gt|quot|#39);$/;

  /* ---------------- 基础工具 ---------------- */

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
      if (ch === '&') return '&amp;';
      if (ch === '<') return '&lt;';
      if (ch === '>') return '&gt;';
      if (ch === '"') return '&quot;';
      return '&#39;';
    });
  }

  function isBlank(line) {
    return /^[ \t]*$/.test(line);
  }

  /* 行内占位符：保护已生成的 code / a，避免后续正则二次处理 */
  function makeToken(tokens, html) {
    var id = tokens.length;
    tokens.push(html);
    return TOKEN_A + id + TOKEN_B;
  }

  function restoreTokens(s, tokens) {
    var guard = 0;
    while (s.indexOf(TOKEN_A) !== -1 && guard < MAX_RESTORE) {
      guard++;
      s = s.replace(/\u0000(\d+)\u0001/g, function (m, n) {
        var v = tokens[parseInt(n, 10)];
        return v == null ? '' : v;
      });
    }
    return s;
  }

  /* ---------------- 行内解析（输入已是转义文本） ---------------- */

  function safeHref(href) {
    if (!href) return '';
    if (!/^(?:https?:\/\/|\/|\.\.?\/)/i.test(href)) return '';
    // 转义后不应再有裸引号/尖括号；空格、反斜杠一律拒绝，避免属性或路径歧义
    if (/[\u0000-\u0020\u007f"'<>`\\]/.test(href)) return '';
    return href;
  }

  function trimUrl(url) {
    var trailing = '.,;:!?)]}，。；：！？、）】';
    while (url.length) {
      var last = url.charAt(url.length - 1);
      // 保留完整 HTML 实体（如 &amp;）结尾的分号
      if (last === ';' && RE_TRAILING.test(url)) break;
      if (trailing.indexOf(last) === -1) break;
      url = url.substring(0, url.length - 1);
    }
    return url;
  }

  function formatLabel(label, tokens) {
    label = label.replace(RE_BOLD, '<strong>$1</strong>');
    label = label.replace(RE_ITALIC, '<em>$1</em>');
    return restoreTokens(label, tokens);
  }

  function inline(text) {
    var tokens = [];
    var s = escapeHtml(text);

    // 1) 行内代码
    s = s.replace(RE_CODE_SPAN, function (m, code) {
      return makeToken(tokens, '<code>' + code + '</code>');
    });

    // 2) 显式链接：href 白名单，不合法时只留文字
    s = s.replace(RE_LINK, function (m, label, href) {
      var safe = safeHref(href);
      if (!safe) return label;
      return makeToken(tokens, '<a href="' + safe + '">' + formatLabel(label, tokens) + '</a>');
    });

    // 3) 粗体 / 斜体
    s = s.replace(RE_BOLD, '<strong>$1</strong>');
    s = s.replace(RE_ITALIC, '<em>$1</em>');

    // 4) 裸 URL 自动链接（tokens 里的链接已被隐藏）
    s = s.replace(RE_AUTOLINK, function (m, pre, raw) {
      var cut = raw.search(/&(?:lt|gt|quot|#39);/);
      var suffix = '';
      var candidate = raw;
      if (cut !== -1) {
        suffix = raw.substring(cut);
        candidate = raw.substring(0, cut);
      }
      var url = trimUrl(candidate);
      if (!/^https?:\/\//i.test(url) || url.length < 9) return m;
      // 把被 trim 掉的句末标点还回去，保证原文可见
      suffix = candidate.substring(url.length) + suffix;
      return pre + '<a href="' + url + '">' + url + '</a>' + suffix;
    });

    return restoreTokens(s, tokens);
  }

  /* ---------------- 标题锚点 ---------------- */

  function plainText(s) {
    return String(s == null ? '' : s)
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/\*\*([^*]*)\*\*/g, '$1')
      .replace(/\*([^*]*)\*/g, '$1')
      .replace(/<[^>]*>/g, '')
      .replace(/^[ \t]+|[ \t]+$/g, '');
  }

  function isCjkCode(c) {
    return (c >= 0x3400 && c <= 0x4dbf) ||
      (c >= 0x4e00 && c <= 0x9fff) ||
      (c >= 0xf900 && c <= 0xfaff) ||
      (c >= 0x3040 && c <= 0x30ff) ||
      (c >= 0xac00 && c <= 0xd7af);
  }

  function slugify(raw) {
    var t = plainText(raw).toLowerCase();
    var out = '';
    var i;
    for (i = 0; i < t.length; i++) {
      var code = t.charCodeAt(i);
      if ((code >= 48 && code <= 57) || (code >= 97 && code <= 122) || isCjkCode(code)) {
        out += t.charAt(i);
      } else {
        out += '-';
      }
    }
    out = out.replace(/-+/g, '-').replace(/^-+/, '').replace(/-+$/, '');
    return out;
  }

  function uniqueId(base, state) {
    var seed = base || 'section';
    var id = seed;
    var n = 1;
    while (state.used[id]) {
      n++;
      id = seed + '-' + n;
    }
    state.used[id] = true;
    return id;
  }

  /* ---------------- 表格 ---------------- */

  function parseAlign(cell) {
    var t = String(cell == null ? '' : cell).replace(/^[ \t]+|[ \t]+$/g, '');
    var left = t.charAt(0) === ':';
    var right = t.charAt(t.length - 1) === ':';
    if (left && right) return 'center';
    if (left) return 'left';
    if (right) return 'right';
    return '';
  }

  function cleanCell(cell) {
    return String(cell == null ? '' : cell)
      .replace(/\\\|/g, '|')
      .replace(/^[ \t]+|[ \t]+$/g, '');
  }

  /* 按未转义、且不在行内代码里的 | 切分；支持 \| 转义 */
  function splitRow(line) {
    var s = String(line).replace(/^[ \t]+|[ \t]+$/g, '');
    var i = 0;
    var len = s.length;
    if (s.charAt(0) === '|') i = 1;
    var end = len;
    if (len > 1 && s.charAt(len - 1) === '|' && s.charAt(len - 2) !== '\\') end = len - 1;
    var cells = [];
    var cur = '';
    var inCode = false;
    for (; i < end; i++) {
      var ch = s.charAt(i);
      if (ch === '\\' && s.charAt(i + 1) === '|') {
        cur += '\\|';
        i++;
        continue;
      }
      if (ch === '`') {
        inCode = !inCode;
        cur += ch;
        continue;
      }
      if (ch === '|' && !inCode) {
        cells.push(cur);
        cur = '';
        continue;
      }
      cur += ch;
    }
    cells.push(cur);
    return cells;
  }

  function isTableStart(lines, i) {
    if (i + 1 >= lines.length) return false;
    var header = lines[i];
    if (header.indexOf('|') === -1 || isBlank(header)) return false;
    return RE_TABLE_SEP.test(lines[i + 1]);
  }

  function parseTable(lines, start, state) {
    var header = splitRow(lines[start]);
    var seps = splitRow(lines[start + 1]);
    var cols = header.length;
    var aligns = [];
    var k;

    for (k = 0; k < cols; k++) aligns.push(parseAlign(seps[k]));

    var i = start + 2;
    var rows = [];
    while (i < lines.length && !isBlank(lines[i]) &&
      lines[i].indexOf('|') !== -1 &&
      !RE_FENCE.test(lines[i]) && !RE_HEADING.test(lines[i]) &&
      !RE_HR.test(lines[i]) && !RE_QUOTE.test(lines[i])) {
      var cells = splitRow(lines[i]);
      var row = [];
      for (k = 0; k < cols; k++) row.push(cells[k] == null ? '' : cells[k]);
      rows.push(row);
      i++;
    }

    function alignAttr(idx) {
      var al = aligns[idx];
      return al ? ' style="text-align:' + al + '"' : '';
    }

    var html = ['<table>', '<thead>'];
    var ths = [];
    for (k = 0; k < cols; k++) {
      ths.push('<th' + alignAttr(k) + '>' + inline(cleanCell(header[k])) + '</th>');
    }
    html.push('<tr>' + ths.join('') + '</tr>');
    html.push('</thead>');
    html.push('<tbody>');
    for (var r = 0; r < rows.length; r++) {
      var tds = [];
      for (k = 0; k < cols; k++) {
        tds.push('<td' + alignAttr(k) + '>' + inline(cleanCell(rows[r][k])) + '</td>');
      }
      html.push('<tr>' + tds.join('') + '</tr>');
    }
    html.push('</tbody>');
    html.push('</table>');

    return { html: html.join('\n'), next: i };
  }

  /* ---------------- 列表 ---------------- */

  function matchItem(line) {
    var m = RE_UL.exec(line);
    if (m) return { indent: m[1].length, ordered: false, num: 0, text: m[2] };
    m = RE_OL.exec(line);
    if (m) return { indent: m[1].length, ordered: true, num: parseInt(m[2], 10), text: m[3] };
    return null;
  }

  function parseList(lines, start, state) {
    var first = matchItem(lines[start]);
    var baseIndent = first.indent;
    var ordered = first.ordered;
    var items = [];
    var cur = null;
    var i = start;

    while (i < lines.length) {
      var line = lines[i];

      if (isBlank(line)) {
        var j = i + 1;
        while (j < lines.length && isBlank(lines[j])) j++;
        if (j < lines.length) {
          var peek = matchItem(lines[j]);
          if (peek && peek.indent >= baseIndent) {
            i = j;
            continue;
          }
        }
        break;
      }

      var it = matchItem(line);
      if (it) {
        if (it.ordered !== ordered) break;
        // 缩进 >= 基准 + 2 视为当前项的嵌套列表（只支持一层）
        if (it.indent >= baseIndent + 2) {
          if (!cur) break;
          cur.children.push(line.replace(/^[ \t]+/, ''));
          i++;
          continue;
        }
        if (it.indent < baseIndent) break;
        cur = { text: it.text, children: [] };
        items.push(cur);
        i++;
        continue;
      }

      // 缩进续行并入当前项文字（简单处理，不做项内多段落）
      if (cur && /^[ \t]+/.test(line) && !RE_FENCE.test(line) && !RE_HEADING.test(line)) {
        cur.text += ' ' + line.replace(/^[ \t]+/, '');
        i++;
        continue;
      }
      break;
    }

    var tag = ordered ? 'ol' : 'ul';
    var html = ['<' + tag + '>'];
    for (var k = 0; k < items.length; k++) {
      var item = items[k];
      var li = '<li>' + inline(item.text);
      if (item.children.length) {
        li += '\n' + renderBlocks(item.children, {
          ids: state.ids,
          used: state.used,
          depth: state.depth + 1
        }) + '\n';
      }
      li += '</li>';
      html.push(li);
    }
    html.push('</' + tag + '>');

    return { html: html.join('\n'), next: i };
  }

  /* ---------------- 块级解析 ---------------- */

  function startsBlock(lines, i) {
    var line = lines[i];
    if (isBlank(line)) return true;
    if (RE_FENCE.test(line) || RE_HEADING.test(line) || RE_HR.test(line) || RE_QUOTE.test(line)) return true;
    if (RE_UL.test(line) || RE_OL.test(line)) return true;
    if (isTableStart(lines, i)) return true;
    return false;
  }

  function langAttr(lang) {
    if (!lang || !/^[A-Za-z0-9_+#.\-]{1,24}$/.test(lang)) return '';
    return ' data-lang="' + escapeHtml(lang) + '"';
  }

  function renderBlocks(lines, state) {
    var out = [];
    var i = 0;

    while (i < lines.length) {
      var line = lines[i];

      if (isBlank(line)) {
        i++;
        continue;
      }

      // 1) 围栏代码块
      if (RE_FENCE.test(line)) {
        var fence = RE_FENCE.exec(line);
        var lang = fence ? fence[1] : '';
        var code = [];
        i++;
        while (i < lines.length && !RE_FENCE_CLOSE.test(lines[i])) {
          code.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++; // 跳过收尾 ```
        out.push('<pre class="md-code"' + langAttr(lang) + '><code>' +
          escapeHtml(code.join('\n')) + '</code></pre>');
        continue;
      }

      // 2) 标题（带锚点）
      var hm = RE_HEADING.exec(line);
      if (hm) {
        var level = hm[1].length;
        var htext = hm[2].replace(/[ \t]+#+[ \t]*$/, '');
        var hid = uniqueId(slugify(htext), state);
        out.push('<h' + level + ' id="' + hid + '">' + inline(htext) + '</h' + level + '>');
        i++;
        continue;
      }

      // 3) 水平线
      if (RE_HR.test(line)) {
        out.push('<hr>');
        i++;
        continue;
      }

      // 4) 引用
      if (RE_QUOTE.test(line)) {
        var quoteLines = [];
        while (i < lines.length && RE_QUOTE.test(lines[i])) {
          quoteLines.push(lines[i].replace(/^ {0,3}>[ \t]?/, ''));
          i++;
        }
        if (state.depth >= MAX_BLOCK_DEPTH) {
          out.push('<p>' + inline(quoteLines.join(' ')) + '</p>');
        } else {
          out.push('<blockquote>\n' + renderBlocks(quoteLines, {
            ids: state.ids,
            used: state.used,
            depth: state.depth + 1
          }) + '\n</blockquote>');
        }
        continue;
      }

      // 5) GFM 表格
      if (isTableStart(lines, i)) {
        var table = parseTable(lines, i, state);
        out.push(table.html);
        i = table.next;
        continue;
      }

      // 6) 列表
      if (matchItem(line)) {
        var list = parseList(lines, i, state);
        out.push(list.html);
        i = list.next;
        continue;
      }

      // 7) 段落（单换行保留为 <br>）
      var para = [];
      while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines, i)) {
        para.push(inline(lines[i]));
        i++;
      }
      if (!para.length) {
        i++; // 防死循环兜底
        continue;
      }
      out.push('<p>' + para.join('<br>') + '</p>');
    }

    return out.join('\n');
  }

  /* ---------------- 入口 ---------------- */

  function render(text) {
    var src = String(text == null ? '' : text);
    src = src
      .replace(/\r\n?/g, '\n')
      .replace(/^\uFEFF/, '')
      .replace(/\u0000/g, ''); // 占位符保留字符，文档里一律剔除
    if (!src) return '';
    return renderBlocks(src.split('\n'), { ids: {}, used: {}, depth: 0 });
  }

  var MD = {
    render: render,
    escape: escapeHtml
  };

  if (root) root.MD = MD;
  if (typeof module !== 'undefined' && module.exports) module.exports = MD;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
