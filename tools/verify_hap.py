#!/usr/bin/env python3
"""校验签名后的 .hap 是否符合 FIT3 真机安装要求。

实现上游 skill 要求的两条交付前断言：
  1. 一致性：signed.bin 头部的 bundleName == 内嵌 config.json 的 bundleName
     （不一致 → 装表报错码 28）
  2. profile：compatible==40000010、target==60101024、deviceConfig=={}、version.code==0
     （任一不符 → 装表报错码 40）

signed.bin 结构（tools/sign/sign-app-to-hap.js 的 hapToBin）：
  0xBE | int32BE(bundleNameLen) | bundleName
  | 重复 { int32BE(fnLen) fn | int32BE(rpLen) rp | int64BE(contentLen) content }

用法: python3 tools/verify_hap.py dist/*.hap
"""
import json
import struct
import sys
import zipfile

EXPECT_COMPATIBLE = 40000010   # 4.0.0(10)
EXPECT_TARGET = 60101024       # 6.1.1(24)

errors = []
infos = []


def parse_signed_bin(blob):
    """解析 signed.bin，返回 (header_bundle, {完整路径: content})。

    实际结构（tools/sign/sign-app-to-hap.js 的 signBin）：
      0xBE | int32BE(bundleLen) bundleName
      | 文件条目 × N
      | proBlock(8B: 0x02 0x00 u16len u32offset)   ← offset 指向自身
      | signBlock(8B)
      | p7b
      | CMS 签名数据
      | signHead(32B)
    """
    if not blob or blob[0] != 0xBE:
        raise ValueError("signed.bin magic 不是 0xBE")
    off = 1
    (n,) = struct.unpack(">i", blob[off:off + 4])
    off += 4
    header_bundle = blob[off:off + n].decode("utf-8")
    off += n
    entries_start = off

    # 定位 proBlock：type=0x02、tag=0x00，且其 offset 字段 == 自身位置+16
    # （signBin: offsetProBlock = unsignedBinLen + 8 + 8，块就写在 unsignedBinLen 处）
    # proBlock 靠近文件尾部（后面只有 signBlock + p7b + CMS + signHead），只在尾部窗口内扫。
    pro = None
    scan_from = max(entries_start, len(blob) - 60000)
    for p in range(scan_from, len(blob) - 8):
        if blob[p] == 0x02 and blob[p + 1] == 0x00:
            if struct.unpack(">I", blob[p + 4:p + 8])[0] == p + 16:
                pro = p
                break
    if pro is None:
        raise ValueError("找不到 proBlock，文件结构异常")
    entries_end = pro            # unsignedBin 到此为止

    files = {}
    off = entries_start
    while off < entries_end:
        (fn_len,) = struct.unpack(">i", blob[off:off + 4])
        off += 4
        fn = blob[off:off + fn_len].decode("utf-8", "replace")
        off += fn_len
        (rp_len,) = struct.unpack(">i", blob[off:off + 4])
        off += 4
        rp = blob[off:off + rp_len].decode("utf-8", "replace")
        off += rp_len
        (clen,) = struct.unpack(">q", blob[off:off + 8])
        off += 8
        files[(rp.lstrip("/") + "/" + fn).lstrip("/")] = blob[off:off + clen]
        off += clen
    return header_bundle, files


def check(hap_path):
    with zipfile.ZipFile(hap_path) as z:
        names = z.namelist()
        if "signed.bin" not in names:
            errors.append(f"{hap_path}: 不是已签名 hap（无 signed.bin）")
            return
        blob = z.read("signed.bin")

    header_bundle, files = parse_signed_bin(blob)

    if "config.json" not in files:
        cand = [k for k in files if k.endswith("/config.json") or k == "config.json"]
        if not cand:
            errors.append(f"{hap_path}: signed.bin 内找不到 config.json")
            return
        cfg_key = sorted(cand, key=len)[0]
    else:
        cfg_key = "config.json"
    cfg = json.loads(files[cfg_key].decode("utf-8").lstrip("\ufeff"))

    app = cfg.get("app") or {}
    av = app.get("apiVersion") or {}
    mod = cfg.get("module") or {}
    config_bundle = app.get("bundleName")
    vcode = (app.get("version") or {}).get("code")

    # 断言 1：包名一致性（错误码 28）
    if header_bundle != config_bundle:
        errors.append(
            f"{hap_path}: 包名不一致 → 报错 28  "
            f"header={header_bundle} / config={config_bundle}")
    else:
        infos.append(f"包名一致: {config_bundle}")

    # 断言 2：profile 形态（错误码 40）
    if av.get("compatible") != EXPECT_COMPATIBLE:
        errors.append(f"{hap_path}: compatible={av.get('compatible')} 应为 {EXPECT_COMPATIBLE}")
    if av.get("target") != EXPECT_TARGET:
        errors.append(f"{hap_path}: target={av.get('target')} 应为 {EXPECT_TARGET}")
    if cfg.get("deviceConfig") != {}:
        errors.append(f"{hap_path}: deviceConfig 应为 {{}}，实为 {cfg.get('deviceConfig')}")
    if vcode != 0:
        errors.append(f"{hap_path}: version.code 应为 0，实为 {vcode}")

    # 附加：Lite 必备字段
    if mod.get("deviceType") != ["liteWearable"]:
        errors.append(f"{hap_path}: deviceType 应为 ['liteWearable']")
    if "reqPermissions" in mod:
        errors.append(f"{hap_path}: 仍含 module.reqPermissions（会报 40）")
    for bad in ("name", "type"):
        if bad in mod:
            errors.append(f"{hap_path}: 仍含 module.{bad}（会报 40）")
    for j in (mod.get("js") or []):
        if "type" in j:
            errors.append(f"{hap_path}: 仍含 js[].type（会报 40）")

    shape = (((mod.get("distroFilter") or {}).get("screenShape") or {}).get("value") or [])
    infos.append(f"形状={shape} 页面数={len((mod.get('js') or [{}])[0].get('pages') or [])}")


def main():
    paths = sys.argv[1:]
    if not paths:
        print("用法: python3 tools/verify_hap.py dist/*.hap")
        return 2

    for p in paths:
        print(f"=== {p}")
        try:
            check(p)
        except Exception as e:
            errors.append(f"{p}: 解析异常 {type(e).__name__}: {e}")

    print()
    for i in infos:
        print("  [ok]  ", i)
    print()
    if errors:
        for e in errors:
            print("  [错误]", e)
        print(f"\n结论：{len(errors)} 项不通过 —— 不要装表")
        return 1
    print(f"结论：全部通过（{len(paths)} 个包）—— 可以装表")
    return 0


if __name__ == "__main__":
    sys.exit(main())
