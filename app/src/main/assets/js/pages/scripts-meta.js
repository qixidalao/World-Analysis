/* scripts-meta.js — shared script type metadata and presets. */
const TYPE_NAME = { rule: 'RULE', js: 'JS', py: 'PY' };
const TYPE_FULL = { rule: '硬解规则', js: 'JavaScript', py: 'Python' };
const TYPE_ICON = { rule: '📋', js: '📜', py: '🐍' };
const EMOJIS = ['🔥', '📚', '🖼', '🎬', '📺', '🐍', '🎧', '📖', '🌐', '🎵', '⭐', '🧩'];
const UAS = [
    { label: '默认（跟随全局）', val: '' },
    { label: 'Android Chrome', val: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36' },
    { label: 'iPhone Safari', val: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' },
    { label: '桌面 Chrome', val: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' }
  ];
