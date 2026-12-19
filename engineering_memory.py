"""Small, bounded durable memory for ENCEP's autonomous engineering runs."""
import json
from datetime import datetime, timezone
from pathlib import Path

MAX_RECORDS = 30
MAX_TEXT = 1600


class EngineeringMemory:
    def __init__(self, records=None):
        self.records = list(records or [])[-MAX_RECORDS:]

    @classmethod
    def read(cls, path):
        try:
            data = json.loads(Path(path).read_text(encoding="utf-8"))
            records = data.get("records", []) if isinstance(data, dict) else []
            return cls([item for item in records if isinstance(item, dict)] if isinstance(records, list) else [])
        except (OSError, ValueError, TypeError):
            return cls()

    def to_prompt(self, max_chars=12000):
        if not self.records:
            return "No previous run memory. Establish a baseline and record concrete results."
        lines = []
        for item in reversed(self.records):
            if not isinstance(item, dict):
                continue
            lines.append(
                "- " + str(item.get("timestamp", "")) + " | " +
                str(item.get("status", "")) + " | task: " +
                str(item.get("task", ""))[:MAX_TEXT] + " | result: " +
                str(item.get("summary", ""))[:MAX_TEXT] + " | files: " +
                ", ".join(str(x) for x in item.get("files", [])[:16]) + " | feedback: " +
                str(item.get("feedback", ""))[:MAX_TEXT]
            )
        return "\n".join(lines)[:max_chars]

    def append(self, record):
        self.records.append(record)
        self.records = self.records[-MAX_RECORDS:]

    def write(self, path):
        target = Path(path)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps({"schema": 1, "records": self.records}, indent=2) + "\n", encoding="utf-8")


def load_memory(path):
    return EngineeringMemory.read(path)


def record_run(path, *, task, summary, files, validation_feedback="", status="patch_generated"):
    memory = load_memory(path)
    memory.append({
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "status": status,
        "task": str(task)[:MAX_TEXT],
        "summary": str(summary)[:MAX_TEXT],
        "files": list(files)[:16],
        "feedback": str(validation_feedback)[:MAX_TEXT],
    })
    memory.write(path)


def mark_latest(path, status, feedback=""):
    memory = load_memory(path)
    if memory.records:
        memory.records[-1]["status"] = str(status)[:80]
        memory.records[-1]["feedback"] = str(feedback)[:MAX_TEXT]
        memory.write(path)
    return bool(memory.records)
