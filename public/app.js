// 전역 변수
let chart = null;
let candlestickSeries = null;
let volumeSeries = null;
let currentStocks = [];
let activeStock = null;

// 차트 데이터 lazy loading 관련 변수
let chartDataCache = []; // 현재 로드된 차트 데이터
let earliestLoadedDate = null; // 가장 오래된 로드된 날짜
let currentChartStockName = null; // 현재 차트에 표시된 종목명
let isLoadingMoreData = false; // 추가 데이터 로딩 중 플래그
let currentChartPeriod = 'D'; // 현재 차트 기간 (D: 일, W: 주, M: 월)

// 로컬 스토리지 키
const STORAGE_KEY = 'stock_analysis_cache';
const RECOMMENDED_STOCKS_KEY = 'recommended_stocks_cache';
const FAVORITES_KEY = 'stock_favorites';
const AUTH_TOKEN_KEY = 'auth_token';

// 인증 상태
let currentUser = null;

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
  // 탭 버튼 활성화 상태 변경
  document.querySelectorAll('.content-tab').forEach(tab => {
    if (tab.dataset.tab === tabName) {
      tab.classList.add('active');
    } else {
      tab.classList.remove('active');
    }
  });

  // 탭 컨텐츠 표시 변경
  document.querySelectorAll('.tab-content').forEach(content => {
    content.classList.remove('active');
  });

  if (tabName === 'chart') {
    document.getElementById('chartTab').classList.add('active');
  } else if (tabName === 'analysis') {
    document.getElementById('analysisTab').classList.add('active');
  }
}

// 검색 처리 (엔터키)
async function handleSearch(e) {
  e.preventDefault();
  const query = stockInput.value.trim();

  if (!query) {
    showError('종목코드 또는 종목명을 입력해주세요');
    return;
  }

  // 이미 종목 상세가 열려있는지 확인
  const isStockInfoVisible = !stockInfo.classList.contains('hidden');

  // 웰컴 스크린 숨기고 로딩 표시
  document.getElementById('welcomeScreen').classList.add('hidden');
  showLoading();
  hideError();

  try {
    // 종목 검색
    const stockData = await searchStock(query);

    if (!stockData) {
      showError('종목을 찾을 수 없습니다');
      hideLoading();
      // 기존에 상세화면이 열려있었으면 유지, 아니면 웰컴 스크린 표시
      if (!isStockInfoVisible) {
        document.getElementById('welcomeScreen').classList.remove('hidden');
      }
      return;
    }

    // 탭에 추가
    addStockTab(stockData);

    // 상세 정보 표시
    await displayStockInfo(stockData);

    // 검색창 초기화
    stockInput.value = '';

  } catch (err) {
    console.error('Error:', err);
    showError('데이터를 불러오는 중 오류가 발생했습니다: ' + err.message);
    // 기존에 상세화면이 열려있었으면 유지, 아니면 웰컴 스크린 표시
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

  // 저장된 AI 분석 불러오기
  loadCachedAnalysis(stockData.code);

  // 기본 정보 표시
  document.getElementById('stockName').textContent = stockData.name;
  document.getElementById('stockCode').textContent = stockData.code;
  document.getElementById('currentPrice').textContent = formatPrice(stockData.price);

  // 등락 정보
  const change = stockData.change;
  const changeRate = stockData.changeRate;
  const isPositive = change >= 0;

  const changeEl = document.getElementById('priceChange');
  const changeRateEl = document.getElementById('changeRate');

  changeEl.textContent = (isPositive ? '+' : '') + formatPrice(change);
  changeRateEl.textContent = `(${isPositive ? '+' : ''}${changeRate.toFixed(2)}%)`;

  changeEl.className = isPositive ? 'change positive' : 'change negative';
  changeRateEl.className = isPositive ? 'change-rate positive' : 'change-rate negative';

  // 상세 정보
  document.getElementById('openPrice').textContent = formatPrice(stockData.open);
  document.getElementById('highPrice').textContent = formatPrice(stockData.high);
  document.getElementById('lowPrice').textContent = formatPrice(stockData.low);
  document.getElementById('volume').textContent = formatVolume(stockData.volume);

  // 차트 로드
  await loadChartData(stockData.name, 'D');

  // AI 분석 자동 실행 (캐시된 분석이 없는 경우에만)
  if (!getCachedAnalysis(stockData.code)) {
    performAnalysis();
  }

  // 주식 정보 표시 (웰컴 스크린은 이미 handleSearch에서 숨김)
  stockInfo.classList.remove('hidden');
}

// 차트 데이터 로드
async function loadChartData(code, period = 'D') {
  try {
    // 초기화
    chartDataCache = [];
    earliestLoadedDate = null;
    currentChartStockName = code;
    isLoadingMoreData = false;
    currentChartPeriod = 'D'; // 새 종목 로드 시 일봉으로 초기화

    // 기간 버튼 상태 초기화
    document.querySelectorAll('.period-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.period === 'D');
    });

    const response = await fetch('/api/chart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, period })
    });

    if (!response.ok) {
      throw new Error('차트 데이터 로드 실패');
    }

    const chartData = await response.json();

    // 캐시에 저장 및 가장 오래된 날짜 기록
    if (chartData.ohlc && chartData.ohlc.length > 0) {
      chartDataCache = chartData.ohlc;
      earliestLoadedDate = chartData.ohlc[0].x; // YYYYMMDD 형식
    }

    renderChart(chartData);

  } catch (err) {
    console.error('Chart error:', err);
    showError('차트를 불러올 수 없습니다');
  }
}

