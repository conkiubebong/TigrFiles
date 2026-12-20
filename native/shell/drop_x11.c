#define _POSIX_C_SOURCE 200809L
#include <X11/Xatom.h>
#include <X11/cursorfont.h>
#include <X11/keysym.h>
#include <X11/Xlib.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

enum {
    AWARE, ENTER, POSITION, LEAVE, DROP, STATUS, FINISHED, TYPE_LIST,
    SELECTION, URI_LIST, COPY, PROPERTY, PROXY, TARGETS, ATOM_COUNT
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

static struct {
    char *data;
    int length;
    Window target, proxy;
    unsigned version;
    Cursor copy_cursor, reject_cursor;
    int accepted, waiting, dropped, grabbed, positioned;
    int x, y, next_x, next_y;
    int64_t deadline;
    Time next_time, released_at;
} outgoing;

static int ignore_lost_window(Display *d, XErrorEvent *event) {
    (void)d;
    (void)event;
    return 0;
}

static const char tab_link_property[] = "_TIGR_FILES_TAB_LINK_V1";

int tigr_x11_tab_link_mark(Display *d, Window source, const char *id) {
    Atom property = XInternAtom(d, tab_link_property, False);
    if (!*id) {
        XDeleteProperty(d, source, property);
    } else {
        if (strlen(id) != 32) return 0;
        XChangeProperty(d, source, property, XA_STRING, 8, PropModeReplace,
                        (const unsigned char *)id, 32);
    }
    XFlush(d);
    return 1;
}

int tigr_x11_tab_link_target(Display *d, Window source, int x, int y, char *id) {
    const Window root = DefaultRootWindow(d);
    const Atom property = XInternAtom(d, tab_link_property, True);
    if (!property) return 0;
    Window child = None, under = root;
    int root_x, root_y, client_x, client_y, result = 0;
    XErrorHandler previous = XSetErrorHandler(ignore_lost_window);
    if (XTranslateCoordinates(d, source, root, x, y, &root_x, &root_y, &child)) {
        /* A window manager may place one or more decorations above the client. */
        for (int depth = 0; depth < 16; ++depth) {
            child = None;
            if (!XTranslateCoordinates(d, root, under, root_x, root_y,
                                       &client_x, &client_y, &child)) break;
            if (under != root) {
                Atom type = None;
                int format = 0;
                unsigned long count = 0, remaining = 0;
                unsigned char *value = NULL;
                if (XGetWindowProperty(d, under, property, 0, 8, False,
                                       XA_STRING, &type, &format, &count, &remaining, &value) == Success &&
                    type == XA_STRING && format == 8 && count == 32 && remaining == 0 && value &&
                    client_x >= 0 && client_y >= 0 && client_y < 58) {
                    memcpy(id, value, 32);
                    result = client_x + 1;
                }
                if (value) XFree(value);
                if (result) break;
            }
            if (!child || child == source) break;
            under = child;
        }
    }
    XSync(d, False);
    XSetErrorHandler(previous);
    return result;
}

static int64_t now_ms(void) {
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &now);
    return (int64_t)now.tv_sec * 1000 + now.tv_nsec / 1000000;
}

static void send_to(Window recipient, Window addressed, int kind,
                    long first, long second, long third, long fourth) {
    if (!recipient) return;
    XEvent event = {0};
    event.xclient.type = ClientMessage;
    event.xclient.display = display;
    event.xclient.window = addressed;
    event.xclient.message_type = atoms[kind];
    event.xclient.format = 32;
    event.xclient.data.l[0] = (long)window;
    event.xclient.data.l[1] = first;
    event.xclient.data.l[2] = second;
    event.xclient.data.l[3] = third;
    event.xclient.data.l[4] = fourth;
    /* A source can exit between sending a message and receiving its reply. */
    XErrorHandler previous = XSetErrorHandler(ignore_lost_window);
    XSendEvent(display, recipient, False, NoEventMask, &event);
    XSync(display, False);
    XSetErrorHandler(previous);
}

static void send_message(int kind, long first, long second, long third, long fourth) {
    send_to(source, source, kind, first, second, third, fourth);
}

static void send_drag(int kind, long first, long second, long third, long fourth) {
    send_to(outgoing.proxy, outgoing.target, kind, first, second, third, fourth);
}

static void release_grabs(void) {
    if (!outgoing.grabbed) return;
    XUngrabPointer(display, CurrentTime);
    XUngrabKeyboard(display, CurrentTime);
    outgoing.grabbed = 0;
}

