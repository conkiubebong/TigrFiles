[CmdletBinding(SupportsShouldProcess)]
param([Parameter(Mandatory)][ValidateSet("Install", "Remove", "SetDefault", "RestoreDefault")][string]$Action)

$ErrorActionPreference = "Stop"
$exe = Join-Path $PSScriptRoot "tigr-files.exe"
if (($Action -in "Install", "SetDefault") -and -not (Test-Path -LiteralPath $exe -PathType Leaf)) {
    throw "Run this script from the extracted Tigr Files package."
}

$owner = "org.daomai.TigrFiles"
$directoryShell = 'Software\Classes\Directory\shell'
$folderVerb = 'TigrFiles.Open'
$folderArguments = '-- "%1\."'
$backupPath = 'Software\DaoMai\TigrFiles'
$backupName = 'PreviousDirectoryVerb'
$verbs = @(
    @{ key = 'Software\Classes\*\shell\TigrFiles.Select'; label = 'Show in Tigr Files'; args = '--select -- "%1"' }
    @{ key = "$directoryShell\TigrFiles.Select"; label = 'Show in Tigr Files'; args = '--select -- "%1"' }
    @{ key = "$directoryShell\$folderVerb"; label = 'Open in Tigr Files'; args = $folderArguments }
    @{ key = 'Software\Classes\SystemFileAssociations\.zip\shell\TigrFiles.BrowseZip'; label = 'Browse ZIP in Tigr Files'; args = '--browse-zip -- "%1"' }
)
$registry = [Microsoft.Win32.Registry]::CurrentUser

function Read-DefaultVerb($Key) {
    $present = $Key.GetValueNames() -contains ''
    $value = $Key.GetValue('', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    $kind = if ($present) { $Key.GetValueKind('').ToString() } else { '' }
    if ($present -and $kind -notin 'String', 'ExpandString') {
        throw 'The current default folder verb has an unsupported registry value type.'
    }
    @{ present = $present; value = $value; kind = $kind }
}

function Set-TigrFolderDefault {
    $registered = $registry.OpenSubKey("$directoryShell\$folderVerb")
    if (-not $registered) { throw 'Register Tigr Files first with -Action Install.' }
    try {
        $command = $registered.OpenSubKey('command')
        try {
            $expected = '"{0}" {1}' -f $exe, $folderArguments
            if ($registered.GetValue('TigrFilesOwner') -ne $owner -or -not $command -or $command.GetValue('') -ne $expected) {
                throw 'Register this Tigr Files package first with -Action Install.'
            }
        } finally {
            if ($command) { $command.Dispose() }
        }
    } finally {
        $registered.Dispose()
    }
    $key = $registry.OpenSubKey($directoryShell, $true)
    try {
        $current = Read-DefaultVerb $key
        if ($current.value -eq $folderVerb) { return $false }
        $backup = $registry.CreateSubKey($backupPath)
        try {
            $backup.SetValue($backupName, ($current | ConvertTo-Json -Compress), [Microsoft.Win32.RegistryValueKind]::String)
            $key.SetValue('', $folderVerb, [Microsoft.Win32.RegistryValueKind]::String)
        } finally {
            $backup.Dispose()
        }
        return $true
    } finally {
        $key.Dispose()
    }
}

function Restore-FolderDefault {
    $key = $registry.OpenSubKey($directoryShell, $true)
    $backup = $registry.OpenSubKey($backupPath, $true)
    try {
        $saved = if ($backup) { $backup.GetValue($backupName) }
        $changed = $false
        $current = if ($key) { $key.GetValue('', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames) }
        if ($current -eq $folderVerb) {
            if (-not $saved) { throw 'No previous folder verb was saved by Tigr Files.' }
            $previous = ConvertFrom-Json -InputObject $saved
            if ($previous.present -isnot [bool] -or ($previous.present -and
                ($previous.kind -notin 'String', 'ExpandString' -or $previous.value -isnot [string] -or $previous.value -eq $folderVerb))) {
                throw 'The saved folder verb is invalid.'
            }
            if ($previous.present) { $key.SetValue('', $previous.value, [Microsoft.Win32.RegistryValueKind]$previous.kind) }
            else { $key.DeleteValue('', $false) }
            $changed = $true
        }
        if ($saved) { $backup.DeleteValue($backupName, $false) }
        return $changed
    } finally {
        if ($key) { $key.Dispose() }
        if ($backup) { $backup.Dispose() }
    }
}

function Publish-ShellAssociationChange {
    if (-not ('TigrFiles.ShellRegistration' -as [type])) {
        Add-Type -Namespace TigrFiles -Name ShellRegistration -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("shell32.dll")]
public static extern void SHChangeNotify(int change, uint flags, System.IntPtr first, System.IntPtr second);
'@
    }
    [TigrFiles.ShellRegistration]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)
}

function Register-LauncherVerbs {
    foreach ($verb in $verbs) {
        $existing = $registry.OpenSubKey($verb.key)
        if ($existing) {
            try {
                if ($existing.GetValue("TigrFilesOwner") -ne $owner) {
                    throw "Another registration owns HKCU\$($verb.key)."
                }
            } finally {
                $existing.Dispose()
            }
        }
    }
    if ($Action -eq 'Remove') {
        if ($PSCmdlet.ShouldProcess('Tigr Files folder default and Explorer menu entries for the current user', 'Remove')) {
            $restored = Restore-FolderDefault
            foreach ($verb in $verbs) { $registry.DeleteSubKeyTree($verb.key, $false) }
            if ($restored) { Publish-ShellAssociationChange }
        }
        return
    }
    foreach ($verb in $verbs) {
        if (-not $PSCmdlet.ShouldProcess("HKCU\$($verb.key)", $Action)) { continue }
        $key = $registry.CreateSubKey($verb.key)
        try {
            $key.SetValue("TigrFilesOwner", $owner)
            $key.SetValue("MUIVerb", $verb.label)
            $key.SetValue("MultiSelectModel", "Single")
            $command = $key.CreateSubKey("command")
            try {
                $command.SetValue("", ('"{0}" {1}' -f $exe, $verb.args))
            } finally {
                $command.Dispose()
            }
        } finally {
            $key.Dispose()
        }
    }
}

$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$mutex = [Threading.Mutex]::new($false, "Global\TigrFiles.ShellRegistration.$sid")
$locked = $false
try {
    try { $locked = $mutex.WaitOne(10000) }
    catch [Threading.AbandonedMutexException] { $locked = $true }
    if (-not $locked) { throw 'Another Tigr Files registration is still in progress.' }
    switch ($Action) {
        'SetDefault' {
            if ($PSCmdlet.ShouldProcess('Default folder opener for the current user', 'Use Tigr Files')) {
                if (Set-TigrFolderDefault) { Publish-ShellAssociationChange }
            }
        }
        'RestoreDefault' {
            if ($PSCmdlet.ShouldProcess('Default folder opener for the current user', 'Restore')) {
                if (Restore-FolderDefault) { Publish-ShellAssociationChange }
            }
        }
        default { Register-LauncherVerbs }
    }
} finally {
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