// 추가 차트 데이터 로드 (과거 데이터)
async function loadMoreChartData() {
  if (isLoadingMoreData || !earliestLoadedDate || !currentChartStockName) {
    return;
  }

  isLoadingMoreData = true;

  try {
    // 현재 가장 오래된 날짜에서 10개월 더 과거 데이터 요청
    const endDate = earliestLoadedDate;
    const endDateObj = new Date(
      parseInt(endDate.slice(0, 4)),
      parseInt(endDate.slice(4, 6)) - 1,
      parseInt(endDate.slice(6, 8))
    );
    // 하루 전부터 요청 (중복 방지)
    endDateObj.setDate(endDateObj.getDate() - 1);

    const startDateObj = new Date(endDateObj);
    startDateObj.setMonth(startDateObj.getMonth() - 10);

    const beginDate = startDateObj.toISOString().slice(0, 10).replace(/-/g, '');
    const endDateStr = endDateObj.toISOString().slice(0, 10).replace(/-/g, '');

    const response = await fetch('/api/chart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: currentChartStockName,
        beginDate: beginDate,
        endDate: endDateStr
      })
    });

    if (!response.ok) {
      throw new Error('추가 차트 데이터 로드 실패');
    }

    const newData = await response.json();

    if (newData.ohlc && newData.ohlc.length > 0) {
      // 새 데이터를 기존 데이터 앞에 병합
      chartDataCache = [...newData.ohlc, ...chartDataCache];
      earliestLoadedDate = newData.ohlc[0].x;

      // 차트 데이터 업데이트
      updateChartWithMergedData();
    }

  } catch (err) {
    console.error('Load more chart data error:', err);
  } finally {
    isLoadingMoreData = false;
  }
}

// 병합된 데이터로 차트 업데이트
function updateChartWithMergedData() {
  if (!candlestickSeries || chartDataCache.length === 0) return;

  // 현재 기간에 맞게 데이터 집계
  const periodData = getChartDataByPeriod(chartDataCache, currentChartPeriod);

  // 유효한 데이터만 필터링
  const validData = periodData.filter(item => {
    return item.o > 0 && item.h > 0 && item.l > 0 && item.c > 0;
  });

  // Lightweight Charts 데이터 형식으로 변환
  const candlestickData = validData.map(item => {
    const dateStr = item.x;
    const year = parseInt(dateStr.slice(0, 4));
    const month = parseInt(dateStr.slice(4, 6));
    const day = parseInt(dateStr.slice(6, 8));
    const time = new Date(year, month - 1, day).getTime() / 1000;

    return {
      time: time,
      open: item.o,
      high: item.h,
      low: item.l,
      close: item.c
    };
  });

  // 거래량 데이터 생성
  const volumeData = validData.map(item => {
    const dateStr = item.x;
    const year = parseInt(dateStr.slice(0, 4));
    const month = parseInt(dateStr.slice(4, 6));
    const day = parseInt(dateStr.slice(6, 8));
    const time = new Date(year, month - 1, day).getTime() / 1000;

    return {
      time: time,
      value: item.v || 0,
      color: item.c >= item.o ? 'rgba(255, 0, 0, 0.5)' : 'rgba(0, 0, 255, 0.5)'
    };
  });

  // 시간순 정렬 (중복 제거)
  const uniqueData = [];
  const uniqueVolumeData = [];
  const seenTimes = new Set();
  for (let i = 0; i < candlestickData.length; i++) {
    const item = candlestickData[i];
    if (!seenTimes.has(item.time)) {
      seenTimes.add(item.time);
      uniqueData.push(item);
      uniqueVolumeData.push(volumeData[i]);
    }
  }
  uniqueData.sort((a, b) => a.time - b.time);
  uniqueVolumeData.sort((a, b) => a.time - b.time);

  candlestickSeries.setData(uniqueData);
  if (volumeSeries) {
    volumeSeries.setData(uniqueVolumeData);
  }
}

// 일별 데이터를 주별로 변환
function aggregateToWeekly(dailyData) {
  if (!dailyData || dailyData.length === 0) return [];

  const weeklyMap = new Map();

  dailyData.forEach(item => {
    const dateStr = item.x;
    const year = parseInt(dateStr.slice(0, 4));
    const month = parseInt(dateStr.slice(4, 6)) - 1;
    const day = parseInt(dateStr.slice(6, 8));
    const date = new Date(year, month, day);

    // 해당 주의 월요일 계산 (로컬 시간대 사용)
    const dayOfWeek = date.getDay();
    const diff = dayOfWeek === 0 ? -6 : 1 - dayOfWeek; // 월요일까지의 차이
    const monday = new Date(year, month, day + diff);
    // UTC 대신 로컬 날짜 문자열 사용
    const weekKey = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;

    if (!weeklyMap.has(weekKey)) {
      weeklyMap.set(weekKey, {
        x: dateStr, // 주의 첫 거래일
        o: item.o,
        h: item.h,
        l: item.l,
        c: item.c,
        v: item.v || 0, // 거래량
        firstDate: dateStr,
        lastDate: dateStr
      });
    } else {
      const week = weeklyMap.get(weekKey);
      // 시가는 주의 첫 거래일 것을 사용
      if (dateStr < week.firstDate) {
        week.firstDate = dateStr;
        week.x = dateStr;
        week.o = item.o;
      }
      // 고가/저가 갱신
      week.h = Math.max(week.h, item.h);
      week.l = Math.min(week.l, item.l);
      // 거래량 합산
      week.v = (week.v || 0) + (item.v || 0);
      // 종가는 주의 마지막 거래일 것을 사용
      if (dateStr > week.lastDate) {
        week.lastDate = dateStr;
        week.c = item.c;
      }
    }
  });

  return Array.from(weeklyMap.values()).sort((a, b) => a.x.localeCompare(b.x));
}