static void stop_drag(void) {
    if (!outgoing.data) return;
    if (!outgoing.dropped) send_drag(LEAVE, 0, 0, 0, 0);
    release_grabs();
    if (XGetSelectionOwner(display, atoms[SELECTION]) == window)
        XSetSelectionOwner(display, atoms[SELECTION], None, CurrentTime);
    XFreeCursor(display, outgoing.copy_cursor);
    XFreeCursor(display, outgoing.reject_cursor);
    free(outgoing.data);
    memset(&outgoing, 0, sizeof(outgoing));
    XFlush(display);
}

static unsigned long window_property(Window target, Atom name, Atom expected) {
    unsigned long result = 0, count, remaining;
    unsigned char *value = NULL;
    Atom type;
    int format;
    XErrorHandler previous = XSetErrorHandler(ignore_lost_window);
    if (XGetWindowProperty(display, target, name, 0, 1, False, expected,
                           &type, &format, &count, &remaining, &value) == Success &&
        type == expected && format == 32 && count && value)
        result = *(unsigned long *)value;
    XSetErrorHandler(previous);
    if (value) XFree(value);
    return result;
}

static void drag_cursor(int accepted) {
    XChangeActivePointerGrab(display, ButtonReleaseMask | PointerMotionMask,
                             accepted ? outgoing.copy_cursor : outgoing.reject_cursor, CurrentTime);
}

static void send_pending_position(void) {
    /* Keep one outstanding position. After release, only the saved coordinates may be sent. */
    if (!outgoing.target || outgoing.waiting ||
        (outgoing.positioned && outgoing.x == outgoing.next_x && outgoing.y == outgoing.next_y))
        return;
    outgoing.x = outgoing.next_x;
    outgoing.y = outgoing.next_y;
    outgoing.positioned = outgoing.waiting = 1;
    const uint32_t point = ((uint32_t)(uint16_t)outgoing.x << 16) | (uint16_t)outgoing.y;
    send_drag(POSITION, 0, (long)point, outgoing.next_time, atoms[COPY]);
}

static void drag_position(int root_x, int root_y, Time time) {
    Window root = DefaultRootWindow(display), under = root, target = None, proxy = None;
    int x, y;
    unsigned version = 0;
    for (;;) {
        Window child = None;
        XErrorHandler previous = XSetErrorHandler(ignore_lost_window);
        int translated = XTranslateCoordinates(display, root, under, root_x, root_y, &x, &y, &child);
        XSetErrorHandler(previous);
        if (!translated || !child || child == window) break;
        Window candidate = window_property(child, atoms[PROXY], XA_WINDOW);
        if (!candidate || window_property(candidate, atoms[PROXY], XA_WINDOW) != candidate)
            candidate = child;
        version = window_property(candidate, atoms[AWARE], XA_ATOM);
        if (version >= 3) {
            target = child;
            proxy = candidate;
            break;
        }
        under = child;
    }
    if (target != outgoing.target || proxy != outgoing.proxy) {
        send_drag(LEAVE, 0, 0, 0, 0);
        outgoing.target = target;
        outgoing.proxy = proxy;
        outgoing.version = version > 5 ? 5 : version;
        outgoing.waiting = outgoing.accepted = 0;
        outgoing.positioned = 0;
        drag_cursor(0);
        send_drag(ENTER, (long)outgoing.version << 24, atoms[URI_LIST], 0, 0);
    }
    outgoing.next_x = root_x;
    outgoing.next_y = root_y;
    outgoing.next_time = time;
    send_pending_position();
}

static void commit_drag(void) {
    if (!outgoing.target || !outgoing.accepted) {
        stop_drag();
        return;
    }
    outgoing.dropped = 1;
    outgoing.deadline = now_ms() + 5000;
    send_drag(DROP, 0, outgoing.released_at, 0, 0);
}

static void answer_drag_request(const XSelectionRequestEvent *request) {
    XEvent reply = {0};
    reply.xselection.type = SelectionNotify;
    reply.xselection.display = display;
    reply.xselection.requestor = request->requestor;
    reply.xselection.selection = request->selection;
    reply.xselection.target = request->target;
    reply.xselection.time = request->time;
    Atom property = request->property ? request->property : request->target;
    XErrorHandler previous = XSetErrorHandler(ignore_lost_window);
    if (outgoing.target && request->target == atoms[URI_LIST]) {
        XChangeProperty(display, request->requestor, property, atoms[URI_LIST], 8,
                        PropModeReplace, (const unsigned char *)outgoing.data, outgoing.length);
        reply.xselection.property = property;
    } else if (outgoing.target && request->target == atoms[TARGETS]) {
        const Atom types[] = {atoms[TARGETS], atoms[URI_LIST]};
        XChangeProperty(display, request->requestor, property, XA_ATOM, 32,
                        PropModeReplace, (const unsigned char *)types, 2);
        reply.xselection.property = property;
    }
    XSendEvent(display, request->requestor, False, NoEventMask, &reply);
    XSync(display, False);
    XSetErrorHandler(previous);
}

