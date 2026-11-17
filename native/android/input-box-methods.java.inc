    private final EditorInputPolicy editorInputPolicy = new EditorInputPolicy();

    private boolean routeEditorBackspace(int before, int after) {
        Editable text = edit.getText();
        boolean composing = inComposition || (text != null && BaseInputConnection.getComposingSpanStart(text) >= 0);
        boolean rich = pointerEvents == 1 && getContext() instanceof AppActivity
                && ((AppActivity)getContext()).keepEditorKeyboard();
        return EditorInputPolicy.routesBackspace(rich, composing, before, after);
    }

    private boolean editorBackspace() {
        if (!editorInputPolicy.acceptBackspace(android.os.SystemClock.uptimeMillis())) return true;
        // One editor key command, not a change to the hidden input's cached
        // text. The editor owns selection deletion, graphemes, joins and undo;
        // its key handler also clears that cache in the normal versioned path.
        android.view.KeyEvent down = new android.view.KeyEvent(android.view.KeyEvent.ACTION_DOWN, android.view.KeyEvent.KEYCODE_DEL);
        boolean handled = mounter.host.dispatchKeyEvent(down);
        mounter.host.dispatchKeyEvent(new android.view.KeyEvent(android.view.KeyEvent.ACTION_UP, android.view.KeyEvent.KEYCODE_DEL));
        return handled;
    }