// 일별 데이터를 월별로 변환
function aggregateToMonthly(dailyData) {
  if (!dailyData || dailyData.length === 0) return [];

  const monthlyMap = new Map();

  dailyData.forEach(item => {
    const dateStr = item.x;
    const monthKey = dateStr.slice(0, 6); // YYYYMM

    if (!monthlyMap.has(monthKey)) {
      monthlyMap.set(monthKey, {
        x: monthKey + '01', // 월의 1일로 통일 (중복 방지)
        o: item.o,
        h: item.h,
        l: item.l,
        c: item.c,
        v: item.v || 0, // 거래량
        firstTradingDate: dateStr,
        lastTradingDate: dateStr
      });
    } else {
      const month = monthlyMap.get(monthKey);
      // 시가는 월의 첫 거래일 것을 사용
      if (dateStr < month.firstTradingDate) {
        month.firstTradingDate = dateStr;
        month.o = item.o;
      }
      // 고가/저가 갱신
      month.h = Math.max(month.h, item.h);
      month.l = Math.min(month.l, item.l);
      // 거래량 합산
      month.v = (month.v || 0) + (item.v || 0);
      // 종가는 월의 마지막 거래일 것을 사용
      if (dateStr > month.lastTradingDate) {
        month.lastTradingDate = dateStr;
        month.c = item.c;
      }
    }
  });

  return Array.from(monthlyMap.values()).sort((a, b) => a.x.localeCompare(b.x));
}

// 기간에 따라 데이터 변환
function getChartDataByPeriod(dailyData, period) {
  switch (period) {
    case 'W':
      return aggregateToWeekly(dailyData);
    case 'M':
      return aggregateToMonthly(dailyData);
    default:
      return dailyData;
  }
}

// 차트 기간 변경
function changeChartPeriod(period) {
  if (currentChartPeriod === period) return;

  currentChartPeriod = period;

  // 버튼 상태 업데이트
  document.querySelectorAll('.period-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.period === period);
  });

  // 캐시된 데이터로 차트 다시 렌더링
  if (chartDataCache.length > 0) {
    const periodData = getChartDataByPeriod(chartDataCache, period);
    console.log(`기간 변경: ${period}, 원본 데이터: ${chartDataCache.length}개, 변환 후: ${periodData.length}개`);
    renderChart({ ohlc: periodData });
  }
}

// 기간 버튼 초기화
function initPeriodButtons() {
  document.querySelectorAll('.period-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      changeChartPeriod(btn.dataset.period);
    });
  });
}

