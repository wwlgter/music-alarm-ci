/**
 * 题库加载器（全回调式，无 Promise）
 *
 * 题库已去掉所有「读图」题，按 40 题一片切成 19 个 ~10KB 分片。
 * 一局最多 20 题 → 只需读 1 个随机分片，速度最快。
 * 大文件不进 JS 堆（512KB 限制），每次只把需要的几十题拉进来。
 */
import { readRaw, readAll } from './file';
import { getCfg } from './store';

var manifest = null;

/** 读文件并解析 JSON；分块拼接失败时改用整读重试（4KB 切块可能切断中文） */
function readJson(path, cb) {
    readRaw(path, function (err, text) {
        if (!err && text) {
            var v = null;
            try { v = JSON.parse(text); } catch (e) { v = null; }
            if (v !== null) { cb(null, v); return; }
        }
        readAll(path, function (err2, text2) {
            if (err2 || !text2) { cb(err2 || -1, null); return; }
            var v2 = null;
            try { v2 = JSON.parse(text2); } catch (e2) { v2 = null; }
            if (v2 === null) { cb(-2, null); return; }
            cb(null, v2);
        });
    });
}

function randInt(n) {
    return Math.floor(Math.random() * n);
}

function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
        var j = randInt(i + 1);
        var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
}

/** 选项随机重排，并同步正确答案下标 */
function normalize(q) {
    var opts = q.o;
    var ans = q.a;
    var order = [];
    var i;
    for (i = 0; i < opts.length; i++) { order.push(i); }
    order = shuffle(order);

    var newOpts = [];
    var newAns = 0;
    for (i = 0; i < order.length; i++) {
        newOpts.push(opts[order[i]]);
        if (order[i] === ans) { newAns = i; }
    }
    return {
        stem: q.s,
        options: newOpts,
        answer: newAns,
        material: q.m || '',
        explain: q.e || '',
        knowledge: q.k || ''
    };
}

function loadManifest(cb) {
    if (manifest) { cb(null, manifest); return; }
    readJson('shards/manifest.json', function (err, m) {
        if (!err && m && m.files && m.files.length) {
            manifest = m;
            cb(null, m);
        } else {
            cb(err || -1, null);
        }
    });
}

/**
 * 抽一局题目
 * @param {function} cb cb(errCode, questions[])
 */
export function drawQuestions(cb) {
    var need = getCfg().perRound || 10;
    if (need > 30) { need = 30; }

    loadManifest(function (err, m) {
        if (err || !m) { cb(-1, null); return; }

        var files = m.files;
        var start = randInt(files.length);
        var pool = [];
        var i = 0;
        var guard = 0;

        function finish() {
            if (!pool.length) { cb(-2, null); return; }
            var picked = shuffle(pool);
            var out = [];
            for (var k = 0; k < picked.length && out.length < need; k++) {
                var q = picked[k];
                if (!q || !q.o || q.o.length < 4) { continue; }
                out.push(normalize(q));
            }
            pool = null;
            if (!out.length) { cb(-3, null); return; }
            cb(null, out);
        }

        function step() {
            if (pool.length >= need || i >= files.length || guard > 6) {
                finish();
                return;
            }
            guard++;
            var f = files[(start + i) % files.length].f;
            i++;
            readJson('shards/' + f, function (e, arr) {
                if (!e && arr && arr.length) {
                    for (var k = 0; k < arr.length; k++) { pool.push(arr[k]); }
                }
                step();
            });
        }

        step();
    });
}
