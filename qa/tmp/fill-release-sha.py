import io, os

root = r'C:\Users\one\apkdev\wt-081'
vals = {
    '{{SHA256_ARM64}}': 'B4D112BDD732B61F20D7E273CD48637B6B74D5E57CF9EB557BD9AE97AD50C117',
    '{{SHA256_X86}}': '7419B88371BCCB547CECD49C539ABE5E972298CC397FD173594C511737E2A32C',
    '{{SHA256_LEAN}}': '822340CF6809C1AC92E7A406F707F014F23EFF467526A2A4818C44BA322D98DF',
    '{{SHA256_DEBUG}}': 'C76B6D312437D0FAA2BA2AE4F964514F26F90ACB0F84D81EA14D47F2F062894D',
    '{{SIZE_ARM64}}': '45003474',
    '{{SIZE_X86}}': '46461559',
    '{{SIZE_LEAN}}': '2184439',
    '{{SIZE_DEBUG}}': '45003474',
}
for rel in ['docs/RELEASE.md', 'releases/README.md']:
    p = os.path.join(root, rel)
    with io.open(p, encoding='utf-8', newline='') as f:
        t = f.read()
    for k, v in vals.items():
        t = t.replace(k, v)
    with io.open(p, 'w', encoding='utf-8', newline='') as f:
        f.write(t)
    print('filled', rel, 'leftover=', t.count('{{'))
