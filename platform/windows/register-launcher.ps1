[CmdletBinding(SupportsShouldProcess)]
param([Parameter(Mandatory)][ValidateSet("Install", "Remove")][string]$Action)

$ErrorActionPreference = "Stop"
$exe = Join-Path $PSScriptRoot "tigr-files.exe"
if ($Action -eq "Install" -and -not (Test-Path -LiteralPath $exe -PathType Leaf)) {
    throw "Run this script from the extracted Tigr Files package."
}

$owner = "org.daomai.TigrFiles"
$verbs = @(
    @{ key = 'Software\Classes\*\shell\TigrFiles.Select'; label = 'Show in Tigr Files'; args = '--select -- "%1"' }
    @{ key = 'Software\Classes\Directory\shell\TigrFiles.Open'; label = 'Open in Tigr Files'; args = '-- "%1\."' }
    @{ key = 'Software\Classes\SystemFileAssociations\.zip\shell\TigrFiles.BrowseZip'; label = 'Browse ZIP in Tigr Files'; args = '--browse-zip -- "%1"' }
)
$registry = [Microsoft.Win32.Registry]::CurrentUser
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
foreach ($verb in $verbs) {
    if (-not $PSCmdlet.ShouldProcess("HKCU\$($verb.key)", $Action)) {
        continue
    }
    if ($Action -eq "Remove") {
        $registry.DeleteSubKeyTree($verb.key, $false)
        continue
    }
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
