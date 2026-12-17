"""Small table PDF writer (standard library only) for the downloadable reports. A4 landscape, Helvetica, multi-page."""


def _esc(t):
    t = str(t if t is not None else "").replace("₹", "Rs ").replace("–", "-").replace("—", "-").replace("·", "-")
    t = t.replace("’", "'").replace("“", '"').replace("”", '"').replace("≥", ">=").replace("≤", "<=")
    t = t.encode("latin-1", "replace").decode("latin-1")
    return t.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _fit(text, width_pt, size):
    s = str(text if text is not None else "")
    max_chars = max(3, int(width_pt / (size * 0.5)))
    return s if len(s) <= max_chars else s[: max_chars - 1] + "~"


def table_pdf(title, subtitle, columns, rows, widths=None, notes=None):
    """columns: header labels; rows: list of lists; widths: relative column widths."""
    W, H, M = 842, 595, 36
    size, lh = 8, 12
    usable = W - 2 * M
    widths = widths or [1] * len(columns)
    tot = sum(widths)
    colw = [usable * w / tot for w in widths]
    xs = [M + sum(colw[:i]) for i in range(len(colw))]
    pages, cur, y = [], [], 0

    def new_page(first):
        nonlocal cur, y
        cur = []
        y = H - M
        if first:
            cur.append(f"BT /F2 14 Tf {M} {y - 4} Td ({_esc(title)}) Tj ET")
            y -= 20
            if subtitle:
                cur.append(f"BT /F1 9 Tf {M} {y} Td ({_esc(subtitle)}) Tj ET")
                y -= 16
        cur.append(f"0.93 0.94 0.96 rg {M} {y - 4} {usable} {lh + 2} re f 0 0 0 rg")
        for x, c, w in zip(xs, columns, colw):
            cur.append(f"BT /F2 {size} Tf {x + 2:.1f} {y} Td ({_esc(_fit(c, w - 4, size))}) Tj ET")
        y -= lh + 4

    new_page(True)
    for r in rows:
        if y < M + lh:
            pages.append(cur)
            new_page(False)
        for x, v, w in zip(xs, r, colw):
            cur.append(f"BT /F1 {size} Tf {x + 2:.1f} {y} Td ({_esc(_fit(v, w - 4, size))}) Tj ET")
        cur.append(f"0.88 0.89 0.92 RG 0.4 w {M} {y - 3} m {M + usable} {y - 3} l S")
        y -= lh
    for n in notes or []:
        if y < M + lh:
            pages.append(cur)
            new_page(False)
        y -= 4
        cur.append(f"BT /F1 8 Tf {M} {y} Td ({_esc(n)}) Tj ET")
        y -= lh
    pages.append(cur)

    objs = ["<< /Type /Catalog /Pages 2 0 R >>", None,
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"]
    kids = []
    for i, p in enumerate(pages):
        p = p + [f"BT /F1 7 Tf {W - M - 60} {M - 18} Td (Page {i + 1} of {len(pages)}) Tj ET"]
        stream = "\n".join(p).encode("latin-1", "replace")
        objs.append(b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream")
        content_id = len(objs)
        objs.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {W} {H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> "
                    f"/Contents {content_id} 0 R >>")
        kids.append(len(objs))
    objs[1] = f"<< /Type /Pages /Kids [{' '.join(f'{k} 0 R' for k in kids)}] /Count {len(kids)} >>"
    out, offs = bytearray(b"%PDF-1.4\n"), []
    for i, o in enumerate(objs, 1):
        offs.append(len(out))
        body = o if isinstance(o, bytes) else o.encode("latin-1")
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n".encode() + b"0000000000 65535 f \n"
    for o in offs:
        out += f"{o:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return bytes(out)
