#define COBJMACROS
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <propsys.h>
#include <initguid.h>
#include <portabledevice.h>
#include <portabledeviceapi.h>
#include <string.h>
#include <wchar.h>

#define RELEASE(object, type) do { if (object) type##_Release(object); } while (0)
#define PORTABLE_PAGE 128

static int record(char *out, int capacity, int used, const wchar_t *kind,
                  const wchar_t *id, const wchar_t *name, const wchar_t *size) {
    const wchar_t *fields[] = {kind, id, name, size};
    int lengths[4], total = 0;
    for (int i = 0; i < 4; ++i) {
        lengths[i] = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, fields[i], -1, NULL, 0, NULL, NULL);
        if (!lengths[i] || lengths[i] > 4096) return used;
        total += lengths[i];
    }
    if (total > capacity - used) return -2;
    for (int i = 0; i < 4; ++i) {
        WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, fields[i], -1, out + used, lengths[i], NULL, NULL);
        used += lengths[i];
    }
    return used;
}

static int list_devices(char *out, int capacity) {
    IPortableDeviceManager *manager = NULL;
    HRESULT status = CoCreateInstance(&CLSID_PortableDeviceManager, NULL, CLSCTX_INPROC_SERVER,
                                      &IID_IPortableDeviceManager, (void **)&manager);
    if (FAILED(status)) return -1;
    DWORD count = 0;
    status = IPortableDeviceManager_GetDevices(manager, NULL, &count);
    if (FAILED(status) || !count) {
        RELEASE(manager, IPortableDeviceManager);
        return FAILED(status) ? -1 : 0;
    }
    if (count > 256) count = 256;
    PWSTR names[256] = {0};
    status = IPortableDeviceManager_GetDevices(manager, names, &count);
    int used = SUCCEEDED(status) ? 0 : -1;
    for (DWORD i = 0; i < count && i < 256 && used >= 0; ++i) {
        if (!names[i]) continue;
        wchar_t display[512];
        DWORD display_capacity = sizeof(display) / sizeof(display[0]);
        HRESULT result = IPortableDeviceManager_GetDeviceFriendlyName(manager, names[i], display, &display_capacity);
        used = record(out, capacity, used, L"device", names[i],
                      SUCCEEDED(result) && display[0] ? display : L"Portable device", L"");
    }
    for (DWORD i = 0; i < 256; ++i) CoTaskMemFree(names[i]);
    RELEASE(manager, IPortableDeviceManager);
    return used;
}

static HRESULT open_device(const wchar_t *id, DWORD access, IPortableDevice **device) {
    IPortableDeviceValues *client = NULL;
    HRESULT status = CoCreateInstance(&CLSID_PortableDeviceValues, NULL, CLSCTX_INPROC_SERVER,
                                      &IID_IPortableDeviceValues, (void **)&client);
    if (SUCCEEDED(status)) status = IPortableDeviceValues_SetStringValue(client, &WPD_CLIENT_NAME, L"Tigr Files");
    if (SUCCEEDED(status)) status = IPortableDeviceValues_SetUnsignedIntegerValue(client, &WPD_CLIENT_DESIRED_ACCESS, access);
    if (SUCCEEDED(status)) status = CoCreateInstance(&CLSID_PortableDeviceFTM, NULL, CLSCTX_INPROC_SERVER,
                                                    &IID_IPortableDevice, (void **)device);
    if (SUCCEEDED(status)) status = IPortableDevice_Open(*device, id, client);
    RELEASE(client, IPortableDeviceValues);
    return status;
}

static HRESULT object_keys(IPortableDeviceKeyCollection **keys) {
    const PROPERTYKEY *wanted[] = {
        &WPD_OBJECT_NAME, &WPD_OBJECT_ORIGINAL_FILE_NAME, &WPD_OBJECT_CONTENT_TYPE,
        &WPD_FUNCTIONAL_OBJECT_CATEGORY, &WPD_OBJECT_SIZE
    };
    HRESULT status = CoCreateInstance(&CLSID_PortableDeviceKeyCollection, NULL, CLSCTX_INPROC_SERVER,
                                      &IID_IPortableDeviceKeyCollection, (void **)keys);
    for (unsigned i = 0; SUCCEEDED(status) && i < sizeof(wanted) / sizeof(wanted[0]); ++i)
        status = IPortableDeviceKeyCollection_Add(*keys, wanted[i]);
    return status;
}

