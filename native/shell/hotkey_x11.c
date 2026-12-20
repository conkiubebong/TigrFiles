/* Build with the pinned DaoMaiUI X11 shim so its opaque handle stays private. */
#include <X11/Xlib.h>
#include <stdint.h>
int tigr_x11_drop_event(Display *, XEvent *);
int tigr_x11_drop_start(Display *, Window);
void tigr_x11_drop_stop(Display *, Window);
int tigr_x11_drop_take(Display *, Window, char *, int, int32_t *);
int tigr_x11_drag_send(Display *, Window, const char *, int);
int tigr_x11_tab_link_mark(Display *, Window, const char *);
int tigr_x11_tab_link_target(Display *, Window, int, int, char *);
#include "daomaiui_x11.c"
#include <X11/keysym.h>
#include "hotkey_chord.h"

static Display *shortcut_display;
static dm_x11_window *shortcut_window;
static int active_chord;
static Display *grab_target;
static XErrorHandler previous_handler;
static int registration_error;

static int catch_grab_error(Display *display, XErrorEvent *event) {
    if (display == grab_target) {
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
    return mask;
}

static void close_shortcut(void) {
    if (shortcut_display) XCloseDisplay(shortcut_display);
    shortcut_display = NULL;
    shortcut_window = NULL;
    active_chord = 0;
}

int32_t tigr_hotkey_set(uint64_t handle, int32_t chord) {
    dm_x11_window *window = from_handle(handle);
    if (!chord) {
        if (window && window == shortcut_window) close_shortcut();
        return 1;
    }
    const char *session = getenv("XDG_SESSION_TYPE");
    const char *wayland = getenv("WAYLAND_DISPLAY");
    if ((session && strcmp(session, "wayland") == 0) || (wayland && wayland[0])) return -1;
    int mods = chord / 256;
    int code = chord % 256;
    if (!window || (shortcut_window && shortcut_window != window) || !tigr_valid_chord(mods, code)) return 0;
    if (active_chord == chord) return 1;

    Display *candidate = XOpenDisplay(DisplayString(window->display));
    if (!candidate) return 0;
    KeySym symbol = (KeySym)code;
    if (code >= TIGR_F1) symbol = XK_F1 + (KeySym)(code - TIGR_F1);
    KeyCode key = XKeysymToKeycode(candidate, symbol);
    if (!key) {
        XCloseDisplay(candidate);
        return 0;
    }
    unsigned int modifiers = (mods & TIGR_CONTROL ? ControlMask : 0) |
                             (mods & TIGR_ALT ? Mod1Mask : 0) |
                             (mods & TIGR_SHIFT ? ShiftMask : 0);
    unsigned int locks = lock_modifiers(candidate) & ~modifiers;
    registration_error = 0;
    grab_target = candidate;
    previous_handler = XSetErrorHandler(catch_grab_error);
    for (int screen = 0; screen < ScreenCount(candidate); ++screen) {
        Window root = RootWindow(candidate, screen);
        unsigned int extra = locks;
        for (;;) {
            XGrabKey(candidate, key, modifiers | extra, root, False, GrabModeAsync, GrabModeAsync);
            if (!extra) break;
            extra = (extra - 1) & locks;
        }
    }
    XSync(candidate, False);
    XSetErrorHandler(previous_handler);
    grab_target = NULL;
    if (registration_error) {
        XCloseDisplay(candidate);
        return 0;
    }
    close_shortcut();
    shortcut_display = candidate;
    shortcut_window = window;
    active_chord = chord;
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

int tigr_drop_start(uint64_t handle) {
    dm_x11_window *window = from_handle(handle);
    return window && tigr_x11_drop_start(window->display, window->window);
}

void tigr_drop_stop(uint64_t handle) {
    dm_x11_window *window = from_handle(handle);
    if (window) tigr_x11_drop_stop(window->display, window->window);
}

int tigr_drop_take(uint64_t handle, char *output, int capacity, int32_t *point) {
    dm_x11_window *window = from_handle(handle);
    return window ? tigr_x11_drop_take(window->display, window->window, output, capacity, point) : 0;
}

int tigr_drag_send(uint64_t handle, const char *paths, int length) {
    dm_x11_window *window = from_handle(handle);
    return window && tigr_x11_drag_send(window->display, window->window, paths, length);
}

int tigr_tab_link_mark(uint64_t handle, const char *id) {
    dm_x11_window *window = from_handle(handle);
    return window && tigr_x11_tab_link_mark(window->display, window->window, id);
}

int tigr_tab_link_target(uint64_t handle, int x, int y, char *id) {
    dm_x11_window *window = from_handle(handle);
    return window ? tigr_x11_tab_link_target(window->display, window->window, x, y, id) : 0;
}
