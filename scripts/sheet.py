"""Contact sheet: python3 scripts/sheet.py out.jpg a.jpg b.jpg ... (3 columns)"""
import sys
from PIL import Image
out, *fs = sys.argv[1:]
ims = [Image.open(f).convert("RGB") for f in fs]; w = 640; ims = [i.resize((w, i.height * w // i.width)) for i in ims]
h = ims[0].height; c = min(3, len(ims)); r = -(-len(ims) // c); s = Image.new("RGB", (w * c, h * r))
for k, i in enumerate(ims): s.paste(i, (k % c * w, k // c * h))
s.save(out, quality=88)
