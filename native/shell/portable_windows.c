#define COBJMACROS
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <propsys.h>
#include <initguid.h>
#include <portabledevice.h>
#include <portabledeviceapi.h>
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

static HRESULT open_device(const wchar_t *id, IPortableDevice **device) {
    IPortableDeviceValues *client = NULL;
    HRESULT status = CoCreateInstance(&CLSID_PortableDeviceValues, NULL, CLSCTX_INPROC_SERVER,
                                      &IID_IPortableDeviceValues, (void **)&client);
    if (SUCCEEDED(status)) status = IPortableDeviceValues_SetStringValue(client, &WPD_CLIENT_NAME, L"Tigr Files");
    if (SUCCEEDED(status)) status = IPortableDeviceValues_SetUnsignedIntegerValue(client, &WPD_CLIENT_DESIRED_ACCESS, GENERIC_READ);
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

static int append_object(IPortableDeviceProperties *props, IPortableDeviceKeyCollection *keys,
                         const wchar_t *id, int root, char *out, int capacity, int used) {
    IPortableDeviceValues *values = NULL;
    if (FAILED(IPortableDeviceProperties_GetValues(props, id, keys, &values))) return used;
    GUID type = {0}, category = {0};
    IPortableDeviceValues_GetGuidValue(values, &WPD_OBJECT_CONTENT_TYPE, &type);
    const int functional = IsEqualGUID(&type, &WPD_CONTENT_TYPE_FUNCTIONAL_OBJECT);
    if (functional) IPortableDeviceValues_GetGuidValue(values, &WPD_FUNCTIONAL_OBJECT_CATEGORY, &category);
    const int folder = IsEqualGUID(&type, &WPD_CONTENT_TYPE_FOLDER) ||
                       (functional && IsEqualGUID(&category, &WPD_FUNCTIONAL_CATEGORY_STORAGE));
    PWSTR name = NULL;
    if (!folder && !functional && !root)
        IPortableDeviceValues_GetStringValue(values, &WPD_OBJECT_ORIGINAL_FILE_NAME, &name);
    if (!name && folder) IPortableDeviceValues_GetStringValue(values, &WPD_OBJECT_NAME, &name);
    if (name && *name) {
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

static int list_objects(IPortableDeviceContent *content, const wchar_t *parent, int skip,
                        char *out, int capacity, int *next) {
    IEnumPortableDeviceObjectIDs *objects = NULL;
    IPortableDeviceProperties *props = NULL;
    IPortableDeviceKeyCollection *keys = NULL;
    const int root = !*parent;
    HRESULT status = IPortableDeviceContent_EnumObjects(content, 0, root ? WPD_DEVICE_OBJECT_ID : parent,
                                                        NULL, &objects);
    if (SUCCEEDED(status)) status = IPortableDeviceContent_Properties(content, &props);
    if (SUCCEEDED(status)) status = object_keys(&keys);
    int visited = 0, listed = 0, used = 0;
    while (SUCCEEDED(status) && used >= 0) {
        PWSTR batch[16] = {0};
        DWORD count = 0;
        status = IEnumPortableDeviceObjectIDs_Next(objects, 16, batch, &count);
        for (DWORD i = 0; i < count && SUCCEEDED(status) && batch[i]; ++i) {
            if (visited++ < skip) continue;
            if (listed >= PORTABLE_PAGE) {
                *next = visited - 1;
                break;
            }
            const int previous = used;
            used = append_object(props, keys, batch[i], root, out, capacity, used);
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
    const wchar_t *output_file, int skip, char *out, int capacity, int *next) {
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
        HRESULT status = open_device(device_id, &device);
        if (SUCCEEDED(status)) status = IPortableDevice_Content(device, &content);
        if (SUCCEEDED(status)) {
            result = *output_file ? export_object(content, object_id, output_file)
                                  : list_objects(content, object_id, skip, out, capacity, next);
        }
        RELEASE(content, IPortableDeviceContent);
        if (device) IPortableDevice_Close(device);
        RELEASE(device, IPortableDevice);
    }
    if (SUCCEEDED(apartment)) CoUninitialize();
    return result;
}
