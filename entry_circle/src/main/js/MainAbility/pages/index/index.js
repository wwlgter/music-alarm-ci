import brightness from '@system.brightness';
import device from '@system.device';

/* ══════════════════════════════════════════════
   流光计时器 · Lite Wearable (WATCH FIT 3)
   卖点：毫秒级倒计时 + 时间流逝可视化
   ─ 50ms 刷新，显示 MM:SS.mmm
   ─ 进度条 + 12 格流光块同步消耗
   ─ 最后 10 秒转红
   ─ 表冠：未开始时 ±5 秒；自定义界面里按 时/分/秒 单独调
   ─ 待机：亮度最低 + 屏幕常亮
   ══════════════════════════════════════════════ */

var PRESETS = [
    { label: '30秒', ms: 30000 },
    { label: '1分', ms: 60000 },
    { label: '3分', ms: 180000 },
    { label: '5分', ms: 300000 },
    { label: '10分', ms: 600000 },
    { label: '30分', ms: 1800000 },
    { label: '1小时', ms: 3600000 },
    { label: '自定义', ms: -1 }
];

var CROWN_STEP = 1.25;
var BLOCKS = 12;

function pad2(n) {
    return n < 10 ? ('0' + n) : ('' + n);
}

export default {
    data: {
        page: 0,

        mmss: '05:00',
        msText: '.000',
        pct: 100,
        timeColor: '#ffffff',
        stateText: '未开始',
        btnText: '开始',

        b0: '#0a84ff', b1: '#0a84ff', b2: '#0a84ff', b3: '#0a84ff',
        b4: '#0a84ff', b5: '#0a84ff', b6: '#0a84ff', b7: '#0a84ff',
        b8: '#0a84ff', b9: '#0a84ff', b10: '#0a84ff', b11: '#0a84ff',

        p0: '#0a84ff', p1: '#1c1c1e', p2: '#1c1c1e', p3: '#1c1c1e',
        p4: '#1c1c1e', p5: '#1c1c1e', p6: '#1c1c1e', p7: '#1c1c1e',
        p0t: '#ffffff',

        standby: false,
        standbyText: '',

        vEdit: false,
        ehh: '00',
        emm: '05',
        ess: '00',
        ehColor: '#ffffff',
        emColor: '#0a84ff',
        esColor: '#ffffff',

        ringing: false,
        crownVal: 0,
        d1: '#ffffff',
        d2: '#3a3a3c'
    },

    onInit: function () {
        this.totalMs = 300000;
        this.remainMs = 300000;
        this.endAt = 0;
        this.running = false;
        this.paused = false;
        this.ringing = false;
        this.standby = false;
        this.eUnit = 1;
        this.crownLast = 0;
        this.crownAcc = 0;
        this._vibTimer = null;

        this.paintAll();
        this.keepScreen(true);

        var self = this;
        this._tick = setInterval(function () { self.tick(); }, 50);
    },

    onShow: function () {
        this.keepScreen(true);
        this.focusCrown(true);
    },

    onHide: function () { this.focusCrown(false); },

    onDestroy: function () {
        if (this._tick) { clearInterval(this._tick); this._tick = null; }
        this.vibrateRepeat(false);
        this.restoreBrightness();
    },

    /* ═════ 屏幕 / 表冠 ═════ */

    keepScreen: function (on) {
        try {
            brightness.setKeepScreenOn({ keepScreenOn: on, success: function () {}, fail: function () {} });
        } catch (e) {}
    },

    focusCrown: function (on) {
        try {
            if (this.$refs && this.$refs.crown && this.$refs.crown.rotation) {
                this.$refs.crown.rotation({ focus: on });
            }
        } catch (e) {}
    },

    onCrown: function (evt) {
        var v = Number(evt && evt.value) || 0;
        var d = v - this.crownLast;
        this.crownLast = v;
        if (!d) { return; }

        this.crownAcc = this.crownAcc + (d > 0 ? 1 : -1);
        var guard = 0;
        while (this.crownAcc >= CROWN_STEP && guard < 8) {
            this.crownAcc = this.crownAcc - CROWN_STEP;
            this.crownStep(1); guard++;
        }
        guard = 0;
        while (this.crownAcc <= -CROWN_STEP && guard < 8) {
            this.crownAcc = this.crownAcc + CROWN_STEP;
            this.crownStep(-1); guard++;
        }
    },

    crownStep: function (dir) {
        if (this.ringing) { return; }
        if (this.vEdit) { this.bumpEdit(dir); return; }
        if (this.running) { return; }
        /* 未开始：±5 秒微调 */
        var t = this.totalMs + dir * 5000;
        if (t < 5000) { t = 5000; }
        if (t > 24 * 3600000) { t = 24 * 3600000; }
        this.totalMs = t;
        this.remainMs = t;
        this.paintAll();
        this.vibOnce();
    },

    onPageChange: function (evt) {
        this.page = (evt && evt.index !== undefined) ? Number(evt.index) : 0;
        this.d1 = (this.page === 0) ? '#ffffff' : '#3a3a3c';
        this.d2 = (this.page === 1) ? '#ffffff' : '#3a3a3c';
    },

    /* ═════ 绘制 ═════ */

    paintAll: function () {
        this.paintTime();
        this.paintPresets();
    },

    paintTime: function () {
        var ms = this.remainMs < 0 ? 0 : this.remainMs;
        var totalSec = Math.floor(ms / 1000);
        var m = Math.floor(totalSec / 60);
        var s = totalSec % 60;
        var milli = ms % 1000;

        this.mmss = pad2(m) + ':' + pad2(s);
        this.msText = '.' + (milli < 100 ? (milli < 10 ? '00' + milli : '0' + milli) : milli);

        var p = this.totalMs > 0 ? (ms / this.totalMs * 100) : 0;
        this.pct = Math.round(p);
        if (this.pct < 0) { this.pct = 0; }
        if (this.pct > 100) { this.pct = 100; }

        /* 最后 10 秒变红 */
        this.timeColor = (ms <= 10000 && ms > 0) ? '#ff453a' : '#ffffff';

        this.paintBlocks();

        if (this.running) { this.stateText = '计时中'; this.btnText = '暂停'; }
        else if (this.paused) { this.stateText = '已暂停'; this.btnText = '继续'; }
        else { this.stateText = '未开始'; this.btnText = '开始'; }
    },

    /* 12 格流光：随剩余时间熄灭 */
    paintBlocks: function () {
        var lit = Math.round(this.pct / 100 * BLOCKS);
        var on = (this.remainMs <= 10000 && this.remainMs > 0) ? '#ff453a' : '#0a84ff';
        var off = '#1c1c1e';
        this.b0 = (lit > 0) ? on : off;
        this.b1 = (lit > 1) ? on : off;
        this.b2 = (lit > 2) ? on : off;
        this.b3 = (lit > 3) ? on : off;
        this.b4 = (lit > 4) ? on : off;
        this.b5 = (lit > 5) ? on : off;
        this.b6 = (lit > 6) ? on : off;
        this.b7 = (lit > 7) ? on : off;
        this.b8 = (lit > 8) ? on : off;
        this.b9 = (lit > 9) ? on : off;
        this.b10 = (lit > 10) ? on : off;
        this.b11 = (lit > 11) ? on : off;
    },

    paintPresets: function () {
        var i;
        for (i = 0; i < 7; i++) {
            var key = 'p' + i;
            this[key] = (PRESETS[i].ms === this.totalMs) ? '#0a84ff' : '#1c1c1e';
        }
    },

    /* ═════ 预设 ═════ */

    tapP0: function () { this.usePreset(0); },
    tapP1: function () { this.usePreset(1); },
    tapP2: function () { this.usePreset(2); },
    tapP3: function () { this.usePreset(3); },
    tapP4: function () { this.usePreset(4); },
    tapP5: function () { this.usePreset(5); },
    tapP6: function () { this.usePreset(6); },
    tapP7: function () { this.openEdit(); },

    usePreset: function (i) {
        if (this.running) { return; }
        this.totalMs = PRESETS[i].ms;
        this.remainMs = this.totalMs;
        this.paused = false;
        this.vibOnce();
        this.paintAll();
    },

    /* ═════ 自定义 ═════ */

    openEdit: function () {
        if (this.running) { return; }
        var t = this.totalMs;
        this.ehh = pad2(Math.floor(t / 3600000));
        this.emm = pad2(Math.floor((t % 3600000) / 60000));
        this.ess = pad2(Math.floor((t % 60000) / 1000));
        this.eUnit = 1;
        this.paintEdit();
        this.vEdit = true;
        this.vibOnce();
    },

    pickEUHour: function () { this.eUnit = 0; this.paintEdit(); this.vibOnce(); },
    pickEUMin: function () { this.eUnit = 1; this.paintEdit(); this.vibOnce(); },
    pickEUSec: function () { this.eUnit = 2; this.paintEdit(); this.vibOnce(); },

    paintEdit: function () {
        this.ehColor = (this.eUnit === 0) ? '#0a84ff' : '#ffffff';
        this.emColor = (this.eUnit === 1) ? '#0a84ff' : '#ffffff';
        this.esColor = (this.eUnit === 2) ? '#0a84ff' : '#ffffff';
    },

    bumpEdit: function (dir) {
        var h = Number(this.ehh), m = Number(this.emm), s = Number(this.ess);
        if (this.eUnit === 0) { h = h + dir; if (h < 0) { h = 23; } if (h > 23) { h = 0; } }
        else if (this.eUnit === 1) { m = m + dir; if (m < 0) { m = 59; } if (m > 59) { m = 0; } }
        else { s = s + dir; if (s < 0) { s = 59; } if (s > 59) { s = 0; } }
        this.ehh = pad2(h); this.emm = pad2(m); this.ess = pad2(s);
    },

    confirmEdit: function () {
        var t = Number(this.ehh) * 3600000 + Number(this.emm) * 60000 + Number(this.ess) * 1000;
        if (t < 1000) { t = 1000; }
        this.totalMs = t;
        this.remainMs = t;
        this.paused = false;
        this.vEdit = false;
        this.vibOnce();
        this.paintAll();
    },

    /* ═════ 开始 / 暂停 / 重置 ═════ */

    tapStart: function () {
        if (this.running) {
            this.remainMs = this.endAt - new Date().getTime();
            if (this.remainMs < 0) { this.remainMs = 0; }
            this.running = false;
            this.paused = true;
            this.paintTime();
            this.vibOnce();
            return;
        }
        if (this.remainMs <= 0) { this.remainMs = this.totalMs; }
        this.endAt = new Date().getTime() + this.remainMs;
        this.running = true;
        this.paused = false;
        this.vibOnce();
        this.paintTime();
    },

    tapReset: function () {
        this.running = false;
        this.paused = false;
        this.remainMs = this.totalMs;
        this.vibrateRepeat(false);
        this.ringing = false;
        this.paintAll();
        this.vibOnce();
    },

    /* ═════ 待机 ═════ */

    tapStandby: function () {
        this.standby = !this.standby;
        if (this.standby) {
            this.standbyText = '已待机';
            try { brightness.setValue({ value: 1, success: function () {}, fail: function () {} }); } catch (e) {}
        } else {
            this.standbyText = '';
            this.restoreBrightness();
        }
        this.keepScreen(true);
        this.vibOnce();
    },

    restoreBrightness: function () {
        try { brightness.setValue({ value: 200, success: function () {}, fail: function () {} }); } catch (e) {}
    },

    /* ═════ 50ms 主循环 ═════ */

    tick: function () {
        if (!this.running) { return; }

        var now = new Date().getTime();
        var left = this.endAt - now;
        if (left < 0) { left = 0; }

        this.remainMs = left;
        this.paintTime();

        if (left <= 0) {
            this.running = false;
            this.paused = false;
            this.ringing = true;
            this.keepScreen(true);
            this.vibrateRepeat(true);
        }
    },

    tapStop: function () {
        this.ringing = false;
        this.vibrateRepeat(false);
        this.remainMs = this.totalMs;
        this.paintAll();
    },

    /* ═════ 震动 ═════ */

    vibrateRepeat: function (on) {
        if (this._vibTimer) { clearInterval(this._vibTimer); this._vibTimer = null; }
        if (!on) { return; }
        var self = this;
        this.vibStrong();
        this._vibTimer = setInterval(function () { self.vibStrong(); }, 1000);
    },

    vibStrong: function () {
        try {
            device.vibrate({ mode: 'long', type: 'normal', success: function () {}, fail: function () {} });
        } catch (e) {}
    },

    vibOnce: function () {
        try {
            device.vibrate({ type: 'soft', success: function () {}, fail: function () {} });
        } catch (e) {}
    }
};
