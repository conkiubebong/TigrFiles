#define _WIN32_WINNT 0x0601
#include <windows.h>
#include <commctrl.h>
#include <stdint.h>
#include "hotkey_chord.h"

enum { launcher_shortcut_id = 12340 };
static HWND registered;
static int pending;
static int active_id;
static int active_chord;
static DWORD active_detail;

static LRESULT CALLBACK shortcut_window(HWND window, UINT message, WPARAM key,
                                         LPARAM detail, UINT_PTR subclass, DWORD_PTR data) {
    (void)data;
    if (message == WM_HOTKEY && key == (WPARAM)active_id && ((DWORD)detail & 0xffff000fu) == active_detail) {
        pending = 1;
        if (IsIconic(window)) ShowWindow(window, SW_RESTORE);
        SetForegroundWindow(window);
        return 0;
    }
    if (message == WM_NCDESTROY) {
        UnregisterHotKey(window, active_id);
        RemoveWindowSubclass(window, shortcut_window, subclass);
        active_id = 0;
        active_chord = 0;
        active_detail = 0;
        registered = NULL;
        pending = 0;
    }
    return DefSubclassProc(window, message, key, detail);
}

__declspec(dllexport)
int32_t tigr_hotkey_set(uint64_t handle, int32_t chord) {
    HWND window = (HWND)(uintptr_t)handle;
    if (!chord) {
        if (registered && registered == window) {
            if (!UnregisterHotKey(window, active_id)) return 0;
            RemoveWindowSubclass(window, shortcut_window, launcher_shortcut_id);
            registered = NULL;
            pending = 0;
            active_id = 0;
            active_chord = 0;
            active_detail = 0;
        }
        return 1;
    }
    int mods = chord / 256;
    int key = chord % 256;
    if (!window || (registered && registered != window) || !tigr_valid_chord(mods, key)) return 0;
    if (registered && active_chord == chord) return 1;
    UINT flags = (mods & TIGR_CONTROL ? MOD_CONTROL : 0) |
                 (mods & TIGR_ALT ? MOD_ALT : 0) |
                 (mods & TIGR_SHIFT ? MOD_SHIFT : 0);
    int candidate = active_id == launcher_shortcut_id ? launcher_shortcut_id + 1 : launcher_shortcut_id;
    if (!registered && !SetWindowSubclass(window, shortcut_window, launcher_shortcut_id, 0)) return 0;
    if (!RegisterHotKey(window, candidate, flags | MOD_NOREPEAT, (UINT)key)) {
        if (!registered) RemoveWindowSubclass(window, shortcut_window, launcher_shortcut_id);
        return 0;
    }
    if (registered && !UnregisterHotKey(window, active_id)) {
        UnregisterHotKey(window, candidate);
        return 0;
    }
    registered = window;
    active_id = candidate;
    active_chord = chord;
    active_detail = MAKELONG(flags, key);
    pending = 0;
    return 1;
}

__declspec(dllexport)
int32_t tigr_hotkey_poll(uint64_t handle) {
    if ((HWND)(uintptr_t)handle != registered) return 0;
    int seen = pending;
    pending = 0;
    return seen;
}
