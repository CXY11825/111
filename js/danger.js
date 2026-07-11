// ============================================================
// 危险区域逗留系统 - 前端脚本
// ============================================================

var API_BASE = window.location.protocol + '//' + window.location.hostname + ':' + window.location.port;
var store = { user: null, isLoggedIn: false, role: '', currentPage: null, pollTimer: null, zones: [], dangerDevices: [] };
var eventCache = [];

async function api(method, url, body, isFormData) {
    var opts = { method: method };
    if (isFormData) { opts.body = body; }
    else if (body) { opts.headers = { 'Content-Type': 'application/json' }; opts.body = JSON.stringify(body); }
    try { var r = await fetch(API_BASE + url, opts); return await r.json(); }
    catch(e) { return { result: 'error', msg: e.message }; }
}

function fmt(s) {
    if (!s) return '-';
    try { return new Date(s).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }); }
    catch(e) { return s; }
}

function esc(s) {
    if (!s) return '';
    return s.replace(/&/g, '&').replace(/</g, '<').replace(/>/g, '>');
}

function badgeClass(type) {
    if (type === 'danger' || type === '持续感应超时' || type === '配电室持续感应超时' || type === '水池旁持续感应超时' || type === '窗台持续感应超时' || type === '危险区域闯入') return 'badge-danger';
    if (type === 'waterside') return 'badge-warn';
    return 'badge-info';
}

// ===== 登录 =====
function initLogin() {
    var form = document.getElementById('login-form');
    form.addEventListener('submit', async function(e) {
        e.preventDefault();
        var username = document.getElementById('login-username').value.trim();
        var password = document.getElementById('login-password').value;
        var errEl = document.getElementById('login-error');
        var r = await api('POST', '/login', { username: username, password: password });
        if (r.result === 'ok') {
            localStorage.setItem('danger_user', JSON.stringify(r));
            enterApp(r);
        } else {
            errEl.textContent = r.msg || '登录失败';
        }
    });
}

function enterApp(userData) {
    store.user = { userId: userData.userId, username: userData.username, role: userData.role };
    store.isLoggedIn = true; store.role = userData.role;
    document.getElementById('login-layer').classList.add('hidden');
    document.getElementById('app-layer').classList.remove('hidden');
    document.getElementById('current-user').textContent = '';
    document.getElementById('role-badge').textContent = '';
    initNav();
    switchPage('page-overview');
    api('GET', '/api/activeModule?module=danger'); // 页面加载时自动切换硬件模块
    startPolling();
    startWebSocket();
}

function doLogout() {
    store.isLoggedIn = false; store.user = null; store.role = '';
    if (store.pollTimer) clearInterval(store.pollTimer);
    localStorage.removeItem('danger_user');
    location.reload();
}

// ===== 导航 =====
function initNav() {
    document.querySelectorAll('.danger-sidebar .nav-btn').forEach(function(b) {
        b.addEventListener('click', function() {
            document.querySelectorAll('.danger-sidebar .nav-btn').forEach(function(x) { x.classList.remove('active'); });
            this.classList.add('active');
            switchPage(this.dataset.target);
        });
    });
    document.getElementById('logout-btn').addEventListener('click', doLogout);
}

function switchPage(pageId) {
    if (store.currentPage === pageId) return;
    store.currentPage = pageId;
    document.querySelectorAll('.content-page').forEach(function(p) { p.classList.add('hidden'); });
    var target = document.getElementById(pageId);
    if (target) target.classList.remove('hidden');
    if (pageId === 'page-overview') refreshOverview();
    else if (pageId === 'page-timeline') refreshTimeline();
    else if (pageId === 'page-alarms') refreshAlarms();
    else if (pageId === 'page-stats') refreshStats();
    else if (pageId === 'page-config') { loadDangerDevices(); refreshConfig(); }
}

// ===== 设备管理 =====

async function loadDangerDevices() {
    var r = await api('GET', '/danger/devices');
    if (r.result === 'ok') store.dangerDevices = r.data || [];
    renderDeviceTable();
}

function renderDeviceTable() {
    var tb = document.getElementById('ddev-tbody');
    document.getElementById('ddev-count').textContent = '共 ' + store.dangerDevices.length + ' 个设备';
    if (!store.dangerDevices.length) {
        tb.innerHTML = '<tr><td colspan="7" style="color:#999;">暂无设备，请添加</td></tr>';
        return;
    }
    tb.innerHTML = store.dangerDevices.map(function(d) {
        var hwid = d.hardware_device_id || d.id;
        // 查找绑定到此硬件ID的区域
        var boundZone = store.zones.find(function(z) { return z.deviceId === hwid; });
        var zoneInfo = boundZone ? '<span style="color:#2563eb;font-weight:600;">' + esc(boundZone.zoneId) + ' ' + esc(boundZone.zoneName) + '</span>' : '<span style="color:#999;">未绑定</span>';
        return '<tr><td>' + d.id + '</td><td>' + esc(d.device_name) + '</td><td>' + esc(d.device_sn || '-') + '</td><td><b>' + hwid + '</b></td><td>' + zoneInfo + '</td><td>' + fmt(d.created_at) + '</td><td><button class="btn-xs btn-xs-del" onclick="deleteDevice(' + d.id + ')">删除</button></td></tr>';
    }).join('');
}

