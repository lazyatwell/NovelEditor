package com.longbridge.nsh;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** System document picker: files live in the user-selected provider, outside
 * application storage, and survive uninstalling or updating this application. */
final class NovelEditorFiles {
    private static final int SAVE = 48031, OPEN = 48032;
    private static final int MAX_BYTES = 64 * 1024 * 1024;
    private final Activity activity;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private NshHostReply pending;
    private byte[] payload;
    private String filename;
    private int operation;
    boolean keepKeyboard;
    boolean customMenu;
    private long cursorTapUntil;
    private boolean keyboardSuppressed;
    private boolean closed;

    NovelEditorFiles(Activity activity, NshView view) {
        this.activity = activity;
        WorkspaceFiles workspace = new WorkspaceFiles(new java.io.File(activity.getFilesDir(), "workspace-v2"));
        view.handle("workspace.file", (data, reply) -> {
            if (closed) { reply.reject("工作区文件接口已关闭"); return; }
            io.execute(() -> {
                try {
                    String scope = stringProperty(data, "scope");
                    if (scope != null && !scope.matches("[a-f0-9]{32}")) throw new java.io.IOException("账号标识无效");
                    WorkspaceFiles target = scope == null ? workspace : new WorkspaceFiles(new java.io.File(activity.getFilesDir(), "account-" + scope));
                    Object result = target.execute(stringProperty(data, "operation"), stringProperty(data, "name"), stringProperty(data, "to"), stringProperty(data, "text"));
                    activity.runOnUiThread(() -> reply.resolve(result));
                } catch (Exception error) { activity.runOnUiThread(() -> reply.reject("工作区文件操作失败：" + error.getMessage())); }
            });
        });
        view.handle("account.vault", (data, reply) -> io.execute(() -> {
            try {
                String result = AccountVault.execute(activity, stringProperty(data, "operation"), stringProperty(data, "value"));
                activity.runOnUiThread(() -> reply.resolve(result));
            } catch (Exception error) { activity.runOnUiThread(() -> reply.reject("安全会话存储失败")); }
        }));
        view.handle("files.save", this::save);
        view.handle("files.open", (data, reply) -> open(reply));
        view.handle("editor.keepKeyboard", (data, reply) -> {
            keepKeyboard = Boolean.TRUE.equals(property(data, "enabled"));
            customMenu = keepKeyboard && Boolean.TRUE.equals(property(data, "customMenu"));
            cursorTapUntil = 0;
            keyboardSuppressed = false;
            reply.resolve(true);
        });
        view.handle("editor.cursorTap", (data, reply) -> {
            keyboardSuppressed = false;
            cursorTapUntil = android.os.SystemClock.uptimeMillis() + 400;
            reply.resolve(true);
        });
        view.handle("editor.keyboard", (data, reply) -> {
            boolean visible = Boolean.TRUE.equals(property(data, "visible"));
            android.view.View focused = activity.getCurrentFocus();
            android.widget.EditText input = focused instanceof android.widget.EditText
                    ? (android.widget.EditText)focused : findEditorInput(view);
            if (input == null) { reply.reject("没有可用的正文输入框。"); return; }
            android.view.inputmethod.InputMethodManager manager = (android.view.inputmethod.InputMethodManager)
                    activity.getSystemService(android.content.Context.INPUT_METHOD_SERVICE);
            if (manager == null) { reply.reject("无法访问输入法。"); return; }
            keyboardSuppressed = !visible;
            cursorTapUntil = visible ? android.os.SystemClock.uptimeMillis() + 400 : 0;
            // Do not blur, reset the selection, restart input or dispatch a text
            // transaction. Search fields and the editor retain their own focus.
            if (visible) {
                input.requestFocus();
                manager.showSoftInput(input, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT);
            } else manager.hideSoftInputFromWindow(input.getWindowToken(), 0);
            reply.resolve(true);
        });
    }

    private static android.widget.EditText findEditorInput(android.view.View root) {
        if (!root.isShown()) return null;
        if (root instanceof InputBox && ((InputBox)root).pointerEvents == 1) return ((InputBox)root).edit;
        if (root instanceof android.view.ViewGroup) {
            android.view.ViewGroup group = (android.view.ViewGroup)root;
            for (int index = group.getChildCount() - 1; index >= 0; index--) {
                android.widget.EditText found = findEditorInput(group.getChildAt(index));
                if (found != null) return found;
            }
        }
        return null;
    }

