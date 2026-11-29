# 婧愮晫 路 SourceVerse

涓€涓彲缂栫▼鐨?Android 瑙ｆ瀽瀹㈡埛绔€?
绔欑偣瑙勫垯銆丣S/Python 鑴氭湰銆佺晫闈㈢粍浠躲€佹墿灞曞寘閮藉湪鏈湴锛涗笉渚濊禆杩滅▼鍚庣銆傚師鐢?Android + WebView SPA锛屽畨瑁呭嵆鐢ㄣ€?
> 鏈」鐩敤浜庡涔?Android / WebView / 鑴氭湰寮曟搸 / 瑙ｆ瀽鎶€鏈€傝閬靛畧鐩爣绔欑偣鏉℃涓庡綋鍦版硶寰嬶紝涓嶈鐢ㄤ簬渚垫潈鎴栭潪娉曞唴瀹广€?
---

## 褰撳墠鐗堟湰

**1.10.78 / versionCode 134**

| 鍖?| 閫傜敤 |
|---|---|
| [SourceVerse-1.10.78-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.78/SourceVerse-1.10.78-arm64.apk) | 鎵嬫満銆乤rm64 璁惧锛屽惈 CPython 3.14 路 27.4 MB |
| [SourceVerse-1.10.78-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.78/SourceVerse-1.10.78-x86_64.apk) | x86_64 妯℃嫙鍣?璁惧锛屽惈 Python |
| [SourceVerse-1.10.78-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.78/SourceVerse-1.10.78-lean.apk) | 鏃?Python 杩愯鏃讹紝浣撶Н灏?|

鏍￠獙鍊煎拰瀹夎璇存槑瑙?[releases/README.md](releases/README.md)銆?
APK 涓嶆墦杩?Git 宸ヤ綔鏍戯紙`.gitignore` 鎺掗櫎 `*.apk`锛夛紝鏂囦欢鍦?**GitHub Releases**銆?鐐逛笂闈㈣〃鏍奸噷鐨勯摼鎺ヤ笅杞斤紝鐒跺悗浠婚€変竴绉嶅畨瑁咃細

- **鎵嬫満**锛氱洿鎺ョ偣涓嬭浇濂界殑 APK 瀹夎锛堥渶鍏佽銆屽畨瑁呮湭鐭ュ簲鐢ㄣ€嶏級
- **鐢佃剳 / adb**锛?
  ```sh
  adb install -r ~/Downloads/SourceVerse-1.10.78-arm64.apk
  ```

- minSdk锛歅ython 鍖?24锛宭ean 23
- ABI锛歛rm64-v8a / x86_64
- 褰撳墠涓哄紑鍙戠鍚?`apkdev`锛屼笉鏄晢搴楁寮忕鍚?
---

## 鍔熻兘

