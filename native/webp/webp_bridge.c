#include <stddef.h>
#include <stdint.h>
#include <webp/decode.h>
#include <webp/demux.h>

#if defined(_WIN32)
#define TIGR_EXPORT __declspec(dllexport)
#else
#define TIGR_EXPORT __attribute__((visibility("default")))
#endif

static int decode_still(const uint8_t *input, size_t length, uint8_t *pixels,
                        int width, int height, const WebPBitstreamFeatures *info) {
    WebPDecoderConfig config;
    if (!WebPInitDecoderConfig(&config)) {
        return 0;
    }
    config.input = *info;
    config.options.use_scaling = width != info->width || height != info->height;
    config.options.scaled_width = width;
    config.options.scaled_height = height;
    config.output.colorspace = MODE_BGRA;
    config.output.is_external_memory = 1;
    config.output.u.RGBA.rgba = pixels;
    config.output.u.RGBA.stride = width * 4;
    config.output.u.RGBA.size = (size_t)width * height * 4;
    const VP8StatusCode status = WebPDecode(input, length, &config);
    WebPFreeDecBuffer(&config.output);
    return status == VP8_STATUS_OK;
}

static int decode_first_frame(const uint8_t *input, size_t length,
                              uint8_t *pixels, int width, int height,
                              const WebPBitstreamFeatures *info) {
    const WebPData data = {input, length};
    WebPAnimDecoderOptions options;
    if (!WebPAnimDecoderOptionsInit(&options)) {
        return 0;
    }
    options.color_mode = MODE_BGRA;
    WebPAnimDecoder *decoder = WebPAnimDecoderNew(&data, &options);
    if (decoder == NULL) {
        return 0;
    }

    WebPAnimInfo animation;
    uint8_t *frame = NULL;
    int timestamp = 0;
    const int ok = WebPAnimDecoderGetInfo(decoder, &animation) &&
                   animation.canvas_width == (uint32_t)info->width &&
                   animation.canvas_height == (uint32_t)info->height &&
                   WebPAnimDecoderGetNext(decoder, &frame, &timestamp);
    if (ok) {
        for (int y = 0; y < height; ++y) {
            const int source_y = y * info->height / height;
            for (int x = 0; x < width; ++x) {
                const int source_x = x * info->width / width;
                const size_t source = ((size_t)source_y * info->width + source_x) * 4;
                const size_t target = ((size_t)y * width + x) * 4;
                for (size_t channel = 0; channel < 4; ++channel) {
                    pixels[target + channel] = frame[source + channel];
                }
            }
        }
    }
    WebPAnimDecoderDelete(decoder);
    return ok;
}

/* Decode one still or the first composited animation frame in a worker. */
TIGR_EXPORT int tigr_webp_bgra(const uint8_t *input, int length, int bound,
                              uint8_t *pixels, int capacity, int *dimensions) {
    if (input == NULL || pixels == NULL || dimensions == NULL || length < 1 ||
        bound < 1 || bound > 512 || capacity < 0) {
        return 0;
    }
    WebPBitstreamFeatures info;
    if (WebPGetFeatures(input, (size_t)length, &info) != VP8_STATUS_OK ||
        info.width < 1 || info.height < 1) {
        return 0;
    }
    const int max_source_pixels = info.has_animation ? 4194304 : 16777216;
    if (info.width > max_source_pixels / info.height) {
        return 0;
    }
    const int edge = info.width > info.height ? info.width : info.height;
    int width = edge > bound ? info.width * bound / edge : info.width;
    int height = edge > bound ? info.height * bound / edge : info.height;
    width = width == 0 ? 1 : width;
    height = height == 0 ? 1 : height;
    if (width * height * 4 > capacity) {
        return 0;
    }
    const int ok = info.has_animation
        ? decode_first_frame(input, (size_t)length, pixels, width, height, &info)
        : decode_still(input, (size_t)length, pixels, width, height, &info);
    if (ok) {
        dimensions[0] = width;
        dimensions[1] = height;
    }
    return ok;
}
