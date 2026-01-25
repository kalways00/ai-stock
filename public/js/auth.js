// ========== 인증 모듈 ==========

const AUTH_TOKEN_KEY = 'auth_token';
let currentUser = null;

// 인증 토큰 관리
function getAuthToken() {
  return localStorage.getItem(AUTH_TOKEN_KEY);
}

function setAuthToken(token) {
  localStorage.setItem(AUTH_TOKEN_KEY, token);
}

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
      headers: { 'Authorization': `Bearer ${token}` }
    });

    if (!response.ok) {
      removeAuthToken();
      currentUser = null;
      updateUserMenuUI();
      return null;
    }

    const data = await response.json();
    currentUser = data.user;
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
  currentUser = data.user;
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
  currentUser = data.user;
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
        headers: { 'Authorization': `Bearer ${token}` }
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
  document.getElementById('loginFormEl').reset();
  document.getElementById('signupFormEl').reset();
}

// 인증 UI 초기화
function initAuthUI() {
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

// 인증 초기화
async function initAuth() {
  initAuthUI();
  await fetchCurrentUser();
  if (currentUser) {
    await fetchFavorites();
  }
  displayFavorites();
}
