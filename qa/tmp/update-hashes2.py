# -*- coding: utf-8 -*-
import io, os
root = r'C:\Users\one\apkdev\wt-060'
old = {
    'a': '7761885C347BE2F24A3F4788F1F1D6FCE0DEA752E65BE89DADB00A529006EB6A',
    'x': 'F3F74F8B91987771037133D02463D9DE692DFB662B9ACF0026907341F7F65149',
    'l': 'BC83FD7FFD1ABB70A28AA7DE4118EE87E1E0C3BA8BED090C0B6959C54A0772A8',
}
new = {
    'a': 'D5E4FA40C0F4BB093A692D36556A957DA0C3DD20F945BF8C22418F624AACC1C0',
    'x': '51E2A54F83686170E66BFF10C99D5799EAA9494E673F35D333894CD04FD8468C',
    'l': 'E4063BB1D8BAD0553A045A5A096162B5D50F917715ECA1279572471A1C27754B',
}
files = [os.path.join(root, r'docs\RELEASE.md'), os.path.join(root, r'releases\README.md'),
         r'C:\Users\one\apkdev\delivery\SourceVerse-0.6.0\README.md',
         r'C:\Users\one\apkdev\qa\HANDOFF-0.6.0.md']
for p in files:
    if not os.path.exists(p): print('MISS', p); continue
    s = io.open(p, encoding='utf-8').read()
    for k in 'axl':
        s = s.replace(old[k], new[k])
    io.open(p, 'w', encoding='utf-8', newline='').write(s)
    print('updated', p)
