# AI Stock - 프로젝트 구조

## 개요
공공 데이터와 AI를 활용한 한국 주식 정보 분석 서비스. Cloudflare Workers 기반 서버리스 애플리케이션.

---

## 폴더 구조

```
ai-stock/
├── public/                 # 프론트엔드 정적 파일
│   ├── index.html         # 메인 페이지
│   ├── admin.html         # 관리자 패널
│   ├── styles.css         # 전역 CSS 스타일
│   ├── picks.json         # 추천 종목 기본 데이터
│   └── js/                # 프론트엔드 JavaScript
│       ├── app.js         # 메인 앱 로직 (검색, 탭 관리, 주가 표시)
│       ├── auth.js        # 사용자 인증 (로그인/회원가입)
│       ├── chart.js       # TradingView 캔들스틱 차트
│       ├── favorites.js   # 즐겨찾기 관리
│       └── utils.js       # 유틸리티 (포맷팅, 마크다운 변환)
│
├── src/                    # 백엔드 TypeScript 소스
│   ├── index.ts           # 앱 진입점 (Hono 설정, 라우트 등록)
│   ├── types.ts           # TypeScript 타입 정의
│   ├── helpers.ts         # 공용 헬퍼 함수 (토큰, 해싱, AI 호출)
│   └── routes/            # API 라우트 모듈
│       ├── stock.ts       # 주식 조회/분석 API
│       ├── auth.ts        # 사용자 인증 API
│       ├── user.ts        # 사용자 즐겨찾기 API
│       └── admin.ts       # 관리자 기능 API
│
├── rules/                  # 프로젝트 규칙 및 문서
├── package.json           # NPM 패키지 설정
├── tsconfig.json          # TypeScript 설정
├── wrangler.toml          # Cloudflare Workers 설정
└── .dev.vars              # 로컬 환경 변수
```

---

## 기술 스택

### 프론트엔드
- **Vanilla JavaScript** (프레임워크 없음)
- **TradingView Lightweight Charts** - 주가 차트

### 백엔드
- **Cloudflare Workers** - 서버리스 엣지 컴퓨팅
- **Hono** - 경량 웹 프레임워크
- **TypeScript** - 타입 안전성

### AI/외부 API
- **Cloudflare Workers AI** - Llama 3.1 8B 모델
- **Google Gemini API** - 백업 AI 모델
- **공공데이터포털 API** - 실시간 주식 시세
- **네이버 뉴스 API** - 기업 관련 뉴스

### 스토리지
- **Cloudflare KV** - 세션, 사용자, 추천 종목, 방문자 통계

---

## 주요 기능

1. **실시간 주식 시세 조회** - 종목코드/종목명 검색
2. **10개월 캔들스틱 차트** - OHLC 데이터 시각화
3. **AI 투자 분석** - 기업 개요, 동향, 투자 포인트, 전망
4. **급등 종목 TOP 5** - 등락률 20% 이상 자동 감지
5. **관리자 추천 종목** - KV 저장, CRUD 지원
6. **사용자 인증** - 회원가입/로그인, 즐겨찾기
7. **방문자 통계** - 누적/일일 방문자수

---

## API 엔드포인트

### 주식
| Method | 엔드포인트 | 설명 |
|--------|-----------|------|
| POST | `/api/search` | 종목 검색 |
| POST | `/api/chart` | 차트 데이터 (10개월) |
| POST | `/api/analyze` | AI 투자 분석 |
| GET | `/api/picks` | 추천 종목 조회 |
| GET | `/api/recommended` | 급등 종목 TOP 5 |
| GET | `/api/visitors` | 방문자수 조회 |

### 인증
| Method | 엔드포인트 | 설명 |
|--------|-----------|------|
| POST | `/api/auth/signup` | 회원가입 |
| POST | `/api/auth/login` | 로그인 |
| POST | `/api/auth/logout` | 로그아웃 |
| GET | `/api/auth/me` | 현재 사용자 정보 |

### 사용자
| Method | 엔드포인트 | 설명 |
|--------|-----------|------|
| GET | `/api/user/favorites` | 즐겨찾기 조회 |
| POST | `/api/user/favorites` | 즐겨찾기 추가 |
| DELETE | `/api/user/favorites/:code` | 즐겨찾기 삭제 |

### 관리자
| Method | 엔드포인트 | 설명 |
|--------|-----------|------|
| POST | `/api/admin/login` | 관리자 로그인 |
| GET | `/api/admin/picks` | 추천 종목 조회 |
| POST | `/api/admin/picks` | 추천 종목 추가 |
| PUT | `/api/admin/picks/:index` | 추천 종목 수정 |
| DELETE | `/api/admin/picks/:index` | 추천 종목 삭제 |
| POST | `/api/admin/picks/reorder` | 순서 변경 |
| GET | `/api/admin/visitors` | 방문자 통계 |

---

## 환경 설정

### .dev.vars (로컬 개발용)
```
DATA_GO_KR_API_KEY=...        # 공공데이터포털 API 키 (필수)
NAVER_CLIENT_ID=...           # 네이버 API 클라이언트 ID
NAVER_CLIENT_SECRET=...       # 네이버 API 시크릿
```

### Cloudflare KV 바인딩
- `PICKS_KV` - 세션, 사용자, 추천 종목, 방문자 통계 저장

---

## 개발 명령어

```bash
npm install          # 의존성 설치
npm run dev          # 로컬 개발 서버 (wrangler dev)
npm run deploy       # 프로덕션 배포 (wrangler deploy)
```
