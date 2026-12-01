"""Backfill missing Word and EPUB files from the existing private PDF catalog."""

import argparse
import json
import tempfile
import uuid
from pathlib import Path

from docx import Document
from greyveil.qa import OutputQaReport, expected_unit_markers, validate_docx, validate_epub, validate_ordered_markers
from run_generation_worker import (
    ROOT, MIMES, artifact_size_limit, generate_book_main, import_docx, load_book,
    normalize_approved_slug, pdf_to_manuscript, render_pdf_page, request,
    storage_download, storage_upload, validate_generated_artifact,
)

FORMATS = ("docx", "epub")
FILES = "/rest/v1/book_files"


def source_metadata():
    books = {}
    for path in (ROOT / "assets" / "books").rglob("book.json"):
        data = json.loads(path.read_text(encoding="utf-8-sig"))
        if data.get("slug"):
            books[data["slug"]] = data
    return books


def convert(book, pdf_record, missing, catalog):
    book_id = int(book["id"])
    slug = normalize_approved_slug(book["slug"])
    with tempfile.TemporaryDirectory(prefix="greyveil-format-backfill-") as temp:
        work = Path(temp)
        pdf = work / "source.pdf"
        manuscript = work / "source.docx"
        storage_download("book-files", pdf_record["storage_path"], pdf, max_bytes=artifact_size_limit("pdf"))
        metadata = catalog.get(slug, {})
        language = str(book.get("language") or metadata.get("language") or "en")
        pdf_to_manuscript(pdf, manuscript, language)
        author = (book.get("author") or metadata.get("author") or Document(manuscript).core_properties.author or "").strip()
        if not author:
            author = "Unknown author"
        cover = render_pdf_page(pdf, 1, work / "cover", 150)
        repository = work / "repository"
        outputs = work / "outputs"
        result = import_docx(
            ROOT, manuscript, design_from="the-last-shift", cover_path=cover,
            metadata_overrides={"title": book["title"], "author": author, "language": language},
            workspace_root=repository, approved_slug=slug,
        )
        if result.status != "imported":
            raise RuntimeError(result.error or "Manuscript import did not complete.")
        model = load_book(repository, slug)
        report = OutputQaReport()
        markers = expected_unit_markers(model)
        artifacts = {}
        for kind in missing:
            if generate_book_main([slug, f"--{kind}", "--repo-root", str(repository), "--output-dir", str(outputs)]):
                raise RuntimeError(f"Could not generate {kind}.")
            name = f"{slug}-print-editable.docx" if kind == "docx" else f"{slug}.epub"
            artifact = outputs / kind / name
            size = validate_generated_artifact(kind, artifact)
            validator = validate_docx if kind == "docx" else validate_epub
            text = validator(model, artifact, report)
            if not text.strip():
                report.errors.append(f"{kind} has no readable content.")
            else:
                validate_ordered_markers(kind.upper(), text, markers, report)
            artifacts[kind] = (artifact, size)
        if report.errors:
            raise RuntimeError("; ".join(report.errors))

        batch = uuid.uuid4()
        rows = []
        for kind, (artifact, size) in artifacts.items():
            path = f"published/{slug}/{batch}/{kind}/{artifact.name}"
            storage_upload("book-files", path, artifact, MIMES[kind], max_bytes=artifact_size_limit(kind))
            rows.append({"book_id": book_id, "file_type": kind, "storage_path": path,
                         "file_name": artifact.name, "mime_type": MIMES[kind], "file_size": size})
        request(FILES + "?on_conflict=book_id,file_type", "POST", rows,
                extra_headers={"Prefer": "resolution=ignore-duplicates,return=minimal"})
        print(f"{slug}: verified and linked {', '.join(missing)}.", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--shard", type=int, choices=range(4), required=True)
    args = parser.parse_args()
    catalog = source_metadata()
    pdfs = request(FILES + "?file_type=eq.pdf&select=book_id,storage_path&order=book_id")
    if len(pdfs) < 24:
        raise RuntimeError(f'Expected at least 24 Greyveil PDFs; found {len(pdfs)}. No files were written.')
    files = request(FILES + "?file_type=in.(docx,epub)&select=book_id,file_type")
    existing = {(row["book_id"], row["file_type"]) for row in files}
    failures = []
    for row in pdfs:
        book_id = int(row["book_id"])
        if book_id % 4 != args.shard:
            continue
        missing = [kind for kind in FORMATS if (book_id, kind) not in existing]
        if not missing:
            continue
        try:
            books = request(f"/rest/v1/books?id=eq.{book_id}&select=*")
            if len(books) != 1:
                raise RuntimeError("Catalog book could not be found.")
            convert(books[0], row, missing, catalog)
        except Exception as err:
            failures.append(book_id)
            print(f"Book {book_id}: {err}", flush=True)
    print(f"PDF catalog size: {len(pdfs)}. Failed book IDs in shard: {failures}", flush=True)
    return int(bool(failures))


if __name__ == "__main__":
    raise SystemExit(main())

