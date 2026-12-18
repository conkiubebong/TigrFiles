/* Build with the pinned DaoMaiUI X11 shim so its opaque handle stays private. */
#include "daomaiui_x11.c"
#include <X11/keysym.h>

static Display *shortcut_display;
static dm_x11_window *shortcut_window;
static XErrorHandler previous_handler;
static int registration_error;

static int catch_grab_error(Display *display, XErrorEvent *event) {
    if (display == shortcut_display) {
        registration_error = 1;
        return 0;
    }
    return previous_handler ? previous_handler(display, event) : 0;
}

static unsigned int lock_modifiers(Display *display) {
    KeyCode num = XKeysymToKeycode(display, XK_Num_Lock);
    KeyCode scroll = XKeysymToKeycode(display, XK_Scroll_Lock);
    XModifierKeymap *map = XGetModifierMapping(display);
    unsigned int mask = LockMask;
    if (map) {
        for (int modifier = 0; modifier < 8; ++modifier) {
            for (int i = 0; i < map->max_keypermod; ++i) {
                KeyCode key = map->modifiermap[modifier * map->max_keypermod + i];
                if (key && (key == num || key == scroll)) mask |= 1u << modifier;
            }
        }
        XFreeModifiermap(map);
    }
    return mask & ~ControlMask;
}

static void close_shortcut(void) {
    if (shortcut_display) XCloseDisplay(shortcut_display);
    shortcut_display = NULL;
    shortcut_window = NULL;
}

int32_t tigr_hotkey_set(uint64_t handle, int32_t enable) {
    dm_x11_window *window = from_handle(handle);
    if (!enable) {
        if (window && window == shortcut_window) close_shortcut();
        return 1;
    }
    const char *session = getenv("XDG_SESSION_TYPE");
    const char *wayland = getenv("WAYLAND_DISPLAY");
    if ((session && strcmp(session, "wayland") == 0) || (wayland && wayland[0])) return -1;
    if (window && window == shortcut_window) return 1;
    if (!window || shortcut_display) return 0;
    shortcut_display = XOpenDisplay(DisplayString(window->display));
    if (!shortcut_display) return 0;
    KeyCode key = XKeysymToKeycode(shortcut_display, XK_space);
    if (!key) {
        close_shortcut();
        return 0;
    }
    unsigned int locks = lock_modifiers(shortcut_display);
    registration_error = 0;
    previous_handler = XSetErrorHandler(catch_grab_error);
    for (int screen = 0; screen < ScreenCount(shortcut_display); ++screen) {
        Window root = RootWindow(shortcut_display, screen);
        unsigned int extra = locks;
        for (;;) {
            XGrabKey(shortcut_display, key, ControlMask | extra, root, False, GrabModeAsync, GrabModeAsync);
            if (!extra) break;
            extra = (extra - 1) & locks;
        }
    }
    XSync(shortcut_display, False);
    XSetErrorHandler(previous_handler);
    if (registration_error) {
        close_shortcut();
        return 0;
    }
    shortcut_window = window;
    return 1;
}

static void activate_window(dm_x11_window *window, Time when) {
    Display *display = window->display;
    Window root = DefaultRootWindow(display);
    XMapRaised(display, window->window);
    Atom manager = XInternAtom(display, "_NET_SUPPORTING_WM_CHECK", True);
    Atom type = None;
    int format = 0;
    unsigned long count = 0, rest = 0;
    unsigned char *data = NULL;
    if (manager != None)
        XGetWindowProperty(display, root, manager, 0, 1, False, AnyPropertyType,
                           &type, &format, &count, &rest, &data);
    if (type != None && count == 1) {
        XEvent activation = {0};
        activation.xclient.type = ClientMessage;
        activation.xclient.window = window->window;
        activation.xclient.message_type = XInternAtom(display, "_NET_ACTIVE_WINDOW", False);
        activation.xclient.format = 32;
        activation.xclient.data.l[0] = 1;
        activation.xclient.data.l[1] = (long)when;
        XSendEvent(display, root, False, SubstructureRedirectMask | SubstructureNotifyMask, &activation);
    } else {
        XSetInputFocus(display, window->window, RevertToPointerRoot, when);
    }
    if (data) XFree(data);
    XFlush(display);
}

int32_t tigr_hotkey_poll(uint64_t handle) {
    dm_x11_window *window = from_handle(handle);
    if (!window || window != shortcut_window || !shortcut_display) return 0;
    XEvent event;
    int activated = 0;
    Time when = CurrentTime;
    while (XPending(shortcut_display)) {
        XNextEvent(shortcut_display, &event);
        if (event.type == KeyPress) {
            when = event.xkey.time;
            activated = 1;
        }
    }
    if (activated) activate_window(window, when);
    return activated;
}
