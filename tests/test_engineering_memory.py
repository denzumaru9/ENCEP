import tempfile
import unittest
from pathlib import Path

from engineering_memory import EngineeringMemory, mark_latest, record_run


class EngineeringMemoryTests(unittest.TestCase):
    def test_round_trip_and_recent_history_bound(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "memory.json"
            for i in range(35):
                record_run(path, task=f"task-{i}", summary=f"result-{i}", files=["apps/core.ts"], status="validated")
            memory = EngineeringMemory.read(path)
            self.assertEqual(len(memory.records), 30)
            mark_latest(path, "merged", "lint/typecheck/build and PR checks passed")
            self.assertEqual("merged", EngineeringMemory.read(path).records[-1]["status"])
            prompt = memory.to_prompt()
            self.assertIn("task-34", prompt)
            self.assertNotIn("task-0", prompt)

    def test_non_object_records_are_ignored(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "memory.json"
            path.write_text('{"records":[{"task":"valid"},null,"bad",42]}', encoding="utf-8")
            self.assertEqual([{"task": "valid"}], EngineeringMemory.read(path).records)

    def test_prompt_ignores_malformed_files_metadata(self):
        memory = EngineeringMemory([{"task": "example", "files": "not-a-list"}])
        prompt = memory.to_prompt()
        self.assertIn("task: example", prompt)
        self.assertIn("files: ", prompt)
        self.assertNotIn("files: n, o, t", prompt)

    def test_missing_or_corrupt_memory_falls_back_cleanly(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "missing.json"
            self.assertIn("No previous run memory", EngineeringMemory.read(path).to_prompt())
            path.write_text("{broken", encoding="utf-8")
            self.assertEqual([], EngineeringMemory.read(path).records)


if __name__ == "__main__":
    unittest.main()
