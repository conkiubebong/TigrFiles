#define _POSIX_C_SOURCE 200809L
#include <X11/Xlib.h>
#include <assert.h>
#include <signal.h>
#include <stdio.h>
#include <string.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

/* An independent X client offers a KDE-style cut and requests a GNOME file list. */
int main(int argc, char **argv) {
    assert(argc == 7);
    Display *display = XOpenDisplay(NULL);
    assert(display);
    Window window = XCreateSimpleWindow(display, DefaultRootWindow(display), 0, 0, 1, 1, 0, 0, 0);
    Atom selection = XInternAtom(display, "CLIPBOARD", False);
    Atom property = XInternAtom(display, "TIGR_TEST_CLIP", False);
    Atom uri = XInternAtom(display, "text/uri-list", False);
    Atom gnome = XInternAtom(display, "x-special/gnome-copied-files", False);
    Atom kde = XInternAtom(display, "application/x-kde-cutselection", False);
    XSetSelectionOwner(display, selection, window, CurrentTime);
    XSync(display, False);
    assert(XGetSelectionOwner(display, selection) == window);
    pid_t child = fork();
    assert(child >= 0);
    if (child == 0) {
        execlp(argv[1], argv[1], argv[2], "--smoke-clipboard", argv[3], (char *)NULL);
        _exit(126);
    }

    char ready[4096], complete[4096];
    assert(snprintf(ready, sizeof(ready), "%s.ready", argv[3]) < (int)sizeof(ready));
    assert(snprintf(complete, sizeof(complete), "%s.read", argv[3]) < (int)sizeof(complete));
    int valid = 0, requested = 0, ended = 0, status = 0;
    for (int i = 0; i < 600; ++i) {
        while (XPending(display)) {
            XEvent event;
            XNextEvent(display, &event);
            if (event.type == SelectionRequest) {
                XSelectionRequestEvent *r = &event.xselectionrequest;
                XEvent reply = {0};
                reply.xselection = (XSelectionEvent){.type=SelectionNotify, .display=display,
                    .requestor=r->requestor, .selection=r->selection, .target=r->target, .time=r->time};
                const char *data = r->target == uri ? argv[4] : r->target == kde ? "1" : NULL;
                if (data && r->property) {
                    XChangeProperty(display, r->requestor, r->property, r->target, 8, PropModeReplace,
                                    (const unsigned char *)data, (int)strlen(data));
                    reply.xselection.property = r->property;
                }
                XSendEvent(display, r->requestor, False, 0, &reply);
                XFlush(display);
            } else if (event.type == SelectionNotify && event.xselection.target == gnome && event.xselection.property == property) {
                Atom type = None;
                int format = 0;
                unsigned long count = 0, extra = 0;
                unsigned char *data = NULL;
                XGetWindowProperty(display, window, property, 0, 8192, True, gnome, &type, &format, &count, &extra, &data);
                size_t length = strlen(argv[5]);
                valid = data && format == 8 && count >= length + 6 && !extra &&
                        !memcmp(data, "copy\n", 5) && !memcmp(data + 5, argv[5], length) &&
                        (data[5 + length] == '\r' || data[5 + length] == '\n');
                if (data) XFree(data);
                if (!valid) fprintf(stderr, "Unexpected GNOME file list\n");
                FILE *marker = fopen(complete, "w");
                assert(marker);
                fclose(marker);
            }
        }
        if (!requested && access(ready, F_OK) == 0) {
            requested = 1;
            XConvertSelection(display, selection, gnome, property, window, CurrentTime);
            XFlush(display);
        }
        if (waitpid(child, &status, WNOHANG) == child) { ended = 1; break; }
        nanosleep(&(struct timespec){.tv_nsec=50000000}, NULL);
    }
    if (!ended) {
        kill(child, SIGTERM);
        waitpid(child, &status, 0);
    }
    XCloseDisplay(display);
    if (!valid || !ended || !WIFEXITED(status) || WEXITSTATUS(status) || access(argv[6], F_OK) == 0)
        return 1;
    puts("X11: KDE cut from a separate owner, GNOME copy read by a separate client");
    return 0;
}
