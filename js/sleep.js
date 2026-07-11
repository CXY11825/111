// ===== 午睡模块独立 JS =====
function fmt(s) {
    if (!s) return '-';
    try { return new Date(s).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }); } catch(e) { return s; }
}

function getUser() {
    try {
        const data = JSON.parse(localStorage.getItem('user'));
        if (data && data.result === 'ok') return data;
    } catch(e) {}
    return null;
}

async function api(method, url, body) {
    const opts = { method };
    if (body) {
        opts.headers = { 'Content-Type': 'application/json' };
        opts.body = JSON.stringify(body);
    }
    try {
        const r = await fetch(url, opts);
        return await r.json();
    } catch(e) {
        return { result: 'error', msg: '网络请求失败' };
    }
}

// ---- 当前睡眠状态 ----
async function loadCurrentSleep() {
    const container = document.getElementById('current-sleep-list');
    try {
        const res = await api('GET', '/sleep/current');
        if (res.result === 'error') {
            container.innerHTML = `<p class="hint-text" style="color:#e74c3c;">⚠️ ${res.msg || '模块未启用'}</p>`;
            return;
        }
        if (res.data && res.data.length) {
            container.innerHTML = res.data.map(r => `
                <div class="sleep-card">
                    <div class="bed-name">🛏️ 设备${r.deviceId || '未关联'}</div>
                    <div class="child-id">👶 孩子ID: ${r.childId || '未关联'}</div>
                    <div class="sleep-time">⏰ 入睡: ${fmt(r.sleepStart)}</div>
                    <div><span class="badge badge-green">💤 午睡</span></div>
                </div>
            `).join('');
        } else {
            container.innerHTML = '<p class="hint-text">🌙 现在没有小朋友在睡觉哦～</p>';
        }
    } catch(e) {
        container.innerHTML = '<p class="hint-text">😢 加载失败</p>';
    }
}

// ---- 今日睡眠记录 ----
async function loadRecords() {
    const tbody = document.getElementById('records-tbody');
    try {
        const today = new Date().toISOString().split('T')[0];
        const res = await api('GET', `/sleep/records?date=${today}`);
        if (res.result === 'error') {
            tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:#e74c3c;">⚠️ ${res.msg}</td></tr>`;
            return;
        }
        if (res.data && res.data.length) {
            const cache = window._sleepPersonCache || {};
            tbody.innerHTML = res.data.map(r => {
                const snap = r.snapshot_path || '';
                return `<tr>
                    <td>${fmt(r.sleep_start)}</td>
                    <td>设备${r.device_id || '-'}</td>
                    <td>${snap ? `<a href="${snap}" target="_blank">📷 查看</a>` : '-'}</td>
                </tr>`;
            }).join('');
        } else {
            tbody.innerHTML = '<tr><td colspan="4">📭 今天还没有记录呢</td></tr>';
        }
    } catch(e) {
        tbody.innerHTML = '<tr><td colspan="4">😢 加载失败</td></tr>';
    }
}

// ---- 午睡快照 ----
async function loadSnapshots() {
    const container = document.getElementById('snapshot-grid');
    const picker = document.getElementById('snapshot-date-picker');
    const date = picker && picker.value ? picker.value : new Date().toISOString().split('T')[0];
    try {
        const res = await api('GET', `/sleep/snapshots?date=${date}`);
        if (res.result === 'error') {
            container.innerHTML = `<p class="hint-text" style="color:#e74c3c;">⚠️ ${res.msg}</p>`;
            return;
        }
        if (res.data && res.data.length) {
            container.innerHTML = res.data.map(s => `
                <div class="snapshot-item">
                    <img src="${s.snapshot_path}" alt="午睡快照" onerror="this.style.display='none'">
                    <div class="caption">📸 快照</div>
                </div>
            `).join('');
        } else {
            container.innerHTML = '<p class="hint-text">📸 今天还没有快照呢</p>';
        }
    } catch(e) {
        container.innerHTML = '<p class="hint-text">😢 加载失败</p>';
    }
}

// ---- 前端摄像头拍照上传（右下角小窗 + 自动抓拍） ----
let videoStream = null;

async function openCamera() {
    if (videoStream) return videoStream;
    try {
        videoStream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
        return videoStream;
    } catch(e) {
        console.error('摄像头不可用:', e);
        return null;
    }
}

function closeCamera() {
    if (videoStream) {
        videoStream.getTracks().forEach(t => t.stop());
        videoStream = null;
    }
}

async function uploadSnapshot(base64) {
    const res = await api('POST', '/sleep/snapshot/upload', { image: base64 });
    if (res.result === 'ok' && res.snapshot_path) {
        // 立即插入快照区域最前面
        const grid = document.getElementById('snapshot-grid');
        if (grid.querySelector('.hint-text')) grid.innerHTML = '';
        const item = document.createElement('div');
        item.className = 'snapshot-item';
        item.innerHTML = `<img src="${res.snapshot_path}?t=${Date.now()}" alt="快照"><div class="caption">📸 刚拍的</div>`;
        grid.insertBefore(item, grid.firstChild);
        loadRecords();
    }
}

