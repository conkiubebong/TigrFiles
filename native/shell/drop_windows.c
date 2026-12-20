#define COBJMACROS
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <ole2.h>
#include <shellapi.h>
#include <shlobj.h>
#include <stdint.h>
#include <string.h>

int tigr_hdrop_packet(HDROP files, char *output, int capacity);
HGLOBAL tigr_hdrop_create(const char *packet, int length);

static HWND target_window;
static POINT position;
static int candidate, ready;
static int sending;
static LONG references = 1;
static char packet[131072];
static FORMATETC paths_format = {CF_HDROP, NULL, DVASPECT_CONTENT, -1, TYMED_HGLOBAL};

static ULONG STDMETHODCALLTYPE retain(IDropTarget *target) {
    (void)target;
    return (ULONG)InterlockedIncrement(&references);
}

static ULONG STDMETHODCALLTYPE release(IDropTarget *target) {
    (void)target;
    return (ULONG)InterlockedDecrement(&references);
}

static HRESULT STDMETHODCALLTYPE query(IDropTarget *target, REFIID iid, void **result) {
    *result = NULL;
    if (!IsEqualIID(iid, &IID_IUnknown) && !IsEqualIID(iid, &IID_IDropTarget)) return E_NOINTERFACE;
    *result = target;
    retain(target);
    return S_OK;
}

static HRESULT STDMETHODCALLTYPE over(IDropTarget *target, DWORD keys, POINTL pt, DWORD *effect) {
    (void)target;
    (void)keys;
    POINT point = {pt.x, pt.y};
    RECT client;
    const int inside = ScreenToClient(target_window, &point) && GetClientRect(target_window, &client)
        && PtInRect(&client, point);
    *effect = candidate && !ready && !sending && inside && (*effect & DROPEFFECT_COPY) ? DROPEFFECT_COPY : DROPEFFECT_NONE;
    return S_OK;
}

static HRESULT STDMETHODCALLTYPE enter(IDropTarget *target, IDataObject *data, DWORD keys, POINTL pt, DWORD *effect) {
    candidate = data && IDataObject_QueryGetData(data, &paths_format) == S_OK;
    return over(target, keys, pt, effect);
}

static HRESULT STDMETHODCALLTYPE leave(IDropTarget *target) {
    (void)target;
    candidate = 0;
    return S_OK;
}

static HRESULT STDMETHODCALLTYPE drop(IDropTarget *target, IDataObject *data, DWORD keys, POINTL pt, DWORD *effect) {
    over(target, keys, pt, effect);
    candidate = 0;
    if (*effect != DROPEFFECT_COPY || !data) return S_OK;
    *effect = DROPEFFECT_NONE;
    STGMEDIUM medium;
    if (FAILED(IDataObject_GetData(data, &paths_format, &medium))) return S_OK;
    if (medium.tymed == TYMED_HGLOBAL && medium.hGlobal) {
        const int length = tigr_hdrop_packet((HDROP)medium.hGlobal, packet, sizeof(packet));
        POINT point = {pt.x, pt.y};
        if (length > 0 && ScreenToClient(target_window, &point)) {
            position = point;
            ready = length;
            *effect = DROPEFFECT_COPY;
        }
    }
    ReleaseStgMedium(&medium);
    return S_OK;
}

static IDropTargetVtbl methods = {query, retain, release, enter, over, leave, drop};
static IDropTarget handler = {&methods};

__declspec(dllexport) int tigr_drag_send(uint64_t handle, const char *paths, int length) {
    HWND hwnd = (HWND)(uintptr_t)handle;
    POINT point;
    RECT client;
    if (hwnd != target_window || sending || !(GetAsyncKeyState(VK_LBUTTON) & 0x8000) ||
        !GetCursorPos(&point) || !ScreenToClient(hwnd, &point) ||
        !GetClientRect(hwnd, &client) || PtInRect(&client, point)) return 0;

    STGMEDIUM medium = {0};
    medium.tymed = TYMED_HGLOBAL;
    medium.hGlobal = tigr_hdrop_create(paths, length);
    if (!medium.hGlobal) return 0;
    IDataObject *data = NULL;
    if (FAILED(SHCreateDataObject(NULL, 0, NULL, NULL, &IID_IDataObject, (void **)&data))) {
        ReleaseStgMedium(&medium);
        return 0;
    }
    if (FAILED(IDataObject_SetData(data, &paths_format, &medium, TRUE))) {
        IDataObject_Release(data);
        ReleaseStgMedium(&medium);
        return 0;
    }
    sending = 1;
    if (GetCapture() == hwnd) ReleaseCapture();
    DWORD effect = DROPEFFECT_NONE;
    SHDoDragDrop(hwnd, data, NULL, DROPEFFECT_COPY, &effect);
    IDataObject_Release(data);
    sending = 0;
    return 1;
}

__declspec(dllexport) int tigr_drop_start(uint64_t handle) {
    HWND hwnd = (HWND)(uintptr_t)handle;
    if (target_window || !hwnd || FAILED(OleInitialize(NULL))) return 0;
    if (FAILED(RegisterDragDrop(hwnd, &handler))) {
        OleUninitialize();
        return 0;
    }
    target_window = hwnd;
    return 1;
}

__declspec(dllexport) void tigr_drop_stop(uint64_t handle) {
    if (!target_window || target_window != (HWND)(uintptr_t)handle) return;
    RevokeDragDrop(target_window);
    target_window = NULL;
    candidate = ready = 0;
    OleUninitialize();
}

__declspec(dllexport) int tigr_drop_take(uint64_t handle, char *output, int capacity, int32_t *point) {
    if (target_window != (HWND)(uintptr_t)handle || !ready) return 0;
    const int length = ready;
    ready = 0;
    if (length > capacity) return -1;
    memcpy(output, packet, length);
    point[0] = position.x;
    point[1] = position.y;
    return length;
}

static const wchar_t tab_link_property[] = L"TigrFiles.TabLink.v1";

__declspec(dllexport) int tigr_tab_link_mark(uint64_t handle, const char *id) {
    HWND hwnd = (HWND)(uintptr_t)handle;
    if (!hwnd) return 0;
    ATOM old = (ATOM)(uintptr_t)RemovePropW(hwnd, tab_link_property);
    if (old) GlobalDeleteAtom(old);
    if (!*id) return 1;
    if (strlen(id) != 32) return 0;
    wchar_t name[33];
    for (size_t i = 0; i < 33; ++i) name[i] = (unsigned char)id[i];
    ATOM atom = GlobalAddAtomW(name);
    if (!atom) return 0;
    if (SetPropW(hwnd, tab_link_property, (HANDLE)(uintptr_t)atom)) return 1;
    GlobalDeleteAtom(atom);
    return 0;
}

__declspec(dllexport) int tigr_tab_link_target(uint64_t handle, int x, int y, char *id) {
    HWND source = (HWND)(uintptr_t)handle;
    POINT point = {x, y};
    if (!source || !ClientToScreen(source, &point)) return 0;
    HWND target = GetAncestor(WindowFromPoint(point), GA_ROOT);
    if (!target || target == source || !ScreenToClient(target, &point)) return 0;
    RECT client;
    if (!GetClientRect(target, &client) || !PtInRect(&client, point) || point.y >= 58) return 0;
    ATOM atom = (ATOM)(uintptr_t)GetPropW(target, tab_link_property);
    wchar_t name[33];
    if (!atom || GlobalGetAtomNameW(atom, name, 33) != 32) return 0;
    for (size_t i = 0; i < 32; ++i) {
        if (name[i] > 127) return 0;
        id[i] = (char)name[i];
    }
    return point.x + 1;
}
