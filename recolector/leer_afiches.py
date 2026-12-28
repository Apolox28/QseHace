"""Lee el texto de imágenes. Entra por stdin [{clave, imagen}]; sale una línea JSON por imagen leída."""
import json
import sys
import urllib.request

import cv2
import numpy
from rapidocr import LangRec, ModelType, OCRVersion, RapidOCR

motor = RapidOCR(params={"Rec.lang_type": LangRec.LATIN, "Rec.ocr_version": OCRVersion.PPOCRV5,
                         "Rec.model_type": ModelType.MOBILE, "Global.log_level": "critical"})
for x in json.load(sys.stdin):
    try:
        pedido = urllib.request.Request(x["imagen"], headers={"User-Agent": "Mozilla/5.0 (compatible; QseHace/1.0)"})
        with urllib.request.urlopen(pedido, timeout=20) as r:
            datos = r.read(15_000_000)
        foto = cv2.imdecode(numpy.frombuffer(datos, numpy.uint8), cv2.IMREAD_COLOR)
        if foto is None:
            raise ValueError("no es una imagen")
        alto, ancho = foto.shape[:2]
        r = motor(foto)
        lineas = []
        for caja, t, c in zip(r.boxes if r.boxes is not None else [], r.txts or [], r.scores or []):
            xs, ys = [float(p[0]) for p in caja], [float(p[1]) for p in caja]
            # Posición y tamaño en milésimas del alto, para comparar afiches de cualquier porte.
            lineas.append([t, round(float(c), 2)] + [round(v * 1000 / alto) for v in (min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys))])
        print(json.dumps({"clave": x["clave"], "ancho": ancho, "alto": alto, "lineas": lineas}, ensure_ascii=False), flush=True)
    except Exception as e:
        print(f"  imagen omitida: {type(e).__name__}", file=sys.stderr)
