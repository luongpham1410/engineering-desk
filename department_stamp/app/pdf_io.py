"""只读导入、PDF 安全检查和页面可视区域元数据。"""
from dataclasses import dataclass
from pathlib import Path
import hashlib
import pymupdf as fitz

MM = 72 / 25.4
PAPER_MM = {"A0": (841, 1189), "A1": (594, 841), "A2": (420, 594),
            "A3": (297, 420), "A4": (210, 297)}


class PdfRejected(ValueError):
    pass


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with Path(path).open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def check_document(doc: fitz.Document) -> None:
    if not doc.is_pdf:
        raise PdfRejected("不是有效的 PDF 文件")
    if doc.needs_pass or doc.is_encrypted or doc.metadata.get("encryption"):
        raise PdfRejected("检测到密码保护或加密，请由授权人员提供未加密副本")
    if not doc.page_count:
        raise PdfRejected("PDF 没有页面")
    permission_mask = (fitz.PDF_PERM_PRINT | fitz.PDF_PERM_MODIFY | fitz.PDF_PERM_COPY |
                       fitz.PDF_PERM_ANNOTATE | fitz.PDF_PERM_FORM | fitz.PDF_PERM_ASSEMBLE |
                       fitz.PDF_PERM_PRINT_HQ)
    if doc.permissions & permission_mask != permission_mask:
        raise PdfRejected("PDF 存在权限限制，已拒绝处理")
    if doc.get_sigflags() > 0:
        raise PdfRejected("检测到数字签名或签名字段，已拒绝处理")
    # 检查整个对象表，涵盖未挂到页面 Widget 上的签名及认证签名。
    for xref in range(1, doc.xref_length()):
        if doc.xref_get_key(xref, "FT") == ("name", "/Sig"):
            raise PdfRejected("检测到签名字段，已拒绝处理")
        if doc.xref_get_key(xref, "ByteRange")[0] != "null":
            raise PdfRejected("检测到签名 ByteRange，已拒绝处理")
    if doc.xref_get_key(doc.pdf_catalog(), "Perms")[0] != "null":
        raise PdfRejected("检测到认证签名或文档权限字典，已拒绝处理")


@dataclass(frozen=True)
class PageInfo:
    number: int
    width_mm: float
    height_mm: float
    rotation: int
    paper: str
    media_box: tuple
    crop_box: tuple


@dataclass(frozen=True)
class PdfInfo:
    path: Path
    pages: tuple[PageInfo, ...]
    sha256: str

    @property
    def page_count(self):
        return len(self.pages)

    @property
    def summary(self):
        return " / ".join(dict.fromkeys(p.paper for p in self.pages))


def page_info(page: fitz.Page) -> PageInfo:
    width, height = page.rect.width / MM, page.rect.height / MM
    short, long = sorted((width, height))
    paper = next((name for name, (w, h) in PAPER_MM.items()
                  if abs(w - short) < 3 and abs(h - long) < 3),
                 f"自定义 {width:.1f}×{height:.1f} mm")
    paper += " 横向" if width > height else " 纵向"
    return PageInfo(page.number + 1, width, height, page.rotation, paper,
                    tuple(page.mediabox), tuple(page.cropbox))


def inspect_pdf(path: Path) -> PdfInfo:
    path = Path(path).resolve(strict=True)
    if path.suffix.lower() != ".pdf":
        raise PdfRejected("仅支持 .pdf 文件")
    before = sha256_file(path)
    with fitz.open(path) as doc:
        check_document(doc)
        pages = tuple(page_info(p) for p in doc)
    if sha256_file(path) != before:
        raise PdfRejected("读取期间源文件发生变化，请重新导入")
    return PdfInfo(path, pages, before)


def discover_pdfs(folder: Path) -> list[Path]:
    return sorted((p for p in Path(folder).rglob("*") if p.is_file() and
                   p.suffix.lower() == ".pdf"), key=lambda p: str(p).casefold())