async function addDevice() {
    var name = document.getElementById('ddev-name').value.trim();
    var sn = document.getElementById('ddev-sn').value.trim();
    var hwid = document.getElementById('ddev-hwid').value.trim();
    if (!name) { alert('请输入设备名称'); return; }
    var body = { device_name: name, device_sn: sn };
    if (hwid) body.hardware_device_id = parseInt(hwid);
    var r = await api('POST', '/danger/addDevice', body);
    alert(r.result === 'ok' ? '设备已添加' : (r.msg || '添加失败'));
    if (r.result === 'ok') {
        document.getElementById('ddev-name').value = '';
        document.getElementById('ddev-sn').value = '';
        document.getElementById('ddev-hwid').value = '';
        loadDangerDevices();
    }
}

async function deleteDevice(id) {
    if (!confirm('确定删除该设备？')) return;
    var r = await api('POST', '/danger/deleteDevice', { id: id });
    alert(r.result === 'ok' ? '已删除' : (r.msg || '删除失败'));
    if (r.result === 'ok') loadDangerDevices();
}

// ===== 数据刷新 =====
async function refreshOverview() {
    var occ = await api('GET', '/danger/occupancy');
    var container = document.getElementById('zone-occupancy');
    if (occ.result === 'ok' && occ.data.length) {
        document.getElementById('stat-active-zones').textContent = occ.data.filter(function(z) { return z.count > 0; }).length;
        container.innerHTML = occ.data.map(function(z) {
            var area = store.zones.find(function(a) { return a.zoneId === z.zoneId; });
            var type = area ? area.zoneType : 'danger';
            return '<div class="zone-card ' + type + '"><div style="font-size:12px;color:#64748b;">' + esc(z.zoneId) + '</div><div style="font-weight:600;">' + esc(z.zoneName) + '</div><div style="font-size:24px;font-weight:700;margin-top:6px;">' + z.count + ' 人</div></div>';
        }).join('');
    } else {
        container.innerHTML = '<p class="hint-text">暂无区域人员数据</p>';
        document.getElementById('stat-active-zones').textContent = '0';
    }

    var today = new Date().toISOString().split('T')[0];
    var stats = await api('GET', '/danger/statistics');
    var todayEnter = 0;
    if (stats.result === 'ok') {
        todayEnter = (stats.data || []).filter(function(s) { return (s.stat_date || '').indexOf(today) === 0; })
            .reduce(function(sum, s) { return sum + (s.enter_count || 0); }, 0);
    }
    document.getElementById('stat-total-enter').textContent = todayEnter;

    var alarms = await api('GET', '/danger/alarms?unresolved=true');
    var todayAlarms = 0;
    if (alarms.result === 'ok') {
        todayAlarms = (alarms.data || []).filter(function(a) { return (a.alarm_time || '').indexOf(today) === 0; }).length;
    }
    document.getElementById('stat-today-alarms').textContent = todayAlarms;

    renderEventTable();
}

async function refreshTimeline() {
    var zoneId = document.getElementById('timeline-zone-filter').value;
    var url = '/danger/records?limit=100' + (zoneId ? '&zoneId=' + encodeURIComponent(zoneId) : '');
    var r = await api('GET', url);
    var tb = document.getElementById('timeline-tbody');
    if (r.result === 'ok' && r.data.length) {
        tb.innerHTML = r.data.map(function(x) {
            var dur = x.duration_seconds || 0;
            var durText = x.leave_time ? dur + ' 秒' : '停留中';
            var typeText = x.is_alert ? '<span class="badge ' + badgeClass(x.alert_type) + '">' + esc(x.alert_type || '告警') + '</span>' : '<span class="badge badge-info">正常</span>';
            return '<tr><td>' + fmt(x.enter_time) + '</td><td>' + fmt(x.leave_time) + '</td><td>' + x.device_id + '</td><td>' + esc(x.zone_name || x.zone_id) + '</td><td>' + durText + '</td><td>' + typeText + '</td></tr>';
        }).join('');
    } else {
        tb.innerHTML = '<tr><td colspan="6">暂无记录</td></tr>';
    }
}

