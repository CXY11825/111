// ============================================================
// 智慧安防系统 - 后台主逻辑（dashboard.html 专用）
// ============================================================

var API_BASE = window.location.protocol + '//' + window.location.hostname + ':9091';
var store = { user: null, isLoggedIn: false, role: '', deviceStatus: 0, armStatus: 0, pollTimer: null, unread: {} };
var RL = { resident: '居民', guard: '小区保安', admin: '安防管理员' };
var NV = {
    resident: ['page-overview','page-device','page-record','page-alarm','page-schedule','page-privacy','page-apply','page-ai'],
    guard:   ['page-overview','page-device','page-record','page-alarm','page-schedule','page-privacy','page-ai'],
    admin:   ['page-overview','page-device','page-record','page-alarm','page-schedule','page-privacy','page-apply','page-auth','page-ai']
};

async function api(method, url, body, isFormData) {
    var opts = { method: method };
    if (isFormData) { opts.body = body; }
    else if (body) { opts.headers = { 'Content-Type': 'application/json' }; opts.body = JSON.stringify(body); }
    try { var r = await fetch(API_BASE + url, opts); return await r.json(); }
    catch(e) { return { result: 'error', msg: e.message }; }
}

function doLogout() {
    store.isLoggedIn = false; store.user = null; store.role = '';
    if (store.pollTimer) clearInterval(store.pollTimer);
    localStorage.removeItem('user');
    window.location.href = '/signin.html';
}

function initNav() {
    document.querySelectorAll('.nav-btn').forEach(function(b) {
        b.addEventListener('click', function() {
            document.querySelectorAll('.nav-btn').forEach(function(x) { x.classList.remove('active'); });
            this.classList.add('active');
            switchPage(this.dataset.target);
        });
    });
}

function switchPage(pageId) {
    document.querySelectorAll('.content-page').forEach(function(p) { p.classList.add('hidden'); });
    var target = document.getElementById(pageId);
    if (target) target.classList.remove('hidden');
    if (pageId === 'page-overview') refreshOverview();
    else if (pageId === 'page-device') renderDeviceList();
    else if (pageId === 'page-record') renderActivityRecords();
    else if (pageId === 'page-alarm') renderAlarmList();
    else if (pageId === 'page-auth') renderUserList();
    else if (pageId === 'page-apply') renderDeviceApplications();
    else if (pageId === 'page-schedule') renderSchedules();
}

function applyPerms() {
    var allowed = NV[store.role] || [];
    document.querySelectorAll('.nav-btn').forEach(function(b) {
        b.style.display = allowed.includes(b.dataset.target) ? 'inline-block' : 'none';
    });
    var first = allowed[0] || 'page-overview';
    switchPage(first);
    document.querySelector('.nav-btn[data-target="' + first + '"]').classList.add('active');
    document.getElementById('resident-device-control').classList.toggle('hidden', store.role !== 'resident');
    try { document.getElementById('resident-activation').classList.toggle('hidden', store.role !== 'resident'); } catch(e) {}
    document.getElementById('guard-stats').classList.toggle('hidden', store.role !== 'guard');
    document.getElementById('admin-device-mgmt').classList.toggle('hidden', store.role !== 'admin');
    document.getElementById('nav-apply').style.display = (store.role === 'resident' || store.role === 'admin') ? 'inline-block' : 'none';
    var badge = document.getElementById('role-badge');
    badge.textContent = RL[store.role] || store.role;
    badge.className = 'role-badge ' + store.role + '-badge';
    if (store.role === 'resident') loadPendingActivation();
    refreshBadges();
}

function updateDot(btn, count) {
    var ex = btn.querySelector('.badge-dot');
    if (ex) ex.remove();
    if (count > 0) {
        var d = document.createElement('span'); d.className = 'badge-dot'; d.textContent = count > 99 ? '99+' : count;
        d.style.cssText = 'background:#e74c3c;color:#fff;font-size:10px;border-radius:10px;padding:0 5px;margin-left:4px;position:relative;top:-6px;';
        btn.appendChild(d);
    }
}

async function refreshBadges() {
    try {
        var uid = store.user ? store.user.userId : 0, r = store.role;
        var alms = await api('GET', '/alarmsByRole?userId=' + uid + '&role=' + r);
        var un = (alms.data || []).filter(function(a) { return a.is_resolved !== 1; });
        var ab = document.querySelector('.nav-btn[data-target="page-alarm"]');
        if (ab) updateDot(ab, un.length);
        if (r === 'resident') {
            var au = await api('GET', '/guardArmAuthsByResident?residentId=' + uid);
            var pen = (au.data || []).filter(function(a) { return a.status === 'pending'; });
            var sb = document.querySelector('.nav-btn[data-target="page-schedule"]');
            if (sb) updateDot(sb, pen.length);
        }
        if (r === 'admin') {
            var ap = await api('GET', '/deviceApplications?status=pending');
            var ab2 = document.querySelector('.nav-btn[data-target="page-apply"]');
            if (ab2) updateDot(ab2, (ap.data || []).length);
        }
    } catch(e) {}
}

