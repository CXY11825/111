// 幼儿园安全卫士 "安安宝" - 明亮版 + 气泡避开手柄 + 模块识别（无调试）
class Ananbao3D {
    constructor(containerId = 'ananbao3d-container') {
        this.container = document.getElementById(containerId);
        if (!this.container) return;

        // ---- 加载模块和角色 ----
        this.currentModule = this.getModuleFromURL();
        this.currentRole = this.loadUserRole();
        // 仅控制台输出，不在界面显示
        console.log('[安安宝] 模块:', this.currentModule, '角色:', this.currentRole);

        const width = this.container.clientWidth || 300;
        const height = this.container.clientHeight || 360;

        // ---- 场景、相机、渲染器 ----
        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(40, width/height, 0.1, 1000);
        this.camera.position.set(0, 0.6, 3.8);
        this.camera.lookAt(0, 0.3, 0);

        this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        this.renderer.setSize(width, height);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.shadowMap.enabled = false;
        this.container.appendChild(this.renderer.domElement);

        // ---- 明亮灯光 ----
        const ambient = new THREE.AmbientLight(0xffffff, 0.9);
        this.scene.add(ambient);

        const mainLight = new THREE.DirectionalLight(0xffeedd, 1.8);
        mainLight.position.set(2, 4, 3);
        this.scene.add(mainLight);

        const fillLight = new THREE.DirectionalLight(0xbbddff, 0.8);
        fillLight.position.set(-2, 1, -2);
        this.scene.add(fillLight);

        const backLight = new THREE.DirectionalLight(0xffffff, 0.4);
        backLight.position.set(0, 0.5, -3);
        this.scene.add(backLight);

        // ---- 地面 ----
        const planeGeo = new THREE.CircleGeometry(1.2, 32);
        const planeMat = new THREE.MeshStandardMaterial({
            color: 0xcccccc,
            transparent: true,
            opacity: 0.10,
            roughness: 0.8,
            side: THREE.DoubleSide
        });
        const plane = new THREE.Mesh(planeGeo, planeMat);
        plane.rotation.x = -Math.PI / 2;
        plane.position.y = -0.08;
        plane.receiveShadow = false;
        this.scene.add(plane);

        // ---- 角色容器 ----
        this.role = new THREE.Group();
        this.scene.add(this.role);

        // ---- 加载模型 ----
        this.loadModel();

        // ---- 初始化 OrbitControls ----
        this.initOrbitControls();

        // ---- 状态与交互 ----
        this.currentState = 'idle';
        this.messages = {
            idle: '👋 我是安安宝，守护你的安全！',
            alarm: '⚠️ 有异常！我已通知保安！',   // 改为保安
            sleeping: '🌙 嘘～小朋友们在睡觉～',
            pickup: '👨‍👩‍👦 接送时间到！',
            danger: '🚫 危险！小朋友不要靠近！'
        };
        // 如果是家长端，覆盖 pickup 消息
        if (this.currentModule === 'parent') {
            this.messages.pickup = '👋 家长您好，我是安安宝，随时为您服务！';
        }

        this.bubbleTimer = null;
        this.isPanelOpen = false;

        this.clock = new THREE.Clock();
        this.animate();

        document.addEventListener('ananbao3d:state', (e) => {
            if (e.detail && this.messages[e.detail]) this.setState(e.detail);
        });

        window.addEventListener('resize', () => this.resize());

        this.initChatUI();

        this.renderer.domElement.addEventListener('click', (e) => {
            this.onModelClick(e);
        });

        this.enableHandleDrag();

        window.addEventListener('storage', (e) => {
            if (e.key === 'user') {
                this.currentRole = this.loadUserRole();
            }
        });
    }

    // ===== 模块和角色识别（内部使用，不在界面显示） =====
    getModuleFromURL() {
        const path = window.location.pathname;
        if (path.indexOf('sleep') !== -1) return 'sleep';
        if (path.indexOf('danger') !== -1) return 'danger';
        if (path.indexOf('fence') !== -1) return 'fence';
        if (path.indexOf('pickup') !== -1) return 'pickup';
        if (path.indexOf('parent') !== -1) return 'parent';
        if (path.indexOf('security') !== -1) return 'security';
        return 'dashboard';
    }

