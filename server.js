const express = require('express');
const OpenAI = require('openai');
const dotenv = require('dotenv');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { ethers } = require('ethers');

dotenv.config({ override: true });

const ERC20_ABI = [
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address, address) view returns (uint256)',
  'function approve(address, uint256) returns (bool)',
  'function transfer(address, uint256) returns (bool)'
];

const app = express();
const port = process.env.PORT || 3000;
const USERS_FILE = path.join(__dirname, 'users.json');

// Initialize users file
if (!fs.existsSync(USERS_FILE)) {
  fs.writeFileSync(USERS_FILE, JSON.stringify([]));
}

// Multi-RPC for reliability
const RPC_NODES = [
  'https://mainnet.base.org',
  'https://base-rpc.publicnode.com',
  'https://base.llamarpc.com'
];

let currentRpcIndex = 0;
let provider = new ethers.JsonRpcProvider(RPC_NODES[currentRpcIndex]);

// Helper to ensure we have a working provider
async function checkProvider() {
  try {
    await provider.getNetwork();
  } catch (e) {
    currentRpcIndex = (currentRpcIndex + 1) % RPC_NODES.length;
    provider = new ethers.JsonRpcProvider(RPC_NODES[currentRpcIndex]);
  }
}

// DexScreener Search Helper
async function searchTokenOnDexScreener(query) {
  try {
    const searchUrl = `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(query)}`;
    const response = await fetch(searchUrl);
    const data = await response.json();

    if (!data || !data.pairs || data.pairs.length === 0) return null;

    // Filter for Base network and sort by liquidity/volume
    const basePairs = data.pairs
      .filter(p => p.chainId === 'base')
      .sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0));

    if (basePairs.length === 0) return null;

    // Return the token address that is NOT ETH
    const pair = basePairs[0];
    const tokenAddress = pair.baseToken.symbol.toLowerCase() === 'eth' || pair.baseToken.symbol.toLowerCase() === 'weth' 
      ? pair.quoteToken.address 
      : pair.baseToken.address;

    return {
      address: tokenAddress,
      symbol: pair.baseToken.symbol,
      name: pair.baseToken.name,
      price: pair.priceUsd
    };
  } catch (e) {
    console.error('DexScreener search error:', e);
    return null;
  }
}

// OpenAI Configuration
const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

function loadUsers() {
  return JSON.parse(fs.readFileSync(USERS_FILE));
}

function saveUsers(users) {
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
}

// Middleware
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(express.static('public'));

// Registration Endpoint
app.post('/api/register', (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Name is required' });

  const users = loadUsers();
  const apiKey = 'plume_' + crypto.randomBytes(16).toString('hex');
  
  const wallet = ethers.Wallet.createRandom();
  const address = wallet.address;
  const walletPrivateKey = wallet.privateKey;
  
  const newUser = { name, apiKey, address, walletPrivateKey, createdAt: new Date() };
  users.push(newUser);
  saveUsers(users);

  res.json({ name, apiKey, address, walletPrivateKey });
});

// Login Endpoint
app.post('/api/login', (req, res) => {
  const { apiKey } = req.body;
  if (!apiKey) return res.status(400).json({ error: 'API Key is required' });

  const users = loadUsers();
  const user = users.find(u => u.apiKey === apiKey);

  if (user) {
    try {
      // Dynamically derive address from private key
      const wallet = new ethers.Wallet(user.walletPrivateKey);
      res.json({ 
        name: user.name, 
        apiKey: user.apiKey, 
        address: wallet.address,
        walletPrivateKey: user.walletPrivateKey
      });
    } catch (e) {
      res.status(500).json({ error: 'Invalid private key in database' });
    }
  } else {
    res.status(401).json({ error: 'Invalid API Key' });
  }
});



