/**
 * 文件读取 —— 全部回调式（Lite Wearable 的 JerryScript 没有 Promise，不能用 async/await）
 *
 * 关键约束（实测）：
 *  1. @system.file.get 返回的是文件元信息，用 data.length 拿字节数
 *  2. readText 单次默认最多 4096 字节，超过必须用 position/length 分块
 *  3. 分块必须**串行**，并发发起会让回调顺序错乱、JSON 拼坏
 */
import file from '@system.file';

var CHUNK = 4096;
var RAW_PREFIX = 'internal://app/rawfile/';

/**
 * 读取 rawfile 下的文本文件
 * @param {string} path  相对 rawfile 的路径，如 'shards/manifest.json'
 * @param {function} done 回调 done(errCode, text)
 */
export function readRaw(path, done) {
    var uri = RAW_PREFIX + path;

    file.get({
        uri: uri,
        success: function (meta) {
            var len = meta && meta.length ? Number(meta.length) : 0;
            if (!len) { done(null, ''); return; }

            var count = Math.ceil(len / CHUNK);
            var parts = [];
            var idx = 0;
            var over = false;

            function step() {
                if (over) { return; }
                if (idx >= count) {
                    over = true;
                    var text = parts.join('');
                    parts = null;
                    done(null, text);
                    return;
                }
                file.readText({
                    uri: uri,
                    position: idx * CHUNK,
                    length: CHUNK,
                    success: function (d) {
                        parts.push(d && d.text ? d.text : '');
                        if (d) { d.text = null; }
                        idx++;
                        step();
                    },
                    fail: function (data, code) {
                        if (idx === 0) {
                            over = true;
                            done(code, null);
                        } else {
                            // 中途失败：用已读到的内容继续
                            idx++;
                            step();
                        }
                    }
                });
            }

            step();
        },
        fail: function (data, code) {
            done(code, null);
        }
    });
}

/**
 * 一次性整读（不分块）
 * 用于 chunk 拼接后 JSON 解析失败时的兜底：分块按字节切分可能把
 * 一个中文字符切成两半，逐块解码会得到乱码。整读只有一次解码，无此问题。
 */
export function readAll(path, done) {
    var uri = RAW_PREFIX + path;
    file.get({
        uri: uri,
        success: function (meta) {
            var len = meta && meta.length ? Number(meta.length) : 0;
            file.readText({
                uri: uri,
                position: 0,
                length: len || 1048576,
                success: function (d) { done(null, d && d.text ? d.text : ''); },
                fail: function (data, code) { done(code, null); }
            });
        },
        fail: function (data, code) { done(code, null); }
    });
}