| 妯″潡 | 璇存槑 |
|---|---|
| 绔欑偣 | 鏂板缓/缂栬緫/鍚仠/鍒犻櫎锛涢粯璁ょ珯鐐癸紱绂佺敤绔欑偣浠嶆樉绀?|
| 瑙ｆ瀽 | 瑙勫垯锛圕SS 閫夋嫨鍣級/ JS / Python 涓夌鏂瑰紡 |
| 澶氭枃浠?| 鏂囦欢鏍囩銆佸叆鍙ｃ€佺浉瀵?import銆佸姩鎬?`import()`銆丆ommonJS |
| 鍙傛暟 | `CONFIG` / `config` 鑷姩鐢熸垚琛ㄥ崟锛岃繍琛屾椂 `CFG` |
| 缁勪欢 | 鍥剧墖銆佹爣棰樸€佹鏂囥€佸ご鍍忋€佸ご鍥俱€侀敭鍊笺€佺粺璁°€佽繘搴︺€佽瘎鍒嗐€佸垪琛ㄣ€佸浘闆嗐€佹寜閽瓑 |
| 瑙勫垯 | CSS 琛ㄥ崟/JSON 婧愮爜锛涘垪琛?璇︽儏/鍒嗛〉/棰戦亾锛涘湪绾胯鍒欐簮涓庣鍚嶆簮 |
| 涓婚〉 | 娆㈣繋璇€佸姛鑳藉崱銆佺珯鐐广€佺户缁鐪嬨€佸叕鍛娿€佽嚜瀹氫箟鍖哄潡銆佽儗鏅浘 |
| 鑷畾涔夊竷灞€ | 妯″潡椤哄簭銆佽疆鎾珮搴︺€佸崱鐗囧垪鏁帮紱淇濆瓨杩斿洖鐩爣 |
| 娴忚 | 涓婚〉缂撳瓨 0鈥?440 鍒嗛挓锛涘垪琛ㄨ嚜鍔ㄧ炕椤?|
| 鎾斁 | HLS / m3u8銆乄ebView 鎾斁銆佹í灞忋€佹墜鍔裤€佺画鎾€佸垎鐗?IndexedDB 缂撳瓨 |
| 妯″潡 | 寮€鍙戣€?瀹樻柟 PyPI/绗笁鏂瑰晢搴楋紝鎼滅储銆佹潵婧愩€佷緷璧栥€佽嚜鍔ㄥ姞杞姐€侀缂栬瘧鎻愮ず |
| 缁堢 | shell銆丳ython銆丣S銆佹枃浠堕潰鏉裤€佸揩鎹烽敭 |
| 鎵╁睍鍖?| 璇硶銆佺粍浠躲€佽鍒欐ā鏉裤€佷富棰樸€侀〉闈€侀椤靛竷灞€鍧?|
| 鑷畾涔夎娉?| 鍏抽敭瀛?绫诲瀷/甯搁噺/鍑芥暟/娉ㄩ噴锛屾寜鎵╁睍鍚嶇敓鏁?|
| 璇硶閰嶈壊 | 棰勮鑹?+ 鑷畾涔夎壊锛屾墍鏈夎瑷€鍏辩敤 |
| 鐑慨澶?| RSA-SHA256 绛惧悕銆乺ollout 鐏板害銆佸洖婊?|
| 鏇存柊 | 鍏充簬椤垫鏌ユ洿鏂般€佷笅杞藉苟瀹夎 APK |
| 鏃ュ織 | 澶氶€夈€佸叏閫夈€佸鍒堕€変腑銆侀敊璇繃婊?|

---

## 鏂囨。

瀹屾暣鐩綍瑙?[docs/index.md](docs/index.md)銆?
鍦ㄧ嚎鏂囨。绔欙細**https://qixidalao.github.io/World-Analysis/**

### 鍏ラ棬

