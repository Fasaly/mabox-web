import base64, json, pathlib
F='/tmp/fonts/node_modules/@fontsource/'
def face(fam, path, w):
    b=base64.b64encode(open(F+path,'rb').read()).decode()
    return "@font-face{font-family:'%s';font-weight:%s;font-style:normal;font-display:swap;src:url(data:font/woff2;base64,%s) format('woff2')}" % (fam,w,b)
css=''.join([
  face('MB Unbounded','unbounded/files/unbounded-latin-700-normal.woff2','100 900'),
  face('MB Manrope','manrope/files/manrope-latin-500-normal.woff2','100 599'),
  face('MB Manrope','manrope/files/manrope-latin-700-normal.woff2','600 900'),
])
src=open('part_head.js').read()+open('part_qr.js').read()+open('part_ui.js').read()+open('part_tail.js').read()
open('mabox.src.js','w').write(src)
out=src.replace('__FONT_CSS__', json.dumps(css))
pathlib.Path('dist').mkdir(exist_ok=True)
open('dist/mabox.js','w').write(out)
import subprocess
subprocess.run(['npx','terser','dist/mabox.js','-c','-m','--comments','/^!|Copyright|MIT/','-o','dist/mabox.min.js'],check=True)
print('ok', len(out), pathlib.Path('dist/mabox.min.js').stat().st_size)
