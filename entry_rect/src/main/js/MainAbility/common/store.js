/**
 * 设置项（每局题数 / 是否显示解析）
 * 用 @system.storage 持久化，读写都包 try/catch：
 * 即使存储不可用也只是「记不住」，不会让页面挂掉。
 */
import storage from '@system.storage';

var cfg = { perRound: 10, explain: 1 };
var loaded = false;

function toInt(v, d) {
    var n = parseInt(v, 10);
    if (isNaN(n)) { return d; }
    return n;
}

/** 只在启动时读一次；重复调用不会重复读 */
export function loadCfg(done) {
    if (loaded) {
        if (done) { done(); }
        return;
    }
    loaded = true;

    var pend = 2;
    function fin() {
        pend--;
        if (pend <= 0 && done) { done(); }
    }

    try {
        storage.get({
            key: 'perRound',
            success: function (d) { cfg.perRound = toInt(d && d.data, 10); fin(); },
            fail: function () { fin(); }
        });
    } catch (e1) { fin(); }

    try {
        storage.get({
            key: 'explain',
            success: function (d) { cfg.explain = toInt(d && d.data, 1); fin(); },
            fail: function () { fin(); }
        });
    } catch (e2) { fin(); }
}

export function getCfg() {
    return cfg;
}

export function setPerRound(n) {
    cfg.perRound = n;
    try { storage.set({ key: 'perRound', value: '' + n }); } catch (e) {}
}

export function setExplain(v) {
    cfg.explain = v;
    try { storage.set({ key: 'explain', value: '' + v }); } catch (e) {}
}

export function bankTotal() {
    return 744;
}
