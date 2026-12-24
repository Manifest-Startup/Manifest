"""A pitch deck as a PowerPoint or PDF file (ADR 0032).

Both files come from one layout: slides are parsed once, and text is measured once (Helvetica and
Arial share their widths), so a long slide is set smaller by the same amount in each.
"""

from __future__ import annotations

import io
import re
import unicodedata
from dataclasses import dataclass, field
from xml.sax.saxutils import escape

FORMATS = {
    "pdf": "application/pdf",
    "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
}
WIDTH, HEIGHT, MARGIN = 960, 540, 73  # points, 16:9
BODY_TOP, BODY_HEIGHT = 148, 335
TEXT_WIDTH = WIDTH - 2 * MARGIN
INK, BODY, MUTED, RULE = "1D1D1F", "424245", "86868B", "D2D2D7"
MIN_SCALE = 0.3

_SLIDE = re.compile(r"^#{1,6}\s+Slide\s+\d+:\s*(.+)$", re.IGNORECASE)
_COVER_LABEL = re.compile(
    r"^(title|cover|title slide|cover slide|intro|introduction)$", re.IGNORECASE
)
_ITEM = re.compile(r"^(?:[-*+]|(\d+)[.)])\s+(.*)$")
_ARROWS = str.maketrans({"→": "->", "←": "<-", "⇒": "=>", "≥": ">=", "≤": "<=", "\u2011": "-"})

Runs = list[tuple[str, bool]]


@dataclass
class Block:
    kind: str  # text, bullet, number or table
    runs: Runs = field(default_factory=list)
    number: str = ""
    rows: list[list[Runs]] = field(default_factory=list)


@dataclass
class Slide:
    title: str
    blocks: list[Block]
    cover: bool


def _runs(text: str) -> Runs:
    text = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"\[\[(?:[^\]|]+\|)?([^\]]+)\]\]", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"<[^>]+>", " ", text).replace("`", "")
    runs = []
    for i, part in enumerate(re.split(r"\*\*(.+?)\*\*", text)):
        part = re.sub(r"(?<![\w*])[*_](\S(?:.*?\S)?)[*_](?![\w*])", r"\1", part)
        if part:
            runs.append((part, i % 2 == 1))
    return runs


def _blocks(lines: list[str]) -> list[Block]:
    blocks: list[Block] = []
    paragraph: list[str] = []

    def flush() -> None:
        if paragraph:
            blocks.append(Block("text", _runs(" ".join(paragraph))))
            paragraph.clear()

    for raw in lines:
        line = raw.strip().lstrip(">").strip()
        item = _ITEM.match(line)
        if not line or line.startswith("```") or re.fullmatch(r"[-*_]{3,}", line):
            flush()
        elif line.startswith("|"):
            flush()
            cells = re.split(r"(?<!\\)\|", line.strip("|"))
            if all(re.fullmatch(r"\s*:?-+:?\s*", cell) for cell in cells):
                continue
            row = [_runs(cell.strip().replace("\\|", "|")) for cell in cells]
            if not blocks or blocks[-1].kind != "table":
                blocks.append(Block("table"))
            blocks[-1].rows.append(row)
        elif item:
            flush()
            kind = "number" if item.group(1) else "bullet"
            blocks.append(Block(kind, _runs(item.group(2)), item.group(1) or ""))
        elif line.startswith("#"):
            flush()
            blocks.append(Block("text", [(line.lstrip("#").strip(), True)]))
        else:
            paragraph.append(line)
    flush()
    for block in blocks:
        width = max((len(row) for row in block.rows), default=0)
        for row in block.rows:
            row.extend([] for _ in range(width - len(row)))
    return blocks