async function refreshOverview() {
    if (!store.isLoggedIn) return;
    try {
        var arm = await api('GET', '/armStatus');
        if (arm.result === 'ok') updateArmUI(arm.isArmed === 1);
        var dev = await api('GET', '/deviceStatus');
        if (dev.result === 'ok') updateDeviceUI(dev.status || 0);
        if (store.role === 'guard') {
            var dd = await api('GET', '/devices');
            if (dd.result === 'ok') {
                var arr = dd.data || [];
                document.getElementById('g-online-count').textContent = arr.filter(function(x) { return x.status === 1; }).length;
                document.getElementById('g-offline-count').textContent = arr.filter(function(x) { return x.status === 0; }).length;
            }
            var al = await api('GET', '/alarms');
            if (al.result === 'ok') {
                var cnt = al.data ? al.data.length : 0;
                document.getElementById('g-alarm-count').textContent = cnt;
                document.getElementById('g-alarm-count').className = cnt > 0 ? 'stat-value red' : 'stat-value';
            }
            document.getElementById('g-arm-status-display').textContent = store.armStatus === 1 ? '已布防' : '未布防';
        }
        if (store.role === 'admin') {
            try {
                var d2 = await api('GET', '/devices');
                if (d2.result === 'ok') {
                    var a2 = d2.data || [];
                    document.getElementById('g-online-count').textContent = a2.filter(function(x) { return x.status === 1; }).length;
                    document.getElementById('g-offline-count').textContent = a2.filter(function(x) { return x.status === 0; }).length;
                }
                var a3 = await api('GET', '/alarms');
                if (a3.result === 'ok') document.getElementById('g-alarm-count').textContent = a3.data ? a3.data.length : 0;
                document.getElementById('g-arm-status-display').textContent = store.armStatus === 1 ? '已布防' : '未布防';
                var us = await api('GET', '/users');
                if (us.result === 'ok') document.getElementById('guard-stats').querySelector('.stat-value:first-child').textContent = us.count || 0;
            } catch(e) {}
            document.getElementById('guard-stats').classList.remove('hidden');
        }
        if (store.role === 'resident') { renderResidentHome(); renderGuardAuthRequests(); }
        else if (store.role === 'guard') { renderGuardHome(); renderGuardAuthRequests(); }
        else if (store.role === 'admin') { renderAdminHome(); }
        refreshBadges();
    } catch(e) { console.error(e); }
}

function renderResidentHome() { try { api('GET', '/activities?userId=' + store.user.userId + '&role=resident').then(function(acts) { api('GET', '/alarmsByRole?userId=' + store.user.userId + '&role=resident').then(function(alarms) { var al = (acts.data || []).slice(0, 3); var am = (alarms.data || []).slice(0, 3); var el = document.getElementById('overview-tip'); if (!el) return; var h = '<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:8px;">'; h += '<div class="card" style="padding:14px;"><h3 style="font-size:14px;">📋 最近活动</h3>'; if (al.length === 0) h += '<p class="hint-text">暂无</p>'; else al.forEach(function(r) { h += '<div style="padding:3px 0;font-size:12px;border-bottom:1px solid #eee;">' + fmt(r.event_time) + ' - ' + (r.device_name || '设备' + r.device_id) + ' <span class="badge ' + (r.event_status === '感应到' ? 'badge-green' : 'badge-gray') + '">' + (r.event_status || '未知') + '</span></div>'; }); h += '</div><div class="card" style="padding:14px;"><h3 style="font-size:14px;">🚨 最近告警</h3>'; if (am.length === 0) h += '<p class="hint-text">暂无</p>'; else am.forEach(function(a) { h += '<div style="padding:3px 0;font-size:12px;border-bottom:1px solid #eee;">' + fmt(a.alarm_time) + ' - ' + (a.device_name || '设备' + a.device_id) + ' <span class="badge ' + (a.is_resolved === 1 ? 'badge-gray' : 'badge-red') + '">' + (a.is_resolved === 1 ? '已处理' : '待处理') + '</span></div>'; }); h += '</div></div>'; el.innerHTML = '<div style="font-size:16px;font-weight:600;margin-bottom:8px;">🏠 欢迎回家！</div>' + h; }); }); } catch(e) {} }

function renderGuardHome() { try { api('GET', '/alarmsByRole?userId=0&role=guard').then(function(alarms) { var un = (alarms.data || []).filter(function(a) { return a.is_resolved !== 1; }).slice(0, 5); var el = document.getElementById('overview-tip'); if (!el) return; var h = '<div class="card" style="margin-top:8px;padding:14px;"><h3 style="font-size:14px;margin-bottom:8px;">🚨 待处理告警（前5条）</h3>'; if (un.length === 0) h += '<p class="hint-text">✅ 无</p>'; else { h += '<table class="data-table" style="font-size:12px;"><thead><tr><th>时间</th><th>设备</th><th>类型</th><th>来源</th></tr></thead><tbody>'; un.forEach(function(a) { h += '<tr><td>' + fmt(a.alarm_time) + '</td><td>' + (a.device_name || '设备' + a.device_id) + '</td><td><span class="badge badge-red">' + (a.alarm_type || '入侵') + '</span></td><td>' + (a.is_reported === 1 ? '<span class="badge badge-blue">居民上报</span>' : '<span class="badge badge-gray">公共区域</span>') + '</td></tr>'; }); h += '</tbody></table>'; } h += '</div>'; el.innerHTML = '<div style="font-size:16px;font-weight:600;margin-bottom:8px;">👮 欢迎，保安！</div>' + h; }); } catch(e) {} }

function renderAdminHome() {
    api('GET', '/devices').then(function(dd) {
        var arr = dd.data || []; var on = arr.filter(function(x) { return x.status === 1; }).length; var tot = arr.length;
        return api('GET', '/users').then(function(us) {
            return api('GET', '/alarms').then(function(al) {
                return api('GET', '/deviceApplications?status=pending').then(function(apps) {
                    var el = document.getElementById('overview-tip'); if (!el) return;
                    var h = '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-top:8px;">';
                    h += '<div class="card stat-card" style="padding:14px;"><div class="stat-value">' + tot + '</div><div style="font-size:11px;color:#888;">总设备</div></div>';
                    h += '<div class="card stat-card" style="padding:14px;"><div class="stat-value">' + (us.count || 0) + '</div><div style="font-size:11px;color:#888;">总用户</div></div>';
                    h += '<div class="card stat-card" style="padding:14px;"><div class="stat-value red">' + (al.data ? al.data.length : 0) + '</div><div style="font-size:11px;color:#888;">今日告警</div></div>';
                    h += '<div class="card stat-card" style="padding:14px;"><div class="stat-value">' + on + '</div><div style="font-size:11px;color:#888;">在线设备</div></div></div>';
                    h += '<div class="card" style="margin-top:12px;padding:14px;"><h3 style="font-size:14px;">⏳ 待处理事项</h3><p class="hint-text" style="margin:4px 0;">📋 待审批设备申请: ' + (apps.data ? apps.data.length : 0) + ' 项</p></div>';
                    el.innerHTML = '<div style="font-size:16px;font-weight:600;margin-bottom:8px;">⚙️ 欢迎，管理员！</div>' + h;
                });
            });
        });
    }).catch(function(e) { console.error(e); });
}

