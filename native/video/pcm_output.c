/* Audio device output only. PCM data comes from the Tigr preview worker. */
#ifndef _WIN32
#define _POSIX_C_SOURCE 200809L
#endif
#include <stdint.h>
#include <stdatomic.h>
#include <stdlib.h>
#include <string.h>
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#define EXPORT __declspec(dllexport)
typedef HANDLE OutputThread;
#else
#include <fcntl.h>
#include <pthread.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>
#define EXPORT __attribute__((visibility("default")))
typedef pthread_t OutputThread;
#endif

#define MA_NO_DECODING
#define MA_NO_ENCODING
#define MA_NO_ENGINE
#define MA_NO_RESOURCE_MANAGER
#define MA_NO_NODE_GRAPH
#define MA_NO_GENERATION
#define MA_NO_NULL
#define MINIAUDIO_IMPLEMENTATION
#include <miniaudio.h>

#define CURSOR_MASK UINT64_C(0xffffffff)
#define PAUSED (UINT64_C(1) << 32)
#define MUTED (UINT64_C(1) << 33)
#define FLAGS (PAUSED | MUTED)
#define STAMP_STEP (UINT64_C(1) << 34)

typedef struct {
    ma_device device;
    OutputThread startup;
    const uint8_t *samples;
    size_t mapped_size;
    uint32_t frames;
    uint32_t rate;
    uint32_t channels;
    _Atomic uint64_t command;
    _Atomic int ready; /* 0 opening, 1 active, -1 no device */
} PcmOutput;

static void fill_audio(ma_device *device, void *output, const void *input, ma_uint32 count) {
    (void)input;
    PcmOutput *pcm = device->pUserData;
    const size_t stride = pcm->channels * sizeof(int16_t);
    memset(output, 0, count * stride);

    uint64_t old = atomic_load(&pcm->command);
    uint32_t frame = (uint32_t)old;
    if ((old & PAUSED) || frame >= pcm->frames) return;
    uint32_t available = pcm->frames - frame;
    if (count > available) count = available;

    /* A seek, pause or mute invalidates an in-flight buffer. */
    uint64_t next = (old & ~CURSOR_MASK) | (frame + count);
    if (atomic_compare_exchange_strong(&pcm->command, &old, next) && !(old & MUTED))
        memcpy(output, pcm->samples + frame * stride, count * stride);
}

