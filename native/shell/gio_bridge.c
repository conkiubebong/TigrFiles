#define _GNU_SOURCE
#include <dlfcn.h>
#include <fcntl.h>
#include <stdlib.h>
#include <stdio.h>
#include <unistd.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include <sys/stat.h>

/* GLib reads user-dirs.dirs using the desktop session's locale and XDG config. */
int tigr_user_place(int folder, char *output, int capacity) {
    static const int g_user_directory[] = {0, 1, 2, 3, 4, 7};
    if (folder < 0 || folder >= (int)(sizeof(g_user_directory) / sizeof(g_user_directory[0])))
        return 0;
    void *module = dlopen("libglib-2.0.so.0", RTLD_LAZY | RTLD_LOCAL);
    if (!module) return 0;
    const char *(*lookup)(int) = dlsym(module, "g_get_user_special_dir");
    const char *path = lookup ? lookup(g_user_directory[folder]) : NULL;
    size_t length = path && path[0] == '/' ? strnlen(path, (size_t)capacity) : 0;
    if (length && length < (size_t)capacity) memcpy(output, path, length);
    else length = 0;
    dlclose(module);
    return (int)length;
}

typedef void (*MtpProgress)(int64_t, int64_t, void *);
enum { MTP_DOWNLOAD, MTP_UPLOAD, MTP_DOWNLOAD_EMPTY };

static int verify_empty_mtp(void *module, void *file) {
    void *(*query)(void *, const char *, int, void *, void **) = dlsym(module, "g_file_query_info");
    int (*has_attribute)(void *, const char *) = dlsym(module, "g_file_info_has_attribute");
    int (*type)(void *) = dlsym(module, "g_file_info_get_file_type");
    int64_t (*size)(void *) = dlsym(module, "g_file_info_get_size");
    void (*unref)(void *) = dlsym(module, "g_object_unref");
    if (!query || !has_attribute || !type || !size || !unref) return 0;
    void *info = query(file, "standard::type,standard::size", 0, NULL, NULL);
    if (!info) return 0;
    /* An existing regular zero-length object has no content to read back. */
    int verified = type(info) == 1 && has_attribute(info, "standard::size") && size(info) == 0;
    unref(info);
    return verified;
}

static int equal_local_files(const char *first, const char *second) {
    FILE *source = fopen(first, "rb"), *copy = fopen(second, "rb");
    int equal = 0;
    if (source && copy) {
        unsigned char a[65536], b[65536];
        for (;;) {
            size_t count = fread(a, 1, sizeof(a), source);
            size_t other = fread(b, 1, sizeof(b), copy);
            if (count != other || memcmp(a, b, count) || ferror(source) || ferror(copy)) break;
            if (count < sizeof(a)) {
                equal = feof(source) && feof(copy);
                break;
            }
        }
    }
    if (source) fclose(source);
    if (copy) fclose(copy);
    return equal;
}