function updateDeviceUI(s) {
    store.deviceStatus = s;
    document.getElementById('device-status-dot').className = s === 1 ? 'dot' : 'dot gray';
    document.getElementById('device-status-text').textContent = s === 1 ? '感应到' : '未感应';
    checkAlert();
    try { window.dispatchEvent(new CustomEvent(s === 1 ? 'ir_triggered' : 'ir_lost')); } catch(e) {}
}

function updateArmUI(a) {
    store.armStatus = a ? 1 : 0;
    document.getElementById('arm-status-dot').className = a ? 'dot' : 'dot gray';
    document.getElementById('arm-status-text').textContent = a ? '已开启' : '未开启';
    document.getElementById('arm-toggle-btn').textContent = a ? '关闭布防' : '开启布防';
    checkAlert();
}

function checkAlert() {
    var d = document.getElementById('alert-status-dot');
    var t = document.getElementById('alert-status-text');
    if (store.armStatus === 1 && store.deviceStatus === 1 && window.aiHumanDetect === 1) {
        d.className = 'dot red'; t.textContent = '🚨 告警中';
    } else { d.className = 'dot gray'; t.textContent = '正常'; }
}

document.getElementById('arm-toggle-btn').addEventListener('click', async function() {
    var r = store.armStatus === 1 ? await api('GET', '/disarm') : await api('GET', '/arm');
    if (r.result === 'ok') refreshOverview();
});

