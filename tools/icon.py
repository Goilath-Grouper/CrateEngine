# Draws the icon at every size Windows asks for. Only needed when the logo changes.
import re,struct,io
from playwright.sync_api import sync_playwright
from PIL import Image
svg=re.search(r"'logo' \? `(<svg.*?</svg>)`",open('src/ui.js').read()).group(1).replace('width="${s}" height="${s}"','width="100%" height="100%" xmlns="http://www.w3.org/2000/svg"')
with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_page(viewport={'width':512,'height':512}); c.set_content(f'<body style="margin:0;background:transparent">{svg}'); im=Image.open(io.BytesIO(c.screenshot(omit_background=True))).convert('RGBA'); b.close()
im.resize((256,256),Image.LANCZOS).save('web/icon.png'); im.save('tools/icon.ico',sizes=[(s,s) for s in (16,20,24,32,40,48,64,128,256)])
