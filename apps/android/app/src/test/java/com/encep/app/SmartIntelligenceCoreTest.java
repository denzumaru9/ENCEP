package com.encep.app;

import org.junit.Test;
import static org.junit.Assert.*;

public class SmartIntelligenceCoreTest {
    @Test
    public void testRespondGreeting() {
        String response = SmartIntelligenceCore.respond("halo", 0);
        assertNotNull(response);
        assertTrue(response.contains("ENCEP"));
    }

    @Test
    public void testRespondSecurityIntent() {
        String response = SmartIntelligenceCore.respond("periksa keamanan aplikasi ini", 0);
        assertNotNull(response);
        assertTrue(response.contains("KEAMANAN"));
        assertTrue(response.toUpperCase(java.util.Locale.ROOT).contains("SMART INTELLIGENCE CORE"));
    }

    @Test
    public void testRespondEmptyInput() {
        String response = SmartIntelligenceCore.respond("   ", 2);
        assertNotNull(response);
        assertTrue(response.contains("kosong"));
    }

    @Test
    public void testRespondSimulation() {
        String response = SmartIntelligenceCore.respond("mock: jalankan simulasi tes", 1);
        assertNotNull(response);
        assertTrue(response.length() > 0);
    }

    @Test
    public void testRespondTaskCount() {
        String response = SmartIntelligenceCore.respond("berapa tugas", 5);
        assertNotNull(response);
        assertTrue(response.contains("5"));
    }
}
