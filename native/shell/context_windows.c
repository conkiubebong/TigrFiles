#define _WIN32_WINNT 0x0601
#define COBJMACROS
#include <windows.h>
#include <shlobj.h>
#include <string.h>
#include <wchar.h>

#define VERB_CAPACITY 128
#define LABEL_CAPACITY 192

typedef struct {
    const wchar_t *verb;
    const wchar_t *label;
    char *output;
    int capacity;
    int length;
    UINT picked;
    int matches;
    int visited;
} Commands;

typedef struct {
    IContextMenu3 *menu3;
    IContextMenu2 *menu2;
} MenuMessages;

static LRESULT CALLBACK context_owner(HWND window, UINT message, WPARAM wparam, LPARAM lparam) {
    MenuMessages *handlers = (MenuMessages *)GetWindowLongPtrW(window, GWLP_USERDATA);
    if (message == WM_INITMENUPOPUP || message == WM_DRAWITEM || message == WM_MEASUREITEM || message == WM_MENUCHAR) {
        LRESULT result = 0;
        if (handlers && handlers->menu3 &&
            SUCCEEDED(IContextMenu3_HandleMenuMsg2(handlers->menu3, message, wparam, lparam, &result))) return result;
        if (handlers && handlers->menu2 && message != WM_MENUCHAR &&
            SUCCEEDED(IContextMenu2_HandleMenuMsg(handlers->menu2, message, wparam, lparam))) {
            return message == WM_INITMENUPOPUP ? 0 : TRUE;
        }
    }
    return DefWindowProcW(window, message, wparam, lparam);
}

static HWND make_owner(HWND parent, POINT point) {
    const wchar_t *name = L"TigrFileShellMenuOwner";
    WNDCLASSW klass = {0};
    klass.hInstance = GetModuleHandleW(NULL);
    klass.lpszClassName = name;
    klass.lpfnWndProc = context_owner;
    if (!RegisterClassW(&klass) && GetLastError() != ERROR_CLASS_ALREADY_EXISTS) return NULL;
    return CreateWindowExW(WS_EX_TOOLWINDOW, name, NULL, WS_POPUP, point.x, point.y, 1, 1,
                           parent, NULL, klass.hInstance, NULL);
}

typedef struct {
    HWND owner;
    DWORD pid;
    BOOL visible;
} DialogSearch;

static BOOL CALLBACK find_dialog(HWND window, LPARAM context) {
    DialogSearch *search = (DialogSearch *)context;
    DWORD pid = 0;
    GetWindowThreadProcessId(window, &pid);
    if (pid != search->pid || window == search->owner || !IsWindowVisible(window)) return TRUE;
    search->visible = TRUE;
    return FALSE;
}

static void wait_for_shell_dialogs(HWND owner) {
    DialogSearch search = {owner, GetCurrentProcessId(), FALSE};
    ULONGLONG deadline = GetTickCount64() + 800;
    for (;;) {
        MSG message;
        while (PeekMessageW(&message, NULL, 0, 0, PM_REMOVE)) {
            if (message.message == WM_QUIT) return;
            TranslateMessage(&message);
            DispatchMessageW(&message);
        }
        search.visible = FALSE;
        EnumWindows(find_dialog, (LPARAM)&search);
        if (!search.visible && GetTickCount64() >= deadline) return;
        MsgWaitForMultipleObjects(0, NULL, FALSE, 40, QS_ALLINPUT);
    }
}

static void clean_label(wchar_t *label) {
    wchar_t *dest = label;
    for (const wchar_t *source = label; *source && *source != L'\t'; ++source) {
        if (*source == L'&') {
            if (source[1] != L'&') continue;
            ++source;
        }
        if (*source >= 32 && *source != 127) *dest++ = *source;
    }
    *dest = L'\0';
}

