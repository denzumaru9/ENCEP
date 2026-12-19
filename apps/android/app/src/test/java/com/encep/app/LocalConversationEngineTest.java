package com.encep.app;

import org.junit.Test;
import static org.junit.Assert.*;

public class LocalConversationEngineTest {
    @Test
    public void testEmptyInput() {
        String reply = LocalConversationEngine.respondBasic("", 0);
        assertTrue(reply.contains("kosong"));
    }

    @Test
    public void testGreeting() {
        String reply = LocalConversationEngine.respondBasic("halo", 0);
        assertTrue(reply.contains("ENCEP"));
    }

    @Test
    public void testTaskListZero() {
        String reply = LocalConversationEngine.respondBasic("daftar tugas", 0);
        assertTrue(reply.contains("Belum ada tugas"));
    }

    @Test
    public void testTaskListNonZero() {
        String reply = LocalConversationEngine.respondBasic("jumlah tugas", 3);
        assertTrue(reply.contains("3 tugas"));
    }

    @Test
    public void testHelpCommand() {
        String reply = LocalConversationEngine.respondBasic("bantuan", 0);
        assertTrue(reply.contains("Fitur lokal ENCEP"));
    }
}
