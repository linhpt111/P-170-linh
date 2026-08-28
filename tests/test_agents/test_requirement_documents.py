"""Requirement documents must actually yield their text.

Both extractors swallow their exceptions and fall back to `metadata_only`, so a
missing parser degrades silently rather than failing. These tests assert the text
comes out, which is the only way that regression is visible.
"""

from io import BytesIO
from zipfile import ZipFile

import pytest
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from src.agents.planning import PlanningStore

REQUIREMENT = "Mask every email and phone column. Check that customer_id is unique."


@pytest.fixture
def store(tmp_path, monkeypatch):
    from src.agents.persistence import AgentRepository

    repository = AgentRepository(database_path=f"sqlite:///{tmp_path / 'docs.db'}")
    return PlanningStore(repository=repository)


def _pdf_bytes(text: str) -> bytes:
    buffer = BytesIO()
    document = canvas.Canvas(buffer, pagesize=A4)
    document.drawString(72, 720, text)
    document.save()
    return buffer.getvalue()


def _docx_bytes(text: str) -> bytes:
    buffer = BytesIO()
    with ZipFile(buffer, "w") as archive:
        archive.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="xml" ContentType="application/xml"/></Types>',
        )
        archive.writestr(
            "word/document.xml",
            '<?xml version="1.0"?>'
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            f"<w:body><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:body></w:document>",
        )
    return buffer.getvalue()


def test_pdf_requirements_are_extracted(store):
    document = store.ingest_document("tester", "requirements.pdf", "application/pdf", _pdf_bytes(REQUIREMENT))

    assert document.status == "ingested"
    assert "Mask every email" in document.extracted_text
    assert document.summary


def test_docx_requirements_are_extracted(store):
    document = store.ingest_document(
        "tester",
        "requirements.docx",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        _docx_bytes(REQUIREMENT),
    )

    assert document.status == "ingested"
    assert "customer_id is unique" in document.extracted_text


def test_extracted_text_is_masked_before_storage(store):
    document = store.ingest_document(
        "tester",
        "contact.pdf",
        "application/pdf",
        _pdf_bytes("Escalate to alice@example.com for approval."),
    )

    # The stored copy feeds agent context, so it must not carry a raw address.
    assert "alice@example.com" not in document.extracted_text
    assert "al***@example.com" in document.extracted_text


def test_an_unsupported_type_is_kept_as_metadata_only(store):
    document = store.ingest_document("tester", "diagram.png", "image/png", b"\x89PNG\r\n\x1a\n")

    assert document.status == "metadata_only"
    assert document.extracted_text == ""