static BOOL read_verb(IContextMenu *context, UINT offset, wchar_t *verb) {
    HRESULT hr = IContextMenu_GetCommandString(context, offset, GCS_VERBW, NULL, (char *)verb, VERB_CAPACITY);
    if (FAILED(hr)) {
        char ansi[VERB_CAPACITY] = {0};
        hr = IContextMenu_GetCommandString(context, offset, GCS_VERBA, NULL, ansi, VERB_CAPACITY);
        ansi[VERB_CAPACITY - 1] = 0;
        if (FAILED(hr) || !MultiByteToWideChar(CP_ACP, 0, ansi, -1, verb, VERB_CAPACITY)) return FALSE;
    }
    if (!verb[0] || verb[VERB_CAPACITY - 1]) return FALSE;
    for (const wchar_t *ch = verb; *ch; ++ch) if (*ch < 32 || *ch == 127) return FALSE;
    return TRUE;
}

static void record_command(Commands *commands, UINT id, const wchar_t *verb, const wchar_t *label) {
    if (commands->verb) {
        if (_wcsicmp(verb, commands->verb) == 0 && wcscmp(label, commands->label) == 0) {
            commands->picked = id;
            ++commands->matches;
        }
        return;
    }
    char verb_utf8[VERB_CAPACITY * 4];
    char label_utf8[LABEL_CAPACITY * 4];
    int v = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, verb, -1, verb_utf8, sizeof(verb_utf8), NULL, NULL);
    int l = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, label, -1, label_utf8, sizeof(label_utf8), NULL, NULL);
    if (!v || !l || v + l > commands->capacity - commands->length) return;
    memcpy(commands->output + commands->length, verb_utf8, v);
    commands->length += v;
    commands->output[commands->length - 1] = '\t';
    memcpy(commands->output + commands->length, label_utf8, l);
    commands->length += l;
    commands->output[commands->length - 1] = '\n';
}

static void visit_commands(IContextMenu *context, HMENU menu, UINT last, int depth, Commands *commands) {
    int count = GetMenuItemCount(menu);
    for (int position = 0; position < count && commands->visited < 256; ++position) {
        ++commands->visited;
        wchar_t label[LABEL_CAPACITY] = {0};
        MENUITEMINFOW item = {0};
        item.cbSize = sizeof(item);
        item.fMask = MIIM_ID | MIIM_STATE | MIIM_FTYPE | MIIM_SUBMENU | MIIM_STRING;
        item.dwTypeData = label;
        item.cch = LABEL_CAPACITY;
        if (!GetMenuItemInfoW(menu, position, TRUE, &item) || (item.fState & MFS_DISABLED)) continue;
        if (item.hSubMenu) {
            if (depth < 5) visit_commands(context, item.hSubMenu, last, depth + 1, commands);
            continue;
        }
        if (item.wID < 1 || item.wID > last || item.cch >= LABEL_CAPACITY - 1 ||
            (item.fType & MFT_SEPARATOR)) continue;
        wchar_t verb[VERB_CAPACITY] = {0};
        clean_label(label);
        if (label[0] && read_verb(context, item.wID - 1, verb)) record_command(commands, item.wID, verb, label);
    }
}