- [蹇€熶笂鎵媇(docs/QUICKSTART.md)
- [鐢ㄦ埛鎵嬪唽](docs/USER_GUIDE.md)
- [鑴氭湰 API](docs/SCRIPT_API.md)
- [瑙勫垯 API](docs/RULE_API.md)
- [Python API](docs/PYTHON_API.md)

### 杩涢樁

- [楂樼骇鐢ㄦ硶](docs/ADVANCED.md)
- [鎵╁睍鍖匽(docs/PLUGINS.md)
- [鐣岄潰鑷畾涔塢(docs/CUSTOMIZE.md)
- [妯″潡鍟嗗簵](docs/MODULES.md)
- [缁堢](docs/TERMINAL.md)

### 缁存姢

- [鐑慨澶嶄笌鏇存柊](docs/HOTFIX_UPDATE.md)
- [瀹夊叏妯″瀷](docs/SECURITY.md)
- [FAQ](docs/FAQ.md)
- [鏋勫缓](docs/BUILD.md)
- [鍙戝竷璁板綍](docs/RELEASE.md)
- [鏋舵瀯](docs/ARCHITECTURE.md)
- [椤甸潰鏍慮(docs/APP_TREE.md)
- [鐘舵€乚(docs/STATE.md)
- [缂栬緫鍣?SDK](docs/EDITOR.md)
- [UI 缁勪欢](docs/UI.md)
- [鏋舵瀯鎬濈淮瀵煎浘](docs/MINDMAP.md)
- [淇℃伅鍚屾瀹¤](docs/AUDIT.md)
- [浠ｇ爜妯″潡涓?API](docs/CODE_MODULES.md)
- [妯″潡 API 绱㈠紩](docs/API_INDEX.md)
- [妯″潡鍖栨敹灏剧姸鎬乚(docs/MODULARIZATION_STATUS.md)
- [鏋舵瀯 V2](docs/ARCHITECTURE_V2.md)
- [鑷姩寰幆浣欓妫€鏌(docs/BALANCE.md)
- [妯″潡娓呭崟 JSON](docs/modules.json)
- [DSH Project Compass](docs/DSH_COMPASS.md)
- 淇℃伅瀹¤鑴氭湰锛歚scripts/audit-info.ps1`

App 鍐咃細**璁剧疆 鈫?鍏充簬 鈫?鏂囨。涓績**锛堝湪绾胯鍙栵紱澶辫触鎻愮ず QQ 缇?452480715锛夈€?
---

## 蹇€熻窇閫?
1. 鏂板缓绔欑偣 鈫?閫夋嫨瑙勫垯 / JS / Python锛?2. 鍐?`parse(url, html)`锛岃繑鍥?`home` / `list` / `detail` / `player`锛?3. 缂栬緫鍣ㄦ祴璇?URL锛?4. 鍥炰富椤甸€夋嫨绔欑偣锛?5. 娴忚銆佹悳绱€佽鎯呫€佹挱鏀俱€?
鏈€灏?JS锛?
```js
export default {
  name: '绀轰緥绔欑偣',
  site: 'https://example.com',
  home() { return this.site + '/'; },
  parse(url, html) {
    return { type: 'home', heroes: [], cats: [], sections: [] };
  }
};
```

鏇村瑙?[蹇€熶笂鎵媇(docs/QUICKSTART.md)銆?
---

## 鏋勫缓

鎵嬪伐鏋勫缓锛屼笉渚濊禆 Gradle 鍑哄寘锛?
```powershell
powershell -ExecutionPolicy Bypass -File build.ps1 -WithPython -PyAbi arm64-v8a -PyVersion 3.14 -OutName SourceVerse-arm64.apk
```

缁嗚妭銆佺鍚嶃€佷笁 ABI銆丳ython 璧勪骇瑙?[BUILD.md](docs/BUILD.md)銆?
---

## 鐩綍

```text
app/                 Android 搴旂敤
  src/main/assets/   WebView SPA锛坖s/css/pages锛?  src/main/java/     JsBridge / NetClient / TermBridge / HotFix
  src/main/python/   CPython 鑴氭湰寮曟搸
pyruntime/           Chaquopy 鎵撳寘杩愯鏃?docs/                鏂囨。
releases/            鍙戝竷璇存槑 + SHA-256锛圓PK 鍦?GitHub Releases锛?build.ps1            鎵嬪伐鏋勫缓鑴氭湰
```

---

## 瀹夊叏涓庨檺鍒?
宸插仛锛?
- 鐑慨澶嶉獙绛俱€佸洖婊氥€佺伆搴︼紱
- 鎵╁睍鍖呮潈闄愮‘璁ゃ€佸崌绾?鍗歌浇娓呯悊锛?- 瑙勫垯婧愮鍚嶆牎楠岋紱
- 澶栭摼涓嶅姭鎸?SPA锛?- 鍙戝竷 APK 鎵弿 R18/澶囦唤鏂囦欢銆?
鏈仛锛?
- 鎵╁睍鍖呭己娌欑锛?- 鏀粯/璁稿彲璇侊紙鍟嗕笟鍔熻兘锛夈€?- 鍘熺敓鎾斁鍣?鎸佷箙 PTY锛?- 鐢熶骇鍟嗗簵绛惧悕銆?
璇﹁ [SECURITY.md](docs/SECURITY.md)銆?
---

## 璁稿彲

鏈」鐩互 **AGPL-3.0** 鍙戝竷锛岃 [LICENSE](LICENSE)銆?
绗笁鏂逛緷璧栵紙hls.js / OkHttp / Okio / Chaquopy 绛夛級淇濈暀鍚勮嚜璁稿彲銆?
鏈」鐩?*涓嶅唴缃换浣曠珯鐐硅鍒欐垨鎴愪汉鍐呭**锛涗粨搴撲腑鐨勭ず渚嬪彧浣跨敤 `example.com`銆?
