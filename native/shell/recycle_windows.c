#define COBJMACROS
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <wchar.h>

static const PROPERTYKEY original_folder = {{0x9b174b33, 0x40ff, 0x11d2,
    {0xa2, 0x7e, 0, 0xc0, 0x4f, 0xc3, 0x08, 0x71}}, 2};
static const PROPERTYKEY deleted_at = {{0x9b174b33, 0x40ff, 0x11d2,
    {0xa2, 0x7e, 0, 0xc0, 0x4f, 0xc3, 0x08, 0x71}}, 3};
static const PROPERTYKEY original_name = {{0x41cf5ae0, 0xf75a, 0x4806,
    {0xbd, 0x87, 0x59, 0xc7, 0xd9, 0x24, 0x8e, 0xb9}}, 100};

static int append_utf8(const wchar_t *s, char *out, int size) {
    if (size <= 0) return 0;
    return WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, s, -1, out, size, NULL, NULL);
}

static int restore_item(IShellFolder *folder, PCUITEMID_CHILD item, const wchar_t *recycled,
                        const wchar_t *origin, const wchar_t *parent) {
    DWORD attributes = GetFileAttributesW(parent);
    if (attributes == INVALID_FILE_ATTRIBUTES || !(attributes & FILE_ATTRIBUTE_DIRECTORY)) return -4;
    if (GetFileAttributesW(origin) != INVALID_FILE_ATTRIBUTES) return -3;
    if (GetLastError() != ERROR_FILE_NOT_FOUND) return -4;
    IContextMenu *menu = NULL;
    HRESULT hr = IShellFolder_GetUIObjectOf(folder, NULL, 1, &item, &IID_IContextMenu,
                                           NULL, (void **)&menu);
    if (FAILED(hr)) return -1;
    CMINVOKECOMMANDINFO command = {0};
    command.cbSize = sizeof(command);
    command.fMask = CMIC_MASK_NOASYNC | CMIC_MASK_FLAG_NO_UI;
    command.lpVerb = "undelete";
    command.nShow = SW_SHOWNORMAL;
    hr = IContextMenu_InvokeCommand(menu, &command);
    IContextMenu_Release(menu);
    if (FAILED(hr) || GetFileAttributesW(origin) == INVALID_FILE_ATTRIBUTES) return -1;
    return GetFileAttributesW(recycled) == INVALID_FILE_ATTRIBUTES &&
           GetLastError() == ERROR_FILE_NOT_FOUND ? 1 : -1;
}

