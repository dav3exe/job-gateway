# Stops this project's gateway and dashboard, and nothing else: only node processes listening on
# the gateway port (4100) or the dashboard port (4200) on this machine.
# Usage: powershell -ExecutionPolicy Bypass -File scripts/stop-servers.ps1
param([int[]]$Ports = @(4100, 4200))

$stopped = 0
foreach ($port in $Ports) {
  $owners = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique
  foreach ($id in $owners) {
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$id"
    if ($process.Name -ne 'node.exe') { Write-Output "Port $port is used by $($process.Name), not node; left alone."; continue }
    Write-Output "Stopping $id on port ${port}: $($process.CommandLine)"
    Stop-Process -Id $id -Force
    $stopped += 1
  }
}
if ($stopped -eq 0) { Write-Output 'Nothing to stop: the gateway and dashboard are not running.' }
