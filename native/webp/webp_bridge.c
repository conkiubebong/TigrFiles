#include <stddef.h>
#include <stdint.h>
#include <limits.h>
#include <string.h>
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

static WebPAnimDecoder *open_animation(const uint8_t *input, size_t length) {
    const WebPData data = {input, length};
    WebPAnimDecoderOptions options;
    if (!WebPAnimDecoderOptionsInit(&options)) {
        return NULL;
    }
    options.color_mode = MODE_BGRA;
    return WebPAnimDecoderNew(&data, &options);
}

static void sample_frame(const uint8_t *frame, int source_width, int source_height,
                         uint8_t *pixels, int width, int height) {
    if (width == source_width && height == source_height) {
        memcpy(pixels, frame, (size_t)width * height * 4);
        return;
    }
    for (int y = 0; y < height; ++y) {
        const int source_y = y * source_height / height;
        for (int x = 0; x < width; ++x) {
            const int source_x = x * source_width / width;
            const size_t source = ((size_t)source_y * source_width + source_x) * 4;
            const size_t target = ((size_t)y * width + x) * 4;
            memcpy(pixels + target, frame + source, 4);
        }
    }
}

static int decode_first_frame(const uint8_t *input, size_t length,
                              uint8_t *pixels, int width, int height,
                              const WebPBitstreamFeatures *info) {
    WebPAnimDecoder *decoder = open_animation(input, length);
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
    if (ok) sample_frame(frame, info->width, info->height, pixels, width, height);
    WebPAnimDecoderDelete(decoder);
    return ok;
}

static int timestamps_fit(const WebPDemuxer *demux) {
    WebPIterator frame;
    if (!WebPDemuxGetFrame(demux, 1, &frame)) return 0;
    uint64_t duration = 0;
    do {
        duration += (uint32_t)frame.duration;
    } while (duration <= INT_MAX && WebPDemuxNextFrame(&frame));
    WebPDemuxReleaseIterator(&frame);
    return duration <= INT_MAX;
}

static int decode_animation(WebPAnimDecoder *decoder, const WebPBitstreamFeatures *source,
                            int edge, uint8_t *pixels, int capacity, int max_frames,
                            int max_pixels, int *dimensions) {
    WebPAnimInfo info;
    if (!WebPAnimDecoderGetInfo(decoder, &info) ||
        info.canvas_width != (uint32_t)source->width ||
        info.canvas_height != (uint32_t)source->height) return -1;
    if (info.frame_count < 2 || info.frame_count > (uint32_t)max_frames ||
        (uint64_t)source->width * source->height * info.frame_count > 64000000u ||
        !timestamps_fit(WebPAnimDecoderGetDemuxer(decoder))) return 0;

    const int source_edge = source->width > source->height ? source->width : source->height;
    if (edge > source_edge) edge = source_edge;
    const int frames = (int)info.frame_count;
    const int per_frame = max_pixels / frames;
    int width = 0;
    int height = 0;
    for (; edge > 0; --edge) {
        width = source->width * edge / source_edge;
        height = source->height * edge / source_edge;
        if (!width) width = 1;
        if (!height) height = 1;
        if (width * height <= per_frame) break;
    }
    const size_t stride = ((size_t)width * height + 1) * 4;
    if (edge < 1 || stride * frames > (size_t)capacity) return 0;

    int prior = 0;
    for (int i = 0; i < frames; ++i) {
        uint8_t *frame = NULL;
        int timestamp = 0;
        if (!WebPAnimDecoderGetNext(decoder, &frame, &timestamp) || timestamp < prior) return -1;
        const int delta = timestamp - prior;
        const uint32_t delay = delta < 20 ? 20 : (uint32_t)delta;
        uint8_t *slot = pixels + (size_t)i * stride;
        memcpy(slot, &delay, sizeof(delay));  /* Native-endian C ABI, serialized by the worker. */
        sample_frame(frame, source->width, source->height, slot + 4, width, height);
        prior = timestamp;
    }
    dimensions[0] = width;
    dimensions[1] = height;
    dimensions[2] = frames;
    dimensions[3] = (int)info.loop_count;
    return 1;
}

/* Return a complete raster cycle, zero for a poster fallback, or -1 on invalid input. */
TIGR_EXPORT int tigr_webp_animation(const uint8_t *input, int length, int bound,
                                   uint8_t *pixels, int capacity, int max_frames,
                                   int max_pixels, int *dimensions) {
    if (!input || !pixels || !dimensions || length < 1 || bound < 1 || bound > 512 ||
        capacity < 0 || max_frames < 2 || max_pixels < 1) return -1;
    WebPBitstreamFeatures source;
    if (WebPGetFeatures(input, (size_t)length, &source) != VP8_STATUS_OK ||
        source.width < 1 || source.height < 1) return -1;
    if (!source.has_animation) return 0;
    if (source.width > 4194304 / source.height) return -1;
    WebPAnimDecoder *decoder = open_animation(input, (size_t)length);
    if (!decoder) return -1;
    const int result = decode_animation(decoder, &source, bound, pixels, capacity,
                                        max_frames, max_pixels, dimensions);
    WebPAnimDecoderDelete(decoder);
    return result;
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
