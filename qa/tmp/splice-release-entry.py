import io, os, sys

root = r'C:\Users\one\apkdev\wt-081'
entry_path = os.path.join(root, 'qa', 'tmp', 'merge-081-release-entry.md')
with io.open(entry_path, encoding='utf-8', newline='') as f:
    block = f.read()
if block.startswith('\ufeff'):
    block = block[1:]
block = block.replace('\r\n', '\n').replace('\r', '\n').rstrip('\n') + '\n'

for rel in ['docs/RELEASE.md', 'releases/README.md']:
    p = os.path.join(root, rel)
    with io.open(p, encoding='utf-8', newline='') as f:
        text = f.read()
    nl = '\r\n' if '\r\n' in text else '\n'
    lines = text.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    start = None
    end = None
    for i, ln in enumerate(lines):
        if ln.startswith('<<<<<<< HEAD'):
            start = i
        elif ln.startswith('>>>>>>> ') and start is not None:
            end = i
            break
    if start is None or end is None:
        raise SystemExit('markers not found in ' + rel)
    new_lines = lines[:start] + block.split('\n') + lines[end + 1:]
    out = nl.join(new_lines)
    with io.open(p, 'w', encoding='utf-8', newline='') as f:
        f.write(out)
    print('spliced', rel, 'removed lines', end - start + 1, '-> block lines', block.count('\n'))
