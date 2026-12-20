#define COBJMACROS
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <lm.h>
#include <shlobj.h>
#include <stdint.h>
#include <string.h>
#include <wchar.h>
#include <wincred.h>
#include <winnetwk.h>

/* Credentials stay in this short-lived worker and are never passed through
 * Tigr's command line, state, inspector or process stdin. */
__declspec(dllexport) DWORD tigr_network_prompt(uint64_t owner, const WCHAR *resource,
                                               const WCHAR *caption, const WCHAR *message) {
    HWND window = (HWND)(uintptr_t)owner;
    if (!IsWindow(window) || !resource || resource[0] != L'\\' || resource[1] != L'\\' ||
        wcslen(resource) > CREDUI_MAX_MESSAGE_LENGTH)
        return ERROR_INVALID_PARAMETER;
    const WCHAR *end = wcschr(resource + 2, L'\\');
    if (!end || end == resource + 2 || end - (resource + 2) > CREDUI_MAX_DOMAIN_LENGTH)
        return ERROR_INVALID_PARAMETER;
    WCHAR server[CREDUI_MAX_DOMAIN_LENGTH + 1] = {0};
    memcpy(server, resource + 2, (end - (resource + 2)) * sizeof(WCHAR));

    CREDUI_INFOW dialog = {0};
    dialog.cbSize = sizeof(dialog);
    dialog.hwndParent = window;
    dialog.pszCaptionText = caption;
    dialog.pszMessageText = message;
    WCHAR account[CREDUI_MAX_USERNAME_LENGTH + 1] = {0};
    WCHAR password[CREDUI_MAX_PASSWORD_LENGTH + 1] = {0};
    BOOL save = FALSE;
    DWORD status = CredUIPromptForCredentialsW(&dialog, server, NULL, 0,
        account, ARRAYSIZE(account), password, ARRAYSIZE(password), &save,
        CREDUI_FLAGS_GENERIC_CREDENTIALS | CREDUI_FLAGS_ALWAYS_SHOW_UI |
        CREDUI_FLAGS_DO_NOT_PERSIST | CREDUI_FLAGS_EXCLUDE_CERTIFICATES);
    if (status == NO_ERROR) {
        if (*account) {
            NETRESOURCEW destination = {0};
            destination.dwType = RESOURCETYPE_ANY;
            destination.lpRemoteName = (LPWSTR)resource;
            status = WNetAddConnection2W(&destination, password, account, CONNECT_TEMPORARY);
        } else {
            status = ERROR_BAD_USERNAME;
        }
    }
    SecureZeroMemory(password, sizeof(password));
    SecureZeroMemory(account, sizeof(account));
    return status;
}

static int append_entry(char *buffer, int capacity, int used, const wchar_t *name, const wchar_t *path) {
    int a = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, name, -1, NULL, 0, NULL, NULL);
    int b = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, path, -1, NULL, 0, NULL, NULL);
    if (!a || !b || a > 1024 || b > 4096) return used;
    if (a + b > capacity - used) return -2;
    WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, name, -1, buffer + used, a, NULL, NULL);
    WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, path, -1, buffer + used + a, b, NULL, NULL);
    return used + a + b;
}

static int discover(char *buffer, int capacity) {
    HRESULT initialized = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
    if (FAILED(initialized)) return -1;
    /* Keep the local server reachable even if Windows network discovery is off. */
    WCHAR local[MAX_COMPUTERNAME_LENGTH + 1];
    DWORD length = MAX_COMPUTERNAME_LENGTH + 1;
    int used = GetComputerNameW(local, &length) ? append_entry(buffer, capacity, 0, local, local) : 0;
    PIDLIST_ABSOLUTE network = NULL;
    IShellFolder *folder = NULL;
    IEnumIDList *items = NULL;
    HRESULT status = SHGetKnownFolderIDList(&FOLDERID_NetworkFolder, 0, NULL, &network);
    if (SUCCEEDED(status))
        status = SHBindToObject(NULL, network, NULL, &IID_IShellFolder, (void **)&folder);
    if (SUCCEEDED(status))
        status = IShellFolder_EnumObjects(folder, NULL, SHCONTF_FOLDERS | SHCONTF_FASTITEMS, &items);
    if (SUCCEEDED(status) && items) {
        for (unsigned i = 0; i < 256 && used >= 0; ++i) {
            PITEMID_CHILD child = NULL;
            if (IEnumIDList_Next(items, 1, &child, NULL) != S_OK) break;
            PIDLIST_ABSOLUTE full = ILCombine(network, child);
            PWSTR path = NULL;
            if (full && SUCCEEDED(SHGetNameFromIDList(full, SIGDN_DESKTOPABSOLUTEPARSING, &path)) &&
                path && path[0] == L'\\' && path[1] == L'\\' && path[2] &&
                !wcspbrk(path + 2, L"\\/:@?")) {
                used = append_entry(buffer, capacity, used, path + 2, path + 2);
            }
            CoTaskMemFree(path);
            CoTaskMemFree(full);
            CoTaskMemFree(child);
        }
        IEnumIDList_Release(items);
    }
    if (folder) IShellFolder_Release(folder);
    CoTaskMemFree(network);
    CoUninitialize();
    return used;
}

__declspec(dllexport) int tigr_network_list(const wchar_t *host, char *buffer, int capacity) {
    if (!host || !buffer || capacity < 16) return -1;
    if (!*host) return discover(buffer, capacity);
    const size_t length = wcslen(host);
    if (length > 253 || wcspbrk(host, L"\\/:@?")) return -1;
    WCHAR server[256] = {L'\\', L'\\'};
    memcpy(server + 2, host, (length + 1) * sizeof(WCHAR));
    DWORD resume = 0;
    unsigned count = 0;
    int used = 0;
    NET_API_STATUS status;
    do {
        SHARE_INFO_1 *rows = NULL;
        DWORD read = 0, total = 0, previous = resume;
        status = NetShareEnum(server, 1, (BYTE **)&rows, 16384, &read, &total, &resume);
        if (status == NERR_Success || status == ERROR_MORE_DATA) {
            for (DWORD i = 0; i < read && used >= 0 && count < 256; ++i) {
                const wchar_t *name = rows[i].shi1_netname;
                if (rows[i].shi1_type != STYPE_DISKTREE || !name || !*name ||
                    wcspbrk(name, L"\\/:") || name[wcslen(name) - 1] == L'$') continue;
                WCHAR path[1024];
                if (swprintf(path, sizeof(path) / sizeof(path[0]), L"%ls\\%ls", server, name) < 0) continue;
                used = append_entry(buffer, capacity, used, name, path);
                ++count;
            }
        }
        NetApiBufferFree(rows);
        if (status == ERROR_MORE_DATA && resume == previous) return -1;
    } while (status == ERROR_MORE_DATA && used >= 0 && count < 256);
    return status == NERR_Success || status == ERROR_MORE_DATA ? used : -1;
}
