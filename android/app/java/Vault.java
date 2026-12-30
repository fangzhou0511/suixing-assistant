package cn.personal.codexassistant;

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

/** Each value is encrypted with its own platform-generated IV and authenticated key name. */
final class Vault {
    private static final String STORE="AndroidKeyStore", ALIAS="suixing.settings.v1";
    private final SharedPreferences prefs;
    Vault(Context c) { prefs = c.getSharedPreferences("protected_v1", Context.MODE_PRIVATE); }
    private SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance(STORE);
        ks.load(null);
        if(ks.containsAlias(ALIAS))return (SecretKey)ks.getKey(ALIAS,null);
        KeyGenerator gen=KeyGenerator.getInstance("AES",STORE);
        gen.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
          .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return gen.generateKey();
    }
    synchronized void put(String name, String value) throws Exception {
        SharedPreferences.Editor edit=prefs.edit();
        if(value.isEmpty())edit.remove(name);
        else {
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,key());
            cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));
            byte[] enc=cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            edit.putString(name,Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)+"."+Base64.encodeToString(enc,Base64.NO_WRAP));
        }
        if(!edit.commit())throw new IOException("无法保存设备设置");
    }
    synchronized String get(String name) throws Exception {
        String data = prefs.getString(name,"");
        if(data.isEmpty())return "";
        String[] pieces=data.split("\\.",2);
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(pieces[0],Base64.NO_WRAP)));
        cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(Base64.decode(pieces[1],Base64.NO_WRAP)),StandardCharsets.UTF_8);
    }
    synchronized void clear() throws Exception {
        if(!prefs.edit().clear().commit())throw new IOException("无法清除设备设置");
        KeyStore ks=KeyStore.getInstance(STORE);
        ks.load(null); ks.deleteEntry(ALIAS);
    }
}
