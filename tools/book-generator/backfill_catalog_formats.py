"""Backfill missing Word and EPUB files from the existing private PDF catalog."""

import argparse
import hashlib
import re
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
COVERS = "/rest/v1/book_covers"

# Checksums from the approved corrected-cover PDF archive.
CORRECTED_PDFS = {
    "thepersonwhowastiredofbeingstrong": "63d4cada3175ae357bb7fde24524c8618aa015cfb7cdc028f6454d829b814d31",
    "theworldwethoughtwesaw": "eee2ce8a5e350ab429e3d76a70992ce2b703ba8392122aade107ce453b072e26",
    "anunknownpartoflife": "c0362b5f540b136d576d1b01a37fe7bc530e031289f0e681230297727d6c4f8d",
    "thepeoplewecouldntsave": "3741cb44cdbd22d997efd77e6ebe398c567d70344f327d6416b1aa08970445f2",
    "betweenbirthanddeath": "ec7e64e0b6a59a32ca6e20bb3a39853062d80a6dcf7dda61ccd6e0b5ff5179dc",
    "thethingswedidrightandstilllost": "e4e646b95b0d3dec0e74129575c1fc45bd3f15178dc427700df997a5c26b6cc9",
    "thelifeweforgotwhilebuildingalife": "a3b11f79a15ef3832c89bd4ca93b6f9aa483f012475daab5283fc70b9dc963c7",
    "theworldthatneverleavesusalone": "bb02fff50c04fda5182f5d8c4832f62fe8be2d16d3c3b499472ab01ad6e12bed",
    "thedistancebetweentwominds": "c7201f7dfa8c1b1740edaf29a784b1f01a655c379b20564394ef2320276fd1c3",
    "theenoughthatneverarrived": "4ef4af51e5f2606abb0070972682e4511b4cbdcb915fa02ee447071110bad1ae",
    "thelastshift": "1d6973ad6f7b8a7f6fb96242200dc388a89f6b96f427da23f73f8bbb75b66642",
    "thelastshiftpartii": "e86b7b7d0717aa0e41736cf738c8c85a099a8bc42be87656735ccf4343ab0f3c",
    "thequietistartedlivingwith": "aa5daa90914254eaaece9c838cd0c035967e5e8c509c14f68d3117f276a4dfa9",
    "theloopwithin": "0f1b1be01925453b9a017345b2757a2825bd0cd5f1e9e0ee9622ba34f4f26cd2",
    "whenunderstandingbegins": "fc7090deb47e4fe900763d24797e5081fcb5c482c3d8cd9051dc63777c68bc1b",
    "thefictionofawareness": "de37d72c398ecc3da812b3df4186480504e3d0081dda12db6d7042b6552e5719",
    "thefictionofmeaning": "82f7eea03bebf36f76466328ee51758dbdfac53f67c7214f32a9db07004bfd29",
    "thefictionofbecoming": "b45fa57709356d5b708f115f3a8c5fe8cb08a304184a8802201564ccbbd5485c",
    "thefictionofthehuman": "354873d4351149b4c5e04b189fa578cfe2c35742e97ea7855affc73b8cf2bdfc",
    "theparadoxofawareness": "79128f50b9f12368c4596d83eb3fab73fc50e47edebae6cbae836d86ac6bee6e",
    "theparadoxofexplanation": "4dee82e7b7b4b88c3a5180eb883c5a04489f08961c107fb392359f37642599d7",
    "theendofinterpretation": "e2dbf2d59876836adfe6c663300a730a93ab165a7d1d06b267b8d194ad048e5c",
    "theparadoxofreality": "02b0149a37ffb8b69eed453fba124864f1148bd0f3d22d2dd2b8affaeb3d892a",
    "theparadoxofstillness": "1b26704332a0effe294569aa0d1b5a0c760402629c8679105c2a47ccf4b2509e"
}


def source_metadata():
    books = {}
    for path in (ROOT / "assets" / "books").rglob("book.json"):
        data = json.loads(path.read_text(encoding="utf-8-sig"))
        if data.get("slug"):
            books[data["slug"]] = data
    return books


def link_front_cover(book_id, slug, pdf, work):
    cover = render_pdf_page(pdf, 1, work / "front-cover", 150)
    size = validate_generated_artifact("cover", cover)
    path = f"published/{slug}/{uuid.uuid4()}/cover/{cover.name}"
    storage_upload("book-covers", path, cover, "image/png", max_bytes=artifact_size_limit("cover"))
    request(COVERS + "?on_conflict=book_id,cover_type", "POST", {
        "book_id": book_id, "cover_type": "front_cover", "storage_path": path,
        "file_name": cover.name, "mime_type": "image/png", "file_size": size,
    }, extra_headers={"Prefer": "resolution=ignore-duplicates,return=minimal"})
    print(f"{slug}: verified and linked front cover.", flush=True)
    return cover


def convert(book, pdf_record, missing, catalog, needs_cover):
    book_id = int(book["id"])
    slug = normalize_approved_slug(book["slug"])
    with tempfile.TemporaryDirectory(prefix="greyveil-format-backfill-") as temp:
        work = Path(temp)
        pdf = work / "source.pdf"
        manuscript = work / "source.docx"
        storage_download("book-files", pdf_record["storage_path"], pdf, max_bytes=artifact_size_limit("pdf"))
        cover = None
        if needs_cover:
            checksum = CORRECTED_PDFS.get(re.sub("[^a-z0-9]", "", book["title"].lower()))
            if checksum:
                with pdf.open("rb") as source:
                    if hashlib.file_digest(source, "sha256").hexdigest() != checksum:
                        raise RuntimeError("The stored PDF differs from the approved corrected-cover archive.")
            cover = link_front_cover(book_id, slug, pdf, work)
        if not missing:
            return

        metadata = catalog.get(slug, {})
        language = str(book.get("language") or metadata.get("language") or "en")
        pdf_to_manuscript(pdf, manuscript, language)
        author = (book.get("author") or metadata.get("author") or Document(manuscript).core_properties.author or "").strip()
        if not author:
            author = "Unknown author"
        if not cover:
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
    covers = request(COVERS + "?cover_type=eq.front_cover&select=book_id")
    covered = {row["book_id"] for row in covers}
    failures = []
    for row in pdfs:
        book_id = int(row["book_id"])
        if book_id % 4 != args.shard:
            continue
        missing = [kind for kind in FORMATS if (book_id, kind) not in existing]
        needs_cover = book_id not in covered
        if not missing and not needs_cover:
            continue
        try:
            books = request(f"/rest/v1/books?id=eq.{book_id}&select=*")
            if len(books) != 1:
                raise RuntimeError("Catalog book could not be found.")
            convert(books[0], row, missing, catalog, needs_cover)
        except Exception as err:
            failures.append(book_id)
            print(f"Book {book_id}: {err}", flush=True)
    print(f"PDF catalog size: {len(pdfs)}. Failed book IDs in shard: {failures}", flush=True)
    return int(bool(failures))


if __name__ == "__main__":
    raise SystemExit(main())