// 차트 렌더링 (Lightweight Charts 캔들스틱)
function renderChart(data) {
  const chartContainer = document.getElementById('stockChart');

  // 기존 차트 제거
  if (chart) {
    chart.remove();
    chart = null;
  }
  chartContainer.innerHTML = '';

  // OHLC 데이터를 날짜 형식으로 변환 (유효한 데이터만 필터링)
  const validData = data.ohlc.filter(item => {
    return item.o > 0 && item.h > 0 && item.l > 0 && item.c > 0;
  });

  // Lightweight Charts 데이터 형식으로 변환
  const candlestickData = validData.map(item => {
    const dateStr = item.x;
    const year = parseInt(dateStr.slice(0, 4));
    const month = parseInt(dateStr.slice(4, 6));
    const day = parseInt(dateStr.slice(6, 8));
    const time = new Date(year, month - 1, day).getTime() / 1000;

    return {
      time: time,
      open: item.o,
      high: item.h,
      low: item.l,
      close: item.c
    };
  });

  // 거래량 데이터 생성
  const volumeData = validData.map(item => {
    const dateStr = item.x;
    const year = parseInt(dateStr.slice(0, 4));
    const month = parseInt(dateStr.slice(4, 6));
    const day = parseInt(dateStr.slice(6, 8));
    const time = new Date(year, month - 1, day).getTime() / 1000;

    return {
      time: time,
      value: item.v || 0,
      color: item.c >= item.o ? 'rgba(255, 0, 0, 0.5)' : 'rgba(0, 0, 255, 0.5)'
    };
  });

  // 차트 생성
  chart = LightweightCharts.createChart(chartContainer, {
    width: chartContainer.clientWidth,
    height: 400,
    layout: {
      background: { color: '#ffffff' },
      textColor: '#333'
    },
    grid: {
      vertLines: { color: '#e0e0e0' },
      horzLines: { color: '#e0e0e0' }
    },
    crosshair: {
      mode: LightweightCharts.CrosshairMode.Normal
    },
    rightPriceScale: {
      borderColor: '#ccc'
    },
    timeScale: {
      borderColor: '#ccc',
      timeVisible: false,
      secondsVisible: false,
      minBarSpacing: 2,
      tickMarkFormatter: (time) => {
        const date = new Date(time * 1000);
        const year = date.getFullYear();
        const month = date.getMonth() + 1;
        const day = date.getDate();

        if (currentChartPeriod === 'M') {
          // 월봉: YYYY년 MM월
          return `${year}년 ${month}월`;
        } else if (currentChartPeriod === 'W') {
          // 주봉: MM/DD (주)
          return `${month}/${day} (W)`;
        }
        // 일봉: MM-DD
        return `${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
      }
    },
    localization: {
      locale: 'ko-KR',
      priceFormatter: price => '₩' + price.toLocaleString(),
      timeFormatter: (time) => {
        const date = new Date(time * 1000);
        const year = date.getFullYear();
        const month = date.getMonth() + 1;
        const day = date.getDate();

        if (currentChartPeriod === 'M') {
          return `${year}년 ${month}월`;
        } else if (currentChartPeriod === 'W') {
          return `${year}년 ${month}월 ${day}일 (주)`;
        }
        return `${year}년 ${month}월 ${day}일`;
      },
      dateFormatter: (time) => {
        const date = new Date(time * 1000);
        const year = date.getFullYear();
        const month = date.getMonth() + 1;
        const day = date.getDate();

        if (currentChartPeriod === 'M') {
          return `${year}년 ${month}월`;
        } else if (currentChartPeriod === 'W') {
          return `${year}년 ${month}월 ${day}일 (주)`;
        }
        return `${year}년 ${month}월 ${day}일`;
      }
    },
    handleScroll: {
      mouseWheel: true,
      pressedMouseMove: true
    },
    handleScale: {
      axisPressedMouseMove: true,
      mouseWheel: true,
      pinch: true
    }
  });

  // 캔들스틱 시리즈 추가 (하단 20% 여백 - 거래량용)
  candlestickSeries = chart.addCandlestickSeries({
    upColor: '#ff0000',
    downColor: '#0000ff',
    borderUpColor: '#ff0000',
    borderDownColor: '#0000ff',
    wickUpColor: '#ff0000',
    wickDownColor: '#0000ff'
  });

  // 캔들스틱 가격 스케일 설정 (하단 여백)
  chart.priceScale('right').applyOptions({
    scaleMargins: {
      top: 0.05,
      bottom: 0.25
    }
  });

  candlestickSeries.setData(candlestickData);

  // 거래량 히스토그램 시리즈 추가 (하단 20%)
  volumeSeries = chart.addHistogramSeries({
    priceFormat: {
      type: 'volume'
    },
    priceScaleId: 'volume'
  });

  // 거래량 가격 스케일 설정 (상단 75% 여백)
  chart.priceScale('volume').applyOptions({
    scaleMargins: {
      top: 0.75,
      bottom: 0
    }
  });

  volumeSeries.setData(volumeData);

  // 차트 크기 자동 조절
  chart.timeScale().fitContent();

  // 스크롤 감지 및 추가 데이터 로드
  let isAdjusting = false; // 무한 루프 방지 플래그

  // 네비게이터 요소
  const navigatorTrack = document.getElementById('navigatorTrack');
  const navigatorThumb = document.getElementById('navigatorThumb');
  let isDragging = false;
  let dragStartX = 0;
  let dragStartLeft = 0;

  // 네비게이터 업데이트 함수
  function updateNavigator(logicalRange) {
    if (!navigatorTrack || !navigatorThumb || !logicalRange) return;

    const dataLength = candlestickData.length;
    if (dataLength === 0) return;

    const trackWidth = navigatorTrack.offsetWidth;
    const visibleBars = logicalRange.to - logicalRange.from;

    // thumb 너비 계산 (최소 30px)
    const thumbWidth = Math.max(30, (visibleBars / dataLength) * trackWidth);

    // thumb 위치 계산
    const thumbLeft = Math.max(0, Math.min(
      trackWidth - thumbWidth,
      (logicalRange.from / dataLength) * trackWidth
    ));

    navigatorThumb.style.width = `${thumbWidth}px`;
    navigatorThumb.style.left = `${thumbLeft}px`;
  }

  // 네비게이터 클릭으로 이동
  if (navigatorTrack) {
    navigatorTrack.addEventListener('click', (e) => {
      if (isDragging) return;

      const rect = navigatorTrack.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const trackWidth = navigatorTrack.offsetWidth;
      const dataLength = candlestickData.length;

      // 클릭 위치를 데이터 인덱스로 변환
      const clickRatio = clickX / trackWidth;
      const targetIndex = Math.floor(clickRatio * dataLength);

      // 현재 보이는 범위 크기 유지하면서 이동
      const currentRange = chart.timeScale().getVisibleLogicalRange();
      if (currentRange) {
        const visibleBars = currentRange.to - currentRange.from;
        const newFrom = Math.max(0, targetIndex - visibleBars / 2);
        const newTo = newFrom + visibleBars;

        chart.timeScale().setVisibleLogicalRange({
          from: newFrom,
          to: Math.min(dataLength, newTo)
        });
      }
    });
  }

  // 네비게이터 드래그
  if (navigatorThumb) {
    navigatorThumb.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      isDragging = true;
      dragStartX = e.clientX;
      dragStartLeft = parseFloat(navigatorThumb.style.left) || 0;
      document.body.style.cursor = 'grabbing';
    });
  }

  document.addEventListener('mousemove', (e) => {
    if (!isDragging || !navigatorThumb || !navigatorTrack) return;

    const deltaX = e.clientX - dragStartX;
    const trackWidth = navigatorTrack.offsetWidth;
    const thumbWidth = navigatorThumb.offsetWidth;
    const dataLength = candlestickData.length;

    // 새 위치 계산
    const newLeft = Math.max(0, Math.min(trackWidth - thumbWidth, dragStartLeft + deltaX));
    navigatorThumb.style.left = `${newLeft}px`;

    // 차트 범위 업데이트
    const newFromRatio = newLeft / trackWidth;
    const visibleBars = (thumbWidth / trackWidth) * dataLength;
    const newFrom = newFromRatio * dataLength;

    isAdjusting = true;
    chart.timeScale().setVisibleLogicalRange({
      from: newFrom,
      to: newFrom + visibleBars
    });
    setTimeout(() => { isAdjusting = false; }, 50);
  });

  document.addEventListener('mouseup', () => {
    if (isDragging) {
      isDragging = false;
      document.body.style.cursor = '';
    }
  });

  chart.timeScale().subscribeVisibleLogicalRangeChange((logicalRange) => {
    if (logicalRange && !isAdjusting) {
      const dataLength = chartDataCache.length || candlestickData.length;
      const visibleBars = logicalRange.to - logicalRange.from;

      // 네비게이터 업데이트
      updateNavigator(logicalRange);

      // 과거 방향으로 스크롤하거나, 줌아웃으로 시작점 근처가 보이면 추가 데이터 로드
      // 1. 스크롤: logicalRange.from이 10 이하
      // 2. 줌아웃: 전체 데이터의 80% 이상이 보이면서 시작점이 보일 때
      const isNearStart = logicalRange.from <= 10;
      const isZoomedOut = visibleBars >= dataLength * 0.8 && logicalRange.from < 5;

      if ((isNearStart || isZoomedOut) && !isLoadingMoreData) {
        loadMoreChartData();
      }
    }
  });

  // 초기 네비게이터 업데이트
  setTimeout(() => {
    const initialRange = chart.timeScale().getVisibleLogicalRange();
    updateNavigator(initialRange);
  }, 100);

  // 리사이즈 핸들러
  const resizeObserver = new ResizeObserver(entries => {
    if (chart) {
      chart.applyOptions({ width: chartContainer.clientWidth });
      // 리사이즈 시 네비게이터도 업데이트
      const range = chart.timeScale().getVisibleLogicalRange();
      updateNavigator(range);
    }
  });
  resizeObserver.observe(chartContainer);
}

// 탭 추가
function addStockTab(stockData) {
  // 이미 있는지 확인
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

  // 탭 클릭
  tab.addEventListener('click', (e) => {
    if (e.target.classList.contains('tab-close')) {
      removeTab(stockData.code);
    } else {
      selectTab(stockData.code);
      displayStockInfo(stockData);
    }
  });

  // 다른 탭 비활성화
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
  if (chart) {
    chart.remove();
    chart = null;
  }
}

// AI 분석 처리
async function performAnalysis() {
  if (!activeStock) {
    return;
  }

  // 로딩 표시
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

    // 마크다운을 HTML로 변환 (간단한 변환)
    const htmlContent = convertMarkdownToHtml(result.analysis);

    // 분석 결과 표시
    analysisText.innerHTML = htmlContent;
    analysisContent.classList.remove('hidden');

    // 로컬 스토리지에 저장
    saveAnalysisToCache(activeStock.code, result.analysis);

  } catch (err) {
    console.error('Analysis error:', err);
    analysisText.innerHTML = '<p>AI 분석 중 오류가 발생했습니다.</p>';
    analysisContent.classList.remove('hidden');
  } finally {
    analysisLoading.classList.add('hidden');
  }
}

// 로컬 스토리지에서 분석 캐시 가져오기
function getCachedAnalysis(code) {
  try {
    const cache = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    const cached = cache[code];

    if (!cached) {
      return null;
    }

    // 오늘 날짜 확인
    const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD

    // 저장된 날짜와 오늘 날짜가 다르면 캐시 무효화
    if (cached.date !== today) {
      // 해당 종목의 캐시 삭제
      delete cache[code];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
      return null;
    }

    return cached.analysis;
  } catch (e) {
    return null;
  }
}

// 로컬 스토리지에 분석 저장
function saveAnalysisToCache(code, analysis) {
  try {
    const cache = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD

    cache[code] = {
      analysis: analysis,
      date: today
    };

    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch (e) {
    console.error('Failed to save analysis to cache:', e);
  }
}

// 캐시된 분석 불러오기
function loadCachedAnalysis(code) {
  const cachedAnalysis = getCachedAnalysis(code);

  if (cachedAnalysis) {
    // 캐시된 분석 표시
    const htmlContent = convertMarkdownToHtml(cachedAnalysis);
    analysisText.innerHTML = htmlContent;
    analysisContent.classList.remove('hidden');
    analysisLoading.classList.add('hidden');
  } else {
    // 캐시가 없으면 초기화
    analysisText.innerHTML = '';
    analysisContent.classList.add('hidden');
    analysisLoading.classList.remove('hidden');
  }
}

// 간단한 마크다운 → HTML 변환
function convertMarkdownToHtml(markdown) {
  let html = markdown;

  // ## 헤딩 변환
  html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');

  // 줄바꿈 처리
  html = html.split('\n\n').map(para => {
    if (para.startsWith('<h2>')) {
      return para;
    }
    return '<p>' + para.replace(/\n/g, '<br>') + '</p>';
  }).join('\n');

  // 리스트 처리 (간단한 버전)
  html = html.replace(/^- (.+)$/gm, '<li>$1</li>');
  html = html.replace(/(<li>.*<\/li>)/s, '<ul>$1</ul>');

  return html;
}

// 포맷팅 함수
function formatPrice(price) {
  return '₩' + Math.round(price).toLocaleString();
}

function formatVolume(volume) {
  if (volume >= 1000000) {
    return (volume / 1000000).toFixed(1) + 'M';
  } else if (volume >= 1000) {
    return (volume / 1000).toFixed(1) + 'K';
  }
  return volume.toLocaleString();
}

// 추천 주식 캐시에서 가져오기
function getCachedRecommendedStocks() {
  try {
    const cached = JSON.parse(localStorage.getItem(RECOMMENDED_STOCKS_KEY) || 'null');

    if (!cached) {
      return null;
    }

    // 오늘 날짜 확인
    const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD

    // 저장된 날짜와 오늘 날짜가 다르면 캐시 무효화
    if (cached.date !== today) {
      localStorage.removeItem(RECOMMENDED_STOCKS_KEY);
      return null;
    }

    return cached.stocks;
  } catch (e) {
    return null;
  }
}

// 추천 주식 캐시에 저장
function saveRecommendedStocksToCache(stocks) {
  try {
    const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD

    const cacheData = {
      stocks: stocks,
      date: today
    };

    localStorage.setItem(RECOMMENDED_STOCKS_KEY, JSON.stringify(cacheData));
  } catch (e) {
    console.error('Failed to save recommended stocks to cache:', e);
  }
}

// 추천 주식 로드
async function loadRecommendedStocks() {
  const recommendedStocksEl = document.getElementById('recommendedStocks');

  // 캐시된 데이터 확인
  const cachedStocks = getCachedRecommendedStocks();

  if (cachedStocks) {
    console.log('Loading recommended stocks from cache');
    displayRecommendedStocks(cachedStocks, recommendedStocksEl);
    return;
  }

  // 캐시가 없으면 API 호출
  console.log('Fetching recommended stocks from API');

  try {
    const response = await fetch('/api/recommended');

    if (!response.ok) {
      throw new Error('추천 주식 조회 실패');
    }

    const data = await response.json();

    if (data.stocks && data.stocks.length > 0) {
      // 캐시에 저장
      saveRecommendedStocksToCache(data.stocks);

      // 화면에 표시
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

// 추천 주식 표시
function displayRecommendedStocks(stocks, containerEl) {
  // 모든 종목 표시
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
        💡 ${stock.reason || '시장 상황에 따른 급등'}<br>
        🔥 등락률: <strong style="color: #e74c3c;">+${stock.growthRate}%</strong><br>
        💰 현재가: ${formatPrice(stock.currentPrice)}
      </div>
    </div>
  `).join('');

  // 클릭 이벤트 추가
  document.querySelectorAll('.recommended-stock').forEach(stockEl => {
    stockEl.addEventListener('click', () => {
      const stockName = stockEl.dataset.stockName;
      stockInput.value = stockName;
      handleSearch({ preventDefault: () => {} });
    });
  });
}

// 오늘의 관심 종목 로드 (메인 영역)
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

// 오늘의 관심 종목 표시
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

  // 클릭 이벤트 추가
  containerEl.querySelectorAll('.pick-card').forEach(cardEl => {
    cardEl.addEventListener('click', () => {
      const stockName = cardEl.dataset.stockName;
      stockInput.value = stockName;
      handleSearch({ preventDefault: () => {} });
    });
  });
}

// 페이지 로드 시 추천 주식 로드
loadRecommendedStocks();
loadPicks();

// ========== 모바일 탭 기능 ==========

// 모바일 탭 전환
function initMobileTabs() {
  const mobileTabs = document.querySelectorAll('.mobile-tab');
  const mobilePanels = document.querySelectorAll('.mobile-panel');

  mobileTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const targetTab = tab.dataset.tab;

      // 탭 활성화 상태 변경
      mobileTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');

      // 패널 전환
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

// 모바일 검색 폼 처리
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

      // 기존 검색 로직 사용
      stockInput.value = query;
      await handleSearch(e);

      // 검색 후 입력창 초기화
      mobileStockInput.value = '';
    });
  }
}

