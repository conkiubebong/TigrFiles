#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shlobj.h>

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
