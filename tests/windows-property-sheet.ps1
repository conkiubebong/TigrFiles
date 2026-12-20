param([uint32]$AppPid, [string]$ItemName)
$ErrorActionPreference = 'Stop'

Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class PropertySheetTest {
    delegate bool EnumProc(IntPtr handle, IntPtr argument);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr argument);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr handle);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr handle);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr handle, uint message, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr handle, out uint process);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr handle, StringBuilder name, int capacity);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr handle, StringBuilder title, int capacity);

    public static IntPtr Find(uint process, string item) {
        IntPtr found = IntPtr.Zero;
        EnumWindows((handle, argument) => {
            uint owner;
            GetWindowThreadProcessId(handle, out owner);
            if (owner != process || !IsWindowVisible(handle)) return true;
            var kind = new StringBuilder(64);
            GetClassName(handle, kind, kind.Capacity);
            if (kind.ToString() != "#32770") return true;
            var title = new StringBuilder(512);
            GetWindowText(handle, title, title.Capacity);
            if (title.ToString().IndexOf(item, StringComparison.Ordinal) < 0) return true;
            found = handle;
            return false;
        }, IntPtr.Zero);
        return found;
    }

    public static bool Present(IntPtr handle) {
        return IsWindow(handle) && IsWindowVisible(handle);
    }

    public static bool Close(IntPtr handle) {
        return PostMessage(handle, 0x0010, IntPtr.Zero, IntPtr.Zero);
    }
}
'@

$handle = [IntPtr]::Zero
for ($attempt = 0; $attempt -lt 60; $attempt++) {
    $handle = [PropertySheetTest]::Find($AppPid, $ItemName)
    if ($handle -ne [IntPtr]::Zero) { break }
    Start-Sleep -Milliseconds 100
}
if ($handle -eq [IntPtr]::Zero) { throw "The Windows property sheet did not appear for $ItemName." }
if (-not [PropertySheetTest]::Close($handle)) { throw 'Could not close the Windows property sheet.' }
for ($attempt = 0; $attempt -lt 30; $attempt++) {
    if (-not [PropertySheetTest]::Present($handle)) { exit 0 }
    Start-Sleep -Milliseconds 100
}
throw 'The Windows property sheet stayed open.'
