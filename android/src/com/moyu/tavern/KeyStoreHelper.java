package com.moyu.tavern;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * AndroidKeyStore AES/GCM 加密保存 DeepSeek API Key。
 * 明文 Key 只出现在 native 内存中；state 里保存的是哨兵值 __native_key__。
 * 密文写入应用私有的 SharedPreferences（不参与备份：allowBackup=false + data_extraction_rules）。
 */
public class KeyStoreHelper {
    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final String KEY_ALIAS = "moyu_api_key_aes_v1";
    private static final String PREFS_NAME = "moyu_secure";
    private static final String PREF_KEY = "api_key_enc_v1";
    private static final int GCM_TAG_BITS = 128;

    private final SharedPreferences prefs;

    public KeyStoreHelper(Context context) {
        this.prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private synchronized SecretKey getOrCreateKey() throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            KeyStore.Entry entry = ks.getEntry(KEY_ALIAS, null);
            if (entry instanceof KeyStore.SecretKeyEntry) {
                return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
            }
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE);
        generator.init(new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setRandomizedEncryptionRequired(true)
                .build());
        return generator.generateKey();
    }

    /** 加密保存 Key；空字符串等同 clearKey()。返回是否成功。 */
    public synchronized boolean saveKey(String plain) {
        if (plain == null || plain.isEmpty()) {
            clearKey();
            return true;
        }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
            byte[] iv = cipher.getIV();
            byte[] ct = cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            byte[] packed = new byte[1 + iv.length + ct.length];
            packed[0] = (byte) iv.length;
            System.arraycopy(iv, 0, packed, 1, iv.length);
            System.arraycopy(ct, 0, packed, 1 + iv.length, ct.length);
            return prefs.edit().putString(PREF_KEY, Base64.encodeToString(packed, Base64.NO_WRAP)).commit();
        } catch (Throwable t) {
            return false;
        }
    }

    /** 解密读取 Key；不存在或解密失败返回空字符串（不抛异常、不打印内容）。 */
    public synchronized String getKey() {
        try {
            String enc = prefs.getString(PREF_KEY, "");
            if (enc == null || enc.isEmpty()) return "";
            byte[] packed = Base64.decode(enc, Base64.NO_WRAP);
            if (packed.length < 1 + 12 + 16) return "";
            int ivLen = packed[0] & 0xFF;
            if (ivLen < 12 || ivLen > 32 || packed.length < 1 + ivLen + 16) return "";
            byte[] iv = new byte[ivLen];
            byte[] ct = new byte[packed.length - 1 - ivLen];
            System.arraycopy(packed, 1, iv, 0, ivLen);
            System.arraycopy(packed, 1 + ivLen, ct, 0, ct.length);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), new GCMParameterSpec(GCM_TAG_BITS, iv));
            return new String(cipher.doFinal(ct), StandardCharsets.UTF_8);
        } catch (Throwable t) {
            return "";
        }
    }

    public synchronized boolean hasKey() {
        return !getKey().isEmpty();
    }

    public synchronized void clearKey() {
        prefs.edit().remove(PREF_KEY).commit();
    }
}
