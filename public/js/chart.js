// ========== 차트 모듈 ==========

// 차트 관련 전역 변수
let chart = null;
let candlestickSeries = null;
let volumeSeries = null;
let chartDataCache = [];
let earliestLoadedDate = null;
let currentChartStockName = null;
let isLoadingMoreData = false;
let currentChartPeriod = 'D';
let updateNavigatorFn = null;

// 차트 데이터 로드
async function loadChartData(code, period = 'D') {
  try {
    // 초기화
    chartDataCache = [];
    earliestLoadedDate = null;
    currentChartStockName = code;
    isLoadingMoreData = false;
    currentChartPeriod = 'D';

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

    if (chartData.ohlc && chartData.ohlc.length > 0) {
      chartDataCache = chartData.ohlc;
      earliestLoadedDate = chartData.ohlc[0].x;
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
    const endDate = earliestLoadedDate;
    const endDateObj = parseDateString(endDate);
    endDateObj.setDate(endDateObj.getDate() - 1);

    const startDateObj = new Date(endDateObj);
    startDateObj.setMonth(startDateObj.getMonth() - 10);

    const beginDate = formatDateToString(startDateObj);
    const endDateStr = formatDateToString(endDateObj);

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
      chartDataCache = [...newData.ohlc, ...chartDataCache];
      earliestLoadedDate = newData.ohlc[0].x;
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

  const periodData = getChartDataByPeriod(chartDataCache, currentChartPeriod);
  const { candlestickData, volumeData } = transformChartData(periodData);

  candlestickSeries.setData(candlestickData);
  if (volumeSeries) {
    volumeSeries.setData(volumeData);
  }

  // 네비게이터 업데이트
  if (chart && updateNavigatorFn) {
    setTimeout(() => {
      const currentRange = chart.timeScale().getVisibleLogicalRange();
      if (currentRange) {
        updateNavigatorFn(currentRange);
      }
    }, 50);
  }
}

// 일별 데이터를 주별로 변환
function aggregateToWeekly(dailyData) {
  if (!dailyData || dailyData.length === 0) return [];

  const weeklyMap = new Map();

  dailyData.forEach(item => {
    const dateStr = item.x;
    const date = parseDateString(dateStr);

    const dayOfWeek = date.getDay();
    const diff = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(date);
    monday.setDate(date.getDate() + diff);
    const weekKey = formatDateToString(monday);

    if (!weeklyMap.has(weekKey)) {
      weeklyMap.set(weekKey, {
        x: dateStr,
        o: item.o,
        h: item.h,
        l: item.l,
        c: item.c,
        v: item.v || 0,
        firstDate: dateStr,
        lastDate: dateStr
      });
    } else {
      const week = weeklyMap.get(weekKey);
      if (dateStr < week.firstDate) {
        week.firstDate = dateStr;
        week.x = dateStr;
        week.o = item.o;
      }
      week.h = Math.max(week.h, item.h);
      week.l = Math.min(week.l, item.l);
      week.v = (week.v || 0) + (item.v || 0);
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
    const monthKey = dateStr.slice(0, 6);

    if (!monthlyMap.has(monthKey)) {
      monthlyMap.set(monthKey, {
        x: monthKey + '01',
        o: item.o,
        h: item.h,
        l: item.l,
        c: item.c,
        v: item.v || 0,
        firstTradingDate: dateStr,
        lastTradingDate: dateStr
      });
    } else {
      const month = monthlyMap.get(monthKey);
      if (dateStr < month.firstTradingDate) {
        month.firstTradingDate = dateStr;
        month.o = item.o;
      }
      month.h = Math.max(month.h, item.h);
      month.l = Math.min(month.l, item.l);
      month.v = (month.v || 0) + (item.v || 0);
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

  document.querySelectorAll('.period-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.period === period);
  });

  if (chartDataCache.length > 0) {
    const periodData = getChartDataByPeriod(chartDataCache, period);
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

// OHLC 데이터를 차트 형식으로 변환
function transformChartData(ohlcData) {
  const validData = ohlcData.filter(item => {
    return item.o > 0 && item.h > 0 && item.l > 0 && item.c > 0;
  });

  const candlestickData = [];
  const volumeData = [];
  const seenTimes = new Set();

  validData.forEach(item => {
    const date = parseDateString(item.x);
    const time = date.getTime() / 1000;

    if (!seenTimes.has(time)) {
      seenTimes.add(time);
      candlestickData.push({
        time,
        open: item.o,
        high: item.h,
        low: item.l,
        close: item.c
      });
      volumeData.push({
        time,
        value: item.v || 0,
        color: item.c >= item.o ? 'rgba(255, 0, 0, 0.5)' : 'rgba(0, 0, 255, 0.5)'
      });
    }
  });

  candlestickData.sort((a, b) => a.time - b.time);
  volumeData.sort((a, b) => a.time - b.time);

  return { candlestickData, volumeData };
}

// 차트 렌더링
function renderChart(data) {
  const chartContainer = document.getElementById('stockChart');

  // 기존 차트 제거
  if (chart) {
    chart.remove();
    chart = null;
  }
  chartContainer.innerHTML = '';

  // 툴팁 요소 생성
  let tooltip = document.getElementById('chartTooltip');
  if (!tooltip) {
    tooltip = document.createElement('div');
    tooltip.id = 'chartTooltip';
    tooltip.className = 'chart-tooltip';
    chartContainer.appendChild(tooltip);
  }

  const { candlestickData, volumeData } = transformChartData(data.ohlc);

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
      minBarSpacing: 0.5,
      barSpacing: 6,
      tickMarkFormatter: (time) => {
        const date = new Date(time * 1000);
        const year = date.getFullYear();
        const month = date.getMonth() + 1;
        const day = date.getDate();

        if (currentChartPeriod === 'M') {
          return `${year}년 ${month}월`;
        } else if (currentChartPeriod === 'W') {
          return `${month}/${day} (W)`;
        }
        const shortYear = year.toString().slice(-2);
        return `${shortYear}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
      }
    },
    localization: {
      locale: 'ko-KR',
      priceFormatter: price => formatPrice(price),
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

  // 캔들스틱 시리즈
  candlestickSeries = chart.addCandlestickSeries({
    upColor: '#ff0000',
    downColor: '#0000ff',
    borderUpColor: '#ff0000',
    borderDownColor: '#0000ff',
    wickUpColor: '#ff0000',
    wickDownColor: '#0000ff'
  });

  chart.priceScale('right').applyOptions({
    scaleMargins: { top: 0.05, bottom: 0.25 }
  });

  candlestickSeries.setData(candlestickData);

  // 거래량 시리즈
  volumeSeries = chart.addHistogramSeries({
    priceFormat: { type: 'volume' },
    priceScaleId: 'volume'
  });

  chart.priceScale('volume').applyOptions({
    scaleMargins: { top: 0.75, bottom: 0 }
  });

  volumeSeries.setData(volumeData);

  // 최근 데이터로 스크롤
  chart.timeScale().scrollToRealTime();

  // 툴팁 이벤트 설정
  setupChartTooltip(chart, candlestickSeries, volumeSeries, tooltip, chartContainer);

  // 네비게이터 설정
  setupChartNavigator(chart, candlestickData);

  // 리사이즈 핸들러
  const resizeObserver = new ResizeObserver(() => {
    if (chart) {
      chart.applyOptions({ width: chartContainer.clientWidth });
      const range = chart.timeScale().getVisibleLogicalRange();
      if (updateNavigatorFn) updateNavigatorFn(range);
    }
  });
  resizeObserver.observe(chartContainer);
}

// 툴팁 설정
function setupChartTooltip(chart, candleSeries, volSeries, tooltip, container) {
  chart.subscribeCrosshairMove((param) => {
    // 차트 영역 밖이거나 시간 데이터 없을 때
    if (!param.time || !param.point) {
      tooltip.style.display = 'none';
      return;
    }

    // 시리즈 데이터 가져오기
    const candleData = param.seriesData.get(candleSeries);
    const volumeData = param.seriesData.get(volSeries);

    // 캔들 데이터가 없으면 숨김
    if (!candleData) {
      tooltip.style.display = 'none';
      return;
    }

    const date = new Date(param.time * 1000);
    const dateStr = `${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일`;

    const change = candleData.close - candleData.open;
    const changeRate = ((change / candleData.open) * 100).toFixed(2);
    const changeClass = change >= 0 ? 'positive' : 'negative';
    const changeSign = change >= 0 ? '+' : '';

    tooltip.innerHTML = `
      <div class="tooltip-date">${dateStr}</div>
      <div class="tooltip-row">
        <span class="tooltip-label">시가</span>
        <span class="tooltip-value">${formatPrice(candleData.open)}</span>
      </div>
      <div class="tooltip-row">
        <span class="tooltip-label">고가</span>
        <span class="tooltip-value positive">${formatPrice(candleData.high)}</span>
      </div>
      <div class="tooltip-row">
        <span class="tooltip-label">저가</span>
        <span class="tooltip-value negative">${formatPrice(candleData.low)}</span>
      </div>
      <div class="tooltip-row">
        <span class="tooltip-label">종가</span>
        <span class="tooltip-value ${changeClass}">${formatPrice(candleData.close)}</span>
      </div>
      <div class="tooltip-row">
        <span class="tooltip-label">등락</span>
        <span class="tooltip-value ${changeClass}">${changeSign}${formatPrice(change)} (${changeSign}${changeRate}%)</span>
      </div>
      <div class="tooltip-row">
        <span class="tooltip-label">거래량</span>
        <span class="tooltip-value">${volumeData ? formatVolume(volumeData.value) : '-'}</span>
      </div>
    `;

    // 툴팁 표시 먼저 (크기 계산 위해)
    tooltip.style.display = 'block';

    // 툴팁 크기
    const tooltipRect = tooltip.getBoundingClientRect();
    const tooltipWidth = tooltipRect.width;
    const tooltipHeight = tooltipRect.height;

    // 컨테이너 크기
    const containerWidth = container.clientWidth;
    const containerHeight = container.clientHeight;

    // 마우스 위치 기준 툴팁 위치 계산
    let left = param.point.x + 15;
    let top = param.point.y + 15;

    // 오른쪽 경계 체크
    if (left + tooltipWidth > containerWidth) {
      left = param.point.x - tooltipWidth - 15;
    }

    // 하단 경계 체크
    if (top + tooltipHeight > containerHeight) {
      top = param.point.y - tooltipHeight - 15;
    }

    // 좌측 경계 체크
    if (left < 0) {
      left = 10;
    }

    // 상단 경계 체크
    if (top < 0) {
      top = 10;
    }

    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  });
}

// 네비게이터 설정
function setupChartNavigator(chartInstance, candlestickData) {
  let isAdjusting = false;

  const navigatorTrack = document.getElementById('navigatorTrack');
  const navigatorThumb = document.getElementById('navigatorThumb');
  let isDragging = false;
  let dragStartX = 0;
  let dragStartLeft = 0;

  // 네비게이터 업데이트 함수
  function updateNavigator(logicalRange) {
    if (!navigatorTrack || !navigatorThumb || !logicalRange) return;

    const periodData = getChartDataByPeriod(chartDataCache, currentChartPeriod);
    const dataLength = periodData.length;
    if (dataLength === 0) return;

    const trackWidth = navigatorTrack.offsetWidth;
    const visibleBars = logicalRange.to - logicalRange.from;

    const thumbWidth = Math.max(30, (visibleBars / dataLength) * trackWidth);
    const thumbLeft = Math.max(0, Math.min(
      trackWidth - thumbWidth,
      (logicalRange.from / dataLength) * trackWidth
    ));

    navigatorThumb.style.width = `${thumbWidth}px`;
    navigatorThumb.style.left = `${thumbLeft}px`;
  }

  updateNavigatorFn = updateNavigator;

  // 네비게이터 클릭
  if (navigatorTrack) {
    navigatorTrack.addEventListener('click', (e) => {
      if (isDragging) return;

      const rect = navigatorTrack.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const trackWidth = navigatorTrack.offsetWidth;
      const periodData = getChartDataByPeriod(chartDataCache, currentChartPeriod);
      const dataLength = periodData.length;

      const clickRatio = clickX / trackWidth;
      const targetIndex = Math.floor(clickRatio * dataLength);

      const currentRange = chartInstance.timeScale().getVisibleLogicalRange();
      if (currentRange) {
        const visibleBars = currentRange.to - currentRange.from;
        const newFrom = Math.max(0, targetIndex - visibleBars / 2);
        const newTo = newFrom + visibleBars;

        chartInstance.timeScale().setVisibleLogicalRange({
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
    const periodData = getChartDataByPeriod(chartDataCache, currentChartPeriod);
    const dataLength = periodData.length;

    const newLeft = Math.max(0, Math.min(trackWidth - thumbWidth, dragStartLeft + deltaX));
    navigatorThumb.style.left = `${newLeft}px`;

    const newFromRatio = newLeft / trackWidth;
    const visibleBars = (thumbWidth / trackWidth) * dataLength;
    const newFrom = newFromRatio * dataLength;

    isAdjusting = true;
    chartInstance.timeScale().setVisibleLogicalRange({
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

  // 스크롤 감지
  chartInstance.timeScale().subscribeVisibleLogicalRangeChange((logicalRange) => {
    if (logicalRange && !isAdjusting) {
      const dataLength = chartDataCache.length || candlestickData.length;
      const visibleBars = logicalRange.to - logicalRange.from;

      updateNavigator(logicalRange);

      const isNearStart = logicalRange.from <= 10;
      const isZoomedOut = visibleBars >= dataLength * 0.8 && logicalRange.from < 5;

      if ((isNearStart || isZoomedOut) && !isLoadingMoreData) {
        loadMoreChartData();
      }
    }
  });

  // 초기 네비게이터 업데이트
  setTimeout(() => {
    const initialRange = chartInstance.timeScale().getVisibleLogicalRange();
    updateNavigator(initialRange);
  }, 100);
}

// 차트 제거
function destroyChart() {
  if (chart) {
    chart.remove();
    chart = null;
  }
}
