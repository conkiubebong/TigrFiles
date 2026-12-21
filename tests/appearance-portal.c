#include <gio/gio.h>
#include <stdlib.h>

static const char xml[] =
    "<node><interface name='org.freedesktop.portal.Settings'>"
    "<method name='Read'><arg type='s' direction='in'/>"
    "<arg type='s' direction='in'/><arg type='v' direction='out'/>"
    "</method></interface></node>";

static void read_setting(GDBusConnection *connection, const char *sender,
    const char *object, const char *interface, const char *method, GVariant *parameters,
    GDBusMethodInvocation *reply, gpointer fixture) {
    (void)connection;
    (void)sender;
    (void)object;
    (void)interface;
    (void)method;
    const char *group, *key;
    g_variant_get(parameters, "(&s&s)", &group, &key);
    char *text = NULL;
    if (!g_str_equal(group, "org.freedesktop.appearance") ||
        !g_file_get_contents(fixture, &text, NULL, NULL)) {
        g_dbus_method_invocation_return_error_literal(reply, G_IO_ERROR, G_IO_ERROR_NOT_FOUND, "No test setting");
        return;
    }
    unsigned flags = (unsigned)strtoul(text, NULL, 10);
    g_free(text);
    guint32 value = 0;
    if (g_str_equal(key, "color-scheme")) value = flags & 1 ? 1 : 2;
    else if (g_str_equal(key, "reduced-motion")) value = (flags & 2) != 0;
    g_dbus_method_invocation_return_value(reply,
        g_variant_new("(v)", g_variant_new_variant(g_variant_new_uint32(value))));
}

int main(int argc, char **argv) {
    if (argc != 2) return 2;
    GDBusConnection *bus = g_bus_get_sync(G_BUS_TYPE_SESSION, NULL, NULL);
    if (!bus) return 3;
    GDBusNodeInfo *info = g_dbus_node_info_new_for_xml(xml, NULL);
    const GDBusInterfaceVTable functions = {.method_call = read_setting};
    guint registered = g_dbus_connection_register_object(bus, "/org/freedesktop/portal/desktop",
        info->interfaces[0], &functions, argv[1], NULL, NULL);
    if (!registered) return 4;
    GVariant *owned = g_dbus_connection_call_sync(bus, "org.freedesktop.DBus", "/org/freedesktop/DBus",
        "org.freedesktop.DBus", "RequestName", g_variant_new("(su)", "org.freedesktop.portal.Desktop", 4u),
        G_VARIANT_TYPE("(u)"), 0, 1000, NULL, NULL);
    if (!owned) return 5;
    guint32 owner;
    g_variant_get(owned, "(u)", &owner);
    g_variant_unref(owned);
    if (owner != 1) return 6;
    GMainLoop *loop = g_main_loop_new(NULL, FALSE);
    g_main_loop_run(loop);
    g_main_loop_unref(loop);
    g_dbus_connection_unregister_object(bus, registered);
    g_dbus_node_info_unref(info);
    g_object_unref(bus);
    return 0;
}
