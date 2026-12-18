#ifndef TIGR_HOTKEY_CHORD_H
#define TIGR_HOTKEY_CHORD_H

/* Wire encoding used by WorkspaceSettings. It is independent of platform flags. */
enum {
    TIGR_SHIFT = 1,
    TIGR_CONTROL = 2,
    TIGR_ALT = 4,
    TIGR_F1 = 112,
    TIGR_F12 = 123
};

static int tigr_valid_chord(int mods, int key) {
    return mods >= 2 && mods <= 7 &&
        (key == ' ' || (key >= '0' && key <= '9') ||
         (key >= 'A' && key <= 'Z') || (key >= TIGR_F1 && key <= TIGR_F12));
}

#endif
