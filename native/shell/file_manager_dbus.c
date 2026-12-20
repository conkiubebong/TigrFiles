#include <gio/gio.h>

#define FILE_MANAGER "org.freedesktop.FileManager1"
#define OBJECT_PATH "/org/freedesktop/FileManager1"
#define REQUEST_LIMIT 32

typedef struct {
    GMainLoop *loop;
    GDBusNodeInfo *interface;
    const char *launcher;
    guint active;
    guint idle;
    int status;
} Service;

static const char introspection[] =
    "<node><interface name='" FILE_MANAGER "'>"
    "<method name='ShowFolders'><arg type='as' direction='in'/>"
    "<arg type='s' direction='in'/></method>"
    "<method name='ShowItems'><arg type='as' direction='in'/>"
    "<arg type='s' direction='in'/></method>"
    "<method name='ShowItemProperties'><arg type='as' direction='in'/>"
    "<arg type='s' direction='in'/></method>"
    "</interface></node>";

static gboolean stop_idle(gpointer data) {
    Service *service = data;
    service->idle = 0;
    g_main_loop_quit(service->loop);
    return G_SOURCE_REMOVE;
}

static void refresh_idle(Service *service) {
    if (service->idle) g_source_remove(service->idle);
    service->idle = service->active ? 0 : g_timeout_add_seconds(30, stop_idle, service);
}

static void child_closed(GPid pid, gint status, gpointer data) {
    Service *service = data;
    (void)status;
    g_spawn_close_pid(pid);
    --service->active;
    refresh_idle(service);
}

static char *local_path(const char *uri, gboolean directory_only) {
    g_autofree char *hostname = NULL;
    g_autofree char *path = g_filename_from_uri(uri, &hostname, NULL);
    if (!path || (hostname && *hostname && g_ascii_strcasecmp(hostname, "localhost")) ||
        !g_path_is_absolute(path) || !g_utf8_validate(path, -1, NULL))
        return NULL;
    if (!g_file_test(path, G_FILE_TEST_IS_DIR) &&
        (directory_only || !g_file_test(path, G_FILE_TEST_IS_REGULAR)))
        return NULL;
    return g_steal_pointer(&path);
}

static void open_paths(GDBusConnection *connection, const char *sender,
                       const char *object, const char *interface, const char *method,
                       GVariant *parameters, GDBusMethodInvocation *invocation, gpointer data) {
    Service *service = data;
    (void)connection;
    (void)sender;
    (void)object;
    (void)interface;
    g_auto(GStrv) uris = NULL;
    const char *startup = NULL;
    g_variant_get(parameters, "(^as&s)", &uris, &startup);
    guint count = g_strv_length(uris);
    if (count > REQUEST_LIMIT - service->active) {
        g_dbus_method_invocation_return_error_literal(invocation, G_DBUS_ERROR,
            G_DBUS_ERROR_LIMITS_EXCEEDED, "Too many file manager windows requested.");
        return;
    }
    gboolean folders = g_str_equal(method, "ShowFolders");
    const char *mode = folders ? "--show-folder" :
        g_str_equal(method, "ShowItems") ? "--select" : "--properties";
    g_autoptr(GPtrArray) paths = g_ptr_array_new_with_free_func(g_free);
    for (guint i = 0; i < count; ++i) {
        char *path = local_path(uris[i], folders);
        if (!path) {
            g_dbus_method_invocation_return_error_literal(invocation, G_DBUS_ERROR,
                G_DBUS_ERROR_INVALID_ARGS, "An existing local file or directory URI is required.");
            return;
        }
        g_ptr_array_add(paths, path);
    }
    g_auto(GStrv) env = g_get_environ();
    if (*startup) env = g_environ_setenv(env, "DESKTOP_STARTUP_ID", startup, TRUE);
    for (guint i = 0; i < count; ++i) {
        char *path = g_ptr_array_index(paths, i);
        char *args[5];
        guint at = 0;
        args[at++] = (char *)service->launcher;
        args[at++] = (char *)mode;
        args[at++] = "--";
        args[at++] = path;
        args[at] = NULL;
        GPid pid;
        g_autoptr(GError) error = NULL;
        if (!g_spawn_async(NULL, args, env, G_SPAWN_DO_NOT_REAP_CHILD, NULL, NULL, &pid, &error)) {
            g_dbus_method_invocation_return_gerror(invocation, error);
            return;
        }
        ++service->active;
        g_child_watch_add(pid, child_closed, service);
        refresh_idle(service);
    }
    g_dbus_method_invocation_return_value(invocation, NULL);
}

static const GDBusInterfaceVTable methods = { .method_call = open_paths };

static void register_object(GDBusConnection *connection, const char *name, gpointer data) {
    Service *service = data;
    (void)name;
    g_autoptr(GError) error = NULL;
    if (!g_dbus_connection_register_object(connection, OBJECT_PATH, service->interface->interfaces[0],
                                         &methods, service, NULL, &error)) {
        g_printerr("%s\n", error->message);
        service->status = 1;
        g_main_loop_quit(service->loop);
    }
}

static void name_lost(GDBusConnection *connection, const char *name, gpointer data) {
    Service *service = data;
    (void)connection;
    g_printerr("Unable to acquire %s on the session bus.\n", name);
    service->status = 1;
    g_main_loop_quit(service->loop);
}

int main(int argc, char **argv) {
    if (argc != 2 || !g_path_is_absolute(argv[1]) || !g_file_test(argv[1], G_FILE_TEST_IS_EXECUTABLE))
        return 2;
    g_autoptr(GDBusNodeInfo) interface = g_dbus_node_info_new_for_xml(introspection, NULL);
    if (!interface) return 1;
    g_autoptr(GMainLoop) loop = g_main_loop_new(NULL, FALSE);
    Service service = {.loop = loop, .interface = interface, .launcher = argv[1]};
    guint owner = g_bus_own_name(G_BUS_TYPE_SESSION, FILE_MANAGER, G_BUS_NAME_OWNER_FLAGS_DO_NOT_QUEUE,
                                register_object, NULL, name_lost, &service, NULL);
    refresh_idle(&service);
    g_main_loop_run(loop);
    if (service.idle) g_source_remove(service.idle);
    g_bus_unown_name(owner);
    return service.status;
}
