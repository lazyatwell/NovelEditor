import com.android.zipflinger.BytesSource;
import com.android.zipflinger.ZipArchive;
import com.android.zipflinger.ZipSource;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

// Host-side JDK tool only. Zipflinger is bundled with Android SDK command-line tools.
class OptimizeApk {
    static final String MANIFEST = "AndroidManifest.xml";

    // Preserve the compiled XML and resource IDs. Follow the ResXMLTree resource
    // map to the typed android:extractNativeLibs boolean, independent of string order.
    static byte[] enableExtraction(byte[] xml) {
        ByteBuffer b = ByteBuffer.wrap(xml).order(ByteOrder.LITTLE_ENDIAN);
        if (b.getInt(0) != 0x00080003 || b.getInt(4) != xml.length)
            throw new IllegalArgumentException("Invalid binary Android manifest");
        int name = -1, value = -1;
        for (int pos = 8, size; pos < xml.length; pos += size) {
            int type = b.getShort(pos), header = b.getShort(pos + 2);
            size = b.getInt(pos + 4);
            if (header < 8 || size < header || size > xml.length - pos)
                throw new IllegalArgumentException("Invalid XML chunk");
            int ext = pos + header;
            if (type == 0x0180) { // RES_XML_RESOURCE_MAP_TYPE
                for (int p = ext; p < pos + size; p += 4)
                    if (b.getInt(p) == 0x010104ea) name = (p - ext) / 4;
            } else if (type == 0x0102 && name >= 0) { // RES_XML_START_ELEMENT_TYPE
                int first = ext + b.getShort(ext + 8);
                int stride = b.getShort(ext + 10), count = b.getShort(ext + 12);
                if (first < ext + 20 || stride < 20 || count < 0 || first + stride * count > pos + size)
                    throw new IllegalArgumentException("Invalid XML attributes");
                for (int i = 0, p = first; i < count; i++, p += stride) {
                    if (b.getInt(p + 4) != name) continue;
                    if (value >= 0 || b.getInt(p + 8) != -1 || b.get(p + 15) != 0x12 || b.getInt(p + 16) != 0)
                        throw new IllegalArgumentException("Unexpected extractNativeLibs attribute");
                    value = p + 16;
                }
            }
        }
        if (value < 0) throw new IllegalArgumentException("Missing extractNativeLibs attribute");
        b.putInt(value, -1);
        return xml;
    }

    static void zopfli(String zipalign, Path input, Path output) throws Exception {
        int status = new ProcessBuilder(zipalign, "-z", "4", input.toString(), output.toString())
            .inheritIO().start().waitFor();
        if (status != 0) throw new IOException("zipalign -z failed: " + status);
    }

    // Cache each ABI independently. Only copy the selected DEFLATE stream, never
    // other cache entries, and compare the finished APK contents before signing.
    static void addLibrary(ZipArchive out, String name, byte[] bytes, Path cache, Path work, String zipalign) throws Exception {
        String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        Path file = cache.resolve(hash + ".zip");
        if (!Files.exists(file)) {
            System.out.println("Zopfli: " + name + " (first build may take several minutes)");
            Path input = work.resolve(hash + ".zip"), result = work.resolve(hash + ".compressed");
            try (var zip = new ZipArchive(input)) {
                zip.add(new BytesSource(bytes, "libnsh.so", 1));
            }
            zopfli(zipalign, input, result);
            Files.move(result, file, StandardCopyOption.REPLACE_EXISTING);
        }
        var lib = new ZipSource(file);
        lib.select("libnsh.so", name);
        out.add(lib);
    }

    static boolean signature(String name) {
        return name.matches("(?i)META-INF/(MANIFEST[.]MF|[^/]+[.](SF|RSA|DSA|EC))");
    }

    public static void main(String[] args) throws Exception {
        Path apk = Path.of(args[0]), work = Path.of(args[1]), cache = Files.createDirectories(Path.of(args[2]));
        String zipalign = args[3];
        Path app = work.resolve("app.zip"), small = work.resolve("small.zip"), output = work.resolve("unsigned.apk");
        try (var original = new ZipFile(apk.toFile())) {
            var source = new ZipSource(apk);
            byte[] manifest = enableExtraction(original.getInputStream(original.getEntry(MANIFEST)).readAllBytes());
            var libs = source.entries().keySet().stream().filter(n -> n.matches("lib/[^/]+/[^/]+[.]so")).toList();
            if (libs.isEmpty()) throw new IOException("No native libraries in APK");
            try (var zip = new ZipArchive(app)) {
                for (String name : source.entries().keySet()) {
                    if (signature(name) || name.equals(MANIFEST) || libs.contains(name)) continue;
                    source.select(name, name);
                }
                zip.add(source);
                zip.add(new BytesSource(manifest, MANIFEST, 9));
            }
            zopfli(zipalign, app, small);
            try (var zip = new ZipArchive(output)) {
                var payload = new ZipSource(small);
                for (String name : payload.entries().keySet()) payload.select(name, name);
                zip.add(payload);
                for (String name : libs)
                    addLibrary(zip, name, original.getInputStream(original.getEntry(name)).readAllBytes(), cache, work, zipalign);
            }
            try (var packed = new ZipFile(output.toFile())) {
                for (var entry : original.stream().toList()) {
                    String name = entry.getName();
                    if (signature(name)) continue;
                    var copy = packed.getEntry(name);
                    byte[] expected = name.equals(MANIFEST) ? manifest : original.getInputStream(entry).readAllBytes();
                    if (copy == null || copy.getSize() != expected.length
                        || (!name.equals(MANIFEST) && copy.getCrc() != entry.getCrc())
                        || !Arrays.equals(expected, packed.getInputStream(copy).readAllBytes())
                        || (libs.contains(name) && copy.getMethod() != ZipEntry.DEFLATED))
                        throw new IOException("APK payload mismatch: " + name);
                }
            }
        }
    }
}
