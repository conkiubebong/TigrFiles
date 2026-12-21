#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shlobj.h>
#include <commctrl.h>
#include <dbt.h>
#include <stdint.h>

static HWND watched_window;
static DWORD drive_mask;
static ULONGLONG next_drive_check;
static int volume_notice;

/* Bit 0 is dark appearance. Bit 1 is reduced interface motion. */
__declspec(dllexport) int tigr_system_appearance(void) {
    DWORD light = 1;
    DWORD bytes = sizeof(light);
    BOOL animate = TRUE;
    if (RegGetValueW(HKEY_CURRENT_USER,
            L"Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize",
            L"AppsUseLightTheme", RRF_RT_REG_DWORD, NULL, &light, &bytes) != ERROR_SUCCESS)
        light = 1;
    if (!SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, &animate, 0)) animate = TRUE;
    return (light == 0 ? 1 : 0) | (!animate ? 2 : 0);
}

static LRESULT CALLBACK watch_volumes(HWND window, UINT message, WPARAM event,
                                      LPARAM detail, UINT_PTR id, DWORD_PTR data) {
    (void)data;
    if (message == WM_DEVICECHANGE &&
        (event == DBT_DEVNODES_CHANGED || event == DBT_DEVICEARRIVAL || event == DBT_DEVICEREMOVECOMPLETE))
        volume_notice = 1;
    if (message == WM_NCDESTROY) {
        RemoveWindowSubclass(window, watch_volumes, id);
        watched_window = NULL;
    }
    return DefSubclassProc(window, message, event, detail);
}

__declspec(dllexport) int tigr_volume_watch_start(uint64_t handle) {
    HWND window = (HWND)(uintptr_t)handle;
    if (watched_window || !IsWindow(window)) return 0;
    if (!SetWindowSubclass(window, watch_volumes, 12350, 0)) return 0;
    watched_window = window;
    volume_notice = 0;
    drive_mask = GetLogicalDrives();
    next_drive_check = GetTickCount64() + 1000;
    return 1;
}

__declspec(dllexport) void tigr_volume_watch_stop(uint64_t handle) {
    HWND window = (HWND)(uintptr_t)handle;
    if (!watched_window || watched_window != window) return;
    RemoveWindowSubclass(window, watch_volumes, 12350);
    watched_window = NULL;
}

__declspec(dllexport) int tigr_volume_watch_poll(uint64_t handle) {
    if (!watched_window || watched_window != (HWND)(uintptr_t)handle) return 0;
    ULONGLONG now = GetTickCount64();
    int changed = volume_notice;
    volume_notice = 0;
    /* SUBST and network mappings can change the drive mask without a media event. */
    if (changed || now >= next_drive_check) {
        DWORD drives = GetLogicalDrives();
        next_drive_check = now + 1000;
        if (drives && drives != drive_mask) {
            drive_mask = drives;
            changed = 1;
        }
    }
    return changed;
}

/* Use the current Shell path so OneDrive and other folder redirections work. */
__declspec(dllexport) int tigr_user_place(int folder, char *output, int capacity) {
    static const GUID objects = {0x31c0dd25, 0x9439, 0x4f12, {0xbf, 0x41, 0x7f, 0xf4, 0xed, 0xa3, 0x87, 0x22}};
    static const GUID *const folders[] = {
        &FOLDERID_Desktop, &FOLDERID_Documents, &FOLDERID_Downloads,
        &FOLDERID_Music, &FOLDERID_Pictures, &FOLDERID_Videos, &objects
    };
    if (folder < 0 || folder >= (int)(sizeof(folders) / sizeof(folders[0]))) return 0;
    HRESULT initialized = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
    if (FAILED(initialized) && initialized != RPC_E_CHANGED_MODE) return 0;
    PWSTR path = NULL;
    const DWORD flags = folder == 6 ? 0 : KF_FLAG_DONT_VERIFY;
    HRESULT status = SHGetKnownFolderPath(folders[folder], flags, NULL, &path);
    int length = SUCCEEDED(status) && path
        ? WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, path, -1, output, capacity, NULL, NULL)
        : 0;
    CoTaskMemFree(path);
    if (SUCCEEDED(initialized)) CoUninitialize();
    return length ? length - 1 : 0;
}

/* Labels are read only from fixed volumes. A disconnected remote drive can block. */
__declspec(dllexport) int tigr_drive_label(int letter, char *output, int capacity) {
    if (letter < 'A' || letter > 'Z') return 0;
    WCHAR root[] = {(WCHAR)letter, L':', L'\\', 0};
    UINT type = GetDriveTypeW(root);
    if (type == DRIVE_REMOTE) return -1;
    WCHAR label[MAX_PATH + 1];
    if (type != DRIVE_FIXED || !GetVolumeInformationW(root, label, MAX_PATH + 1, NULL, NULL, NULL, NULL, 0))
        return 0;
    int length = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, label, -1, output, capacity, NULL, NULL);
    return length ? length - 1 : 0;
}
