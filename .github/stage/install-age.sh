#!/bin/bash
set -euo pipefail
dir=$(mktemp -d "$RUNNER_TEMP/age.XXXXXXXX")
cd "$dir"
curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 \
  https://github.com/FiloSottile/age/releases/download/v1.3.1/age-v1.3.1-linux-amd64.tar.gz -o age.tar.gz
echo 'bdc69c09cbdd6cf8b1f333d372a1f58247b3a33146406333e30c0f26e8f51377  age.tar.gz' | sha256sum -c -
tar -xzf age.tar.gz age/age age/age-keygen
echo "FNF_AGE_BIN=$dir/age/age" >> "$GITHUB_ENV"
