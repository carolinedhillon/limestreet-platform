#!/bin/bash
set -euo pipefail

platform_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"

osascript - "$platform_dir" <<'APPLESCRIPT'
on run argv
    set projectCommand to "cd " & quoted form of (item 1 of argv) & " && "
    tell application "/System/Applications/Utilities/Terminal.app"
        do script (projectCommand & "npm run dev:api")
        do script (projectCommand & "npm run dev:hub")
        activate
    end tell
end run
APPLESCRIPT
