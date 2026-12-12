#!/usr/bin/env python3
"""修复拆包后 pack.info 仍声明双 Module 的问题。

背景：tools/split_app.py 只把 .app 里的两个 .hap 各自拆成单独 .app，
但每个 .hap 内的 pack.info 仍写着「本应用有两个 Module：entry_rect + entry_circle」。
拆包后单个 hap 只含其中一个 Module，installer 按 pack.info 校验时模块对不上，
装表报「40.配置文件格式错误」。

本脚本把 pack.info 收敛为只声明自己那一个 Module，并让 version.code 与
config.json 保持一致（签名脚本会把 config 的 code 置 0）。

用法: python3 tools/fix_pack_info.py <in.app> <out.app> <moduleName>
"""
import io
import json
import sys
import zipfile


def fix(hap_bytes, module_name):
    zin = zipfile.ZipFile(io.BytesIO(hap_bytes))
    infos = zin.infolist()

    # 先读 config.json 拿到最终 code，保证两份一致
    cfg = None
    for i in infos:
        if i.filename == "config.json":
            cfg = json.loads(zin.read(i.filename).decode("utf-8").lstrip("\ufeff"))
            break
    # 签名脚本会把 config 的 version.code 强制置 0，pack.info 必须跟它一致，
    # 否则两份版本号对不上，installer 判「配置文件格式错误」。
    code = 0
    bundle = cfg["app"]["bundleName"] if cfg else None

    out = io.BytesIO()
    changed = False
    with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as zout:
        for i in infos:
            data = zin.read(i.filename)
            if i.filename == "pack.info":
                info = json.loads(data.decode("utf-8").lstrip("\ufeff"))
                mods = info["summary"]["modules"]
                kept = [m for m in mods
                        if (m.get("distro") or {}).get("moduleName") == module_name]
                if not kept:
                    raise SystemExit(f"pack.info 里找不到 moduleName={module_name}")
                info["summary"]["modules"] = kept

                pkgs = info.get("packages") or []
                info["packages"] = [p for p in pkgs
                                    if p.get("name") == f"{module_name}-default"] or pkgs[:1]

                info["summary"]["app"]["version"]["code"] = code
                if bundle:
                    info["summary"]["app"]["bundleName"] = bundle
                data = json.dumps(info, ensure_ascii=False, indent="\t").encode("utf-8")
                changed = True
            zout.writestr(i.filename, data)
    return out.getvalue(), changed


def main():
    if len(sys.argv) != 4:
        print(__doc__)
        return 2
    src, dst, module_name = sys.argv[1], sys.argv[2], sys.argv[3]

    with zipfile.ZipFile(src) as z:
        haps = [n for n in z.namelist() if n.endswith(".hap")]
        hap_name = haps[0]
        hap = z.read(hap_name)

    new_hap, changed = fix(hap, module_name)
    with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as az:
        az.writestr(hap_name, new_hap)

    print(f"  pack.info 已收敛为单 Module: {module_name}  (changed={changed})")
    print(f"  hap: {len(hap)/1024/1024:.2f} MB → {len(new_hap)/1024/1024:.2f} MB")
    print(f"  写出: {dst}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