async function refreshAlarms() {
    var unresolved = document.getElementById('alarms-unresolved-only').checked;
    var url = '/danger/alarms' + (unresolved ? '?unresolved=true' : '');
    var r = await api('GET', url);
    var tb = document.getElementById('alarms-tbody');
    if (r.result === 'ok' && r.data.length) {
        tb.innerHTML = r.data.map(function(a) {
            var status = a.is_resolved ? '<span class="badge badge-gray">已处理</span>' : '<span class="badge badge-danger">未处理</span>';
            var btn = !a.is_resolved ? '<button class="btn-mini" onclick="resolveAlarm(' + a.id + ')">处理</button>' : '-';
            return '<tr><td>' + fmt(a.alarm_time) + '</td><td>' + esc(a.zone_name || a.zone_id) + '</td><td>' + a.device_id + '</td><td><span class="badge ' + badgeClass(a.alarm_type) + '">' + esc(a.alarm_type) + '</span></td><td>' + (a.level || '-') + '</td><td>' + status + '</td><td>' + btn + '</td></tr>';
        }).join('');
    } else {
        tb.innerHTML = '<tr><td colspan="7">暂无告警</td></tr>';
    }
}

async function refreshStats() {
    var r = await api('GET', '/danger/statistics');
    var tb = document.getElementById('stats-tbody');
    if (r.result === 'ok' && r.data.length) {
        tb.innerHTML = r.data.map(function(s) {
            return '<tr><td>' + fmt(s.stat_date) + '</td><td>' + esc(s.zone_name || s.zone_id) + '</td><td>' + (s.enter_count || 0) + '</td><td>' + (s.total_duration || 0) + '</td></tr>';
        }).join('');
    } else {
        tb.innerHTML = '<tr><td colspan="4">暂无统计</td></tr>';
    }
}

async function refreshConfig() {
    var r = await api('GET', '/danger/areas');
    store.zones = r.data || [];
    updateZoneFilter();
    renderDeviceTable(); // 区域数据更新后刷新设备绑定列
    var tb = document.getElementById('config-tbody');
    if (r.result === 'ok' && r.data.length) {
        tb.innerHTML = r.data.map(function(a) {
            var typeMap = { danger: '危险区', waterside: '水池旁', windowsill: '窗台' };
            var dv = a.deviceId || '';
            // 绑定下拉
            var selHtml = '<select class="bind-sel" data-zone="' + esc(a.zoneId) + '" onchange="saveBinding(this)"><option value="">未绑定</option>';
            store.dangerDevices.forEach(function(d) {
                var hwid = d.hardware_device_id || d.id;
                var sel = (hwid === dv) ? ' selected' : '';
                selHtml += '<option value="' + hwid + '"' + sel + '>HW#' + hwid + ' ' + esc(d.device_name) + '</option>';
            });
            selHtml += '</select>';
            return '<tr data-zone="' + esc(a.zoneId) + '"><td>' + esc(a.zoneId) + '</td><td><input class="input-field" value="' + esc(a.zoneName) + '" data-field="zoneName"></td><td>' + (typeMap[a.zoneType] || a.zoneType) + '</td><td><input class="input-field" value="' + a.openStart + '" data-field="openStart" style="width:80px;"> ~ <input class="input-field" value="' + a.openEnd + '" data-field="openEnd" style="width:80px;"></td><td><input class="input-field" value="' + a.dangerLevel + '" data-field="dangerLevel" style="width:60px;"></td><td><input class="input-field" value="' + a.lingerThresholdSeconds + '" data-field="lingerThresholdSeconds" style="width:80px;"></td><td><select data-field="isOpen" class="isOpen-select"><option value="1" ' + (a.isOpen === 1 ? 'selected' : '') + '>是</option><option value="0" ' + (a.isOpen !== 1 ? 'selected' : '') + '>否</option></select></td><td>' + selHtml + '</td><td><button class="btn-mini" onclick="saveAreaConfig(this)">保存</button></td></tr>';
        }).join('');
        // 为 isOpen 下拉框绑定 change 事件
        document.querySelectorAll('.isOpen-select').forEach(function(sel) {
            sel.addEventListener('change', function() {
                var row = this.closest('tr');
                var zoneId = row.getAttribute('data-zone');
                var inputs = row.querySelectorAll('input, select');
                var area = { zoneId: zoneId };
                inputs.forEach(function(inp) {
                    var f = inp.getAttribute('data-field');
                    if (!f) return;
                    var v = inp.value;
                    if (f === 'isOpen' || f === 'dangerLevel' || f === 'lingerThresholdSeconds') v = parseInt(v);
                    area[f] = v;
                });
                // 也收集绑定设备选择
                var bindSel = row.querySelector('.bind-sel');
                if (bindSel) area.deviceId = bindSel.value ? parseInt(bindSel.value) : null;
                api('POST', '/danger/areaUpdate', area).then(function(r) {
                    alert(r.result === 'ok' ? '启用状态已保存' : (r.msg || '保存失败'));
                });
            });
        });
    } else {
        tb.innerHTML = '<tr><td colspan="9">加载失败</td></tr>';
    }
}

