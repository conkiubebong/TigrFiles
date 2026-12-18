#define COBJMACROS
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <shobjidl.h>

#ifndef FOFX_RECYCLEONDELETE
#define FOFX_RECYCLEONDELETE 0x00080000
#endif

/* Only ask the Shell to recycle; there is no unlink or permanent-delete fallback. */
__declspec(dllexport) int tigr_recycle(const wchar_t *path) {
    wchar_t volume[MAX_PATH + 1];
    if (!path || !GetVolumePathNameW(path, volume, MAX_PATH + 1)) return -1;
    UINT type = GetDriveTypeW(volume);
    if (type != DRIVE_FIXED && type != DRIVE_REMOVABLE) return -1;

    HRESULT init = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
    if (FAILED(init)) return -2;
    IFileOperation *operation = NULL;
    IShellItem *item = NULL;
    BOOL aborted = FALSE;
    HRESULT hr = CoCreateInstance(&CLSID_FileOperation, NULL, CLSCTX_INPROC_SERVER,
                                  &IID_IFileOperation, (void **)&operation);
    if (SUCCEEDED(hr))
        hr = IFileOperation_SetOperationFlags(operation, FOFX_RECYCLEONDELETE |
             FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT);
    if (SUCCEEDED(hr))
        hr = SHCreateItemFromParsingName(path, NULL, &IID_IShellItem, (void **)&item);
    if (SUCCEEDED(hr)) hr = IFileOperation_DeleteItem(operation, item, NULL);
    if (SUCCEEDED(hr)) hr = IFileOperation_PerformOperations(operation);
    if (SUCCEEDED(hr)) hr = IFileOperation_GetAnyOperationsAborted(operation, &aborted);
    if (item) IShellItem_Release(item);
    if (operation) IFileOperation_Release(operation);
    CoUninitialize();
    return SUCCEEDED(hr) && !aborted ? 1 : -2;
}

__declspec(dllexport) int tigr_open_recycle_bin(void) {
    HRESULT init = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
    if (FAILED(init)) return -1;
    SHELLEXECUTEINFOW request = {0};
    request.cbSize = sizeof(request);
    request.fMask = SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI;
    request.lpVerb = L"open";
    request.lpFile = L"shell:RecycleBinFolder";
    request.nShow = SW_SHOWNORMAL;
    BOOL accepted = ShellExecuteExW(&request);
    CoUninitialize();
    return accepted ? 1 : -1;
}
