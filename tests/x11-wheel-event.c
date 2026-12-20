/* Send a wheel event at client coordinates without moving the X11 pointer. */
#include <X11/Xlib.h>
#include <stdlib.h>

int main(int argc, char **argv) {
    if (argc < 4 || argc % 2 != 0) return 2;
    Display *display = XOpenDisplay(NULL);
    if (!display) return 3;

    Window window = (Window)strtoul(argv[1], NULL, 10);
    XEvent event = {0};
    event.xbutton.type = ButtonPress;
    event.xbutton.display = display;
    event.xbutton.window = window;
    event.xbutton.root = DefaultRootWindow(display);
    event.xbutton.same_screen = True;
    event.xbutton.button = Button5;

    int sent = 1;
    for (int i = 2; i < argc; i += 2) {
        event.xbutton.x = atoi(argv[i]);
        event.xbutton.y = atoi(argv[i + 1]);
        sent &= XSendEvent(display, window, False, ButtonPressMask, &event);
    }
    XSync(display, False);
    XCloseDisplay(display);
    return sent ? 0 : 4;
}
