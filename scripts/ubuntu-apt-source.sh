#!/usr/bin/env bash
# Makes sure apt has Ubuntu's own package source before `npx playwright install --with-deps chromium` (CI and Deploy).
#
# Some of GitHub's hosted runners on Amazon's cloud start without it. On 2026-12-10, in 3 of 16 jobs there, apt read
# only Microsoft's package source, and Playwright failed with "Unable to locate package" for the fonts the runner image
# doesn't already have. Every other job on the same image (ubuntu-26.04, 20261207.23.1) read Ubuntu's mirror list,
# /etc/apt/apt-mirrors.txt. This script only reads apt's settings (`--print-uris` downloads nothing). When no Ubuntu
# source is set, it adds Ubuntu's archive for this release, checked with Ubuntu's own key, and prints a warning on the
# run, so GitHub shows how often it happens.
set -euo pipefail

if apt-get update --print-uris -q | grep -qE "^'(mirror\+file:[^']*apt-mirrors\.txt/|https?://[^/']*\.ubuntu\.com/)"; then
  echo "apt has Ubuntu's package source."
  exit 0
fi

codename=$(. /etc/os-release && echo "$VERSION_CODENAME")
# Where apt reads extra sources (normally /etc/apt/sources.list.d/).
eval "$(apt-config shell parts Dir::Etc::sourceparts/d)"
echo "::warning::This runner has no Ubuntu package source; adding archive.ubuntu.com ($codename)."
sudo tee "${parts}ubuntu-archive.sources" > /dev/null <<EOF
Types: deb
URIs: http://archive.ubuntu.com/ubuntu/
Suites: $codename $codename-updates $codename-backports $codename-security
Components: main universe restricted multiverse
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg
EOF
