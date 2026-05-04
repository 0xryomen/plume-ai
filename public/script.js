// State Management
let chatHistory = [];
let savedConversations = JSON.parse(localStorage.getItem('plume_chats')) || [];
let currentChatId = Date.now();
let selectedImages = [];
let currentUser = JSON.parse(localStorage.getItem('plume_user')) || null;

// UI Elements (Global Scope)
let messagesContainer, userInput, sendBtn, newChatBtn, menuBtn, sidebarOverlay, appContainer, imageInput, attachBtn, imagePreviewContainer;
let authModal, registerView, loginView, successView, showLogin, showRegister;
let registerBtn, loginBtn, logoutBtn, continueBtn, copyKeyBtn;
let regNameInput, loginKeyInput, generatedKeySpan, generatedWalletAddressSpan, generatedWalletKeySpan;
let balanceDisplay, userNameDisplay, userAvatar;
let settingsBtn, settingsModal, closeSettingsBtn, displayApiKey, displayPrivKey, revealPrivKeyBtn, displayWalletAddress;

document.addEventListener('DOMContentLoaded', () => {
    // Initialize Elements
    messagesContainer = document.getElementById('messagesContainer');
    userInput = document.getElementById('userInput');
    sendBtn = document.getElementById('sendBtn');
    newChatBtn = document.getElementById('newChatBtn');
    menuBtn = document.getElementById('menuBtn');
    sidebarOverlay = document.getElementById('sidebarOverlay');
    appContainer = document.querySelector('.app-container');
    imageInput = document.getElementById('imageInput');
    attachBtn = document.getElementById('attachBtn');
    imagePreviewContainer = document.getElementById('imagePreviewContainer');
    authModal = document.getElementById('authModal');
    registerView = document.getElementById('registerView');
    loginView = document.getElementById('loginView');
    successView = document.getElementById('successView');
    showLogin = document.getElementById('showLogin');
    showRegister = document.getElementById('showRegister');
    registerBtn = document.getElementById('registerBtn');
    loginBtn = document.getElementById('loginBtn');
    logoutBtn = document.getElementById('logoutBtn');
    continueBtn = document.getElementById('continueBtn');
    copyKeyBtn = document.getElementById('copyKeyBtn');
    regNameInput = document.getElementById('regName');
    loginKeyInput = document.getElementById('loginKey');
    generatedKeySpan = document.getElementById('generatedKey');
    generatedWalletAddressSpan = document.getElementById('generatedWalletAddress');
    generatedWalletKeySpan = document.getElementById('generatedWalletKey');
    balanceDisplay = document.getElementById('balanceDisplay');
    userNameDisplay = document.getElementById('userNameDisplay');
    userAvatar = document.getElementById('userAvatar');
    settingsBtn = document.getElementById('settingsBtn');
    settingsModal = document.getElementById('settingsModal');
    displayWalletAddress = document.getElementById('displayWalletAddress');
    closeSettingsBtn = document.getElementById('closeSettingsBtn');
    displayApiKey = document.getElementById('displayApiKey');
    displayPrivKey = document.getElementById('displayPrivKey');
    revealPrivKeyBtn = document.getElementById('revealPrivKeyBtn');

    // Start App
    checkAuth();
    loadChatHistory();
    initSettingsHandlers();

    // Close modal on outside click
    window.onclick = (event) => {
        if (event.target == settingsModal) {
            settingsModal.style.display = 'none';
        }
    };

// Check Auth Status on Load
async function checkAuth() {
    if (currentUser) {
        authModal.style.display = 'none';
        userNameDisplay.textContent = currentUser.name;
        userAvatar.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(currentUser.name)}&background=D4AF37&color=fff`;
        
        // Fetch real balance immediately
        await updateBalance();
        
        // Refresh balance every 5 seconds (Real-time feel)
        if (window.balanceInterval) clearInterval(window.balanceInterval);
        window.balanceInterval = setInterval(updateBalance, 5000);
    } else {
        authModal.style.display = 'flex';
    }
}

async function updateBalance() {
    if (!currentUser || !currentUser.address) return;
    try {
        const response = await fetch(`/api/balance/${currentUser.address}`);
        const data = await response.json();
        
        if (data.balance) {
            const oldBalance = balanceDisplay.textContent;
            const newBalanceStr = `${parseFloat(data.balance).toFixed(4)} ETH`;
            
            if (oldBalance !== newBalanceStr) {
                balanceDisplay.textContent = newBalanceStr;
                balanceDisplay.classList.remove('balance-pulse');
                void balanceDisplay.offsetWidth; // Trigger reflow
                balanceDisplay.classList.add('balance-pulse');
            }
            
            currentUser.balance = data.balance;
            localStorage.setItem('plume_user', JSON.stringify(currentUser));
        }
    } catch (error) {
        console.error('Failed to fetch real balance:', error);
    }
}

// Settings Management
function initSettingsHandlers() {
    settingsBtn.onclick = () => {
        if (!currentUser) return;
        displayWalletAddress.textContent = currentUser.address || '—';
        displayApiKey.textContent = currentUser.apiKey;
        displayPrivKey.textContent = '••••••••••••••••••••••••••••••••';
        settingsModal.style.display = 'flex';
    };

    closeSettingsBtn.onclick = () => {
        settingsModal.style.display = 'none';
    };

    revealPrivKeyBtn.onclick = () => {
        if (displayPrivKey.textContent.includes('•')) {
            displayPrivKey.textContent = currentUser.walletPrivateKey;
            revealPrivKeyBtn.innerHTML = '<i class="fas fa-eye"></i>';
        } else {
            displayPrivKey.textContent = '••••••••••••••••••••••••••••••••';
            revealPrivKeyBtn.innerHTML = '<i class="fas fa-eye-slash"></i>';
        }
    };
}

    // Auth Handlers
    showLogin.onclick = (e) => {
        e.preventDefault();
        registerView.style.display = 'none';
        loginView.style.display = 'block';
    };

    showRegister.onclick = (e) => {
        e.preventDefault();
        loginView.style.display = 'none';
        registerView.style.display = 'block';
    };

    registerBtn.onclick = async () => {
        const name = regNameInput.value.trim();
        if (!name) return alert('Please enter your name');

        try {
            const response = await fetch('/api/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name })
            });
            const data = await response.json();
            
            if (data.apiKey) {
                generatedKeySpan.textContent = data.apiKey;
                generatedWalletAddressSpan.textContent = data.address;
                generatedWalletKeySpan.textContent = data.walletPrivateKey;
                registerView.style.display = 'none';
                successView.style.display = 'block';
                
                // Temporary storage until they click continue
                window.pendingUser = data;
            }
        } catch (error) {
            alert('Registration failed. Please check your connection.');
        }
    };

    loginBtn.onclick = async () => {
        const apiKey = loginKeyInput.value.trim();
        if (!apiKey) return alert('Please enter your API Key');

        try {
            const response = await fetch('/api/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ apiKey })
            });
            const data = await response.json();
            
            if (data.name) {
                localStorage.setItem('plume_user', JSON.stringify(data));
                currentUser = data;
                await checkAuth();
            } else {
                alert('Invalid API Key provided.');
            }
        } catch (error) {
            alert('Login failed. Key might be invalid.');
        }
    };

    continueBtn.onclick = () => {
        if (window.pendingUser) {
            localStorage.setItem('plume_user', JSON.stringify(window.pendingUser));
            currentUser = window.pendingUser;
            checkAuth();
        }
    };

    logoutBtn.onclick = () => {
        if (confirm('Are you sure you want to logout?')) {
            localStorage.removeItem('plume_user');
            currentUser = null;
            chatHistory = [];
            if (window.balanceInterval) clearInterval(window.balanceInterval);
            location.reload(); 
        }
    };

    copyKeyBtn.onclick = () => {
        navigator.clipboard.writeText(generatedKeySpan.textContent);
        alert('API Key copied!');
    };

    document.getElementById('copyWalletAddressBtn').onclick = () => {
        navigator.clipboard.writeText(generatedWalletAddressSpan.textContent);
        alert('Wallet Address copied!');
    };

    document.getElementById('copyWalletKeyBtn').onclick = () => {
        navigator.clipboard.writeText(generatedWalletKeySpan.textContent);
        alert('Private Key copied! KEEP IT SAFE!');
    };

    // UI Toggle Handlers
    attachBtn.addEventListener('click', () => imageInput.click());

    imageInput.addEventListener('change', () => {
        const files = Array.from(imageInput.files);
        files.forEach(file => {
            if (!file.type.startsWith('image/')) return;
            const reader = new FileReader();
            reader.onload = (e) => {
                selectedImages.push({ file, data: e.target.result });
                renderImagePreviews();
            };
            reader.readAsDataURL(file);
        });
        imageInput.value = '';
    });

    menuBtn.addEventListener('click', () => appContainer.classList.add('show-sidebar'));
    sidebarOverlay.addEventListener('click', () => appContainer.classList.remove('show-sidebar'));
    newChatBtn.addEventListener('click', resetChat);
    sendBtn.addEventListener('click', sendMessage);
    userInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    });
    userInput.addEventListener('input', () => {
        userInput.style.height = 'auto';
        userInput.style.height = userInput.scrollHeight + 'px';
    });

    // Initial Start
    checkAuth();
    loadChatHistory();
    initDashboardHandlers();

// Move these functions to global scope but they are called inside the listener
function resetChat() {
    // Save current session if it has messages
    if (chatHistory.length > 0) {
        saveConversation();
    }
    
    messagesContainer.innerHTML = `
        <div class="welcome-screen">
            <img src="logo.png" alt="Plume AI Logo" class="welcome-logo" style="width: 100px; height: 100px; margin-bottom: 24px;">
            <h1>How can I help you today?</h1>
            <p>Start a conversation with Plume AI to explore ideas, solve problems, or just chat.</p>
        </div>
    `;
    chatHistory = [];
    currentChatId = Date.now();
    
    // Update sidebar UI for new session
    const currentChatSidebar = document.getElementById('currentChatSidebar');
    if (currentChatSidebar) {
        currentChatSidebar.querySelector('.chat-title').textContent = 'New Chat';
        currentChatSidebar.classList.add('active');
    }
    
    // Deactivate other history items
    document.querySelectorAll('.history-item').forEach(item => {
        if (item.id !== 'currentChatSidebar') item.classList.remove('active');
    });

    appContainer.classList.remove('show-sidebar');
}

function renderImagePreviews() {
    imagePreviewContainer.innerHTML = '';
    selectedImages.forEach((img, index) => {
        const div = document.createElement('div');
        div.className = 'image-preview';
        div.innerHTML = `
            <img src="${img.data}" alt="preview">
            <button class="remove-image" onclick="window.removeImage(${index})"><i class="fas fa-times"></i></button>
        `;
        imagePreviewContainer.appendChild(div);
    });
}

window.removeImage = (index) => {
    selectedImages.splice(index, 1);
    renderImagePreviews();
};

async function checkAuth() {
    if (currentUser) {
        authModal.style.display = 'none';
        userNameDisplay.textContent = currentUser.name;
        userAvatar.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(currentUser.name)}&background=D4AF37&color=fff`;
        await updateBalance();
        if (window.balanceInterval) clearInterval(window.balanceInterval);
        window.balanceInterval = setInterval(updateBalance, 30000);
    } else {
        authModal.style.display = 'flex';
    }
}

async function sendMessage() {
    const text = userInput.value.trim();
    if (!text && selectedImages.length === 0) return;

    // Capture images and clear current state
    const currentImages = [...selectedImages];
    selectedImages = [];
    renderImagePreviews();
    
    // Clear input
    userInput.value = '';
    userInput.style.height = 'auto';

    // Close sidebar on mobile
    appContainer.classList.remove('show-sidebar');

    // Remove welcome screen if it exists
    const welcomeScreen = document.querySelector('.welcome-screen');
    if (welcomeScreen) welcomeScreen.remove();

    // Add user message to UI
    addMessageToUI('user', text, currentImages);

    // Update sidebar title if it's the first message
    if (chatHistory.length === 0 && text) {
        const currentChatSidebar = document.getElementById('currentChatSidebar');
        if (currentChatSidebar) {
            currentChatSidebar.querySelector('.chat-title').textContent = text.length > 25 ? text.substring(0, 25) + '...' : text;
        }
    }

    // Prepare message for history
    const content = [];
    if (text) content.push({ type: 'text', text: text });
    currentImages.forEach(img => {
        content.push({ type: 'image_url', image_url: { url: img.data } });
    });

    chatHistory.push({ role: 'user', content: content });

    // Show typing indicator
    const typingId = addTypingIndicator();

    try {
        const response = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ 
                messages: chatHistory,
                apiKey: currentUser.apiKey
            })
        });

        const data = await response.json();
        
        // Remove typing indicator
        removeTypingIndicator(typingId);

        // Handle AI Tool Call (Auto-Transaction)
        if (data.tool_call) {
            const tool = data.tool_call;

            if (tool.name === 'execute_swap') {
                const args = typeof tool.arguments === 'string' ? JSON.parse(tool.arguments) : tool.arguments;
                const tradingLoaderId = addTradingLoader('Executing Swap on Base...');
                
                try {
                    const swapRes = await fetch('/api/swap', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ 
                            apiKey: currentUser.apiKey, 
                            sellToken: args.sellToken, 
                            buyToken: args.buyToken, 
                            amount: args.amount 
                        })
                    });
                    const swapData = await swapRes.json();
                    document.getElementById(tradingLoaderId)?.remove();
                    
                    if (swapData.success) {
                        const msgText = `✅ **Swap Executed!**\n\nSuccessfully swapped **${swapData.amountIn} ${swapData.sellToken}** → **${swapData.amountOut} ${swapData.buyToken}**.\n\n🔗 **TX Hash:** [${swapData.hash}](https://basescan.org/tx/${swapData.hash})`;
                        addMessageToUI('ai', msgText);
                        chatHistory.push({ role: 'assistant', content: msgText });
                        updateBalance();
                    } else {
                        const errorMsg = `❌ **Swap Failed:** ${swapData.error}`;
                        addMessageToUI('ai', errorMsg);
                        chatHistory.push({ role: 'assistant', content: errorMsg });
                    }
                } catch (e) {
                    document.getElementById(tradingLoaderId)?.remove();
                    const errorMsg = `❌ **Network Error:** Could not reach server. Is the server running?`;
                    addMessageToUI('ai', errorMsg);
                    chatHistory.push({ role: 'assistant', content: errorMsg });
                    console.error('Swap error:', e);
                }
            } else if (tool.name === 'get_token_info') {
                const args = typeof tool.arguments === 'string' ? JSON.parse(tool.arguments) : tool.arguments;
                const label = args.tokenAddress.startsWith('0x') ? args.tokenAddress.substring(0,10) + '...' : args.tokenAddress;
                const aiMsgDiv = addMessageToUI('ai', `🔍 **AI intent detected:** Checking details for **${label}**...`);
                
                try {
                    const params = new URLSearchParams({
                        [args.tokenAddress.startsWith('0x') ? 'address' : 'symbol']: args.tokenAddress,
                        userAddress: currentUser.address
                    });
                    const infoRes = await fetch(`/api/token-info?${params.toString()}`);
                    const info = await infoRes.json();
                    
                    if (info.error) {
                        const errorMsg = `❌ **Check Failed:** ${info.error}`;
                        updateAIMessageUI(aiMsgDiv, errorMsg);
                        chatHistory.push({ role: 'assistant', content: errorMsg });
                    } else {
                        const infoHtml = `
                            <div class="token-info-card" style="background: rgba(255,255,255,0.05); border-radius: 12px; padding: 15px; border: 1px solid rgba(255,255,255,0.1); margin-top: 10px;">
                                <div style="display:flex; align-items:center; gap:12px; margin-bottom:12px;">
                                    <img src="${info.logo}" style="width:40px; height:40px; border-radius:50%; border: 1px solid rgba(255,255,255,0.1);">
                                    <div>
                                        <h3 style="margin:0; font-size:16px; color:#fff;">${info.name}</h3>
                                        <span style="opacity:0.6; font-size:12px; font-weight:600;">${info.symbol}</span>
                                    </div>
                                    <div style="margin-left:auto; text-align:right;">
                                        <div style="font-size:10px; opacity:0.5; text-transform:uppercase;">Your Balance</div>
                                        <div style="font-weight:bold; color:var(--accent-color);">${parseFloat(info.balance || 0).toFixed(4)}</div>
                                    </div>
                                </div>
                                <div style="display:grid; grid-template-columns: 1fr 1fr; gap:10px; font-size:13px;">
                                    <div style="background: rgba(0,0,0,0.3); padding: 10px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.05);">
                                        <div style="opacity:0.5; font-size:9px; text-transform:uppercase; margin-bottom:4px;">Price USD</div>
                                        <div style="font-weight:bold; color:#4caf50;">$${parseFloat(info.priceUsd).toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 8})}</div>
                                    </div>
                                    <div style="background: rgba(0,0,0,0.3); padding: 10px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.05);">
                                        <div style="opacity:0.5; font-size:9px; text-transform:uppercase; margin-bottom:4px;">Market Cap / FDV</div>
                                        <div style="font-weight:bold;">$${parseFloat(info.fdv || 0).toLocaleString(undefined, {maximumFractionDigits: 0})}</div>
                                    </div>
                                    <div style="background: rgba(0,0,0,0.3); padding: 10px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.05); grid-column: span 2;">
                                        <div style="opacity:0.5; font-size:9px; text-transform:uppercase; margin-bottom:4px;">Liquidity</div>
                                        <div style="font-weight:bold; color:var(--accent-color);">$${parseFloat(info.liquidity || 0).toLocaleString(undefined, {maximumFractionDigits: 0})}</div>
                                    </div>
                                </div>
                                <div style="margin-top:12px; font-size:10px; opacity:0.4; word-break:break-all;">
                                    CA: ${info.address}
                                </div>
                            </div>
                        `;
                        updateAIMessageUI(aiMsgDiv, infoHtml);
                        chatHistory.push({ role: 'assistant', content: infoHtml });
                    }
                } catch (e) {
                    const errorMsg = `❌ **Error:** Failed to fetch token info.`;
                    updateAIMessageUI(aiMsgDiv, errorMsg);
                    chatHistory.push({ role: 'assistant', content: errorMsg });
                }
            } else if (tool.name === 'execute_send') {
                const tradingLoaderId = addTradingLoader(`Sending ${args.amount} ${args.asset}...`);
                
                try {
                    const sendRes = await fetch('/api/send', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            apiKey: currentUser.apiKey,
                            recipient: args.recipient,
                            amount: args.amount,
                            assetAddress: args.asset === 'ETH' ? 'ETH' : args.asset
                        })
                    });
                    const sendData = await sendRes.json();
                    
                    document.getElementById(tradingLoaderId)?.remove();
                    
                    if (sendData.success) {
                        const msgText = `✅ **Send Successful!**\n\nSent **${args.amount} ${args.asset}** to address.\n\n🔗 **TX Hash:** [${sendData.hash}](https://basescan.org/tx/${sendData.hash})`;
                        addMessageToUI('ai', msgText);
                        chatHistory.push({ role: 'assistant', content: msgText });
                        updateBalance();
                    } else {
                        const errorMsg = `❌ **Send Failed:** ${sendData.error}`;
                        addMessageToUI('ai', errorMsg);
                        chatHistory.push({ role: 'assistant', content: errorMsg });
                    }
                } catch (e) {
                    document.getElementById(tradingLoaderId)?.remove();
                    const errorMsg = `❌ **Error:** Failed to execute automated transfer.`;
                    addMessageToUI('ai', errorMsg);
                    chatHistory.push({ role: 'assistant', content: errorMsg });
                }
            }
            return;
        }

        if (data.response) {
            addMessageToUI('ai', data.response);
            chatHistory.push({ role: 'assistant', content: data.response });
        } else {
            const errorMsg = `Error: ${data.error || 'Sorry, I encountered an error.'}`;
            addMessageToUI('ai', errorMsg);
            chatHistory.push({ role: 'assistant', content: errorMsg });
        }
    } catch (error) {
        removeTypingIndicator(typingId);
        addMessageToUI('ai', 'Error connecting to the server.');
        console.error('Error:', error);
    }

    scrollToBottom();
}

