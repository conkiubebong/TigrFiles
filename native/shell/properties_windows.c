#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0600
#endif
#include <windows.h>
#include <stdint.h>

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
