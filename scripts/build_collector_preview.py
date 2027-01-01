"""Package the current report and the four-page design study in one offline file."""
from pathlib import Path
import json

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "output"
source = (OUT / "2026-hextech-annual-report.html").read_text(encoding="utf-8")
study = (HERE / "collector_pages.html").read_text(encoding="utf-8")
study = study.replace("/* OPENING_STYLES */", (HERE / "collector_pages.css").read_text(encoding="utf-8"))
study = study.replace("/* OPENING_RENDERER */", (HERE / "collector_pages.js").read_text(encoding="utf-8"))
shell = (HERE / "collector_compare.html").read_text(encoding="utf-8")
if "const REPORT_DATA =" not in source or "</body>" not in source:
    raise ValueError("Unexpected annual report format")
bundle = json.dumps([source, study], ensure_ascii=False).replace("<", r"\u003c")
(OUT / "2026-hextech-collector.html").write_text(
    shell.replace("__BUNDLE__", bundle), encoding="utf-8"
)
