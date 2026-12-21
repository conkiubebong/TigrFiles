#define _WIN32_WINNT 0x0601
#include <windows.h>
#include <stddef.h>
#include <stdlib.h>
#include <wchar.h>

typedef struct {
    HANDLE folder;
    OVERLAPPED request;
    wchar_t *ignored;
    size_t ignored_length;
    BOOL recursive;
    DWORD filter;
    DWORD buffer[16384];
} SearchWatch;

static BOOL arm(SearchWatch *watch) {
    ResetEvent(watch->request.hEvent);
    return ReadDirectoryChangesW(watch->folder, watch->buffer, sizeof(watch->buffer), watch->recursive,
                                 watch->filter,
                                 NULL, &watch->request, NULL);
}

__declspec(dllexport) void tigr_search_watch_close(SearchWatch *watch) {
    if (!watch) return;
    if (watch->folder != INVALID_HANDLE_VALUE) {
        CancelIoEx(watch->folder, &watch->request);
        DWORD ignored;
        GetOverlappedResult(watch->folder, &watch->request, &ignored, TRUE);
        CloseHandle(watch->folder);
    }
    if (watch->request.hEvent) CloseHandle(watch->request.hEvent);
    free(watch->ignored);
    free(watch);
}

__declspec(dllexport) SearchWatch *tigr_search_watch_open(const wchar_t *folder, const wchar_t *index, int listing) {
    DWORD attributes = GetFileAttributesW(folder);
    if (attributes == INVALID_FILE_ATTRIBUTES || !(attributes & FILE_ATTRIBUTE_DIRECTORY) ||
        (attributes & FILE_ATTRIBUTE_REPARSE_POINT)) return NULL;
    SearchWatch *watch = calloc(1, sizeof(*watch));
    if (!watch) return NULL;
    watch->folder = INVALID_HANDLE_VALUE;
    watch->recursive = !listing;
    watch->filter = FILE_NOTIFY_CHANGE_FILE_NAME | FILE_NOTIFY_CHANGE_DIR_NAME;
    if (listing) watch->filter |= FILE_NOTIFY_CHANGE_SIZE | FILE_NOTIFY_CHANGE_LAST_WRITE |
                                  FILE_NOTIFY_CHANGE_ATTRIBUTES;
    size_t root_length = wcslen(folder);
    if (!_wcsnicmp(folder, index, root_length) && index[root_length]) {
        const wchar_t *relative = index + root_length;
        if (folder[root_length - 1] != L'\\') {
            if (*relative == L'\\') ++relative;
            else relative = L"";
        }
        if (*relative) {
            watch->ignored = _wcsdup(relative);
            if (!watch->ignored) goto fail;
            watch->ignored_length = wcslen(watch->ignored);
        }
    }
    watch->request.hEvent = CreateEventW(NULL, TRUE, FALSE, NULL);
    if (!watch->request.hEvent) goto fail;
    watch->folder = CreateFileW(folder, FILE_LIST_DIRECTORY, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                                NULL, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OVERLAPPED |
                                FILE_FLAG_OPEN_REPARSE_POINT, NULL);
    if (watch->folder == INVALID_HANDLE_VALUE) goto fail;
    if (arm(watch)) return watch;
fail:
    tigr_search_watch_close(watch);
    return NULL;
}

static BOOL changed(SearchWatch *watch, DWORD bytes) {
    if (!bytes || bytes > sizeof(watch->buffer)) return TRUE;
    if (!watch->ignored_length) return TRUE;
    const BYTE *data = (const BYTE *)watch->buffer;
    const DWORD header = offsetof(FILE_NOTIFY_INFORMATION, FileName);
    for (DWORD offset = 0; offset < bytes;) {
        if (bytes - offset < header) return TRUE;
        const FILE_NOTIFY_INFORMATION *item = (const FILE_NOTIFY_INFORMATION *)(data + offset);
        if (item->FileNameLength > bytes - offset - header || item->FileNameLength % sizeof(wchar_t)) return TRUE;
        size_t length = item->FileNameLength / sizeof(wchar_t);
        size_t prefix = watch->ignored_length;
        if (length < prefix || _wcsnicmp(item->FileName, watch->ignored, prefix) ||
            (length > prefix && item->FileName[prefix] != L'\\')) return TRUE;
        if (!item->NextEntryOffset) return FALSE;
        if (item->NextEntryOffset < header + item->FileNameLength ||
            item->NextEntryOffset > bytes - offset || item->NextEntryOffset % sizeof(DWORD)) return TRUE;
        offset += item->NextEntryOffset;
    }
    return TRUE;
}

__declspec(dllexport) int tigr_search_watch_wait(SearchWatch **watches, int count) {
    if (count < 1 || count > 5) return 0;
    HANDLE events[5];
    for (int i = 0; i < count; ++i) events[i] = watches[i]->request.hEvent;
    ULONGLONG deadline = GetTickCount64() + 30000;
    for (;;) {
        ULONGLONG now = GetTickCount64();
        if (now >= deadline) return 0;
        DWORD ready = WaitForMultipleObjects((DWORD)count, events, FALSE, (DWORD)(deadline - now));
        if (ready >= (DWORD)count) return 0;
        SearchWatch *watch = watches[ready];
        DWORD bytes = 0;
        if (!GetOverlappedResult(watch->folder, &watch->request, &bytes, FALSE)) return 1;
        if (changed(watch, bytes) || !arm(watch)) return 1;
    }
}

__declspec(dllexport) int tigr_search_watch_unchanged(SearchWatch *watch) {
    return watch && WaitForSingleObject(watch->request.hEvent, 0) == WAIT_TIMEOUT;
}