function createCameraWindow(stream) {
    const win = document.createElement('div');
    win.id = 'camera-popup';
    win.innerHTML = `
        <div style="position:fixed;bottom:20px;right:20px;z-index:9999;
            background:#1a1a2e;border-radius:16px;overflow:hidden;
            box-shadow:0 12px 40px rgba(0,0,0,.5);border:2px solid #4facfe;
            width:280px;animation:slideUp .3s ease;">
            <div style="padding:8px 12px;font-size:13px;color:#4facfe;text-align:center;">
                📸 1.5秒后自动拍照...
            </div>
            <video id="camera-video" autoplay playsinline
                style="width:100%;height:200px;object-fit:cover;background:#000;"></video>
            <div style="text-align:center;padding:8px;">
                <button onclick="cancelSnapshot()"
                    style="background:#e74c3c;border:none;color:#fff;padding:6px 20px;
                    border-radius:6px;cursor:pointer;font-size:12px;">取消</button>
            </div>
        </div>
        <style>
            @keyframes slideUp{from{transform:translateY(100px);opacity:0}to{transform:translateY(0);opacity:1}}
        </style>`;
    document.body.appendChild(win);
    const video = win.querySelector('#camera-video');
    video.srcObject = stream;
    video.play();
    return win;
}

window.cancelSnapshot = function() {
    closeCamera();
    const win = document.getElementById('camera-popup');
    if (win) win.remove();
    const btn = document.getElementById('trigger-snapshot-btn');
    btn.textContent = '📷 拍一张';
    btn.disabled = false;
};

document.getElementById('trigger-snapshot-btn').addEventListener('click', async function() {
    this.textContent = '⏳ 启动摄像头...';
    this.disabled = true;
    try {
        const stream = await openCamera();
        if (!stream) throw new Error('摄像头不可用');

        // 显示右下角小窗
        const win = createCameraWindow(stream);

        // 1.5秒后自动抓拍
        setTimeout(async () => {
            const video = document.getElementById('camera-video');
            const canvas = document.createElement('canvas');
            canvas.width = video.videoWidth || 640;
            canvas.height = video.videoHeight || 480;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(video, 0, 0);
            const base64 = canvas.toDataURL('image/jpeg', 0.85);

            // 上传
            this.textContent = '📤 上传中...';
            await uploadSnapshot(base64);

            // 关闭小窗和摄像头
            closeCamera();
            if (win) win.remove();
            this.textContent = '📷 拍一张';
            this.disabled = false;
        }, 1500);

    } catch(e) {
        closeCamera();
        const win = document.getElementById('camera-popup');
        if (win) win.remove();
        alert('📷 摄像头不可用，请检查权限');
        // 回退到后端占位快照
        const res = await api('POST', '/sleep/snapshot/trigger');
        if (res.result === 'ok') { loadSnapshots(); loadRecords(); }
        this.textContent = '📷 拍一张';
        this.disabled = false;
    }
});

// ---- WebSocket 监听午睡快照（自动 + 手动） ----
(function wsSleep(){
    try{
        const s=new WebSocket('ws://'+window.location.hostname+':9091/ws/ir');
        s.onmessage=function(e){
            try{
                const m=JSON.parse(e.data);
                if(m.type==='sleep_snapshot' && m.has_person!==undefined){
                    window._sleepPersonCache = window._sleepPersonCache || {};
                    window._sleepPersonCache[m.image_path] = m.has_person;
                    loadCurrentSleep();
                    loadRecords();
                }
                // 红外感应触发 → 自动抓拍午睡快照
                if(m.type==='take_sleep_snapshot'){
                    console.log('[Sleep] 收到红外感应，自动抓拍午睡快照...');
                    autoCaptureSnapshot();
                }
            }catch(x){}
        };
        s.onclose=function(){setTimeout(wsSleep,3000);};
    }catch(x){setTimeout(wsSleep,3000);}
})();

// ---- 自动抓拍午睡快照（webcam → canvas → blob → upload） ----
async function autoCaptureSnapshot() {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 } });
        const video = document.createElement('video');
        video.srcObject = stream;
        video.autoplay = true;
        video.playsinline = true;
        await new Promise(r => video.onloadedmetadata = r);

        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 320;
        canvas.height = video.videoHeight || 240;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        const base64 = canvas.toDataURL('image/jpeg', 0.85);

        // 停止摄像头
        stream.getTracks().forEach(t => t.stop());

        // 上传快照
        const res = await fetch('/sleep/snapshot/upload', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ image: base64 })
        }).then(r => r.json());

        console.log('[Sleep] 快照上传结果:', res);
        if (res.result === 'ok') {
            loadSnapshots();
            loadRecords();
        }
    } catch(e) {
        console.log('[Sleep] 自动快照失败:', e.message);
    }
}

// ---- 退出登录 ----
document.getElementById('logout-btn').addEventListener('click', function() {
    localStorage.removeItem('user');
    window.location.href = '/teacher.html';
});

// ---- 初始化 ----
function init() {
    // 页面加载时自动切换硬件模块为 sleep
    fetch('/api/activeModule?module=sleep').catch(() => {});
    const user = getUser();
    if (!user) {
        // 不强制登录，允许直接查看
    }
    // 移除右上角用户名显示（任务1）
    loadCurrentSleep();
    loadRecords();
    loadSnapshots();

    // 设置日期选择器为今天 + 切换事件
    const picker = document.getElementById('snapshot-date-picker');
    if (picker) {
        picker.value = new Date().toISOString().split('T')[0];
        picker.addEventListener('change', loadSnapshots);
    }

    setInterval(() => {
        loadCurrentSleep();
        loadRecords();
    }, 30000);
}
document.addEventListener('DOMContentLoaded', init);