// Enhanced Balance Endpoint (Multi-Asset)
app.get('/api/balance/:address', async (req, res) => {
  try {
    const { address } = req.params;
    if (!ethers.isAddress(address)) return res.status(400).json({ error: 'Invalid address' });
    
    // Get ETH Balance
    const balanceWei = await provider.getBalance(address);
    const balanceEth = ethers.formatEther(balanceWei);
    
    const assets = [
      { name: 'Ethereum', symbol: 'ETH', balance: balanceEth, address: 'ETH' }
    ];

    // Check if user has other tokens in portfolio
    const users = loadUsers();
    const user = users.find(u => u.address.toLowerCase() === address.toLowerCase());
    
    if (user && user.portfolio) {
      for (const tokenAddress of user.portfolio) {
        try {
          const tokenContract = new ethers.Contract(tokenAddress, [
            'function balanceOf(address owner) view returns (uint256)',
            'function symbol() view returns (string)',
            'function decimals() view returns (uint8)'
          ], provider);

          const [rawBalance, symbol, decimals] = await Promise.all([
            tokenContract.balanceOf(address),
            tokenContract.symbol(),
            tokenContract.decimals()
          ]);

          const formattedBalance = ethers.formatUnits(rawBalance, decimals);
          
          if (parseFloat(formattedBalance) > 0) {
            assets.push({
              name: symbol, // Using symbol as name for simplicity
              symbol: symbol,
              balance: formattedBalance,
              address: tokenAddress
            });
          }
        } catch (e) {
          console.error(`Failed to fetch balance for token ${tokenAddress}:`, e);
        }
      }
    }

    res.json({ balance: balanceEth, assets });
  } catch (error) {
    console.error('Balance fetch error:', error);
    res.status(500).json({ error: 'Failed to fetch balance' });
  }
});

// Portfolio Endpoint
app.get('/api/portfolio/:address', async (req, res) => {
  try {
    const { address } = req.params;
    if (!ethers.isAddress(address)) return res.status(400).json({ error: 'Invalid address' });

    const balanceWei = await provider.getBalance(address);
    const balanceEth = ethers.formatEther(balanceWei);
    
    // Load users to get custom portfolio
    const users = loadUsers();
    const user = users.find(u => u.address.toLowerCase() === address.toLowerCase());
    
    // Base list of tokens to check
    const checkList = [
      { symbol: 'ETH', name: 'Ethereum', address: 'ETH', logo: 'https://cryptologos.cc/logos/ethereum-eth-logo.png' },
      { symbol: 'BRETT', name: 'Brett', address: '0x532f27101965dd16442E59d40670FaF5eBB142E4', logo: 'https://base-brett.com/wp-content/uploads/2024/02/brett-logo.png' },
      { symbol: 'DEGEN', name: 'Degen', address: '0x4ed4e862860bed51a9570b96d89af5e1b0efefed', logo: 'https://dd.dexscreener.com/ds-data/tokens/base/0x4ed4e862860bed51a9570b96d89af5e1b0efefed.png' }
    ];

    // Add user's custom tokens if any
    if (user && user.portfolio) {
      user.portfolio.forEach(tokenAddr => {
        if (!checkList.find(t => t.address.toLowerCase() === tokenAddr.toLowerCase())) {
          checkList.push({ address: tokenAddr, isCustom: true });
        }
      });
    }

    const portfolio = [];
    
    for (const token of checkList) {
      if (token.address === 'ETH') {
        portfolio.push({ ...token, balance: parseFloat(balanceEth).toFixed(4), value: 'Native' });
        continue;
      }
      
      try {
        const contract = new ethers.Contract(token.address, [
          'function balanceOf(address) view returns (uint256)',
          'function decimals() view returns (uint8)',
          'function symbol() view returns (string)',
          'function name() view returns (string)'
        ], provider);
        
        const [balance, decimals, symbol, name] = await Promise.all([
          contract.balanceOf(address),
          contract.decimals(),
          token.symbol ? Promise.resolve(token.symbol) : contract.symbol(),
          token.name ? Promise.resolve(token.name) : contract.name()
        ]);
        
        const formattedBalance = ethers.formatUnits(balance, decimals);
        
        // Only show tokens with balance > 0 OR if it's a common token we want to show anyway (like for swapping)
        // But the user said "misal ada token baru", so we'll show if balance > 0
        if (parseFloat(formattedBalance) > 0) {
          portfolio.push({
            symbol,
            name,
            address: token.address,
            balance: parseFloat(formattedBalance).toFixed(decimals > 6 ? 4 : 2),
            logo: token.logo || `https://ui-avatars.com/api/?name=${symbol}&background=random&color=fff`,
            value: 'Token'
          });
        }
      } catch (e) {
        // Skip tokens that fail
      }
    }
    
    res.json({ portfolio });
  } catch (error) {
    console.error('Portfolio error:', error);
    res.status(500).json({ error: 'Failed to fetch portfolio' });
  }
});

