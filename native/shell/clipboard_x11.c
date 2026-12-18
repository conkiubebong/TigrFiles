#define _POSIX_C_SOURCE 200809L
#include <X11/Xlib.h>
#include <X11/Xatom.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#define LIMIT 131072

typedef struct {
    Display *display;
    Window owner;
    Window reader;
    Window source;
    Atom selection, property, targets, uris, gnome, kde;
    Atom utf8, text_target, plain, plain_utf8;
    int offer_is_text;
    Atom pending;
    unsigned char *offer;
    unsigned char result[LIMIT];
    int offer_length, result_length, offered_cut, cut;
} Clipboard;

static Display *clipboard_display;
static XErrorHandler previous_handler;

static int clipboard_error(Display *display, XErrorEvent *event) {
    if (display == clipboard_display && event->error_code == BadWindow) return 0;
    return previous_handler ? previous_handler(display, event) : 0;
}

Clipboard *tigr_clip_open(void) {
    Clipboard *clip = calloc(1, sizeof(*clip));
    if (!clip) return NULL;
    clip->display = XOpenDisplay(NULL);
    if (!clip->display) { free(clip); return NULL; }
    Display *d = clip->display;
    clip->owner = XCreateSimpleWindow(d, DefaultRootWindow(d), 0, 0, 1, 1, 0, 0, 0);
    clip->selection = XInternAtom(d, "CLIPBOARD", False);
    clip->property = XInternAtom(d, "_TIGR_FILES_CLIPBOARD", False);
    clip->targets = XInternAtom(d, "TARGETS", False);
    clip->gnome = XInternAtom(d, "x-special/gnome-copied-files", False);
    clip->uris = XInternAtom(d, "text/uri-list", False);
    clip->kde = XInternAtom(d, "application/x-kde-cutselection", False);
    clip->utf8 = XInternAtom(d, "UTF8_STRING", False);
    clip->text_target = XInternAtom(d, "TEXT", False);
    clip->plain = XInternAtom(d, "text/plain", False);
    clip->plain_utf8 = XInternAtom(d, "text/plain;charset=utf-8", False);
    clip->result_length = 0;
    clipboard_display = d;
    previous_handler = XSetErrorHandler(clipboard_error);
    return clip;
}

void tigr_clip_close(Clipboard *clip) {
    if (!clip) return;
    XCloseDisplay(clip->display);
    clipboard_display = NULL;
    XSetErrorHandler(previous_handler);
    free(clip->offer);
    free(clip);
}

int tigr_clip_owned(Clipboard *clip) {
    return clip && XGetSelectionOwner(clip->display, clip->selection) == clip->owner;
}

int tigr_clip_write(Clipboard *clip, const char *packet, int length, int cut, int guard, unsigned expected) {
    if (!clip || length < 0 || length > LIMIT - 8) return 0;
    unsigned char *offer = length ? malloc((size_t)length + 5) : NULL;
    if (length && !offer) return 0;
    if (length) {
        int prefix = cut ? 4 : 5;
        memcpy(offer, cut ? "cut\n" : "copy\n", (size_t)prefix);
        memcpy(offer + prefix, packet, (size_t)length);
    }
    (void)expected;
    Display *d = clip->display;
    if (guard) {
        XGrabServer(d);
        if (clip->offer_is_text || XGetSelectionOwner(d, clip->selection) != clip->owner) {
            XUngrabServer(d);
            XFlush(d);
            free(offer);
            return 0;
        }
    }
    free(clip->offer);
    clip->offer = offer;
    clip->offer_length = length;
    clip->offered_cut = cut;
    clip->offer_is_text = 0;
    XSetSelectionOwner(d, clip->selection, length ? clip->owner : None, CurrentTime);
    if (guard) XUngrabServer(d);
    XFlush(d);
    return XGetSelectionOwner(d, clip->selection) == (length ? clip->owner : None);
}

int tigr_clip_write_text(Clipboard *clip, const char *text, int length) {
    if (!clip || !text || length <= 0 || length > LIMIT - 8 || memchr(text, 0, (size_t)length))
        return 0;
    unsigned char *offer = malloc((size_t)length);
    if (!offer) return 0;
    memcpy(offer, text, (size_t)length);
    XSetSelectionOwner(clip->display, clip->selection, clip->owner, CurrentTime);
    if (!tigr_clip_owned(clip)) {
        free(offer);
        return 0;
    }
    free(clip->offer);
    clip->offer = offer;
    clip->offer_length = length;
    clip->offered_cut = 0;
    clip->offer_is_text = 1;
    return 1;
}

