#define _FILE_OFFSET_BITS 64
#define _POSIX_C_SOURCE 200809L
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <mpv/client.h>
#include <mpv/render.h>
#include <mpv/stream_cb.h>

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <fcntl.h>
#include <io.h>
#include <windows.h>
#define EXPORT __declspec(dllexport)
#define seek64 _fseeki64
#define tell64 _ftelli64
typedef HMODULE Library;
#else
#include <dlfcn.h>
#define EXPORT __attribute__((visibility("default")))
#define seek64 fseeko
#define tell64 ftello
typedef void *Library;
#endif

#define MPV_SYMBOLS(X) \
    X(mpv_create) X(mpv_initialize) X(mpv_terminate_destroy) X(mpv_set_option_string) \
    X(mpv_command_async) X(mpv_observe_property) X(mpv_wait_event) X(mpv_stream_cb_add_ro) \
    X(mpv_render_context_create) X(mpv_render_context_free) \
    X(mpv_render_context_update) X(mpv_render_context_render)

enum { WIDTH = 320, HEIGHT = 180, STRIDE = WIDTH * 4 };
enum { PAUSE = 1, MUTE, POSITION, DURATION, EOF_REACHED };
static const char video_uri[] = "tigrlocal://video";
enum { FIRST_AUDIO_FORMAT = 6 };
static const char *const formats[] = {
    "mov", "matroska", "avi", "mpegts", "ogg", "flv",
    "wav", "mp3", "flac", "aac", "mov", "matroska", "ogg"
};

typedef struct {
    Library library;
    mpv_handle *handle;
    mpv_render_context *render;
    char *path;
    int state, paused, muted, position, duration;
#define DECLARE(sym) __typeof__(&sym) sym;
    MPV_SYMBOLS(DECLARE)
#undef DECLARE
} Video;

static Library open_library(void) {
#ifdef _WIN32
    return LoadLibraryExW(L"libmpv-2.dll", NULL, LOAD_LIBRARY_SEARCH_APPLICATION_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32);
#else
    return dlopen("libmpv.so.2", RTLD_NOW | RTLD_LOCAL);
#endif
}

static void close_library(Library library) {
#ifdef _WIN32
    FreeLibrary(library);
#else
    dlclose(library);
#endif
}

static int load_symbols(Video *video) {
#ifdef _WIN32
#define LOOKUP(sym) GetProcAddress(video->library, #sym)
#else
#define LOOKUP(sym) dlsym(video->library, #sym)
#endif
#define LOAD(sym) video->sym = (__typeof__(video->sym))LOOKUP(sym); if (!video->sym) return 0;
    MPV_SYMBOLS(LOAD)
#undef LOAD
#undef LOOKUP
    return 1;
}

static FILE *open_file(const char *path) {
#ifdef _WIN32
    int length = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, path, -1, NULL, 0);
    if (length < 1 || length > 32768) return NULL;
    wchar_t *wide = malloc((size_t)length * sizeof(*wide));
    if (!wide) return NULL;
    HANDLE handle = INVALID_HANDLE_VALUE;
    /* Preview workers inherit their pipes, so playback must not leak its input into them. */
    if (MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, path, -1, wide, length))
        handle = CreateFileW(wide, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                             NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
    free(wide);
    if (handle == INVALID_HANDLE_VALUE) return NULL;
    int fd = _open_osfhandle((intptr_t)handle, _O_RDONLY | _O_BINARY | _O_NOINHERIT);
    if (fd < 0) {
        CloseHandle(handle);
        return NULL;
    }
    FILE *file = _fdopen(fd, "rb");
    if (!file) _close(fd);
    return file;
#else
    return fopen(path, "rb");
#endif
}

static int64_t read_file(void *cookie, char *output, uint64_t count) {
    FILE *file = cookie;
    size_t read = fread(output, 1, (size_t)count, file);
    return read == 0 && ferror(file) ? -1 : (int64_t)read;
}

