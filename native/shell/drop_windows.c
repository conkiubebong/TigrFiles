#define COBJMACROS
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <ole2.h>
#include <shellapi.h>
#include <stdint.h>
#include <string.h>

int tigr_hdrop_packet(HDROP files, char *output, int capacity);

static HWND target_window;
static POINT position;
static int candidate, ready;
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
    *effect = candidate && !ready && inside && (*effect & DROPEFFECT_COPY) ? DROPEFFECT_COPY : DROPEFFECT_NONE;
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
