// ========== 타입 정의 ==========

export type Env = {
  DATA_GO_KR_API_KEY: string;
  GEMINI_API_KEY: string;
  GEMINI_API_KEY2: string;
  NAVER_CLIENT_ID: string;
  NAVER_CLIENT_SECRET: string;
  ADMIN_PASSWORD: string;
  ASSETS: Fetcher;
  AI: Ai;
  PICKS_KV: KVNamespace;
};

export type StockItem = {
  srtnCd: string;
  itmsNm: string;
  clpr: string;
  vs: string;
  fltRt: string;
  mkp: string;
  hipr: string;
  lopr: string;
  trqu: string;
  basDt: string;
};

export type UserData = {
  email: string;
  password: string;
  name: string;
  createdAt?: string;
};

export type SessionData = {
  email: string;
  expires: number;
};

export type FavoriteItem = {
  code: string;
  name: string;
  addedAt: string;
};

export type PickStock = {
  name: string;
  code: string;
  reason: string;
  addedAt?: string;
};

export type PicksData = {
  title?: string;
  description?: string;
  stocks: PickStock[];
  updatedAt?: string;
};