    boolean mayShowEditorKeyboard(android.view.View view) {
        if (!keepKeyboard) return true;
        if (keyboardSuppressed) return false;
        if (android.os.SystemClock.uptimeMillis() <= cursorTapUntil) return true;
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            android.view.WindowInsets insets = view.getRootWindowInsets();
            return insets != null && insets.isVisible(android.view.WindowInsets.Type.ime());
        }
        android.graphics.Rect visible = new android.graphics.Rect();
        view.getWindowVisibleDisplayFrame(visible);
        return view.getRootView().getHeight() - visible.bottom > 150 * view.getResources().getDisplayMetrics().density;
    }

    private static Object property(Object value, String key) {
        if (value instanceof Map) return ((Map<?, ?>)value).get(key);
        if (value instanceof org.json.JSONObject) return ((org.json.JSONObject)value).opt(key);
        return null;
    }

    private static String stringProperty(Object value, String key) {
        Object item = property(value, key);
        return item instanceof String ? (String)item : null;
    }

    private boolean begin(int request, NshHostReply reply) {
        if (closed) { reply.reject("文件窗口已关闭，请重新打开应用。"); return false; }
        if (pending != null) { reply.reject("请先完成或取消当前文件操作。"); return false; }
        pending = reply; operation = request;
        return true;
    }

    private void save(Object data, NshHostReply reply) {
        Object name = property(data, "filename"), content = property(data, "content"), mime = property(data, "mime");
        if (!(name instanceof String) || !(content instanceof String) || !(mime instanceof String)) {
            reply.reject("导出文件参数无效。"); return;
        }
        byte[] bytes = ((String)content).getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_BYTES) { reply.reject("导出文件超过 64 MiB，请先整理历史记录。"); return; }
        if (!begin(SAVE, reply)) return;
        payload = bytes;
        filename = ((String)name).replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
        if (filename.trim().isEmpty()) filename = "novel-editor-backup.json";
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(((String)mime).split(";")[0]);
        intent.putExtra(Intent.EXTRA_TITLE, filename);
        launch(intent, SAVE);
    }

    private void open(NshHostReply reply) {
        if (!begin(OPEN, reply)) return;
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        // Providers do not consistently label JSON files with the same MIME.
        // The application validates the format and all fields before importing.
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, false);
        launch(intent, OPEN);
    }

    private void launch(Intent intent, int request) {
        try { activity.startActivityForResult(intent, request); }
        catch (Exception error) { finish(null, "无法打开系统文件窗口：" + error.getMessage()); }
    }

    boolean onActivityResult(int request, int result, Intent data) {
        if (request != SAVE && request != OPEN) return false;
        if (pending == null || request != operation) return true;
        if (result != Activity.RESULT_OK || data == null || data.getData() == null) { finish(null, null); return true; }
        Uri uri = data.getData();
        byte[] bytes = payload;
        String suggested = filename;
        io.execute(() -> {
            try {
                Object value;
                if (request == SAVE) {
                    try (OutputStream stream = activity.getContentResolver().openOutputStream(uri, "wt")) {
                        if (stream == null) throw new java.io.IOException("无法写入所选文件");
                        stream.write(bytes); stream.flush();
                    }
                    value = displayName(uri, suggested);
                } else {
                    try (InputStream stream = activity.getContentResolver().openInputStream(uri);
                         ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
                        if (stream == null) throw new java.io.IOException("无法读取所选文件");
                        byte[] block = new byte[32768];
                        int n;
                        while ((n = stream.read(block)) != -1) {
                            if (buffer.size() + n > MAX_BYTES) throw new java.io.IOException("备份超过 64 MiB");
                            buffer.write(block, 0, n);
                        }
                        value = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                            .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(buffer.toByteArray())).toString();
                    }
                }
                activity.runOnUiThread(() -> finish(value, null));
            } catch (Exception error) {
                activity.runOnUiThread(() -> finish(null, (request == SAVE ? "文件保存失败：" : "备份读取失败（请使用 UTF-8 JSON）：") + error.getMessage()));
            }
        });
        return true;
    }

    private String displayName(Uri uri, String fallback) {
        try (Cursor cursor = activity.getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) return cursor.getString(0);
        } catch (Exception ignored) { /* Saving succeeded even if the provider omits its display name. */ }
        return fallback;
    }

    private void finish(Object value, String error) {
        NshHostReply reply = pending;
        pending = null; payload = null; filename = null; operation = 0;
        if (reply == null) return;
        if (error == null) reply.resolve(value); else reply.reject(error);
    }

    void close() {
        closed = true; keepKeyboard = false;
        finish(null, "文件操作已中止，请重新尝试。");
        io.shutdown();
    }
}
