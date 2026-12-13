import sys, zipfile, hashlib, json, re

files = sys.argv[1:]
for apk in files:
    z = zipfile.ZipFile(apk)
    names = set(z.namelist())
    eng = z.read('assets/js/engine.js').decode('utf-8', 'replace') if 'assets/js/engine.js' in names else ''
    core = z.read('assets/js/core.js').decode('utf-8', 'replace') if 'assets/js/core.js' in names else ''
    boot = z.read('assets/node/bootstrap.js').decode('utf-8', 'replace') if 'assets/node/bootstrap.js' in names else ''
    out = {
        'apk': apk.split('\\')[-1],
        'bytes': len(open(apk, 'rb').read()),
        'sha256': hashlib.sha256(open(apk, 'rb').read()).hexdigest().upper(),
        'entries': len(names),
        'view_js': 'assets/js/view.js' in names,
        'import_pack_js': 'assets/js/import-pack.js' in names,
        'engine_bytes': len(eng.encode('utf-8')),
        'engine_has_meta': 'attachFetchMeta' in eng,
        'engine_has_authstage': 'authStage' in eng,
        'engine_has_maskcode': '_maskCode' in eng,
        'engine_no_navtree_def': 'navTree(doc' not in eng and 'genericExtract(' not in eng,
        'engine_bundle_calls': 'compileBundle' in eng,
        'core_081_160': "version: '0.8.1', versionCode: 160" in core,
        'node_bootstrap': 'assets/node/bootstrap.js' in names,
        'node_no_process_exit': ('process.exit(' not in boot) if boot else None,
        'libnode': [n for n in names if n.endswith('libnode.so')],
        'librou_node': [n for n in names if n.endswith('librou_node.so')],
        'chaquopy_build': 'assets/chaquopy/build.json' in names,
        'python_so': [n for n in names if re.search(r'libpython3.*\.so$', n)][:2],
        'pages_container': [n for n in names if n in (
            'assets/js/pages/browse.js', 'assets/js/pages/list.js',
            'assets/js/pages/detail.js', 'assets/js/pages/search.js')],
    }
    print(json.dumps(out, ensure_ascii=False))