/* This runs in a dedicated worker so installed Shell handlers stay outside the UI process. */
static int file_context(const wchar_t *path, HWND parent, int x, int y, Commands *commands) {
    DWORD attributes = GetFileAttributesW(path);
    if (attributes == INVALID_FILE_ATTRIBUTES || (attributes & FILE_ATTRIBUTE_REPARSE_POINT)) return -1;
    if (FAILED(CoInitializeEx(NULL, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE))) return -1;

    int outcome = -1;
    PIDLIST_ABSOLUTE item = NULL;
    PCUITEMID_CHILD child = NULL;
    IShellFolder *folder = NULL;
    IContextMenu *context = NULL;
    HMENU menu = NULL;
    HWND owner = NULL;
    MenuMessages handlers = {0};
    POINT point = {x, y};
    if (!parent || !ClientToScreen(parent, &point)) GetCursorPos(&point);

    if (FAILED(SHParseDisplayName(path, NULL, &item, 0, NULL))) goto cleanup;
    if (FAILED(SHBindToParent(item, &IID_IShellFolder, (void **)&folder, &child))) goto cleanup;
    owner = make_owner(parent, point);
    if (!owner) goto cleanup;
    if (FAILED(IShellFolder_GetUIObjectOf(folder, owner, 1, &child, &IID_IContextMenu, NULL,
                                        (void **)&context))) goto cleanup;

    menu = CreatePopupMenu();
    if (!menu) goto cleanup;
    HRESULT queried = IContextMenu_QueryContextMenu(context, menu, 0, 1, 0x7fff, CMF_NORMAL);
    if (FAILED(queried) || GetMenuItemCount(menu) < 1) goto cleanup;
    UINT picked = 0;
    if (commands) {
        visit_commands(context, menu, HRESULT_CODE(queried), 0, commands);
        if (!commands->verb) {
            outcome = commands->length;
            goto cleanup;
        }
        if (commands->matches != 1) {
            outcome = -2;
            goto cleanup;
        }
        picked = commands->picked;
    } else {
        if (FAILED(IContextMenu_QueryInterface(context, &IID_IContextMenu3, (void **)&handlers.menu3)))
            IContextMenu_QueryInterface(context, &IID_IContextMenu2, (void **)&handlers.menu2);
        SetWindowLongPtrW(owner, GWLP_USERDATA, (LONG_PTR)&handlers);
        ShowWindow(owner, SW_SHOWNOACTIVATE);
        SetForegroundWindow(owner);
        picked = (UINT)TrackPopupMenuEx(menu, TPM_RETURNCMD | TPM_RIGHTBUTTON, point.x, point.y, owner, NULL);
    }
    if (!picked) {
        outcome = 0;
    } else if (picked <= HRESULT_CODE(queried)) {
        CMINVOKECOMMANDINFOEX command = {0};
        command.cbSize = sizeof(command);
        command.fMask = CMIC_MASK_UNICODE | CMIC_MASK_PTINVOKE | CMIC_MASK_NOASYNC;
        command.hwnd = owner;
        command.lpVerb = MAKEINTRESOURCEA(picked - 1);
        command.lpVerbW = MAKEINTRESOURCEW(picked - 1);
        command.nShow = SW_SHOWNORMAL;
        command.ptInvoke = point;
        outcome = SUCCEEDED(IContextMenu_InvokeCommand(context, (CMINVOKECOMMANDINFO *)&command)) ? 1 : -1;
        if (outcome == 1) wait_for_shell_dialogs(owner);
    }

cleanup:
    if (owner) DestroyWindow(owner);
    if (menu) DestroyMenu(menu);
    if (handlers.menu3) IContextMenu3_Release(handlers.menu3);
    if (handlers.menu2) IContextMenu2_Release(handlers.menu2);
    if (context) IContextMenu_Release(context);
    if (folder) IShellFolder_Release(folder);
    CoTaskMemFree(item);
    CoUninitialize();
    return outcome;
}

__declspec(dllexport) int tigr_file_context_menu(const wchar_t *path, HWND parent, int x, int y) {
    return file_context(path, parent, x, y, NULL);
}

__declspec(dllexport) int tigr_list_context_commands(const wchar_t *path, char *output, int capacity) {
    Commands commands = {0};
    commands.output = output;
    commands.capacity = capacity;
    return file_context(path, NULL, 0, 0, &commands);
}

__declspec(dllexport) int tigr_invoke_context_command(const wchar_t *path, HWND owner, const wchar_t *verb, const wchar_t *label) {
    Commands commands = {0};
    commands.verb = verb;
    commands.label = label;
    return file_context(path, owner, 0, 0, &commands);
}
