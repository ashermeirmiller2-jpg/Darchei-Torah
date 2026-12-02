package com.shivtitorah.go;

import org.junit.Test;
import static org.junit.Assert.*;

public class ListenerEditionTest {
    @Test public void regularEditionCannotClaimDeviceOwnership() {
        assertFalse(BuildConfig.DEVICE_EDITION);
        assertEquals("com.shivtitorah.listener", BuildConfig.APPLICATION_ID);
    }
}