function updateZoneFilter() {
    var sel = document.getElementById('timeline-zone-filter');
    var cv = sel.value;
    sel.innerHTML = '<option value="">全部区域</option>' + store.zones.map(function(z) {
        return '<option value="' + esc(z.zoneId) + '">' + esc(z.zoneName) + '</option>';
    }).join('');
    sel.value = cv;
}

async function saveBinding(sel) {
    var row = sel.closest('tr');
    var zoneId = row.getAttribute('data-zone');
    var deviceId = sel.value ? parseInt(sel.value) : null;
    var r = await api('POST', '/danger/areaUpdate', { zoneId: zoneId, deviceId: deviceId });
    alert(r.result === 'ok' ? '绑定已保存' : (r.msg || '绑定失败'));
}

async function saveAreaConfig(btn) {
    var row = btn.closest('tr');
    var zoneId = row.getAttribute('data-zone');
    var inputs = row.querySelectorAll('input, select');
    var area = { zoneId: zoneId };
    inputs.forEach(function(inp) {
        var f = inp.getAttribute('data-field');
        if (!f) return;
        var v = inp.value;
        if (f === 'isOpen' || f === 'dangerLevel' || f === 'lingerThresholdSeconds') v = parseInt(v);
        area[f] = v;
    });
    // 收集 bind-sel 的值
    var bindSel = row.querySelector('.bind-sel');
    if (bindSel) area.deviceId = bindSel.value ? parseInt(bindSel.value) : null;
    var r = await api('POST', '/danger/areaUpdate', area);
    alert(r.result === 'ok' ? '保存成功' : (r.msg || '保存失败'));
    if (r.result === 'ok') refreshConfig();
}

async function resolveAlarm(id) {
    if (!confirm('确定处理该告警？')) return;
    var r = await api('POST', '/danger/alarmResolve', { alarmId: id });
    alert(r.result === 'ok' ? '已处理' : (r.msg || '处理失败'));
    if (r.result === 'ok') refreshAlarms();
}

function renderEventTable() {
    var tb = document.getElementById('overview-events');
    if (!eventCache.length) { tb.innerHTML = '<tr><td colspan="5">暂无动态</td></tr>'; return; }
    tb.innerHTML = eventCache.slice(0, 10).map(function(e) {
        var eventText = { zone_enter: '进入区域', zone_leave: '离开区域', alert: '触发告警' }[e.type] || e.type;
        var extra = e.extra !== undefined ? (typeof e.extra === 'number' ? '停留 ' + e.extra + ' 秒' : esc(String(e.extra))) : '';
        return '<tr><td>' + fmt(e.timestamp) + '</td><td>' + e.deviceId + '</td><td>' + esc(e.zoneName || e.zoneId) + '</td><td>' + eventText + '</td><td>' + extra + '</td></tr>';
    }).join('');
}

function addEvent(msg) {
    eventCache.unshift(msg);
    if (eventCache.length > 50) eventCache.pop();
    if (store.currentPage === 'page-overview') renderEventTable();
}

function startPolling() {
    if (store.pollTimer) clearInterval(store.pollTimer);
    store.pollTimer = setInterval(function() {
        if (!store.isLoggedIn) return;
        if (store.currentPage === 'page-overview') refreshOverview();
        else if (store.currentPage === 'page-timeline') refreshTimeline();
        else if (store.currentPage === 'page-alarms') refreshAlarms();
        else if (store.currentPage === 'page-stats') refreshStats();
    }, 3000);
}

function startWebSocket() {
    var wsUrl = 'ws://' + window.location.hostname + ':' + window.location.port + '/ws/danger';
    var ws;
    function connect() {
        try {
            ws = new WebSocket(wsUrl);
            ws.onmessage = function(e) {
                try {
                    var m = JSON.parse(e.data);
                    addEvent(m);
                    if (m.type === 'alert' && store.currentPage !== 'page-overview') {
                        if (store.currentPage === 'page-alarms') refreshAlarms();
                    }
                } catch(x) {}
            };
            ws.onclose = function() { setTimeout(connect, 3000); };
        } catch(x) { setTimeout(connect, 3000); }
    }
    connect();
}

// ===== 初始化 =====
document.addEventListener('DOMContentLoaded', function() {
    initLogin();
    document.getElementById('alarms-unresolved-only').addEventListener('change', refreshAlarms);
    document.getElementById('timeline-zone-filter').addEventListener('change', refreshTimeline);
    try {
        var userData = JSON.parse(localStorage.getItem('danger_user'));
        if (userData && userData.result === 'ok') enterApp(userData);
    } catch(e) {}
});