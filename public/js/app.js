// ========== 메인 애플리케이션 ==========
console.log('app.js loaded!', new Date().toISOString());

// 전역 변수
let currentStocks = [];
let activeStock = null;

// 로컬 스토리지 키
const STORAGE_KEY = 'stock_analysis_cache';
const RECOMMENDED_STOCKS_KEY = 'recommended_stocks_cache';

// DOM 요소
const searchForm = document.getElementById('searchForm');
const stockInput = document.getElementById('stockInput');
const stockInfo = document.getElementById('stockInfo');
const stockTabs = document.getElementById('stockTabs');
const loading = document.getElementById('loading');
const error = document.getElementById('error');
const closeBtn = document.getElementById('closeBtn');
const analysisContent = document.getElementById('analysisContent');
const analysisText = document.getElementById('analysisText');
const analysisLoading = document.getElementById('analysisLoading');

// 이벤트 리스너
searchForm.addEventListener('submit', handleSearch);
closeBtn.addEventListener('click', hideStockInfo);

// 탭 전환 이벤트
document.querySelectorAll('.content-tab').forEach(tab => {
  tab.addEventListener('click', (e) => {
    const targetTab = e.target.dataset.tab;
    switchTab(targetTab);
  });
});

// 탭 전환 함수
function switchTab(tabName) {
  document.querySelectorAll('.content-tab').forEach(tab => {
    if (tab.dataset.tab === tabName) {
      tab.classList.add('active');
    } else {
      tab.classList.remove('active');
    }
  });

  document.querySelectorAll('.tab-content').forEach(content => {
    content.classList.remove('active');
  });

  if (tabName === 'chart') {
    document.getElementById('chartTab').classList.add('active');
  } else if (tabName === 'analysis') {
    document.getElementById('analysisTab').classList.add('active');
  }
}

// 검색 처리
async function handleSearch(e) {
  e.preventDefault();
  const query = stockInput.value.trim();

  if (!query) {
    showError('종목코드 또는 종목명을 입력해주세요');
    return;
  }

  const isStockInfoVisible = !stockInfo.classList.contains('hidden');

  document.getElementById('welcomeScreen').classList.add('hidden');
  showLoading();
  hideError();

  try {
    const stockData = await searchStock(query);

    if (!stockData) {
      showError('종목을 찾을 수 없습니다');
      hideLoading();
      if (!isStockInfoVisible) {
        document.getElementById('welcomeScreen').classList.remove('hidden');
      }
      return;
    }

    addStockTab(stockData);
    await displayStockInfo(stockData);
    stockInput.value = '';

  } catch (err) {
    console.error('Error:', err);
    showError('데이터를 불러오는 중 오류가 발생했습니다: ' + err.message);
    if (!isStockInfoVisible) {
      document.getElementById('welcomeScreen').classList.remove('hidden');
    }
  } finally {
    hideLoading();
  }
}

// 종목 검색
async function searchStock(query) {
  const response = await fetch('/api/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query })
  });

  if (!response.ok) {
    const data = await response.json();
    throw new Error(data.error || '검색 실패');
  }

  return await response.json();
}

// 주식 상세 정보 표시
async function displayStockInfo(stockData) {
  activeStock = stockData;

  // 모바일: mobile-tab-content 전체 숨기기
  const mobileTabContent = document.querySelector('.mobile-tab-content');
  if (mobileTabContent) {
    mobileTabContent.style.setProperty('display', 'none', 'important');
  }
  console.log('displayStockInfo called, mobileTabContent hidden');

  loadCachedAnalysis(stockData.code);

  document.getElementById('stockName').textContent = stockData.name;
  document.getElementById('stockCode').textContent = stockData.code;
  document.getElementById('currentPrice').textContent = formatPrice(stockData.price);

  const change = stockData.change;
  const changeRate = stockData.changeRate;
  const isPositive = change >= 0;

  const changeEl = document.getElementById('priceChange');
  const changeRateEl = document.getElementById('changeRate');

  changeEl.textContent = (isPositive ? '+' : '') + formatPrice(change);
  changeRateEl.textContent = `(${isPositive ? '+' : ''}${changeRate.toFixed(2)}%)`;

  changeEl.className = isPositive ? 'change positive' : 'change negative';
  changeRateEl.className = isPositive ? 'change-rate positive' : 'change-rate negative';

  document.getElementById('openPrice').textContent = formatPrice(stockData.open);
  document.getElementById('highPrice').textContent = formatPrice(stockData.high);
  document.getElementById('lowPrice').textContent = formatPrice(stockData.low);
  document.getElementById('volume').textContent = formatVolume(stockData.volume);

  await loadChartData(stockData.name, 'D');

  if (!getCachedAnalysis(stockData.code)) {
    performAnalysis();
  }

  stockInfo.classList.remove('hidden');
  updateFavoriteButton(stockData.code);
}

