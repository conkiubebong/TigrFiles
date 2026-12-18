#define _POSIX_C_SOURCE 200809L
#include <fcntl.h>
#include <poll.h>
#include <stdint.h>
#include <unistd.h>

static int mount_watch = -1;

int tigr_volume_watch_start(uint64_t handle) {
    (void)handle;
    if (mount_watch >= 0) return 0;
    mount_watch = open("/proc/self/mounts", O_RDONLY | O_CLOEXEC);
    return mount_watch >= 0;
}

void tigr_volume_watch_stop(uint64_t handle) {
    (void)handle;
    if (mount_watch >= 0) close(mount_watch);
    mount_watch = -1;
}

int tigr_volume_watch_poll(uint64_t handle) {
    (void)handle;
    if (mount_watch < 0) return 0;
    struct pollfd watch = {mount_watch, POLLPRI, 0};
    return poll(&watch, 1, 0) > 0 && (watch.revents & (POLLPRI | POLLERR)) != 0;
}