static int drag_event(XEvent *event) {
    if (!outgoing.data) return 0;
    if (event->type == SelectionRequest && event->xselectionrequest.selection == atoms[SELECTION]) {
        answer_drag_request(&event->xselectionrequest);
        return 1;
    }
    if (event->type == SelectionClear && event->xselectionclear.selection == atoms[SELECTION]) {
        if (XGetSelectionOwner(display, atoms[SELECTION]) != window) stop_drag();
        return 1;
    }
    if (outgoing.grabbed && event->type == KeyPress &&
        XLookupKeysym(&event->xkey, 0) == XK_Escape) {
        stop_drag();
    } else if (outgoing.grabbed && event->type == MotionNotify) {
        drag_position(event->xmotion.x_root, event->xmotion.y_root, event->xmotion.time);
    } else if (outgoing.grabbed && event->type == ButtonRelease && event->xbutton.button == Button1) {
        drag_position(event->xbutton.x_root, event->xbutton.y_root, event->xbutton.time);
        outgoing.released_at = event->xbutton.time;
        release_grabs();
        if (outgoing.waiting) outgoing.deadline = now_ms() + 750;
        else commit_drag();
    } else if (event->type == ClientMessage && event->xclient.window == window &&
               event->xclient.format == 32 && outgoing.target &&
               ((Window)event->xclient.data.l[0] == outgoing.target ||
                (Window)event->xclient.data.l[0] == outgoing.proxy)) {
        if (event->xclient.message_type == atoms[STATUS] && !outgoing.dropped) {
            outgoing.waiting = 0;
            outgoing.accepted = (event->xclient.data.l[1] & 1) &&
                                (Atom)event->xclient.data.l[4] == atoms[COPY];
            send_pending_position();
            if (outgoing.released_at) {
                if (!outgoing.waiting) commit_drag();
            } else if (outgoing.grabbed) {
                drag_cursor(outgoing.accepted);
            }
            return 1;
        }
        if (event->xclient.message_type == atoms[FINISHED] && outgoing.dropped) {
            stop_drag();
            return 1;
        }
    }
    return 0;
}

int tigr_x11_drag_send(Display *d, Window hwnd, const char *paths, int length) {
    if (d != display || hwnd != window || outgoing.data || !paths ||
        length <= 0 || (size_t)length > sizeof(packet)) return 0;
    Window root, child;
    int root_x, root_y, client_x, client_y;
    unsigned mask;
    XWindowAttributes attrs;
    if (!XQueryPointer(d, hwnd, &root, &child, &root_x, &root_y, &client_x, &client_y, &mask) ||
        !(mask & Button1Mask) || !XGetWindowAttributes(d, hwnd, &attrs) ||
        (client_x >= 0 && client_y >= 0 && client_x < attrs.width && client_y < attrs.height))
        return 0;
    char *data = malloc(length);
    if (!data) return 0;
    Cursor reject = XCreateFontCursor(d, XC_X_cursor);
    if (XGrabPointer(d, hwnd, False, ButtonReleaseMask | PointerMotionMask, GrabModeAsync,
                     GrabModeAsync, None, reject, CurrentTime) != GrabSuccess) {
        XFreeCursor(d, reject);
        free(data);
        return 0;
    }
    if (XGrabKeyboard(d, hwnd, False, GrabModeAsync, GrabModeAsync, CurrentTime) != GrabSuccess) {
        XUngrabPointer(d, CurrentTime);
        XFreeCursor(d, reject);
        free(data);
        return 0;
    }
    memcpy(data, paths, length);
    outgoing.data = data;
    outgoing.length = length;
    outgoing.reject_cursor = reject;
    outgoing.copy_cursor = XCreateFontCursor(d, XC_plus);
    outgoing.grabbed = 1;
    XSetSelectionOwner(d, atoms[SELECTION], hwnd, CurrentTime);
    drag_position(root_x, root_y, CurrentTime);
    XFlush(d);
    return 1;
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
    if (drag_event(event)) return 1;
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
        "text/uri-list", "XdndActionCopy", "TIGR_FILES_XDND", "XdndProxy", "TARGETS"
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
    stop_drag();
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
    if (outgoing.deadline && now_ms() >= outgoing.deadline) stop_drag();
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
