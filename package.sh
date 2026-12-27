#!/bin/bash
set -euo pipefail

echo "Building & packaging Meroshare Analytics for Chrome and Firefox..."
npm run package
echo "Done! Release artifacts are in releases/"
