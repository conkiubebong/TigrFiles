#include <gio/gio.h>
#include <stdio.h>

static int portal_value(GDBusConnection *bus, const char *key) {
    if (!bus) return -1;
    GVariant *reply = g_dbus_connection_call_sync(bus, "org.freedesktop.portal.Desktop",
        "/org/freedesktop/portal/desktop", "org.freedesktop.portal.Settings", "Read",
        g_variant_new("(ss)", "org.freedesktop.appearance", key), G_VARIANT_TYPE("(v)"),
        G_DBUS_CALL_FLAGS_NONE, 450, NULL, NULL);
    if (!reply) return -1;
    GVariant *value = g_variant_get_child_value(reply, 0);
    for (int layer = 0; layer < 2 && g_variant_is_of_type(value, G_VARIANT_TYPE_VARIANT); ++layer) {
        GVariant *next = g_variant_get_variant(value);
        g_variant_unref(value);
        value = next;
    }
    int result = -1;
    if (g_variant_is_of_type(value, G_VARIANT_TYPE_UINT32)) {
        guint32 code = g_variant_get_uint32(value);
        if (code <= 2) result = (int)code;
    }
    g_variant_unref(value);
    g_variant_unref(reply);
    return result;
}

/* Bit 0 is dark appearance. Bit 1 is reduced interface motion. */
int main(void) {
    GDBusConnection *bus = g_getenv("DBUS_SESSION_BUS_ADDRESS") ?
        g_bus_get_sync(G_BUS_TYPE_SESSION, NULL, NULL) : NULL;
    int scheme = portal_value(bus, "color-scheme");
    int reduced = portal_value(bus, "reduced-motion");
    if (bus) g_object_unref(bus);
    if (scheme < 0 || reduced < 0) {
        GSettingsSchemaSource *source = g_settings_schema_source_get_default();
        GSettingsSchema *schema = source ? g_settings_schema_source_lookup(source, "org.gnome.desktop.interface", TRUE) : NULL;
        if (schema) {
            GSettings *settings = g_settings_new_full(schema, NULL, NULL);
            if (scheme < 0 && g_settings_schema_has_key(schema, "color-scheme")) {
                char *name = g_settings_get_string(settings, "color-scheme");
                scheme = g_strcmp0(name, "prefer-dark") == 0 ? 1 : 0;
                g_free(name);
            }
            if (reduced < 0 && g_settings_schema_has_key(schema, "enable-animations"))
                reduced = !g_settings_get_boolean(settings, "enable-animations");
            g_object_unref(settings);
            g_settings_schema_unref(schema);
        }
    }
    printf("%d\n", (scheme == 1 ? 1 : 0) | (reduced == 1 ? 2 : 0));
    return 0;
}