// 모바일 급등 종목 로드
async function loadMobileHotStocks() {
  const container = document.getElementById('mobileHotStocks');

  // 캐시된 데이터 사용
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

// 모바일 급등 종목 표시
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

  // 클릭 이벤트
  container.querySelectorAll('.mobile-hot-stock').forEach(el => {
    el.addEventListener('click', () => {
      const stockName = el.dataset.stockName;
      stockInput.value = stockName;
      handleSearch({ preventDefault: () => {} });
    });
  });
}

// 모바일 관심 종목 로드
async function loadMobilePicks() {
  const container = document.getElementById('mobilePicksContainer');

  try {
    const response = await fetch('/api/picks');

    if (!response.ok) {
      throw new Error('관심 종목 조회 실패');
    }

    const data = await response.json();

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

// 모바일 관심 종목 표시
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

  // 클릭 이벤트
  container.querySelectorAll('.pick-card').forEach(el => {
    el.addEventListener('click', () => {
      const stockName = el.dataset.stockName;
      stockInput.value = stockName;
      handleSearch({ preventDefault: () => {} });
    });
  });
}

// ========== 즐겨찾기 기능 (API 연동) ==========

// 즐겨찾기 캐시 (로그인 시 서버에서 가져옴)
let favoritesCache = [];

// 즐겨찾기 목록 가져오기 (로컬 캐시 또는 localStorage)
function getFavorites() {
  if (currentUser) {
    return favoritesCache;
  }
  // 비로그인 시 localStorage 사용
  try {
    return JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]');
  } catch (e) {
    return [];
  }
}

