package com.longbridge.nsh;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.StandardCopyOption;
import java.util.Arrays;
import java.util.Collections;

/** Private workspace chunks only. No caller-supplied directory or arbitrary path. */
final class WorkspaceFiles {
    private static final int MAX_BYTES = 2 * 1024 * 1024;
    private final File root;
    WorkspaceFiles(File root) { this.root = root; }
    private File file(String name) throws IOException {
        if (name == null || !(name.equals("workspace.json") || name.matches("part-[a-z0-9-]+-[0-9]+\\.json") || name.matches("manifest-[a-z0-9-]+\\.tmp")))
            throw new IOException("工作区文件名无效");
        return new File(root, name);
    }
    Object execute(String operation, String name, String to, String text) throws IOException {
        if ("mkdir".equals(operation)) {
            Files.createDirectories(root.toPath()); return true;
        }
        if ("list".equals(operation)) {
            if (!root.exists()) return Collections.emptyList();
            String[] names = root.list();
            if (names == null) throw new IOException("无法列出工作区文件");
            return Arrays.asList(names);
        }
        File target = file(name);
        if ("read".equals(operation)) {
            try {
                if (Files.size(target.toPath()) > MAX_BYTES) throw new IOException("工作区分块过大");
                byte[] bytes = Files.readAllBytes(target.toPath());
                return StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();
            } catch (NoSuchFileException missing) { return null; }
        }
        if ("write".equals(operation)) {
            if (name.equals("workspace.json") || text == null) throw new IOException("只能写入未发布的工作区分块");
            byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
            if (bytes.length > MAX_BYTES) throw new IOException("工作区分块过大");
            try (FileOutputStream stream = new FileOutputStream(target)) { stream.write(bytes); stream.getFD().sync(); }
            return true;
        }
        if ("rename".equals(operation)) {
            if (!name.startsWith("manifest-") || !"workspace.json".equals(to)) throw new IOException("工作区索引发布参数无效");
            Files.move(target.toPath(), file(to).toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            return true;
        }
        if ("remove".equals(operation)) {
            if (name.equals("workspace.json")) throw new IOException("不能删除工作区索引");
            Files.deleteIfExists(target.toPath()); return true;
        }
        throw new IOException("不支持的工作区文件操作");
    }
}