def parse(title: str, deck: str) -> list[Slide]:
    found: list[tuple[str, list[str]]] = []
    for line in deck.splitlines():
        heading = _SLIDE.match(line.strip())
        if heading:
            found.append((heading.group(1).strip(), []))
        elif found:
            found[-1][1].append(line)
    slides = []
    for i, (name, lines) in enumerate(found):
        plain = "".join(text for text, _ in _runs(name))
        cover = i == 0
        slides.append(
            Slide(title if cover and _COVER_LABEL.match(plain) else plain, _blocks(lines), cover)
        )
    return slides


def _latin(text: str) -> str:
    """Text the PDF's built-in font can draw. Symbols it lacks are dropped; letters never are."""
    out = []
    for char in text.translate(_ARROWS):
        try:
            char.encode("cp1252")
            out.append(char)
        except UnicodeEncodeError:
            if unicodedata.category(char)[0] in "LMN":
                raise ValueError(
                    "The PDF can't show some of this deck's letters. Ask for pptx instead, "
                    "or open the deck in Manifest and choose PDF there."
                ) from None
    return "".join(out)


def _measurable(text: str) -> str:
    return text.encode("cp1252", "replace").decode("cp1252").replace("?", "M")


def _markup(runs: Runs, clean) -> str:
    return "".join(
        f"<b>{escape(clean(text))}</b>" if bold else escape(clean(text)) for text, bold in runs
    )


def _flowable(block: Block, scale: float, clean, size: float = 22, color: str = BODY):
    from reportlab.lib.colors import HexColor
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.platypus import Paragraph, Table, TableStyle

    size *= scale

    def paragraph(runs, font_size, indent=0.0, mark="", font="Helvetica"):
        style = ParagraphStyle(
            "slide",
            fontName=font,
            fontSize=font_size,
            leading=font_size * 1.35,
            textColor=HexColor(f"#{color}"),
            leftIndent=indent,
            bulletFontSize=font_size,
            bulletColor=HexColor(f"#{MUTED}"),
        )
        return Paragraph(_markup(runs, clean), style, bulletText=mark or None)

    if block.kind == "table":
        cell_size = size * 0.86
        rows = [
            [paragraph(c, cell_size, font="Helvetica-Bold" if i == 0 else "Helvetica") for c in row]
            for i, row in enumerate(block.rows)
        ]
        table = Table(rows, colWidths=[TEXT_WIDTH / len(rows[0])] * len(rows[0]))
        table.setStyle(
            TableStyle(
                [
                    ("LINEBELOW", (0, 0), (-1, -1), 0.75, HexColor(f"#{RULE}")),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 0),
                    ("TOPPADDING", (0, 0), (-1, -1), 9 * scale),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 9 * scale),
                ]
            )
        )
        return table
    if block.kind == "text":
        return paragraph(block.runs, size)
    mark = f"{block.number}." if block.kind == "number" else "•"
    return paragraph(block.runs, size, indent=size * 1.25, mark=mark)


def _measure(slide: Slide, clean, size: float = 22, height: float = BODY_HEIGHT, color: str = BODY):
    """(scale, [(block, drawing, height)], gap): the largest type that fits the slide."""
    scale = 1.0
    while True:
        gap = 12 * scale
        placed = []
        for block in slide.blocks:
            drawing = _flowable(block, scale, clean, size, color)
            placed.append((block, drawing, drawing.wrap(TEXT_WIDTH, 10_000)[1]))
        total = sum(h for _, _, h in placed) + gap * max(len(placed) - 1, 0)
        if total <= height or scale <= MIN_SCALE:
            return scale, placed, gap
        scale -= 0.05


def _title_size(slide: Slide) -> float:
    """Long titles are set smaller, so they stay on one line (two on the cover)."""
    from reportlab.pdfbase.pdfmetrics import stringWidth

    size, room = (64, 1.8 * TEXT_WIDTH) if slide.cover else (42, TEXT_WIDTH)
    width = stringWidth(_measurable(slide.title), "Helvetica-Bold", size)
    return max(min(size, size * room / width), 16) if width else size


