#define _POSIX_C_SOURCE 200809L
#include <dlfcn.h>
#include <string.h>
#include <time.h>

typedef struct VolumeList {
    void *data;
    struct VolumeList *next, *previous;
} VolumeList;

typedef struct {
    void *(*monitor_get)(void);
    VolumeList *(*volumes)(void *);
    void *(*activation_root)(void *);
    char *(*uri)(void *);
    char *(*volume_name)(void *);
    void *(*get_mount)(void *);
    void *(*mount_root)(void *);
    char *(*path)(void *);
    void (*volume_mount)(void *, int, void *, void *, void (*)(void *, void *, void *), void *);
    int (*mount_finish)(void *, void *, void **);
    void *(*loop_new)(void *, int);
    void (*loop_run)(void *);
    void (*loop_quit)(void *);
    void (*loop_unref)(void *);
    int (*iterate)(void *, int);
    void (*unref)(void *);
    void (*free)(void *);
    void (*free_error)(void *);
    void (*free_list)(VolumeList *, void (*)(void *));
} PortableGio;

static int load_portable(PortableGio *api, void *module) {
#define LOAD(member, symbol) do { api->member = dlsym(module, symbol); if (!api->member) return 0; } while (0)
    LOAD(monitor_get, "g_volume_monitor_get");
    LOAD(volumes, "g_volume_monitor_get_volumes");
    LOAD(activation_root, "g_volume_get_activation_root");
    LOAD(uri, "g_file_get_uri");
    LOAD(volume_name, "g_volume_get_name");
    LOAD(get_mount, "g_volume_get_mount");
    LOAD(mount_root, "g_mount_get_root");
    LOAD(path, "g_file_get_path");
    LOAD(volume_mount, "g_volume_mount");
    LOAD(mount_finish, "g_volume_mount_finish");
    LOAD(loop_new, "g_main_loop_new");
    LOAD(loop_run, "g_main_loop_run");
    LOAD(loop_quit, "g_main_loop_quit");
    LOAD(loop_unref, "g_main_loop_unref");
    LOAD(iterate, "g_main_context_iteration");
    LOAD(unref, "g_object_unref");
    LOAD(free, "g_free");
    LOAD(free_error, "g_error_free");
    LOAD(free_list, "g_list_free_full");
#undef LOAD
    return 1;
}

typedef struct {
    PortableGio *api;
    void *loop;
    int succeeded;
} VolumeOpen;

static void finish_volume(void *volume, void *result, void *data) {
    VolumeOpen *request = data;
    void *error = NULL;
    request->succeeded = request->api->mount_finish(volume, result, &error);
    if (error) request->api->free_error(error);
    request->api->loop_quit(request->loop);
}

static int mount_path(PortableGio *api, void *volume, char *out, int capacity) {
    void *mount = api->get_mount(volume);
    if (!mount) {
        VolumeOpen request = {api, api->loop_new(NULL, 0), 0};
        api->volume_mount(volume, 0, NULL, NULL, finish_volume, &request);
        api->loop_run(request.loop);
        api->loop_unref(request.loop);
        if (request.succeeded) mount = api->get_mount(volume);
    }
    if (!mount) return -1;
    void *root = api->mount_root(mount);
    char *path = NULL;
    if (root) {
        for (int i = 0; i < 20 && !path; ++i) {
            path = api->path(root);
            if (!path) {
                const struct timespec delay = {0, 50000000};
                nanosleep(&delay, NULL);
            }
        }
        api->unref(root);
    }
    int length = -1;
    if (path && path[0] == '/') {
        size_t size = strnlen(path, (size_t)capacity);
        if (size < (size_t)capacity) {
            memcpy(out, path, size);
            length = (int)size;
        }
    }
    api->free(path);
    api->unref(mount);
    return length;
}

static int append_volume(char *out, int capacity, int used, const char *id, const char *name) {
    if (!name || !*name) name = "Portable device";
    const char *fields[] = {"device", id, name, ""};
    size_t total = 0;
    for (int i = 0; i < 4; ++i) {
        size_t length = strnlen(fields[i], 4096);
        if (length == 4096) return used;
        total += length + 1;
    }
    if (total > (size_t)(capacity - used)) return -2;
    for (int i = 0; i < 4; ++i) {
        size_t length = strlen(fields[i]) + 1;
        memcpy(out + used, fields[i], length);
        used += (int)length;
    }
    return used;
}

int tigr_portable_linux(const char *wanted, char *out, int capacity) {
    if (!wanted || !out || capacity < 16 || (*wanted && strncmp(wanted, "mtp://", 6))) return -1;
    void *module = dlopen("libgio-2.0.so.0", RTLD_NOW | RTLD_LOCAL);
    PortableGio api;
    if (!module) return -3;
    if (!load_portable(&api, module)) {
        dlclose(module);
        return -3;
    }
    void *monitor = api.monitor_get();
    if (!monitor) return -3;
    for (int i = 0; i < 32 && api.iterate(NULL, 0); ++i) {}
    VolumeList *volumes = api.volumes(monitor);
    int result = *wanted ? -1 : 0;
    for (VolumeList *node = volumes; node; node = node->next) {
        void *root = api.activation_root(node->data);
        if (!root) continue;
        char *id = api.uri(root);
        api.unref(root);
        if (id && !strncmp(id, "mtp://", 6)) {
            if (!*wanted) {
                char *name = api.volume_name(node->data);
                result = append_volume(out, capacity, result, id, name);
                api.free(name);
            } else if (!strcmp(id, wanted)) {
                result = mount_path(&api, node->data, out, capacity);
                api.free(id);
                break;
            }
        }
        api.free(id);
        if (result == -2) break;
    }
    api.free_list(volumes, api.unref);
    api.unref(monitor);
    /* The shell worker exits with the loaded GIO module after replying. */
    return result;
}
