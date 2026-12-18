#define _POSIX_C_SOURCE 200809L
#include <X11/Xatom.h>
#include <X11/Xlib.h>
#include <stdint.h>
#include <string.h>
#include <time.h>

enum {
    AWARE, ENTER, POSITION, LEAVE, DROP, STATUS, FINISHED, TYPE_LIST,
    SELECTION, URI_LIST, COPY, PROPERTY, ATOM_COUNT
};
static Atom atoms[ATOM_COUNT];
static Display *display;
static Window window, source;
static unsigned version;
static int accepted, offered, ready;
static int32_t x, y;
static Time requested_at;
static int64_t deadline;
static unsigned char packet[131072];

static int ignore_lost_window(Display *d, XErrorEvent *event) {
    (void)d;
    (void)event;
    return 0;
}

static int64_t now_ms(void) {
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &now);
    return (int64_t)now.tv_sec * 1000 + now.tv_nsec / 1000000;
}

static void send_message(int kind, long first, long second, long third, long fourth) {
    if (!source) return;
    XEvent event = {0};
    event.xclient.type = ClientMessage;
    event.xclient.display = display;
    event.xclient.window = source;
    event.xclient.message_type = atoms[kind];
    event.xclient.format = 32;
    event.xclient.data.l[0] = (long)window;
    event.xclient.data.l[1] = first;
    event.xclient.data.l[2] = second;
    event.xclient.data.l[3] = third;
    event.xclient.data.l[4] = fourth;
    /* A source can exit between sending a message and receiving its reply. */
    XErrorHandler previous = XSetErrorHandler(ignore_lost_window);
    XSendEvent(display, source, False, NoEventMask, &event);
    XSync(display, False);
    XSetErrorHandler(previous);
}

static void reset_transfer(void) {
    source = None;
    offered = accepted = 0;
    deadline = 0;
}

static void finish(int success) {
    send_message(FINISHED, version >= 5 && success,
                 version >= 5 && success ? (long)atoms[COPY] : 0, 0, 0);
    reset_transfer();
}

static int offered_uri(const XClientMessageEvent *event) {
    if (!(event->data.l[1] & 1)) {
        for (int i = 2; i < 5; ++i)
            if ((Atom)event->data.l[i] == atoms[URI_LIST]) return 1;
        return 0;
    }
    Atom type;
    int format;
    unsigned long count, remain;
    unsigned char *value = NULL;
    XErrorHandler previous = XSetErrorHandler(ignore_lost_window);
    int result = XGetWindowProperty(display, source, atoms[TYPE_LIST], 0, 512,
                                    False, XA_ATOM, &type, &format, &count, &remain, &value);
    XSetErrorHandler(previous);
    int found = 0;
    if (result == Success && type == XA_ATOM && format == 32 && value) {
        const Atom *types = (const Atom *)value;
        for (unsigned long i = 0; i < count; ++i)
            if (types[i] == atoms[URI_LIST]) found = 1;
    }
    if (value) XFree(value);
    return found;
}

static void receive_selection(const XSelectionEvent *event) {
    if (!deadline || (requested_at != CurrentTime && requested_at != event->time)) return;
    if (event->property != atoms[PROPERTY] || event->target != atoms[URI_LIST]) {
        finish(0);
        return;
    }
    Atom type;
    int format;
    unsigned long count, remain;
    unsigned char *value = NULL;
    int result = XGetWindowProperty(display, window, atoms[PROPERTY], 0,
                                    sizeof(packet) / 4, True, atoms[URI_LIST],
                                    &type, &format, &count, &remain, &value);
    if (result == Success && type == atoms[URI_LIST] && format == 8 &&
        count && count <= sizeof(packet) && !remain && value) {
        memcpy(packet, value, count);
        ready = (int)count;
    }
    if (value) XFree(value);
    XDeleteProperty(display, window, atoms[PROPERTY]);
    finish(ready > 0);
}

int tigr_x11_drop_event(Display *d, XEvent *event) {
    if (d != display || !window) return 0;
    if (event->type == SelectionNotify && event->xselection.requestor == window &&
        event->xselection.selection == atoms[SELECTION]) {
        receive_selection(&event->xselection);
        return 1;
    }
    if (event->type != ClientMessage || event->xclient.window != window ||
        event->xclient.format != 32) return 0;
    const XClientMessageEvent *msg = &event->xclient;
    const Atom type = msg->message_type;
    if (type == atoms[ENTER]) {
        if (deadline) finish(0);
        source = (Window)msg->data.l[0];
        version = (unsigned)((msg->data.l[1] >> 24) & 255);
        accepted = 0;
        offered = version >= 3 && version <= 5 && source && offered_uri(msg);
    } else if (type == atoms[POSITION] && source == (Window)msg->data.l[0] && source) {
        int client_x, client_y;
        Window unused;
        const unsigned long coords = (unsigned long)msg->data.l[2];
        accepted = offered && !ready && !deadline &&
            XTranslateCoordinates(display, DefaultRootWindow(display), window,
                                  (int16_t)(coords >> 16), (int16_t)coords,
                                  &client_x, &client_y, &unused);
        if (accepted) {
            x = client_x;
            y = client_y;
        }
        send_message(STATUS, accepted ? 3 : 2, 0, 0, accepted ? (long)atoms[COPY] : 0);
    } else if (type == atoms[DROP] && source == (Window)msg->data.l[0] && source) {
        if (accepted && !ready && !deadline) {
            requested_at = (Time)msg->data.l[2];
            deadline = now_ms() + 3000;
            XConvertSelection(display, atoms[SELECTION], atoms[URI_LIST],
                              atoms[PROPERTY], window, requested_at);
            XFlush(display);
        } else if (!deadline) {
            finish(0);
        }
    } else if (type == atoms[LEAVE] && source == (Window)msg->data.l[0] && source) {
        if (deadline) finish(0);
        else reset_transfer();
    } else {
        return 0;
    }
    return 1;
}

int tigr_x11_drop_start(Display *d, Window hwnd) {
    if (display || !d || !hwnd) return 0;
    char *names[ATOM_COUNT] = {
        "XdndAware", "XdndEnter", "XdndPosition", "XdndLeave", "XdndDrop",
        "XdndStatus", "XdndFinished", "XdndTypeList", "XdndSelection",
        "text/uri-list", "XdndActionCopy", "TIGR_FILES_XDND"
    };
    if (!XInternAtoms(d, names, ATOM_COUNT, False, atoms)) return 0;
    display = d;
    window = hwnd;
    const unsigned long declared = 5;
    XChangeProperty(d, window, atoms[AWARE], XA_ATOM, 32, PropModeReplace,
                    (const unsigned char *)&declared, 1);
    XFlush(d);
    return 1;
}

void tigr_x11_drop_stop(Display *d, Window hwnd) {
    if (d != display || hwnd != window) return;
    if (deadline) finish(0);
    XDeleteProperty(d, hwnd, atoms[AWARE]);
    XDeleteProperty(d, hwnd, atoms[PROPERTY]);
    XFlush(d);
    reset_transfer();
    display = NULL;
    window = None;
    ready = 0;
}

int tigr_x11_drop_take(Display *d, Window hwnd, char *output, int capacity, int32_t *point) {
    if (d != display || hwnd != window) return 0;
    if (deadline && now_ms() >= deadline) finish(0);
    if (!ready) return 0;
    const int length = ready;
    ready = 0;
    if (length > capacity) return -1;
    memcpy(output, packet, length);
    point[0] = x;
    point[1] = y;
    return length;
}
