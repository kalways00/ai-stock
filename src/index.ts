// ========== 메인 애플리케이션 ==========

import { Hono } from "hono";
import type { Env } from "./types";

// 라우트 모듈
import stockRoutes from "./routes/stock";
import authRoutes from "./routes/auth";
import userRoutes from "./routes/user";
import adminRoutes from "./routes/admin";

const app = new Hono<{ Bindings: Env }>();

// API 라우트 등록
app.route("/api", stockRoutes);
app.route("/api/auth", authRoutes);
app.route("/api/user", userRoutes);
app.route("/api/admin", adminRoutes);

// 정적 파일 서빙
app.get("/*", async (c) => {
  const asset = await c.env.ASSETS.fetch(c.req.raw);
  return asset;
});

export default {
  fetch: app.fetch.bind(app),
};