    loadUserRole() {
        try {
            const data = JSON.parse(localStorage.getItem('user'));
            if (data) {
                const name = data.username || data.user || '';
                if (name.indexOf('guard') !== -1) return 'guard';
                if (name.indexOf('parent') !== -1) return 'parent';
                if (name.indexOf('teacher') !== -1) return 'teacher';
                if (name.indexOf('admin') !== -1) return 'admin';
            }
        } catch(e) {}
        return 'admin';
    }

    // ---- OrbitControls ----
    initOrbitControls() {
        if (typeof THREE.OrbitControls === 'undefined') {
            const script = document.createElement('script');
            script.src = 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js';
            script.onload = () => { this.setupOrbitControls(); };
            script.onerror = () => { console.warn('OrbitControls 加载失败'); };
            document.head.appendChild(script);
        } else {
            this.setupOrbitControls();
        }
    }

    setupOrbitControls() {
        this.controls = new THREE.OrbitControls(this.camera, this.renderer.domElement);
        this.controls.enableZoom = true;
        this.controls.zoomSpeed = 0.6;
        this.controls.enablePan = false;
        this.controls.target.set(0, 0.3, 0);
        this.controls.maxPolarAngle = Math.PI / 1.8;
        this.controls.minDistance = 1.5;
        this.controls.maxDistance = 6;
        this.controls.update();
    }

