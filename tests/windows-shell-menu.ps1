param([string]$Action, [string]$Item, [int]$ProcessId = 0, [string]$Submenu = '')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName Accessibility,System.Windows.Forms
Add-Type -ReferencedAssemblies Accessibility -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using Accessibility;

public static class ShellMenuTest {
    delegate bool EnumProc(IntPtr handle, IntPtr argument);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr argument);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr handle);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr handle, out uint process);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr handle, StringBuilder name, int capacity);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern void mouse_event(uint flags, uint x, uint y, uint data, IntPtr extra);
    [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr window, uint id,
        ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IAccessible accessible);

    static bool IsMenu(IntPtr handle, int processId) {
        if (!IsWindowVisible(handle)) return false;
        uint owner;
        GetWindowThreadProcessId(handle, out owner);
        if (processId != 0 && owner != (uint)processId) return false;
        var kind = new StringBuilder(64);
        GetClassName(handle, kind, kind.Capacity);
        return kind.ToString() == "#32768";
    }

    public static IntPtr Find(int processId) {
        IntPtr menu = IntPtr.Zero;
        EnumWindows((handle, argument) => {
            if (!IsMenu(handle, processId)) return true;
            menu = handle;
            return false;
        }, IntPtr.Zero);
        return menu;
    }

    public static int[] PositionInMenus(int processId, string wanted) {
        int[] point = null;
        EnumWindows((handle, argument) => {
            if (!IsMenu(handle, processId)) return true;
            point = Position(handle, wanted);
            return point == null;
        }, IntPtr.Zero);
        return point;
    }

    public static void Move(int x, int y) {
        if (!SetCursorPos(x, y)) throw new InvalidOperationException("Could not move to the test menu item");
    }

    public static void Click(int x, int y) {
        Move(x, y);
        mouse_event(2, 0, 0, 0, IntPtr.Zero);
        mouse_event(4, 0, 0, 0, IntPtr.Zero);
    }

    public static int[] Position(IntPtr window, string wanted) {
        var id = typeof(IAccessible).GUID;
        foreach (uint objectId in new uint[] {0xfffffffc, 0}) {
            IAccessible menu;
            if (AccessibleObjectFromWindow(window, objectId, ref id, out menu) != 0) continue;
            var position = Locate(menu, wanted, 2);
            if (position != null) return position;
        }
        return null;
    }

    static int[] Locate(IAccessible menu, string wanted, int depth) {
        for (int index = 1; index <= menu.accChildCount; index++) {
            IAccessible item = null;
            try { item = menu.get_accChild(index) as IAccessible; }
            catch (ArgumentException) { }
            catch (COMException) { }
            var owner = item ?? menu;
            int id = item == null ? index : 0;
            try {
                if (String.Equals(owner.get_accName(id), wanted, StringComparison.Ordinal)) {
                    int x, y, width, height;
                    owner.accLocation(out x, out y, out width, out height, id);
                    if (width > 0 && height > 0) return new int[] { x + width / 2, y + height / 2 };
                }
                if (depth > 0 && item != null) {
                    var position = Locate(item, wanted, depth - 1);
                    if (position != null) return position;
                }
            }
            catch (ArgumentException) { }
            catch (COMException) { }
        }
        return null;
    }
}
'@

$menu = [IntPtr]::Zero
for ($attempt = 0; $attempt -lt 50; $attempt++) {
    $menu = [ShellMenuTest]::Find($ProcessId)
    if ($menu -ne [IntPtr]::Zero) { break }
    Start-Sleep -Milliseconds 100
}
if ($menu -eq [IntPtr]::Zero) { throw 'Windows Shell popup did not appear.' }
if ($Submenu) {
    $parentPoint = [ShellMenuTest]::Position($menu,$Submenu)
    if ($null -eq $parentPoint) { throw "Shell submenu '$Submenu' absent." }
    [ShellMenuTest]::Move($parentPoint[0],$parentPoint[1])
}
$point = $null
for ($attempt = 0; $attempt -lt 45; $attempt++) {
    $point = [ShellMenuTest]::PositionInMenus($ProcessId,$Item)
    if ($null -ne $point) { break }
    Start-Sleep -Milliseconds 100
}
if ($null -eq $point) { throw "Shell command '$Item' absent." }
if ($Action -eq 'dismiss') {
    [Windows.Forms.SendKeys]::SendWait('{ESC}')
    if ($Submenu) { [Windows.Forms.SendKeys]::SendWait('{ESC}') }
} else {
    [ShellMenuTest]::Click($point[0],$point[1])
}
for ($attempt = 0; $attempt -lt 40; $attempt++) {
    if ([ShellMenuTest]::Find($ProcessId) -eq [IntPtr]::Zero) { exit 0 }
    Start-Sleep -Milliseconds 100
}
throw 'Windows Shell menu stayed open.'
