#define _POSIX_C_SOURCE 200809L
#include <dlfcn.h>
#include <errno.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

typedef struct {
    void *(*new_uri)(const char *);
    void *(*enumerate)(void *, const char *, int, void *, void **);
    void *(*next_info)(void *, void *, void **);
    void *(*child)(void *, void *);
    const char *(*display_name)(void *);
    const char *(*string_attr)(void *, const char *);
    unsigned (*file_type)(void *);
    char *(*uri)(void *);
    char *(*path)(void *);
    void *(*loop_new)(void *, int);
    void (*loop_run)(void *);
    void (*loop_quit)(void *);
    void (*loop_unref)(void *);
    void *(*operation_new)(void);
    void (*anonymous)(void *, int);
    void (*username)(void *, const char *);
    void (*password)(void *, const char *);
    void (*domain)(void *, const char *);
    void (*reply)(void *, int);
    unsigned long (*connect)(void *, const char *, void (*)(void), void *, void *, unsigned);
    void (*mount)(void *, int, void *, void *, void (*)(void *, void *, void *), void *);
    int (*mount_finish)(void *, void *, void **);
    void (*unref)(void *);
    void (*free)(void *);
    void (*free_error)(void *);
    uint32_t (*io_error)(void);
    int (*error_matches)(const void *, uint32_t, int);
} NetworkGio;

/* Use the installed GIO and its desktop session instead of linking a second VFS. */
static int load_network(NetworkGio *api, void *module) {
#define LOAD(member, symbol) do { api->member = dlsym(module, symbol); if (!api->member) return 0; } while (0)
    LOAD(new_uri, "g_file_new_for_uri");
    LOAD(enumerate, "g_file_enumerate_children");
    LOAD(next_info, "g_file_enumerator_next_file");
    LOAD(child, "g_file_enumerator_get_child");
    LOAD(display_name, "g_file_info_get_display_name");
    LOAD(string_attr, "g_file_info_get_attribute_string");
    LOAD(file_type, "g_file_info_get_file_type");
    LOAD(uri, "g_file_get_uri");
    LOAD(path, "g_file_get_path");
    LOAD(loop_new, "g_main_loop_new");
    LOAD(loop_run, "g_main_loop_run");
    LOAD(loop_quit, "g_main_loop_quit");
    LOAD(loop_unref, "g_main_loop_unref");
    LOAD(operation_new, "g_mount_operation_new");
    LOAD(anonymous, "g_mount_operation_set_anonymous");
    LOAD(username, "g_mount_operation_set_username");
    LOAD(password, "g_mount_operation_set_password");
    LOAD(domain, "g_mount_operation_set_domain");
    LOAD(reply, "g_mount_operation_reply");
    LOAD(connect, "g_signal_connect_data");
    LOAD(mount, "g_file_mount_enclosing_volume");
    LOAD(mount_finish, "g_file_mount_enclosing_volume_finish");
    LOAD(unref, "g_object_unref");
    LOAD(free, "g_free");
    LOAD(free_error, "g_error_free");
    LOAD(io_error, "g_io_error_quark");
    LOAD(error_matches, "g_error_matches");
#undef LOAD
    return 1;
}

enum {
    G_FILE_TYPE_DIRECTORY = 2, G_FILE_TYPE_SHORTCUT = 5, G_FILE_TYPE_MOUNTABLE = 6,
    G_IO_ERROR_NOT_MOUNTED = 16, G_IO_ERROR_ALREADY_MOUNTED = 17,
    G_ASK_PASSWORD_ANONYMOUS_SUPPORTED = 1 << 4,
    G_MOUNT_OPERATION_HANDLED = 0, G_MOUNT_OPERATION_ABORTED = 1
};

typedef struct {
    const char *user, *password, *domain;
} Credentials;

typedef struct {
    NetworkGio *api;
    void *loop;
    const Credentials *credentials;
    int mounted, prompted;
} MountRequest;

static void ask_password(void *operation, const char *message, const char *user,
                         const char *domain, unsigned flags, void *data) {
    (void)message;
    (void)user;
    MountRequest *request = data;
    NetworkGio *api = request->api;
    if (request->prompted++) {
        api->reply(operation, G_MOUNT_OPERATION_ABORTED);
    } else if (request->credentials) {
        const Credentials *auth = request->credentials;
        api->username(operation, auth->user);
        api->password(operation, auth->password);
        if (*auth->domain || domain) api->domain(operation, *auth->domain ? auth->domain : domain);
        api->reply(operation, G_MOUNT_OPERATION_HANDLED);
    } else if (flags & G_ASK_PASSWORD_ANONYMOUS_SUPPORTED) {
        api->anonymous(operation, 1);
        api->reply(operation, G_MOUNT_OPERATION_HANDLED);
    } else {
        api->reply(operation, G_MOUNT_OPERATION_ABORTED);
    }
}

static void mounted(void *file, void *result, void *data) {
    MountRequest *request = data;
    NetworkGio *api = request->api;
    void *error = NULL;
    request->mounted = api->mount_finish(file, result, &error) ||
        (error && api->error_matches(error, api->io_error(), G_IO_ERROR_ALREADY_MOUNTED));
    if (error) api->free_error(error);
    api->loop_quit(request->loop);
}

