#define _WIN32_WINNT 0x0601
#include <windows.h>
#include <commctrl.h>
#include <stdint.h>

enum { launcher_shortcut_id = 12340 };
static HWND registered;
static int pending;

static LRESULT CALLBACK shortcut_window(HWND window, UINT message, WPARAM key,
                                         LPARAM detail, UINT_PTR subclass, DWORD_PTR data) {
    (void)data;
    if (message == WM_HOTKEY && key == launcher_shortcut_id) {
        pending = 1;
        if (IsIconic(window)) ShowWindow(window, SW_RESTORE);
        SetForegroundWindow(window);
        return 0;
    }
    if (message == WM_NCDESTROY) {
        UnregisterHotKey(window, launcher_shortcut_id);
        RemoveWindowSubclass(window, shortcut_window, subclass);
        registered = NULL;
        pending = 0;
    }
    return DefSubclassProc(window, message, key, detail);
}

__declspec(dllexport)
int32_t tigr_hotkey_set(uint64_t handle, int32_t enable) {
    HWND window = (HWND)(uintptr_t)handle;
    if (!enable) {
        if (registered == window && registered) {
            UnregisterHotKey(window, launcher_shortcut_id);
            RemoveWindowSubclass(window, shortcut_window, launcher_shortcut_id);
            registered = NULL;
            pending = 0;
        }
        return 1;
    }
    if (registered == window && registered) return 1;
    if (!window || registered) return 0;
    if (!SetWindowSubclass(window, shortcut_window, launcher_shortcut_id, 0)) return 0;
    if (!RegisterHotKey(window, launcher_shortcut_id, MOD_CONTROL | MOD_NOREPEAT, VK_SPACE)) {
        RemoveWindowSubclass(window, shortcut_window, launcher_shortcut_id);
        return 0;
    }
    registered = window;
    return 1;
}

__declspec(dllexport)
int32_t tigr_hotkey_poll(uint64_t handle) {
    if ((HWND)(uintptr_t)handle != registered) return 0;
    int seen = pending;
    pending = 0;
    return seen;
}
