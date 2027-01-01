"""Draws fonts/accidentals.woff2: heavy flat and sharp signs that match Sofia Sans,
which has neither. Only needed to change the shapes:

    pip install fonttools brotli && python tools/make-accidentals.py
"""
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen


def polygon(pen, points):
    pen.moveTo(points[0])
    for point in points[1:]:
        pen.lineTo(point)
    pen.closePath()


def sharp():
    pen = TTGlyphPen(None)
    polygon(pen, [(82, -30), (82, 640), (146, 640), (146, -30)])
    polygon(pen, [(244, 15), (244, 685), (308, 685), (308, 15)])
    for y in (135, 390):
        polygon(pen, [(20, y), (20, y + 78), (370, y + 158), (370, y + 80)])
    return pen.glyph()


def flat():
    pen = TTGlyphPen(None)
    pen.moveTo((40, -20))
    pen.lineTo((40, 700))
    pen.lineTo((120, 700))
    pen.lineTo((120, 405))
    pen.qCurveTo((165, 450), (215, 450))
    pen.qCurveTo((310, 450), (310, 325))
    pen.qCurveTo((310, 165), (40, -20))
    pen.closePath()
    pen.moveTo((120, 135))
    pen.qCurveTo((222, 230), (222, 315))
    pen.qCurveTo((222, 365), (188, 365))
    pen.qCurveTo((150, 365), (120, 315))
    pen.closePath()
    return pen.glyph()


def empty():
    return TTGlyphPen(None).glyph()


glyphs = {".notdef": empty(), "flat": flat(), "sharp": sharp()}
widths = {".notdef": 300, "flat": 335, "sharp": 390}

fb = FontBuilder(1000, isTTF=True)
fb.setupGlyphOrder(list(glyphs))
fb.setupCharacterMap({0x266D: "flat", 0x266F: "sharp"})
fb.setupGlyf(glyphs)
fb.setupHorizontalMetrics({name: (width, 0 if name == ".notdef" else 20) for name, width in widths.items()})
fb.setupHorizontalHeader(ascent=900, descent=-200)
fb.setupNameTable({"familyName": "Tuner Accidentals", "styleName": "Regular"})
fb.setupOS2(sTypoAscender=900, sTypoDescender=-200, usWinAscent=900, usWinDescent=200)
fb.setupPost()
fb.font.flavor = "woff2"
fb.save(Path(__file__).parent.parent / "fonts" / "accidentals.woff2")