// 즐겨찾기 저장 (localStorage용 - 비로그인 시)
function saveFavorites(favorites) {
  localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
}

// 서버에서 즐겨찾기 목록 가져오기
async function fetchFavorites() {
  const token = getAuthToken();
  if (!token) {
    favoritesCache = [];
    return [];
  }

  try {
    const response = await fetch('/api/user/favorites', {
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      throw new Error('즐겨찾기 조회 실패');
    }

    const data = await response.json();
    favoritesCache = data.favorites || [];
    return favoritesCache;
  } catch (err) {
    console.error('Failed to fetch favorites:', err);
    favoritesCache = [];
    return [];
  }
}

// 즐겨찾기 추가
async function addToFavorites(stock) {
  if (currentUser) {
    // 로그인 상태: API 호출
    const token = getAuthToken();
    try {
      const response = await fetch('/api/user/favorites', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          code: stock.code,
          name: stock.name
        })
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || '즐겨찾기 추가 실패');
      }

      // 캐시 업데이트
      const exists = favoritesCache.some(f => f.code === stock.code);
      if (!exists) {
        favoritesCache.push({
          code: stock.code,
          name: stock.name,
          addedAt: new Date().toISOString()
        });
      }
    } catch (err) {
      console.error('Failed to add favorite:', err);
      alert('즐겨찾기 추가에 실패했습니다.');
      return;
    }
  } else {
    // 비로그인 상태: localStorage 사용
    const favorites = getFavorites();
    const exists = favorites.some(f => f.code === stock.code);

    if (!exists) {
      favorites.push({
        code: stock.code,
        name: stock.name,
        addedAt: new Date().toISOString()
      });
      saveFavorites(favorites);
    }
  }

  updateFavoriteButton(stock.code);
  displayFavorites();
}