/* Use GVfs whole-object operations because FUSE reads and writes can truncate MTP data. */
int tigr_mtp_transfer(const char *source, const char *target, const char *readback, int operation) {
    void *module = dlopen("libgio-2.0.so.0", RTLD_NOW | RTLD_LOCAL);
    if (!module) return 0;
    void *(*new_file)(const char *) = dlsym(module, "g_file_new_for_path");
    int (*has_scheme)(void *, const char *) = dlsym(module, "g_file_has_uri_scheme");
    int (*is_native)(void *) = dlsym(module, "g_file_is_native");
    int (*copy)(void *, void *, int, void *, MtpProgress, void *, void **) = dlsym(module, "g_file_copy");
    int (*mkdir)(void *, void *, void **) = dlsym(module, "g_file_make_directory");
    unsigned (*error_domain)(void) = dlsym(module, "g_io_error_quark");
    int (*matches)(const void *, unsigned, int) = dlsym(module, "g_error_matches");
    void (*free_error)(void *) = dlsym(module, "g_error_free");
    void (*unref)(void *) = dlsym(module, "g_object_unref");
    if (!new_file || !has_scheme || !is_native || !copy || !mkdir ||
        !error_domain || !matches || !free_error || !unref) {
        dlclose(module);
        return 0;
    }
    void *input = *source ? new_file(source) : NULL, *output = new_file(target);
    void *error = NULL;
    int result = 0;
    if ((operation == MTP_DOWNLOAD || operation == MTP_DOWNLOAD_EMPTY) &&
        input && has_scheme(input, "mtp") && is_native(output)) {
        if (operation == MTP_DOWNLOAD_EMPTY && verify_empty_mtp(module, input)) {
            int fd = open(target, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC, 0666);
            result = fd >= 0 && close(fd) == 0;
        } else {
            result = copy(input, output, 0, NULL, NULL, NULL, NULL);
        }
    } else if (operation == MTP_UPLOAD && has_scheme(output, "mtp")) {
        if (!input) {
            result = mkdir(output, NULL, &error);
        } else if (is_native(input) && *readback && copy(input, output, 0, NULL, NULL, NULL, &error)) {
            struct stat info;
            int verified = 0;
            if (stat(source, &info) == 0 && S_ISREG(info.st_mode) && info.st_size == 0) {
                verified = verify_empty_mtp(module, output);
            } else {
                void *verify = new_file(readback);
                verified = is_native(verify) && copy(output, verify, 0, NULL, NULL, NULL, NULL) &&
                           equal_local_files(source, readback);
                unref(verify);
            }
            result = verified ? 1 : -3;
        }
        /* G_IO_ERROR_EXISTS. The copy never sets G_FILE_COPY_OVERWRITE. */
        if (error && matches(error, error_domain(), 2)) result = -2;
    }
    if (error) free_error(error);
    unref(output);
    if (input) unref(input);
    /* GIO types and registered GVfs backends remain active until the worker exits. */
    return result;
}

/* Enumerate the parent to check current names and detect ambiguous device entries. */
static int mtp_moved_item(void *module, void *file, const char *name, int64_t expected_size) {
    void *(*parent)(void *) = dlsym(module, "g_file_get_parent");
    void *(*enumerate)(void *, const char *, int, void *, void **) = dlsym(module, "g_file_enumerate_children");
    int (*iterate)(void *, void **, void **, void *, void **) = dlsym(module, "g_file_enumerator_iterate");
    const char *(*entry_name)(void *) = dlsym(module, "g_file_info_get_name");
    int (*type)(void *) = dlsym(module, "g_file_info_get_file_type");
    int (*has_attribute)(void *, const char *) = dlsym(module, "g_file_info_has_attribute");
    int64_t (*size)(void *) = dlsym(module, "g_file_info_get_size");
    void (*unref)(void *) = dlsym(module, "g_object_unref");
    if (!parent || !enumerate || !iterate || !entry_name || !type || !has_attribute || !size || !unref) return -1;
    void *directory = parent(file);
    if (!directory) return -1;
    void *entries = enumerate(directory, "standard::name,standard::type,standard::size", 1, NULL, NULL);
    unref(directory);
    if (!entries) return -1;
    int found = 0;
    for (;;) {
        void *info = NULL;
        if (!iterate(entries, &info, NULL, NULL, NULL)) {
            found = -1;
            break;
        }
        if (!info) break;
        const char *candidate = entry_name(info);
        if (candidate && !strcmp(candidate, name)) {
            int kind = type(info);
            int matches = expected_size < 0 ? kind == 2 :
                          kind == 1 && has_attribute(info, "standard::size") && size(info) == expected_size;
            found = !found && matches ? 1 : 2;
        }
    }
    unref(entries);
    return found;
}