static int folder_type(IPortableDeviceValues *values, const GUID *type) {
    if (IsEqualGUID(type, &WPD_CONTENT_TYPE_FOLDER)) return 1;
    GUID category = {0};
    return IsEqualGUID(type, &WPD_CONTENT_TYPE_FUNCTIONAL_OBJECT) &&
           SUCCEEDED(IPortableDeviceValues_GetGuidValue(values, &WPD_FUNCTIONAL_OBJECT_CATEGORY, &category)) &&
           IsEqualGUID(&category, &WPD_FUNCTIONAL_CATEGORY_STORAGE);
}

static int append_object(IPortableDeviceProperties *props, IPortableDeviceKeyCollection *keys,
                         const wchar_t *id, int root, int strict, char *out, int capacity, int used) {
    IPortableDeviceValues *values = NULL;
    if (FAILED(IPortableDeviceProperties_GetValues(props, id, keys, &values))) return used;
    GUID type = {0};
    HRESULT type_status = IPortableDeviceValues_GetGuidValue(values, &WPD_OBJECT_CONTENT_TYPE, &type);
    const int functional = IsEqualGUID(&type, &WPD_CONTENT_TYPE_FUNCTIONAL_OBJECT);
    const int folder = folder_type(values, &type);
    PWSTR name = NULL;
    if (!folder && !functional && !root)
        IPortableDeviceValues_GetStringValue(values, &WPD_OBJECT_ORIGINAL_FILE_NAME, &name);
    if (!name && folder) IPortableDeviceValues_GetStringValue(values, &WPD_OBJECT_NAME, &name);
    if (name && *name && (!strict || (SUCCEEDED(type_status) && (!functional || folder)))) {
        ULONGLONG size;
        wchar_t number[32] = L"";
        if (!folder && SUCCEEDED(IPortableDeviceValues_GetUnsignedLargeIntegerValue(values, &WPD_OBJECT_SIZE, &size)))
            swprintf(number, sizeof(number) / sizeof(number[0]), L"%llu", size);
        used = record(out, capacity, used, folder ? L"folder" : L"file", id, name, number);
    }
    CoTaskMemFree(name);
    RELEASE(values, IPortableDeviceValues);
    return used;
}

static int list_objects(IPortableDeviceContent *content, const wchar_t *parent, int skip, int strict,
                        char *out, int capacity, int *next) {
    IEnumPortableDeviceObjectIDs *objects = NULL;
    IPortableDeviceProperties *props = NULL;
    IPortableDeviceKeyCollection *keys = NULL;
    const int root = !*parent;
    HRESULT status = IPortableDeviceContent_EnumObjects(content, 0, root ? WPD_DEVICE_OBJECT_ID : parent,
                                                        NULL, &objects);
    if (SUCCEEDED(status)) status = IPortableDeviceContent_Properties(content, &props);
    if (SUCCEEDED(status)) status = object_keys(&keys);
    if (SUCCEEDED(status) && strict) {
        IPortableDeviceValues *values = NULL;
        GUID type = {0};
        status = IPortableDeviceProperties_GetValues(props, parent, keys, &values);
        if (SUCCEEDED(status)) status = IPortableDeviceValues_GetGuidValue(values, &WPD_OBJECT_CONTENT_TYPE, &type);
        if (SUCCEEDED(status) && !folder_type(values, &type)) status = E_INVALIDARG;
        RELEASE(values, IPortableDeviceValues);
    }
    int visited = 0, listed = 0, used = 0;
    while (SUCCEEDED(status) && used >= 0) {
        PWSTR batch[16] = {0};
        DWORD count = 0;
        status = IEnumPortableDeviceObjectIDs_Next(objects, 16, batch, &count);
        for (DWORD i = 0; i < count && SUCCEEDED(status); ++i) {
            if (!batch[i]) {
                if (strict) used = -1;
                break;
            }
            if (visited++ < skip) continue;
            if (listed >= PORTABLE_PAGE) {
                *next = visited - 1;
                break;
            }
            const int previous = used;
            used = append_object(props, keys, batch[i], root, strict, out, capacity, used);
            if (strict && used == previous) used = -1;
            if (used < 0) break;
            if (used > previous) ++listed;
        }
        for (DWORD i = 0; i < count; ++i) CoTaskMemFree(batch[i]);
        if (!count || *next || status == S_FALSE) break;
    }
    RELEASE(keys, IPortableDeviceKeyCollection);
    RELEASE(props, IPortableDeviceProperties);
    RELEASE(objects, IEnumPortableDeviceObjectIDs);
    return FAILED(status) ? -1 : used;
}

