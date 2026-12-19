import unittest
from independent_reviewer import validate_review


class IndependentReviewerGateTests(unittest.TestCase):
    def valid(self):
        return {
            "verdict": "PASS",
            "criteria": [{
                "criterion": "Feature handles the requested workflow end to end",
                "status": "PASS",
                "evidence": "Implementation path in apps/core.ts and regression test asserts returned result.",
            }],
            "findings": [],
            "test_gaps": [],
        }

    def test_accepts_evidenced_pass(self):
        ok, _ = validate_review(self.valid())
        self.assertTrue(ok)

    def test_fails_closed_on_reviewer_fail(self):
        data = self.valid()
        data["verdict"] = "FAIL"
        self.assertFalse(validate_review(data)[0])

    def test_requires_acceptance_criteria(self):
        data = self.valid()
        data["criteria"] = []
        self.assertFalse(validate_review(data)[0])

    def test_requires_concrete_evidence(self):
        data = self.valid()
        data["criteria"][0]["evidence"] = "looks good"
        self.assertFalse(validate_review(data)[0])

    def test_blocks_high_severity_and_test_gaps(self):
        data = self.valid()
        data["findings"] = [{"severity": "HIGH", "title": "Regression"}]
        self.assertFalse(validate_review(data)[0])
        data = self.valid()
        data["test_gaps"] = ["No regression test"]
        self.assertFalse(validate_review(data)[0])


if __name__ == "__main__":
    unittest.main()