def _pdf(title: str, slides: list[Slide]) -> bytes:
    from reportlab.lib.colors import HexColor
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.pdfgen.canvas import Canvas
    from reportlab.platypus import Paragraph

    out = io.BytesIO()
    canvas = Canvas(out, pagesize=(WIDTH, HEIGHT))
    canvas.setTitle(title)
    canvas.setCreator("Manifest")
    for number, slide in enumerate(slides, 1):
        size = _title_size(slide)
        heading = Paragraph(
            escape(_latin(slide.title)),
            ParagraphStyle(
                "title",
                fontName="Helvetica-Bold",
                fontSize=size,
                leading=size * 1.1,
                textColor=HexColor(f"#{INK}"),
            ),
        )
        tall = heading.wrap(TEXT_WIDTH, HEIGHT)[1]
        if slide.cover:
            _, placed, gap = _measure(slide, _latin, 24, 200, MUTED)
            total = tall + 20 + sum(h + gap for _, _, h in placed)
            y = (HEIGHT - total) / 2
            heading.drawOn(canvas, MARGIN, HEIGHT - y - tall)
            y += tall + 20
        else:
            _, placed, gap = _measure(slide, _latin)
            heading.drawOn(canvas, MARGIN, HEIGHT - BODY_TOP + 26)
            y = BODY_TOP
            canvas.setFont("Helvetica", 13)
            canvas.setFillColor(HexColor(f"#{MUTED}"))
            canvas.drawString(MARGIN, HEIGHT - 508, _latin(title)[:90])
            canvas.drawRightString(WIDTH - MARGIN, HEIGHT - 508, str(number))
        for _, drawing, height in placed:
            drawing.drawOn(canvas, MARGIN, HEIGHT - y - height)
            y += height + gap
        canvas.showPage()
    canvas.save()
    return out.getvalue()


def _write(paragraph, runs: Runs, size: float, color: str, bold=False) -> None:
    from pptx.dml.color import RGBColor
    from pptx.util import Pt

    for text, strong in runs:
        run = paragraph.add_run()
        run.text = text
        run.font.name, run.font.size = "Arial", Pt(round(size, 1))
        run.font.bold = bold or strong
        run.font.color.rgb = RGBColor.from_string(color)


def _box(shapes, y: float, height: float):
    from pptx.util import Pt

    frame = shapes.add_textbox(Pt(MARGIN), Pt(y), Pt(TEXT_WIDTH), Pt(height)).text_frame
    frame.word_wrap = True
    frame.margin_left = frame.margin_right = frame.margin_top = frame.margin_bottom = 0
    return frame


def _list_item(paragraph, block: Block, size: float) -> None:
    """A real PowerPoint list, so it stays a list when someone edits the slide."""
    from pptx.oxml.ns import qn
    from pptx.util import Pt

    props = paragraph._p.get_or_add_pPr()
    indent = int(Pt(size * 1.25))
    props.set("marL", str(indent))
    props.set("indent", str(-indent))
    color = props.makeelement(qn("a:buClr"), {})
    color.append(color.makeelement(qn("a:srgbClr"), {"val": MUTED}))
    props.append(color)
    props.append(props.makeelement(qn("a:buFont"), {"typeface": "Arial"}))
    if block.kind == "number":
        start = str(min(max(int(block.number), 1), 32767))  # the range PowerPoint accepts
        mark = props.makeelement(qn("a:buAutoNum"), {"type": "arabicPeriod", "startAt": start})
    else:
        mark = props.makeelement(qn("a:buChar"), {"char": "•"})
    props.append(mark)