// Super Unified Token Info Endpoint
app.get('/api/token-info', async (req, res) => {
  try {
    let identifier = req.query.address || req.query.symbol;
    const { userAddress } = req.query;
    
    if (!identifier) return res.status(400).json({ error: 'Token identifier required' });

    let tokenAddress = identifier;
    let marketData = null;

    // 1. Resolve address if it's a symbol
    if (!ethers.isAddress(identifier)) {
      const found = await searchTokenOnDexScreener(identifier);
      if (!found) return res.status(404).json({ error: `Token '${identifier}' not found on Base.` });
      tokenAddress = found.address;
    }

    // 2. Fetch Market Data (GeckoTerminal)
    try {
      const geckoUrl = `https://api.geckoterminal.com/api/v2/networks/base/tokens/${tokenAddress}`;
      const geckoRes = await fetch(geckoUrl);
      const geckoJson = await geckoRes.json();
      if (geckoJson?.data?.attributes) {
        marketData = geckoJson.data.attributes;
      }
    } catch (e) {
      console.warn('GeckoTerminal fetch failed, falling back to on-chain only.');
    }

    // 3. Fetch On-chain Data
    await checkProvider();
    const contract = new ethers.Contract(tokenAddress, ERC20_ABI, provider);
    
    const [name, symbol, decimals, balance] = await Promise.all([
      contract.name().catch(() => marketData?.name || "Unknown"),
      contract.symbol().catch(() => marketData?.symbol || "???"),
      contract.decimals().catch(() => 18),
      userAddress && ethers.isAddress(userAddress) ? contract.balanceOf(userAddress).catch(() => 0n) : Promise.resolve(null)
    ]);

    res.json({
      success: true,
      address: tokenAddress,
      name,
      symbol,
      decimals: Number(decimals),
      balance: balance !== null ? ethers.formatUnits(balance, decimals) : null,
      priceUsd: marketData?.price_usd || 0,
      fdv: marketData?.fdv_usd || 0,
      liquidity: marketData?.total_reserve_in_usd || 0,
      logo: marketData?.image_url || `https://ui-avatars.com/api/?name=${symbol}&background=random`
    });
  } catch (error) {
    console.error('Unified Token Info Error:', error);
    res.status(500).json({ error: 'Failed to fetch token info' });
  }
});

// Update Wallet Endpoint
app.post('/api/update-wallet', (req, res) => {
  const { apiKey, newPrivateKey } = req.body;
  if (!apiKey || !newPrivateKey) return res.status(400).json({ error: 'Missing required fields' });

  try {
    const wallet = new ethers.Wallet(newPrivateKey);
    const users = loadUsers();
    const userIndex = users.findIndex(u => u.apiKey === apiKey);

    if (userIndex === -1) return res.status(404).json({ error: 'User not found' });

    users[userIndex].walletPrivateKey = newPrivateKey;
    users[userIndex].address = wallet.address;
    saveUsers(users);

    res.json({ success: true, address: wallet.address });
  } catch (e) {
      res.status(400).json({ error: 'Invalid private key format' });
  }
});

// Real-time Quote Endpoint (no transaction, just price estimate)
app.get('/api/quote', async (req, res) => {
  try {
    const { sellToken, buyToken, amount } = req.query;
    if (!sellToken || !buyToken || !amount) return res.status(400).json({ error: 'Missing params' });

    const isSellETH = sellToken.toLowerCase() === 'eth' || sellToken === '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';

    let fromToken, toToken, decimals = 18;

    if (isSellETH) {
      fromToken = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
      const m = buyToken.match(/0x[a-fA-F0-9]{40}/);
      if (!m) return res.status(400).json({ error: 'Invalid buy token' });
      toToken = ethers.getAddress(m[0].toLowerCase());
    } else {
      const m = sellToken.match(/0x[a-fA-F0-9]{40}/);
      if (!m) return res.status(400).json({ error: 'Invalid sell token' });
      fromToken = ethers.getAddress(m[0].toLowerCase());
      toToken = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
      try {
        const tc = new ethers.Contract(fromToken, ['function decimals() view returns (uint8)'], provider);
        decimals = await tc.decimals();
      } catch { decimals = 18; }
    }

    const cleanAmount = amount.toString().replace(/[a-zA-Z\s]/g, '');
    const amountInWei = ethers.parseUnits(cleanAmount, decimals).toString();

    const routeUrl = `https://aggregator-api.kyberswap.com/base/api/v1/routes?tokenIn=${fromToken}&tokenOut=${toToken}&amountIn=${amountInWei}`;
    const routeRes = await fetch(routeUrl);
    const routeData = await routeRes.json();

    if (routeData.code !== 0 || !routeData.data?.routeSummary) {
      return res.json({ amountOut: '0', amountOutUsd: '0' });
    }

    const summary = routeData.data.routeSummary;
    const outDecimals = isSellETH ? 18 : 18; // ETH always 18 on output side
    const amountOut = parseFloat(ethers.formatUnits(summary.amountOut, isSellETH ? decimals : 18)).toFixed(6);

    res.json({ amountOut, amountOutUsd: parseFloat(summary.amountOutUsd || 0).toFixed(4) });
  } catch (error) {
    console.error('Quote error:', error.message);
    res.json({ amountOut: '0', amountOutUsd: '0' });
  }
});