/* Use the provider's MoveObject operation and preserve the destination on collisions. */
int tigr_mtp_move(const char *source, const char *target, int64_t expected_size) {
    void *module = dlopen("libgio-2.0.so.0", RTLD_NOW | RTLD_LOCAL);
    if (!module) return 0;
    void *(*new_file)(const char *) = dlsym(module, "g_file_new_for_path");
    int (*has_scheme)(void *, const char *) = dlsym(module, "g_file_has_uri_scheme");
    int (*move)(void *, void *, int, void *, MtpProgress, void *, void **) = dlsym(module, "g_file_move");
    unsigned (*error_domain)(void) = dlsym(module, "g_io_error_quark");
    int (*matches)(const void *, unsigned, int) = dlsym(module, "g_error_matches");
    void (*free_error)(void *) = dlsym(module, "g_error_free");
    void (*unref)(void *) = dlsym(module, "g_object_unref");
    if (!new_file || !has_scheme || !move || !error_domain || !matches || !free_error || !unref) {
        dlclose(module);
        return 0;
    }
    enum { EXISTS = 2, NOT_SUPPORTED = 15, NO_FALLBACK_FOR_MOVE = 1 << 4 };
    void *input = new_file(source), *output = new_file(target);
    void *error = NULL;
    int result = 0;
    if (has_scheme(input, "mtp") && has_scheme(output, "mtp")) {
        result = move(input, output, NO_FALLBACK_FOR_MOVE, NULL, NULL, NULL, &error);
        if (error && matches(error, error_domain(), EXISTS)) result = -2;
        else if (error && matches(error, error_domain(), NOT_SUPPORTED)) result = -3;
        if (result == 1) {
            const char *name = strrchr(source, '/');
            if (!name || mtp_moved_item(module, input, name + 1, expected_size) != 0 ||
                mtp_moved_item(module, output, name + 1, expected_size) != 1) result = -4;
        }
    }
    if (error) free_error(error);
    unref(output);
    unref(input);
    return result;
}

/* A display-name change updates the selected MTP object's filename property. */
int tigr_mtp_rename(const char *source, const char *target, int64_t expected_size) {
    const char *old_leaf = strrchr(source, '/'), *new_leaf = strrchr(target, '/');
    if (!old_leaf || !new_leaf || old_leaf - source != new_leaf - target ||
        strncmp(source, target, (size_t)(old_leaf - source)) || !old_leaf[1] || !new_leaf[1] ||
        !strcmp(old_leaf, new_leaf) || !strcmp(new_leaf, "/.") || !strcmp(new_leaf, "/..")) return 0;

    void *module = dlopen("libgio-2.0.so.0", RTLD_NOW | RTLD_LOCAL);
    if (!module) return 0;
    void *(*new_file)(const char *) = dlsym(module, "g_file_new_for_path");
    int (*has_scheme)(void *, const char *) = dlsym(module, "g_file_has_uri_scheme");
    void *(*rename)(void *, const char *, void *, void **) = dlsym(module, "g_file_set_display_name");
    int (*equal)(void *, void *) = dlsym(module, "g_file_equal");
    unsigned (*error_domain)(void) = dlsym(module, "g_io_error_quark");
    int (*matches)(const void *, unsigned, int) = dlsym(module, "g_error_matches");
    void (*free_error)(void *) = dlsym(module, "g_error_free");
    void (*unref)(void *) = dlsym(module, "g_object_unref");
    if (!new_file || !has_scheme || !rename || !equal || !error_domain || !matches || !free_error || !unref) {
        dlclose(module);
        return 0;
    }

    enum { EXISTS = 2, NOT_SUPPORTED = 15 };
    void *input = new_file(source), *output = new_file(target);
    void *error = NULL, *renamed = NULL;
    int result = 0;
    if (has_scheme(input, "mtp") && has_scheme(output, "mtp") &&
        mtp_moved_item(module, input, old_leaf + 1, expected_size) == 1) {
        int occupied = mtp_moved_item(module, output, new_leaf + 1, expected_size);
        if (occupied > 0) result = -2;
        if (occupied == 0) {
            renamed = rename(input, new_leaf + 1, NULL, &error);
            int old_state = mtp_moved_item(module, input, old_leaf + 1, expected_size);
            int new_state = mtp_moved_item(module, output, new_leaf + 1, expected_size);
            if (renamed) result = equal(renamed, output) && old_state == 0 && new_state == 1 ? 1 : -4;
            else if (old_state != 1 || new_state < 0) result = -4;
            else if (error && matches(error, error_domain(), EXISTS)) result = -2;
            else if (new_state != 0) result = -4;
            else if (error && matches(error, error_domain(), NOT_SUPPORTED)) result = -3;
        }
    }
    if (renamed) unref(renamed);
    if (error) free_error(error);
    unref(output);
    unref(input);
    return result;
}