async function renderDeviceList() {
    var tb = document.getElementById('device-list-tbody');
    try {
        var dd = await api('GET', '/devices'); var l = dd.data || [];
        var uid = store.user ? store.user.userId : null;
        if (store.role === 'resident') l = l.filter(function(d) { return d.owner_id === uid; });
        tb.innerHTML = l.length === 0 ? '<tr><td colspan="9">暂无设备</td></tr>' :
            l.map(function(d) {
                var al = d.area_type === 'resident' ? '🏠 居民' : '🏢 公共';
                var ol = d.owner_id ? '用户#' + d.owner_id : '-';
                var ac = d.is_activated === 1 ? '<span class="badge badge-green">已激活</span>' : '<span class="badge badge-gray">未激活</span>';
                var sb = d.status === 1 ? '<span class="badge badge-green">在线</span>' : '<span class="badge badge-gray">离线</span>';
                var ah = '';
                if (store.role === 'resident' && d.owner_id === uid && d.is_activated === 0) ah = '<button class="btn-mini" onclick="openActivateModal(' + d.id + ')">认证激活</button>';
                var arm = d.is_armed === 1;
                var ca = store.role === 'admin' || (store.role === 'resident' && d.owner_id === uid) || (store.role === 'guard' && d.area_type === 'public');
                var ab = ca ? (arm ? '<button class="btn-mini" style="background:#e74c3c;margin-left:4px;" onclick="toggleDeviceArm(' + d.id + ',false)">撤防</button>' : '<button class="btn-mini badge-green" style="margin-left:4px;" onclick="toggleDeviceArm(' + d.id + ',true)">布防</button>') : '';
                return '<tr><td>' + d.id + '</td><td>' + (d.device_name || '-') + '</td><td>' + (d.device_type || '-') + '</td><td>' + al + '</td><td>' + ol + '</td><td>' + ac + '</td><td>' + sb + (ah ? ' ' + ah : '') + ab + '</td><td>' + fmt(d.last_trigger_time) + '</td></tr>';
            }).join('');
        document.getElementById('device-tip').textContent = ({ resident: '您的家庭设备', guard: '公共区域设备', admin: '全部设备' })[store.role] || '';
    } catch(e) { tb.innerHTML = '<tr><td colspan="8">加载失败</td></tr>'; }
}
async function toggleDeviceArm(di, arm) { if(store.role==='guard'&&arm){var dd=await api('GET','/devices');var dv=(dd.data||[]).find(function(d){return d.id===di;});if(dv&&dv.area_type==='resident'&&dv.owner_id&&dv.owner_id!==store.user.userId){var acr=await api('GET','/guardArmAuthCheck?guardId='+store.user.userId+'&deviceId='+di);if(!acr.authorized){var apr=await api('POST','/guardArmApply',{guardId:store.user.userId,deviceId:di,residentId:dv.owner_id,authType:'once'});if(apr.result==='ok'){alert('已向居民发送布防授权申请，请等待居民同意');}else{alert(apr.msg||'申请失败');}return;}}}var r=await api('GET',arm?'/deviceArm?deviceId='+di:'/deviceDisarm?deviceId='+di);if(r.result==='ok')await renderDeviceList();else alert(r.msg||'操作失败');}
async function renderAlarmList() { var tb=document.getElementById('alarm-list-tbody');try{var uid=store.user?store.user.userId:0;var dd=await api('GET','/alarmsByRole?userId='+uid+'&role='+store.role);var l=dd.data||[];if(l.length===0){tb.innerHTML='<tr><td colspan="6">暂无告警</td></tr>';return;}tb.innerHTML=l.map(function(a){var st=a.is_resolved===1?'已处理':'待处理';var sc=a.is_resolved===1?'badge-gray':'badge-red';var ip=a.area_type==='public'||(!a.area_type&&!a.owner_id);var rb='';if(store.role==='resident'||(store.role==='admin'&&!ip)){if(a.is_reported===1)rb='<span class="badge badge-blue">已上报</span>';else if(a.is_resolved===1)rb='<span class="badge badge-gray">未上报</span>';else rb='<span class="badge" style="background:#fff3cd;color:#856404;">未上报</span>';}else if(ip){rb='<span style="color:#ccc;">—</span>';}else if(a.is_reported===1){rb='<span class="badge badge-blue">已上报</span>';}else{rb='<span style="color:#ccc;">—</span>';}var ac='';var rs=a.resolution_status||'';if(!a.is_resolved){if(rs==='rejected'){ac='<span class="badge badge-red">已驳回</span>';if(a.resolution_feedback)ac+='<br><small style="color:#e74c3c;">驳回原因: '+esc(a.resolution_feedback)+'</small>';if(store.role==='guard')ac+='<br><button class="btn-mini" onclick="openResolveModal('+a.id+')">🔄 重新处理</button>';}else if(store.role==='resident'){ac='<button class="btn-mini" onclick="ignoreAlarm('+a.id+')">忽略</button> <button class="btn-mini" style="margin-left:4px;background:#e67e22;" onclick="openReportModal('+a.id+')">上报</button>';}else if(store.role==='guard'||store.role==='admin'){if(store.role==='admin'||ip||a.is_reported===1)ac='<button class="btn-mini" onclick="openResolveModal('+a.id+')">处理</button>';}}else if(rs==='pending_review'){ac='<span class="badge" style="background:#fff3cd;color:#856404;">待审核</span>';if(a.resolve_description)ac+='<br><small style="color:#555;">📝 处理: '+esc(a.resolve_description)+'</small>';if(a.resolve_image)ac+='<br><a href="'+a.resolve_image+'" target="_blank" style="font-size:11px;">📷 查看图片</a>';if(store.role==='resident')ac+='<br><button class="btn-mini badge-green" onclick="approveAlarm('+a.id+')">✅ 通过</button> <button class="btn-mini btn-delete" onclick="rejectAlarm('+a.id+')">❌ 驳回</button>';}else{ac='<span class="badge badge-gray">已处理</span>';if(a.resolve_description)ac+='<br><small style="color:#555;">📝 处理: '+esc(a.resolve_description)+'</small>';if(a.resolve_image)ac+='<br><a href="'+a.resolve_image+'" target="_blank" style="font-size:11px;">📷 查看图片</a>';}return'<tr><td>'+fmt(a.alarm_time)+'</td><td>'+(a.device_name||'设备'+a.device_id)+(a.report_remark?'<br><small style="color:#e67e22;">📝 居民备注: '+esc(a.report_remark)+'</small>':'')+'</td><td><span class="badge badge-red">'+(a.alarm_type||'入侵')+'</span></td><td><span class="badge '+sc+'">'+st+'</span></td><td>'+rb+'</td><td>'+ac+'</td></tr>';}).join('');}catch(e){tb.innerHTML='<tr><td colspan="6">加载失败</td></tr>';}}
async function approveAlarm(id){if(!confirm('确定通过此告警的处理结果？'))return;var r=await api('POST','/alarmApprove',{alarmId:id});alert(r.result==='ok'?r.msg:(r.msg||'操作失败'));if(r.result==='ok'){await renderAlarmList();await refreshOverview();}}
async function rejectAlarm(id){var fb=prompt('请输入驳回原因（必填）：');if(!fb||!fb.trim())return alert('驳回原因不能为空');var r=await api('POST','/alarmReject',{alarmId:id,feedback:fb.trim()});alert(r.result==='ok'?r.msg:(r.msg||'操作失败'));if(r.result==='ok'){await renderAlarmList();await refreshOverview();}}
async function ignoreAlarm(id){if(!confirm('确定忽略此告警？'))return;await api('POST','/alarmIgnore',{alarmId:id});await renderAlarmList();await refreshOverview();}
function openReportModal(id){document.getElementById('report-alarm-id').value=id;document.getElementById('report-modal').classList.remove('hidden');}
function closeReportModal(){document.getElementById('report-modal').classList.add('hidden');}
async function submitReportAlarm(){var id=Number(document.getElementById('report-alarm-id').value);var rk=document.getElementById('report-remark').value.trim();var r=await api('POST','/alarmReport',{alarmId:id,userId:store.user.userId,remark:rk});if(r.result==='ok'){closeReportModal();await renderAlarmList();await refreshOverview();}else alert(r.msg||'上报失败');}
function openResolveModal(id){document.getElementById('resolve-alarm-id').value=id;document.getElementById('resolve-modal').classList.remove('hidden');}
function closeResolveModal(){document.getElementById('resolve-modal').classList.add('hidden');}
function previewResolveImage(inp){var p=document.getElementById('resolve-image-preview');var h=document.getElementById('upload-hint');if(inp.files&&inp.files[0]){var r=new FileReader();r.onload=function(e){p.src=e.target.result;p.classList.remove('hidden');h.classList.add('hidden');};r.readAsDataURL(inp.files[0]);}}
async function submitResolveAlarm(){var id=Number(document.getElementById('resolve-alarm-id').value);var dc=document.getElementById('resolve-description').value.trim();var fi=document.getElementById('resolve-image-input');var f=fi.files&&fi.files.length>0?fi.files[0]:null;if(!dc&&!f)return;var img='';if(f){var fd=new FormData();fd.append('file',f);var up=await api('POST','/uploadImage',fd,true);if(up.result==='ok')img=up.imagePath;else{alert('图片上传失败');return;}}var r=await api('POST','/alarmResolveWithDetail',{id:id,description:dc||'',imagePath:img});if(r.result==='ok'){closeResolveModal();await renderAlarmList();await refreshOverview();}else alert(r.msg||'处理失败');}
async function loadPendingActivation(){var c=document.getElementById('pending-devices-list');if(!c)return;try{var dd=await api('GET','/devices');var devs=dd.data||[];var uid=store.user?store.user.userId:null;var pen=devs.filter(function(d){return d.owner_id===uid&&d.is_activated!==1;});if(pen.length===0){c.innerHTML='<p class="hint-text">✅ 所有设备已激活</p>';return;}c.innerHTML=pen.map(function(d){return'<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-bottom:1px solid #eee;"><div><strong>'+d.device_name+'</strong> <span class="badge badge-blue">'+d.device_type+'</span><br><small style="color:#888;">预置认证: '+(d.id_card?'身份证: '+msk(d.id_card):(d.phone?'手机: '+msk(d.phone):'未知'))+'</small></div><button class="btn-mini" onclick="openActivateModal('+d.id+')" style="font-size:14px;padding:8px 16px;">🔐 认证激活</button></div>';}).join('');}catch(e){c.innerHTML='<p class="hint-text">加载失败</p>';}}
function msk(s){if(!s)return'****';if(s.length<=4)return'****';return s.substring(0,3)+'****'+s.substring(s.length-3);}
function openActivateModal(id){document.getElementById('activate-device-id').value=id;document.getElementById('activate-modal').classList.remove('hidden');}
function closeActivateModal(){document.getElementById('activate-modal').classList.add('hidden');}
async function submitActivateDevice(){var id=Number(document.getElementById('activate-device-id').value);var v=document.getElementById('activate-auth-value').value.trim();var st=document.querySelector('#auth-type-select .role-option.selected');var at=st?st.dataset.type:'idCard';var r=await api('POST','/deviceActivate',{deviceId:id,authType:at,authValue:v});if(r.result==='ok'){closeActivateModal();await renderDeviceList();loadPendingActivation();}else alert(r.msg||'激活失败');}
async function renderActivityRecords(){var tb=document.getElementById('activity-list');var f=document.getElementById('activity-filter').value;try{var p=new URLSearchParams();if(f!=='all')p.set('status',f);if(store.role==='resident'&&store.user)p.set('userId',store.user.userId);p.set('role',store.role);var dd=await api('GET','/activities?'+p.toString());var l=dd.data||[];tb.innerHTML=l.length===0?'<tr><td colspan="3">暂无记录</td></tr>':l.map(function(r){return'<tr><td>'+fmt(r.event_time)+'</td><td>'+(r.device_name||'设备'+r.device_id)+'</td><td><span class="badge '+(r.event_status==='感应到'?'badge-green':'badge-gray')+'">'+(r.event_status||'未知')+'</span></td></tr>';}).join('');}catch(e){tb.innerHTML='<tr><td colspan="3">加载失败</td></tr>';}}
document.getElementById('activity-filter')&&document.getElementById('activity-filter').addEventListener('change',renderActivityRecords);
async function renderUserList(){var tb=document.getElementById('user-list-tbody');try{var dd=await api('GET','/users');var l=dd.data||[];tb.innerHTML=l.length===0?'<tr><td colspan="5">暂无用户</td></tr>':l.map(function(u){return'<tr><td>'+u.id+'</td><td>'+u.username+'</td><td><span class="badge">'+(RL[u.role]||u.role)+'</span></td><td>'+fmt(u.created_at)+'</td><td><button class="btn-mini btn-delete" onclick="adminDelUser('+u.id+')">删除</button></td></tr>';}).join('');loadUSel();loadDSel();}catch(e){tb.innerHTML='<tr><td colspan="5">加载失败</td></tr>';}}
async function adminDelUser(uid){if(!confirm('确定删除？'))return;await api('POST','/userDelete',{userId:uid});await renderUserList();}
async function adminRegisterUser(){var u=document.getElementById('reg-username').value.trim();var p=document.getElementById('reg-password').value;var r=document.getElementById('reg-role').value;if(!u||!p)return;var res=await api('POST','/register',{username:u,password:p,role:r});if(res.result==='ok'){document.getElementById('reg-username').value='';document.getElementById('reg-password').value='';await renderUserList();}else alert(res.msg);}
async function loadUSel(){try{var dd=await api('GET','/users/role?role=resident');var rs=dd.data||[];document.querySelectorAll('#a-owner-id, #rb-owner-id').forEach(function(sel){var cv=sel.value;sel.innerHTML='<option value="">选择归属居民</option>'+rs.map(function(r){return'<option value="'+r.id+'">'+r.username+' (ID:'+r.id+')</option>';}).join('');sel.value=cv;});}catch(e){}}
async function loadDSel(){try{var dd=await api('GET','/devices');var devs=dd.data||[];var sel=document.getElementById('rb-device-id');if(sel){sel.innerHTML='<option value="">选择设备</option>'+devs.map(function(d){return'<option value="'+d.id+'">'+(d.device_name||'设备'+d.id)+' ('+(d.device_type||'-')+')</option>';}).join('');}}catch(e){}}
async function adminAddDevice(){var n=document.getElementById('a-device-name').value.trim();var t=document.getElementById('a-device-type').value;var at=document.getElementById('a-area-type').value;var oi=document.getElementById('a-owner-id').value;var ic=document.getElementById('a-id-card').value.trim();var ph=document.getElementById('a-phone').value.trim();if(!n)return alert('请填写设备名称');if(at==='resident'&&!oi)return alert('居民区域设备必须选择归属居民');var b={deviceName:n,deviceType:t,areaType:at,idCard:ic||null,phone:ph||null};if(oi)b.ownerId=Number(oi);var r=await api('POST','/deviceAdd',b);if(r.result==='ok'){document.getElementById('a-device-name').value='';document.getElementById('a-id-card').value='';document.getElementById('a-phone').value='';await renderDeviceList();alert('设备添加成功');}else alert('❌ '+r.msg);}
async function adminRebindDevice(){var di=document.getElementById('rb-device-id').value;var oi=document.getElementById('rb-owner-id').value;var ic=document.getElementById('rb-id-card').value.trim();var ph=document.getElementById('rb-phone').value.trim();if(!di)return;var b={deviceId:Number(di)};if(oi)b.ownerId=Number(oi);if(ic)b.idCard=ic;if(ph)b.phone=ph;var r=await api('POST','/deviceRebind',b);if(r.result==='ok'){await renderDeviceList();alert('重新绑定成功');}else alert(r.msg);}
function onSchType(){var t=document.getElementById('sc-type').value;document.getElementById('sc-week-wrap').style.display=t==='weekly'?'inline':'none';document.getElementById('sc-date-wrap').style.display=t==='single'?'inline':'none';}
async function addSchedule(){var ac=document.getElementById('sc-action').value;var tp=document.getElementById('sc-type').value;var tm=document.getElementById('sc-time').value;var di=document.getElementById('sc-device').value;var m=document.getElementById('schedule-msg');if(!tm){m.textContent='请选择时间';m.style.color='#e74c3c';return;}if(store.role==='guard'&&di){var dd=await api('GET','/devices');var dv=(dd.data||[]).find(function(d){return d.id===Number(di);});if(dv&&dv.area_type==='resident'&&dv.owner_id&&dv.owner_id!==store.user.userId){var acr=await api('GET','/guardArmAuthCheck?guardId='+store.user.userId+'&deviceId='+di);if(!acr.authorized){var apr=await api('POST','/guardArmApply',{guardId:store.user.userId,deviceId:Number(di),residentId:dv.owner_id,authType:'once'});if(apr.result==='ok'){m.textContent='⚠️ 已向居民发送定时布防授权请求，请等待同意后再添加';m.style.color='#e67e22';}else{m.textContent='❌ '+(apr.msg||'申请失败');m.style.color='#e74c3c';}return;}}}if(store.role==='resident'&&di){var ddx=await api('GET','/devices');var dvx=(ddx.data||[]).find(function(d){return d.id===Number(di);});if(dvx&&dvx.area_type==='public'){m.textContent='❌ 居民不能对公共区域设备设置定时任务';m.style.color='#e74c3c';return;}}var b={userId:store.user.userId,action:ac,scheduleType:tp,execTime:tm};if(di)b.deviceId=Number(di);if(tp==='weekly')b.weekDays=document.getElementById('sc-week').value;if(tp==='single')b.execDate=document.getElementById('sc-date').value;var r=await api('POST','/armScheduleAdd',b);if(r.result==='ok'){m.textContent='✅ '+r.msg;m.style.color='#2ecc71';await renderSchedules();}else{m.textContent='❌ '+(r.msg||'操作失败');m.style.color='#e74c3c';}}
async function toggleSch(id,active){await api('POST','/armScheduleToggle',{scheduleId:id,active:active});await renderSchedules();}
async function delSch(id){if(!confirm('确定删除？'))return;await api('POST','/armScheduleDelete',{scheduleId:id});await renderSchedules();}
async function renderSchedules(){try{var dd=await api('GET','/devices');var devs=dd.data||[];if(store.role==='resident')devs=devs.filter(function(d){return d.owner_id===store.user.userId;});var sel=document.getElementById('sc-device');sel.innerHTML='<option value="">全部设备</option>'+devs.map(function(d){return'<option value="'+d.id+'">'+(d.device_name||'设备'+d.id)+'</option>';}).join('');}catch(e){}var tb=document.getElementById('schedule-list-tbody');try{var d2=await api('GET','/armSchedules?userId='+store.user.userId);var l=d2.data||[];if(l.length===0){tb.innerHTML='<tr><td colspan="8">暂无定时任务，请添加</td></tr>';return;}tb.innerHTML=l.map(function(s){var al=s.action==='arm'?'<span class="badge badge-red">布防</span>':'<span class="badge badge-green">撤防</span>';var tl={daily:'每天',weekly:'每周',single:'单次'}[s.schedule_type]||s.schedule_type;var tg=s.device_id?'设备#'+s.device_id:'全局';var acv=s.is_active===1?'<span class="badge badge-green">启用</span>':'<span class="badge badge-gray">暂停</span>';var tb2=s.is_active===1?'<button class="btn-mini" style="background:#f0ad4e;" onclick="toggleSch('+s.id+',false)">暂停</button>':'<button class="btn-mini badge-green" onclick="toggleSch('+s.id+',true)">启用</button>';return'<tr><td>'+s.id+'</td><td>'+al+(tg!=='全局'?' <small>('+tg+')</small>':'')+'</td><td>'+tl+'</td><td>'+s.exec_time+'</td><td>'+fmt(s.next_run)+'</td><td>'+fmt(s.last_run)+'</td><td>'+acv+'</td><td>'+tb2+' <button class="btn-mini btn-delete" onclick="delSch('+s.id+')" style="margin-left:4px;">删除</button></td></tr>';}).join('');}catch(e){tb.innerHTML='<tr><td colspan="8">加载失败</td></tr>';}}
async function renderGuardAuthRequests(){try{var uid=store.user?store.user.userId:null;if(!uid)return;var dd=await api('GET','/guardArmAuthsByResident?residentId='+uid);var auths=dd.data||[];var pending=auths.filter(function(a){return a.status==='pending';});var el=document.getElementById('overview-tip');if(!el)return;var ex=el.innerHTML;var idx=ex.indexOf('id="auth-section"');if(idx>-1)ex=ex.substring(0,idx);var ah='';if(pending.length>0){ah+='<div id="auth-section" class="card" style="margin-top:12px;padding:14px;border-left:4px solid #e67e22;"><h3 style="font-size:14px;margin-bottom:8px;color:#e67e22;">⏳ 待处理的布防授权请求</h3>';pending.forEach(function(a){ah+='<div style="padding:6px 0;border-bottom:1px solid #eee;display:flex;justify-content:space-between;align-items:center;"><span>👮 '+(a.guard_name||'保安#'+a.guard_id)+' 请求布防 <strong>'+(a.device_name||'设备#'+a.device_id)+'</strong> (一次性)</span><span><button class="btn-mini badge-green" onclick="respondAuth('+a.id+',\'approved\')">同意</button> <button class="btn-mini btn-delete" onclick="respondAuth('+a.id+',\'rejected\')" style="margin-left:4px;">拒绝</button></span></div>';});ah+='</div>';}el.innerHTML=ex+ah;}catch(e){console.error('授权请求加载失败',e);}}
async function respondAuth(aid,st){var r=await api('POST','/guardArmAuthRespond',{authId:aid,status:st});alert(r.result==='ok'?r.msg:(r.msg||'操作失败'));if(r.result==='ok'){await refreshOverview();}}
async function submitDeviceApply(){var n=document.getElementById('ap-device-name').value.trim();if(!n)return;var r=await api('POST','/deviceApply',{userId:store.user.userId,deviceName:n,deviceType:document.getElementById('ap-device-type').value,installLocation:document.getElementById('ap-location').value.trim(),deviceSn:document.getElementById('ap-sn').value.trim()});if(r.result==='ok'){document.getElementById('ap-device-name').value='';document.getElementById('ap-location').value='';document.getElementById('ap-sn').value='';await renderMyApps();}else alert(r.msg);}
async function renderDeviceApplications(){document.getElementById('resident-apply-panel').classList.toggle('hidden',store.role!=='resident');document.getElementById('resident-app-list').classList.toggle('hidden',store.role!=='resident');document.getElementById('admin-approval-panel').classList.toggle('hidden',store.role!=='admin');document.getElementById('admin-approval-history').classList.toggle('hidden',store.role!=='admin');if(store.role==='resident')await renderMyApps();else if(store.role==='admin'){await renderApprovalList();await renderApprovalHistory();}}
async function renderMyApps(){var tb=document.getElementById('my-app-list-tbody');try{var dd=await api('GET','/deviceApplications?userId='+store.user.userId);var l=dd.data||[];tb.innerHTML=l.length===0?'<tr><td colspan="6">暂无申请</td></tr>':l.map(function(a){var sm={pending:'<span class="badge" style="background:#fff3cd;color:#856404;">待审批</span>',approved:'<span class="badge badge-green">已通过</span>',rejected:'<span class="badge badge-red">已驳回</span>'};return'<tr><td>'+fmt(a.created_at)+'</td><td>'+(a.device_name||'-')+'</td><td>'+(a.device_type||'-')+'</td><td>'+(a.install_location||'-')+'</td><td>'+(sm[a.status]||a.status)+'</td><td>'+(a.reject_reason||'-')+'</td></tr>';}).join('');}catch(e){tb.innerHTML='<tr><td colspan="6">加载失败</td></tr>';}}
async function renderApprovalList(){var tb=document.getElementById('approval-list-tbody');try{var dd=await api('GET','/deviceApplications?status=pending');var l=dd.data||[];tb.innerHTML=l.length===0?'<tr><td colspan="7">暂无待审批</td></tr>':l.map(function(a){return'<tr><td>'+fmt(a.created_at)+'</td><td>'+(a.applicant_name||'用户#'+a.user_id)+'</td><td>'+(a.device_name||'-')+'</td><td>'+(a.device_type||'-')+'</td><td>'+(a.install_location||'-')+'</td><td>'+(a.device_sn||'-')+'</td><td><button class="btn-mini" onclick="openApproveModal('+a.id+')">审批</button></td></tr>';}).join('');}catch(e){tb.innerHTML='<tr><td colspan="7">加载失败</td></tr>';}}
async function renderApprovalHistory(){var tb=document.getElementById('approval-history-tbody');try{var dd=await api('GET','/deviceApplications');var l=(dd.data||[]).filter(function(a){return a.status!=='pending';});tb.innerHTML=l.length===0?'<tr><td colspan="6">暂无记录</td></tr>':l.map(function(a){var sm={approved:'<span class="badge badge-green">已通过</span>',rejected:'<span class="badge badge-red">已驳回</span>'};return'<tr><td>'+fmt(a.created_at)+'</td><td>'+(a.applicant_name||'用户#'+a.user_id)+'</td><td>'+(a.device_name||'-')+'</td><td>'+(sm[a.status]||a.status)+'</td><td>'+fmt(a.processed_at)+'</td><td>'+(a.reject_reason||'-')+'</td></tr>';}).join('');}catch(e){tb.innerHTML='<tr><td colspan="6">加载失败</td></tr>';}}
function openApproveModal(id){document.getElementById('approve-application-id').value=id;document.getElementById('approve-modal').classList.remove('hidden');}
function closeApproveModal(){document.getElementById('approve-modal').classList.add('hidden');}
async function submitDeviceApprove(){var id=Number(document.getElementById('approve-application-id').value);var r=await api('POST','/deviceApprove',{applicationId:id,adminId:store.user.userId,areaType:'resident'});if(r.result==='ok'){closeApproveModal();await renderDeviceApplications();await renderDeviceList();}else alert(r.msg);}
async function submitDeviceReject(){var id=Number(document.getElementById('approve-application-id').value);var rs=document.getElementById('approve-reject-reason').value.trim();if(!rs)return;var r=await api('POST','/deviceReject',{applicationId:id,adminId:store.user.userId,reason:rs});if(r.result==='ok'){closeApproveModal();await renderDeviceApplications();}else alert(r.msg);}
function fmt(s){if(!s)return'-';try{return new Date(s).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'});}catch(e){return s;}}
function esc(s){if(!s)return'';return s.replace(/&/g,'&').replace(/</g,'<').replace(/>/g,'>').replace(/"/g,'"');}
function initAT(){var as=document.getElementById('auth-type-select');if(!as)return;as.querySelectorAll('.role-option').forEach(function(o){o.addEventListener('click',function(){as.querySelectorAll('.role-option').forEach(function(x){x.classList.remove('selected');});this.classList.add('selected');var t=this.dataset.type;document.getElementById('auth-label').textContent=t==='idCard'?'身份证号':'手机号';document.getElementById('activate-auth-value').placeholder=t==='idCard'?'请输入身份证号':'请输入手机号';});});}
async function pollCamera(){try{var r=await fetch(API_BASE+'/camera/poll');var d=await r.json();if(d.active){store.deviceStatus=1;var a=document.getElementById('device-status-dot');var b=document.getElementById('device-status-text');if(a)a.className='dot';if(b)b.textContent='感应到';}if(d.alert){window.aiHumanDetect=1;var c=document.getElementById('alert-status-dot');var e=document.getElementById('alert-status-text');if(c)c.className='dot red';if(e)e.textContent='🚨 告警中';window._ah=Date.now();}if(window._ah&&Date.now()-window._ah>3000){window.aiHumanDetect=0;window._ah=0;}checkAlert();}catch(x){}}

// ===== 摄像头面板（浏览器 webcam + MoveNet 骨架检测）=====

var _webcamStream = null;
var _poseDetector = null;
var _detectTimer = null;
var _alarmSent = false;     // one-shot alarm per detection session
var _MIN_KEYPOINTS = 4;     // minimum visible keypoints to count as skeleton

function startWebcam() {
    stopWebcam();
    var video = document.getElementById('webcam');
    if (!video) return;
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 }, audio: false })
            .then(function(stream) { _webcamStream = stream; video.srcObject = stream; video.play(); loadPoseModel(); })
            .catch(function() { console.log('webcam denied'); });
    }
}

