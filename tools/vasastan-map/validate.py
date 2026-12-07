"""Exit 0 only if the file is an Overpass JSON reply with map elements and no runtime error."""
import json
import sys

try:
    d = json.load(open(sys.argv[1], encoding='utf-8'))
except Exception as e:
    print('not json:', type(e).__name__)
    sys.exit(1)
if not isinstance(d, dict) or not isinstance(d.get('elements'), list):
    print('no elements list')
    sys.exit(1)
rem = str(d.get('remark', ''))
if 'error' in rem.lower():
    print('remark:', rem[:160])
    sys.exit(1)
if len(d['elements']) == 0:
    print('empty')
    sys.exit(1)
ts = (d.get('osm3s') or {}).get('timestamp_osm_base', '?')
print('valid', len(d['elements']), 'elements, data as of', ts)
sys.exit(0)