/* Public GIO/GLib ABI types used while loading the installed desktop service. */
typedef struct List {
    void *data;
    struct List *next;
    struct List *prev;
} List;

typedef struct {
    void *(*file_new)(const char *);
    void *(*file_info)(void *, const char *, int, void *, void *);
    void *(*default_handler)(void *, void *, void *);
    const char *(*content_type)(void *);
    List *(*apps_for_type)(const char *);
    List *(*all_apps)(void);
    const char *(*app_id)(void *);
    const char *(*app_name)(void *);
    int (*should_show)(void *);
    int (*launch)(void *, List *, void *, void *);
    int (*trash)(void *, void *, void *);
    void *(*uri_handler)(const char *);
    void *(*type_handler)(const char *, int);
    void *(*file_uri)(const char *);
    void *(*get_bus)(int, void *, void *);
    int (*flush)(void *, void *, void *);
    void (*unref)(void *);
    void (*free_list)(List *, void (*)(void *));
} Gio;

static int load_api(Gio *api, void *module) {
#define LOAD(member, name) do {                          \
    api->member = (__typeof__(api->member))dlsym(module, name); \
    if (!api->member) return 0;                           \
} while (0)
    LOAD(file_new, "g_file_new_for_path");
    LOAD(file_info, "g_file_query_info");
    LOAD(default_handler, "g_file_query_default_handler");
    LOAD(content_type, "g_file_info_get_content_type");
    LOAD(apps_for_type, "g_app_info_get_all_for_type");
    LOAD(all_apps, "g_app_info_get_all");
    LOAD(app_id, "g_app_info_get_id");
    LOAD(app_name, "g_app_info_get_display_name");
    LOAD(should_show, "g_app_info_should_show");
    LOAD(launch, "g_app_info_launch");
    LOAD(trash, "g_file_trash");
    LOAD(uri_handler, "g_app_info_get_default_for_uri_scheme");
    LOAD(type_handler, "g_app_info_get_default_for_type");
    LOAD(file_uri, "g_file_new_for_uri");
    LOAD(get_bus, "g_bus_get_sync");
    LOAD(flush, "g_dbus_connection_flush_sync");
    LOAD(unref, "g_object_unref");
    LOAD(free_list, "g_list_free_full");
#undef LOAD
    return 1;
}

static List *handlers(Gio *api, void *file) {
    void *info = api->file_info(file, "standard::content-type", 0, NULL, NULL);
    if (!info) return NULL;
    const char *type = api->content_type(info);
    List *apps = type ? api->apps_for_type(type) : NULL;
    api->unref(info);
    return apps;
}

static int list_apps(Gio *api, List *apps, char *buffer, size_t capacity, unsigned limit) {
    size_t used = 0;
    unsigned count = 0;
    for (List *node = apps; node && count < limit; node = node->next) {
        if (!api->should_show(node->data)) continue;
        const char *id = api->app_id(node->data);
        const char *name = api->app_name(node->data);
        if (!id || !name) continue;
        size_t id_size = strlen(id) + 1;
        size_t name_size = strlen(name) + 1;
        if (id_size > 512 || name_size > 512) continue;
        if (id_size + name_size > capacity - used) break;
        memcpy(buffer + used, id, id_size);
        memcpy(buffer + used + id_size, name, name_size);
        used += id_size + name_size;
        ++count;
    }
    return (int)used;
}

static int launch_without_pipes(Gio *api, void *app, List *files) {
    int stdout_copy = fcntl(STDOUT_FILENO, F_DUPFD_CLOEXEC, 3);
    int stderr_copy = fcntl(STDERR_FILENO, F_DUPFD_CLOEXEC, 3);
    int sink = open("/dev/null", O_WRONLY | O_CLOEXEC);
    int accepted = 0;
    if (stdout_copy >= 0 && stderr_copy >= 0 && sink >= 0 &&
        dup2(sink, STDOUT_FILENO) >= 0 && dup2(sink, STDERR_FILENO) >= 0) {
        accepted = api->launch(app, files, NULL, NULL);
        if (accepted && getenv("DBUS_SESSION_BUS_ADDRESS")) {
            /* Send queued D-Bus activation before the short-lived worker exits. */
            void *bus = api->get_bus(2, NULL, NULL);
            if (bus) {
                api->flush(bus, NULL, NULL);
                api->unref(bus);
            }
        }
    }
    if (stdout_copy >= 0) {
        dup2(stdout_copy, STDOUT_FILENO);
        close(stdout_copy);
    }
    if (stderr_copy >= 0) {
        dup2(stderr_copy, STDERR_FILENO);
        close(stderr_copy);
    }
    if (sink >= 0) close(sink);
    return accepted;
}

