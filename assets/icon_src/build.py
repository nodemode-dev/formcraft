import io, os, struct, sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SRC = Image.open(os.path.join(HERE, 'formcraft_icon_source.png')).convert('RGBA')
TILE = (100, 100, 924, 924)


def P(rel):
    path = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    return path


def _full_master():
    crop = SRC.crop(TILE)
    a = crop.getchannel('A').point(lambda v: max(0, min(255, (v - 200) * 255 // 55)))
    crop.putalpha(a)
    return crop.resize((1024, 1024), Image.LANCZOS)


FULL = _full_master()


def mac(n):
    return SRC.resize((n, n), Image.LANCZOS)


def full(n):
    im = FULL.resize((n, n), Image.LANCZOS)
    if n <= 64:
        im = im.filter(ImageFilter.UnsharpMask(radius=0.6, percent=60, threshold=1))
    return im


def png(im):
    b = io.BytesIO()
    im.save(b, 'PNG', optimize=True)
    return b.getvalue()


def ico(path, sizes, fn):
    ims = [png(fn(n)) for n in sizes]
    off = 6 + 16 * len(sizes)
    ent = b''
    for n, d in zip(sizes, ims):
        ent += struct.pack('<BBBBHHII', n % 256, n % 256, 0, 0, 1, 32, len(d), off)
        off += len(d)
    open(path, 'wb').write(struct.pack('<HHH', 0, 1, len(sizes)) + ent + b''.join(ims))


ICNS_TYPES = [('icp4', 16), ('icp5', 32), ('icp6', 64), ('ic07', 128), ('ic08', 256), ('ic09', 512),
              ('ic10', 1024), ('ic11', 32), ('ic12', 64), ('ic13', 256), ('ic14', 512)]


def icns(path, fn):
    body = b''.join(t.encode() + struct.pack('>I', 8 + len(d)) + d for t, n in ICNS_TYPES for d in [png(fn(n))])
    open(path, 'wb').write(b'icns' + struct.pack('>I', 8 + len(body)) + body)


def document(n=1024):
    s = 4
    W = n * s
    im = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    pw, ph = 0.70 * W, 0.86 * W
    x0, y0 = (W - pw) / 2, (W - ph) / 2
    x1, y1 = x0 + pw, y0 + ph
    fold, r = 0.20 * W, 0.035 * W
    page = [(x0 + r, y0), (x1 - fold, y0), (x1, y0 + fold), (x1, y1 - r), (x1 - r, y1),
            (x0 + r, y1), (x0, y1 - r), (x0, y0 + r)]
    sh = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    ImageDraw.Draw(sh).polygon([(x + 0, y + 0.012 * W) for x, y in page], fill=(0, 0, 0, 120))
    sh = sh.filter(ImageFilter.GaussianBlur(0.012 * W))
    im.alpha_composite(sh)
    d = ImageDraw.Draw(im)
    d.polygon(page, fill=(244, 242, 248, 255), outline=(206, 202, 216, 255), width=max(1, W // 256))
    d.polygon([(x1 - fold, y0), (x1 - fold, y0 + fold - r), (x1 - fold + r, y0 + fold), (x1, y0 + fold)],
              fill=(214, 208, 228, 255), outline=(190, 184, 206, 255), width=max(1, W // 256))
    ic = int(0.50 * W)
    badge = FULL.resize((ic, ic), Image.LANCZOS)
    im.alpha_composite(badge, (int((W - ic) / 2), int(y0 + 0.40 * ph - ic / 2 + 0.04 * W)))
    bar_y = y1 - 0.14 * W
    d.rounded_rectangle([x0 + 0.12 * W, bar_y, x1 - 0.12 * W, bar_y + 0.035 * W], radius=0.0175 * W, fill=(122, 100, 242, 255))
    d.rounded_rectangle([x0 + 0.12 * W, bar_y + 0.065 * W, x0 + 0.40 * W, bar_y + 0.09 * W], radius=0.0125 * W, fill=(176, 170, 192, 255))
    return im.resize((n, n), Image.LANCZOS)


def main():
    DOC = document(1024)
    docn = lambda n: DOC.resize((n, n), Image.LANCZOS)
    mac(1024).save(P('assets/formcraft_icon_macos.png'))
    FULL.save(P('assets/formcraft_icon_full.png'))
    DOC.save(P('assets/formcraft_document_icon.png'))
    mac(256).save(P('assets/app-icon/formcraft-256.png'))
    icns(P('src-tauri/icons/icon.icns'), mac)
    ico(P('src-tauri/icons/icon.ico'), [16, 24, 32, 48, 64, 128, 256], full)
    mac(1024).save(P('src-tauri/icons/icon.png'))
    full(32).save(P('src-tauri/icons/32x32.png'))
    mac(128).save(P('src-tauri/icons/128x128.png'))
    mac(256).save(P('src-tauri/icons/128x128@2x.png'))
    icns(P('src-tauri/icons/fcrft.icns'), docn)
    ico(P('src-tauri/icons/fcrft.ico'), [16, 32, 48, 256], docn)
    for n in (16, 32, 48, 64, 128, 256, 512):
        docn(n).save(P(f'src-tauri/icons/mimetypes/{n}x{n}/application-x-formcraft-project.png'))
    full(64).save(P('frontend/public/favicon.png'))
    ico(P('frontend/public/favicon.ico'), [16, 32, 48], full)
    mac(256).save(P('frontend/public/formcraft-256.png'))
    full(192).save(P('frontend/public/icon-192.png'))
    full(512).save(P('frontend/public/icon-512.png'))
    at = Image.new('RGBA', (180, 180), (17, 17, 25, 255))
    at.alpha_composite(full(180))
    at.convert('RGB').save(P('frontend/public/apple-touch-icon.png'))
    for n in (16, 20, 26, 28):
        full(n).save(P(f'frontend/public/brand/formcraft-{n}.png'))
        full(n * 2).save(P(f'frontend/public/brand/formcraft-{n}@2x.png'))


if __name__ == '__main__':
    main()
    sys.stdout.write('ok\n')