def _table(shapes, block: Block, y: float, height: float, size: float, color: str) -> None:
    from pptx.enum.text import MSO_ANCHOR
    from pptx.oxml.ns import qn
    from pptx.util import Pt

    rows, cols = len(block.rows), len(block.rows[0])
    shape = shapes.add_table(rows, cols, Pt(MARGIN), Pt(y), Pt(TEXT_WIDTH), Pt(height))
    shape._element.graphic.graphicData.tbl.tblPr.find(
        qn("a:tableStyleId")
    ).text = "{2D5ABB26-0587-4C30-8999-92F81FD0307C}"  # no style, no grid
    for r, row in enumerate(block.rows):
        for c, runs in enumerate(row):
            cell = shape.table.cell(r, c)
            cell.margin_left, cell.vertical_anchor = 0, MSO_ANCHOR.MIDDLE
            _write(cell.text_frame.paragraphs[0], runs, size * 0.86, color, r == 0)
            props = cell._tc.get_or_add_tcPr()
            line = props.makeelement(qn("a:lnB"), {"w": "9525"})
            fill = line.makeelement(qn("a:solidFill"), {})
            fill.append(fill.makeelement(qn("a:srgbClr"), {"val": RULE}))
            line.append(fill)
            props.insert(0, line)


def _body(shapes, placed, y: float, gap: float, size: float, color: str) -> None:
    from pptx.util import Pt

    frame = None
    for block, _, height in placed:
        if block.kind == "table":
            frame = None
            _table(shapes, block, y, height, size, color)
        else:
            if frame is None:
                frame = _box(shapes, y, height)
                paragraph = frame.paragraphs[0]
            else:
                paragraph = frame.add_paragraph()
                paragraph.space_before = Pt(gap)
            if block.kind != "text":
                _list_item(paragraph, block, size)
            _write(paragraph, block.runs, size, color)
        y += height + gap


def _pptx(title: str, slides: list[Slide]) -> bytes:
    from pptx import Presentation
    from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
    from pptx.util import Pt

    deck = Presentation()
    deck.slide_width, deck.slide_height = Pt(WIDTH), Pt(HEIGHT)
    deck.core_properties.title, deck.core_properties.author = title, "Manifest"

    for number, slide in enumerate(slides, 1):
        # "Title Only", so the title is a real title: outline view and screen readers use it.
        page = deck.slides.add_slide(deck.slide_layouts[5])
        size = _title_size(slide)
        heading = page.shapes.title
        frame = heading.text_frame
        frame.word_wrap = True
        frame.margin_left = frame.margin_right = frame.margin_top = frame.margin_bottom = 0
        paragraph = frame.paragraphs[0]
        paragraph.alignment = PP_ALIGN.LEFT
        _write(paragraph, [(slide.title, True)], size, INK)
        heading.left, heading.width = Pt(MARGIN), Pt(TEXT_WIDTH)
        if slide.cover:
            scale, placed, gap = _measure(slide, _measurable, 24, 200, MUTED)
            heading.top, heading.height = Pt(110), Pt(160)
            frame.vertical_anchor = MSO_ANCHOR.BOTTOM
            _body(page.shapes, placed, 288, gap, 24 * scale, MUTED)
            continue
        scale, placed, gap = _measure(slide, _measurable)
        heading.top, heading.height = Pt(66), Pt(58)
        frame.vertical_anchor = MSO_ANCHOR.BOTTOM
        _body(page.shapes, placed, BODY_TOP, gap, 22 * scale, BODY)
        _write(_box(page.shapes, 494, 18).paragraphs[0], [(title[:90], False)], 13, MUTED)
        corner = _box(page.shapes, 494, 18).paragraphs[0]
        corner.alignment = PP_ALIGN.RIGHT
        _write(corner, [(str(number), False)], 13, MUTED)
    out = io.BytesIO()
    deck.save(out)
    return out.getvalue()


def build(file_format: str, title: str, deck: str) -> bytes:
    if file_format not in FORMATS:
        raise ValueError("format must be pdf or pptx")
    slides = parse(title, deck)
    return _pdf(title, slides) if file_format == "pdf" else _pptx(title, slides)


def filename(title: str, file_format: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:80] or "pitch"
    return f"{slug}-pitch-deck.{file_format}"
