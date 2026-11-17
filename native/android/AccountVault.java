package com.longbridge.nsh;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class AccountVault {
    private static final String ALIAS = "novel-editor.account-session.v1";

    static String execute(Context context, String op, String value) throws Exception {
        SharedPreferences prefs = context.getSharedPreferences("account-session", Context.MODE_PRIVATE);
        if ("clear".equals(op)) {
            if (!prefs.edit().clear().commit()) throw new IOException();
            return null;
        }
        String stored = prefs.getString("ciphertext", null);
        if ("read".equals(op) && stored == null) return null;
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        SecretKey key = (SecretKey)store.getKey(ALIAS, null);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        if ("read".equals(op)) {
            if (key == null) throw new IOException();
            String[] pair = stored.split("\\.", 2);
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, Base64.decode(pair[0], Base64.NO_WRAP)));
            return new String(cipher.doFinal(Base64.decode(pair[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
        }
        if (!"write".equals(op) || value == null || value.length() > 8192) throw new IOException();
        if (key == null) {
            KeyGenerator gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            gen.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
            key = gen.generateKey();
        }
        cipher.init(Cipher.ENCRYPT_MODE, key);
        String blob = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + "." +
            Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
        if (!prefs.edit().putString("ciphertext", blob).commit()) throw new IOException();
        return null;
    }
}
