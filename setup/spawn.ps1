param([Parameter(Mandatory = $true)][string]$Script)
$work = Split-Path -Parent (Split-Path -Parent $Script)
$process = Start-Process -FilePath "cmd.exe" -ArgumentList @("/k", "`"$Script`"") -WorkingDirectory $work -PassThru
Write-Output $process.Id