// 즐겨찾기 제거
async function removeFromFavorites(code) {
  if (currentUser) {
    // 로그인 상태: API 호출
    const token = getAuthToken();
    try {
      const response = await fetch(`/api/user/favorites/${code}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || '즐겨찾기 삭제 실패');
      }

      // 캐시 업데이트
      favoritesCache = favoritesCache.filter(f => f.code !== code);
    } catch (err) {
      console.error('Failed to remove favorite:', err);
      alert('즐겨찾기 삭제에 실패했습니다.');
      return;
    }
  } else {
    // 비로그인 상태: localStorage 사용
    let favorites = getFavorites();
    favorites = favorites.filter(f => f.code !== code);
    saveFavorites(favorites);
  }

  updateFavoriteButton(code);
  displayFavorites();
}

// 즐겨찾기 여부 확인
function isFavorite(code) {
  const favorites = getFavorites();
  return favorites.some(f => f.code === code);
}

// 즐겨찾기 버튼 상태 업데이트
function updateFavoriteButton(code) {
  const favoriteBtn = document.getElementById('favoriteBtn');
  if (favoriteBtn && activeStock && activeStock.code === code) {
    if (isFavorite(code)) {
      favoriteBtn.textContent = '★';
      favoriteBtn.classList.add('active');
    } else {
      favoriteBtn.textContent = '☆';
      favoriteBtn.classList.remove('active');
    }
  }
}

// 즐겨찾기 버튼 초기화
function initFavoriteButton() {
  const favoriteBtn = document.getElementById('favoriteBtn');
  if (favoriteBtn) {
    favoriteBtn.addEventListener('click', () => {
      if (!activeStock) return;

      // 비로그인 상태면 로그인 모달 표시
      if (!currentUser) {
        showAuthModal();
        return;
      }

      if (isFavorite(activeStock.code)) {
        removeFromFavorites(activeStock.code);
      } else {
        addToFavorites(activeStock);
      }
    });
  }
}

// 즐겨찾기 목록 표시
async function displayFavorites() {
  const container = document.getElementById('mobileFavoritesList');

  // 로그인 상태면 서버에서 가져오기
  if (currentUser) {
    await fetchFavorites();
  }

  const favorites = getFavorites();

  // 사이드바 즐겨찾기도 업데이트
  displaySidebarFavorites(favorites);

  if (!container) return;

  if (!currentUser) {
    // 비로그인 상태
    container.innerHTML = `
      <div class="favorites-empty">
        <p>로그인하면 즐겨찾기를 저장할 수 있습니다.</p>
        <button class="auth-prompt-btn" onclick="showAuthModal()">로그인하기</button>
      </div>
    `;
    return;
  }

  if (favorites.length === 0) {
    container.innerHTML = `
      <div class="favorites-empty">
        <p>즐겨찾기한 종목이 없습니다.</p>
        <p class="favorites-hint">종목 상세 화면에서 ☆ 버튼을 눌러 추가하세요.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = favorites.map(stock => `
    <div class="mobile-favorite-item" data-stock-code="${stock.code}" data-stock-name="${stock.name}">
      <div class="mobile-favorite-star">★</div>
      <div class="mobile-favorite-info">
        <div class="mobile-favorite-name">${stock.name}</div>
        <div class="mobile-favorite-code">${stock.code}</div>
      </div>
      <button class="mobile-favorite-remove" data-code="${stock.code}">✕</button>
    </div>
  `).join('');

  // 클릭 이벤트 - 종목 검색
  container.querySelectorAll('.mobile-favorite-item').forEach(el => {
    el.addEventListener('click', (e) => {
      if (e.target.classList.contains('mobile-favorite-remove')) return;
      const stockName = el.dataset.stockName;
      stockInput.value = stockName;
      handleSearch({ preventDefault: () => {} });
    });
  });

  // 삭제 버튼 이벤트
  container.querySelectorAll('.mobile-favorite-remove').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const code = btn.dataset.code;
      removeFromFavorites(code);
    });
  });
}

// 사이드바 즐겨찾기 표시 (PC용)
function displaySidebarFavorites(favorites) {
  const container = document.getElementById('sidebarFavorites');
  if (!container) return;

  if (!currentUser) {
    container.innerHTML = `
      <div class="sidebar-favorites-login">
        <p>로그인하면 즐겨찾기를 사용할 수 있습니다</p>
        <button class="sidebar-login-btn" onclick="showAuthModal()">로그인</button>
      </div>
    `;
    return;
  }

  if (!favorites || favorites.length === 0) {
    container.innerHTML = `
      <div class="sidebar-favorites-empty">
        <p>즐겨찾기가 없습니다</p>
      </div>
    `;
    return;
  }

  container.innerHTML = favorites.map(stock => `
    <div class="sidebar-favorite-item" data-stock-name="${stock.name}">
      <div>
        <div class="sidebar-favorite-name">${stock.name}</div>
        <div class="sidebar-favorite-code">${stock.code}</div>
      </div>
    </div>
  `).join('');

  // 클릭 이벤트
  container.querySelectorAll('.sidebar-favorite-item').forEach(el => {
    el.addEventListener('click', () => {
      const stockName = el.dataset.stockName;
      stockInput.value = stockName;
      handleSearch({ preventDefault: () => {} });
    });
  });
}

// 주식 정보 표시 시 즐겨찾기 버튼 상태 업데이트
const originalDisplayStockInfo = displayStockInfo;
displayStockInfo = async function(stockData) {
  await originalDisplayStockInfo(stockData);
  updateFavoriteButton(stockData.code);
};

// 모바일 초기화
function initMobile() {
  initMobileTabs();
  initMobileSearch();
  initFavoriteButton();
  loadMobilePicks();
}

// 페이지 로드 시 모바일 초기화
initMobile();

// ========== 인증 기능 ==========

// 인증 토큰 가져오기
function getAuthToken() {
  return localStorage.getItem(AUTH_TOKEN_KEY);
}

// 인증 토큰 저장
function setAuthToken(token) {
  localStorage.setItem(AUTH_TOKEN_KEY, token);
}

// 인증 토큰 삭제
function removeAuthToken() {
  localStorage.removeItem(AUTH_TOKEN_KEY);
}

// 현재 사용자 정보 가져오기
async function fetchCurrentUser() {
  const token = getAuthToken();
  if (!token) {
    currentUser = null;
    updateUserMenuUI();
    return null;
  }

  try {
    const response = await fetch('/api/auth/me', {
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      removeAuthToken();
      currentUser = null;
      updateUserMenuUI();
      return null;
    }

    const data = await response.json();
    currentUser = data.user; // user 객체 추출
    updateUserMenuUI();
    return data.user;
  } catch (err) {
    console.error('Failed to fetch user:', err);
    currentUser = null;
    updateUserMenuUI();
    return null;
  }
}

// 로그인
async function login(email, password) {
  const response = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || '로그인 실패');
  }

  setAuthToken(data.token);
  currentUser = data.user; // user 객체 사용
  updateUserMenuUI();
  return data;
}