/* List Shell entries, or restore one matching the previously listed physical identity and path. */
__declspec(dllexport) int tigr_recycle_items(const wchar_t *wanted, const wchar_t *expected,
                                            char *output, int capacity) {
    if (!wanted || !expected || (*wanted == 0 && (!output || capacity <= 0))) return -1;
    if (FAILED(CoInitializeEx(NULL, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE))) return -1;
    IShellFolder *desktop = NULL, *folder = NULL;
    IEnumIDList *entries = NULL;
    PIDLIST_ABSOLUTE base = NULL;
    int result = -1, used = 0, rows = 0;
    if (FAILED(SHParseDisplayName(L"shell:RecycleBinFolder", NULL, &base, 0, NULL)) ||
        FAILED(SHGetDesktopFolder(&desktop)) ||
        FAILED(IShellFolder_BindToObject(desktop, base, NULL, &IID_IShellFolder, (void **)&folder)) ||
        FAILED(IShellFolder_EnumObjects(folder, NULL, SHCONTF_FOLDERS | SHCONTF_NONFOLDERS, &entries)))
        goto cleanup;
    result = *wanted ? -2 : 0;
    PITEMID_CHILD relative = NULL;
    while (entries && IEnumIDList_Next(entries, 1, &relative, NULL) == S_OK) {
        PIDLIST_ABSOLUTE full = ILCombine(base, relative);
        IShellItem2 *item = NULL;
        wchar_t *id = NULL, *parent = NULL, *name = NULL;
        int matched = 0;
        if (full && SUCCEEDED(SHGetNameFromIDList(full, SIGDN_FILESYSPATH, &id)) &&
            (!*wanted || wcscmp(id, wanted) == 0) &&
            SUCCEEDED(SHCreateItemFromIDList(full, &IID_IShellItem2, (void **)&item)) &&
            SUCCEEDED(IShellItem2_GetString(item, &original_folder, &parent)) &&
            SUCCEEDED(IShellItem2_GetString(item, &original_name, &name)) &&
            parent && *parent && name && *name && wcspbrk(name, L"/\\:") == NULL) {
            wchar_t origin[32768];
            size_t path_length = wcslen(parent);
            if (path_length + wcslen(name) + 2 <= sizeof(origin) / sizeof(*origin)) {
                wcscpy(origin, parent);
                if (parent[path_length - 1] != L'\\') wcscat(origin, L"\\");
                wcscat(origin, name);
                if (*wanted) {
                    matched = 1;
                    if (wcscmp(origin, expected) == 0)
                        result = restore_item(folder, relative, id, origin, parent);
                } else {
                    wchar_t stamp[32] = L"";
                    FILETIME utc, local;
                    SYSTEMTIME time;
                    if (SUCCEEDED(IShellItem2_GetFileTime(item, &deleted_at, &utc)) &&
                        FileTimeToLocalFileTime(&utc, &local) && FileTimeToSystemTime(&local, &time)) {
                        swprintf(stamp, 32, L"%04u-%02u-%02u %02u:%02u", time.wYear,
                                 time.wMonth, time.wDay, time.wHour, time.wMinute);
                    }
                    int a = append_utf8(id, output + used, capacity - used);
                    int b = a ? append_utf8(origin, output + used + a, capacity - used - a) : 0;
                    int c = b ? append_utf8(stamp, output + used + a + b, capacity - used - a - b) : 0;
                    if (c) {
                        used += a + b + c;
                        result = used;
                        ++rows;
                    }
                }
            }
        }
        if (item) IShellItem2_Release(item);
        CoTaskMemFree(id);
        CoTaskMemFree(parent);
        CoTaskMemFree(name);
        CoTaskMemFree(full);
        CoTaskMemFree(relative);
        if (matched || rows >= 400) break;
    }
cleanup:
    if (entries) IEnumIDList_Release(entries);
    if (folder) IShellFolder_Release(folder);
    if (desktop) IShellFolder_Release(desktop);
    CoTaskMemFree(base);
    CoUninitialize();
    return result;
}

#ifndef FOFX_RECYCLEONDELETE
#define FOFX_RECYCLEONDELETE 0x00080000
#endif

/* Only ask the Shell to recycle; there is no unlink or permanent-delete fallback. */
__declspec(dllexport) int tigr_recycle(const wchar_t *path) {
    wchar_t volume[MAX_PATH + 1];
    if (!path || !GetVolumePathNameW(path, volume, MAX_PATH + 1)) return -1;
    UINT type = GetDriveTypeW(volume);
    if (type != DRIVE_FIXED && type != DRIVE_REMOVABLE) return -1;

    HRESULT init = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
    if (FAILED(init)) return -2;
    IFileOperation *operation = NULL;
    IShellItem *item = NULL;
    BOOL aborted = FALSE;
    HRESULT hr = CoCreateInstance(&CLSID_FileOperation, NULL, CLSCTX_INPROC_SERVER,
                                  &IID_IFileOperation, (void **)&operation);
    if (SUCCEEDED(hr))
        hr = IFileOperation_SetOperationFlags(operation, FOFX_RECYCLEONDELETE |
             FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT);
    if (SUCCEEDED(hr))
        hr = SHCreateItemFromParsingName(path, NULL, &IID_IShellItem, (void **)&item);
    if (SUCCEEDED(hr)) hr = IFileOperation_DeleteItem(operation, item, NULL);
    if (SUCCEEDED(hr)) hr = IFileOperation_PerformOperations(operation);
    if (SUCCEEDED(hr)) hr = IFileOperation_GetAnyOperationsAborted(operation, &aborted);
    if (item) IShellItem_Release(item);
    if (operation) IFileOperation_Release(operation);
    CoUninitialize();
    return SUCCEEDED(hr) && !aborted ? 1 : -2;
}

__declspec(dllexport) int tigr_open_recycle_bin(void) {
    HRESULT init = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
    if (FAILED(init)) return -1;
    SHELLEXECUTEINFOW request = {0};
    request.cbSize = sizeof(request);
    request.fMask = SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI;
    request.lpVerb = L"open";
    request.lpFile = L"shell:RecycleBinFolder";
    request.nShow = SW_SHOWNORMAL;
    BOOL accepted = ShellExecuteExW(&request);
    CoUninitialize();
    return accepted ? 1 : -1;
}
