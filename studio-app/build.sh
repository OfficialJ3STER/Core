#!/bin/sh
# Rebuild CoreX.exe (needs Go). Run from this folder.
set -e
go mod tidy
go run github.com/akavel/rsrc@latest -arch amd64 -manifest app.manifest -ico corex.ico -o rsrc_windows_amd64.syso
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-H windowsgui -s -w" -o ../public/download/CoreX.exe .