// 회원가입
async function signup(email, password) {
  const response = await fetch('/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || '회원가입 실패');
  }

  setAuthToken(data.token);
  currentUser = data.user; // user 객체 사용
  updateUserMenuUI();
  return data;
}

// 로그아웃
async function logout() {
  const token = getAuthToken();
  if (token) {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
    } catch (err) {
      console.error('Logout error:', err);
    }
  }

  removeAuthToken();
  currentUser = null;
  updateUserMenuUI();
  displayFavorites();
}

// 사용자 메뉴 UI 업데이트
function updateUserMenuUI() {
  const menuBtn = document.getElementById('userMenuBtn');
  const menuText = document.getElementById('userMenuText');
  const menuIcon = document.getElementById('userMenuIcon');
  const userEmail = document.getElementById('userEmail');

  if (currentUser) {
    menuBtn.classList.add('logged-in');
    menuText.textContent = currentUser.email.split('@')[0];
    menuIcon.textContent = '👤';
    userEmail.textContent = currentUser.email;
  } else {
    menuBtn.classList.remove('logged-in');
    menuText.textContent = '로그인';
    menuIcon.textContent = '👤';
  }
}

// 인증 모달 표시
function showAuthModal() {
  const modal = document.getElementById('authModal');
  modal.classList.remove('hidden');
  document.getElementById('loginForm').classList.remove('hidden');
  document.getElementById('signupForm').classList.add('hidden');
  document.getElementById('loginError').classList.add('hidden');
  document.getElementById('signupError').classList.add('hidden');
}

// 인증 모달 숨기기
function hideAuthModal() {
  const modal = document.getElementById('authModal');
  modal.classList.add('hidden');
  // 폼 초기화
  document.getElementById('loginFormEl').reset();
  document.getElementById('signupFormEl').reset();
}

// 인증 UI 초기화
function initAuthUI() {
  const authModal = document.getElementById('authModal');
  const userMenuBtn = document.getElementById('userMenuBtn');
  const userDropdown = document.getElementById('userDropdown');
  const logoutBtn = document.getElementById('logoutBtn');
  const loginFormEl = document.getElementById('loginFormEl');
  const signupFormEl = document.getElementById('signupFormEl');
  const showSignupLink = document.getElementById('showSignup');
  const showLoginLink = document.getElementById('showLogin');
  const modalClose = document.querySelector('.auth-modal-close');
  const modalBackdrop = document.querySelector('.auth-modal-backdrop');

  // 사용자 메뉴 버튼 클릭
  userMenuBtn.addEventListener('click', () => {
    if (currentUser) {
      userDropdown.classList.toggle('hidden');
    } else {
      showAuthModal();
    }
  });

  // 외부 클릭 시 드롭다운 닫기
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.user-menu')) {
      userDropdown.classList.add('hidden');
    }
  });

  // 로그아웃 버튼
  logoutBtn.addEventListener('click', () => {
    logout();
    userDropdown.classList.add('hidden');
  });

  // 모달 닫기
  modalClose.addEventListener('click', hideAuthModal);
  modalBackdrop.addEventListener('click', hideAuthModal);

  // 폼 전환
  showSignupLink.addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('loginForm').classList.add('hidden');
    document.getElementById('signupForm').classList.remove('hidden');
  });

  showLoginLink.addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('signupForm').classList.add('hidden');
    document.getElementById('loginForm').classList.remove('hidden');
  });

  // 로그인 폼 제출
  loginFormEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;
    const errorEl = document.getElementById('loginError');
    const submitBtn = loginFormEl.querySelector('.auth-submit-btn');

    errorEl.classList.add('hidden');
    submitBtn.disabled = true;
    submitBtn.textContent = '로그인 중...';

    try {
      await login(email, password);
      hideAuthModal();
      // 즐겨찾기 새로고침
      displayFavorites();
    } catch (err) {
      errorEl.textContent = err.message;
      errorEl.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = '로그인';
    }
  });

  // 회원가입 폼 제출
  signupFormEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('signupEmail').value.trim();
    const password = document.getElementById('signupPassword').value;
    const passwordConfirm = document.getElementById('signupPasswordConfirm').value;
    const errorEl = document.getElementById('signupError');
    const submitBtn = signupFormEl.querySelector('.auth-submit-btn');

    errorEl.classList.add('hidden');

    // 비밀번호 확인
    if (password !== passwordConfirm) {
      errorEl.textContent = '비밀번호가 일치하지 않습니다.';
      errorEl.classList.remove('hidden');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = '회원가입 중...';

    try {
      await signup(email, password);
      hideAuthModal();
      displayFavorites();
    } catch (err) {
      errorEl.textContent = err.message;
      errorEl.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = '회원가입';
    }
  });
}

// 인증 초기화 및 현재 사용자 확인
async function initAuth() {
  initAuthUI();
  await fetchCurrentUser();
  // 로그인 상태면 즐겨찾기 가져오기
  if (currentUser) {
    await fetchFavorites();
  }
  // 사이드바 즐겨찾기 표시 (비로그인 시 로그인 안내)
  displayFavorites();
}

// 페이지 로드 시 인증 초기화
initAuth();

// ========== 사이드바 탭 기능 ==========
function initSidebarTabs() {
  const sidebarTabs = document.querySelectorAll('.sidebar-tab');

  sidebarTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const targetTab = tab.dataset.sidebarTab;

      // 탭 버튼 활성화 상태 변경
      sidebarTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');

      // 패널 전환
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

// 사이드바 탭 초기화
initSidebarTabs();

// 차트 기간 버튼 초기화
initPeriodButtons();
