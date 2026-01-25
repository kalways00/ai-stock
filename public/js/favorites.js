// ========== 즐겨찾기 모듈 ==========

const FAVORITES_KEY = 'stock_favorites';
let favoritesCache = [];

// 즐겨찾기 목록 가져오기
function getFavorites() {
  if (currentUser) {
    return favoritesCache;
  }
  try {
    return JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]');
  } catch (e) {
    return [];
  }
}

// 즐겨찾기 저장 (localStorage)
function saveFavorites(favorites) {
  localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
}

// 서버에서 즐겨찾기 가져오기
async function fetchFavorites() {
  const token = getAuthToken();
  if (!token) {
    favoritesCache = [];
    return [];
  }

  try {
    const response = await fetch('/api/user/favorites', {
      headers: { 'Authorization': `Bearer ${token}` }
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
    const token = getAuthToken();
    try {
      const response = await fetch('/api/user/favorites', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ code: stock.code, name: stock.name })
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || '즐겨찾기 추가 실패');
      }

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
    const token = getAuthToken();
    try {
      const response = await fetch(`/api/user/favorites/${code}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || '즐겨찾기 삭제 실패');
      }

      favoritesCache = favoritesCache.filter(f => f.code !== code);
    } catch (err) {
      console.error('Failed to remove favorite:', err);
      alert('즐겨찾기 삭제에 실패했습니다.');
      return;
    }
  } else {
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

  if (currentUser) {
    await fetchFavorites();
  }

  const favorites = getFavorites();
  displaySidebarFavorites(favorites);

  if (!container) return;

  if (!currentUser) {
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

  // 클릭 이벤트
  container.querySelectorAll('.mobile-favorite-item').forEach(el => {
    el.addEventListener('click', (e) => {
      if (e.target.classList.contains('mobile-favorite-remove')) return;
      const stockName = el.dataset.stockName;
      document.getElementById('stockInput').value = stockName;
      handleSearch({ preventDefault: () => {} });
    });
  });

  // 삭제 버튼 이벤트
  container.querySelectorAll('.mobile-favorite-remove').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      removeFromFavorites(btn.dataset.code);
    });
  });
}

// 사이드바 즐겨찾기 표시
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

  container.querySelectorAll('.sidebar-favorite-item').forEach(el => {
    el.addEventListener('click', () => {
      document.getElementById('stockInput').value = el.dataset.stockName;
      handleSearch({ preventDefault: () => {} });
    });
  });
}