// 탭 추가
function addStockTab(stockData) {
  const existing = currentStocks.find(s => s.code === stockData.code);
  if (existing) {
    selectTab(stockData.code);
    return;
  }

  currentStocks.push(stockData);

  const tab = document.createElement('div');
  tab.className = 'tab active';
  tab.dataset.code = stockData.code;
  tab.innerHTML = `
    <span>${stockData.name}</span>
    <span class="tab-close">✕</span>
  `;

  tab.addEventListener('click', (e) => {
    if (e.target.classList.contains('tab-close')) {
      removeTab(stockData.code);
    } else {
      selectTab(stockData.code);
      displayStockInfo(stockData);
    }
  });

  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  stockTabs.appendChild(tab);
}

// 탭 선택
function selectTab(code) {
  document.querySelectorAll('.tab').forEach(t => {
    if (t.dataset.code === code) {
      t.classList.add('active');
    } else {
      t.classList.remove('active');
    }
  });

  const stock = currentStocks.find(s => s.code === code);
  if (stock) {
    displayStockInfo(stock);
  }
}

// 탭 제거
function removeTab(code) {
  currentStocks = currentStocks.filter(s => s.code !== code);
  const tab = document.querySelector(`.tab[data-code="${code}"]`);
  if (tab) {
    tab.remove();
  }

  if (currentStocks.length === 0) {
    hideStockInfo();
  } else if (activeStock?.code === code) {
    selectTab(currentStocks[0].code);
  }
}

// UI 헬퍼 함수
function showLoading() {
  loading.classList.remove('hidden');
}

function hideLoading() {
  loading.classList.add('hidden');
}

function showError(message) {
  error.textContent = message;
  error.classList.remove('hidden');
}

function hideError() {
  error.classList.add('hidden');
}

function hideStockInfo() {
  stockInfo.classList.add('hidden');
  document.getElementById('welcomeScreen').classList.remove('hidden');
  currentStocks = [];
  activeStock = null;
  stockTabs.innerHTML = '';
  destroyChart();

  // 모바일: mobile-tab-content 다시 표시
  const mobileTabContent = document.querySelector('.mobile-tab-content');
  if (mobileTabContent) {
    mobileTabContent.style.display = '';
  }
}

// ========== AI 분석 ==========

async function performAnalysis() {
  if (!activeStock) {
    return;
  }

  analysisLoading.classList.remove('hidden');
  analysisContent.classList.add('hidden');

  try {
    const response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: activeStock.code,
        name: activeStock.name,
        price: activeStock.price,
        change: activeStock.change,
        changeRate: activeStock.changeRate
      })
    });

    if (!response.ok) {
      const data = await response.json();
      throw new Error(data.error || 'AI 분석 실패');
    }

    const result = await response.json();
    const htmlContent = convertMarkdownToHtml(result.analysis);

    analysisText.innerHTML = htmlContent;
    analysisContent.classList.remove('hidden');

    saveAnalysisToCache(activeStock.code, result.analysis);

  } catch (err) {
    console.error('Analysis error:', err);
    analysisText.innerHTML = '<p>AI 분석 중 오류가 발생했습니다.</p>';
    analysisContent.classList.remove('hidden');
  } finally {
    analysisLoading.classList.add('hidden');
  }
}

function getCachedAnalysis(code) {
  try {
    const cache = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    const cached = cache[code];

    if (!cached) {
      return null;
    }

    const today = getTodayString();

    if (cached.date !== today) {
      delete cache[code];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
      return null;
    }

    return cached.analysis;
  } catch (e) {
    return null;
  }
}

