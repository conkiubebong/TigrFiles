param([Parameter(Mandatory)][string]$Binary)

$ErrorActionPreference = 'Stop'
$Binary = (Get-Item -LiteralPath $Binary).FullName
$script = Join-Path (Split-Path -Parent $Binary) 'register-launcher.ps1'
$hive = [Microsoft.Win32.Registry]::CurrentUser
$directory = 'Software\Classes\Directory\shell'
$backupPath = 'Software\DaoMai\TigrFiles'
$backupName = 'PreviousDirectoryVerb'
$folderVerb = 'TigrFiles.Open'
$previous = 'TigrFiles.FolderQa.' + [guid]::NewGuid().ToString('N')
$started = [Collections.Generic.List[int]]::new()
$qa = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) $previous)
$targetName = 'Th' + [char]0x01b0 + ' m' + [char]0x1ee5 + 'c QA'
$target = (New-Item -ItemType Directory -Path (Join-Path $qa.FullName $targetName)).FullName

function Assert-True([bool]$Condition, [string]$Description) {
    if (-not $Condition) { throw $Description }
}

function Assert-ShellLaunch([string]$ExpectedArgument, [string]$TargetPath = $target, [string]$Verb = '') {
    $start = [Diagnostics.ProcessStartInfo]::new($TargetPath)
    $start.UseShellExecute = $true
    if ($Verb) { $start.Verb = $Verb }
    $app = [Diagnostics.Process]::Start($start)
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        $item = if ($app) { Get-CimInstance Win32_Process -Filter "ProcessId=$($app.Id)" -ErrorAction SilentlyContinue }
        if ($item -and $item.ExecutablePath -eq $Binary -and $item.CommandLine.Contains($TargetPath)) {
            $started.Add([int]$item.ProcessId)
            Assert-True ($item.CommandLine.Contains($ExpectedArgument)) "Wrong verb opened $TargetPath"
            return
        }
        Start-Sleep -Milliseconds 100
    }
    throw "Windows Shell did not launch the packaged executable for $TargetPath."
}

$ownedVerbPaths = @('Software\Classes\*\shell\TigrFiles.Select', "$directory\TigrFiles.Select", "$directory\$folderVerb",
    'Software\Classes\SystemFileAssociations\.zip\shell\TigrFiles.BrowseZip')
foreach ($path in $ownedVerbPaths) {
    $existing = $hive.OpenSubKey($path)
    if ($existing) {
        $existing.Dispose()
        throw 'Run this test in a Windows account without an existing Tigr Files registration.'
    }
}
$oldBackup = $hive.OpenSubKey($backupPath)
if ($oldBackup) {
    try { Assert-True ($oldBackup.GetValueNames() -notcontains $backupName) 'Existing Tigr Files default backup found.' }
    finally { $oldBackup.Dispose() }
}
$key = $hive.CreateSubKey($directory)
$hadOriginal = $key.GetValueNames() -contains ''
$original = $key.GetValue('', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
if ($hadOriginal) { $originalKind = $key.GetValueKind('') }
$appData = $env:LOCALAPPDATA
$env:LOCALAPPDATA = $qa.FullName
try {
    $fallback = $key.CreateSubKey("$previous\command")
    try { $fallback.SetValue('', ('"{0}" --select -- "%1\."' -f $Binary)) }
    finally { $fallback.Dispose() }
    $key.SetValue('', $previous, [Microsoft.Win32.RegistryValueKind]::ExpandString)
    & $script -Action Install
    Assert-True ($key.GetValue('') -eq $previous) 'Install changed the previous handler.'
    $file = Join-Path $target ($targetName + '.txt')
    Set-Content -LiteralPath $file -Value 'Tigr Files test fixture'
    Assert-ShellLaunch ' --select -- "' $file 'TigrFiles.Select'
    Assert-ShellLaunch ' --select -- "' $target 'TigrFiles.Select'
    & $script -Action SetDefault -WhatIf
    Assert-True ($key.GetValue('') -eq $previous) 'WhatIf altered the previous handler.'
    & $script -Action SetDefault
    & $script -Action SetDefault
    Assert-True ($key.GetValue('') -eq $folderVerb) 'Tigr Files was not selected.'
    Assert-ShellLaunch ' -- "'
    & $script -Action RestoreDefault
    Assert-True ($key.GetValue('') -eq $previous) 'Restore did not recover the previous handler.'
    Assert-True ($key.GetValueKind('') -eq 'ExpandString') 'Restore changed the registry value type.'
    Assert-ShellLaunch ' --select -- "'
    $key.DeleteValue('')
    & $script -Action SetDefault
    & $script -Action RestoreDefault
    Assert-True ($key.GetValueNames() -notcontains '') 'Restore did not remove the added default value.'
    $key.SetValue('', $previous)
    & $script -Action SetDefault
    & $script -Action Remove
    Assert-True ($key.GetValue('') -eq $previous) 'Remove did not restore the previous handler.'
    & $script -Action Install
    & $script -Action SetDefault
    $key.SetValue('', "$previous.Newer")
    & $script -Action Remove
    Assert-True ($key.GetValue('') -eq "$previous.Newer") 'Remove discarded a newer system choice.'
    Assert-True ($key.GetSubKeyNames() -notcontains $folderVerb) 'Remove left the Tigr Files folder verb.'
    Assert-True ($key.GetSubKeyNames() -notcontains 'TigrFiles.Select') 'Remove left the folder reveal verb.'
} finally {
    if ($hadOriginal) { $key.SetValue('', $original, $originalKind) }
    else { $key.DeleteValue('', $false) }
    & $script -Action Remove
    $key.DeleteSubKeyTree($previous, $false)
    $key.Dispose()
    foreach ($id in $started) {
        $process = Get-Process -Id $id -ErrorAction SilentlyContinue
        if ($process -and $process.Path -eq $Binary) { $null = $process.CloseMainWindow() }
    }
    $env:LOCALAPPDATA = $appData
}
Write-Output 'Windows Shell opened Unicode folders, invoked the file and folder reveal verbs, restored the previous verb and preserved a newer choice.'
