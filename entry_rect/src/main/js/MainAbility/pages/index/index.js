import audio from '@system.audio';
import file from '@system.file';
import brightness from '@system.brightness';
import device from '@system.device';

/* ═══════════════════════════════════════════════
   音乐闹钟 v2
   ─ 旋钮：默认全局调音量；进入「编辑时间/自定义计时」后才调时间
   ─ 音频：官方只认 internal://app/music，先把 rawfile 用 file.copy
     原生复制过去再播（不再用 JS 分块读二进制，那会把系统拖崩）
   ─ 待机：亮度降到最低 + 屏幕常亮，尽量让应用活到闹钟时间
   ═══════════════════════════════════════════════ */

var SONGS = [
    { key: 'song1', name: '存活千年', sec: 190 },
    { key: 'song2', name: 'モニタリング', sec: 177 },
    { key: 'song3', name: 'ツバサ', sec: 273 }
];

var PRESETS = [
    { label: '30秒', sec: 30 },
    { label: '5分', sec: 300 },
    { label: '10分', sec: 600 },
    { label: '15分', sec: 900 },
    { label: '30分', sec: 1800 },
    { label: '45分', sec: 2700 },
    { label: '1小时', sec: 3600 },
    { label: '2小时', sec: 7200 }
];

var CROWN_STEP = 1.25;

function pad2(n) {
    return n < 10 ? ('0' + n) : ('' + n);
}