function saveAnalysisToCache(code, analysis) {
  try {
    const cache = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    const today = getTodayString();

    cache[code] = {
      analysis: analysis,
      date: today
    };

    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch (e) {
    console.error('Failed to save analysis to cache:', e);
  }
}

function loadCachedAnalysis(code) {
  const cachedAnalysis = getCachedAnalysis(code);

  if (cachedAnalysis) {
    const htmlContent = convertMarkdownToHtml(cachedAnalysis);
    analysisText.innerHTML = htmlContent;
    analysisContent.classList.remove('hidden');
    analysisLoading.classList.add('hidden');
  } else {
    analysisText.innerHTML = '';
    analysisContent.classList.add('hidden');
    analysisLoading.classList.remove('hidden');
  }
}

// ========== 추천 종목 ==========

function getCachedRecommendedStocks() {
  try {
    const cached = JSON.parse(localStorage.getItem(RECOMMENDED_STOCKS_KEY) || 'null');

    if (!cached) {
      return null;
    }

    const today = getTodayString();

    if (cached.date !== today) {
      localStorage.removeItem(RECOMMENDED_STOCKS_KEY);
      return null;
    }

    return cached.stocks;
  } catch (e) {
    return null;
  }
}

function saveRecommendedStocksToCache(stocks) {
  try {
    const today = getTodayString();

    const cacheData = {
      stocks: stocks,
      date: today
    };

    localStorage.setItem(RECOMMENDED_STOCKS_KEY, JSON.stringify(cacheData));
  } catch (e) {
    console.error('Failed to save recommended stocks to cache:', e);
  }
}

async function loadRecommendedStocks() {
  const recommendedStocksEl = document.getElementById('recommendedStocks');

  const cachedStocks = getCachedRecommendedStocks();

  if (cachedStocks) {
    displayRecommendedStocks(cachedStocks, recommendedStocksEl);
    return;
  }

  try {
    const response = await fetch('/api/recommended');

    if (!response.ok) {
      throw new Error('추천 주식 조회 실패');
    }

    const data = await response.json();

    if (data.stocks && data.stocks.length > 0) {
      saveRecommendedStocksToCache(data.stocks);
      displayRecommendedStocks(data.stocks, recommendedStocksEl);
    } else {
      recommendedStocksEl.innerHTML = `
        <div style="text-align: center; color: #666; padding: 20px; font-size: 13px;">
          현재 등락률 20% 이상 종목이 없습니다
        </div>
      `;
    }
  } catch (err) {
    console.error('Failed to load recommended stocks:', err);
    recommendedStocksEl.innerHTML = `
      <div style="text-align: center; color: #999; padding: 20px; font-size: 13px;">
        추천 주식을 불러올 수 없습니다
      </div>
    `;
  }
}

function displayRecommendedStocks(stocks, containerEl) {
  containerEl.innerHTML = stocks.map((stock, index) => `
    <div class="recommended-stock" data-stock-name="${stock.name}">
      <div style="display: flex; align-items: center; margin-bottom: 4px;">
        <span class="recommended-rank">${index + 1}</span>
        <div style="flex: 1;">
          <div class="recommended-name">${stock.name}</div>
          <div class="recommended-code">${stock.code}</div>
        </div>
      </div>
      <div class="recommended-reason">
        ${stock.reason || '시장 상황에 따른 급등'}<br>
        <strong style="color: #e74c3c;">+${stock.growthRate}%</strong> | ${formatPrice(stock.currentPrice)}
      </div>
    </div>
  `).join('');

  document.querySelectorAll('.recommended-stock').forEach(stockEl => {
    stockEl.addEventListener('click', () => {
      const stockName = stockEl.dataset.stockName;
      stockInput.value = stockName;
      handleSearch({ preventDefault: () => {} });
    });
  });
}

// ========== 관심 종목 ==========

async function loadPicks() {
  const picksContainer = document.getElementById('picksContainer');

  try {
    const response = await fetch('/api/picks');

    if (!response.ok) {
      throw new Error('관심 종목 조회 실패');
    }

    const data = await response.json();

    if (data.stocks && data.stocks.length > 0) {
      displayPicks(data.stocks, picksContainer);
    } else {
      picksContainer.innerHTML = `
        <div class="picks-empty">
          <p>현재 관심 종목이 없습니다.</p>
        </div>
      `;
    }
  } catch (err) {
    console.error('Failed to load picks:', err);
    picksContainer.innerHTML = `
      <div class="picks-error">
        <p>관심 종목을 불러올 수 없습니다.</p>
      </div>
    `;
  }
}

function displayPicks(stocks, containerEl) {
  containerEl.innerHTML = stocks.map((stock) => {
    const isPositive = stock.changeRate >= 0;
    const changeClass = isPositive ? 'positive' : 'negative';
    const changeSign = isPositive ? '+' : '';

    return `
      <div class="pick-card" data-stock-name="${stock.name}">
        <div class="pick-header">
          <div class="pick-name">${stock.name}</div>
          <div class="pick-code">${stock.code}</div>
        </div>
        <div class="pick-reason">${stock.reason}</div>
        ${stock.addedAt ? `<div class="pick-date">등록: ${new Date(stock.addedAt).toLocaleDateString('ko-KR')}</div>` : ''}
        <div class="pick-price-info">
          <div class="pick-price">${formatPrice(stock.currentPrice)}</div>
          <div class="pick-change ${changeClass}">
            ${changeSign}${stock.change.toLocaleString()} (${changeSign}${stock.changeRate.toFixed(2)}%)
          </div>
        </div>
        <button class="pick-view-btn">상세보기</button>
      </div>
    `;
  }).join('');

  containerEl.querySelectorAll('.pick-card').forEach(cardEl => {
    cardEl.addEventListener('click', () => {
      const stockName = cardEl.dataset.stockName;
      stockInput.value = stockName;
      handleSearch({ preventDefault: () => {} });
    });
  });
}

// ========== 모바일 UI ==========

function initMobileTabs() {
  const mobileTabs = document.querySelectorAll('.mobile-tab');
  const mobilePanels = document.querySelectorAll('.mobile-panel');

  mobileTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const targetTab = tab.dataset.tab;

      // 상세화면이 보이면 숨기고 mobile-tab-content 다시 표시
      if (!stockInfo.classList.contains('hidden')) {
        stockInfo.classList.add('hidden');
        currentStocks = [];
        activeStock = null;
        stockTabs.innerHTML = '';
        destroyChart();
      }

      const mobileTabContent = document.querySelector('.mobile-tab-content');
      if (mobileTabContent) {
        mobileTabContent.style.display = '';
      }

      mobileTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');

      mobilePanels.forEach(panel => panel.classList.remove('active'));

      switch (targetTab) {
        case 'home':
          document.getElementById('mobileHomeTab').classList.add('active');
          break;
        case 'search':
          document.getElementById('mobileSearchTab').classList.add('active');
          document.getElementById('mobileStockInput').focus();
          break;
        case 'hot':
          document.getElementById('mobileHotTab').classList.add('active');
          loadMobileHotStocks();
          break;
        case 'favorites':
          document.getElementById('mobileFavoritesTab').classList.add('active');
          displayFavorites();
          break;
      }
    });
  });
}