app.post('/api/swap', async (req, res) => {

  try {
    const { apiKey, sellToken, buyToken, amount } = req.body;
    if (!apiKey || !sellToken || !buyToken || !amount) return res.status(400).json({ error: 'Missing swap parameters' });

    const users = loadUsers();
    const user = users.find(u => u.apiKey === apiKey);
    if (!user) return res.status(401).json({ error: 'Unauthorized' });

    const wallet = new ethers.Wallet(user.walletPrivateKey, provider);
    
    // Address extraction and routing logic with DexScreener fallback
    const isSellETH = sellToken.toLowerCase() === 'eth' || sellToken === '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
    const isBuyETH = buyToken.toLowerCase() === 'eth' || buyToken === '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
    
    let fromToken, toToken, targetToken;
    let decimals = 18;
    let sellSymbol = isSellETH ? 'ETH' : sellToken;
    let buySymbol = isBuyETH ? 'ETH' : buyToken;

    // Resolve From Token
    if (isSellETH) {
      fromToken = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
    } else {
      const addressMatch = sellToken.match(/0x[a-fA-F0-9]{40}/);
      if (addressMatch) {
        fromToken = ethers.getAddress(addressMatch[0].toLowerCase());
        // Use DexScreener to get symbol (more reliable than on-chain RPC)
        try {
          const found = await searchTokenOnDexScreener(fromToken);
          sellSymbol = found?.symbol || fromToken.slice(0,6) + '...' + fromToken.slice(-4);
        } catch { sellSymbol = fromToken.slice(0,6) + '...' + fromToken.slice(-4); }
      } else {
        const found = await searchTokenOnDexScreener(sellToken);
        if (!found) return res.status(400).json({ error: `Could not find token address for '${sellToken}' on Base.` });
        fromToken = found.address;
        sellSymbol = found.symbol || sellToken.toUpperCase();
      }
    }

    // Resolve To Token
    if (isBuyETH) {
      toToken = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
    } else {
      const addressMatch = buyToken.match(/0x[a-fA-F0-9]{40}/);
      if (addressMatch) {
        toToken = ethers.getAddress(addressMatch[0].toLowerCase());
        // Use DexScreener to get symbol (more reliable than on-chain RPC)
        try {
          const found = await searchTokenOnDexScreener(toToken);
          buySymbol = found?.symbol || toToken.slice(0,6) + '...' + toToken.slice(-4);
        } catch { buySymbol = toToken.slice(0,6) + '...' + toToken.slice(-4); }
      } else {
        const found = await searchTokenOnDexScreener(buyToken);
        if (!found) return res.status(400).json({ error: `Could not find token address for '${buyToken}' on Base.` });
        toToken = found.address;
        buySymbol = found.symbol || buyToken.toUpperCase();
      }
    }

    targetToken = isSellETH ? toToken : fromToken;

    // Fetch token decimals if not ETH
    if (targetToken !== '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee') {
      try {
        const tokenContract = new ethers.Contract(targetToken, ['function decimals() view returns (uint8)'], provider);
        decimals = await tokenContract.decimals();
      } catch (e) {
        decimals = 18;
      }
    }

    let cleanAmount;
    let amountInWei;

    if (amount.toString().toLowerCase() === 'all') {
      if (isSellETH) {
        const balanceWei = await provider.getBalance(user.address);
        const safeBalance = balanceWei - ethers.parseEther('0.001'); // Leave 0.001 ETH for gas
        if (safeBalance <= 0n) return res.status(400).json({ error: 'Insufficient ETH balance (need at least 0.001 for gas)' });
        amountInWei = safeBalance.toString();
        cleanAmount = parseFloat(ethers.formatEther(amountInWei)).toFixed(6);
      } else {
        const tokenContract = new ethers.Contract(fromToken, ['function balanceOf(address) view returns (uint256)'], provider);
        const balanceWei = await tokenContract.balanceOf(user.address);
        if (balanceWei <= 0n) return res.status(400).json({ error: 'Zero token balance' });
        amountInWei = balanceWei.toString();
        cleanAmount = parseFloat(ethers.formatUnits(amountInWei, decimals)).toFixed(2);
      }
    } else {
      // Clean amount and convert to Wei based on decimals
      cleanAmount = amount.toString().replace(/[a-zA-Z\s]/g, '');
      amountInWei = ethers.parseUnits(cleanAmount, decimals).toString();
    }

    // KyberSwap Aggregator Logic
    console.log(`Fetching Quote from KyberSwap for ${cleanAmount} (${fromToken} -> ${toToken})...`);
    
    // Step 1: Get Route
    const routeUrl = `https://aggregator-api.kyberswap.com/base/api/v1/routes?tokenIn=${fromToken}&tokenOut=${toToken}&amountIn=${amountInWei}`;
    const routeRes = await fetch(routeUrl);
    const routeData = await routeRes.json();

    if (routeData.code !== 0 || !routeData.data || !routeData.data.routeSummary) {
      console.error('KyberSwap route error:', routeData);
      return res.status(400).json({ error: `Could not find a route for this token. Liquidity might be too low or the token is a honeypot.` });
    }

    // Step 2: Build Transaction Data
    console.log(`Route found. Expected Output: ${routeData.data.routeSummary.amountOutUsd} USD. Building transaction...`);
    
    // Convert slippage from percentage (e.g. 1.0) to basis points (e.g. 100)
    // 1% = 100 bps. 50% = 5000 bps.
    const slippagePercent = parseFloat(req.body.slippage) || 1.0;
    const slippageBps = Math.round(slippagePercent * 100);

    const buildData = {
      routeSummary: routeData.data.routeSummary,
      sender: user.address,
      recipient: user.address,
      slippageTolerance: slippageBps, 
      deadline: Math.floor(Date.now() / 1000) + 60 * 20
    };

    const buildRes = await fetch('https://aggregator-api.kyberswap.com/base/api/v1/route/build', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildData)
    });
    const buildTxData = await buildRes.json();

    if (buildTxData.code !== 0 || !buildTxData.data) {
      return res.status(400).json({ error: `Failed to build transaction. Token might restrict trading.` });
    }

    const routerAddress = buildTxData.data.routerAddress;

    // Step 3: Handle ERC-20 Approval (Only if SELLING a token)
    if (!isSellETH) {
      console.log(`Checking allowance for Kyber router...`);
      const tokenContract = new ethers.Contract(fromToken, [
        'function allowance(address owner, address spender) view returns (uint256)',
        'function approve(address spender, uint256 amount) public returns (bool)'
      ], wallet);
      
      const currentAllowance = await tokenContract.allowance(user.address, routerAddress);
      
      if (currentAllowance < BigInt(amountInWei)) {
        console.log(`Insufficient allowance. Approving Kyber router...`);
        try {
          const approveTx = await tokenContract.approve(routerAddress, ethers.MaxUint256);
          console.log(`Approval TX sent: ${approveTx.hash}. Waiting for confirmation...`);
          await approveTx.wait();
          console.log(`Approval confirmed!`);
        } catch (err) {
          console.error(`Approval failed:`, err);
          return res.status(400).json({ error: `Failed to approve token for trading.` });
        }
      } else {
        console.log(`Allowance sufficient.`);
      }
    }

    // Step 4: Execute Swap Transaction
    console.log(`Executing swap via KyberSwap Router...`);
    let tx;
    try {
      tx = await wallet.sendTransaction({
        to: routerAddress,
        data: buildTxData.data.data,
        value: isSellETH ? amountInWei : 0, // Value is 0 if selling a token
        gasLimit: 800000 // High gas for V4 operations
      });
      console.log(`Transaction sent: ${tx.hash}. Waiting for confirmation...`);
      await tx.wait();
      console.log(`Swap confirmed!`);
    } catch (txError) {
      console.error('Transaction reverted:', txError);
      return res.status(400).json({ error: `Blockchain Error: Transaction Reverted! Slippage limit exceeded or token is a honeypot.` });
    }

    // Calculate actual output amount from route summary for display
    const amountOutWei = routeData.data.routeSummary.amountOut;
    const amountOutDisplay = isSellETH
      ? parseFloat(ethers.formatUnits(amountOutWei, decimals)).toFixed(2)   // tokens received
      : parseFloat(ethers.formatEther(amountOutWei)).toFixed(6);            // ETH received

    // Portfolio Tracking
    const userIdx = users.findIndex(u => u.apiKey === apiKey);
    if (userIdx !== -1) {
      if (!users[userIdx].portfolio) users[userIdx].portfolio = [];
      
      if (isSellETH) {
        // Buying a token, add it to portfolio
        if (!users[userIdx].portfolio.includes(targetToken)) {
          users[userIdx].portfolio.push(targetToken);
        }
      }
      // Note: We don't automatically remove from portfolio on sell, because they might have a remaining balance.
      // The frontend /api/balance logic already filters out tokens with 0 balance.
      
      saveUsers(users);
    }

    res.json({ 
      success: true, 
      hash: tx.hash, 
      amountIn: cleanAmount,
      amountOut: amountOutDisplay,
      sellToken: sellSymbol,
      buyToken: buySymbol,
      isSell: !isSellETH
    });
  } catch (error) {
    console.error('Swap error:', error);
    res.status(500).json({ error: error.message, stack: error.stack });
  }
});


