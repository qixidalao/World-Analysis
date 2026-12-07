#!/usr/bin/env python3
"""Read the signed-in DeepSeek account balance without printing credentials.

Exit codes:
  0  balance is above the threshold (or no numeric balance is available)
  2  balance is at/below the threshold; stop the automatic upgrade loop
  1  balance could not be read

The token is read from the local DSH credential store and is never written to
stdout/stderr. This is a local operator check, not an app runtime feature.
"""
import argparse
import json
import os
import re
import sys
import urllib.request

ENDPOINT = 'https://platform.deepseek.com/api/v0/users/get_user_summary'
SECTION = 'deepseek-account-platform/default:'


def read_token():
    path = os.path.join(os.environ.get('USERPROFILE', ''), '.dsh', '.credentials.yaml')
    if not os.path.exists(path):
        return None
    text = open(path, encoding='utf-8').read()
    start = text.find(SECTION)
    if start < 0:
        return None
    m = re.search(r'(?m)^\s*token:\s*["\']?([^\s"\']+)', text[start:])
    return m.group(1) if m else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--threshold', type=float, default=10.0)
    args = ap.parse_args()
    token = read_token()
    if not token:
        print('BALANCE UNKNOWN: no DeepSeek account token in local credentials')
        return 1
    req = urllib.request.Request(ENDPOINT, headers={
        'x-dsh-auth-token': token,
        'User-Agent': 'sourceverse-balance-check',
    })
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            payload = json.loads(resp.read().decode('utf-8'))
    except Exception as e:
        print('BALANCE UNKNOWN: ' + type(e).__name__)
        return 1
    data = (payload.get('data') or {}).get('biz_data') or {}
    wallets = data.get('normal_wallets') or []
    cny = [float(w['balance']) for w in wallets
           if w.get('currency') == 'CNY' and str(w.get('balance', '')).replace('.', '', 1).replace('-', '', 1).isdigit()]
    if not cny:
        print('BALANCE UNKNOWN: no CNY wallet in response')
        return 1
    balance = sum(cny)
    print('BALANCE CNY %.2f (threshold %.2f)' % (balance, args.threshold))
    if balance <= args.threshold:
        print('BALANCE LOW: stop the automatic upgrade loop and wrap up')
        return 2
    print('BALANCE OK: continue automatic upgrade loop')
    return 0


if __name__ == '__main__':
    sys.exit(main())
