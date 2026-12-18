package com.encep.app;

import org.junit.Test;

import static org.junit.Assert.assertTrue;

public class LocalConversationEngineTest {
    @Test
    public void respondsToGreeting() {
        assertTrue(LocalConversationEngine.respond("Halo ENCEP", 0).startsWith("Halo!"));
    }

    @Test
    public void wordContainingHaiDoesNotTriggerGreeting() {
        String reply = LocalConversationEngine.respond("Saya memahami pesan ini", 0);
        assertTrue(reply.contains("kemampuan memahami bahasa saya masih terbatas"));
    }

    @Test
    public void helpListsSupportedCommands() {
        String reply = LocalConversationEngine.respond("bantuan", 0);
        assertTrue(reply.contains("buat tugas: judul tugas"));
        assertTrue(reply.contains("daftar tugas"));
    }

    @Test
    public void taskCountIsIncludedInResponse() {
        assertTrue(LocalConversationEngine.respond("berapa tugas saya", 3).contains("Ada 3 tugas"));
    }

    @Test
    public void emptyInputGetsUsefulPrompt() {
        assertTrue(LocalConversationEngine.respond("   ", 0).contains("masih kosong"));
    }

    @Test
    public void unknownRequestGetsHonestFallback() {
        assertTrue(LocalConversationEngine.respond("jelaskan teori relativitas umum", 0)
                .contains("belum memakai AI generatif"));
    }

    @Test
    public void offlineAndThanksCommandsWork() {
        assertTrue(LocalConversationEngine.respond("koneksi offline", 0).contains("offline-first"));
        assertTrue(LocalConversationEngine.respond("terima kasih", 0).contains("Sama-sama"));
        assertTrue(LocalConversationEngine.respond("apa kabar", 0).contains("Sistem lokal berjalan"));
    }
}