function initMobileSearch() {
  const mobileSearchForm = document.getElementById('mobileSearchForm');
  const mobileStockInput = document.getElementById('mobileStockInput');

  if (mobileSearchForm) {
    mobileSearchForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const query = mobileStockInput.value.trim();

      if (!query) {
        alert('종목코드 또는 종목명을 입력해주세요');
        return;
      }

      stockInput.value = query;
      await handleSearch(e);
      mobileStockInput.value = '';
    });
  }
}

async function loadMobileHotStocks() {
  const container = document.getElementById('mobileHotStocks');

  const cachedStocks = getCachedRecommendedStocks();

  if (cachedStocks) {
    displayMobileHotStocks(cachedStocks, container);
    return;
  }

  try {
    const response = await fetch('/api/recommended');

    if (!response.ok) {
      throw new Error('급등 종목 조회 실패');
    }

    const data = await response.json();

    if (data.stocks && data.stocks.length > 0) {
      saveRecommendedStocksToCache(data.stocks);
      displayMobileHotStocks(data.stocks, container);
    } else {
      container.innerHTML = `
        <div class="favorites-empty">
          <p>현재 등락률 20% 이상 종목이 없습니다.</p>
        </div>
      `;
    }
  } catch (err) {
    console.error('Failed to load hot stocks:', err);
    container.innerHTML = `
      <div class="favorites-empty">
        <p>급등 종목을 불러올 수 없습니다.</p>
      </div>
    `;
  }
}

function displayMobileHotStocks(stocks, container) {
  container.innerHTML = stocks.map((stock, index) => `
    <div class="mobile-hot-stock" data-stock-name="${stock.name}">
      <div class="mobile-hot-header">
        <div class="mobile-hot-rank">${index + 1}</div>
        <div class="mobile-hot-info">
          <div class="mobile-hot-name">${stock.name}</div>
          <div class="mobile-hot-code">${stock.code}</div>
        </div>
        <div class="mobile-hot-rate">+${stock.growthRate}%</div>
      </div>
      <div class="mobile-hot-details">
        <div class="mobile-hot-price">${formatPrice(stock.currentPrice)}</div>
        <div class="mobile-hot-reason">${stock.reason || '시장 상황에 따른 급등'}</div>
      </div>
    </div>
  `).join('');

  container.querySelectorAll('.mobile-hot-stock').forEach(el => {
    el.addEventListener('click', () => {
      const stockName = el.dataset.stockName;
      stockInput.value = stockName;
      handleSearch({ preventDefault: () => {} });
    });
  });
}