static int open_app(Gio *api, void *file, List *apps, const char *requested) {
    void *app = NULL;
    int owned = requested[0] == 0;
    if (owned) {
        app = api->default_handler(file, NULL, NULL);
    } else {
        for (List *node = apps; node; node = node->next) {
            const char *id = api->app_id(node->data);
            if (id && strcmp(id, requested) == 0) {
                app = node->data;
                break;
            }
        }
    }
    if (!app) return -2;
    List files = {file, NULL, NULL};
    int accepted = launch_without_pipes(api, app, &files);
    if (owned) api->unref(app);
    return accepted ? 1 : -3;
}

/* A bundled bridge keeps GIO optional for CLI and non-desktop use. */
__attribute__((visibility("default")))
int tigr_gio_associations(const char *path, int list, const char *requested,
                          char *buffer, int capacity) {
    if (!path || !requested || capacity < 0 || (list && !buffer)) return -3;
    void *module = dlopen("libgio-2.0.so.0", RTLD_NOW | RTLD_LOCAL);
    Gio api;
    if (!module || !load_api(&api, module)) return -1;
    void *file = api.file_new(path);
    if (!file) return -3;
    List *apps = (list || requested[0]) ? handlers(&api, file) : NULL;
    int result = list ? list_apps(&api, apps, buffer, (size_t)capacity, 64)
                      : open_app(&api, file, apps, requested);
    api.free_list(apps, api.unref);
    api.unref(file);
    /* GIO may have live worker threads. The short-lived process owns dlopen. */
    return result;
}

/* Read or activate a visible XDG application as registered by GIO. */
__attribute__((visibility("default")))
int tigr_gio_apps(const char *wanted, char *buffer, int capacity) {
    if (!wanted || capacity < 0 || (!wanted[0] && !buffer)) return -3;
    void *module = dlopen("libgio-2.0.so.0", RTLD_NOW | RTLD_LOCAL);
    Gio api;
    if (!module || !load_api(&api, module)) return -1;
    List *apps = api.all_apps();
    int result = -2;
    if (!wanted[0]) {
        result = list_apps(&api, apps, buffer, (size_t)capacity, 1024);
    } else {
        for (List *node = apps; node; node = node->next) {
            const char *id = api.app_id(node->data);
            if (id && strcmp(id, wanted) == 0 && api.should_show(node->data)) {
                result = launch_without_pipes(&api, node->data, NULL) ? 1 : -3;
                break;
            }
        }
    }
    api.free_list(apps, api.unref);
    return result;
}

/* Move through GIO's Trash implementation and open its virtual location. */
__attribute__((visibility("default")))
int tigr_gio_trash(const char *path) {
    void *module = dlopen("libgio-2.0.so.0", RTLD_NOW | RTLD_LOCAL);
    Gio api;
    if (!module || !load_api(&api, module)) return -1;
    if (!path) {
        void *app = api.uri_handler("trash");
        if (!app) app = api.type_handler("inode/directory", 1);
        if (!app) return -2;
        void *file = api.file_uri("trash:///");
        List files = {file, NULL, NULL};
        int result = file && launch_without_pipes(&api, app, &files);
        if (file) api.unref(file);
        api.unref(app);
        return result ? 1 : -2;
    }
    void *file = api.file_new(path);
    if (!file) return -2;
    int result = api.trash(file, NULL, NULL);
    api.unref(file);
    return result ? 1 : -2;
}

/* Publish the reply before ending the helper without waiting for GIO threads. */
__attribute__((visibility("default"), noreturn))
void tigr_shell_worker_exit(void) {
    fflush(NULL);
    _exit(0);
}