static int same_name(const wchar_t *first, const wchar_t *second) {
    return first && *first && CompareStringOrdinal(first, -1, second, -1, TRUE) == CSTR_EQUAL;
}

static HRESULT check_upload_name(IPortableDeviceContent *content, const wchar_t *parent,
                                 const wchar_t *name) {
    IEnumPortableDeviceObjectIDs *objects = NULL;
    IPortableDeviceProperties *props = NULL;
    IPortableDeviceKeyCollection *keys = NULL;
    HRESULT status = IPortableDeviceContent_Properties(content, &props);
    if (SUCCEEDED(status)) status = object_keys(&keys);
    IPortableDeviceValues *folder = NULL;
    if (SUCCEEDED(status)) status = IPortableDeviceProperties_GetValues(props, parent, keys, &folder);
    GUID type = {0}, category = {0};
    if (SUCCEEDED(status)) status = IPortableDeviceValues_GetGuidValue(folder, &WPD_OBJECT_CONTENT_TYPE, &type);
    if (SUCCEEDED(status) && !IsEqualGUID(&type, &WPD_CONTENT_TYPE_FOLDER)) {
        status = IPortableDeviceValues_GetGuidValue(folder, &WPD_FUNCTIONAL_OBJECT_CATEGORY, &category);
        if (SUCCEEDED(status) && !IsEqualGUID(&category, &WPD_FUNCTIONAL_CATEGORY_STORAGE)) status = E_INVALIDARG;
    }
    RELEASE(folder, IPortableDeviceValues);
    if (SUCCEEDED(status)) status = IPortableDeviceContent_EnumObjects(content, 0, parent, NULL, &objects);
    while (SUCCEEDED(status)) {
        PWSTR batch[16] = {0};
        DWORD count = 0;
        HRESULT page = IEnumPortableDeviceObjectIDs_Next(objects, 16, batch, &count);
        status = page;
        for (DWORD i = 0; SUCCEEDED(status) && i < count; ++i) {
            IPortableDeviceValues *values = NULL;
            status = IPortableDeviceProperties_GetValues(props, batch[i], keys, &values);
            if (SUCCEEDED(status)) {
                PWSTR filename = NULL, display = NULL;
                IPortableDeviceValues_GetStringValue(values, &WPD_OBJECT_ORIGINAL_FILE_NAME, &filename);
                IPortableDeviceValues_GetStringValue(values, &WPD_OBJECT_NAME, &display);
                if (same_name((filename && *filename) ? filename : display, name))
                    status = HRESULT_FROM_WIN32(ERROR_ALREADY_EXISTS);
                if ((!filename || !*filename) && (!display || !*display)) status = E_FAIL;
                CoTaskMemFree(filename);
                CoTaskMemFree(display);
            }
            RELEASE(values, IPortableDeviceValues);
        }
        for (DWORD i = 0; i < count; ++i) CoTaskMemFree(batch[i]);
        if (!count || page == S_FALSE) break;
    }
    RELEASE(objects, IEnumPortableDeviceObjectIDs);
    RELEASE(keys, IPortableDeviceKeyCollection);
    RELEASE(props, IPortableDeviceProperties);
    return status;
}