function loadPoseModel() {
    if (_poseDetector) { startDetection(); return; }
    if (typeof poseDetection === 'undefined') { setTimeout(loadPoseModel, 2000); return; }
    var tip = document.getElementById('ai-tip-box');
    if (tip) { tip.textContent = '⏳ 加载骨架模型...'; tip.style.color = '#bbb'; }
    poseDetection.createDetector(poseDetection.SupportedModels.MoveNet, { modelType: poseDetection.movenet.modelType.SINGLEPOSE_LIGHTNING })
        .then(function(detector) {
            _poseDetector = detector;
            tip.textContent = '🔍 骨架检测中...';
            startDetection();
        })
        .catch(function(err) {
            console.error('MoveNet load failed', err);
            tip.textContent = '⚠️ 模型加载失败';
        });
}

function startDetection() { if (_detectTimer) clearInterval(_detectTimer); _detectTimer = setInterval(detectHumans, 600); }
function stopDetection() { if (_detectTimer) { clearInterval(_detectTimer); _detectTimer = null; } }

async function detectHumans() {
    var video = document.getElementById('webcam');
    if (!video || !_poseDetector || video.readyState < 2) return;
    try {
        var poses = await _poseDetector.estimatePoses(video);
        var hasSkeleton = false;
        var maxScore = 0;
        if (poses && poses.length > 0) {
            for (var i = 0; i < poses.length; i++) {
                var kp = poses[i].keypoints; if (!kp) continue;
                if (kp.filter(function(k) { return k.score > 0.3; }).length >= _MIN_KEYPOINTS) {
                    hasSkeleton = true;
                    maxScore = Math.max(maxScore, kp.reduce(function(s,k){return s+k.score;},0)/kp.length);
                }
            }
        }

        updateCamPanel(hasSkeleton, maxScore);

        if (hasSkeleton) {
            window.aiHumanDetect = 1; window._ah = Date.now(); checkAlert();
            if (!_alarmSent) { _alarmSent = true; sendPersonAlert(maxScore); }
        } else {
            if (Date.now() - window._ah > 3000) { window.aiHumanDetect = 0; if (Date.now() - window._ah > 5000) _alarmSent = false; }
            checkAlert();
        }
    } catch(e) { console.warn('detect error', e); }
}

