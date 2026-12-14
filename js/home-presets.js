/* 自定义区块预设：二次元插画 + 卡片。全部内联 SVG，不依赖外部图片。 */
(function () {
  var baseCss = [
    '.an-wrap{--an-a:#ff9ec4;--an-b:#ffd7e6;--an-ink:#fff;--an-muted:rgba(255,255,255,.68);--an-card:rgba(255,255,255,.06);--an-line:rgba(255,255,255,.13);margin:2px 0 8px;display:flex;flex-direction:column;gap:10px}',
    '.an-hero{position:relative;overflow:hidden;border-radius:22px;border:1px solid var(--an-line);min-height:178px;background:#171326;box-shadow:0 16px 36px rgba(0,0,0,.28)}',
    '.an-art{position:absolute;inset:0;width:100%;height:100%;display:block}',
    '.an-copy{position:relative;z-index:2;padding:18px;max-width:72%;text-shadow:0 2px 14px rgba(0,0,0,.45)}',
    '.an-kicker{display:inline-flex;align-items:center;gap:6px;font-size:9px;letter-spacing:1.8px;color:var(--an-muted);text-transform:uppercase}',
    '.an-kicker i{width:6px;height:6px;border-radius:50%;background:var(--an-a);box-shadow:0 0 0 4px color-mix(in srgb,var(--an-a) 18%,transparent)}',
    '.an-copy h2{margin:8px 0 4px;font-size:25px;line-height:1.2;letter-spacing:-.4px;color:var(--an-ink)}',
    '.an-copy p{margin:0;font-size:12px;line-height:1.6;color:var(--an-muted)}',
    '.an-grid{display:grid;grid-template-columns:1fr 1fr;gap:9px}',
    '.an-card{position:relative;overflow:hidden;border-radius:17px;border:1px solid var(--an-line);background:var(--an-card);padding:13px;min-height:88px}',
    '.an-card:first-child{grid-column:1/-1;min-height:76px}',
    '.an-card .an-cap{font-size:10px;letter-spacing:1px;color:var(--an-muted);display:flex;align-items:center;justify-content:space-between;gap:8px}',
    '.an-card .an-cap b{font-weight:600;color:var(--an-a)}',
    '.an-quote{margin:7px 0 0;font-size:14px;line-height:1.55;color:var(--an-ink)}',
    '.an-btn{border:0;background:color-mix(in srgb,var(--an-a) 18%,transparent);color:var(--an-ink);border-radius:999px;padding:5px 10px;font-size:10px;cursor:pointer}',
    '.an-btn:active{transform:scale(.96)}',
    '.an-big{font-size:20px;font-weight:700;color:var(--an-ink);margin-top:7px;line-height:1.2}',
    '.an-small{font-size:10px;color:var(--an-muted);margin-top:4px;line-height:1.5}',
    '.an-bar{height:5px;border-radius:99px;background:rgba(255,255,255,.12);overflow:hidden;margin-top:6px}',
    '.an-bar i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,var(--an-a),var(--an-b))}',
    '.an-row{display:flex;align-items:center;justify-content:space-between;font-size:10px;color:var(--an-muted);margin-top:6px}',
    '.an-ava{width:30px;height:30px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;background:linear-gradient(135deg,var(--an-a),var(--an-b));font-size:15px;vertical-align:-9px;margin-right:7px;color:#24152c}',
    '.an-stars{position:absolute;inset:0;background-image:radial-gradient(#fff 1px,transparent 1px);background-size:34px 34px;opacity:.18;pointer-events:none}',
    '@media (prefers-reduced-motion:reduce){.an-card,.an-btn{transition:none!important}}'
  ].join('');

  function svgSakura() {
    return '<svg class="an-art" viewBox="0 0 400 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
      '<defs><linearGradient id="sk" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#4a2444"/><stop offset=".55" stop-color="#b24d7b"/><stop offset="1" stop-color="#ffb8cf"/></linearGradient></defs>' +
      '<rect width="400" height="200" fill="url(#sk)"/><circle cx="315" cy="52" r="30" fill="#ffe8c4" opacity=".95"/>' +
      '<path d="M0 158 Q90 110 176 150 T400 132 V200 H0Z" fill="#2b1830" opacity=".85"/>' +
      '<path d="M0 174 Q120 145 235 176 T400 160 V200 H0Z" fill="#1b1022"/>' +
      '<g fill="#ffd4e3" opacity=".9"><circle cx="48" cy="42" r="4"/><circle cx="92" cy="78" r="2.5"/><circle cx="150" cy="40" r="3"/><circle cx="232" cy="70" r="2"/><circle cx="370" cy="98" r="3"/><circle cx="20" cy="112" r="2"/></g>' +
      '<g fill="#2a1728" opacity=".92"><path d="M276 170V116h8v54zM300 170V116h8v54zM268 120h48v7h-48zM262 127h60v5h-60z"/></g>' +
      '<g transform="translate(172 92)"><path d="M-18 46 Q-20 12 0 6 Q20 12 18 46Z" fill="#2a1830"/><path d="M-12 2 Q-20 -26 0 -28 Q20 -26 12 2Z" fill="#3a2038"/><circle cx="0" cy="-24" r="17" fill="#f6d7dd"/><path d="M-17 -30 Q0 -48 17 -30 Q10 -38 0 -38 Q-10 -38 -17 -30Z" fill="#3a2038"/><path d="M-11 -24 q5 -4 9 0" stroke="#5b3042" stroke-width="1.5" fill="none"/><circle cx="-6" cy="-25" r="1.5" fill="#4a2638"/><circle cx="6" cy="-25" r="1.5" fill="#4a2638"/><path d="M-3 20 l3 8 3 -8" stroke="#ffb8cf" stroke-width="3" fill="none"/></g>' +
      '<g fill="#ffd4e3"><path d="M80 22 q10 -12 20 0 q-10 12 -20 0Z" opacity=".8"/><path d="M340 148 q8 -10 16 0 q-8 10 -16 0Z" opacity=".65"/></g>' +
      '</svg>';
  }
  function svgNight() {
    return '<svg class="an-art" viewBox="0 0 400 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
      '<defs><linearGradient id="ng" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#070b1e"/><stop offset=".6" stop-color="#17244a"/><stop offset="1" stop-color="#4a3a72"/></linearGradient></defs>' +
      '<rect width="400" height="200" fill="url(#ng)"/>' +
      '<g fill="#fff"><circle cx="40" cy="30" r="1.5"/><circle cx="90" cy="62" r="1"/><circle cx="140" cy="26" r="1.8"/><circle cx="210" cy="54" r="1"/><circle cx="260" cy="24" r="1.5"/><circle cx="330" cy="80" r="1"/><circle cx="370" cy="36" r="1.7"/><circle cx="300" cy="150" r="1"/></g>' +
      '<circle cx="320" cy="62" r="34" fill="#dbeafe" opacity=".92"/><circle cx="332" cy="53" r="30" fill="#17244a"/>' +
      '<path d="M0 170V148h30v-25h28v47h22v-35h34v35h26v-55h30v55h34v-30h28v30h36v-44h30v44h42v-20h30v32z" fill="#070b18"/>' +
      '<g fill="#9fc8ff" opacity=".65"><rect x="52" y="130" width="4" height="4"/><rect x="126" y="128" width="4" height="4"/><rect x="200" y="118" width="4" height="4"/><rect x="272" y="122" width="4" height="4"/><rect x="344" y="138" width="4" height="4"/></g>' +
      '<g transform="translate(174 112)"><path d="M-22 36 Q-26 8 -8 0 Q8 0 22 36Z" fill="#080b18"/><path d="M-9 -2 Q-8 -30 10 -33 Q26 -28 19 -2 Q14 12 3 12 Q-6 10 -9 -2Z" fill="#080b18"/><path d="M-8 -26 q-4 -12 2 -16 q4 8 2 16M10 -26 q5 -12 10 -15 q1 8 -4 16" fill="#080b18"/><circle cx="14" cy="-3" r="1.6" fill="#9fc8ff"/><path d="M19 8 q14 -1 19 -9 q-3 15 -18 17" fill="#080b18"/></g>' +
      '<path d="M0 200 Q100 172 200 196 T400 180 V200Z" fill="#050814"/>' +
      '</svg>';
  }
  function svgCyber() {
    return '<svg class="an-art" viewBox="0 0 400 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
      '<defs><linearGradient id="cy" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#130a2b"/><stop offset=".6" stop-color="#241047"/><stop offset="1" stop-color="#072a32"/></linearGradient><linearGradient id="sun" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ffef8a"/><stop offset="1" stop-color="#ff5ad1"/></linearGradient></defs>' +
      '<rect width="400" height="200" fill="url(#cy)"/><circle cx="300" cy="70" r="48" fill="url(#sun)" opacity=".85"/>' +
      '<g stroke="#55f7d2" stroke-width="1" opacity=".25"><path d="M0 150 H400 M0 162 H400 M0 176 H400"/><path d="M50 200 L130 130 M130 200 L180 130 M210 200 L240 130 M290 200 L310 130 M360 200 L370 130"/></g>' +
      '<path d="M0 172V142h35v-30h22v60h26v-44h35v44h28v-72h32v72h24v-38h34v38h30v-58h30v58h34v-22h30v52z" fill="#080a18"/>' +
      '<g fill="#55f7d2"><rect x="43" y="124" width="4" height="4"/><rect x="120" y="116" width="4" height="4"/><rect x="198" y="108" width="4" height="4"/><rect x="272" y="132" width="4" height="4"/><rect x="346" y="150" width="4" height="4"/></g>' +
      '<g transform="translate(84 96)"><rect x="-24" y="-20" width="48" height="44" rx="8" fill="#0c1020" stroke="#55f7d2" stroke-width="1" opacity=".9"/><circle cx="-8" cy="-2" r="4" fill="#ff5ad1"/><circle cx="8" cy="-2" r="4" fill="#55f7d2"/><path d="M-12 12 h24" stroke="#55f7d2" stroke-width="2"/></g>' +
      '<path d="M0 200 Q100 180 200 198 T400 184 V200Z" fill="#06070f"/>' +
      '</svg>';
  }

  function code(id, art, kicker, title, sub, c1, c1v, c2, c2v, c3, c3v) {
    return '<div class="an-wrap an-' + id + '">' +
      '<div class="an-hero">' + art +
      '<div class="an-copy"><div class="an-kicker"><i></i>' + kicker + '</div>' +
      '<h2>' + title + '</h2><p>' + sub + '</p></div></div>' +
      '<div class="an-grid">' +
      '<div class="an-card"><div class="an-cap"><span>' + c1 + '</span><b>今日</b></div>' +
      '<p class="an-quote" data-an-quote>“把喜欢的东西留在主页，打开就有好心情。”</p>' +
      '<button class="an-btn" onclick="var q=[\'把喜欢的东西留在主页，打开就有好心情。\',\'今天也要好好吃饭，好好追番。\',\'世界很大，先收藏这一格。\'];var e=this.closest(\'.an-card\').querySelector(\'[data-an-quote]\');e.textContent=\'“\'+q[Math.floor(Math.random()*q.length)]+\'”\'">换一句</button></div>' +
      '<div class="an-card"><div class="an-cap"><span>' + c2 + '</span><b>' + c2v + '</b></div>' +
      '<div class="an-big">' + c3 + '</div><div class="an-small">' + c3v + '</div>' +
      '<div class="an-bar"><i style="width:68%"></i></div></div>' +
      '<div class="an-card"><div class="an-cap"><span>' + c1 + '</span><b>LIVE</b></div>' +
      '<div class="an-big"><span class="an-ava">✿</span>' + c1v + '</div>' +
      '<div class="an-small">本地优先 · 无追踪</div></div>' +
      '</div></div>';
  }

  window.HOME_PRESETS = [
    {
      id: 'sakura', name: '樱花日和', desc: '粉色二次元 · 今日一句 · 追番',
      code: code('sakura', svgSakura(), 'SAKURA DAYS', '樱花日和', '今天也从喜欢的一格开始。', '今日签', '好心情', '追番进度', '68%', '春日限定', '本季进度稳稳推进'),
      css: baseCss + '.an-sakura{--an-a:#ff9ec4;--an-b:#ffd7e6;--an-card:rgba(255,255,255,.075);--an-line:rgba(255,190,215,.24)}.an-sakura .an-hero{background:#3a2038}.an-sakura .an-copy{max-width:64%}'
    },
    {
      id: 'night', name: '星夜追番', desc: '深蓝星空 · 夜航 · 番剧进度',
      code: code('night', svgNight(), 'NIGHT VOYAGE', '星夜追番', '把今晚留给一集好番。', '夜航签', '好梦', '番剧进度', '72%', '今晚看什么', '未看完的番还在等你'),
      css: baseCss + '.an-night{--an-a:#9fc8ff;--an-b:#c4b5fd;--an-card:rgba(255,255,255,.065);--an-line:rgba(159,200,255,.22)}.an-night .an-hero{background:#0b1228}.an-night .an-copy{max-width:62%}'
    },
    {
      id: 'cyber', name: '赛博档案', desc: '霓虹城市 · 状态卡 · 个人档案',
      code: code('cyber', svgCyber(), 'NEON ARCHIVE', '赛博档案', '在霓虹里整理自己的小世界。', '系统签', '在线', '同步率', '86%', '夜行模式', '霓虹亮起，主页上线'),
      css: baseCss + '.an-cyber{--an-a:#55f7d2;--an-b:#ff5ad1;--an-card:rgba(85,247,210,.06);--an-line:rgba(85,247,210,.20);--an-ink:#effffb}.an-cyber .an-hero{background:#0b0a1a}.an-cyber .an-copy{max-width:62%}.an-cyber .an-card:first-child .an-quote{color:#effffb}'
    }
  ];
})();
