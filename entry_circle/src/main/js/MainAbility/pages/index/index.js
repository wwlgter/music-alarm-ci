import audio from '@system.audio';
import brightness from '@system.brightness';
import device from '@system.device';

/* ──────────────────────────────────────────────
   音乐闹钟 · Lite Wearable (WATCH FIT 3)
   崩溃复盘：上一版在到点时把 rawfile 里的 mp3 用 readArrayBuffer
   按 4KB 分块复制到可写目录，二进制大文件把运行时拖崩（手表直接关机）。
   本版彻底删掉复制逻辑，直接以 rawfile 路径播放，并且：
   1) 音频默认“未启用”，只有试听被判定成功后，闹钟到点才发声
   2) 到点先震动 + 全屏响铃界面，音频失败也不影响叫醒
   ────────────────────────────────────────────── */

var SONGS = [
    { key: 'song1', name: '存活千年', sec: 190 },
    { key: 'song2', name: 'モニタリング', sec: 177 },
    { key: 'song3', name: 'ツバサ', sec: 273 }
];

var CROWN_STEP = 1.25;

function pad2(n) {
    return n < 10 ? ('0' + n) : ('' + n);
}

export default {
    data: {
        page: 0,

        hh: '07',
        mm: '00',
        hhColor: '#ffffff',
        mmColor: '#0a84ff',
        sel: 1,

        ringName: '存活千年',
        durV: 10,
        durText: '1.0×',

        volV: 7,
        volText: '70%',

        armed: false,
        alarmText: '--:--',
        statusText: '未设定',

        tmm: '05',
        tss: '00',
        tmColor: '#ffffff',
        tsColor: '#ffffff',
        timerBtn: '开始',
        timerState: '未开始',

        ringing: false,
        audioOk: false,
        audioState: '音频未启用',
        crownVal: 0,
        d1: '#ffffff',
        d2: '#3a3a3c',
        d3: '#3a3a3c'
    },

    onInit: function () {
        this.ringIdx = -1;
        this.durFactor = 1.0;
        this.volume = 0.7;
        this.armed = false;
        this.alarmTarget = 0;
        this.timerTotal = 5 * 60;
        this.timerLeft = 5 * 60;
        this.timerRunning = false;
        this.ringing = false;
        this.audioOk = false;
        this.crownLast = 0;
        this.crownAcc = 0;
        this._ringTimer = null;
        this._vibTimer = null;

        this.nextRing();

        var d = new Date();
        var t = d.getHours() * 60 + d.getMinutes() + 1;
        this.sel = 1;
        this.setTime(t);
        this.paintSel();
        this.paintDur();
        this.paintTimer();

        this.keepScreen(true);

        var self = this;
        this._tick = setInterval(function() { self.tick(); }, 500);
    },

    onShow: function () {
        this.keepScreen(true);
        this.focusCrown(true);
    },

    onHide: function () {
        this.focusCrown(false);
    },

    onDestroy: function () {
        if (this._tick) { clearInterval(this._tick); this._tick = null; }
        this.stopAudio();
    },

    /* ───── 常亮 / 表冠 ───── */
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
            this.step(1);
            guard++;
        }
        guard = 0;
        while (this.crownAcc <= -CROWN_STEP && guard < 8) {
            this.crownAcc = this.crownAcc + CROWN_STEP;
            this.step(-1);
            guard++;
        }
    },

    step: function (dir) {
        if (this.ringing) { return; }
        if (this.page === 0) {
            if (!this.armed) { this.bumpTime(dir); }
        } else if (this.page === 1) {
            if (!this.timerRunning) {
                var m = Math.floor(this.timerTotal / 60) + dir;
                if (m < 1) { m = 1; }
                if (m > 60) { m = 60; }
                this.timerTotal = m * 60;
                this.timerLeft = this.timerTotal;
                this.paintTimer();
            }
        } else {
            this.bumpVolume(dir * 0.1);
        }
    },

    onPageChange: function (evt) {
        this.page = (evt && evt.index !== undefined) ? Number(evt.index) : 0;
        this.paintDots();
    },

    paintDots: function () {
        this.d1 = (this.page === 0) ? '#ffffff' : '#3a3a3c';
        this.d2 = (this.page === 1) ? '#ffffff' : '#3a3a3c';
        this.d3 = (this.page === 2) ? '#ffffff' : '#3a3a3c';
    },

    /* ───── 闹钟时间 ───── */
    pickHour: function () { this.sel = 0; this.paintSel(); },
    pickMin: function () { this.sel = 1; this.paintSel(); },

    bumpTime: function (dir) {
        var t = Number(this.hh) * 60 + Number(this.mm) + dir * (this.sel === 0 ? 60 : 1);
        this.setTime(t);
    },

    setTime: function (m) {
        var t = ((m % 1440) + 1440) % 1440;
        this.hh = pad2(Math.floor(t / 60));
        this.mm = pad2(t % 60);
    },

    paintSel: function () {
        this.hhColor = (this.sel === 0) ? '#0a84ff' : '#ffffff';
        this.mmColor = (this.sel === 1) ? '#0a84ff' : '#ffffff';
    },

    /* ───── 铃声 / 时长 / 音量 ───── */
    tapRing: function () {
        this.nextRing();
        this.audioOk = false;
        this.audioState = '换了铃声，需重新试听';
    },

    nextRing: function () {
        this.ringIdx = (this.ringIdx + 1) % SONGS.length;
        this.ringName = SONGS[this.ringIdx].name;
    },

    onDur: function (evt) {
        var v = Number(evt && evt.value);
        if (!v || v < 1) { v = 1; }
        if (v > 10) { v = 10; }
        this.durV = v;
        this.paintDur();
    },

    paintDur: function () {
        this.durFactor = this.durV / 10;
        this.durText = this.durFactor.toFixed(1) + '×';
    },

    tapVolDown: function () { this.bumpVolume(-0.1); },
    tapVolUp: function () { this.bumpVolume(0.1); },

    bumpVolume: function (delta) {
        var v = this.volume + delta;
        if (v < 0) { v = 0; }
        if (v > 1) { v = 1; }
        this.volume = Math.round(v * 10) / 10;
        this.volV = Math.round(this.volume * 10);
        this.volText = Math.round(this.volume * 100) + '%';
        try { audio.volume = this.volume; } catch (e) {}
    },

    /* ───── 闹钟启停 ───── */
    tapArm: function () {
        var now = new Date();
        var target = new Date();
        target.setHours(Number(this.hh));
        target.setMinutes(Number(this.mm));
        target.setSeconds(0);
        if (target.getTime() <= now.getTime()) {
            target.setDate(target.getDate() + 1);
        }
        this.alarmTarget = target.getTime();
        this.alarmText = this.hh + ':' + this.mm;
        this.armed = true;
        this.statusText = '已设定';
    },

    tapCancel: function () {
        this.armed = false;
        this.alarmTarget = 0;
        this.statusText = '未设定';
        this.stopAudio();
    },

    /* ───── 计时器 ───── */
    paintTimer: function () {
        var s = this.timerLeft < 0 ? 0 : this.timerLeft;
        this.tmm = pad2(Math.floor(s / 60));
        this.tss = pad2(s % 60);
        this.timerBtn = this.timerRunning ? '暂停' : '开始';
        if (this.timerRunning) { this.timerState = '计时中'; }
        else if (this.timerLeft !== this.timerTotal) { this.timerState = '已暂停'; }
        else { this.timerState = '未开始'; }
        this.tmColor = this.timerRunning ? '#0a84ff' : '#ffffff';
        this.tsColor = this.timerRunning ? '#0a84ff' : '#ffffff';
    },

    tapTimer: function () {
        if (this.timerLeft <= 0) { this.timerLeft = this.timerTotal; }
        this.timerRunning = !this.timerRunning;
        this._timerMark = new Date().getTime();
        this.paintTimer();
    },

    tapReset: function () {
        this.timerRunning = false;
        this._timerMark = 0;
        this.timerLeft = this.timerTotal;
        this.stopAudio();
        this.paintTimer();
    },

    /* ───── 每秒推进 ───── */
    tick: function () {
        if (this.ringing) { return; }

        if (this.armed && this.alarmTarget > 0 && new Date().getTime() >= this.alarmTarget) {
            this.armed = false;
            this.statusText = '时间到';
            this.startRing();
            return;
        }

        if (this.timerRunning) {
            if (!this._timerMark) { this._timerMark = new Date().getTime(); }
            if (new Date().getTime() >= this._timerMark + 1000) {
                this._timerMark = this._timerMark + 1000;
                this.timerLeft = this.timerLeft - 1;
                if (this.timerLeft <= 0) {
                    this.timerLeft = 0;
                    this.timerRunning = false;
                    this.paintTimer();
                    this.startRing();
                    return;
                }
                this.paintTimer();
            }
        }
    },

    /* ───── 响铃 ───── */
    startRing: function () {
        this.ringing = true;
        this.keepScreen(true);
        this.vibrateRepeat(true);
        if (this.audioOk) { this.playSong(); }
    },

    tapStop: function () {
        this.ringing = false;
        this.stopAudio();
        this.vibrateRepeat(false);
        this.statusText = '未设定';
    },

    /* ───── 音频（无复制，直接 rawfile）───── */
    srcOf: function (idx) {
        return 'internal://app/rawfile/audio/' + SONGS[idx].key + '.mp3';
    },

    playSong: function () {
        var self = this;
        try {
            this.stopAudio();
            audio.src = this.srcOf(this.ringIdx);
            audio.loop = true;
            audio.volume = this.volume;
            audio.play();
            var ms = SONGS[this.ringIdx].sec * 1000 * this.durFactor;
            this._ringTimer = setTimeout(function () { self.stopAudio(); }, ms);
        } catch (e) {
            this.audioState = '播放异常';
        }
    },

    stopAudio: function () {
        if (this._ringTimer) { clearTimeout(this._ringTimer); this._ringTimer = null; }
        try { audio.stop(); } catch (e) {}
    },

    /* 试听：用户主动触发，2.5 秒后自动停，用 getPlayState 判定是否真的出声 */
    tapTest: function () {
        var self = this;
        if (this._testing) { return; }
        this._testing = true;
        this.audioState = '试听中…';

        try {
            this.stopAudio();
            audio.src = this.srcOf(this.ringIdx);
            audio.loop = false;
            audio.volume = this.volume;
            audio.play();
        } catch (e) {
            this.audioState = '试听异常';
            this._testing = false;
            return;
        }

        setTimeout(function () {
            try {
                audio.getPlayState({
                    success: function (d) {
                        var st = (d && d.state) ? d.state : '?';
                        var du = (d && d.duration) ? d.duration : 0;
                        if (st === 'playing' || st === 'play' || du > 0) {
                            self.audioOk = true;
                            self.audioState = '音频可用 ' + du + 's';
                        } else {
                            self.audioOk = false;
                            self.audioState = '无声 state=' + st;
                        }
                    },
                    fail: function (d, code) {
                        self.audioOk = false;
                        self.audioState = '查询失败 ' + code;
                    }
                });
            } catch (e2) {
                self.audioState = '查询异常';
            }
            setTimeout(function () {
                try { audio.stop(); } catch (e3) {}
                self._testing = false;
            }, 1400);
        }, 1100);
    },

    /* ───── 震动 ───── */
    vibrateRepeat: function (on) {
        if (this._vibTimer) { clearInterval(this._vibTimer); this._vibTimer = null; }
        if (!on) { return; }
        var self = this;
        this.vibOnce();
        this._vibTimer = setInterval(function () { self.vibOnce(); }, 900);
    },

    vibOnce: function () {
        try {
            device.vibrate({ type: 'normal', success: function () {}, fail: function () {} });
        } catch (e) {}
    }
};
