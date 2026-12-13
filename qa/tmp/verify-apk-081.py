import re
import sys
import zipfile

for apk in sys.argv[1:]:
    z = zipfile.ZipFile(apk)
    names = z.namelist()
    core = z.read('assets/js/core.js').decode('utf-8')
    ver = re.findall(r"version: '[^']+', versionCode: \d+", core)
    print(apk)
    print('  import-pack.js:', 'assets/js/import-pack.js' in names)
    print('  engine.js bytes:', len(z.read('assets/js/engine.js')))
    print('  node bootstrap:', 'assets/node/bootstrap.js' in names)
    print('  version:', ver[:1])
    print('  assets py:', any(n.startswith('assets/chaquopy/') for n in names))
    print('  libpython:', any(re.match(r'lib/[^/]+/libpython3\.', n) for n in names))
