# -*- coding: utf-8 -*-
import io, os
root = r'C:\Users\one\apkdev\wt-060'
old = {
    'a': '75D3476F242EC5E0D4EEF8C5533B30F376526C833AE057E1800A775889E41859',
    'x': 'E11E60FD78A9EB7C30C606ADF27D8B6E6DE6D02E766950CDB3F6A0AB1FA872DF',
    'l': 'FDB18770EFED7263C26C4383C4ED7A3418DA5CDD73B18F20D6B38444B629B13F',
}
new = {
    'a': '7761885C347BE2F24A3F4788F1F1D6FCE0DEA752E65BE89DADB00A529006EB6A',
    'x': 'F3F74F8B91987771037133D02463D9DE692DFB662B9ACF0026907341F7F65149',
    'l': 'BC83FD7FFD1ABB70A28AA7DE4118EE87E1E0C3BA8BED090C0B6959C54A0772A8',
}
for rel in (r'docs\RELEASE.md', r'releases\README.md', os.path.join(r'C:\Users\one\apkdev\delivery\SourceVerse-0.6.0\README.md')):
    p = rel if os.path.isabs(rel) else os.path.join(root, rel)
    if not os.path.exists(p):
        print('MISSING', p); continue
    s = io.open(p, encoding='utf-8').read()
    for k in 'axl':
        s = s.replace(old[k], new[k])
    io.open(p, 'w', encoding='utf-8', newline='').write(s)
    print('updated', p)
