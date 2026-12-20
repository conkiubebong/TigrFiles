/* Read the desktop clipboard as UTF-8 through X11 selection conversion. */
#include <X11/Xlib.h>
#include <poll.h>
#include <stdio.h>

int main(void) {
    Display *display = XOpenDisplay(NULL);
    if (!display) return 2;

    Window window = XCreateSimpleWindow(display, DefaultRootWindow(display), 0, 0, 1, 1, 0, 0, 0);
    Atom clipboard = XInternAtom(display, "CLIPBOARD", False);
    Atom utf8 = XInternAtom(display, "UTF8_STRING", False);
    Atom property = XInternAtom(display, "TIGR_TEST_CLIPBOARD", False);
    XConvertSelection(display, clipboard, utf8, property, window, CurrentTime);
    XFlush(display);

    struct pollfd connection = { ConnectionNumber(display), POLLIN, 0 };
    int result = 3;
    for (int attempt = 0; attempt < 20; ++attempt) {
        if (XPending(display) == 0 && poll(&connection, 1, 150) <= 0) continue;
        if (XPending(display) == 0) continue;
        XEvent event;
        XNextEvent(display, &event);
        if (event.type != SelectionNotify) continue;
        if (event.xselection.property != property) break;
        Atom type = None;
        int format = 0;
        unsigned long length = 0, remaining = 0;
        unsigned char *data = NULL;
        if (XGetWindowProperty(display, window, property, 0, 16384, True, utf8,
                               &type, &format, &length, &remaining, &data) == Success &&
            type == utf8 && format == 8 && remaining == 0 && data) {
            result = fwrite(data, 1, length, stdout) == length ? 0 : 4;
        }
        if (data) XFree(data);
        break;
    }
    XCloseDisplay(display);
    return result;
}