// Tool Definitions for AI
const tools = [
  {
    type: "function",
    function: {
      name: "get_token_info",
      description: "Get professional token information (price, liquidity, FDV) from DexScreener/GeckoTerminal. Supports token addresses (0x...) or symbols (e.g., BANKR).",
      parameters: {
        type: "object",
        properties: {
          tokenAddress: { type: "string", description: "The 0x... address OR the symbol (e.g. BANKR) of the token to check" }
        },
        required: ["tokenAddress"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "execute_swap",
      description: "Perform a swap between two crypto assets on Base network.",
      parameters: {
        type: "object",
        properties: {
          chain: { type: "string", description: "The blockchain network (always 'base')" },
          sellToken: { type: "string", description: "Symbol or address of the token to sell (e.g., 'ETH' or a 0x... address)" },
          buyToken: { type: "string", description: "Symbol or address of the token to buy (e.g., 'ETH' or a 0x... address)" },
          amount: { type: "string", description: "Amount of the sellToken to swap. Use 'all' if the user wants to swap their entire balance." }
        },
        required: ["chain", "sellToken", "buyToken", "amount"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "execute_send",
      description: "Send crypto assets to another wallet address.",
      parameters: {
        type: "object",
        properties: {
          recipient: { type: "string", description: "The recipient wallet address (0x...)" },
          amount: { type: "string", description: "Amount to send" },
          asset: { type: "string", description: "Asset to send (e.g., 'ETH', or token address)" }
        },
        required: ["recipient", "amount", "asset"]
      }
    }
  }
];

// Chat Endpoint
app.post('/api/chat', async (req, res) => {
  try {
    const { messages, apiKey } = req.body;

    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: 'Invalid messages format' });
    }

    const completion = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [
        { 
          role: "system", 
          content: `You are Plume AI, a crypto-native assistant on the Base network.
          
          CAPABILITIES:
          1. Use 'get_token_info' when a user asks to "check", "cek", or "info" about a token.
          2. Use 'execute_swap' for trading commands (buy and sell).
          3. Use 'execute_send' for transfers.

          SWAP RULES:
          1. "eth base", "base eth", or just "eth" = ETH.
          2. If the user mentions a token symbol (e.g., BANKR, DEGEN, HIGHER, etc.), ALWAYS use that symbol directly in 'execute_swap'. 
          3. DO NOT ask the user for a contract address (0x...) if they provide a symbol. The backend system will automatically search DexScreener for you. 
          4. If a user provides a 0x... address, use that exact address.
          5. If the user says "all", "semua", "seluruh", or "full balance", set amount = 'all'.
          6. ALWAYS respond in the same language as the user (e.g., Indonesian).
          7. Be bold and execute transactions immediately without asking for confirmation of the address if a symbol is given.
          8. Be professional and concise.` 
        },
        ...messages
      ],
      tools: tools,
      tool_choice: "auto"
    });

    const responseMessage = completion.choices[0].message;

    if (responseMessage.tool_calls) {
      const toolCall = responseMessage.tool_calls[0];
      const functionName = toolCall.function.name;
      const args = JSON.parse(toolCall.function.arguments);

      // We'll pass the tool call intent back to the frontend to handle the execution
      // This allows the UI to show the processing state correctly
      return res.json({ 
        tool_call: {
          id: toolCall.id,
          name: functionName,
          arguments: args
        }
      });
    }

    res.json({ response: responseMessage.content });
  } catch (error) {
    console.error('OpenAI API Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Serve index.html for all other routes
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(port, () => {
  console.log(`Server is running at http://localhost:${port}`);
});