static int64_t seek_file(void *cookie, int64_t position) {
    return position >= 0 && seek64(cookie, position, SEEK_SET) == 0 ? position : MPV_ERROR_GENERIC;
}

static int64_t size_file(void *cookie) {
    int64_t position = tell64(cookie);
    if (position < 0 || seek64(cookie, 0, SEEK_END)) return MPV_ERROR_UNSUPPORTED;
    int64_t length = tell64(cookie);
    return seek64(cookie, position, SEEK_SET) || length < 0 ? MPV_ERROR_UNSUPPORTED : length;
}

static void close_file(void *cookie) {
    fclose(cookie);
}

static int open_stream(void *owner, char *uri, mpv_stream_cb_info *stream) {
    if (strcmp(uri, video_uri)) return MPV_ERROR_LOADING_FAILED;
    Video *video = owner;
    FILE *file = open_file(video->path);
    if (!file) return MPV_ERROR_LOADING_FAILED;
    stream->cookie = file;
    stream->read_fn = read_file;
    stream->seek_fn = seek_file;
    stream->size_fn = size_file;
    stream->close_fn = close_file;
    return 0;
}

EXPORT void tigr_video_close(Video *video) {
    if (!video) return;
    if (video->render) video->mpv_render_context_free(video->render);
    if (video->handle) video->mpv_terminate_destroy(video->handle);
    if (video->library) close_library(video->library);
    free(video->path);
    free(video);
}

EXPORT Video *tigr_video_open(const char *path, int format, int mute) {
    if (!path || format < 0 || format >= (int)(sizeof(formats) / sizeof(formats[0]))) return NULL;
    Video *video = calloc(1, sizeof(*video));
    if (!video) return NULL;
    video->muted = mute != 0;
    video->path = strdup(path);
    video->library = open_library();
    if (!video->path || !video->library || !load_symbols(video)) goto failed;
    video->handle = video->mpv_create();
    if (!video->handle) goto failed;
    const char *options[][2] = {
        {"config", "no"}, {"load-scripts", "no"}, {"access-references", "no"},
        {"ytdl", "no"}, {"terminal", "no"}, {"osc", "no"}, {"vo", "libmpv"},
        {"hwdec", "no"}, {"sub-auto", "no"}, {"audio-file-auto", "no"},
        {"demuxer", "lavf"}, {"demuxer-lavf-format", formats[format]},
        {"audio-fallback-to-null", "yes"},
        {"keep-open", "yes"}, {"mute", mute ? "yes" : "no"},
    };
    for (size_t i = 0; i < sizeof(options) / sizeof(options[0]); i++) {
        if (video->mpv_set_option_string(video->handle, options[i][0], options[i][1]) < 0) goto failed;
    }
    if (format >= FIRST_AUDIO_FORMAT && video->mpv_set_option_string(video->handle, "vid", "no") < 0)
        goto failed;
    if (video->mpv_initialize(video->handle) < 0 ||
        video->mpv_stream_cb_add_ro(video->handle, "tigrlocal", video, open_stream) < 0) goto failed;
    mpv_render_param setup[] = {
        {MPV_RENDER_PARAM_API_TYPE, (void *)MPV_RENDER_API_TYPE_SW}, {0, NULL}
    };
    if (format < FIRST_AUDIO_FORMAT &&
        video->mpv_render_context_create(&video->render, video->handle, setup) < 0) goto failed;
    video->mpv_observe_property(video->handle, PAUSE, "pause", MPV_FORMAT_FLAG);
    video->mpv_observe_property(video->handle, MUTE, "mute", MPV_FORMAT_FLAG);
    video->mpv_observe_property(video->handle, POSITION, "time-pos", MPV_FORMAT_DOUBLE);
    video->mpv_observe_property(video->handle, DURATION, "duration", MPV_FORMAT_DOUBLE);
    video->mpv_observe_property(video->handle, EOF_REACHED, "eof-reached", MPV_FORMAT_FLAG);
    const char *load[] = {"loadfile", video_uri, NULL};
    if (video->mpv_command_async(video->handle, 1, load) < 0) goto failed;
    return video;
failed:
    tigr_video_close(video);
    return NULL;
}

