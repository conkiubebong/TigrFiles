/* Minimal GIO test double for the packaged file operation worker. */
#define _GNU_SOURCE
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

typedef struct {
    const char *name;
    struct stat metadata;
} Entry;

typedef struct {
    char *path;
    DIR *directory;
    Entry entry;
} Fixture;

void *g_file_new_for_path(const char *path) {
    Fixture *object = calloc(1, sizeof(*object));
    object->path = strdup(path);
    return object;
}

void g_object_unref(Fixture *object) {
    if (object->directory) closedir(object->directory);
    free(object->path);
    free(object);
}
unsigned g_io_error_quark(void) { return 1; }
void g_error_free(void *error) { free(error); }
int g_error_matches(const int *error, unsigned domain, int code) {
    return domain == 1 && *error == code;
}

int g_file_has_uri_scheme(const Fixture *file, const char *scheme) {
    return !strcmp(scheme, "mtp") && strstr(file->path, "/gvfs/mtp:") != NULL;
}

static int transfer(const Fixture *source, const Fixture *target, int **error) {
    const char *mode = getenv("TIGR_MTP_TEST_BEHAVIOR");
    int code = 0;
    if (mode && !strcmp(mode, "false-success")) return 1;
    if (mode && !strcmp(mode, "unsupported")) code = 15;
    if (mode && !strcmp(mode, "occupied-in-provider")) code = 2;
    if (!code && renameat2(AT_FDCWD, source->path, AT_FDCWD, target->path, RENAME_NOREPLACE) == 0) return 1;
    *error = malloc(sizeof(int));
    **error = code ? code : errno == EEXIST ? 2 : 0;
    return 0;
}

int g_file_move(const Fixture *source, const Fixture *target, int flags, void *cancel,
                void *progress, void *data, int **error) {
    if (flags != 16 || cancel || progress || data || getenv("TIGR_MTP_TEST_RENAME")) abort();
    return transfer(source, target, error);
}

int g_file_equal(const Fixture *first, const Fixture *second) {
    return !strcmp(first->path, second->path);
}

void *g_file_get_parent(const Fixture *file) {
    Fixture *directory = g_file_new_for_path(file->path);
    char *end = strrchr(directory->path, '/');
    if (!end) abort();
    *end = '\0';
    return directory;
}

void *g_file_set_display_name(const Fixture *source, const char *name, void *cancel, int **error) {
    if (cancel || !getenv("TIGR_MTP_TEST_RENAME") || !*name || strchr(name, '/')) abort();
    const char *mode = getenv("TIGR_MTP_TEST_BEHAVIOR");
    if (mode && !strcmp(mode, "require-preflight")) abort();
    Fixture *parent = g_file_get_parent(source);
    char *path = NULL;
    if (asprintf(&path, "%s/%s", parent->path, name) < 0) abort();
    Fixture *target = g_file_new_for_path(path);
    free(path);
    g_object_unref(parent);
    if (transfer(source, target, error)) {
        if (mode && !strcmp(mode, "wrong-result")) {
            g_object_unref(target);
            return g_file_new_for_path(source->path);
        }
        return target;
    }
    g_object_unref(target);
    return NULL;
}

void *g_file_enumerate_children(const Fixture *directory, const char *attributes,
                              int flags, void *cancel, void **error) {
    if (strcmp(attributes, "standard::name,standard::type,standard::size") || flags != 1 || cancel || error) abort();
    Fixture *reader = g_file_new_for_path(directory->path);
    reader->directory = opendir(directory->path);
    if (reader->directory) return reader;
    g_object_unref(reader);
    return NULL;
}

int g_file_enumerator_iterate(Fixture *reader, Entry **entry, void **child, void *cancel, void **error) {
    if (child || cancel || error) abort();
    struct dirent *next;
    do {
        errno = 0;
        next = readdir(reader->directory);
    } while (next && (!strcmp(next->d_name, ".") || !strcmp(next->d_name, "..")));
    *entry = NULL;
    if (!next) return errno == 0;
    if (fstatat(dirfd(reader->directory), next->d_name, &reader->entry.metadata, AT_SYMLINK_NOFOLLOW) != 0) return 0;
    reader->entry.name = next->d_name;
    *entry = &reader->entry;
    return 1;
}

const char *g_file_info_get_name(const Entry *entry) { return entry->name; }
int g_file_info_get_file_type(const Entry *entry) { return S_ISDIR(entry->metadata.st_mode) ? 2 : 1; }
int g_file_info_has_attribute(const Entry *entry, const char *attribute) {
    return entry && !strcmp(attribute, "standard::size");
}
int64_t g_file_info_get_size(const Entry *entry) { return entry->metadata.st_size; }