static HRESULT upload_properties(const wchar_t *parent, const wchar_t *name, ULONGLONG size,
                                 IPortableDeviceValues **values) {
    HRESULT status = CoCreateInstance(&CLSID_PortableDeviceValues, NULL, CLSCTX_INPROC_SERVER,
                                      &IID_IPortableDeviceValues, (void **)values);
    if (SUCCEEDED(status)) status = IPortableDeviceValues_SetStringValue(*values, &WPD_OBJECT_PARENT_ID, parent);
    if (SUCCEEDED(status)) status = IPortableDeviceValues_SetStringValue(*values, &WPD_OBJECT_NAME, name);
    if (SUCCEEDED(status)) status = IPortableDeviceValues_SetStringValue(*values, &WPD_OBJECT_ORIGINAL_FILE_NAME, name);
    if (SUCCEEDED(status)) status = IPortableDeviceValues_SetUnsignedLargeIntegerValue(*values, &WPD_OBJECT_SIZE, size);
    if (SUCCEEDED(status)) status = IPortableDeviceValues_SetGuidValue(*values, &WPD_OBJECT_CONTENT_TYPE, &WPD_CONTENT_TYPE_GENERIC_FILE);
    if (SUCCEEDED(status)) status = IPortableDeviceValues_SetGuidValue(*values, &WPD_OBJECT_FORMAT, &WPD_OBJECT_FORMAT_UNSPECIFIED);
    return status;
}

static int create_folder(IPortableDeviceContent *content, const wchar_t *parent, const wchar_t *name,
                         char *output, int capacity) {
    HRESULT status = check_upload_name(content, parent, name);
    if (status == HRESULT_FROM_WIN32(ERROR_ALREADY_EXISTS)) return -2;
    IPortableDeviceValues *values = NULL;
    PWSTR id = NULL;
    if (SUCCEEDED(status)) status = CoCreateInstance(&CLSID_PortableDeviceValues, NULL, CLSCTX_INPROC_SERVER,
                                                    &IID_IPortableDeviceValues, (void **)&values);
    if (SUCCEEDED(status)) status = IPortableDeviceValues_SetStringValue(values, &WPD_OBJECT_PARENT_ID, parent);
    if (SUCCEEDED(status)) status = IPortableDeviceValues_SetStringValue(values, &WPD_OBJECT_NAME, name);
    if (SUCCEEDED(status)) status = IPortableDeviceValues_SetGuidValue(values, &WPD_OBJECT_CONTENT_TYPE, &WPD_CONTENT_TYPE_FOLDER);
    if (SUCCEEDED(status)) status = IPortableDeviceValues_SetGuidValue(values, &WPD_OBJECT_FORMAT, &WPD_OBJECT_FORMAT_PROPERTIES_ONLY);
    int result = -1;
    if (SUCCEEDED(status)) {
        status = IPortableDeviceContent_CreateObjectWithPropertiesOnly(content, values, &id);
        if (SUCCEEDED(status)) {
            int bytes = id && *id ? WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, id, -1,
                                                       output, capacity, NULL, NULL) : 0;
            result = bytes > 1 ? bytes - 1 : -3;
        }
    }
    CoTaskMemFree(id);
    RELEASE(values, IPortableDeviceValues);
    return result;
}

static int verify_upload(IPortableDeviceContent *content, const wchar_t *id, HANDLE file) {
    LARGE_INTEGER start = {0};
    if (!id || !*id || !SetFilePointerEx(file, start, NULL, FILE_BEGIN)) return 0;
    IPortableDeviceResources *resources = NULL;
    IStream *stream = NULL;
    HRESULT status = IPortableDeviceContent_Transfer(content, &resources);
    DWORD preferred = 0;
    if (SUCCEEDED(status)) status = IPortableDeviceResources_GetStream(resources, id, &WPD_RESOURCE_DEFAULT,
                                                                       STGM_READ, &preferred, &stream);
    DWORD chunk = preferred > 32768 && preferred <= 1048576 ? preferred : 65536;
    BYTE *buffers = HeapAlloc(GetProcessHeap(), 0, chunk * 2);
    if (!buffers) status = E_OUTOFMEMORY;
    int verified = 0;
    while (SUCCEEDED(status)) {
        ULONG received = 0;
        DWORD expected = 0;
        status = IStream_Read(stream, buffers, chunk, &received);
        if (FAILED(status) || received > chunk) break;
        DWORD request = received ? received : 1;
        if (!ReadFile(file, buffers + chunk, request, &expected, NULL) ||
            received != expected || memcmp(buffers, buffers + chunk, received)) break;
        if (!received) {
            verified = 1;
            break;
        }
    }
    if (buffers) HeapFree(GetProcessHeap(), 0, buffers);
    RELEASE(stream, IStream);
    RELEASE(resources, IPortableDeviceResources);
    return verified;
}