async function sendPersonAlert(confidence) {
    try { api('POST', '/cameraPersonAlert', { confidence: confidence }); } catch(e) {}
}

function stopWebcam() {
    stopDetection();
    _alarmSent = false;
    if (_webcamStream) { _webcamStream.getTracks().forEach(function(t) { t.stop(); }); _webcamStream = null; }
    var video = document.getElementById('webcam'); if (video) video.srcObject = null;
}

function showCamPanel() {
    var panel = document.getElementById('cam-panel');
    if (!panel) return;

    // 每次打开都清空检测状态，允许新一轮告警
    _alarmSent = false;
    window.aiHumanDetect = 0;
    window._ah = 0;
    checkAlert();

    // 如果面板已经显示，只重启检测
    if (panel.style.display === 'block') { loadPoseModel(); return; }

    var tip = document.getElementById('ai-tip-box');
    if (tip) { tip.textContent = '⏳ 加载骨架模型...'; tip.style.color = '#bbb'; }
    startWebcam();
    panel.style.display = 'block';
}
function hideCamPanel() { var panel = document.getElementById('cam-panel'); if (panel) panel.style.display = 'none'; stopWebcam(); }

function updateCamPanel(hasPerson, confidence) {
    var tip = document.getElementById('ai-tip-box'); if (!tip) return;
    if (hasPerson) { tip.textContent = '✅ 检测到人体 (置信度: ' + (confidence||0).toFixed(2) + ')'; tip.style.color = '#2ecc71'; }
    else { tip.textContent = '❌ 未检测到人体'; tip.style.color = '#e74c3c'; }
}

