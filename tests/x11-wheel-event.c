/* Send a wheel event at client coordinates without moving the X11 pointer. */
#include <X11/Xlib.h>
#include <stdlib.h>

int main(int argc, char **argv) {
    if (argc != 4) return 2;
    Display *display = XOpenDisplay(NULL);
    if (!display) return 3;

    Window window = (Window)strtoul(argv[1], NULL, 10);
    XEvent event = {0};
    event.xbutton.type = ButtonPress;
    event.xbutton.display = display;
    event.xbutton.window = window;
    event.xbutton.root = DefaultRootWindow(display);
    event.xbutton.same_screen = True;
    event.xbutton.x = atoi(argv[2]);
    event.xbutton.y = atoi(argv[3]);
    event.xbutton.button = Button5;

    int sent = XSendEvent(display, window, False, ButtonPressMask, &event);
    XSync(display, False);
    XCloseDisplay(display);
    return sent ? 0 : 4;
}
