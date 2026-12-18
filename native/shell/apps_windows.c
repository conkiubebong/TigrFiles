#define _WIN32_WINNT 0x0601
#define COBJMACROS
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <string.h>

static int app_value(const WCHAR *value, char buffer[512]) {
    if (!value || !*value) return 0;
    return WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, value, -1, buffer, 512, NULL, NULL);
}

static int run_app(ITEMIDLIST *item) {
    SHELLEXECUTEINFOW info = {0};
    info.cbSize = sizeof(info);
    info.fMask = SEE_MASK_IDLIST | SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI;
    info.lpIDList = item;
    info.nShow = SW_SHOWNORMAL;
    return ShellExecuteExW(&info) ? 1 : -3;
}

__declspec(dllexport)
int tigr_registered_apps(const char *wanted, char *buffer, int capacity) {
    if (!wanted || capacity < 0 || (!wanted[0] && !buffer)) return -3;
    if (FAILED(CoInitializeEx(NULL, COINIT_APARTMENTTHREADED))) return -1;
    IShellFolder *desktop = NULL, *folder = NULL;
    ITEMIDLIST *base = NULL;
    IEnumIDList *entries = NULL;
    int result = -1, used = 0, count = 0;
    if (FAILED(SHParseDisplayName(L"shell:AppsFolder", NULL, &base, 0, NULL))) goto cleanup;
    if (FAILED(SHGetDesktopFolder(&desktop))) goto cleanup;
    if (FAILED(IShellFolder_BindToObject(desktop, base, NULL, &IID_IShellFolder, (void **)&folder))) goto cleanup;
    if (FAILED(IShellFolder_EnumObjects(folder, NULL, SHCONTF_FOLDERS | SHCONTF_NONFOLDERS, &entries))) goto cleanup;
    result = wanted[0] ? -2 : 0;
    ITEMIDLIST *relative = NULL;
    while (entries && IEnumIDList_Next(entries, 1, &relative, NULL) == S_OK) {
        ITEMIDLIST *item = ILCombine(base, relative);
        CoTaskMemFree(relative);
        if (!item) continue;
        WCHAR *id = NULL, *title = NULL;
        char key[512], name[512];
        int id_size = 0, name_size = 0;
        if (SUCCEEDED(SHGetNameFromIDList(item, SIGDN_PARENTRELATIVEPARSING, &id))) {
            id_size = app_value(id, key);
        }
        int matched = id_size && wanted[0] && strcmp(key, wanted) == 0;
        if (matched) {
            result = run_app(item);
        } else if (id_size && !wanted[0] && SUCCEEDED(SHGetNameFromIDList(item, SIGDN_NORMALDISPLAY, &title))) {
            name_size = app_value(title, name);
            if (name_size && id_size + name_size <= capacity - used) {
                memcpy(buffer + used, key, id_size);
                memcpy(buffer + used + id_size, name, name_size);
                used += id_size + name_size;
                result = used;
                ++count;
            }
        }
        CoTaskMemFree(id);
        CoTaskMemFree(title);
        CoTaskMemFree(item);
        if (matched || count >= 1024) break;
    }
cleanup:
    if (entries) IEnumIDList_Release(entries);
    if (folder) IShellFolder_Release(folder);
    if (desktop) IShellFolder_Release(desktop);
    CoTaskMemFree(base);
    CoUninitialize();
    return result;
}