window.addEventListener('ir_triggered', function() { checkAlert(); showCamPanel(); clearTimeout(window._irTimeout); });
window.addEventListener('ir_lost', function() { clearTimeout(window._irTimeout); hideCamPanel(); });

// ===== WebSocket =====
(function ws() {
    try {
        var s = new WebSocket('ws://' + window.location.hostname + ':9091/ws/ir');
        s.onmessage = function(e) {
            try {
                var m = JSON.parse(e.data);
if (m.type === 'camera_result') { updateCamPanel(m.has_person, m.confidence||0); if(m.has_person){window.aiHumanDetect=1;window._ah=Date.now();checkAlert();} }
if (m.type === 'camera_frame_status') { updateCamPanel(m.has_person, m.confidence||0); }
if (m.type === 'sensor_report' && m.event_status === '感应到') { showCamPanel(); clearTimeout(window._irTimeout); }
            } catch(x) {}
        };
        s.onclose = function() { setTimeout(ws, 3000); };
    } catch(x) { setTimeout(ws, 3000); }
})();

function initApp() {
    initAT(); initNav();
    document.getElementById('logout-btn').addEventListener('click', doLogout);
    try {
        var userData = JSON.parse(localStorage.getItem('user'));
        if (userData && userData.result === 'ok') {
            store.user = { userId: userData.userId, username: userData.username, role: userData.role };
            store.isLoggedIn = true; store.role = userData.role;
            // 移除右上角用户名显示（任务1）
            var userEl = document.getElementById('current-user');
            if (userEl) userEl.textContent = '';
            try { applyPerms(); } catch(e) {}
            if (store.pollTimer) clearInterval(store.pollTimer);
            store.pollTimer = setInterval(function() { if (store.isLoggedIn) { refreshOverview(); renderAlarmList(); refreshBadges(); pollCamera(); } }, 3000);
            refreshOverview();
        } else { window.location.href = '/signin.html'; }
    } catch(e) { window.location.href = '/signin.html'; }
}

document.addEventListener('DOMContentLoaded', initApp);