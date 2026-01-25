// ========== 유틸리티 함수 ==========

// 가격 포맷팅
function formatPrice(price) {
  return '₩' + Math.round(price).toLocaleString();
}

// 거래량 포맷팅
function formatVolume(volume) {
  if (volume >= 1000000) {
    return (volume / 1000000).toFixed(1) + 'M';
  } else if (volume >= 1000) {
    return (volume / 1000).toFixed(1) + 'K';
  }
  return volume.toLocaleString();
}

// 마크다운 → HTML 변환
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

  // 리스트 처리
  html = html.replace(/^- (.+)$/gm, '<li>$1</li>');
  html = html.replace(/(<li>.*<\/li>)/s, '<ul>$1</ul>');

  return html;
}

// 날짜 문자열을 Date 객체로 변환 (YYYYMMDD 형식)
function parseDateString(dateStr) {
  const year = parseInt(dateStr.slice(0, 4));
  const month = parseInt(dateStr.slice(4, 6)) - 1;
  const day = parseInt(dateStr.slice(6, 8));
  return new Date(year, month, day);
}

// 날짜를 YYYYMMDD 형식 문자열로 변환
function formatDateToString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

// 오늘 날짜 (YYYY-MM-DD)
function getTodayString() {
  return new Date().toISOString().slice(0, 10);
}
