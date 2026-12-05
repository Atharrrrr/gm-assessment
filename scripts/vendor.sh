#!/bin/sh
# Install the pinned runtime packages without npm (npm fails in the sandbox with "407 Proxy Authentication Required").
# For each exact version: fetch registry metadata, download the tarball with curl, check its sha512 against the
# registry's dist.integrity, unpack it into node_modules/. No install scripts run.
# Writes licences.json (name, version, licence, integrity, tarball, dev) as the licence record.
# PKGS ship in the app (package.json "dependencies"); DEV_PKGS are build tools only ("devDependencies" plus
# their exact resolved tree for linux-x64-glibc, from temp/m0b/resolve.py). test/restrictions.test.js checks both lists.
set -eu
cd "$(dirname "$0")/.."
PKGS="maplibre-gl@6.21.0 three@0.187.0 polygon-clipping@0.15.7 splaytree@3.1.2 robust-predicates@3.0.2 polylabel@2.1.0 tinyqueue@3.0.0 terra-draw@1.40.0 terra-draw-maplibre-gl-adapter@1.5.0"
DEV_PKGS="vite@8.4.1 rolldown@1.3.4 @rolldown/binding-linux-x64-gnu@1.3.4 @rolldown/pluginutils@1.1.1 @oxc-project/types@0.160.0 postcss@8.5.34 nanoid@3.3.20 picocolors@1.1.1 source-map-js@1.3.0 picomatch@4.0.7 tinyglobby@0.2.17 fdir@6.5.0 lightningcss@1.33.0 lightningcss-linux-x64-gnu@1.33.0 detect-libc@2.1.2 typescript@7.0.2 @typescript/typescript-linux-x64@7.0.2"
mkdir -p node_modules
rec="node_modules/.licences.tmp"; : > "$rec"
for spec in $PKGS $DEV_PKGS; do
  name=${spec%@*}; ver=${spec##*@}
  meta=$(curl -sf -m 30 "https://registry.npmjs.org/$name/$ver")
  url=$(printf '%s' "$meta" | python3 -I -c 'import json,sys;print(json.load(sys.stdin)["dist"]["tarball"])')
  want=$(printf '%s' "$meta" | python3 -I -c 'import json,sys;print(json.load(sys.stdin)["dist"]["integrity"])')
  tgz="node_modules/$(printf %s "$name" | tr / _)-$ver.tgz"
  curl -sf -m 120 -o "$tgz" "$url"
  got="sha512-$(openssl dgst -sha512 -binary "$tgz" | base64 -w0)"
  [ "$got" = "$want" ] || { echo "INTEGRITY FAIL $spec"; rm -f "$tgz"; exit 1; }
  rm -rf "node_modules/$name" && mkdir -p "node_modules/$name"
  tar -xzf "$tgz" -C "node_modules/$name" --strip-components=1 && rm -f "$tgz"
  case " $DEV_PKGS " in *" $spec "*) dev=1 ;; *) dev=0 ;; esac
  printf '%s\t%s\t%s\t%s\t%s\n' "$name" "$ver" "$want" "$url" "$dev" >> "$rec"
  echo "ok $spec"
done
python3 -I - "$rec" <<'EOF'
import json, sys
rows = [l.rstrip('\n').split('\t') for l in open(sys.argv[1])]
out = [{'name': n, 'version': v, 'license': json.load(open(f'node_modules/{n}/package.json')).get('license'), 'integrity': i, 'tarball': u, 'dev': d == '1'} for n, v, i, u, d in rows]
json.dump(out, open('licences.json', 'w'), indent=1, ensure_ascii=False)
print('licences.json:', ', '.join(f"{o['name']} {o['license']}" for o in out))
EOF
rm -f "$rec"