EXPORT void tigr_video_control(Video *video, int operation) {
    if (!video) return;
    const char *pause[] = {"cycle", "pause", NULL};
    const char *mute[] = {"cycle", "mute", NULL};
    const char *back[] = {"seek", "-10", "relative+exact", NULL};
    const char *forward[] = {"seek", "10", "relative+exact", NULL};
    if (operation == 0 && video->state == 2) {
        const char *rewind[] = {"seek", "0", "absolute+exact", NULL};
        const char *play[] = {"set", "pause", "no", NULL};
        video->mpv_command_async(video->handle, 0, rewind);
        video->mpv_command_async(video->handle, 0, play);
        return;
    }
    const char **commands[] = {pause, mute, back, forward};
    if (operation >= 0 && operation < 4)
        video->mpv_command_async(video->handle, 0, commands[operation]);
}

EXPORT void tigr_video_seek(Video *video, int seconds) {
    if (!video || seconds < 0 || seconds > video->duration) return;
    char time[16];
    snprintf(time, sizeof(time), "%d", seconds);
    const char *seek[] = {"seek", time, "absolute+exact", NULL};
    video->mpv_command_async(video->handle, 0, seek);
}

static int seconds(double value) {
    return value > 2147483647 ? 2147483647 : value >= 0 ? (int)value : 0;
}

EXPORT int tigr_video_poll(Video *video, void *pixels, int capacity, int *status) {
    if (!video || !status || (video->render && (!pixels || capacity < STRIDE * HEIGHT))) return 0;
    for (int i = 0; i < 64; i++) {
        mpv_event *event = video->mpv_wait_event(video->handle, 0);
        if (!event || event->event_id == MPV_EVENT_NONE) break;
        if (event->event_id == MPV_EVENT_FILE_LOADED) video->state = 1;
        if (event->event_id == MPV_EVENT_COMMAND_REPLY && event->reply_userdata == 1 && event->error < 0)
            video->state = -1;
        if (event->event_id == MPV_EVENT_END_FILE) {
            const mpv_event_end_file *end = event->data;
            video->state = end && end->reason == MPV_END_FILE_REASON_EOF ? 2 : -1;
        }
        if (event->event_id != MPV_EVENT_PROPERTY_CHANGE) continue;
        mpv_event_property *property = event->data;
        if (!property || !property->data) continue;
        switch (event->reply_userdata) {
            case PAUSE: video->paused = *(int *)property->data; break;
            case MUTE: video->muted = *(int *)property->data; break;
            case POSITION: video->position = seconds(*(double *)property->data); break;
            case DURATION: video->duration = seconds(*(double *)property->data); break;
            case EOF_REACHED:
                if (video->state > 0) video->state = *(int *)property->data ? 2 : 1;
                break;
        }
    }
    status[0] = video->state;
    status[1] = video->paused;
    status[2] = video->muted;
    status[3] = video->position;
    status[4] = video->duration;
    if (!video->render || !(video->mpv_render_context_update(video->render) & MPV_RENDER_UPDATE_FRAME)) return 0;
    int size[] = {WIDTH, HEIGHT};
    size_t stride = STRIDE;
    int block = 0;
    char pixel_format[] = "bgr0";
    mpv_render_param params[] = {
        {MPV_RENDER_PARAM_SW_SIZE, size}, {MPV_RENDER_PARAM_SW_FORMAT, pixel_format},
        {MPV_RENDER_PARAM_SW_STRIDE, &stride}, {MPV_RENDER_PARAM_SW_POINTER, pixels},
        {MPV_RENDER_PARAM_BLOCK_FOR_TARGET_TIME, &block}, {0, NULL}
    };
    if (video->mpv_render_context_render(video->render, params) < 0) return 0;
    uint32_t *color = pixels;
    for (size_t i = 0; i < WIDTH * HEIGHT; i++) color[i] |= UINT32_C(0xff000000);
    return 1;
}