async function loadMobilePicks() {
  console.log('loadMobilePicks called');
  const container = document.getElementById('mobilePicksContainer');
  console.log('mobilePicksContainer:', container);

  try {
    const response = await fetch('/api/picks');

    if (!response.ok) {
      throw new Error('관심 종목 조회 실패');
    }

    const data = await response.json();
    console.log('Mobile picks data:', data);

    if (data.stocks && data.stocks.length > 0) {
      displayMobilePicks(data.stocks, container);
    } else {
      container.innerHTML = `
        <div class="picks-empty">
          <p>현재 관심 종목이 없습니다.</p>
        </div>
      `;
    }
  } catch (err) {
    console.error('Failed to load picks:', err);
    container.innerHTML = `
      <div class="picks-error">
        <p>관심 종목을 불러올 수 없습니다.</p>
      </div>
    `;
  }
}

function displayMobilePicks(stocks, container) {
  container.innerHTML = stocks.map((stock) => {
    const isPositive = stock.changeRate >= 0;
    const changeClass = isPositive ? 'positive' : 'negative';
    const changeSign = isPositive ? '+' : '';

    return `
      <div class="pick-card" data-stock-name="${stock.name}">
        <div class="pick-header">
          <div class="pick-name">${stock.name}</div>
          <div class="pick-code">${stock.code}</div>
        </div>
        <div class="pick-reason">${stock.reason}</div>
        ${stock.addedAt ? `<div class="pick-date">등록: ${new Date(stock.addedAt).toLocaleDateString('ko-KR')}</div>` : ''}
        <div class="pick-price-info">
          <div class="pick-price">${formatPrice(stock.currentPrice)}</div>
          <div class="pick-change ${changeClass}">
            ${changeSign}${stock.change.toLocaleString()} (${changeSign}${stock.changeRate.toFixed(2)}%)
          </div>
        </div>
        <button class="pick-view-btn">상세보기</button>
      </div>
    `;
  }).join('');

  container.querySelectorAll('.pick-card').forEach(el => {
    el.addEventListener('click', () => {
      console.log('pick-card clicked:', el.dataset.stockName);
      const stockName = el.dataset.stockName;
      stockInput.value = stockName;
      handleSearch({ preventDefault: () => {} });
    });
  });
  console.log('Mobile picks event handlers attached:', container.querySelectorAll('.pick-card').length);
}

function initMobile() {
  initMobileTabs();
  initMobileSearch();
  initFavoriteButton();
  loadMobilePicks();
}

// ========== 사이드바 탭 ==========

function initSidebarTabs() {
  const sidebarTabs = document.querySelectorAll('.sidebar-tab');

  sidebarTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const targetTab = tab.dataset.sidebarTab;

      sidebarTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');

      document.querySelectorAll('.sidebar-panel').forEach(panel => {
        panel.classList.remove('active');
      });

      if (targetTab === 'hot') {
        document.getElementById('sidebarHotPanel').classList.add('active');
      } else if (targetTab === 'favorites') {
        document.getElementById('sidebarFavoritesPanel').classList.add('active');
      }
    });
  });
}

// ========== 방문자수 ==========

async function loadVisitorCount() {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const lastVisit = localStorage.getItem('lastVisitDate');
    const shouldCount = lastVisit !== today;
    const endpoint = shouldCount ? '/api/visitors' : '/api/visitors?count=false';
    const response = await fetch(endpoint);
    if (!response.ok) return;
    const data = await response.json();
    const el = document.getElementById('visitorCount');
    if (el && data.total) {
      el.textContent = `| 👥 방문자 ${data.total.toLocaleString()}명`;
    }
    if (shouldCount) {
      localStorage.setItem('lastVisitDate', today);
    }
  } catch (err) {
    console.error('Failed to load visitor count:', err);
  }
}

// ========== 초기화 ==========

// 방문자수 로드
loadVisitorCount();

// 추천 종목 및 관심 종목 로드
loadRecommendedStocks();
loadPicks();

// 모바일 초기화
initMobile();

// 인증 초기화
initAuth();

// 사이드바 탭 초기화
initSidebarTabs();

// 타이틀 클릭 시 메인화면 이동
document.getElementById('appTitle')?.addEventListener('click', () => {
  hideStockInfo();
});

// 차트 기간 버튼 초기화
initPeriodButtons();
