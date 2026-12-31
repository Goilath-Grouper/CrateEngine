# Draws the icon at every size Windows asks for. Only needed when the logo changes.
import re,struct,io
from playwright.sync_api import sync_playwright
from PIL import Image
svg=re.search(r"'logo' \? `(<svg.*?</svg>)`",open('src/ui.js').read()).group(1).replace('width="${s}" height="${s}"','width="100%" height="100%" xmlns="http://www.w3.org/2000/svg"')
with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_page(viewport={'width':512,'height':512}); c.set_content(f'<body style="margin:0;background:transparent">{svg}'); im=Image.open(io.BytesIO(c.screenshot(omit_background=True))).convert('RGBA'); b.close()
im.resize((256,256),Image.LANCZOS).save('web/icon.png'); im.save('tools/icon.ico',sizes=[(s,s) for s in (16,20,24,32,40,48,64,128,256)])
# The pictures in the installer: a tall one for the first and last page, a small one for the rest.
def pic(w,h,html,out):
    with sync_playwright() as p:
        b=p.chromium.launch(); c=b.new_page(viewport={'width':w,'height':h},device_scale_factor=3); c.set_content(html); c.wait_for_timeout(300); Image.open(io.BytesIO(c.screenshot())).convert('RGB').resize((w,h),Image.LANCZOS).save(out); b.close()
import base64; car=base64.b64encode(open('web/lib/start-race.webp','rb').read()).decode()
pic(164,314,f'<body style="margin:0;background:#2b3835;height:314px;position:relative;overflow:hidden"><div style="position:absolute;inset:0 0 118px;background:url(data:image/webp;base64,{car}) 22% 50%/auto 128%"></div><div style="position:absolute;left:0;right:0;bottom:0;height:118px;background:#33423e;border-top:4px solid #ffb000"></div><div style="position:absolute;left:46px;bottom:26px;width:72px;height:72px">{svg}</div>','tools/side.bmp')
pic(150,57,f'<body style="margin:0;background:#fff"><div style="position:absolute;right:8px;top:7px;width:43px;height:43px">{svg}</div>','tools/head.bmp')
