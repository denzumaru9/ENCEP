package com.encep.app;

import org.junit.Test;

import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertTrue;

public class LocalConversationEngineTest {
    @Test
    public void respondsToGreeting() {
        assertTrue(LocalConversationEngine.respond("Halo ENCEP", 0).startsWith("Halo!"));
    }

    @Test
    public void wordContainingHaiDoesNotTriggerGreeting() {
        String reply = LocalConversationEngine.respond("Saya memahami pesan ini", 0);
        assertTrue(reply.contains("belum menemukan maksud"));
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
    public void unknownRequestGetsMessageSpecificClarification() {
        String reply = LocalConversationEngine.respond("jelaskan teori relativitas umum", 0);
        assertTrue(reply.contains("jelaskan teori relativitas umum"));
        assertTrue(reply.contains("belum menemukan maksud"));
    }

    @Test
    public void differentUnknownMessagesReceiveDifferentResponses() {
        String first = LocalConversationEngine.respond("coba", 0);
        String second = LocalConversationEngine.respond("ceritakan tentang astronomi", 0);
        assertTrue(first.contains("\"coba\""));
        assertTrue(second.contains("\"ceritakan tentang astronomi\""));
        assertNotEquals(first, second);
    }

    @Test
    public void randomLookingInputGetsSpecificRewritePrompt() {
        String reply = LocalConversationEngine.respond("dndkhke", 0);
        assertTrue(reply.contains("\"dndkhke\""));
        assertTrue(reply.contains("tulis ulang"));
    }

    @Test
    public void contextualFollowUpUsesPreviousConversation() {
        java.util.List<SmartIntelligenceContract.ContextItem> context =
                java.util.Arrays.asList(
                        new SmartIntelligenceContract.ContextItem(
                                "Pengguna: perbaiki tampilan aplikasi",
                                SmartIntelligenceContract.ContextSource.CONVERSATION, true));
        String reply = LocalConversationEngine.respond("perbaiki itu", 0, context);
        assertTrue(reply != null && !reply.trim().isEmpty());
        assertTrue(reply.contains("perbaiki") || reply.contains("jelaskan")
                || reply.contains("langkah"));
    }
}
