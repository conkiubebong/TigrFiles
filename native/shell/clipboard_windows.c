#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <string.h>

#define EXPORT __declspec(dllexport)
#define PACKET_LIMIT 131072
#define ITEM_LIMIT 256
#define EFFECT_COPY 1
#define EFFECT_MOVE 2
#define EFFECT_LINK 4

EXPORT unsigned tigr_clip_sequence(void) {
    return GetClipboardSequenceNumber();
}

/* Both the clipboard and OLE expose the same Unicode file list. */
HGLOBAL tigr_hdrop_create(const char *packet, int length) {
    if (!packet || length <= 0 || length > PACKET_LIMIT || packet[length - 1]) return NULL;
    size_t units = 1;
    int count = 0;
    for (int at = 0; at < length; ) {
        int size = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, packet + at, -1, NULL, 0);
        if (size <= 1 || ++count > ITEM_LIMIT) return NULL;
        units += size;
        at += (int)strlen(packet + at) + 1;
    }
    HGLOBAL files = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, sizeof(DROPFILES) + units * sizeof(wchar_t));
    if (!files) return NULL;
    DROPFILES *header = GlobalLock(files);
    if (!header) {
        GlobalFree(files);
        return NULL;
    }
    header->pFiles = sizeof(DROPFILES);
    header->fWide = TRUE;
    wchar_t *next = (wchar_t *)(header + 1);
    for (int at = 0; at < length; at += (int)strlen(packet + at) + 1) {
        int written = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, packet + at, -1, next, (int)units);
        next += written;
        units -= written;
    }
    GlobalUnlock(files);
    return files;
}

/* Publish an eagerly rendered CF_HDROP with the Shell's copy/move hint. */
EXPORT int tigr_clip_write(HWND owner, const char *packet, int length, int cut, int guard, unsigned expected) {
    if (length < 0 || length > PACKET_LIMIT || (length && (!packet || packet[length - 1]))) return 0;
    UINT effect_format = RegisterClipboardFormatW(L"Preferred DropEffect");
    if (!effect_format) return 0;
    HGLOBAL files = NULL, effect = NULL;
    int published = 0;
    if (length) {
        files = tigr_hdrop_create(packet, length);
        effect = GlobalAlloc(GMEM_MOVEABLE, sizeof(DWORD));
        if (!files || !effect) goto done;
        DWORD *drop_effect = GlobalLock(effect);
        if (!drop_effect) goto done;
        *drop_effect = cut ? EFFECT_MOVE : EFFECT_COPY;
        GlobalUnlock(effect);
    }
    if (!OpenClipboard(owner)) goto done;
    if ((!guard || GetClipboardSequenceNumber() == expected) && EmptyClipboard()) {
        if (!length) published = 1;
        /* Publish the action first so a partial write cannot advertise the wrong action. */
        else if (SetClipboardData(effect_format, effect)) {
            effect = NULL;
            if (SetClipboardData(CF_HDROP, files)) {
                files = NULL;
                published = 1;
            }
        }
    }
    CloseClipboard();
done:
    if (files) GlobalFree(files);
    if (effect) GlobalFree(effect);
    return published;
}

/* CF_UNICODETEXT is eagerly available even after the app exits. */
EXPORT int tigr_clip_write_text(HWND owner, const char *text, int length) {
    if (!owner || !text || length <= 0 || length > PACKET_LIMIT || memchr(text, 0, (size_t)length))
        return 0;
    int units = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, text, length, NULL, 0);
    if (units <= 0) return 0;
    HGLOBAL memory = GlobalAlloc(GMEM_MOVEABLE, ((size_t)units + 1) * sizeof(wchar_t));
    if (!memory) return 0;
    wchar_t *data = GlobalLock(memory);
    int converted = data && MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, text, length, data, units) == units;
    if (converted) data[units] = 0;
    if (data) GlobalUnlock(memory);
    int published = 0;
    if (converted && OpenClipboard(owner)) {
        published = EmptyClipboard() && SetClipboardData(CF_UNICODETEXT, memory) != NULL;
        CloseClipboard();
    }
    if (!published) GlobalFree(memory);
    return published;
}

int tigr_hdrop_packet(HDROP files, char *output, int capacity) {
    UINT count = DragQueryFileW(files, 0xffffffff, NULL, 0);
    if (count == 0 || count > ITEM_LIMIT) return -1;
    int used = 0;
    wchar_t name[32768];
    for (UINT i = 0; i < count; ++i) {
        UINT size = DragQueryFileW(files, i, NULL, 0);
        if (used >= capacity || !size || size >= sizeof(name) / sizeof(name[0]) ||
            DragQueryFileW(files, i, name, size + 1) != size) return -1;
        int added = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, name, -1, output + used, capacity - used, NULL, NULL);
        if (!added) return -1;
        used += added;
    }
    return used;
}

EXPORT int tigr_clip_read(HWND owner, char *output, int capacity, int *cut) {
    if (!OpenClipboard(owner)) return -1;
    int used = 0;
    HDROP files = GetClipboardData(CF_HDROP);
    *cut = 0;
    if (!files) goto done;
    HGLOBAL effect = GetClipboardData(RegisterClipboardFormatW(L"Preferred DropEffect"));
    if (effect && GlobalSize(effect) >= sizeof(DWORD)) {
        DWORD *value = GlobalLock(effect);
        if (value) {
            DWORD requested = *value & (EFFECT_COPY | EFFECT_MOVE | EFFECT_LINK);
            GlobalUnlock(effect);
            if (requested == EFFECT_LINK) goto done;
            *cut = requested == EFFECT_MOVE;
        }
    }

    used = tigr_hdrop_packet(files, output, capacity);
done:
    CloseClipboard();
    return used;
}

