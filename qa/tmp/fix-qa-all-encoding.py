# -*- coding: utf-8 -*-
# qa-all.ps1 统一回 UTF-8 BOM（与仓库其它脚本一致），保留缓存审计步骤
import io
p = r'C:\Users\one\apkdev\wt-060\scripts\qa-all.ps1'
raw = io.open(p, 'rb').read()
if raw.startswith(b'\xff\xfe'):
    text = raw.decode('utf-16-le')
elif raw.startswith(b'\xef\xbb\xbf'):
    text = raw.decode('utf-8-sig')
else:
    text = raw.decode('utf-8')
io.open(p, 'wb').write(b'\xef\xbb\xbf' + text.encode('utf-8'))
print('qa-all.ps1 -> UTF-8 BOM', len(text))
