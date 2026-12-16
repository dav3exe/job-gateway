#!/bin/sh
# Supervisor for the job gateway on macOS and Linux, started by `npm run autostart:install`
# (a LaunchAgent or a systemd user service); scripts/run-gateway.cmd is the Windows one.
# Restarts the gateway after a crash. Stops for good on exit code 3 (device unlinked, or another
# instance took over), because restarting cannot fix that: a person has to act first.
# NODE is the node binary to use (the service sets it, since it starts with a minimal PATH).

cd "$(dirname "$0")/.." || exit 1
mkdir -p data/logs
LOG=data/logs/gateway.log
NODE_BIN=${NODE:-node}
CHILD=

# Stopped by the service manager (or Ctrl+C): stop the gateway too, then this loop.
stop() {
  if [ -n "$CHILD" ]; then kill -TERM "$CHILD" 2>/dev/null; wait "$CHILD" 2>/dev/null; fi
  exit 0
}
trap stop TERM INT

while :; do
  # Rotate the log at about 10 MB, keeping one previous file.
  if [ -f "$LOG" ] && [ "$(wc -c < "$LOG")" -gt 10485760 ]; then mv -f "$LOG" data/logs/gateway.old.log; fi

  echo "{\"msg\":\"supervisor: starting gateway\",\"time\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}" >> "$LOG"
  # In the background and waited for, so the trap above runs as soon as a stop arrives.
  "$NODE_BIN" --env-file-if-exists=.env dist/server.js >> "$LOG" 2>&1 &
  CHILD=$!
  wait "$CHILD"
  CODE=$?
  CHILD=

  if [ "$CODE" -eq 3 ]; then
    echo "{\"msg\":\"supervisor: gateway needs attention, not restarting\",\"code\":3,\"time\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}" >> "$LOG"
    exit 3
  fi
  echo "{\"msg\":\"supervisor: gateway exited, restarting in 15 s\",\"code\":$CODE,\"time\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}" >> "$LOG"
  sleep 15
done