static int upload_object(IPortableDeviceContent *content, const wchar_t *parent,
                         const wchar_t *path, const wchar_t *name) {
    HANDLE file = CreateFileW(path, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING,
                              FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_SEQUENTIAL_SCAN, NULL);
    if (file == INVALID_HANDLE_VALUE) return -4;
    BY_HANDLE_FILE_INFORMATION info;
    if (GetFileType(file) != FILE_TYPE_DISK || !GetFileInformationByHandle(file, &info) ||
        (info.dwFileAttributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT))) {
        CloseHandle(file);
        return -4;
    }
    IPortableDeviceValues *values = NULL;
    IStream *stream = NULL;
    IPortableDeviceDataStream *data = NULL;
    ULONGLONG size = ((ULONGLONG)info.nFileSizeHigh << 32) | info.nFileSizeLow;
    HRESULT status = check_upload_name(content, parent, name);
    int result = status == HRESULT_FROM_WIN32(ERROR_ALREADY_EXISTS) ? -2 : -1;
    if (SUCCEEDED(status)) status = upload_properties(parent, name, size, &values);
    DWORD preferred = 0;
    if (SUCCEEDED(status)) status = IPortableDeviceContent_CreateObjectWithPropertiesAndData(content, values,
                                                                                             &stream, &preferred, NULL);
    if (SUCCEEDED(status)) status = IStream_QueryInterface(stream, &IID_IPortableDeviceDataStream, (void **)&data);
    if (SUCCEEDED(status)) {
        DWORD chunk = preferred > 32768 && preferred <= 1048576 ? preferred : 65536;
        BYTE *buffer = HeapAlloc(GetProcessHeap(), 0, chunk);
        if (!buffer) status = E_OUTOFMEMORY;
        ULONGLONG remaining = size;
        while (SUCCEEDED(status) && remaining) {
            DWORD request = remaining < chunk ? (DWORD)remaining : chunk;
            DWORD received = 0;
            ULONG written = 0;
            if (!ReadFile(file, buffer, request, &received, NULL) || received != request) {
                status = E_FAIL;
                break;
            }
            status = IStream_Write(stream, buffer, received, &written);
            if (written != received) status = E_FAIL;
            remaining -= received;
        }
        if (buffer) HeapFree(GetProcessHeap(), 0, buffer);
    }
    if (SUCCEEDED(status)) {
        status = IStream_Commit(stream, STGC_DEFAULT);
        result = -3;
        PWSTR id = NULL;
        if (SUCCEEDED(status)) IPortableDeviceDataStream_GetObjectID(data, &id);
        RELEASE(data, IPortableDeviceDataStream);
        RELEASE(stream, IStream);
        data = NULL;
        stream = NULL;
        if (verify_upload(content, id, file)) result = 0;
        CoTaskMemFree(id);
    } else if (stream) {
        IStream_Revert(stream);
    }
    RELEASE(data, IPortableDeviceDataStream);
    RELEASE(stream, IStream);
    RELEASE(values, IPortableDeviceValues);
    CloseHandle(file);
    return result;
}

