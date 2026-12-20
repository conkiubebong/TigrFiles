/* Minimal GIO test double for the packaged --file-op-framed worker. */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

void *g_file_new_for_path(const char *path) { return strdup(path); }
void g_object_unref(void *object) { free(object); }
unsigned g_io_error_quark(void) { return 1; }
void g_error_free(void *error) { free(error); }
int g_error_matches(const int *error, unsigned domain, int code) {
    return domain == 1 && *error == code;
}

int g_file_has_uri_scheme(const char *file, const char *scheme) {
    return !strcmp(scheme, "mtp") && strstr(file, "/gvfs/mtp:") != NULL;
}

int g_file_move(const char *source, const char *target, int flags, void *cancel,
                void *progress, void *data, int **error) {
    if (flags != 16 || cancel || progress || data) abort();
    const char *mode = getenv("TIGR_MTP_TEST_BEHAVIOR");
    int code = 0;
    if (mode && !strcmp(mode, "false-success")) return 1;
    if (mode && !strcmp(mode, "unsupported")) code = 15;
    if (mode && !strcmp(mode, "occupied-in-provider")) code = 2;
    if (!code && renameat2(AT_FDCWD, source, AT_FDCWD, target, RENAME_NOREPLACE) == 0) return 1;
    *error = malloc(sizeof(int));
    **error = code ? code : errno == EEXIST ? 2 : 0;
    return 0;
}