#ifdef _WIN32
static DWORD WINAPI start_audio(LPVOID data) {
    const ma_backend backends[] = {ma_backend_wasapi, ma_backend_winmm};
#else
static void *start_audio(void *data) {
    const ma_backend backends[] = {ma_backend_pulseaudio, ma_backend_alsa};
#endif
    PcmOutput *pcm = data;
    ma_device_config config = ma_device_config_init(ma_device_type_playback);
    config.playback.format = ma_format_s16;
    config.playback.channels = pcm->channels;
    config.sampleRate = pcm->rate;
    config.periodSizeInMilliseconds = 25;
    config.dataCallback = fill_audio;
    config.pUserData = pcm;

    ma_result opened = ma_device_init_ex(backends, sizeof(backends) / sizeof(backends[0]), NULL, &config, &pcm->device);
    if (opened != MA_SUCCESS) {
        atomic_store(&pcm->ready, -1);
    } else if (ma_device_start(&pcm->device) != MA_SUCCESS) {
        ma_device_uninit(&pcm->device);
        atomic_store(&pcm->ready, -1);
    } else {
        atomic_store(&pcm->ready, 1);
    }
    return 0;
}

EXPORT PcmOutput *tigr_pcm_open(const uint8_t *samples, uint32_t frames, uint32_t rate, uint32_t channels, int muted) {
    if (!samples || !frames || rate < 4000 || rate > 192000 || (channels != 1 && channels != 2))
        return NULL;
    PcmOutput *pcm = calloc(1, sizeof(*pcm));
    if (!pcm) return NULL;
    pcm->samples = samples;
    pcm->frames = frames;
    pcm->rate = rate;
    pcm->channels = channels;
    atomic_init(&pcm->command, muted ? MUTED : 0);
    atomic_init(&pcm->ready, 0);
#ifdef _WIN32
    pcm->startup = CreateThread(NULL, 0, start_audio, pcm, 0, NULL);
    if (pcm->startup) return pcm;
#else
    if (pthread_create(&pcm->startup, NULL, start_audio, pcm) == 0) return pcm;
#endif
    free(pcm);
    return NULL;
}

static void release_mapping(const void *samples, size_t size) {
#ifdef _WIN32
    (void)size;
    UnmapViewOfFile(samples);
#else
    munmap((void *)samples, size);
#endif
}

#ifdef _WIN32
EXPORT PcmOutput *tigr_pcm_open_file(const wchar_t *path, uint32_t frames, uint32_t rate, uint32_t channels, int muted) {
#else
EXPORT PcmOutput *tigr_pcm_open_file(const char *path, uint32_t frames, uint32_t rate, uint32_t channels, int muted) {
#endif
    size_t size = (size_t)frames * channels * sizeof(int16_t);
    if (!path || !frames || (channels != 1 && channels != 2) || size > 128u * 1024u * 1024u) return NULL;
    const uint8_t *samples = NULL;
#ifdef _WIN32
    HANDLE file = CreateFileW(path, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, FILE_FLAG_OPEN_REPARSE_POINT, NULL);
    if (file == INVALID_HANDLE_VALUE) return NULL;
    BY_HANDLE_FILE_INFORMATION info;
    if (GetFileType(file) == FILE_TYPE_DISK && GetFileInformationByHandle(file, &info) &&
        !(info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) && !info.nFileSizeHigh && info.nFileSizeLow == size) {
        HANDLE mapping = CreateFileMappingW(file, NULL, PAGE_READONLY, 0, 0, NULL);
        if (mapping) {
            samples = MapViewOfFile(mapping, FILE_MAP_READ, 0, 0, size);
            CloseHandle(mapping);
        }
    }
    CloseHandle(file);
#else
    int file = open(path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK);
    if (file < 0) return NULL;
    struct stat info;
    if (fstat(file, &info) == 0 && S_ISREG(info.st_mode) && info.st_size == (off_t)size) {
        void *mapping = mmap(NULL, size, PROT_READ, MAP_PRIVATE, file, 0);
        if (mapping != MAP_FAILED) samples = mapping;
    }
    close(file);
#endif
    if (!samples) return NULL;
    PcmOutput *pcm = tigr_pcm_open(samples, frames, rate, channels, muted);
    if (pcm) pcm->mapped_size = size;
    else release_mapping(samples, size);
    return pcm;
}

EXPORT void tigr_pcm_close(PcmOutput *pcm) {
    if (!pcm) return;
#ifdef _WIN32
    WaitForSingleObject(pcm->startup, INFINITE);
    CloseHandle(pcm->startup);
#else
    pthread_join(pcm->startup, NULL);
#endif
    if (atomic_load(&pcm->ready) == 1) ma_device_uninit(&pcm->device);
    if (pcm->mapped_size) release_mapping(pcm->samples, pcm->mapped_size);
    free(pcm);
}

EXPORT void tigr_pcm_control(PcmOutput *pcm, int action, int32_t seconds) {
    if (!pcm) return;
    uint64_t old = atomic_load(&pcm->command);
    uint64_t next;
    do {
        int64_t frame = (uint32_t)old;
        uint64_t flags = old & FLAGS;
        if (action == 0) {
            if (frame >= pcm->frames) {
                frame = 0;
                flags &= ~PAUSED;
            } else {
                flags ^= PAUSED;
            }
        } else if (action == 1) {
            flags ^= MUTED;
        } else if (action == 2 || action == 3) {
            frame += (int64_t)pcm->rate * (action == 2 ? -10 : 10);
        } else if (action == 4) {
            frame = (int64_t)seconds * pcm->rate;
        } else {
            return;
        }
        if (frame < 0) frame = 0;
        if (frame > pcm->frames) frame = pcm->frames;
        next = ((old + STAMP_STEP) & ~(CURSOR_MASK | FLAGS)) | flags | (uint32_t)frame;
    } while (!atomic_compare_exchange_weak(&pcm->command, &old, next));
}

EXPORT void tigr_pcm_poll(PcmOutput *pcm, int32_t state[5]) {
    int ready = atomic_load(&pcm->ready);
    uint64_t command = atomic_load(&pcm->command);
    uint32_t frame = (uint32_t)command;
    state[0] = ready != 1 ? ready : frame >= pcm->frames ? 2 : 1;
    state[1] = (command & PAUSED) != 0;
    state[2] = (command & MUTED) != 0;
    state[3] = frame / pcm->rate;
    state[4] = ((uint64_t)pcm->frames + pcm->rate - 1) / pcm->rate;
}