static void answer(Clipboard *clip, XSelectionRequestEvent *request) {
    Display *d = clip->display;
    XEvent event = {0};
    XSelectionEvent *reply = &event.xselection;
    *reply = (XSelectionEvent){.type=SelectionNotify, .display=d, .requestor=request->requestor,
        .selection=request->selection, .target=request->target, .time=request->time, .property=None};
    Atom property = request->property ? request->property : request->target;
    if (clip->offer && request->selection == clip->selection) {
        Atom type = request->target;
        const unsigned char *data = clip->offer;
        int format = 8, count = clip->offer_length;
        Atom supported_files[] = {clip->targets, clip->gnome, clip->uris, clip->kde};
        Atom supported_text[] = {clip->targets, clip->utf8, clip->text_target, clip->plain, clip->plain_utf8};
        unsigned char action = clip->offered_cut ? '1' : '0';
        unsigned char gnome_offer[LIMIT];
        const int prefix = clip->offered_cut ? 4 : 5;
        if (type == clip->targets) {
            type = XA_ATOM;
            format = 32;
            data = (const unsigned char *)(clip->offer_is_text ? supported_text : supported_files);
            count = clip->offer_is_text ? 5 : 4;
        } else if (clip->offer_is_text) {
            if (type == clip->text_target) type = clip->utf8;
            else if (type != clip->utf8 && type != clip->plain && type != clip->plain_utf8) data = NULL;
        } else if (type == clip->gnome) {
            /* The GNOME format separates the operation and each URI with LF. */
            count = 0;
            for (int i = 0; i < clip->offer_length + prefix; ++i)
                if (clip->offer[i] != '\r') gnome_offer[count++] = clip->offer[i];
            data = gnome_offer;
        } else if (type == clip->uris) data += prefix;
        else if (type == clip->kde) { data = &action; count = 1; }
        else data = NULL;
        if (data) {
            XChangeProperty(d, request->requestor, property, type, format, PropModeReplace, data, count);
            reply->property = property;
        }
    }
    XSendEvent(d, request->requestor, False, 0, &event);
    XFlush(d);
}

static void convert(Clipboard *clip, Atom target) {
    clip->pending = target;
    XConvertSelection(clip->display, clip->selection, target, clip->property, clip->reader, CurrentTime);
    XFlush(clip->display);
}

int tigr_clip_request(Clipboard *clip) {
    if (!clip) return 0;
    Display *d = clip->display;
    if (clip->reader) XDestroyWindow(d, clip->reader);
    clip->reader = XCreateSimpleWindow(d, DefaultRootWindow(d), 0, 0, 1, 1, 0, 0, 0);
    clip->cut = 0;
    clip->result_length = 0;
    clip->source = XGetSelectionOwner(d, clip->selection);
    convert(clip, clip->gnome);
    return 1;
}

static void received(Clipboard *clip, XSelectionEvent *event) {
    if (event->requestor != clip->reader || event->selection != clip->selection || event->target != clip->pending) return;
    if (XGetSelectionOwner(clip->display, clip->selection) != clip->source) {
        clip->pending = None;
        clip->result_length = -1;
        return;
    }
    Atom actual = None;
    int format = 0;
    unsigned long count = 0, rest = 0;
    unsigned char *data = NULL;
    if (event->property == clip->property)
        XGetWindowProperty(clip->display, clip->reader, clip->property, 0, LIMIT / 4,
                           True, AnyPropertyType, &actual, &format, &count, &rest, &data);
    Atom target = clip->pending;
    clip->pending = None;
    int valid = actual == target && format == 8 && !rest && count <= LIMIT && data;
    if (target == clip->gnome) {
        int prefix = 0;
        if (valid && count > 4 && !memcmp(data, "cut\n", 4)) { clip->cut = 1; prefix = 4; }
        else if (valid && count > 5 && !memcmp(data, "copy\n", 5)) prefix = 5;
        if (prefix) {
            clip->result_length = (int)count - prefix;
            memcpy(clip->result, data + prefix, (size_t)clip->result_length);
        } else convert(clip, clip->uris);
    } else if (target == clip->uris && valid) {
        clip->result_length = (int)count;
        memcpy(clip->result, data, count);
        convert(clip, clip->kde);
    } else if (target == clip->kde) clip->cut = valid && count && data[0] == '1';
    if (data) XFree(data);
}

int tigr_clip_poll(Clipboard *clip, char *output, int capacity, int *cut) {
    if (!clip) return 0;
    for (int i = 0; i < 32 && XPending(clip->display); ++i) {
        XEvent event;
        XNextEvent(clip->display, &event);
        if (event.type == SelectionRequest) answer(clip, &event.xselectionrequest);
        if (event.type == SelectionNotify) received(clip, &event.xselection);
    }
    if (clip->pending != None) return -2;
    *cut = clip->cut;
    if (clip->result_length > capacity) return -1;
    if (clip->result_length) memcpy(output, clip->result, (size_t)clip->result_length);
    return clip->result_length;
}
