package com.encep.app;

import org.junit.Test;
import java.util.List;
import static org.junit.Assert.*;

public class SmartMockEngineTest {
    @Test public void routesSecurityRequestToSecurityAndQa() {
        List<String> selected = new SmartMockEngine().selectSpecialists("Lakukan audit keamanan server");
        assertTrue(selected.contains("security-engineer"));
        assertTrue(selected.contains("qa-tester"));
    }

    @Test public void routesAndroidRequestToAppDeveloper() {
        List<String> selected = new SmartMockEngine().selectSpecialists("Perbaiki aplikasi Android mobile");
        assertTrue(selected.contains("app-developer"));
        assertTrue(selected.contains("qa-tester"));
    }

    @Test public void simulationIsExplicitAndDoesNotClaimExecution() {
        String result = new SmartMockEngine().simulate("Buat website toko online");
        assertTrue(result.contains("SIMULASI MOCK"));
        assertTrue(result.contains("mock.analysis"));
        assertTrue(result.contains("bukan deliverable implementasi"));
        assertTrue(result.contains("tidak ada panggilan AI"));
    }
}
