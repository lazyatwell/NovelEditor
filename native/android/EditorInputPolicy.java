package com.longbridge.nsh;

/** Limits only ordinary rich-editor IME backspace. No delayed deletions are
 * queued, so lifting the finger cannot leave an accelerating deletion tail. */
final class EditorInputPolicy {
    private long lastBackspace = Long.MIN_VALUE;

    static boolean routesBackspace(boolean richEditor, boolean composing, int before, int after) {
        return richEditor && !composing && before > 0 && after == 0;
    }

    boolean acceptBackspace(long now) {
        if (lastBackspace != Long.MIN_VALUE && now >= lastBackspace && now - lastBackspace < 65) return false;
        lastBackspace = now;
        return true;
    }
}
