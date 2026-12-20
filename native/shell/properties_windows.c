#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0602
#endif
#include <windows.h>
#include <stdint.h>
#include <process.h>
#include <shellapi.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

static unsigned __stdcall open_property_sheet(void *context) {
    wchar_t *path = context;
    unsigned shown = 0;
    DWORD attributes = GetFileAttributesW(path);
    if (attributes != INVALID_FILE_ATTRIBUTES && !(attributes & FILE_ATTRIBUTE_REPARSE_POINT)) {
        HRESULT apartment = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
        if (SUCCEEDED(apartment)) {
            SHELLEXECUTEINFOW request = {0};
            request.cbSize = sizeof(request);
            request.fMask = SEE_MASK_INVOKEIDLIST | SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI;
            request.lpVerb = L"properties";
            request.lpFile = path;
            request.nShow = SW_SHOWNORMAL;
            shown = ShellExecuteExW(&request) ? 1 : 0;
            CoUninitialize();
        }
    }
    free(path);
    return shown;
}

__declspec(dllexport) HANDLE tigr_show_properties(const wchar_t *path) {
    wchar_t *copy = _wcsdup(path);
    if (!copy) return NULL;
    uintptr_t thread = _beginthreadex(NULL, 0, open_property_sheet, copy, 0, NULL);
    if (!thread) free(copy);
    return (HANDLE)thread;
}

/* Retain a pending request and close its handle whenever polling ends. */
__declspec(dllexport) int tigr_properties_result(HANDLE thread, int abandon) {
    DWORD exit_code = 0;
    if (!abandon && GetExitCodeThread(thread, &exit_code) && exit_code == STILL_ACTIVE) return 0;
    CloseHandle(thread);
    return exit_code == 1 ? 1 : -1;
}

enum metadata_field {
    CREATED, ACCESSED, CHANGED, ALLOCATED, LINKS, ATTRIBUTES
};

static unsigned timestamp(int64_t *out, enum metadata_field field, LARGE_INTEGER stamp) {
    if (stamp.QuadPart <= 0) return 0;
    out[field] = stamp.QuadPart / 10000000 - INT64_C(11644473600);
    return 1u << field;
}

__declspec(dllexport) int tigr_file_metadata(const wchar_t *path, int64_t *out) {
    HANDLE item = CreateFileW(path, FILE_READ_ATTRIBUTES, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                             NULL, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, NULL);
    if (item == INVALID_HANDLE_VALUE) return 0;
    FILE_BASIC_INFO info;
    FILE_STANDARD_INFO standard;
    unsigned fields = 0;
    if (GetFileInformationByHandleEx(item, FileBasicInfo, &info, sizeof(info)) &&
        !(info.FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT)) {
        fields = timestamp(out, CREATED, info.CreationTime) | timestamp(out, ACCESSED, info.LastAccessTime) |
                 timestamp(out, CHANGED, info.ChangeTime) | (1u << ATTRIBUTES);
        out[ATTRIBUTES] = info.FileAttributes;
        if (GetFileInformationByHandleEx(item, FileStandardInfo, &standard, sizeof(standard))) {
            if (standard.AllocationSize.QuadPart >= 0) {
                out[ALLOCATED] = standard.AllocationSize.QuadPart;
                fields |= 1u << ALLOCATED;
            }
            out[LINKS] = standard.NumberOfLinks;
            fields |= 1u << LINKS;
        }
    }
    CloseHandle(item);
    return (int)fields;
}

/* Keep the full file ID and the 100 ns write/change timestamps. */
__declspec(dllexport) int tigr_thumbnail_metadata(const wchar_t *path, int64_t *out) {
    HANDLE item = CreateFileW(path, FILE_READ_DATA | FILE_READ_ATTRIBUTES,
                              FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                              NULL, OPEN_EXISTING, FILE_FLAG_OPEN_REPARSE_POINT, NULL);
    if (item == INVALID_HANDLE_VALUE) return 0;
    FILE_BASIC_INFO basic;
    FILE_ID_INFO identity;
    LARGE_INTEGER size;
    int valid = GetFileType(item) == FILE_TYPE_DISK &&
                GetFileInformationByHandleEx(item, FileBasicInfo, &basic, sizeof(basic)) &&
                !(basic.FileAttributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)) &&
                basic.ChangeTime.QuadPart > 0 &&
                GetFileInformationByHandleEx(item, FileIdInfo, &identity, sizeof(identity)) &&
                GetFileSizeEx(item, &size);
    CloseHandle(item);
    if (!valid) return 0;
    memcpy(out, &identity.VolumeSerialNumber, sizeof(out[0]));
    memcpy(out + 1, identity.FileId.Identifier, sizeof(out[1]) * 2);
    out[3] = size.QuadPart;
    out[4] = basic.LastWriteTime.QuadPart / INT64_C(10000000);
    out[5] = (basic.LastWriteTime.QuadPart % INT64_C(10000000)) * 100;
    out[6] = basic.ChangeTime.QuadPart / INT64_C(10000000);
    out[7] = (basic.ChangeTime.QuadPart % INT64_C(10000000)) * 100;
    return 1;
}