/* The parent bounds the lifetime of this process, including any stalled mount. */
static int mount_smb(NetworkGio *api, void *file, const Credentials *credentials) {
    MountRequest request = {api, api->loop_new(NULL, 0), credentials, 0, 0};
    void *operation = api->operation_new();
    api->connect(operation, "ask-password", (void (*)(void))ask_password, &request, NULL, 0);
    api->mount(file, 0, operation, NULL, mounted, &request);
    api->loop_run(request.loop);
    api->unref(operation);
    api->loop_unref(request.loop);
    return request.mounted;
}

static int append_entry(char *buffer, int capacity, int used, const char *name, const char *uri) {
    if (!name || !*name || !uri || strncmp(uri, "smb://", 6) || !uri[6] || uri[6] == '/') return used;
    size_t a = strnlen(name, 1024) + 1;
    size_t b = strnlen(uri, 4096) + 1;
    if (a > 1024 || b > 4096) return used;
    if (a + b > (size_t)(capacity - used)) return -2;
    memcpy(buffer + used, name, a);
    memcpy(buffer + used + a, uri, b);
    return used + (int)(a + b);
}

static int read_network(NetworkGio *api, void *file, int discover, char *buffer, int capacity,
                        const Credentials *credentials) {
    const char *attributes = "standard::name,standard::display-name,standard::target-uri,standard::type";
    void *error = NULL;
    void *entries = api->enumerate(file, attributes, 0, NULL, &error);
    if (!entries && !discover && error && api->error_matches(error, api->io_error(), G_IO_ERROR_NOT_MOUNTED)) {
        api->free_error(error);
        error = NULL;
        if (mount_smb(api, file, credentials)) entries = api->enumerate(file, attributes, 0, NULL, &error);
    }
    if (error) {
        api->free_error(error);
        error = NULL;
    }
    if (!entries) return -1;
    int used = 0;
    for (unsigned i = 0; i < 256 && used >= 0; ++i) {
        void *info = api->next_info(entries, NULL, &error);
        if (!info) break;
        unsigned type = api->file_type(info);
        if (discover || type == G_FILE_TYPE_DIRECTORY || type == G_FILE_TYPE_SHORTCUT || type == G_FILE_TYPE_MOUNTABLE) {
            const char *target = api->string_attr(info, "standard::target-uri");
            char *uri = NULL;
            if (!discover && (!target || !*target)) {
                void *child = api->child(entries, info);
                if (child) {
                    uri = api->uri(child);
                    api->unref(child);
                }
                target = uri;
            }
            used = append_entry(buffer, capacity, used, api->display_name(info), target);
            api->free(uri);
        }
        api->unref(info);
    }
    if (error) {
        api->free_error(error);
        used = -1;
    }
    api->unref(entries);
    return used;
}

static int read_credentials(char *buffer, size_t limit, Credentials *auth) {
    size_t used = 0;
    while (used < limit) {
        ssize_t received = read(STDIN_FILENO, buffer + used, limit - used);
        if (received < 0 && errno == EINTR) continue;
        if (received < 0) return 0;
        if (!received) break;
        used += (size_t)received;
    }
    if (!used || used == limit || !*buffer || buffer[used - 1]) return 0;
    const char *end = buffer + used;
    auth->user = buffer;
    auth->domain = buffer + strlen(buffer) + 1;
    if (auth->domain >= end) return 0;
    auth->password = auth->domain + strlen(auth->domain) + 1;
    return auth->password < end && auth->password + strlen(auth->password) + 1 == end;
}

int tigr_network_request(const char *uri, int open, int authenticate, char *output, int capacity) {
    if (!uri || !output || capacity < 16) return -1;
    const int discover = !strcmp(uri, "network:///");
    if (!discover && strncmp(uri, "smb://", 6)) return -1;
    void *module = dlopen("libgio-2.0.so.0", RTLD_NOW | RTLD_LOCAL);
    NetworkGio api;
    if (!module) return -3;
    if (!load_network(&api, module)) {
        dlclose(module);
        return -3;
    }
    char secret[4096];
    Credentials auth;
    if (authenticate && !read_credentials(secret, sizeof(secret), &auth)) return -1;
    const Credentials *credentials = authenticate ? &auth : NULL;
    void *file = api.new_uri(uri);
    int reply = -1;
    if (!open) {
        reply = read_network(&api, file, discover, output, capacity, credentials);
    } else if (!discover) {
        char *path = api.path(file);
        if (!path && mount_smb(&api, file, credentials)) {
            /* The FUSE bridge may register the newly mounted share shortly after GIO. */
            for (unsigned i = 0; i < 20 && !path; ++i) {
                const struct timespec gap = {0, 50000000};
                nanosleep(&gap, NULL);
                path = api.path(file);
            }
        }
        if (path) {
            size_t length = strnlen(path, (size_t)capacity);
            if (length < (size_t)capacity && path[0] == '/') {
                memcpy(output, path, length);
                reply = (int)length;
            }
        }
        api.free(path);
    }
    api.unref(file);
    /* GIO owns background threads. The shell worker exits after writing its reply. */
    return reply;
}