function addMessageToUI(role, content, images = []) {
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${role}`;
    
    const avatar = role === 'ai' ? '<img src="logo.png" style="width:100%; height:100%; object-fit:contain;">' : '<i class="fas fa-user"></i>';
    
    let imagesHtml = '';
    if (images.length > 0) {
        imagesHtml = '<div class="message-images">';
        images.forEach(img => {
            imagesHtml += `<img src="${img.data}" class="chat-image" onclick="window.open('${img.data}')">`;
        });
        imagesHtml += '</div>';
    }

    messageDiv.innerHTML = `
        <div class="message-avatar">${avatar}</div>
        <div class="message-content">
            ${imagesHtml}
            <div>${formatContent(content)}</div>
        </div>
    `;
    
    messagesContainer.appendChild(messageDiv);
    scrollToBottom();
    return messageDiv;
}

function updateAIMessageUI(div, newText) {
    const content = div.querySelector('.message-content div');
    content.innerHTML = formatContent(newText);
}

function addTradingLoader(text) {
    const id = 'loader-' + Date.now();
    const loaderDiv = document.createElement('div');
    loaderDiv.className = 'message ai';
    loaderDiv.id = id;
    loaderDiv.innerHTML = `
        <div class="message-avatar"><img src="logo.png" style="width:100%; height:100%; object-fit:contain;"></div>
        <div class="message-content">
            <div class="trading-loader">
                <div class="spinner-ring"></div>
                <div class="loader-text">${text}</div>
            </div>
        </div>
    `;
    messagesContainer.appendChild(loaderDiv);
    scrollToBottom();
    return id;
}

function addTypingIndicator() {
    const id = 'typing-' + Date.now();
    const typingDiv = document.createElement('div');
    typingDiv.className = 'message ai typing-indicator';
    typingDiv.id = id;
    typingDiv.innerHTML = `
        <div class="message-avatar"><img src="logo.png" style="width:100%; height:100%; object-fit:contain;"></div>
        <div class="message-content">
            <span class="dot"></span>
            <span class="dot"></span>
            <span class="dot"></span>
        </div>
    `;
    messagesContainer.appendChild(typingDiv);
    scrollToBottom();
    return id;
}

function removeTypingIndicator(id) {
    const element = document.getElementById(id);
    if (element) element.remove();
}

function formatContent(text) {
    // Basic formatting: handle line breaks, code blocks, bold text, and links
    return text
        .replace(/```([\s\S]*?)```/g, '<pre><code>$1</code></pre>')
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/\[(.*?)\]\((.*?)\)/g, '<a href="$2" target="_blank" style="color: var(--accent-color); text-decoration: underline;">$1</a>')
        .replace(/\n/g, '<br>');
}

function formatNumber(num) {
    if (num >= 1000000000) return (num / 1000000000).toFixed(1) + 'B';
    if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
    if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
    return parseFloat(num).toFixed(2);
}

function loadChatHistory() {
    renderHistory();
}

function saveConversation() {
    const existingIndex = savedConversations.findIndex(c => c.id === currentChatId);
    const title = document.getElementById('currentChatSidebar').querySelector('.chat-title').textContent;
    
    const convData = {
        id: currentChatId,
        title: title === 'New Chat' ? (chatHistory[0]?.content[0]?.text || 'Untitled Chat') : title,
        history: [...chatHistory],
        timestamp: Date.now()
    };

    if (existingIndex > -1) {
        savedConversations[existingIndex] = convData;
    } else {
        savedConversations.unshift(convData);
    }

    localStorage.setItem('plume_chats', JSON.stringify(savedConversations));
    renderHistory();
}

function renderHistory() {
    const list = document.getElementById('chatHistoryList');
    if (!list) return;

    list.innerHTML = '';
    
    // Always show a "New Chat" draft item at the top if we are in a fresh session
    const draftDiv = document.createElement('div');
    draftDiv.className = `history-item ${!savedConversations.find(c => c.id === currentChatId) ? 'active' : ''}`;
    draftDiv.id = 'currentChatSidebar';
    draftDiv.innerHTML = `
        <i class="fas fa-comment-alt"></i>
        <span class="chat-title">${!savedConversations.find(c => c.id === currentChatId) && chatHistory.length > 0 ? (chatHistory[0]?.content[0]?.text?.substring(0, 25) || 'New Chat') : 'New Chat'}</span>
    `;
    draftDiv.onclick = () => {
        if (savedConversations.find(c => c.id === currentChatId)) {
            resetChat();
        }
    };
    list.appendChild(draftDiv);

    savedConversations.forEach(conv => {
        const div = document.createElement('div');
        div.className = `history-item ${conv.id === currentChatId ? 'active' : ''}`;
        
        const titleSpan = document.createElement('span');
        titleSpan.className = 'chat-title';
        titleSpan.textContent = conv.title;

        const icon = document.createElement('i');
        icon.className = 'fas fa-comment-alt';

        const delBtn = document.createElement('button');
        delBtn.className = 'delete-chat';
        delBtn.textContent = '×';
        delBtn.dataset.id = String(conv.id);
        delBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            deleteConversation(conv.id);
        });

        div.appendChild(icon);
        div.appendChild(titleSpan);
        div.appendChild(delBtn);
        div.addEventListener('click', () => switchChat(conv.id));
        list.appendChild(div);
    });
}

function switchChat(id) {
    // Save current before switching
    if (chatHistory.length > 0) saveConversation();

    const conv = savedConversations.find(c => c.id === id);
    if (!conv) return;

    currentChatId = conv.id;
    chatHistory = [...conv.history];
    
    // Update UI Messages
    messagesContainer.innerHTML = '';
    chatHistory.forEach(msg => {
        let textContent = '';
        let images = [];
        if (Array.isArray(msg.content)) {
            msg.content.forEach(c => {
                if (c.type === 'text') textContent = c.text;
                if (c.type === 'image_url') images.push({ data: c.image_url.url });
            });
        } else {
            textContent = msg.content;
        }
        addMessageToUI(msg.role === 'user' ? 'user' : 'ai', textContent, images);
    });

    renderHistory(); // Re-render to update active state
    appContainer.classList.remove('show-sidebar');
    scrollToBottom();
}

    function deleteConversation(id) {
        savedConversations = savedConversations.filter(c => c.id !== id);
        localStorage.setItem('plume_chats', JSON.stringify(savedConversations));
        
        if (currentChatId === id) {
            // Hard reset without saving
            chatHistory = [];
            currentChatId = Date.now();
            messagesContainer.innerHTML = `
                <div class="welcome-screen">
                    <img src="logo.png" alt="Plume AI Logo" class="welcome-logo" style="width: 120px; height: 120px; margin-bottom: 24px; filter: drop-shadow(0 0 20px rgba(226, 198, 144, 0.3));">
                    <h1>How can I help you today?</h1>
                    <p>Start a conversation with Plume AI to explore ideas, solve problems, or just chat.</p>
                </div>
            `;
            appContainer.classList.remove('show-sidebar');
        }
        renderHistory();
    }
    // Expose it for any potential inline handlers
    window.deleteConversation = deleteConversation;

    function scrollToBottom() {
        if (messagesContainer) {
            messagesContainer.scrollTop = messagesContainer.scrollHeight;
        }
    }

}); // End of DOMContentLoaded

window.copyText = (id) => {
    const text = document.getElementById(id).textContent;
    if (text.includes('•')) {
        alert('Please reveal the key before copying!');
        return;
    }
    navigator.clipboard.writeText(text);
    alert('Copied to clipboard!');
};
