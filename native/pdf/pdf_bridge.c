#include <math.h>
#include <stddef.h>
#include "fpdfview.h"

#ifdef _WIN32
#define TIGR_EXPORT __declspec(dllexport)
#else
#define TIGR_EXPORT __attribute__((visibility("default")))
#endif

/* The caller owns a bounded input buffer and an opaque BGRA output buffer. */
TIGR_EXPORT int tigr_pdf_bgra(const void *source, int length, int index, int edge,
                            void *pixels, int capacity, int *dimensions) {
    if (!source || !pixels || !dimensions || length < 1 || length > 8388608 ||
        index < 0 || edge < 1 || edge > 1280) return 0;
    int result = 0;
    FPDF_InitLibrary();
    FPDF_SetSandBoxPolicy(FPDF_POLICY_MACHINETIME_ACCESS, 0);
    FPDF_DOCUMENT document = FPDF_LoadMemDocument64(source, (size_t)length, NULL);
    if (!document) {
        if (FPDF_GetLastError() == FPDF_ERR_PASSWORD) result = -1;
        goto done;
    }
    int count = FPDF_GetPageCount(document);
    if (index >= count) goto document_done;
    FPDF_PAGE page = FPDF_LoadPage(document, index);
    if (!page) goto document_done;
    float w = FPDF_GetPageWidthF(page), h = FPDF_GetPageHeightF(page);
    if (!isfinite(w) || !isfinite(h) || w <= 0 || h <= 0) goto page_done;

    /* Divide before converting to integer, even when the source box is huge. */
    int width = w >= h ? edge : (int)(edge * (w / h));
    int height = h >= w ? edge : (int)(edge * (h / w));
    if (width < 1) width = 1;
    if (height < 1) height = 1;
    if (width * height * 4 > capacity) goto page_done;
    FPDF_BITMAP bitmap = FPDFBitmap_CreateEx(width, height, FPDFBitmap_BGRA, pixels, width * 4);
    if (!bitmap) goto page_done;
    FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff);
    FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, FPDF_ANNOT);
    FPDFBitmap_Destroy(bitmap);
    dimensions[0] = width;
    dimensions[1] = height;
    dimensions[2] = count;
    result = 1;
page_done:
    FPDF_ClosePage(page);
document_done:
    FPDF_CloseDocument(document);
done:
    FPDF_DestroyLibrary();
    return result;
}