    // ---- 拖拽手柄 ----
    enableHandleDrag() {
        const handle = document.getElementById('ananbao3d-drag-handle');
        const wrapper = document.getElementById('ananbao3d-wrapper');
        if (!handle || !wrapper) return;
        let isDragging = false;
        let startX, startY, offsetX, offsetY;

        const onStart = (e) => {
            isDragging = true;
            const rect = wrapper.getBoundingClientRect();
            const clientX = e.clientX || e.touches[0].clientX;
            const clientY = e.clientY || e.touches[0].clientY;
            startX = clientX;
            startY = clientY;
            offsetX = clientX - rect.left;
            offsetY = clientY - rect.top;
            handle.classList.add('dragging');
            if (this.controls) this.controls.enabled = false;
            e.preventDefault();
        };

        const onMove = (e) => {
            if (!isDragging) return;
            const clientX = e.clientX || e.touches[0].clientX;
            const clientY = e.clientY || e.touches[0].clientY;
            let newX = clientX - offsetX;
            let newY = clientY - offsetY;
            const maxX = window.innerWidth - wrapper.offsetWidth;
            const maxY = window.innerHeight - wrapper.offsetHeight;
            newX = Math.min(Math.max(0, newX), maxX);
            newY = Math.min(Math.max(30, newY), maxY);
            wrapper.style.left = newX + 'px';
            wrapper.style.top = newY + 'px';
            wrapper.style.right = 'auto';
            wrapper.style.bottom = 'auto';
            this.updateBubblePosition();
            this.updatePanelPosition();
            e.preventDefault();
        };

        const onEnd = () => {
            isDragging = false;
            handle.classList.remove('dragging');
            if (this.controls) this.controls.enabled = true;
        };

        handle.addEventListener('mousedown', onStart);
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onEnd);
        handle.addEventListener('touchstart', onStart, { passive: false });
        window.addEventListener('touchmove', onMove, { passive: false });
        window.addEventListener('touchend', onEnd);
    }

    // ---- 智能气泡定位 ----
    updateBubblePosition() {
        const bubble = document.getElementById('ananbao3d-bubble');
        const wrapper = document.getElementById('ananbao3d-wrapper');
        if (!bubble || !wrapper) return;
        if (!bubble.classList.contains('show')) return;

        const wrapperRect = wrapper.getBoundingClientRect();
        const bubbleWidth = bubble.offsetWidth || 200;
        const bubbleHeight = bubble.offsetHeight || 60;
        const HANDLE_HEIGHT = 35;

        const directions = [
            { dir: 'top', top: wrapperRect.top - bubbleHeight - 8 - HANDLE_HEIGHT, left: wrapperRect.left + (wrapperRect.width - bubbleWidth)/2 },
            { dir: 'bottom', top: wrapperRect.bottom + 8, left: wrapperRect.left + (wrapperRect.width - bubbleWidth)/2 },
            { dir: 'left', top: wrapperRect.top + (wrapperRect.height - bubbleHeight)/2, left: wrapperRect.left - bubbleWidth - 8 },
            { dir: 'right', top: wrapperRect.top + (wrapperRect.height - bubbleHeight)/2, left: wrapperRect.right + 8 }
        ];

        let best = null;
        for (const d of directions) {
            const right = d.left + bubbleWidth;
            const bottom = d.top + bubbleHeight;
            if (d.top >= 0 && bottom <= window.innerHeight &&
                d.left >= 0 && right <= window.innerWidth) {
                best = d;
                break;
            }
        }
        if (!best) {
            best = directions[0];
            best.top = Math.max(0, Math.min(best.top, window.innerHeight - bubbleHeight));
            best.left = Math.max(0, Math.min(best.left, window.innerWidth - bubbleWidth));
        }

        bubble.style.top = best.top + 'px';
        bubble.style.left = best.left + 'px';
        bubble.style.right = 'auto';
        bubble.style.bottom = 'auto';
        this.updateBubbleArrow(best.dir);
    }

    updateBubbleArrow(direction) {
        const bubble = document.getElementById('ananbao3d-bubble');
        if (!bubble) return;
        bubble.classList.remove('arrow-top', 'arrow-bottom', 'arrow-left', 'arrow-right');
        bubble.classList.add('arrow-' + direction);
    }

    // ---- 智能面板定位 ----
    updatePanelPosition() {
        const panel = document.getElementById('ananbao-chat-panel');
        const wrapper = document.getElementById('ananbao3d-wrapper');
        if (!panel || !wrapper) return;
        if (!panel.classList.contains('open')) return;

        const wrapperRect = wrapper.getBoundingClientRect();
        const panelWidth = panel.offsetWidth || 340;
        const panelHeight = panel.offsetHeight || 300;

        const positions = [
            { top: wrapperRect.bottom + 10, left: wrapperRect.left + (wrapperRect.width - panelWidth)/2 },
            { top: wrapperRect.top - panelHeight - 10, left: wrapperRect.left + (wrapperRect.width - panelWidth)/2 },
            { top: wrapperRect.top + (wrapperRect.height - panelHeight)/2, left: wrapperRect.left - panelWidth - 10 },
            { top: wrapperRect.top + (wrapperRect.height - panelHeight)/2, left: wrapperRect.right + 10 }
        ];

        const bubble = document.getElementById('ananbao3d-bubble');
        const bubbleVisible = bubble && bubble.classList.contains('show');
        let bubbleRect = null;
        if (bubbleVisible) {
            bubbleRect = bubble.getBoundingClientRect();
        }

        let best = null;
        for (const pos of positions) {
            const right = pos.left + panelWidth;
            const bottom = pos.top + panelHeight;
            if (pos.top >= 0 && bottom <= window.innerHeight &&
                pos.left >= 0 && right <= window.innerWidth) {
                if (bubbleVisible && bubbleRect) {
                    if (!(pos.left < bubbleRect.right && pos.left + panelWidth > bubbleRect.left &&
                          pos.top < bubbleRect.bottom && pos.top + panelHeight > bubbleRect.top)) {
                        best = pos;
                        break;
                    }
                } else {
                    best = pos;
                    break;
                }
            }
        }
        if (!best) {
            best = positions[0];
            best.top = Math.max(0, Math.min(best.top, window.innerHeight - panelHeight));
            best.left = Math.max(0, Math.min(best.left, window.innerWidth - panelWidth));
        }

        panel.style.top = best.top + 'px';
        panel.style.left = best.left + 'px';
        panel.style.bottom = 'auto';
        panel.style.right = 'auto';
        panel.style.maxHeight = '50vh';
    }

    // ---- 模型点击 ----
    onModelClick(event) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        const mouse = new THREE.Vector2(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1
        );
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(mouse, this.camera);
        const intersects = raycaster.intersectObjects(this.role.children, true);
        if (intersects.length > 0) {
            this.showDialogue();
        }
    }

    // ---- 弹出气泡 ----
    showDialogue() {
        const bubble = document.getElementById('ananbao3d-bubble');
        if (bubble) {
            const dialogues = [
                '👋 你好呀！我是安安宝，幼儿园的小卫士！',
                '🌟 我会保护大家的安全哦！',
                '😊 有什么需要帮忙的吗？',
                '📚 我知道很多安全知识，问我吧！',
                '🤖 我是AI小助手，随时待命！'
            ];
            const random = dialogues[Math.floor(Math.random() * dialogues.length)];
            bubble.textContent = random;
            bubble.classList.add('show');
            clearTimeout(this.bubbleTimer);
            setTimeout(() => this.updateBubblePosition(), 20);
            this.bubbleTimer = setTimeout(() => {
                bubble.classList.remove('show');
            }, 4000);
        }
        this.toggleChat();
    }

    // ---- 状态切换 ----
    setState(state) {
        if (state === this.currentState) return;
        this.currentState = state;
        const bubble = document.getElementById('ananbao3d-bubble');
        if (bubble) {
            let msg = this.messages[state] || this.messages.idle;
            // 如果状态是 pickup 且当前模块是 parent，使用家长专属消息
            if (state === 'pickup' && this.currentModule === 'parent') {
                msg = '👋 家长您好，我是安安宝，随时为您服务！';
            }
            bubble.textContent = msg;
            bubble.classList.add('show');
            clearTimeout(this.bubbleTimer);
            setTimeout(() => this.updateBubblePosition(), 20);
            this.bubbleTimer = setTimeout(() => {
                bubble.classList.remove('show');
            }, 5000);
        }
    }

    // ---- 加载模型 ----
    loadModel() {
        if (typeof THREE.GLTFLoader === 'undefined') {
            const script = document.createElement('script');
            script.src = 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/GLTFLoader.js';
            script.onload = () => { this.doLoadModel(); };
            script.onerror = () => { this.loadFallbackImage(); };
            document.head.appendChild(script);
        } else {
            this.doLoadModel();
        }
    }

    doLoadModel() {
        const loader = new THREE.GLTFLoader();
        loader.load('/models/ananbao.glb', (gltf) => {
            const model = gltf.scene;
            model.rotation.y = -Math.PI / 2;
            model.scale.set(1.3, 1.3, 1.3);
            model.position.y = -0.06;
            model.traverse((child) => {
                if (child.isMesh) {
                    child.castShadow = false;
                    child.receiveShadow = false;
                    if (child.material) {
                        child.material.emissive = new THREE.Color(0x222222);
                        child.material.emissiveIntensity = 0.15;
                    }
                }
            });
            this.role.add(model);
            console.log('✅ 模型加载成功');
        }, undefined, (error) => {
            console.warn('模型加载失败，使用备用图片', error);
            this.loadFallbackImage();
        });
    }

    loadFallbackImage() {
        const textureLoader = new THREE.TextureLoader();
        textureLoader.load('/images/ananbao.png', (texture) => {
            const geometry = new THREE.PlaneGeometry(1.0, 1.2);
            const material = new THREE.MeshStandardMaterial({
                map: texture,
                transparent: true,
                side: THREE.DoubleSide,
                roughness: 0.2,
                metalness: 0.1
            });
            const mesh = new THREE.Mesh(geometry, material);
            mesh.position.y = 0.6;
            this.role.add(mesh);
        });
    }

    // ---- 动画循环 ----
    animate() {
        requestAnimationFrame(() => this.animate());
        const t = this.clock.getElapsedTime();
        this.role.position.y = Math.sin(t * 0.8) * 0.03;
        this.renderer.render(this.scene, this.camera);
        if (this.controls) this.controls.update();
    }

    resize() {
        const w = this.container.clientWidth || 300;
        const h = this.container.clientHeight || 360;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
    }

    // ---- 聊天UI ----
    initChatUI() {
        if (document.getElementById('ananbao-chat-panel')) return;
        const panel = document.createElement('div');
        panel.id = 'ananbao-chat-panel';
        panel.className = 'ananbao-chat-panel';
        panel.innerHTML = `
            <div class="ananbao-chat-header">
                <span>💬 安安宝 AI</span>
                <button class="close-btn" id="ananbao-chat-close">&times;</button>
            </div>
            <div class="ananbao-chat-messages" id="ananbao-chat-messages"></div>
            <div class="ananbao-chat-input">
                <input type="text" id="ananbao-chat-input" placeholder="问安安宝问题..." autocomplete="off">
                <button id="ananbao-chat-send">发送</button>
            </div>
        `;
        document.body.appendChild(panel);

        const input = document.getElementById('ananbao-chat-input');
        const sendBtn = document.getElementById('ananbao-chat-send');
        const closeBtn = document.getElementById('ananbao-chat-close');
        const messages = document.getElementById('ananbao-chat-messages');

        const sendMessage = async () => {
            const text = input.value.trim();
            if (!text) return;
            this.addMessage('user', text);
            input.value = '';
            sendBtn.disabled = true;
            sendBtn.textContent = '思考中...';
            try {
                const resp = await fetch('/ai/chat', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        message: text,
                        state: this.currentState,
                        module: this.currentModule,
                        role: this.currentRole
                    })
                });
                const data = await resp.json();
                if (data.result === 'ok') {
                    let reply = data.reply;
                    try { reply = JSON.parse(reply).reply || reply; } catch(e) {}
                    this.addMessage('ananbao', reply);
                } else {
                    this.addMessage('ananbao', '😅 安安宝暂时无法回答。');
                }
            } catch (e) {
                this.addMessage('ananbao', '网络开了小差，请稍后再试。');
            } finally {
                sendBtn.disabled = false;
                sendBtn.textContent = '发送';
                input.focus();
            }
        };

        sendBtn.addEventListener('click', sendMessage);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') sendMessage(); });
        closeBtn.addEventListener('click', () => panel.classList.remove('open'));
        document.addEventListener('click', (e) => {
            if (panel.classList.contains('open') && !panel.contains(e.target) && !this.renderer.domElement.contains(e.target)) {
                panel.classList.remove('open');
            }
        });

        this.chatPanel = panel;
        this.chatMessages = messages;
        this.chatInput = input;

        const observer = new MutationObserver(() => {
            if (panel.classList.contains('open')) {
                this.isPanelOpen = true;
                setTimeout(() => this.updatePanelPosition(), 50);
            } else {
                this.isPanelOpen = false;
            }
        });
        observer.observe(panel, { attributes: true, attributeFilter: ['class'] });
    }

    addMessage(type, content) {
        const div = document.createElement('div');
        div.className = `msg ${type}`;
        div.textContent = content;
        this.chatMessages.appendChild(div);
        this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
    }

    toggleChat() {
        if (!this.chatPanel) return;
        this.chatPanel.classList.toggle('open');
        if (this.chatPanel.classList.contains('open')) {
            setTimeout(() => {
                this.updatePanelPosition();
                this.chatInput?.focus();
            }, 100);
        }
    }
}

