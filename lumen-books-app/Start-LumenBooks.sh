#!/bin/sh
cd "$(dirname "$0")"
exec python3 server/app.py --port 8777