static int export_object(IPortableDeviceContent *content, const wchar_t *id, const wchar_t *path) {
    IPortableDeviceResources *resources = NULL;
    IStream *stream = NULL;
    HRESULT status = IPortableDeviceContent_Transfer(content, &resources);
    DWORD preferred = 0;
    if (SUCCEEDED(status)) status = IPortableDeviceResources_GetStream(resources, id, &WPD_RESOURCE_DEFAULT,
                                                                       STGM_READ, &preferred, &stream);
    HANDLE file = INVALID_HANDLE_VALUE;
    if (SUCCEEDED(status)) {
        file = CreateFileW(path, GENERIC_WRITE, 0, NULL, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, NULL);
        if (file == INVALID_HANDLE_VALUE) status = E_FAIL;
    }
    if (SUCCEEDED(status)) {
        DWORD chunk = preferred > 32768 && preferred <= 1048576 ? preferred : 65536;
        BYTE *buffer = HeapAlloc(GetProcessHeap(), 0, chunk);
        if (!buffer) status = E_OUTOFMEMORY;
        while (SUCCEEDED(status)) {
            ULONG size = 0;
            status = IStream_Read(stream, buffer, chunk, &size);
            if (FAILED(status) || !size) break;
            DWORD written = 0;
            if (!WriteFile(file, buffer, size, &written, NULL) || written != size) status = E_FAIL;
            if (status == S_FALSE) break;
        }
        if (buffer) HeapFree(GetProcessHeap(), 0, buffer);
        if (SUCCEEDED(status) && !FlushFileBuffers(file)) status = E_FAIL;
    }
    if (file != INVALID_HANDLE_VALUE) {
        CloseHandle(file);
        if (FAILED(status)) DeleteFileW(path);
    }
    RELEASE(stream, IStream);
    RELEASE(resources, IPortableDeviceResources);
    return FAILED(status) ? -1 : 0;
}

__declspec(dllexport) int tigr_portable_windows(const wchar_t *device_id, const wchar_t *object_id,
    const wchar_t *output_file, int skip, char *out, int capacity, int *next, int strict) {
    if (!device_id || !object_id || !output_file || !out || !next || capacity <= 0 || skip < 0) return -1;
    *next = 0;
    HRESULT apartment = CoInitializeEx(NULL, COINIT_MULTITHREADED);
    if (FAILED(apartment) && apartment != RPC_E_CHANGED_MODE) return -1;
    int result = -1;
    if (!*device_id) {
        result = list_devices(out, capacity);
    } else {
        IPortableDevice *device = NULL;
        IPortableDeviceContent *content = NULL;
        HRESULT status = open_device(device_id, GENERIC_READ, &device);
        if (SUCCEEDED(status)) status = IPortableDevice_Content(device, &content);
        if (SUCCEEDED(status)) {
            result = *output_file ? export_object(content, object_id, output_file)
                                  : list_objects(content, object_id, skip, strict, out, capacity, next);
        }
        RELEASE(content, IPortableDeviceContent);
        if (device) IPortableDevice_Close(device);
        RELEASE(device, IPortableDevice);
    }
    if (SUCCEEDED(apartment)) CoUninitialize();
    return result;
}

__declspec(dllexport) int tigr_portable_write(const wchar_t *device_id, const wchar_t *parent,
                                              const wchar_t *path, const wchar_t *name,
                                              char *output, int capacity) {
    if (!device_id || !*device_id || !parent || !*parent || !path || !name || !*name ||
        !output || capacity <= 1 || wcspbrk(name, L"\\/:*?\"<>|") ||
        !wcscmp(name, L".") || !wcscmp(name, L"..")) return -1;
    HRESULT apartment = CoInitializeEx(NULL, COINIT_MULTITHREADED);
    if (FAILED(apartment) && apartment != RPC_E_CHANGED_MODE) return -1;
    HANDLE mutex = CreateMutexW(NULL, FALSE, L"Local\\TigrFiles.WpdWrite");
    DWORD wait = mutex ? WaitForSingleObject(mutex, INFINITE) : WAIT_FAILED;
    IPortableDevice *device = NULL;
    IPortableDeviceContent *content = NULL;
    HRESULT status = wait == WAIT_OBJECT_0 || wait == WAIT_ABANDONED
                         ? open_device(device_id, GENERIC_READ | GENERIC_WRITE, &device) : E_FAIL;
    if (SUCCEEDED(status)) status = IPortableDevice_Content(device, &content);
    int result = -1;
    if (SUCCEEDED(status)) {
        result = *path ? upload_object(content, parent, path, name) : create_folder(content, parent, name, output, capacity);
    }
    RELEASE(content, IPortableDeviceContent);
    if (device) IPortableDevice_Close(device);
    RELEASE(device, IPortableDevice);
    if (wait == WAIT_OBJECT_0 || wait == WAIT_ABANDONED) ReleaseMutex(mutex);
    if (mutex) CloseHandle(mutex);
    if (SUCCEEDED(apartment)) CoUninitialize();
    return result;
}
