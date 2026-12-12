/** 震动与格式化小工具（无 Promise） */
import device from '@system.device';

export function vibrate(type) {
    try {
        device.vibrate({
            type: type || 'soft',
            success: function () {},
            fail: function () {}
        });
    } catch (e) {}
}

export function pad2(n) {
    return n < 10 ? ('0' + n) : ('' + n);
}

export function starText(n) {
    var s = '';
    for (var i = 0; i < n; i++) { s += '★'; }
    return s;
}

export function starBlink(n, on) {
    var full = '';
    var empty = '';
    for (var i = 0; i < n; i++) {
        full += '★';
        empty += (i === 0 && !on) ? '☆' : '★';
    }
    return on ? full : empty;
}
