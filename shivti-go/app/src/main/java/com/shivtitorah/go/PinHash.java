package com.shivtitorah.go;

import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

final class PinHash {
    static String create(String pin) {
        if (pin == null || !pin.matches("[0-9]{6,12}")) throw new IllegalArgumentException("Use 6–12 digits.");
        byte[] salt = new byte[16]; new SecureRandom().nextBytes(salt);
        return Base64.getEncoder().encodeToString(salt) + ":" + Base64.getEncoder().encodeToString(derive(pin, salt));
    }
    static boolean matches(String pin, String encoded) {
        try {
            String[] parts = encoded.split(":");
            return parts.length == 2 && MessageDigest.isEqual(derive(pin, Base64.getDecoder().decode(parts[0])), Base64.getDecoder().decode(parts[1]));
        } catch (RuntimeException e) { return false; }
    }
    private static byte[] derive(String pin, byte[] salt) {
        PBEKeySpec spec = new PBEKeySpec(pin.toCharArray(), salt, 120_000, 256);
        try { return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded(); }
        catch (Exception e) { throw new IllegalStateException("PIN protection unavailable", e); }
        finally { spec.clearPassword(); }
    }
}