export default {
    data: {
        page: 0,

        /* 闹钟 */
        hh: '07',
        mm: '00',
        hhColor: '#ffffff',
        mmColor: '#0a84ff',
        sel: 1,
        armed: false,
        alarmText: '--:--',
        statusText: '未设定',

        /* 编辑 */
        editing: '',
        vEA: false,
        vET: false,
        ehh: '07',
        emm: '00',
        eth: '00',
        etm: '05',
        ets: '00',
        ehColor: '#0a84ff',
        emColor: '#ffffff',
        esColor: '#ffffff',

        /* 计时器 */
        tmm: '05',
        tss: '00',
        tmmColor: '#ffffff',
        tssColor: '#ffffff',
        timerBtn: '开始',
        timerState: '未开始',
        p0: '#1c1c1e', p1: '#1c1c1e', p2: '#1c1c1e', p3: '#1c1c1e',
        p4: '#1c1c1e', p5: '#1c1c1e', p6: '#1c1c1e', p7: '#1c1c1e',
        p0t: '#ffffff', p1t: '#ffffff', p2t: '#ffffff', p3t: '#ffffff',
        p4t: '#ffffff', p5t: '#ffffff', p6t: '#ffffff', p7t: '#ffffff',

        /* 音量 / 铃声 / 时长 */
        ringName: '存活千年',
        volPct: 70,
        volText: '70%',
        durV: 10,
        durText: '1.0×',

        /* 状态 */
        audioState: '音频待测',
        standby: false,
        standbyText: '',
        ringing: false,
        crownVal: 0,
        d1: '#ffffff', d2: '#3a3a3c', d3: '#3a3a3c'
    },

    onInit: function () {
        this.ringIdx = -1;
        this.volume = 0.7;
        this.durFactor = 1.0;
        this.armed = false;
        this.alarmTarget = 0;
        this.timerTotal = 5 * 60;
        this.timerLeft = 5 * 60;
        this.timerRunning = false;
        this.ringing = false;
        this.standby = false;
        this.editing = '';
        this.eUnit = 1;
        this.crownLast = 0;
        this.crownAcc = 0;
        this._ringTimer = null;
        this._vibTimer = null;
        this._todayMark = '';

        this.nextRing();

        var d = new Date();
        this.setTime(d.getHours() * 60 + d.getMinutes() + 1);
        this.sel = 1;
        this.paintSel();
        this.paintDur();
        this.paintVol();
        this.paintTimer();
        this.paintPresets();

        this.keepScreen(true);

        var self = this;
        this._tick = setInterval(function() { self.tick(); }, 500);
    },

    onShow: function () {
        this.keepScreen(true);
        this.focusCrown(true);
    },

    onHide: function () { this.focusCrown(false); },

    onDestroy: function () {
        if (this._tick) { clearInterval(this._tick); this._tick = null; }
        this.stopAudio();
        this.restoreBrightness();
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

    /* ═══════ 屏幕 / 表冠 ═══════ */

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
        if (this.ringing) { return; }

        this.crownAcc = this.crownAcc + (d > 0 ? 1 : -1);
        var guard = 0;
        while (this.crownAcc >= CROWN_STEP && guard < 8) {
            this.crownAcc = this.crownAcc - CROWN_STEP;
            this.crownStep(1);
            guard++;
        }
        guard = 0;
        while (this.crownAcc <= -CROWN_STEP && guard < 8) {
            this.crownAcc = this.crownAcc + CROWN_STEP;
            this.crownStep(-1);
            guard++;
        }
    },

    /* 旋钮分派：编辑态调时间，其余全局调音量 */
    crownStep: function (dir) {
        if (this.editing === 'alarm') {
            this.bumpEditAlarm(dir);
            return;
        }
        if (this.editing === 'timer') {
            this.bumpEditTimer(dir);
            return;
        }
        this.bumpVolume(dir * 0.1);
        this.vibOnce();
    },

    /* ═══════ 音量（全局） ═══════ */

    paintVol: function () {
        this.volPct = Math.round(this.volume * 100);
        this.volText = this.volPct + '%';
    },

    bumpVolume: function (delta) {
        var v = this.volume + delta;
        if (v < 0) { v = 0; }
        if (v > 1) { v = 1; }
        this.volume = Math.round(v * 10) / 10;
        this.paintVol();
        try { if (this.audioOk) { audio.volume = this.volume; } } catch (e) {}
    },

    tapVolDown: function () { this.bumpVolume(-0.1); this.vibOnce(); },
    tapVolUp: function () { this.bumpVolume(0.1); this.vibOnce(); },

    /* ═══════ 闹钟时间 ═══════ */

    tapClock: function () {
        this.ehh = this.hh;
        this.emm = this.mm;
        this.eUnit = 1;
        this.paintEditAlarm();
        this.editing = 'alarm';
        this.vEA = true;
        this.vET = false;
        this.vibOnce();
    },

    pickEUHour: function () { this.eUnit = 0; this.paintEditAlarm(); this.paintEditTimer(); this.vibOnce(); },
    pickEUMin: function () { this.eUnit = 1; this.paintEditAlarm(); this.paintEditTimer(); this.vibOnce(); },
    pickEUSec: function () { this.eUnit = 2; this.paintEditTimer(); this.vibOnce(); },

    pickEditUnit: function (u) {
        this.eUnit = u;
        this.paintEditAlarm();
        this.vibOnce();
    },

    paintEditAlarm: function () {
        this.ehColor = (this.eUnit === 0) ? '#0a84ff' : '#ffffff';
        this.emColor = (this.eUnit === 1) ? '#0a84ff' : '#ffffff';
    },

    bumpEditAlarm: function (dir) {
        var t = Number(this.ehh) * 60 + Number(this.emm) + dir * (this.eUnit === 0 ? 60 : 1);
        t = ((t % 1440) + 1440) % 1440;
        this.ehh = pad2(Math.floor(t / 60));
        this.emm = pad2(t % 60);
    },

    confirmEditAlarm: function () {
        this.hh = this.ehh;
        this.mm = this.emm;
        this.editing = '';
        this.vEA = false;
        this.vET = false;
        this.vibOnce();
    },

    pickHour: function () { this.sel = 0; this.paintSel(); },
    pickMin: function () { this.sel = 1; this.paintSel(); },

    paintSel: function () {
        this.hhColor = (this.sel === 0) ? '#0a84ff' : '#ffffff';
        this.mmColor = (this.sel === 1) ? '#0a84ff' : '#ffffff';
    },

    setTime: function (m) {
        var t = ((m % 1440) + 1440) % 1440;
        this.hh = pad2(Math.floor(t / 60));
        this.mm = pad2(t % 60);
    },

    /* ═══════ 铃声 / 时长 ═══════ */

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

    /* ═══════ 计时器 ═══════ */

    paintTimer: function () {
        var s = this.timerLeft < 0 ? 0 : this.timerLeft;
        this.tmm = pad2(Math.floor(s / 60));
        this.tss = pad2(s % 60);
        this.timerBtn = this.timerRunning ? '暂停' : '开始';
        this.timerState = this.timerRunning ? '计时中'
            : (this.timerLeft !== this.timerTotal ? '已暂停' : '未开始');
        this.tmmColor = this.timerRunning ? '#0a84ff' : '#ffffff';
        this.tssColor = this.timerRunning ? '#0a84ff' : '#ffffff';
        this.paintPresets();
    },

    paintPresets: function () {
        var self = this;
        var sel = -1;
        for (var i = 0; i < PRESETS.length; i++) {
            if (PRESETS[i].sec === this.timerTotal) { sel = i; }
        }
        function bg(i) { return (i === sel) ? '#0a84ff' : '#1c1c1e'; }
        function fg(i) { return '#ffffff'; }
        this.p0 = bg(0); this.p1 = bg(1); this.p2 = bg(2); this.p3 = bg(3);
        this.p4 = bg(4); this.p5 = bg(5); this.p6 = bg(6); this.p7 = bg(7);
        this.p0t = fg(0); this.p1t = fg(1); this.p2t = fg(2); this.p3t = fg(3);
        this.p4t = fg(4); this.p5t = fg(5); this.p6t = fg(6); this.p7t = fg(7);
    },

    tapPreset0: function () { this.setPreset(0); },
    tapPreset1: function () { this.setPreset(1); },
    tapPreset2: function () { this.setPreset(2); },
    tapPreset3: function () { this.setPreset(3); },
    tapPreset4: function () { this.setPreset(4); },
    tapPreset5: function () { this.setPreset(5); },
    tapPreset6: function () { this.setPreset(6); },
    tapPreset7: function () { this.setPreset(7); },

    setPreset: function (i) {
        if (this.timerRunning) { return; }
        this.timerTotal = PRESETS[i].sec;
        this.timerLeft = this.timerTotal;
        this.vibOnce();
        this.paintTimer();
    },

    tapCustom: function () {
        if (this.timerRunning) { return; }
        var t = this.timerTotal;
        this.eth = pad2(Math.floor(t / 3600));
        this.etm = pad2(Math.floor((t % 3600) / 60));
        this.ets = pad2(t % 60);
        this.eUnit = 1;
        this.paintEditTimer();
        this.editing = 'timer';
        this.vET = true;
        this.vEA = false;
        this.vibOnce();
    },

    pickTimerUnit: function (u) {
        this.eUnit = u;
        this.paintEditTimer();
        this.vibOnce();
    },

    paintEditTimer: function () {
        this.ehColor = (this.eUnit === 0) ? '#0a84ff' : '#ffffff';
        this.emColor = (this.eUnit === 1) ? '#0a84ff' : '#ffffff';
        this.esColor = (this.eUnit === 2) ? '#0a84ff' : '#ffffff';
    },

    bumpEditTimer: function (dir) {
        var h = Number(this.eth), m = Number(this.etm), s = Number(this.ets);
        if (this.eUnit === 0) { h = h + dir; }
        else if (this.eUnit === 1) { m = m + dir; }
        else { s = s + dir; }

        if (h < 0) { h = 23; }
        if (h > 23) { h = 0; }
        if (m < 0) { m = 59; }
        if (m > 59) { m = 0; }
        if (s < 0) { s = 59; }
        if (s > 59) { s = 0; }

        this.eth = pad2(h); this.etm = pad2(m); this.ets = pad2(s);
    },

    confirmEditTimer: function () {
        var total = Number(this.eth) * 3600 + Number(this.etm) * 60 + Number(this.ets);
        if (total < 1) { total = 1; }
        this.timerTotal = total;
        this.timerLeft = total;
        this.editing = '';
        this.vEA = false;
        this.vET = false;
        this.paintTimer();
        this.vibOnce();
    },

    tapTimer: function () {
        if (this.timerLeft <= 0) { this.timerLeft = this.timerTotal; }
        this.timerRunning = !this.timerRunning;
        this._timerMark = new Date().getTime();
        this.vibOnce();
        this.paintTimer();
    },

    tapReset: function () {
        this.timerRunning = false;
        this._timerMark = 0;
        this.timerLeft = this.timerTotal;
        this.stopAudio();
        this.paintTimer();
        this.vibOnce();
    },

    /* ═══════ 闹钟启停 / 待机 ═══════ */

    tapArm: function () {
        var now = new Date();
        var target = new Date();
        target.setHours(Number(this.hh));
        target.setMinutes(Number(this.mm));
        target.setSeconds(0);
        if (target.getTime() <= now.getTime()) { target.setDate(target.getDate() + 1); }
        this.alarmTarget = target.getTime();
        this.alarmText = this.hh + ':' + this.mm;
        this.armed = true;
        this.statusText = '已设定';
        this.vibOnce();
    },

    tapCancel: function () {
        this.armed = false;
        this.alarmTarget = 0;
        this.statusText = '未设定';
        this.stopAudio();
        this.exitStandby();
        this.vibOnce();
    },

    /* 待机：亮度最低 + 常亮，尽量活到响铃 */
    tapStandby: function () {
        this.standby = true;
        this.standbyText = '已待机';
        try {
            brightness.getValue({
                success: function (d) {
                    self._oldBright = d && d.value ? d.value : 200;
                },
                fail: function () {}
            });
        } catch (e) {}
        var self = this;
        try {
            brightness.setValue({ value: 1, success: function () {}, fail: function () {} });
        } catch (e) {}
        this.keepScreen(true);
        this.vibOnce();
    },

    exitStandby: function () {
        if (!this.standby) { return; }
        this.standby = false;
        this.standbyText = '';
        this.restoreBrightness();
    },

    restoreBrightness: function () {
        try {
            brightness.setValue({ value: 200, success: function () {}, fail: function () {} });
        } catch (e) {}
    },

    /* ═══════ 每 0.5 秒 ═══════ */

    tick: function () {
        if (this.ringing) { return; }

        if (this.armed && this.alarmTarget > 0 && new Date().getTime() >= this.alarmTarget) {
            this.armed = false;
            this.statusText = '时间到';
            this.exitStandby();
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

    /* ═══════ 响铃 ═══════ */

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

    /* ═══════ 音频 ═══════ */

    rawUri: function (idx) { return 'internal://app/rawfile/audio/' + SONGS[idx].key + '.mp3'; },
    musUri: function (idx) { return 'internal://app/music/' + SONGS[idx].key + '.mp3'; },

    /* 写歌单：社区格式 folder/<name> 每行 "文件,?,?,时长;"，再用 cur_playlist 指过去 */
    writePlaylist: function (done) {
        var self = this;
        var lines = '';
        for (var i = 0; i < SONGS.length; i++) {
            lines += SONGS[i].key + '.mp3,1,0,' + SONGS[i].sec + ';';
        }
        try {
            file.mkdir({ uri: 'internal://app/folder', recursive: true, success: function(){}, fail: function(){} });
            file.mkdir({ uri: 'internal://app/music_info', recursive: true, success: function(){}, fail: function(){} });
        } catch (e0) {}

        try {
            file.writeText({
                uri: 'internal://app/folder/album',
                text: lines,
                success: function () {
                    try {
                        file.writeText({
                            uri: 'internal://app/cur_playlist',
                            text: 'album',
                            success: function () { done(true); },
                            fail: function () { done(false); }
                        });
                    } catch (e2) { done(false); }
                },
                fail: function () { done(false); }
            });
        } catch (e1) { done(false); }
    },

    /* 用原生 file.copy 把 rawfile 复制到 music 目录（音频服务只认 music） */
    prepare: function (idx, done) {
        var self = this;
        if (this._prepared && this._prepared[idx]) { done(true); return; }

        try {
            file.mkdir({ uri: 'internal://app/music', recursive: true, success: function () {}, fail: function () {} });
        } catch (e) {}

        try {
            file.access({
                uri: this.musUri(idx),
                success: function () {
                    self._prepared = self._prepared || {};
                    self._prepared[idx] = true;
                    done(true);
                },
                fail: function () {
                    try {
                        file.copy({
                            srcUri: self.rawUri(idx),
                            dstUri: self.musUri(idx),
                            success: function () {
                                self._prepared = self._prepared || {};
                                self._prepared[idx] = true;
                                if (self._plDone) { done(true); return; }
                                self.writePlaylist(function (ok) {
                                    self._plDone = true;
                                    self._plOk = ok;
                                    done(true);
                                });
                            },
                            fail: function () { done(false); }
                        });
                    } catch (e2) { done(false); }
                }
            });
        } catch (e3) { done(false); }
    },

    playSong: function () {
        var self = this;
        this.prepare(this.ringIdx, function (ok) {
            try {
                self.stopAudio();
                audio.src = ok ? self.musUri(self.ringIdx) : self.rawUri(self.ringIdx);
                audio.loop = true;
                audio.volume = self.volume;
                audio.play();
                var ms = SONGS[self.ringIdx].sec * 1000 * self.durFactor;
                self._ringTimer = setTimeout(function () { self.stopAudio(); }, ms);
            } catch (e) {
                self.audioState = '播放异常';
            }
        });
    },

    stopAudio: function () {
        if (this._ringTimer) { clearTimeout(this._ringTimer); this._ringTimer = null; }
        try { audio.stop(); } catch (e) {}
    },

    tapTest: function () {
        var self = this;
        if (this._testing) { return; }
        this._testing = true;
        this.audioState = '试听中…';
        this.vibOnce();

        this.prepare(this.ringIdx, function (ok) {
            var src = ok ? self.musUri(self.ringIdx) : self.rawUri(self.ringIdx);
            var note = ok ? 'm' : 'r';
            try {
                self.stopAudio();
                audio.src = src;
                audio.loop = false;
                audio.volume = self.volume;
                audio.play();
            } catch (e) {
                self.audioState = '试听异常';
                self._testing = false;
                return;
            }
            setTimeout(function () {
                try {
                    audio.getPlayState({
                        success: function (d) {
                            var st = (d && d.state) ? d.state : '?';
                            var du = (d && d.duration) ? d.duration : 0;
                            if (st === 'playing' || du > 0) {
                                self.audioOk = true;
                                self.audioState = '音频可用 ' + du + 's';
                            } else {
                                self.audioOk = false;
                                self.audioState = '系统不允许播放' + (self._plOk ? ' /歌单OK' : ' /歌单失败');
                            }
                        },
                        fail: function (d, code) {
                            self.audioOk = false;
                            self.audioState = '系统不允许播放' + (self._plOk ? ' /歌单OK' : ' /歌单失败');
                        }
                    });
                } catch (e2) { self.audioState = '查询异常'; }
                setTimeout(function () {
                    try { audio.stop(); } catch (e3) {}
                    self._testing = false;
                }, 1200);
            }, 1100);
        });
    },

    /* ═══════ 震动 ═══════ */

    vibrateRepeat: function (on) {
        if (this._vibTimer) { clearInterval(this._vibTimer); this._vibTimer = null; }
        if (!on) { return; }
        var self = this;
        this.vibStrong();
        this._vibTimer = setInterval(function () { self.vibStrong(); }, 1000);
    },

    /* 响铃用长震动，比软震动更容易叫醒 */
    vibStrong: function () {
        var done = false;
        try {
            device.vibrate({
                mode: 'long',
                type: 'normal',
                success: function () { done = true; },
                fail: function () { done = true; }
            });
        } catch (e) {}
        if (!done) {
            try { device.vibrate({ type: 'normal', success: function () {}, fail: function () {} }); } catch (e2) {}
        }
    },

    vibOnce: function () {
        try {
            device.vibrate({ type: 'soft', success: function () {}, fail: function () {} });
        } catch (e) {}
    }
};
