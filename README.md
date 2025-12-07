# AI Stock - 주식 정보 분석 서비스

공공데이터포털 API와 AI를 활용한 한국 주식 정보 조회 및 분석 서비스

**Live Demo**: https://ai-stock.kalways00.workers.dev

## 주요 기능

- **실시간 주식 시세 조회** - 공공데이터포털 금융위원회 API 연동
- **캔들스틱 차트** - TradingView Lightweight Charts 기반 10개월 데이터
- **AI 투자 분석** - Cloudflare Workers AI (Llama 3.1) 기반 종목 분석
- **실시간 뉴스 연동** - 네이버 뉴스 API로 최신 뉴스 기반 분석
- **급등 종목 TOP 5** - 등락률 20% 이상 급등 종목 자동 추천

## 기술 스택

| 구분 | 기술 |
|------|------|
| **Frontend** | Vanilla JavaScript, TradingView Lightweight Charts |
| **Backend** | Cloudflare Workers, Hono Framework |
| **AI** | Cloudflare Workers AI (Llama 3.1 8B) |
| **API** | 공공데이터포털, 네이버 뉴스 검색 API |
| **배포** | Cloudflare Workers (Wrangler CLI) |

## 왜 Cloudflare Workers인가?

### 1. 엣지 컴퓨팅
- 전 세계 300개 이상의 데이터센터에서 실행
- 사용자와 가장 가까운 서버에서 응답 → 낮은 지연시간

### 2. 서버리스 아키텍처
- 서버 관리 불필요, 자동 스케일링
- 사용한 만큼만 과금 (무료 플랜: 일 100,000 요청)

### 3. Workers AI 통합
- Gemini API 지역 제한 문제 해결 (한국에서 사용 불가 이슈)
- 별도 API 키 없이 AI 기능 사용 가능
- Llama, Mistral 등 다양한 오픈소스 모델 지원

### 4. 정적 파일 + API 통합
- Assets 바인딩으로 정적 파일과 API를 하나의 프로젝트에서 관리
- 별도 CDN 설정 불필요

## 왜 Wrangler CLI인가?

Wrangler는 Cloudflare Workers 공식 CLI 도구입니다.

```bash
# 로컬 개발 서버 (핫 리로드 지원)
wrangler dev

# 프로덕션 배포 (1분 내 완료)
wrangler deploy

# 실시간 로그 확인
wrangler tail
```

**장점:**
- 로컬에서 Workers 환경 그대로 테스트 가능
- TypeScript 자동 빌드
- 환경 변수 및 시크릿 관리
- Git 기반 CI/CD 연동 용이

## 시작하기

### 1. 의존성 설치

```bash
npm install
```

### 2. 환경 변수 설정

`.dev.vars` 파일 생성:

```env
# 공공데이터포털 API 키 (필수)
# https://www.data.go.kr/tcs/dss/selectApiDataDetailView.do?publicDataPk=15094808
DATA_GO_KR_API_KEY=your_api_key

# 네이버 개발자 API (선택 - AI 분석에 뉴스 포함)
# https://developers.naver.com/apps
NAVER_CLIENT_ID=your_client_id
NAVER_CLIENT_SECRET=your_client_secret
```

### 3. 로컬 개발 서버 실행

```bash
npm run dev
# http://localhost:8787
```

### 4. 배포

```bash
# Cloudflare 로그인
npx wrangler login

# 배포
npm run deploy
```

배포 후 Cloudflare 대시보드에서 환경 변수 설정:
- Workers & Pages → ai-stock → Settings → Variables

## 프로젝트 구조

```
ai-stock/
├── public/              # 정적 파일
│   ├── index.html       # 메인 HTML
│   ├── styles.css       # 스타일시트
│   └── app.js           # 클라이언트 JavaScript
├── src/
│   └── index.ts         # Workers API 서버 (Hono)
├── wrangler.toml        # Workers 설정
├── .dev.vars            # 환경 변수 (로컬)
└── package.json
```

## API 엔드포인트

| Method | Endpoint | 설명 |
|--------|----------|------|
| POST | `/api/search` | 종목 검색 (코드 또는 이름) |
| POST | `/api/chart` | 차트 데이터 조회 (10개월) |
| POST | `/api/analyze` | AI 종목 분석 |
| GET | `/api/recommended` | 급등 종목 TOP 5 |

### 예시: 종목 검색

```bash
curl -X POST https://ai-stock.kalways00.workers.dev/api/search \
  -H "Content-Type: application/json" \
  -d '{"query": "삼성전자"}'
```

## 라이선스

ISC
