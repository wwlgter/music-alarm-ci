#!/usr/bin/env python3
"""把 .app 内的配图 .png.bin 降采样，缩小包体。

背景：hvigor 构建 Lite Wearable 时，会把每张 PNG 额外转成一份**未压缩原始位图**
`xxx.png.bin`（8 字节头 + 宽×高×4 字节 RGBA），并把整个 hap 以 STORE 方式打包，
导致 319 张配图从 1.06MB 膨胀到 107.7MB。

而配图在页面里只以 height:112px 显示（.fig 样式），源图 392×232 是 2 倍冗余，
降一半画质无损，体积降到 1/4。

用法:
  python3 tools/shrink_images.py <in.app> <out.app> [--factor 2]
"""
import io
import struct
import sys
import zipfile

from PIL import Image


def shrink_bin(data, factor):
    """把原始 RGBA 位图按 factor 缩小，返回新数据。"""
    if len(data) < 8:
        return data, False
    w = struct.unpack("<H", data[4:6])[0]
    h = struct.unpack("<H", data[6:8])[0]
    if w <= 0 or h <= 0 or 8 + w * h * 4 != len(data):
        return data, False          # 不是预期的原始 RGBA，原样保留

    img = Image.frombytes("RGBA", (w, h), data[8:])
    nw, nh = max(1, w // factor), max(1, h // factor)
    img = img.resize((nw, nh), Image.LANCZOS)

    head = data[0:4] + struct.pack("<H", nw) + struct.pack("<H", nh)
    return head + img.tobytes(), True


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        return 2
    src, dst = sys.argv[1], sys.argv[2]
    factor = 2
    if "--factor" in sys.argv:
        factor = int(sys.argv[sys.argv.index("--factor") + 1])

    with zipfile.ZipFile(src) as z:
        haps = [n for n in z.namelist() if n.endswith(".hap")]
        if not haps:
            print(f"✗ {src} 里没有 .hap")
            return 1
        hap_name = haps[0]
        hap_bytes = z.read(hap_name)

    with zipfile.ZipFile(io.BytesIO(hap_bytes)) as hz:
        infos = hz.infolist()

        out_buf = io.BytesIO()
        with zipfile.ZipFile(out_buf, "w", zipfile.ZIP_STORED) as oz:
            shrunk = 0
            saved = 0
            for info in infos:
                data = hz.read(info.filename)
                if info.filename.endswith(".bin"):
                    new, ok = shrink_bin(data, factor)
                    if ok:
                        shrunk += 1
                        saved += len(data) - len(new)
                        data = new
                oz.writestr(info.filename, data)
        new_hap = out_buf.getvalue()

    with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as az:
        az.writestr(hap_name, new_hap)

    print(f"  缩小位图 {shrunk} 张，节省 {saved/1024/1024:.1f} MB")
    print(f"  hap: {len(hap_bytes)/1024/1024:.1f} MB → {len(new_hap)/1024/1024:.1f} MB")
    print(f"  写出: {dst}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
