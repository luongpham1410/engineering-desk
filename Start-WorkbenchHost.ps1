param([string]$PythonPath)
$ErrorActionPreference = 'Stop'
try {
    $root = Split-Path -Parent $PSScriptRoot
    $candidates = @((Join-Path $root 'runtime\python.exe'), $PythonPath, $env:DESK_PYTHON,
        (Join-Path $PSScriptRoot '.venv\Scripts\python.exe'),
        (Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe'))
    $python = $candidates | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
    if (-not $python) { $python = (Get-Command python.exe -ErrorAction Stop).Source }
    $pythonw = Join-Path (Split-Path -Parent $python) 'pythonw.exe'
    $arguments = @('-B','-X','utf8',('"{0}"' -f (Join-Path $PSScriptRoot 'host_console.py')))
    if (Test-Path -LiteralPath $pythonw -PathType Leaf) {
        Start-Process -FilePath $pythonw -ArgumentList $arguments -WorkingDirectory $PSScriptRoot
    } else {
        Start-Process -FilePath $python -ArgumentList $arguments -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
    }
} catch {
    Add-Type -AssemblyName PresentationFramework
    [System.Windows.MessageBox]::Show($_.Exception.Message, '服务器控制台') | Out-Null
    exit 1
}
