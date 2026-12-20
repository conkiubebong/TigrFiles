param([string]$Action, [string]$Item)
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
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr handle, StringBuilder name, int capacity);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern void mouse_event(uint flags, uint x, uint y, uint data, IntPtr extra);
    [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr window, uint id,
        ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IAccessible accessible);

    public static IntPtr Find() {
        IntPtr menu = IntPtr.Zero;
        EnumWindows((handle, argument) => {
            if (!IsWindowVisible(handle)) return true;
            var kind = new StringBuilder(64);
            GetClassName(handle, kind, kind.Capacity);
            if (kind.ToString() != "#32768") return true;
            menu = handle;
            return false;
        }, IntPtr.Zero);
        return menu;
    }

    public static void Click(int x, int y) {
        if (!SetCursorPos(x, y)) throw new InvalidOperationException("Could not move to the test menu item");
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
            var item = menu.get_accChild(index) as IAccessible;
            var owner = item ?? menu;
            int id = item == null ? index : 0;
            string name;
            try { name = owner.get_accName(id); }
            catch (COMException) { continue; }
            if (String.Equals(name, wanted, StringComparison.Ordinal)) {
                int x, y, width, height;
                owner.accLocation(out x, out y, out width, out height, id);
                return new int[] { x + width / 2, y + height / 2 };
            }
            if (depth > 0 && item != null) {
                var position = Locate(item, wanted, depth - 1);
                if (position != null) return position;
            }
        }
        return null;
    }
}
'@

$menu = [IntPtr]::Zero
for ($attempt = 0; $attempt -lt 50; $attempt++) {
    $menu = [ShellMenuTest]::Find()
    if ($menu -ne [IntPtr]::Zero) { break }
    Start-Sleep -Milliseconds 100
}
if ($menu -eq [IntPtr]::Zero) { throw 'Windows Shell popup did not appear.' }
$point = [ShellMenuTest]::Position($menu,$Item)
if ($null -eq $point) { throw "Shell command '$Item' absent." }
if ($Action -eq 'dismiss') {
    [Windows.Forms.SendKeys]::SendWait('{ESC}')
} else {
    [ShellMenuTest]::Click($point[0],$point[1])
}
for ($attempt = 0; $attempt -lt 40; $attempt++) {
    if ([ShellMenuTest]::Find() -eq [IntPtr]::Zero) { exit 0 }
    Start-Sleep -Milliseconds 100
}
throw 'Windows Shell menu stayed open.'
