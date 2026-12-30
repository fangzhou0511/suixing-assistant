package cn.personal.codexassistant;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;

/** Versioned settings envelope. All KDF parameters and upper bounds are fixed by the version. */
final class BackupCipher5 {
    private static final byte[] HEADER="SuiXingSettings.1\n".getBytes(StandardCharsets.US_ASCII);
    private static final int SALT=16,NONCE=12,TAG=16,PREFIX=HEADER.length+SALT+NONCE;
    static final int LIMIT=96*1024;
    private static Cipher prepare(char[] password,byte[] record,int mode)throws GeneralSecurityException{
        PBEKeySpec spec=new PBEKeySpec(password,Arrays.copyOfRange(record,HEADER.length,HEADER.length+SALT),600000,256);
        byte[] raw=null;
        try{
            raw=SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(mode,new SecretKeySpec(raw,"AES"),new GCMParameterSpec(TAG*8,record,PREFIX-NONCE,NONCE));
            cipher.updateAAD(record,0,PREFIX);
            return cipher;
        }finally{spec.clearPassword();if(raw!=null)Arrays.fill(raw,(byte)0);}
    }
    static byte[] encrypt(byte[] data,char[] password)throws GeneralSecurityException{
        if(data.length==0||data.length+PREFIX+TAG>LIMIT)throw new GeneralSecurityException();
        byte[] record=new byte[PREFIX+data.length+TAG];
        byte[] random=new byte[SALT+NONCE];new SecureRandom().nextBytes(random);
        System.arraycopy(HEADER,0,record,0,HEADER.length);
        System.arraycopy(random,0,record,HEADER.length,random.length);
        int n=prepare(password,record,Cipher.ENCRYPT_MODE).doFinal(data,0,data.length,record,PREFIX);
        if(n!=data.length+TAG)throw new GeneralSecurityException();
        return record;
    }
    static byte[] decrypt(byte[] record,char[] password)throws GeneralSecurityException{
        if(record.length<=PREFIX+TAG||record.length>LIMIT||!Arrays.equals(Arrays.copyOf(record,HEADER.length),HEADER))
            throw new GeneralSecurityException();
        return prepare(password,record,Cipher.DECRYPT_MODE).doFinal(record,PREFIX,record.length-PREFIX);
    }
    private BackupCipher5(){}
}
