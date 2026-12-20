#define _WIN32_WINNT 0x0601
#define COBJMACROS
#include <windows.h>
#include <shlobj.h>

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

/* This runs in a dedicated worker so installed Shell handlers stay outside the UI process. */
__declspec(dllexport) int tigr_file_context_menu(const wchar_t *path, HWND parent, int x, int y) {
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
    if (FAILED(IContextMenu_QueryInterface(context, &IID_IContextMenu3, (void **)&handlers.menu3)))
        IContextMenu_QueryInterface(context, &IID_IContextMenu2, (void **)&handlers.menu2);
    SetWindowLongPtrW(owner, GWLP_USERDATA, (LONG_PTR)&handlers);
    ShowWindow(owner, SW_SHOWNOACTIVATE);
    SetForegroundWindow(owner);
    UINT picked = (UINT)TrackPopupMenuEx(menu, TPM_RETURNCMD | TPM_RIGHTBUTTON, point.x, point.y, owner, NULL);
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
