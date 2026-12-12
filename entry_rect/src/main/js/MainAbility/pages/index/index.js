import audio from '@system.audio';
import file from '@system.file';
import brightness from '@system.brightness';
import device from '@system.device';
import storage from '@system.storage';

/* ────────────────────────────────────────────────
   音乐闹钟 · Lite Wearable
   约束（官方文档实测）：
   1. 无后台：靠 @system.brightness.setKeepScreenOn 让屏幕不自动熄灭，应用持续存活
   2. 音频只吃 MP3，路径必须是 internal://app/ 下，rawfile 需先复制到可写目录
   3. 定时器用 setInterval（2048 等第三方应用已在用，可靠）
   ──────────────────────────────────────────────── */

var RINGS = [
    { key: 'song_wake', name: '小丛雨的叫醒服务', sec: 68 },
    { key: 'ring1_bell', name: '清脆钟声', sec: 12 },
    { key: 'ring2_marimba', name: '木琴', sec: 12 },
    { key: 'ring3_soft', name: '柔和', sec: 12 },
    { key: 'ring4_alert', name: '急促', sec: 12 }
];
var CHUNK = 4096;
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
        colonColor: '#ffffff',
        sel: 1,

        ringName: '清脆钟声',
        durV: 10,
        durText: '1.0×',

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
        crownVal: 0,
        audioState: '音频待测',
        r1: '',
        r2: '',
        r3: '',
        r4: ''
    },

    onInit: function () {
        this.durFactor = 1.0;
        this.armed = false;
        this.alarmTarget = 0;
        this.timerTotal = 5 * 60;
        this.timerLeft = 5 * 60;
        this.timerRunning = false;
        this.ringing = false;
        this.crownLast = 0;
        this.crownAcc = 0;
        this._copied = {};
        this._ringTimer = null;
        this._vibTimer = null;

        this.ringIdx = -1;
        this.nextRing();   /* 0 → 清脆钟声 */

        /* 初始时间：当前时间 +1 分钟 */
        var d = new Date();
        var t = d.getHours() * 60 + d.getMinutes() + 1;
        this.sel = 1;
        this.setTime(t);
        this.paintSel();
        this.paintDur();
        this.paintTimer();

        this.keepScreen(true);

        var self = this;
        this._tick = setInterval(function () {
            self.tick();
        }, 500);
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

    /* ───────── 屏幕常亮 & 表冠 ───────── */

    keepScreen: function (on) {
        try {
            brightness.setKeepScreenOn({
                keepScreenOn: on,
                success: function () {},
                fail: function () {}
            });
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

    /* 表冠走一格：不同页面调不同东西 */
    step: function (dir) {
        if (this.ringing) { return; }
        if (this.page === 0) {
            if (this.armed) { return; }
            this.bumpTime(dir);
        } else if (this.page === 1) {
            if (this.timerRunning) { return; }
            var m = Math.floor(this.timerTotal / 60) + dir;
            if (m < 1) { m = 1; }
            if (m > 60) { m = 60; }
            this.timerTotal = m * 60;
            this.timerLeft = this.timerTotal;
            this.paintTimer();
        }
    },

    onPageChange: function (evt) {
        var i = evt && evt.index !== undefined ? Number(evt.index) : 0;
        this.page = i;
    },

    /* ───────── 闹钟时间 ───────── */

    pickHour: function () {
        this.sel = 0;
        this.paintSel();
    },

    pickMin: function () {
        this.sel = 1;
        this.paintSel();
    },

    bumpTime: function (dir) {
        var t = Number(this.hh) * 60 + Number(this.mm);
        if (this.sel === 0) {
            t = t + dir * 60;
        } else {
            t = t + dir;
        }
        t = ((t % 1440) + 1440) % 1440;
        this.setTime(t);
    },

    setTime: function (minutesOfDay) {
        var t = ((minutesOfDay % 1440) + 1440) % 1440;
        this.hh = pad2(Math.floor(t / 60));
        this.mm = pad2(t % 60);
    },

    paintSel: function () {
        this.hhColor = (this.sel === 0) ? '#0a84ff' : '#ffffff';
        this.mmColor = (this.sel === 1) ? '#0a84ff' : '#ffffff';
    },

    /* ───────── 铃声与时长 ───────── */

    tapRing: function () {
        this.nextRing();
        this.prefetchRing(this.ringIdx);
    },

    nextRing: function () {
        this.ringIdx = (this.ringIdx + 1) % RINGS.length;
        this.ringName = RINGS[this.ringIdx].name;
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

    /* ───────── 闹钟启动 / 取消 ───────── */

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
        this.prefetchRing(this.ringIdx);
    },

    tapCancel: function () {
        this.armed = false;
        this.alarmTarget = 0;
        this.statusText = '未设定';
        this.stopAudio();
    },

    /* ───────── 计时器 ───────── */

    paintTimer: function () {
        var s = this.timerLeft;
        if (s < 0) { s = 0; }
        this.tmm = pad2(Math.floor(s / 60));
        this.tss = pad2(s % 60);
        this.timerBtn = this.timerRunning ? '暂停' : '开始';
        if (this.timerRunning) {
            this.timerState = '计时中';
        } else if (this.timerLeft !== this.timerTotal) {
            this.timerState = '已暂停';
        } else {
            this.timerState = '未开始';
        }
        this.tmColor = this.timerRunning ? '#0a84ff' : '#ffffff';
        this.tsColor = this.timerRunning ? '#0a84ff' : '#ffffff';
    },

    tapTimer: function () {
        if (this.timerLeft <= 0) {
            this.timerLeft = this.timerTotal;
        }
        this.timerRunning = !this.timerRunning;
        this._timerMark = new Date().getTime();
        if (this.timerRunning) {
            this.prefetchRing(this.ringIdx);
        }
        this.paintTimer();
    },

    tapReset: function () {
        this.timerRunning = false;
        this._timerMark = 0;
        this.timerLeft = this.timerTotal;
        this.stopAudio();
        this.paintTimer();
    },

    pickTimerMin: function () {
        this.page = 1;
    },

    /* ───────── 每秒推进 ───────── */

    tick: function () {
        if (this.ringing) { return; }

        if (this.armed && this.alarmTarget > 0) {
            if (new Date().getTime() >= this.alarmTarget) {
                this.armed = false;
                this.statusText = '时间到';
                this.startRing('alarm');
                return;
            }
        }

        if (this.timerRunning) {
            if (new Date().getTime() >= this.nextTimerAt()) {
                this.timerLeft = this.timerLeft - 1;
                this._timerMark = new Date().getTime();
                if (this.timerLeft <= 0) {
                    this.timerLeft = 0;
                    this.timerRunning = false;
                    this.paintTimer();
                    this.startRing('timer');
                    return;
                }
                this.paintTimer();
            }
        }
    },

    nextTimerAt: function () {
        if (!this._timerMark) { this._timerMark = new Date().getTime(); }
        return this._timerMark + 1000;
    },

    /* ───────── 响铃 ───────── */

    startRing: function (kind) {
        this.ringing = true;
        this.ringKind = kind;
        this.keepScreen(true);
        this.playRing();
        this.vibrateRepeat(true);
    },

    tapStop: function () {
        this.ringing = false;
        this.stopAudio();
        this.vibrateRepeat(false);
        this.statusText = '未设定';
    },

    /* ───────── 音频 ───────── */

    ringUri: function (idx) {
        return 'internal://app/audio/' + RINGS[idx].key + '.mp3';
    },

    rawUri: function (idx) {
        return 'internal://app/rawfile/audio/' + RINGS[idx].key + '.mp3';
    },

    /* 把 rawfile 里的 mp3 复制到可写目录（音频接口只认 internal://app/） */
    prefetchRing: function (idx, done) {
        var self = this;
        if (this._copied[idx]) {
            if (done) { done(true); }
            return;
        }

        try {
            file.mkdir({
                uri: 'internal://app/audio',
                recursive: true,
                success: function () {},
                fail: function () {}
            });
        } catch (e) {}

        try {
            file.access({
                uri: this.ringUri(idx),
                success: function () {
                    self._copied[idx] = true;
                    if (done) { done(true); }
                },
                fail: function () {
                    self.copyChunk(idx, 0, done);
                }
            });
        } catch (e) {
            if (done) { done(false); }
        }
    },

    copyChunk: function (idx, pos, done) {
        var self = this;
        var src = this.rawUri(idx);
        var dst = this.ringUri(idx);

        file.readArrayBuffer({
            uri: src,
            position: pos,
            length: CHUNK,
            success: function (data) {
                var buf = data && data.buffer;
                if (!buf) {
                    self._copied[idx] = (pos > 0);
                    if (done) { done(self._copied[idx] === true); }
                    return;
                }
                var len = buf.byteLength;
                if (!len) {
                    self._copied[idx] = true;
                    if (done) { done(true); }
                    return;
                }
                file.writeArrayBuffer({
                    uri: dst,
                    buffer: buf,
                    position: pos,
                    success: function () {
                        if (len < CHUNK) {
                            self._copied[idx] = true;
                            if (done) { done(true); }
                        } else {
                            self.copyChunk(idx, pos + len, done);
                        }
                    },
                    fail: function () {
                        if (done) { done(false); }
                    }
                });
            },
            fail: function () {
                self._copied[idx] = (pos > 0);
                if (done) { done(self._copied[idx] === true); }
            }
        });
    },

    playRing: function () {
        var self = this;
        var idx = this.ringIdx;

        this.prefetchRing(idx, function (ok) {
            if (!ok) {
                self.statusText = '音频不可用';
                return;
            }
            try {
                audio.src = self.ringUri(idx);
                audio.loop = true;
                audio.volume = 1.0;
                audio.play();
                self.audioState = '已调用 play()';
                self.queryAudioState();

                var ms = RINGS[idx].sec * 1000 * self.durFactor;
                self._ringTimer = setTimeout(function () {
                    self.stopAudio();
                }, ms);
            } catch (e) {
                self.statusText = '播放失败';
                self.audioState = '异常: ' + (e && e.message ? e.message : 'unknown');
            }
        });
    },

    tapAudioTest: function () {
        var self = this;
        this.r1 = '…';
        this.r2 = '…';
        this.r3 = '…';
        this.r4 = '…';

        var cands = [
            { tag: 'A rawfile', src: 'internal://app/rawfile/audio/song_wake.mp3' },
            { tag: 'B 复制目录', src: 'internal://app/audio/song_wake.mp3' },
            { tag: 'C 绝对路径', src: '/resources/rawfile/audio/song_wake.mp3' },
            { tag: 'D common', src: '/common/audio/song_wake.mp3' }
        ];
        var slots = ['r1', 'r2', 'r3', 'r4'];

        function runOne(i) {
            if (i >= cands.length) {
                self.stopAudio();
                return;
            }
            var c = cands[i];
            var slot = slots[i];
            try {
                audio.stop();
            } catch (e0) {}
            try {
                audio.src = c.src;
                audio.loop = false;
                audio.volume = 1.0;
                audio.play();
                self[slot] = c.tag + ' → 已调用';
            } catch (e) {
                self[slot] = c.tag + ' → 异常';
                setTimeout(function () { runOne(i + 1); }, 200);
                return;
            }
            setTimeout(function () {
                try {
                    audio.getPlayState({
                        success: function (d) {
                            var st = (d && d.state) ? d.state : '?';
                            var du = (d && d.duration) ? d.duration : 0;
                            self[slot] = c.tag + ' → ' + st + (du > 0 ? (' ' + du + 's') : '');
                        },
                        fail: function (d, code) {
                            self[slot] = c.tag + ' → 查询失败 ' + code;
                        }
                    });
                } catch (e2) {
                    self[slot] = c.tag + ' → 查询异常';
                }
                setTimeout(function () {
                    try { audio.stop(); } catch (e3) {}
                    runOne(i + 1);
                }, 700);
            }, 700);
        }

        /* B 之前先把文件复制过去 */
        this.prefetchRing(0, function () {
            runOne(0);
        });
    },

    queryAudioState: function () {
        var self = this;
        try {
            audio.getPlayState({
                success: function (d) {
                    self.audioState = 'state=' + (d && d.state ? d.state : '?')
                        + ' 时长=' + (d && d.duration ? d.duration : '?');
                },
                fail: function (d, code) {
                    self.audioState = 'getPlayState 失败 code=' + code;
                }
            });
        } catch (e) {
            self.audioState = 'getPlayState 异常';
        }
    },

    stopAudio: function () {
        if (this._ringTimer) {
            clearTimeout(this._ringTimer);
            this._ringTimer = null;
        }
        try {
            audio.stop();
        } catch (e) {}
    },

    vibrateRepeat: function (on) {
        if (this._vibTimer) {
            clearInterval(this._vibTimer);
            this._vibTimer = null;
        }
        if (!on) { return; }
        var self = this;
        this.vibOnce();
        this._vibTimer = setInterval(function () {
            self.vibOnce();
        }, 900);
    },

    vibOnce: function () {
        try {
            device.vibrate({
                type: 'normal',
                success: function () {},
                fail: function () {}
            });
        } catch (e) {}
    }
};
