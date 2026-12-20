#define _GNU_SOURCE
#include <fcntl.h>
#include <stdint.h>
#include <sys/stat.h>

enum metadata_field {
    CREATED, ACCESSED, CHANGED, ALLOCATED, LINKS, ATTRIBUTES, OWNER, GROUP
};

int tigr_file_metadata(const char *path, int64_t *out) {
    struct statx info;
    unsigned fields = 0;
    if (statx(AT_FDCWD, path, AT_SYMLINK_NOFOLLOW, STATX_BASIC_STATS | STATX_BTIME, &info) != 0 ||
        !(info.stx_mask & STATX_TYPE) || (!S_ISREG(info.stx_mode) && !S_ISDIR(info.stx_mode)))
        return 0;

    if (info.stx_mask & STATX_BTIME) {
        out[CREATED] = info.stx_btime.tv_sec;
        fields |= 1u << CREATED;
    }
    if (info.stx_mask & STATX_ATIME) {
        out[ACCESSED] = info.stx_atime.tv_sec;
        fields |= 1u << ACCESSED;
    }
    if (info.stx_mask & STATX_CTIME) {
        out[CHANGED] = info.stx_ctime.tv_sec;
        fields |= 1u << CHANGED;
    }
    if ((info.stx_mask & STATX_BLOCKS) && info.stx_blocks <= INT64_MAX / 512) {
        out[ALLOCATED] = (int64_t)info.stx_blocks * 512;
        fields |= 1u << ALLOCATED;
    }
    if (info.stx_mask & STATX_NLINK) {
        out[LINKS] = info.stx_nlink;
        fields |= 1u << LINKS;
    }
    if (info.stx_mask & STATX_UID) {
        out[OWNER] = info.stx_uid;
        fields |= 1u << OWNER;
    }
    if (info.stx_mask & STATX_GID) {
        out[GROUP] = info.stx_gid;
        fields |= 1u << GROUP;
    }
    return (int)fields;
}