// ---- 初始化 ----
(function initAnanbao() {
    if (!document.getElementById('ananbao3d-container')) {
        const wrapper = document.createElement('div');
        wrapper.className = 'ananbao3d-wrapper';
        wrapper.id = 'ananbao3d-wrapper';
        wrapper.innerHTML = `
            <div class="ananbao3d-drag-handle" id="ananbao3d-drag-handle">
                <span class="icon">⋮⋮</span>
                <span class="text">长按此处可以移动安安宝哦</span>
                <span class="hint">↕</span>
            </div>
            <div id="ananbao3d-container" style="width:100%;height:100%;"></div>
            <div class="ananbao3d-bubble" id="ananbao3d-bubble">👋 我是安安宝！</div>
        `;
        document.body.appendChild(wrapper);
    }

    if (typeof THREE === 'undefined') {
        const script = document.createElement('script');
        script.src = '/lib/three.min.js';
        script.onload = () => {
            window.ananbao3d = new Ananbao3D('ananbao3d-container');
        };
        script.onerror = () => {
            const fallback = document.createElement('script');
            fallback.src = 'https://cdn.bootcdn.net/ajax/libs/three.js/r128/three.min.js';
            fallback.onload = () => {
                window.ananbao3d = new Ananbao3D('ananbao3d-container');
            };
            document.head.appendChild(fallback);
        };
        document.head.appendChild(script);
    } else {
        window.ananbao3d = new Ananbao3D('ananbao3d-container');
    }
})();